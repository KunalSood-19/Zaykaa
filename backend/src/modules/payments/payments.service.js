/**
 * @file payments.service.js
 * @description Razorpay checkout, verification, refunds and webhook handling.
 *
 * Security model:
 *  - Only the customer who owns an order can create an intent or verify a payment.
 *  - Every callback is re-checked against HMAC signatures and the provider's own
 *    record of the payment, so a forged browser response cannot mark an order paid.
 *  - Refunds are admin-only, require a reason, are capped at the captured amount
 *    and are written to the order plus the append-only audit log.
 */
import { generateId } from '../../utils/mongoStore.js';
import defaultOrderRepository from '../orders/order.repository.js';
import defaultRestaurantRepository from '../restaurants/restaurant.repository.js';
import defaultDeliveryRepository from '../delivery/delivery.repository.js';
import defaultAuditService from '../audit/audit.service.js';
import defaultRazorpayClient from './razorpay.client.js';
import { verifyPaymentSignature, verifyWebhookSignature } from './payments.signature.js';
import {
  validationError,
  validatePaymentVerification,
  validateRefund,
} from './payments.validation.js';
import {
  MAX_REFUND_REASON_LENGTH,
  PAYMENT_AUDIT_ACTIONS,
  PAYMENT_CURRENCY,
  PAYMENT_PROVIDER,
  PAYMENT_STATUS,
  PAYABLE_PAYMENT_STATUSES,
  REFUND_STATUS,
} from '../../constants/payments.js';

const TERMINAL_ORDER_STATUSES = ['Delivered', 'Cancelled', 'Rejected'];
const REFUNDABLE_PAYMENT_STATUSES = [
  PAYMENT_STATUS.PAID,
  PAYMENT_STATUS.PARTIALLY_REFUNDED,
  PAYMENT_STATUS.REFUND_PENDING,
];

