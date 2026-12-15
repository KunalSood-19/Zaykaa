/**
 * @file rescue.service.js
 * @description Zaykaa Rescue: a cancelled meal is confirmed fresh by the kitchen
 * and re-offered to another customer at a discount for pickup.
 *
 * The lifecycle is deliberately narrow:
 *   cancelled order -> pending (kitchen confirms) -> available -> reserved
 *   -> paid pickup -> collected
 * Anything unpicked or unpaid falls back to available or expires, and the
 * original customer's refund is never clawed back.
 */
import defaultRescueRepository from './rescue.repository.js';
import defaultOrderRepository from '../orders/order.repository.js';
import defaultRestaurantRepository from '../restaurants/restaurant.repository.js';
import defaultCustomerRepository from '../customers/customer.repository.js';
import defaultWalletService from '../wallet/wallet.service.js';
import {
  RESCUE_POLICY,
  RESCUE_STATUS,
  WALLET_REASONS,
} from '../../constants/rescue.js';
import {
  PAYMENT_CURRENCY,
  PAYMENT_PROVIDER,
  PAYMENT_STATUS,
} from '../../constants/payments.js';
import { ORDER_STATUS } from '../../constants/orderStatus.js';

function httpError(statusCode, code, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

const PICKUP_CODE_DIGITS = 6;

/** Six digits that are easy to read out at a counter. */
function buildPickupCode() {
  return String(Math.floor(100000 + Math.random() * 900000)).slice(0, PICKUP_CODE_DIGITS);
}

function minutesFrom(iso, minutes) {
  return new Date(new Date(iso).getTime() + minutes * 60 * 1000).toISOString();
}

function isPast(iso, now) {
  return !iso || new Date(iso).getTime() <= new Date(now).getTime();
}

/** Public shape: never leak the buyer, the pickup code or internal flags. */
function toPublicOffer(offer, restaurant) {
  const savings = Math.max(0, Number(offer.originalSubtotal) - Number(offer.rescuePrice));
  return {
    id: offer.id,
    restaurantId: offer.restaurantId,
    restaurantName: restaurant?.name || offer.restaurantName || 'Zaykaa kitchen',
    restaurantAddress: restaurant?.address || null,
    location: restaurant?.location || null,
    items: offer.items,
    originalSubtotal: offer.originalSubtotal,
    rescuePrice: offer.rescuePrice,
    pricePercent: offer.pricePercent,
    savings,
    savingsPercent:
      offer.originalSubtotal > 0 ? Math.round((savings / offer.originalSubtotal) * 100) : 0,
    dietaryTags: offer.dietaryTags || [],
    fulfilment: RESCUE_POLICY.FULFILMENT,
    status: offer.status,
    expiresAt: offer.expiresAt,
    createdAt: offer.createdAt,
  };
}

export class RescueService {
  /**
   * @param {{
   *   repository?: object,
   *   orderRepository?: object,
   *   restaurantRepository?: object,
   *   customerRepository?: object,
   *   now?: Function
   * }} [deps]
   */
  constructor({
    repository = defaultRescueRepository,
    orderRepository = defaultOrderRepository,
    restaurantRepository = defaultRestaurantRepository,
    customerRepository = defaultCustomerRepository,
    walletService = null,
    now = () => new Date().toISOString(),
  } = {}) {
    this.repository = repository;
    this.orderRepository = orderRepository;
    this.restaurantRepository = restaurantRepository;
    this.customerRepository = customerRepository;
    this.walletService = walletService;
    this.now = now;
  }

  /**
   * Offers a cancelled meal to the rescue queue. The kitchen still has to
   * confirm the food is packed and fresh before anyone can buy it.
   *
   * @param {object} order cancelled order
   * @returns {Promise<object|null>}
   */
  async createOfferForCancellation(order) {
    if (!order || order.isRescue === true) return null;
    if (!order.cancellation?.rescueEligible) return null;

    const existing = await this.repository.findBySourceOrderId(order.id);
    if (existing) return existing;

    const restaurant = await this.restaurantRepository.findById(order.restaurantId);
    if (!restaurant) return null;
    if (restaurant.rescueSettings?.enabled === false) return null;

    const percent = this.resolvePricePercent(restaurant);
    const subtotal = Number(order.pricing?.subtotal) || 0;
    if (subtotal <= 0) return null;
    const now = this.now();

    const offer = await this.repository.create({
      sourceOrderId: order.id,
      sourceCustomerId: order.customerId,
      restaurantId: order.restaurantId,
      restaurantName: order.restaurantName || restaurant.name,
      items: (order.items || []).map((item) => ({
        itemId: item.itemId,
        name: item.name,
        quantity: item.quantity,
        price: item.price,
      })),
      originalSubtotal: subtotal,
      pricePercent: percent,
      rescuePrice: Math.round((subtotal * percent) / 100),
      status: RESCUE_STATUS.PENDING,
      dietaryTags: Array.isArray(restaurant.dietaryTags) ? restaurant.dietaryTags : [],
      expiresAt: null,
      freshnessConfirmedAt: null,
      reservation: null,
      paidAt: null,
      collectedAt: null,
      createdAt: now,
      updatedAt: now,
    });
    return offer;
  }

  /**
   * @param {object} restaurant
   * @returns {number} 60-70
   */
  resolvePricePercent(restaurant) {
    const configured = Number(restaurant?.rescueSettings?.discountPercent);
    if (
      Number.isInteger(configured) &&
      configured >= RESCUE_POLICY.MIN_PRICE_PERCENT &&
      configured <= RESCUE_POLICY.MAX_PRICE_PERCENT
    ) {
      return configured;
    }
    return RESCUE_POLICY.DEFAULT_PRICE_PERCENT;
  }

  /**
   * Expires stale offers and releases abandoned reservations. Cheap enough to
   * run on every read, and also safe to call from a timer.
   *
   * @returns {Promise<{ expired: number, released: number }>}
   */
  async sweep() {
    return this.repository.serialize(async () => {
      const offers = await this.repository.findAll();
      const now = this.now();
      let expired = 0;
      let released = 0;

      for (const offer of offers) {
        const patch = {};
        if (
          offer.status === RESCUE_STATUS.AVAILABLE &&
          offer.expiresAt &&
          isPast(offer.expiresAt, now)
        ) {
          patch.status = RESCUE_STATUS.EXPIRED;
          expired += 1;
        }
        if (offer.status === RESCUE_STATUS.RESERVED && offer.reservation && !offer.paidAt) {
          if (isPast(offer.reservation.expiresAt, now)) {
            patch.reservation = null;
            patch.paidAt = null;
            released += 1;
            if (offer.expiresAt && isPast(offer.expiresAt, now)) {
              patch.status = RESCUE_STATUS.EXPIRED;
            } else {
              patch.status = RESCUE_STATUS.AVAILABLE;
            }
            // Release the unpaid pickup order so it cannot be paid later.
            if (offer.reservation.orderId) {
              const rescueOrder = await this.orderRepository.findById(offer.reservation.orderId);
              if (rescueOrder && rescueOrder.payment?.status !== PAYMENT_STATUS.PAID) {
                await this.orderRepository.update(rescueOrder.id, {
                  status: ORDER_STATUS.CANCELLED,
                  cancellationReason: 'Rescue reservation expired',
                  updatedAt: now,
                });
              }
            }
          }
        }
        if (Object.keys(patch).length > 0) {
          await this.repository.updateUnlocked(offer.id, { ...patch, updatedAt: now });
        }
      }

      return { expired, released };
    });
  }

  /**
   * Public browsing. Guests can see what is available; only the buyer identity
   * is hidden, and expired rows are skipped.
   *
   * @param {{ restaurantId?: string, limit?: number }} [filters]
   * @returns {Promise<Array<object>>}
   */
  async listPublicOffers({ restaurantId, limit = 50 } = {}) {
    await this.sweep();
    const now = this.now();
    const offers = await this.repository.findAll((row) => {
      if (row.status !== RESCUE_STATUS.AVAILABLE) return false;
      if (!row.expiresAt || isPast(row.expiresAt, now)) return false;
      if (restaurantId && row.restaurantId !== restaurantId) return false;
      return true;
    });

    offers.sort((a, b) => new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime());
    const limited = offers.slice(0, Math.max(1, Math.min(100, Number(limit) || 50)));

    const restaurantCache = new Map();
    const results = [];
    for (const offer of limited) {
      if (!restaurantCache.has(offer.restaurantId)) {
        restaurantCache.set(
          offer.restaurantId,
          await this.restaurantRepository.findById(offer.restaurantId)
        );
      }
      const restaurant = restaurantCache.get(offer.restaurantId);
      if (restaurant?.rescueSettings?.enabled === false) continue;
      results.push(toPublicOffer(offer, restaurant));
    }
    return results;
  }

  /**
   * @param {string} offerId
   * @returns {Promise<object>}
   */
  async getPublicOffer(offerId) {
    await this.sweep();
    const offer = await this.repository.findById(offerId);
    if (!offer) throw httpError(404, 'RESCUE_OFFER_NOT_FOUND', 'Rescue offer not found');
    const restaurant = await this.restaurantRepository.findById(offer.restaurantId);
    if (offer.status === RESCUE_STATUS.AVAILABLE && offer.expiresAt && isPast(offer.expiresAt, this.now())) {
      throw httpError(410, 'RESCUE_OFFER_EXPIRED', 'This rescue offer has expired');
    }
    return toPublicOffer(offer, restaurant);
  }

  /**
   * Kitchen queue: pending confirmations, live listings and paid pickups.
   *
   * @param {string} ownerId
   * @returns {Promise<{ settings: object, offers: Array<object> }>}
   */
  async listForOwner(ownerId) {
    const restaurant = await this.requireRestaurant(ownerId);
    await this.sweep();
    const offers = await this.repository.findAll(
      (row) => row.restaurantId === restaurant.id && row.status !== RESCUE_STATUS.WITHDRAWN
    );
    offers.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return {
      settings: this.publicSettings(restaurant),
      offers: offers.map((offer) => this.toOwnerOffer(offer)),
    };
  }

  /**
   * @param {string} ownerId
   * @param {{ enabled?: boolean, discountPercent?: number }} payload
   * @returns {Promise<object>}
   */
  async updateSettings(ownerId, payload = {}) {
    const restaurant = await this.requireRestaurant(ownerId);
    const current = this.publicSettings(restaurant);
    const next = { ...current };

    if (payload.enabled !== undefined) {
      if (typeof payload.enabled !== 'boolean') {
        throw httpError(400, 'VALIDATION_ERROR', 'enabled must be a boolean');
      }
      next.enabled = payload.enabled;
    }
    if (payload.discountPercent !== undefined) {
      const percent = Number(payload.discountPercent);
      if (
        !Number.isInteger(percent) ||
        percent < RESCUE_POLICY.MIN_PRICE_PERCENT ||
        percent > RESCUE_POLICY.MAX_PRICE_PERCENT
      ) {
        throw httpError(
          400,
          'VALIDATION_ERROR',
          `discountPercent must be a whole number between ${RESCUE_POLICY.MIN_PRICE_PERCENT} and ${RESCUE_POLICY.MAX_PRICE_PERCENT}`
        );
      }
      next.discountPercent = percent;
    }

    const updated = await this.restaurantRepository.update(restaurant.id, {
      rescueSettings: next,
      updatedAt: this.now(),
    });

    // Switching rescue off immediately stops new buyers from reserving.
    if (next.enabled === false) {
      const live = await this.repository.findAll(
        (row) =>
          row.restaurantId === restaurant.id &&
          [RESCUE_STATUS.PENDING, RESCUE_STATUS.AVAILABLE].includes(row.status)
      );
      for (const offer of live) {
        await this.repository.update(offer.id, {
          status: RESCUE_STATUS.WITHDRAWN,
          updatedAt: this.now(),
        });
      }
    }

    return this.publicSettings(updated || restaurant);
  }

  /**
   * The kitchen confirms the food is packed, sealed and still fresh.
   *
   * @param {string} offerId
   * @param {string} ownerId
   * @returns {Promise<object>}
   */
  async confirmOffer(offerId, ownerId) {
    const restaurant = await this.requireRestaurant(ownerId);
    return this.repository.serialize(async () => {
      const offer = await this.requireOffer(offerId, restaurant.id);
      if (offer.status !== RESCUE_STATUS.PENDING) {
        throw httpError(409, 'RESCUE_OFFER_NOT_PENDING', 'Only a pending offer can be listed');
      }
      const now = this.now();
      const updated = await this.repository.updateUnlocked(offer.id, {
        status: RESCUE_STATUS.AVAILABLE,
        freshnessConfirmedAt: now,
        expiresAt: minutesFrom(now, RESCUE_POLICY.WINDOW_MINUTES),
        updatedAt: now,
      });
      return this.toOwnerOffer(updated);
    });
  }

  /**
   * @param {string} offerId
   * @param {string} ownerId
   * @returns {Promise<object>}
   */
  async withdrawOffer(offerId, ownerId) {
    const restaurant = await this.requireRestaurant(ownerId);
    return this.repository.serialize(async () => {
      const offer = await this.requireOffer(offerId, restaurant.id);
      if (![RESCUE_STATUS.PENDING, RESCUE_STATUS.AVAILABLE].includes(offer.status)) {
        throw httpError(409, 'RESCUE_OFFER_NOT_WITHDRAWABLE', 'This offer can no longer be withdrawn');
      }
      const updated = await this.repository.updateUnlocked(offer.id, {
        status: RESCUE_STATUS.WITHDRAWN,
        updatedAt: this.now(),
      });
      return this.toOwnerOffer(updated);
    });
  }

  /**
   * Holds a meal for one buyer for a short window and creates the pickup order
   * they will pay for. The offer lock is what prevents two buyers racing.
   *
   * @param {string} offerId
   * @param {{ id: string, name?: string, phone?: string }} user
   * @returns {Promise<{ offer: object, order: object, pickupCode: string }>}
   */
  async reserveOffer(offerId, user) {
    if (!user?.id) throw httpError(401, 'UNAUTHORIZED', 'Sign in to reserve a rescue meal');
    await this.sweep();

    return this.repository.serialize(async () => {
      const offer = await this.repository.findById(offerId);
      if (!offer) throw httpError(404, 'RESCUE_OFFER_NOT_FOUND', 'Rescue offer not found');
      if (offer.status === RESCUE_STATUS.EXPIRED) {
        throw httpError(410, 'RESCUE_OFFER_EXPIRED', 'This rescue offer has expired');
      }
      if (offer.status !== RESCUE_STATUS.AVAILABLE) {
        throw httpError(409, 'RESCUE_OFFER_UNAVAILABLE', 'This rescue meal is no longer available');
      }
      const now = this.now();
      if (!offer.expiresAt || isPast(offer.expiresAt, now)) {
        await this.repository.updateUnlocked(offer.id, {
          status: RESCUE_STATUS.EXPIRED,
          updatedAt: now,
        });
        throw httpError(410, 'RESCUE_OFFER_EXPIRED', 'This rescue offer has expired');
      }

      const restaurant = await this.restaurantRepository.findById(offer.restaurantId);
      if (!restaurant) throw httpError(404, 'RESTAURANT_NOT_FOUND', 'Restaurant not found');

      const profile = await this.customerRepository.findById(user.id).catch(() => null);
      const order = await this.orderRepository.create({
        customerId: user.id,
        customerName: profile?.name || user.name || 'Rescue customer',
        customerPhone: profile?.phone || user.phone || '',
        restaurantId: offer.restaurantId,
        restaurantName: offer.restaurantName,
        deliveryPartnerId: null,
        status: ORDER_STATUS.PLACED,
        items: offer.items,
        pricing: {
          subtotal: offer.rescuePrice,
          deliveryFee: 0,
          tax: 0,
          total: offer.rescuePrice,
          creditsApplied: 0,
          payable: offer.rescuePrice,
        },
        payment: {
          provider: PAYMENT_PROVIDER,
          method: null,
          status: PAYMENT_STATUS.PENDING,
          amount: offer.rescuePrice,
          currency: PAYMENT_CURRENCY,
          razorpayOrderId: null,
          razorpayPaymentId: null,
          paidAt: null,
          failedAt: null,
          failureReason: '',
          refunds: [],
        },
        deliveryAddress: {
          street: restaurant.address?.street || 'Pickup at kitchen',
          city: restaurant.address?.city || '',
          pincode: restaurant.address?.pincode || '560001',
        },
        fulfilment: RESCUE_POLICY.FULFILMENT,
        isRescue: true,
        rescueOfferId: offer.id,
        statusHistory: [{ status: ORDER_STATUS.PLACED, at: now, by: 'customer' }],
        createdAt: now,
        updatedAt: now,
      });

      const pickupCode = buildPickupCode();
      const reservation = {
        buyerId: user.id,
        buyerName: profile?.name || user.name || '',
        orderId: order.id,
        code: pickupCode,
        reservedAt: now,
        expiresAt: minutesFrom(now, RESCUE_POLICY.RESERVATION_MINUTES),
      };
      const updated = await this.repository.updateUnlocked(offer.id, {
        status: RESCUE_STATUS.RESERVED,
        reservation,
        paidAt: null,
        updatedAt: now,
      });

      return { offer: this.toBuyerOffer(updated), order, pickupCode };
    });
  }

  /**
   * Marks a reservation paid after the server has verified the pickup order's
   * payment. Never trusts a client "I paid" flag.
   *
   * @param {string} offerId
   * @param {string} userId
   * @returns {Promise<{ offer: object, order: object, pickupCode: string }>}
   */
  async confirmReservationPayment(offerId, userId) {
    if (!userId) throw httpError(401, 'UNAUTHORIZED', 'Authentication is required');
    await this.sweep();

    return this.repository.serialize(async () => {
      const offer = await this.repository.findById(offerId);
      if (!offer) throw httpError(404, 'RESCUE_OFFER_NOT_FOUND', 'Rescue offer not found');
      if (!offer.reservation || String(offer.reservation.buyerId) !== String(userId)) {
        throw httpError(403, 'FORBIDDEN', 'This rescue meal is not reserved for you');
      }
      if (offer.status !== RESCUE_STATUS.RESERVED) {
        throw httpError(409, 'RESCUE_OFFER_NOT_RESERVED', 'This rescue meal is no longer reserved');
      }

      const order = await this.orderRepository.findById(offer.reservation.orderId);
      if (!order) throw httpError(404, 'ORDER_NOT_FOUND', 'Pickup order not found');
      if (order.payment?.status !== PAYMENT_STATUS.PAID) {
        throw httpError(409, 'RESCUE_NOT_PAID', 'Complete the payment before confirming pickup');
      }

      // A retried confirmation keeps the original timestamp and code.
      if (offer.paidAt) {
        return {
          offer: this.toBuyerOffer(offer),
          order,
          pickupCode: offer.reservation.code,
        };
      }

      const now = this.now();
      const updated = await this.repository.updateUnlocked(offer.id, {
        paidAt: now,
        // A paid reservation keeps its 30-minute pickup promise even though the
        // short payment hold is over.
        reservation: { ...offer.reservation, expiresAt: offer.expiresAt },
        updatedAt: now,
      });
      return {
        offer: this.toBuyerOffer(updated),
        order,
        pickupCode: offer.reservation.code,
      };
    });
  }

  /**
   * Kitchen handover: validates the pickup code, closes the pickup order and
   * completes the offer.
   *
   * @param {string} offerId
   * @param {string} ownerId
   * @param {string} code
   * @returns {Promise<object>}
   */
  async collectOffer(offerId, ownerId, code) {
    const restaurant = await this.requireRestaurant(ownerId);
    const cleanCode = String(code || '').trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      throw httpError(400, 'VALIDATION_ERROR', 'A 6-digit pickup code is required');
    }

    return this.repository.serialize(async () => {
      const offer = await this.requireOffer(offerId, restaurant.id);
      if (offer.status !== RESCUE_STATUS.RESERVED || !offer.paidAt) {
        throw httpError(409, 'RESCUE_NOT_READY', 'This rescue order is not paid and ready for pickup');
      }
      if (offer.reservation.code !== cleanCode) {
        throw httpError(403, 'INVALID_PICKUP_CODE', 'That pickup code does not match');
      }

      const now = this.now();
      const order = await this.orderRepository.findById(offer.reservation.orderId);
      if (order && order.status !== ORDER_STATUS.DELIVERED) {
        await this.orderRepository.update(order.id, {
          status: ORDER_STATUS.DELIVERED,
          statusHistory: [
            ...(Array.isArray(order.statusHistory) ? order.statusHistory : []),
            { status: ORDER_STATUS.DELIVERED, at: now, by: 'restaurant' },
          ],
          updatedAt: now,
        });
      }

      // Rescue Bonus: the customer who cancelled earns a small thank-you once
      // somebody rescues their meal. It is funded by the rescue sale and must
      // never block the handover.
      let bonusAmount = 0;
      let bonusAppliedAt = null;
      if (this.walletService && offer.sourceCustomerId) {
        bonusAmount = Math.min(
          Math.round((Number(offer.originalSubtotal) * RESCUE_POLICY.BONUS_PERCENT) / 100),
          RESCUE_POLICY.BONUS_CAP_PAISE
        );
        if (bonusAmount > 0) {
          try {
            await this.walletService.credit({
              userId: offer.sourceCustomerId,
              amount: bonusAmount,
              reason: WALLET_REASONS.RESCUE_BONUS,
              orderId: offer.sourceOrderId,
              rescueOfferId: offer.id,
              idempotencyKey: `rescue_bonus:${offer.id}`,
              note: 'Your cancelled meal was rescued',
            });
            bonusAppliedAt = now;
            const sourceOrder = await this.orderRepository.findById(offer.sourceOrderId);
            if (sourceOrder?.cancellation) {
              await this.orderRepository.update(sourceOrder.id, {
                cancellation: {
                  ...sourceOrder.cancellation,
                  rescueStatus: 'rescued',
                  rescueBonusAmount: bonusAmount,
                },
              });
            }
          } catch {
            bonusAmount = 0;
          }
        }
      }

      const updated = await this.repository.updateUnlocked(offer.id, {
        status: RESCUE_STATUS.SOLD,
        collectedAt: now,
        ...(bonusAppliedAt ? { bonusAppliedAt, bonusAmount } : {}),
        updatedAt: now,
      });
      return this.toOwnerOffer(updated);
    });
  }

  /**
   * @private
   */
  async requireRestaurant(ownerId) {
    if (!ownerId) throw httpError(401, 'UNAUTHORIZED', 'Authentication is required');
    const restaurant = await this.restaurantRepository.findByOwnerId(ownerId);
    if (!restaurant) throw httpError(404, 'RESTAURANT_NOT_FOUND', 'No restaurant profile found');
    return restaurant;
  }

  /**
   * @private
   */
  async requireOffer(offerId, restaurantId) {
    const offer = await this.repository.findById(offerId);
    if (!offer) throw httpError(404, 'RESCUE_OFFER_NOT_FOUND', 'Rescue offer not found');
    if (String(offer.restaurantId) !== String(restaurantId)) {
      throw httpError(403, 'FORBIDDEN', 'This rescue offer belongs to another kitchen');
    }
    return offer;
  }

  /**
   * @private
   */
  publicSettings(restaurant) {
    return {
      enabled: restaurant?.rescueSettings?.enabled !== false,
      discountPercent: this.resolvePricePercent(restaurant),
      minPercent: RESCUE_POLICY.MIN_PRICE_PERCENT,
      maxPercent: RESCUE_POLICY.MAX_PRICE_PERCENT,
    };
  }

  /**
   * The buyer's own view of a reservation. Deliberately drops the source
   * customer and order ids so a rescue never exposes who cancelled.
   *
   * @private
   */
  toBuyerOffer(offer) {
    if (!offer) return null;
    const reservation = offer.reservation || null;
    return {
      id: offer.id,
      restaurantId: offer.restaurantId,
      restaurantName: offer.restaurantName,
      items: offer.items,
      originalSubtotal: offer.originalSubtotal,
      rescuePrice: offer.rescuePrice,
      pricePercent: offer.pricePercent,
      status: offer.status,
      expiresAt: offer.expiresAt,
      paidAt: offer.paidAt || null,
      collectedAt: offer.collectedAt || null,
      pickupCode: offer.status === RESCUE_STATUS.RESERVED ? reservation?.code || null : null,
      reservation: reservation
        ? {
            orderId: reservation.orderId,
            reservedAt: reservation.reservedAt,
            expiresAt: reservation.expiresAt,
          }
        : null,
    };
  }

  /**
   * @private
   */
  toOwnerOffer(offer) {
    if (!offer) return null;
    return {
      ...offer,
      pickupCode: offer.status === RESCUE_STATUS.RESERVED ? offer.reservation?.code || null : null,
    };
  }
}

const defaultRescueService = new RescueService({ walletService: defaultWalletService });
export const rescueService = defaultRescueService;
export default defaultRescueService;

// Service: Creates, lists, reserves and completes discounted rescue pickups.
