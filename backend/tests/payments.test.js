import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { createHmac } from 'node:crypto';
import jwt from 'jsonwebtoken';
import express from 'express';

import { JsonStore } from './support/jsonStore.js';
import { AuthRepository } from '../src/modules/auth/auth.repository.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { CustomerRepository } from '../src/modules/customers/customer.repository.js';
import { RestaurantRepository } from '../src/modules/restaurants/restaurant.repository.js';
import { DeliveryRepository } from '../src/modules/delivery/delivery.repository.js';
import { MenuRepository } from '../src/modules/menus/menu.repository.js';
import { OrderRepository } from '../src/modules/orders/order.repository.js';
import { OrderService } from '../src/modules/orders/order.service.js';
import { AuditRepository } from '../src/modules/audit/audit.repository.js';
import { AuditService } from '../src/modules/audit/audit.service.js';
import { PaymentService } from '../src/modules/payments/payments.service.js';
import { PaymentController } from '../src/modules/payments/payments.controller.js';
import { createPaymentRouter } from '../src/modules/payments/payments.routes.js';
import { createAuthMiddleware } from '../src/middleware/auth.middleware.js';
import {
  createPaymentSignature,
  verifyPaymentSignature,
  verifyWebhookSignature,
} from '../src/modules/payments/payments.signature.js';
import {
  PAYMENT_STATUS,
  REFUND_STATUS,
  PAYMENT_AUDIT_ACTIONS,
} from '../src/constants/payments.js';

process.env.JWT_SECRET = 'test_jwt_secret_for_payments_suite_123456789';

const USER_PASSWORD = 'UserPass123!';

class FakeRazorpayClient {
  constructor() {
    this.keyId = 'rzp_test_fake_key';
    this.keySecret = 'fake_key_secret_for_tests';
    this.configured = true;
    this.orders = [];
    this.payments = new Map();
    this.refunds = [];
    this.sequence = 0;
  }

  isConfigured() {
    return this.configured;
  }

  getKeyId() {
    return this.keyId;
  }

  getKeySecret() {
    return this.keySecret;
  }

  getMode() {
    return 'test';
  }

  async createOrder({ amount, currency, receipt, notes }) {
    const record = {
      id: `order_fake_${++this.sequence}`,
      amount,
      currency,
      receipt,
      notes,
      status: 'created',
    };
    this.orders.push(record);
    return record;
  }

  async fetchPayment(paymentId) {
    const payment = this.payments.get(paymentId);
    if (!payment) {
      const err = new Error('Payment not found');
      err.statusCode = 400;
      err.code = 'RAZORPAY_REQUEST_REJECTED';
      throw err;
    }
    return payment;
  }

  async refund(paymentId, { amount, notes } = {}) {
    const refund = {
      id: `rfnd_fake_${++this.sequence}`,
      payment_id: paymentId,
      amount,
      notes,
      status: 'processed',
    };
    this.refunds.push(refund);
    return refund;
  }

  async fetchRefund(paymentId, refundId) {
    const refund = this.refunds.find(
      (entry) => entry.id === refundId && entry.payment_id === paymentId
    );
    if (!refund) {
      const err = new Error('Refund not found');
      err.statusCode = 400;
      err.code = 'RAZORPAY_REQUEST_REJECTED';
      throw err;
    }
    return refund;
  }

  addPayment({ id, orderId, amount, status = 'captured', method = 'card' }) {
    const payment = {
      id,
      order_id: orderId,
      amount,
      currency: 'INR',
      status,
      method,
    };
    this.payments.set(id, payment);
    return payment;
  }
}

describe('Payment signatures', () => {
  test('signs and verifies a checkout callback with a timing-safe compare', () => {
    const signature = createPaymentSignature({
      orderId: 'order_abc',
      paymentId: 'pay_abc',
      secret: 'secret',
    });
    assert.match(signature, /^[a-f0-9]{64}$/);
    assert.equal(
      verifyPaymentSignature({
        orderId: 'order_abc',
        paymentId: 'pay_abc',
        signature,
        secret: 'secret',
      }),
      true
    );
    assert.equal(
      verifyPaymentSignature({
        orderId: 'order_abc',
        paymentId: 'pay_abc',
        signature,
        secret: 'another-secret',
      }),
      false
    );
    assert.equal(
      verifyPaymentSignature({
        orderId: 'order_other',
        paymentId: 'pay_abc',
        signature,
        secret: 'secret',
      }),
      false
    );
    assert.equal(
      verifyPaymentSignature({ orderId: '', paymentId: '', signature: '', secret: '' }),
      false
    );
  });

  test('verifies a webhook signature over the raw body only', () => {
    const body = JSON.stringify({ event: 'payment.captured', payload: {} });
    const signature = createHmac('sha256', 'whsec_test').update(body).digest('hex');

    assert.equal(verifyWebhookSignature({ rawBody: body, signature, secret: 'whsec_test' }), true);
    assert.equal(
      verifyWebhookSignature({ rawBody: `${body} `, signature, secret: 'whsec_test' }),
      false
    );
    assert.equal(
      verifyWebhookSignature({ rawBody: body, signature, secret: 'wrong' }),
      false
    );
    assert.equal(verifyWebhookSignature({ rawBody: body, signature: '', secret: 'whsec_test' }), false);
  });
});