function httpError(statusCode, code, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

function nowIso() {
  return new Date().toISOString();
}

function emptyPayment(total = 0) {
  return {
    provider: PAYMENT_PROVIDER,
    method: null,
    status: PAYMENT_STATUS.PENDING,
    amount: Number.isFinite(Number(total)) ? Number(total) : 0,
    currency: PAYMENT_CURRENCY,
    razorpayOrderId: null,
    razorpayPaymentId: null,
    paidAt: null,
    failedAt: null,
    failureReason: '',
    refunds: [],
  };
}

/** Legacy orders created before payments existed still render a sane payment block. */
export function normalizePayment(order) {
  const total = Number(order?.pricing?.total || 0);
  const payment = order?.payment && typeof order.payment === 'object' ? order.payment : {};
  return {
    ...emptyPayment(total),
    ...payment,
    amount: Number.isFinite(Number(payment.amount)) ? Number(payment.amount) : total,
    currency: payment.currency || PAYMENT_CURRENCY,
    refunds: Array.isArray(payment.refunds) ? payment.refunds : [],
  };
}

function sumProcessedRefunds(refunds) {
  return refunds
    .filter((refund) => refund.status === REFUND_STATUS.PROCESSED)
    .reduce((total, refund) => total + Number(refund.amount || 0), 0);
}

/**
 * How much of the captured payment can still go back to the customer.
 *
 * Failed refunds release their amount again; processing ones are reserved so
 * the same money cannot be promised twice.
 *
 * @param {object} payment normalized or stored payment block
 * @returns {number} integer paise
 */
export function refundableAmount(payment) {
  if (!payment) return 0;
  const refunds = Array.isArray(payment.refunds) ? payment.refunds : [];
  const committed = refunds
    .filter((refund) => refund.status !== REFUND_STATUS.FAILED)
    .reduce((total, refund) => total + Number(refund.amount || 0), 0);
  return Math.max(0, Number(payment.amount || 0) - committed);
}

function resolveRefundedStatus(payment, refunds) {
  const refunded = sumProcessedRefunds(refunds);
  const processing = refunds.some((refund) => refund.status === REFUND_STATUS.PROCESSING);
  if (refunded >= Number(payment.amount || 0)) return PAYMENT_STATUS.REFUNDED;
  // While any refund is still in flight the payment is neither fully settled
  // nor final, so surface it as Refund Pending rather than a partial refund.
  if (processing) return PAYMENT_STATUS.REFUND_PENDING;
  if (refunded > 0) return PAYMENT_STATUS.PARTIALLY_REFUNDED;
  return payment.status;
}

function mapProviderRefundStatus(status) {
  if (status === 'processed') return REFUND_STATUS.PROCESSED;
  if (status === 'failed') return REFUND_STATUS.FAILED;
  return REFUND_STATUS.PROCESSING;
}

export class PaymentService {
  /**
   * @param {{ orderRepository?: object, restaurantRepository?: object, deliveryRepository?: object, auditService?: object, razorpayClient?: object, now?: Function }} [deps]
   */
  constructor({
    orderRepository = defaultOrderRepository,
    restaurantRepository = defaultRestaurantRepository,
    deliveryRepository = defaultDeliveryRepository,
    auditService = defaultAuditService,
    razorpayClient = defaultRazorpayClient,
    now = nowIso,
  } = {}) {
    this.orderRepository = orderRepository;
    this.restaurantRepository = restaurantRepository;
    this.deliveryRepository = deliveryRepository;
    this.auditService = auditService;
    this.razorpayClient = razorpayClient;
    this.now = now;
    // One in-flight promise per order operation so double-clicks and retries
    // cannot create two provider orders or two refunds.
    this.inFlight = new Map();
  }

  /**
   * Serialises work for a key within this process. Concurrent callers share the
   * first promise instead of starting a second provider call.
   *
   * @template T
   * @param {string} key
   * @param {() => Promise<T>} task
   * @returns {Promise<T>}
   */
  runExclusive(key, task) {
    const pending = this.inFlight.get(key);
    if (pending) return pending;

    const promise = (async () => {
      try {
        return await task();
      } finally {
        this.inFlight.delete(key);
      }
    })();
    this.inFlight.set(key, promise);
    return promise;
  }

  /** Public configuration for the checkout script. Never includes the secret. */
  getConfig() {
    const configured = this.razorpayClient.isConfigured();
    return {
      provider: PAYMENT_PROVIDER,
      enabled: configured,
      configured,
      mode: this.razorpayClient.getMode ? this.razorpayClient.getMode() : 'test',
      keyId: configured ? this.razorpayClient.getKeyId() : null,
      currency: PAYMENT_CURRENCY,
      statuses: Object.values(PAYMENT_STATUS),
    };
  }

  /**
   * @param {string} orderId
   * @returns {Promise<object>}
   */
  async getOrder(orderId) {
    if (!orderId || typeof orderId !== 'string' || !orderId.trim()) {
      throw httpError(400, 'VALIDATION_ERROR', 'A valid order id is required');
    }
    const order = await this.orderRepository.findById(orderId.trim());
    if (!order) throw httpError(404, 'ORDER_NOT_FOUND', 'Order not found');
    return order;
  }

  /**
   * Strictly the paying customer. Admins may inspect but not pay.
   *
   * @param {object} order
   * @param {{ id: string, role: string }} user
   */
  assertCustomerOwner(order, user) {
    if (!user?.id) throw httpError(401, 'UNAUTHORIZED', 'Authentication is required');
    if (user.role !== 'customer' || String(order.customerId) !== String(user.id)) {
      throw httpError(403, 'FORBIDDEN', 'This order does not belong to you');
    }
  }

  /**
   * Anyone who took part in the order may read its payment status.
   *
   * @param {object} order
   * @param {{ id: string, role: string }} user
   */
  async assertParticipant(order, user) {
    if (!user?.id) throw httpError(401, 'UNAUTHORIZED', 'Authentication is required');
    if (user.role === 'admin') return;
    if (user.role === 'customer' && String(order.customerId) === String(user.id)) return;

    if (user.role === 'restaurant') {
      const restaurant = await this.restaurantRepository.findByOwnerId(user.id);
      if (restaurant && String(order.restaurantId) === String(restaurant.id)) return;
    }

    if (user.role === 'delivery') {
      const partner = await this.deliveryRepository.findByUserId(user.id);
      if (partner && String(order.deliveryPartnerId) === String(partner.id)) return;
    }

    throw httpError(403, 'FORBIDDEN', 'This order is not part of your account');
  }

  /**
   * Creates (or reuses) a Razorpay order for an existing Zaykaa order.
   *
   * @param {string} orderId
   * @param {{ id: string, role: string }} user
   * @returns {Promise<object>}
   */
  async createIntent(orderId, user) {
    return this.runExclusive(`intent:${orderId}`, () => this.createIntentUnlocked(orderId, user));
  }

  /**
   * @param {string} orderId
   * @param {{ id: string, role: string }} user
   * @returns {Promise<object>}
   */
  async createIntentUnlocked(orderId, user) {
    const order = await this.getOrder(orderId);
    this.assertCustomerOwner(order, user);

    if (TERMINAL_ORDER_STATUSES.includes(order.status)) {
      throw httpError(409, 'ORDER_NOT_PAYABLE', `Order is ${order.status} and cannot be paid`);
    }
    if (!this.razorpayClient.isConfigured()) {
      throw httpError(503, 'PAYMENTS_NOT_CONFIGURED', 'Payments are not configured on this server');
    }

    const payment = normalizePayment(order);
    if (payment.status === PAYMENT_STATUS.PAID) {
      throw httpError(409, 'ORDER_ALREADY_PAID', 'This order has already been paid');
    }
    if (!PAYABLE_PAYMENT_STATUSES.includes(payment.status)) {
      throw httpError(409, 'ORDER_NOT_PAYABLE', 'This order cannot be paid in its current state');
    }

    const amount = Number(order.pricing?.payable ?? order.pricing?.total);
    if (!Number.isInteger(amount) || amount <= 0) {
      throw httpError(400, 'INVALID_PAYMENT_AMOUNT', 'Order total is not a valid payable amount');
    }

    let razorpayOrderId = payment.razorpayOrderId;
    let reused = Boolean(razorpayOrderId);

    if (!razorpayOrderId) {
      const providerOrder = await this.razorpayClient.createOrder({
        amount,
        currency: payment.currency || PAYMENT_CURRENCY,
        receipt: order.id,
        notes: { orderId: order.id, customerId: order.customerId },
      });
      razorpayOrderId = providerOrder.id;
      reused = false;
    }

    const nextPayment = {
      ...payment,
      provider: PAYMENT_PROVIDER,
      status: PAYMENT_STATUS.PENDING,
      amount,
      currency: payment.currency || PAYMENT_CURRENCY,
      razorpayOrderId,
      updatedAt: this.now(),
    };
    const updated = await this.orderRepository.update(order.id, { payment: nextPayment });

    return {
      orderId: order.id,
      razorpayOrderId,
      amount: nextPayment.amount,
      currency: nextPayment.currency,
      keyId: this.razorpayClient.getKeyId(),
      mode: this.getConfig().mode,
      reused,
      payment: normalizePayment(updated || { ...order, payment: nextPayment }),
    };
  }

  /**
   * Verifies a Razorpay checkout callback and marks the order paid.
   *
   * @param {string} orderId
   * @param {{ id: string, role: string }} user
   * @param {{ razorpay_order_id: string, razorpay_payment_id: string, razorpay_signature: string }} payload
   * @returns {Promise<object>}
   */
  async verifyPayment(orderId, user, payload = {}) {
    const { valid, errors } = validatePaymentVerification(payload);
    if (!valid) throw validationError(errors);

    const order = await this.getOrder(orderId);
    this.assertCustomerOwner(order, user);

    if (!this.razorpayClient.isConfigured()) {
      throw httpError(503, 'PAYMENTS_NOT_CONFIGURED', 'Payments are not configured on this server');
    }

    const payment = normalizePayment(order);
    const providerOrderId = String(payload.razorpay_order_id || '');
    const providerPaymentId = String(payload.razorpay_payment_id || '');
    const signature = String(payload.razorpay_signature || '');

    // Retrying a successful verification is harmless and returns the same result.
    if (payment.status === PAYMENT_STATUS.PAID) {
      if (payment.razorpayPaymentId === providerPaymentId) {
        return {
          order,
          payment,
          alreadyVerified: true,
          message: 'Payment was already verified',
        };
      }
      throw httpError(409, 'ORDER_ALREADY_PAID', 'This order was paid with a different payment');
    }

    if (!payment.razorpayOrderId) {
      throw httpError(409, 'PAYMENT_NOT_INITIATED', 'Start the payment before verifying it');
    }
    if (providerOrderId !== payment.razorpayOrderId) {
      throw httpError(400, 'PAYMENT_ORDER_MISMATCH', 'This payment belongs to a different order');
    }

    const signatureValid = verifyPaymentSignature({
      orderId: providerOrderId,
      paymentId: providerPaymentId,
      signature,
      secret: this.razorpayClient.getKeySecret(),
    });
    if (!signatureValid) {
      throw httpError(400, 'INVALID_PAYMENT_SIGNATURE', 'Payment signature could not be verified');
    }

    // Never trust the browser: confirm the payment with Razorpay itself.
    const providerPayment = await this.razorpayClient.fetchPayment(providerPaymentId);
    const providerStatus = String(providerPayment?.status || '');
    if (!['captured', 'authorized'].includes(providerStatus)) {
      throw httpError(402, 'PAYMENT_NOT_CAPTURED', `Payment is ${providerStatus || 'unknown'}, not captured`);
    }
    if (String(providerPayment.order_id) !== payment.razorpayOrderId) {
      throw httpError(400, 'PAYMENT_ORDER_MISMATCH', 'Razorpay reports a different order for this payment');
    }
    if (Number(providerPayment.amount) !== Number(payment.amount)) {
      throw httpError(400, 'PAYMENT_AMOUNT_MISMATCH', 'Paid amount does not match the order total');
    }
    if (
      providerPayment.currency &&
      String(providerPayment.currency).toUpperCase() !== String(payment.currency).toUpperCase()
    ) {
      throw httpError(400, 'PAYMENT_CURRENCY_MISMATCH', 'Paid currency does not match the order');
    }

    const nextPayment = {
      ...payment,
      status: PAYMENT_STATUS.PAID,
      method: providerPayment.method || 'Razorpay',
      razorpayPaymentId: providerPaymentId,
      paidAt: this.now(),
      failedAt: null,
      failureReason: '',
    };
    const updated = await this.orderRepository.update(order.id, { payment: nextPayment });

    return {
      order: updated,
      payment: normalizePayment(updated || { ...order, payment: nextPayment }),
      alreadyVerified: false,
      message: 'Payment verified',
    };
  }

  /**
   * @param {string} orderId
   * @param {{ id: string, role: string }} user
   * @returns {Promise<object>}
   */
  async getStatus(orderId, user) {
    const order = await this.getOrder(orderId);
    await this.assertParticipant(order, user);
    return {
      orderId: order.id,
      orderStatus: order.status,
      payment: normalizePayment(order),
    };
  }

  /**
   * Admin-initiated refund. A reason and an audit trail are mandatory.
   *
   * @param {string} orderId
   * @param {{ id: string, role: string, name?: string }} actor
   * @param {{ amount?: number|string, reason?: string }} payload
   * @returns {Promise<object>}
   */
  async refund(orderId, actor, payload = {}) {
    return this.runExclusive(`refund:${orderId}`, () => this.refundUnlocked(orderId, actor, payload));
  }

  /**
   * Refund triggered by the platform itself, not an admin.
   *
   * Used by the cancellation policy so a customer's 50% comes back without a
   * human in the loop. It still runs through the same guarded path as an admin
   * refund (idempotency, remaining balance, Razorpay signature checks), only the
   * actor is the platform rather than a person.
   *
   * @param {string} orderId
   * @param {{ amount?: number, reason?: string, idempotencyKey?: string }} payload
   * @returns {Promise<object>}
   */
  async refundForCancellation(orderId, payload = {}) {
    const actor = {
      id: 'system:cancellation',
      name: 'Zaykaa Cancellation',
      role: 'admin',
    };
    return this.refund(orderId, actor, {
      ...payload,
      reason: payload.reason || 'Automatic cancellation refund',
    });
  }

  /**
   * @param {string} orderId
   * @param {{ id: string, role: string, name?: string }} actor
   * @param {{ amount?: number|string, reason?: string, idempotencyKey?: string }} payload
   * @returns {Promise<object>}
   */
  async refundUnlocked(orderId, actor, payload = {}) {
    if (!actor?.id) throw httpError(401, 'UNAUTHORIZED', 'Authentication is required');
    if (actor.role !== 'admin') {
      throw httpError(403, 'FORBIDDEN', 'Only an admin can issue a refund');
    }

    const { valid, errors } = validateRefund(payload);
    if (!valid) throw validationError(errors);

    const order = await this.getOrder(orderId);
    const payment = normalizePayment(order);

    // A retried request carrying the same key returns the original refund
    // instead of asking Razorpay to move money twice.
    const idempotencyKey =
      typeof payload.idempotencyKey === 'string' ? payload.idempotencyKey.trim() : null;
    if (idempotencyKey) {
      const existing = payment.refunds.find((refund) => refund.idempotencyKey === idempotencyKey);
      if (existing) {
        return {
          order,
          payment,
          refund: existing,
          idempotentReplay: true,
          message: 'Refund already initiated',
        };
      }
    }

    if (!REFUNDABLE_PAYMENT_STATUSES.includes(payment.status)) {
      throw httpError(409, 'NOT_REFUNDABLE', `Order payment is ${payment.status} and cannot be refunded`);
    }
    if (!payment.razorpayPaymentId) {
      throw httpError(409, 'NOT_REFUNDABLE', 'This order has no captured Razorpay payment');
    }
    if (!this.razorpayClient.isConfigured()) {
      throw httpError(503, 'PAYMENTS_NOT_CONFIGURED', 'Payments are not configured on this server');
    }

    const remaining = refundableAmount(payment);
    if (remaining <= 0) {
      throw httpError(409, 'ALREADY_REFUNDED', 'This payment has already been fully refunded');
    }

    const requested = payload.amount === undefined ? remaining : Number(payload.amount);
    if (!Number.isInteger(requested) || requested <= 0) {
      throw httpError(400, 'VALIDATION_ERROR', 'Refund amount must be a positive integer in paise');
    }
    if (requested > remaining) {
      throw httpError(400, 'REFUND_EXCEEDS_PAYMENT', `At most ${remaining} paise can still be refunded`);
    }

    const reason = String(payload.reason).trim().slice(0, MAX_REFUND_REASON_LENGTH);
    let providerRefund;
    try {
      providerRefund = await this.razorpayClient.refund(payment.razorpayPaymentId, {
        amount: requested,
        notes: { orderId: order.id, reason },
      });
    } catch (err) {
      if (err?.code === 'RAZORPAY_REQUEST_REJECTED') {
        // Razorpay's own message here is just "invalid request sent". The most
        // common cause in test mode is that the test balance is net of their
        // fee and GST, so the full captured amount cannot always be refunded.
        const friendly = httpError(
          400,
          'REFUND_REJECTED_BY_PROVIDER',
          'Razorpay rejected this refund. In test mode the refundable balance is net of Razorpay fees and GST, so try a smaller amount or check the payment in the Razorpay dashboard.'
        );
        friendly.details = { ...(err.details || {}), providerMessage: err.message };
        throw friendly;
      }
      throw err;
    }

    const status = mapProviderRefundStatus(providerRefund?.status);
    const refundRecord = {
      id: generateId('rfd'),
      razorpayRefundId: providerRefund?.id || null,
      amount: requested,
      currency: payment.currency,
      reason,
      status,
      createdBy: actor.id,
      createdByName: actor.name || '',
      createdAt: this.now(),
      ...(idempotencyKey ? { idempotencyKey } : {}),
    };
    const refunds = [...payment.refunds, refundRecord];
    const nextPayment = {
      ...payment,
      refunds,
      status: resolveRefundedStatus(payment, refunds),
      updatedAt: this.now(),
    };
    const updated = await this.orderRepository.update(order.id, { payment: nextPayment });

    await this.auditService.record({
      actor,
      action: PAYMENT_AUDIT_ACTIONS.REFUND_CREATED,
      targetType: 'order',
      targetId: order.id,
      reason,
      metadata: {
        amount: requested,
        currency: payment.currency,
        razorpayPaymentId: payment.razorpayPaymentId,
        razorpayRefundId: refundRecord.razorpayRefundId,
        refundStatus: status,
      },
    });

    return {
      order: updated,
      payment: normalizePayment(updated || { ...order, payment: nextPayment }),
      refund: refundRecord,
      message: 'Refund initiated',
    };
  }

  /**
   * Re-checks refunds still marked Processing with Razorpay and applies the
   * final state. Webhooks are the primary path; this is the safety net for a
   * missed or undelivered webhook, and for local demo runs without a tunnel.
   *
   * @param {{ limit?: number }} [options]
   * @returns {Promise<{ checkedOrders: number, scanned: number, updated: number, failed: number }>}
   */
  async reconcilePendingRefunds({ limit = 25 } = {}) {
    if (!this.razorpayClient.isConfigured()) {
      throw httpError(503, 'PAYMENTS_NOT_CONFIGURED', 'Payments are not configured on this server');
    }

    const orders = await this.orderRepository.findAll((order) => {
      const payment = order?.payment;
      if (!payment || !Array.isArray(payment.refunds)) return false;
      if (payment.status === PAYMENT_STATUS.REFUND_PENDING) return true;
      return payment.refunds.some(
        (refund) => refund.status === REFUND_STATUS.PROCESSING && refund.razorpayRefundId
      );
    });

    const slice = orders.slice(0, Math.max(1, Number(limit) || 25));
    let scanned = 0;
    let updated = 0;
    let failed = 0;

    for (const order of slice) {
      const payment = normalizePayment(order);
      if (!payment.razorpayPaymentId) continue;

      const pending = payment.refunds.filter(
        (refund) => refund.status === REFUND_STATUS.PROCESSING && refund.razorpayRefundId
      );
      for (const refund of pending) {
        scanned += 1;
        try {
          const entity = await this.razorpayClient.fetchRefund(
            payment.razorpayPaymentId,
            refund.razorpayRefundId
          );
          if (await this.applyRefundUpdate(entity)) updated += 1;
        } catch {
          // Leave it as Processing; the next sweep retries.
          failed += 1;
        }
      }
    }

    return { checkedOrders: slice.length, scanned, updated, failed };
  }

  /**
   * Handles Razorpay webhooks. Signature verification happens before any mutation.
   *
   * @param {{ rawBody: string|Buffer, signature?: string }} input
   * @returns {Promise<{ received: boolean, event: string|null, handled: boolean }>}
   */
  async handleWebhook({ rawBody, signature } = {}) {
    const secret = (process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
    if (!secret) {
      throw httpError(503, 'WEBHOOK_NOT_CONFIGURED', 'Webhook secret is not configured');
    }
    if (!rawBody) {
      throw httpError(400, 'VALIDATION_ERROR', 'A webhook body is required');
    }
    const valid = verifyWebhookSignature({ rawBody, signature, secret });
    if (!valid) {
      throw httpError(400, 'INVALID_WEBHOOK_SIGNATURE', 'Webhook signature could not be verified');
    }

    let event;
    try {
      event = JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody));
    } catch {
      throw httpError(400, 'VALIDATION_ERROR', 'Webhook body is not valid JSON');
    }

    const eventName = event?.event || null;
    const paymentEntity = event?.payload?.payment?.entity || null;
    const refundEntity = event?.payload?.refund?.entity || null;

    if (eventName === 'payment.captured') {
      return { received: true, event: eventName, handled: await this.applyCapturedPayment(paymentEntity) };
    }
    if (eventName === 'payment.failed') {
      return { received: true, event: eventName, handled: await this.applyFailedPayment(paymentEntity) };
    }
    if (eventName === 'refund.processed' || eventName === 'refund.failed') {
      return { received: true, event: eventName, handled: await this.applyRefundUpdate(refundEntity) };
    }

    return { received: true, event: eventName, handled: false };
  }

  /**
   * @param {string} razorpayOrderId
   * @returns {Promise<object|null>}
   */
  async findOrderByProviderOrderId(razorpayOrderId) {
    if (!razorpayOrderId) return null;
    const orders = await this.orderRepository.findAll(
      (order) => String(order.payment?.razorpayOrderId || '') === String(razorpayOrderId)
    );
    return orders[0] || null;
  }

  /**
   * @param {string} razorpayPaymentId
   * @returns {Promise<object|null>}
   */
  async findOrderByProviderPaymentId(razorpayPaymentId) {
    if (!razorpayPaymentId) return null;
    const orders = await this.orderRepository.findAll(
      (order) => String(order.payment?.razorpayPaymentId || '') === String(razorpayPaymentId)
    );
    return orders[0] || null;
  }

  async applyCapturedPayment(entity) {
    if (!entity?.order_id || !entity?.id) return false;
    const order = await this.findOrderByProviderOrderId(entity.order_id);
    if (!order) return false;

    const payment = normalizePayment(order);
    if (payment.status === PAYMENT_STATUS.PAID) return false;
    if (Number(entity.amount) !== Number(payment.amount)) {
      // A partial capture must never silently mark the order paid.
      return false;
    }

    const nextPayment = {
      ...payment,
      status: PAYMENT_STATUS.PAID,
      method: entity.method || 'Razorpay',
      razorpayPaymentId: entity.id,
      paidAt: entity.created_at
        ? new Date(Number(entity.created_at) * 1000).toISOString()
        : this.now(),
      failedAt: null,
      failureReason: '',
    };
    await this.orderRepository.update(order.id, { payment: nextPayment });
    return true;
  }

  async applyFailedPayment(entity) {
    if (!entity?.order_id) return false;
    const order = await this.findOrderByProviderOrderId(entity.order_id);
    if (!order) return false;

    const payment = normalizePayment(order);
    if (payment.status !== PAYMENT_STATUS.PENDING) return false;

    const nextPayment = {
      ...payment,
      status: PAYMENT_STATUS.FAILED,
      failedAt: this.now(),
      failureReason: String(entity.error_description || entity.error_reason || 'Payment failed').slice(0, 300),
    };
    await this.orderRepository.update(order.id, { payment: nextPayment });
    return true;
  }

  async applyRefundUpdate(entity) {
    if (!entity?.payment_id || !entity?.id) return false;
    const order = await this.findOrderByProviderPaymentId(entity.payment_id);
    if (!order) return false;

    const payment = normalizePayment(order);
    const status = mapProviderRefundStatus(entity.status);
    const existingIndex = payment.refunds.findIndex(
      (refund) => refund.razorpayRefundId === entity.id
    );

    let refunds;
    if (existingIndex >= 0) {
      if (payment.refunds[existingIndex].status === status) return false;
      refunds = payment.refunds.map((refund, index) =>
        index === existingIndex ? { ...refund, status, updatedAt: this.now() } : refund
      );
    } else {
      refunds = [
        ...payment.refunds,
        {
          id: generateId('rfd'),
          razorpayRefundId: entity.id,
          amount: Number(entity.amount || 0),
          currency: payment.currency,
          reason: 'Refund issued through the payment provider',
          status,
          createdBy: 'razorpay',
          createdByName: 'Razorpay',
          createdAt: this.now(),
        },
      ];
    }

    const nextPayment = {
      ...payment,
      refunds,
      status: resolveRefundedStatus(payment, refunds),
      updatedAt: this.now(),
    };
    await this.orderRepository.update(order.id, { payment: nextPayment });
    return true;
  }
}

const defaultPaymentService = new PaymentService();
export default defaultPaymentService;

// End of payments.service.js

// Service: Reconciles Razorpay transaction states with internal order payment records.