describe('Payments: checkout, refunds and webhooks', () => {
  let dataDir;
  let store;
  let authRepository;
  let authService;
  let customerRepository;
  let restaurantRepository;
  let deliveryRepository;
  let menuRepository;
  let orderRepository;
  let auditRepository;
  let auditService;
  let fakeRazorpay;
  let service;
  let orderService;

  let customerUser;
  let customerToken;
  let outsiderUser;
  let outsiderToken;
  let ownerUser;
  let ownerToken;
  let adminUser;
  let adminToken;
  let restaurantId;
  let server;
  let baseUrl;

  const uniqueEmail = (label) =>
    `${label}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}@zaykaa.test`;

  async function makeOrder(overrides = {}) {
    const total = overrides.total ?? 49900;
    return orderRepository.create({
      customerId: customerUser.id,
      customerName: customerUser.name,
      restaurantId,
      restaurantName: 'Spice Garden',
      status: 'Placed',
      items: [{ itemId: 'itm_1', name: 'Thali', quantity: 1, price: 45900 }],
      pricing: {
        subtotal: total - 5000,
        deliveryFee: 4000,
        tax: 1000,
        total,
      },
      payment: {
        provider: 'razorpay',
        method: null,
        status: PAYMENT_STATUS.PENDING,
        amount: total,
        currency: 'INR',
        razorpayOrderId: null,
        razorpayPaymentId: null,
        paidAt: null,
        failedAt: null,
        failureReason: '',
        refunds: [],
      },
      deliveryAddress: { street: '1 Test Lane', city: 'Bengaluru', pincode: '560001' },
      ...overrides,
    });
  }

  async function payOrder(order, { paymentId, status = 'captured' } = {}) {
    const id = paymentId || `pay_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const intent = await service.createIntent(order.id, customerUser);
    fakeRazorpay.addPayment({
      id,
      orderId: intent.razorpayOrderId,
      amount: intent.amount,
      status,
      method: 'card',
    });
    const payload = {
      razorpay_order_id: intent.razorpayOrderId,
      razorpay_payment_id: id,
      razorpay_signature: createPaymentSignature({
        orderId: intent.razorpayOrderId,
        paymentId: id,
        secret: fakeRazorpay.keySecret,
      }),
    };
    const result = await service.verifyPayment(order.id, customerUser, payload);
    return { ...result, intent, payload, paymentId: id };
  }

  async function api(pathname, { method = 'GET', token, body, headers } = {}) {
    const response = await fetch(`${baseUrl}${pathname}`, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(headers || {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const json = await response.json().catch(() => ({}));
    return { status: response.status, body: json };
  }

  before(async () => {
    dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'zaykaa-payments-'));
    store = new JsonStore(dataDir);
    authRepository = new AuthRepository(store);
    customerRepository = new CustomerRepository(store);
    restaurantRepository = new RestaurantRepository(store);
    deliveryRepository = new DeliveryRepository(store);
    menuRepository = new MenuRepository(store);
    orderRepository = new OrderRepository(store);
    auditRepository = new AuditRepository(store);
    auditService = new AuditService(auditRepository);
    authService = new AuthService(authRepository, customerRepository);
    fakeRazorpay = new FakeRazorpayClient();

    service = new PaymentService({
      orderRepository,
      restaurantRepository,
      deliveryRepository,
      auditService,
      razorpayClient: fakeRazorpay,
    });
    orderService = new OrderService(
      orderRepository,
      restaurantRepository,
      deliveryRepository,
      menuRepository,
      customerRepository
    );

    const customer = await authService.register({
      name: 'Priya Sharma',
      email: uniqueEmail('priya.pay'),
      password: USER_PASSWORD,
      phone: '9876500011',
      role: 'customer',
    });
    customerUser = customer.user;
    customerToken = customer.token;

    const outsider = await authService.register({
      name: 'Nosy Neighbour',
      email: uniqueEmail('nosy.pay'),
      password: USER_PASSWORD,
      phone: '9876500012',
      role: 'customer',
    });
    outsiderUser = outsider.user;
    outsiderToken = outsider.token;

    const owner = await authService.register({
      name: 'Ravi Owner',
      email: uniqueEmail('owner.pay'),
      password: USER_PASSWORD,
      phone: '9876500013',
      role: 'restaurant',
    });
    ownerUser = owner.user;
    ownerToken = owner.token;

    adminUser = await authRepository.create({
      name: 'Trust Admin',
      email: uniqueEmail('admin.pay'),
      phone: '9876500014',
      role: 'admin',
      passwordHash: 'not-used',
      isSuspended: false,
    });
    adminToken = jwt.sign({ id: adminUser.id, role: 'admin' }, process.env.JWT_SECRET, {
      expiresIn: '1h',
    });

    restaurantId = 'rest_payments_1';
    await store.create('restaurants', {
      id: restaurantId,
      ownerId: ownerUser.id,
      name: 'Spice Garden',
      isOpen: true,
    });

    const authMiddleware = createAuthMiddleware(authRepository);
    const app = express();
    app.use(
      express.json({
        verify: (req, _res, buf) => {
          if ((req.originalUrl || '').split('?')[0] === '/api/payments/webhook') {
            req.rawBody = Buffer.from(buf);
          }
        },
      })
    );
    app.use('/api/payments', createPaymentRouter(new PaymentController(service), authMiddleware));
    // eslint-disable-next-line no-unused-vars
    app.use((err, req, res, next) => {
      const statusCode = err.statusCode || 500;
      res.status(statusCode).json({
        success: false,
        error: {
          code: err.code || 'INTERNAL_SERVER_ERROR',
          message: err.message,
          ...(err.details ? { details: err.details } : {}),
        },
      });
    });

    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    delete process.env.RAZORPAY_WEBHOOK_SECRET;
    if (server) await new Promise((resolve) => server.close(resolve));
    await fs.rm(dataDir, { recursive: true, force: true });
  });

  test('config exposes the publishable key but never the secret', () => {
    const config = service.getConfig();
    assert.equal(config.provider, 'razorpay');
    assert.equal(config.enabled, true);
    assert.equal(config.keyId, fakeRazorpay.keyId);
    assert.equal(config.mode, 'test');
    assert.equal(config.currency, 'INR');
    assert.equal(Object.hasOwn(config, 'keySecret'), false);
    assert.doesNotMatch(JSON.stringify(config), /fake_key_secret_for_tests/);
  });

  test('payments are disabled cleanly when no keys are configured', async () => {
    const unconfigured = new PaymentService({
      orderRepository,
      restaurantRepository,
      deliveryRepository,
      auditService,
      razorpayClient: new FakeRazorpayClient(),
    });
    unconfigured.razorpayClient.configured = false;

    assert.equal(unconfigured.getConfig().enabled, false);
    assert.equal(unconfigured.getConfig().keyId, null);

    const order = await makeOrder();
    await assert.rejects(
      () => unconfigured.createIntent(order.id, customerUser),
      (err) => err.statusCode === 503 && err.code === 'PAYMENTS_NOT_CONFIGURED'
    );
  });

  test('creates a Razorpay order for the exact server-side total and reuses it', async () => {
    const order = await makeOrder({ total: 74850 });
    const before = fakeRazorpay.orders.length;

    const intent = await service.createIntent(order.id, customerUser);
    assert.equal(intent.amount, 74850);
    assert.equal(intent.keyId, fakeRazorpay.keyId);
    assert.match(intent.razorpayOrderId, /^order_fake_/);
    assert.equal(fakeRazorpay.orders.length, before + 1);
    assert.equal(fakeRazorpay.orders.at(-1).amount, 74850);

    const stored = await orderRepository.findById(order.id);
    assert.equal(stored.payment.razorpayOrderId, intent.razorpayOrderId);
    assert.equal(stored.payment.status, PAYMENT_STATUS.PENDING);

    const again = await service.createIntent(order.id, customerUser);
    assert.equal(again.razorpayOrderId, intent.razorpayOrderId);
    assert.equal(again.reused, true);
    assert.equal(fakeRazorpay.orders.length, before + 1);
  });

  test('only the customer who owns the order can start or verify a payment', async () => {
    const order = await makeOrder();

    await assert.rejects(
      () => service.createIntent(order.id, outsiderUser),
      (err) => err.statusCode === 403 && err.code === 'FORBIDDEN'
    );
    await assert.rejects(
      () => service.createIntent(order.id, adminUser),
      (err) => err.statusCode === 403 && err.code === 'FORBIDDEN'
    );
    await assert.rejects(
      () => service.createIntent(order.id, ownerUser),
      (err) => err.statusCode === 403 && err.code === 'FORBIDDEN'
    );
  });

  test('a paid order carries the verified payment details', async () => {
    const order = await makeOrder();
    const paid = await payOrder(order);

    assert.equal(paid.payment.status, PAYMENT_STATUS.PAID);
    assert.equal(paid.payment.razorpayPaymentId, paid.paymentId);
    assert.equal(paid.payment.method, 'card');
    assert.ok(paid.payment.paidAt);

    const stored = await orderRepository.findById(order.id);
    assert.equal(stored.payment.status, PAYMENT_STATUS.PAID);
    assert.equal(stored.payment.amount, stored.pricing.total);
  });

  test('verifying the same payment twice is idempotent', async () => {
    const order = await makeOrder();
    const paid = await payOrder(order);

    const repeat = await service.verifyPayment(order.id, customerUser, paid.payload);
    assert.equal(repeat.alreadyVerified, true);
    assert.equal(repeat.payment.status, PAYMENT_STATUS.PAID);
    assert.equal(repeat.payment.razorpayPaymentId, paid.paymentId);
  });

  test('a paid order cannot be paid again with a different payment', async () => {
    const order = await makeOrder();
    const paid = await payOrder(order);

    const otherPaymentId = `${paid.paymentId}_other`;
    fakeRazorpay.addPayment({
      id: otherPaymentId,
      orderId: paid.intent.razorpayOrderId,
      amount: paid.intent.amount,
    });

    await assert.rejects(
      () =>
        service.verifyPayment(order.id, customerUser, {
          razorpay_order_id: paid.intent.razorpayOrderId,
          razorpay_payment_id: otherPaymentId,
          razorpay_signature: createPaymentSignature({
            orderId: paid.intent.razorpayOrderId,
            paymentId: otherPaymentId,
            secret: fakeRazorpay.keySecret,
          }),
        }),
      (err) => err.statusCode === 409 && err.code === 'ORDER_ALREADY_PAID'
    );
  });

  test('rejects forged signatures, mismatched orders and wrong amounts', async () => {
    const order = await makeOrder();
    const intent = await service.createIntent(order.id, customerUser);
    const paymentId = `pay_forged_${Date.now()}`;
    fakeRazorpay.addPayment({
      id: paymentId,
      orderId: intent.razorpayOrderId,
      amount: intent.amount,
    });

    await assert.rejects(
      () =>
        service.verifyPayment(order.id, customerUser, {
          razorpay_order_id: intent.razorpayOrderId,
          razorpay_payment_id: paymentId,
          razorpay_signature: '0'.repeat(64),
        }),
      (err) => err.statusCode === 400 && err.code === 'INVALID_PAYMENT_SIGNATURE'
    );

    const validSignature = createPaymentSignature({
      orderId: intent.razorpayOrderId,
      paymentId,
      secret: fakeRazorpay.keySecret,
    });

    // Unknown fields are rejected rather than silently ignored.
    await assert.rejects(
      () =>
        service.verifyPayment(order.id, customerUser, {
          razorpay_order_id: intent.razorpayOrderId,
          razorpay_payment_id: paymentId,
          razorpay_signature: validSignature,
          amount: intent.amount,
        }),
      (err) => err.statusCode === 400 && err.code === 'VALIDATION_ERROR'
    );

    await assert.rejects(
      () =>
        service.verifyPayment(order.id, customerUser, {
          razorpay_order_id: 'order_someone_else',
          razorpay_payment_id: paymentId,
          razorpay_signature: validSignature,
        }),
      (err) => err.statusCode === 400 && err.code === 'PAYMENT_ORDER_MISMATCH'
    );

    // Provider reports a different amount than the order total.
    fakeRazorpay.addPayment({
      id: `${paymentId}_short`,
      orderId: intent.razorpayOrderId,
      amount: intent.amount - 100,
    });
    const shortPaymentId = `${paymentId}_short`;
    await assert.rejects(
      () =>
        service.verifyPayment(order.id, customerUser, {
          razorpay_order_id: intent.razorpayOrderId,
          razorpay_payment_id: shortPaymentId,
          razorpay_signature: createPaymentSignature({
            orderId: intent.razorpayOrderId,
            paymentId: shortPaymentId,
            secret: fakeRazorpay.keySecret,
          }),
        }),
      (err) => err.statusCode === 400 && err.code === 'PAYMENT_AMOUNT_MISMATCH'
    );

    // Provider reports the payment is not captured.
    const failedId = `${paymentId}_failed`;
    fakeRazorpay.addPayment({
      id: failedId,
      orderId: intent.razorpayOrderId,
      amount: intent.amount,
      status: 'failed',
    });
    await assert.rejects(
      () =>
        service.verifyPayment(order.id, customerUser, {
          razorpay_order_id: intent.razorpayOrderId,
          razorpay_payment_id: failedId,
          razorpay_signature: createPaymentSignature({
            orderId: intent.razorpayOrderId,
            paymentId: failedId,
            secret: fakeRazorpay.keySecret,
          }),
        }),
      (err) => err.statusCode === 402 && err.code === 'PAYMENT_NOT_CAPTURED'
    );
  });

  test('a cancelled order cannot be paid', async () => {
    const order = await makeOrder({ status: 'Cancelled' });
    await assert.rejects(
      () => service.createIntent(order.id, customerUser),
      (err) => err.statusCode === 409 && err.code === 'ORDER_NOT_PAYABLE'
    );
  });

  test('admin-only refunds require a reason and are capped at the paid amount', async () => {
    const order = await makeOrder();
    await payOrder(order);

    await assert.rejects(
      () => service.refund(order.id, customerUser, { reason: 'please refund' }),
      (err) => err.statusCode === 403 && err.code === 'FORBIDDEN'
    );

    await assert.rejects(
      () => service.refund(order.id, adminUser, { reason: 'no' }),
      (err) => err.statusCode === 400 && err.code === 'VALIDATION_ERROR'
    );

    await assert.rejects(
      () => service.refund(order.id, adminUser, { amount: 999999999, reason: 'too much money' }),
      (err) => err.statusCode === 400 && err.code === 'REFUND_EXCEEDS_PAYMENT'
    );

    await assert.rejects(
      () =>
        service.refund(order.id, adminUser, {
          amount: 100000,
          reason: 'valid reason but too much',
        }),
      (err) => err.statusCode === 400 && err.code === 'REFUND_EXCEEDS_PAYMENT'
    );
  });

  test('a provider-rejected refund is actionable and leaves the order untouched', async () => {
    const order = await makeOrder({ total: 12000 });
    await payOrder(order);

    const rejecting = new PaymentService({
      orderRepository,
      restaurantRepository,
      deliveryRepository,
      auditService,
      razorpayClient: {
        isConfigured: () => true,
        getKeyId: () => fakeRazorpay.keyId,
        getKeySecret: () => fakeRazorpay.keySecret,
        getMode: () => 'test',
        refund: async () => {
          const err = new Error('invalid request sent');
          err.statusCode = 400;
          err.code = 'RAZORPAY_REQUEST_REJECTED';
          err.details = { provider: 'razorpay', providerStatus: 400 };
          throw err;
        },
      },
    });

    await assert.rejects(
      () => rejecting.refund(order.id, adminUser, { reason: 'Trying a full refund' }),
      (err) =>
        err.statusCode === 400 &&
        err.code === 'REFUND_REJECTED_BY_PROVIDER' &&
        /net of Razorpay fees/.test(err.message)
    );

    const stored = await orderRepository.findById(order.id);
    assert.equal(stored.payment.refunds.length, 0);
    assert.equal(stored.payment.status, PAYMENT_STATUS.PAID);
  });

  test('partial and full refunds update the order and write an audit entry', async () => {
    const order = await makeOrder({ total: 50000 });
    const paid = await payOrder(order);

    const partial = await service.refund(order.id, adminUser, {
      amount: 20000,
      reason: 'Missing item verified with restaurant',
    });
    assert.equal(partial.payment.status, PAYMENT_STATUS.PARTIALLY_REFUNDED);
    assert.equal(partial.payment.refunds.length, 1);
    assert.equal(partial.payment.refunds[0].amount, 20000);
    assert.equal(partial.payment.refunds[0].status, REFUND_STATUS.PROCESSED);
    assert.equal(partial.payment.refunds[0].createdBy, adminUser.id);
    assert.equal(fakeRazorpay.refunds.at(-1).payment_id, paid.paymentId);

    const logs = await auditRepository.findAll(
      (row) => row.action === PAYMENT_AUDIT_ACTIONS.REFUND_CREATED && row.targetId === order.id
    );
    assert.equal(logs.length, 1);
    assert.equal(logs[0].actorId, adminUser.id);
    assert.match(logs[0].reason, /Missing item/);
    assert.equal(logs[0].metadata.amount, 20000);

    const rest = await service.refund(order.id, adminUser, {
      reason: 'Remaining balance refunded to original method',
    });
    assert.equal(rest.payment.status, PAYMENT_STATUS.REFUNDED);
    assert.equal(rest.payment.refunds.length, 2);
    assert.equal(rest.payment.refunds[1].amount, 30000);

    await assert.rejects(
      () => service.refund(order.id, adminUser, { reason: 'trying to refund twice' }),
      (err) => err.statusCode === 409 && err.code === 'NOT_REFUNDABLE'
    );
  });

  test('an unpaid order cannot be refunded', async () => {
    const order = await makeOrder();
    await assert.rejects(
      () => service.refund(order.id, adminUser, { reason: 'nothing was paid here' }),
      (err) => err.statusCode === 409 && err.code === 'NOT_REFUNDABLE'
    );
  });

  test('cancelling or rejecting a paid order marks the refund as pending', async () => {
    const cancelledOrder = await makeOrder();
    await payOrder(cancelledOrder);
    const cancelled = await orderService.cancelOrder(
      cancelledOrder.id,
      customerUser.id,
      'Changed my mind'
    );
    assert.equal(cancelled.status, 'Cancelled');
    assert.equal(cancelled.payment.status, PAYMENT_STATUS.REFUND_PENDING);

    const rejectedOrder = await makeOrder();
    await payOrder(rejectedOrder);
    const rejected = await orderService.updateOrderStatus(
      rejectedOrder.id,
      ownerUser.id,
      'Rejected'
    );
    assert.equal(rejected.status, 'Rejected');
    assert.equal(rejected.payment.status, PAYMENT_STATUS.REFUND_PENDING);

    // A partly refunded order still has a balance to return.
    const partialOrder = await makeOrder();
    await payOrder(partialOrder);
    await service.refund(partialOrder.id, adminUser, {
      amount: 10000,
      reason: 'Missing item refunded before cancellation',
    });
    const partialCancelled = await orderService.cancelOrder(
      partialOrder.id,
      customerUser.id,
      'Cancelled after a partial refund'
    );
    assert.equal(partialCancelled.payment.status, PAYMENT_STATUS.REFUND_PENDING);
    assert.equal(partialCancelled.payment.refunds.length, 1);
  });

  test('webhooks refuse to run without a configured secret', async () => {
    delete process.env.RAZORPAY_WEBHOOK_SECRET;
    await assert.rejects(
      () => service.handleWebhook({ rawBody: '{}', signature: 'abc' }),
      (err) => err.statusCode === 503 && err.code === 'WEBHOOK_NOT_CONFIGURED'
    );
  });

  test('a webhook with an invalid signature changes nothing', async () => {
    process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec_test_secret';
    await assert.rejects(
      () => service.handleWebhook({ rawBody: '{"event":"payment.captured"}', signature: 'bad' }),
      (err) => err.statusCode === 400 && err.code === 'INVALID_WEBHOOK_SIGNATURE'
    );
  });

  test('payment.captured marks the matching order paid exactly once', async () => {
    process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec_test_secret';
    const order = await makeOrder({ total: 32000 });
    const intent = await service.createIntent(order.id, customerUser);

    const event = {
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: `pay_webhook_${Date.now()}`,
            order_id: intent.razorpayOrderId,
            amount: 32000,
            currency: 'INR',
            status: 'captured',
            method: 'upi',
            created_at: Math.floor(Date.now() / 1000),
          },
        },
      },
    };
    const rawBody = JSON.stringify(event);
    const signature = createHmac('sha256', 'whsec_test_secret').update(rawBody).digest('hex');

    const first = await service.handleWebhook({ rawBody, signature });
    assert.equal(first.handled, true);

    const stored = await orderRepository.findById(order.id);
    assert.equal(stored.payment.status, PAYMENT_STATUS.PAID);
    assert.equal(stored.payment.method, 'upi');

    const second = await service.handleWebhook({ rawBody, signature });
    assert.equal(second.handled, false);
  });

  test('payment.failed only downgrades a pending payment', async () => {
    process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec_test_secret';
    const order = await makeOrder();
    const intent = await service.createIntent(order.id, customerUser);

    const event = {
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: 'pay_failed_webhook',
            order_id: intent.razorpayOrderId,
            error_description: 'Card declined',
          },
        },
      },
    };
    const rawBody = JSON.stringify(event);
    const signature = createHmac('sha256', 'whsec_test_secret').update(rawBody).digest('hex');
    await service.handleWebhook({ rawBody, signature });

    const stored = await orderRepository.findById(order.id);
    assert.equal(stored.payment.status, PAYMENT_STATUS.FAILED);
    assert.match(stored.payment.failureReason, /Card declined/);
  });

  test('refund.processed keeps the order in sync with the provider', async () => {
    process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec_test_secret';
    const order = await makeOrder({ total: 40000 });
    const paid = await payOrder(order);

    const event = {
      event: 'refund.processed',
      payload: {
        refund: {
          entity: {
            id: `rfnd_webhook_${Date.now()}`,
            payment_id: paid.paymentId,
            amount: 40000,
            status: 'processed',
          },
        },
      },
    };
    const rawBody = JSON.stringify(event);
    const signature = createHmac('sha256', 'whsec_test_secret').update(rawBody).digest('hex');
    const result = await service.handleWebhook({ rawBody, signature });
    assert.equal(result.handled, true);

    const stored = await orderRepository.findById(order.id);
    assert.equal(stored.payment.status, PAYMENT_STATUS.REFUNDED);
    assert.equal(stored.payment.refunds.length, 1);
    assert.equal(stored.payment.refunds[0].razorpayRefundId, event.payload.refund.entity.id);
  });

  test('an unknown webhook event is acknowledged without changes', async () => {
    process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec_test_secret';
    const rawBody = JSON.stringify({ event: 'payment.authorized', payload: {} });
    const signature = createHmac('sha256', 'whsec_test_secret').update(rawBody).digest('hex');
    const result = await service.handleWebhook({ rawBody, signature });
    assert.equal(result.received, true);
    assert.equal(result.handled, false);
  });

  test('HTTP: intent and verify are customer-only and reject anonymous callers', async () => {
    const anonymous = await api('/api/payments/config');
    assert.equal(anonymous.status, 401);

    const order = await makeOrder();
    const forbidden = await api(`/api/payments/orders/${order.id}/intent`, {
      method: 'POST',
      token: outsiderToken,
      body: {},
    });
    assert.equal(forbidden.status, 403);

    const restaurantAttempt = await api(`/api/payments/orders/${order.id}/intent`, {
      method: 'POST',
      token: ownerToken,
      body: {},
    });
    assert.equal(restaurantAttempt.status, 403);

    const created = await api(`/api/payments/orders/${order.id}/intent`, {
      method: 'POST',
      token: customerToken,
      body: {},
    });
    assert.equal(created.status, 201);
    assert.match(created.body.data.razorpayOrderId, /^order_fake_/);

    const status = await api(`/api/payments/orders/${order.id}`, { token: customerToken });
    assert.equal(status.status, 200);
    assert.equal(status.body.data.payment.status, PAYMENT_STATUS.PENDING);

    const outsiderStatus = await api(`/api/payments/orders/${order.id}`, {
      token: outsiderToken,
    });
    assert.equal(outsiderStatus.status, 403);
  });

  test('HTTP: only an admin can issue a refund', async () => {
    const order = await makeOrder({ total: 25000 });
    await payOrder(order);

    const customerAttempt = await api(`/api/payments/orders/${order.id}/refund`, {
      method: 'POST',
      token: customerToken,
      body: { amount: 25000, reason: 'Customer trying to self-refund' },
    });
    assert.equal(customerAttempt.status, 403);

    const adminRefund = await api(`/api/payments/orders/${order.id}/refund`, {
      method: 'POST',
      token: adminToken,
      body: { amount: 25000, reason: 'Verified undelivered order' },
    });
    assert.equal(adminRefund.status, 201);
    assert.equal(adminRefund.body.data.payment.status, PAYMENT_STATUS.REFUNDED);
  });

  test('HTTP: the webhook verifies the raw signature and needs no bearer token', async () => {
    process.env.RAZORPAY_WEBHOOK_SECRET = 'whsec_http_test';
    const order = await makeOrder({ total: 18000 });
    const intent = await service.createIntent(order.id, customerUser);

    const event = {
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: `pay_http_${Date.now()}`,
            order_id: intent.razorpayOrderId,
            amount: 18000,
            currency: 'INR',
            status: 'captured',
            method: 'card',
            created_at: Math.floor(Date.now() / 1000),
          },
        },
      },
    };
    const rawBody = JSON.stringify(event);
    const signature = createHmac('sha256', 'whsec_http_test').update(rawBody).digest('hex');

    const rejected = await api('/api/payments/webhook', {
      method: 'POST',
      body: event,
      headers: { 'x-razorpay-signature': 'not-the-signature' },
    });
    assert.equal(rejected.status, 400);
    assert.equal(rejected.body.error.code, 'INVALID_WEBHOOK_SIGNATURE');

    const accepted = await api('/api/payments/webhook', {
      method: 'POST',
      body: event,
      headers: { 'x-razorpay-signature': signature },
    });
    assert.equal(accepted.status, 200);
    assert.equal(accepted.body.data.handled, true);
  });

  test('HTTP: the callback URL forwards provider results to the customer page', async () => {
    const getResponse = await fetch(
      `${baseUrl}/api/payments/callback?orderId=ord_cb&razorpay_order_id=order_cb&razorpay_payment_id=pay_cb&razorpay_signature=sig_cb`,
      { redirect: 'manual' }
    );
    assert.equal(getResponse.status, 302);
    const location = getResponse.headers.get('location');
    assert.match(location, /^\/customer\/payment-callback\?/);
    const params = new URLSearchParams(location.split('?')[1]);
    assert.equal(params.get('orderId'), 'ord_cb');
    assert.equal(params.get('razorpay_order_id'), 'order_cb');
    assert.equal(params.get('razorpay_payment_id'), 'pay_cb');
    assert.equal(params.get('razorpay_signature'), 'sig_cb');

    // Razorpay documents a POST for callback URLs and may nest failures.
    const postResponse = await fetch(`${baseUrl}/api/payments/callback?orderId=ord_cb`, {
      method: 'POST',
      redirect: 'manual',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        error: { code: 'BAD_REQUEST_ERROR', description: 'Payment failed at the bank' },
      }),
    });
    assert.equal(postResponse.status, 302);
    const postParams = new URLSearchParams(postResponse.headers.get('location').split('?')[1]);
    assert.equal(postParams.get('orderId'), 'ord_cb');
    assert.equal(postParams.get('error_code'), 'BAD_REQUEST_ERROR');
    assert.equal(postParams.get('error_description'), 'Payment failed at the bank');
  });

  test('concurrent intent requests reuse a single provider order', async () => {
    const order = await makeOrder({ total: 30000 });
    const before = fakeRazorpay.orders.length;

    const [first, second] = await Promise.all([
      service.createIntent(order.id, customerUser),
      service.createIntent(order.id, customerUser),
    ]);

    assert.equal(fakeRazorpay.orders.length, before + 1);
    assert.equal(first.razorpayOrderId, second.razorpayOrderId);
  });

  test('a refund idempotency key makes retries and double-clicks safe', async () => {
    const order = await makeOrder({ total: 40000 });
    await payOrder(order);
    const before = fakeRazorpay.refunds.length;
    const key = 'refund-request-abc-123';

    const first = await service.refund(order.id, adminUser, {
      amount: 10000,
      reason: 'Damaged item verified with photos',
      idempotencyKey: key,
    });
    const replay = await service.refund(order.id, adminUser, {
      amount: 10000,
      reason: 'Damaged item verified with photos',
      idempotencyKey: key,
    });

    assert.equal(fakeRazorpay.refunds.length, before + 1);
    assert.equal(replay.refund.id, first.refund.id);
    assert.equal(replay.idempotentReplay, true);

    const stored = await orderRepository.findById(order.id);
    assert.equal(stored.payment.refunds.length, 1);
  });

  test('concurrent refunds with the same idempotency key issue one provider refund', async () => {
    const order = await makeOrder({ total: 40000 });
    await payOrder(order);
    const before = fakeRazorpay.refunds.length;

    const payload = {
      amount: 10000,
      reason: 'Duplicate submission from a double click',
      idempotencyKey: 'refund-request-double-click',
    };
    const [first, second] = await Promise.all([
      service.refund(order.id, adminUser, payload),
      service.refund(order.id, adminUser, payload),
    ]);

    assert.equal(fakeRazorpay.refunds.length, before + 1);
    assert.equal(first.refund.id, second.refund.id);
  });

  test('reconciliation finishes a refund whose webhook never arrived', async () => {
    const order = await makeOrder({ total: 25000 });
    const paid = await payOrder(order);
    const providerRefundId = 'rfnd_stuck_1';

    // The provider accepted the refund but the webhook was lost, leaving the
    // local record stuck in Processing.
    fakeRazorpay.refunds.push({
      id: providerRefundId,
      payment_id: paid.paymentId,
      amount: 25000,
      status: 'pending',
    });
    const stored = await orderRepository.findById(order.id);
    await orderRepository.update(order.id, {
      payment: {
        ...stored.payment,
        status: PAYMENT_STATUS.REFUND_PENDING,
        refunds: [
          {
            id: 'rfd_local_stuck',
            razorpayRefundId: providerRefundId,
            amount: 25000,
            currency: 'INR',
            reason: 'Lost webhook refund',
            status: REFUND_STATUS.PROCESSING,
            createdBy: adminUser.id,
            createdAt: new Date().toISOString(),
          },
        ],
      },
    });

    fakeRazorpay.refunds.find((entry) => entry.id === providerRefundId).status = 'processed';
    const summary = await service.reconcilePendingRefunds();

    assert.equal(summary.scanned, 1);
    assert.equal(summary.updated, 1);
    assert.equal(summary.failed, 0);

    const finalOrder = await orderRepository.findById(order.id);
    assert.equal(finalOrder.payment.status, PAYMENT_STATUS.REFUNDED);
    assert.equal(finalOrder.payment.refunds[0].status, REFUND_STATUS.PROCESSED);
  });
});

// Test Suite: Tests payment order creation, HMAC signature verification, and callbacks.
