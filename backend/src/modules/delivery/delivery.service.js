/**
 * @file delivery.service.js
 * @description Delivery workflow state machine logic, order claim locking, and status updates.
 */
import defaultDeliveryRepository from './delivery.repository.js';
import defaultOrderRepository from '../orders/order.repository.js';
import defaultRestaurantRepository from '../restaurants/restaurant.repository.js';
import defaultAuthRepository, { AuthRepository } from '../auth/auth.repository.js';
import { generateId } from '../../utils/mongoStore.js';
import { appendStatusHistory } from '../../constants/orderStatus.js';
import {
  buildDeliveryEstimate,
  rankAvailableOrders,
} from './intelligence.js';
import {
  validateDeliveryPartnerCreate,
  validateDeliveryPartnerUpdate,
  validateLocationUpdate,
} from './delivery.validation.js';

/**
 * Removes the customer handover OTP from courier-facing order payloads.
 *
 * @template T
 * @param {T} order
 * @returns {Omit<T, 'deliveryOtp'>}
 */
function stripOrderOtp(order) {
  if (!order || typeof order !== 'object') return order;
  const { deliveryOtp, ...safeOrder } = order;
  return safeOrder;
}

export class DeliveryService {
  /**
   * @param {import('./delivery.repository.js').DeliveryRepository} [deliveryRepository]
   * @param {import('../orders/order.repository.js').OrderRepository} [orderRepository]
   * @param {import('../restaurants/restaurant.repository.js').RestaurantRepository} [restaurantRepository]
   * @param {import('../auth/auth.repository.js').AuthRepository} [authRepository]
   */
  constructor(
    deliveryRepository = defaultDeliveryRepository,
    orderRepository = defaultOrderRepository,
    restaurantRepository = defaultRestaurantRepository,
    authRepository = null
  ) {
    this.deliveryRepository = deliveryRepository;
    this.orderRepository = orderRepository;
    this.restaurantRepository = restaurantRepository;
    this.authRepository =
      authRepository ||
      (deliveryRepository?.store ? new AuthRepository(deliveryRepository.store) : defaultAuthRepository);
  }

  /**
   * Creates a delivery partner profile for an authenticated user with role 'delivery'.
   *
   * @param {string} userId
   * @param {object} data
   * @returns {Promise<object>}
   */
  async createProfile(userId, data) {
    if (!userId) {
      const err = new Error('User ID is required');
      err.statusCode = 401;
      err.code = 'UNAUTHORIZED';
      throw err;
    }

    // 1. Validate payload
    const validation = validateDeliveryPartnerCreate(data);
    if (!validation.valid) {
      const err = new Error(validation.errors[0]?.message || 'Validation error');
      err.statusCode = 400;
      err.code = 'VALIDATION_ERROR';
      err.details = validation.errors;
      throw err;
    }

    // 2. Check if user already has a partner profile (fast pre-check)
    const existing = await this.deliveryRepository.findByUserId(userId);
    if (existing) {
      const err = new Error('Delivery partner profile already exists for this user');
      err.statusCode = 409;
      err.code = 'CONFLICT';
      throw err;
    }

    // 3. Concurrency-safe, atomic profile creation plus user linkage when the
    //    delivery and auth repositories share the same JsonStore.
    const store = this.deliveryRepository?.store;
    const canCoordinateAtomically =
      store &&
      this.authRepository?.store === store &&
      typeof store._serializeMulti === 'function';

    if (canCoordinateAtomically) {
      return this._createProfileAtomically(userId, data);
    }

    // 4. Fallback path for external / injected repositories
    if (this.authRepository && typeof this.authRepository.findById === 'function') {
      const user = await this.authRepository.findById(userId);
      if (!user) {
        const err = new Error('User account not found');
        err.statusCode = 404;
        err.code = 'NOT_FOUND';
        throw err;
      }
      if (user.role !== 'delivery') {
        const err = new Error('Forbidden: User does not have delivery role');
        err.statusCode = 403;
        err.code = 'FORBIDDEN';
        throw err;
      }
    }

    const created = await this.deliveryRepository.createPartnerWithUniqueUser({
      userId,
      vehicleType: data.vehicleType,
      isAvailable: data.isAvailable,
    });

    if (this.authRepository && typeof this.authRepository.update === 'function') {
      try {
        const updated = await this.authRepository.update(userId, { partnerId: created.id });
        if (!updated) {
          throw new Error('User account could not be updated with delivery partner link');
        }
      } catch (linkErr) {
        let rollbackSucceeded = false;
        let rollbackErr = null;
        try {
          if (typeof this.deliveryRepository.delete === 'function') {
            await this.deliveryRepository.delete(created.id);
            rollbackSucceeded = true;
          }
        } catch (rbErr) {
          rollbackErr = rbErr;
        }

        if (!rollbackSucceeded) {
          const err = new Error(
            `Delivery partner profile '${created.id}' was created, but user update failed (${linkErr.message}) and rollback also failed (${rollbackErr?.message || 'unknown error'})`
          );
          err.statusCode = 500;
          err.code = 'ROLLBACK_FAILED';
          err.rollbackSucceeded = false;
          err.partnerId = created.id;
          err.cause = linkErr;
          throw err;
        }

        const err = new Error(
          `Delivery partner profile creation rolled back after user update failure: ${linkErr.message}`
        );
        err.statusCode = linkErr.statusCode || 500;
        err.code = 'DELIVERY_PROFILE_CREATION_FAILED';
        err.rollbackSucceeded = true;
        err.cause = linkErr;
        throw err;
      }
    }

    return created;
  }

  /**
   * Concurrency-safe atomic delivery partner creation and user link update
   * protected by a multi-collection mutex over ['delivery_partners', 'users'].
   * @private
   * @param {string} userId
   * @param {object} data
   * @returns {Promise<object>}
   */
  async _createProfileAtomically(userId, data) {
    const store = this.deliveryRepository.store;
    const partnersCol = this.deliveryRepository.collection;
    const usersCol = this.authRepository.collection;

    return store._serializeMulti([partnersCol, usersCol], async () => {
      // 1. Read users and verify existence & role under lock
      const users = await store.readCollection(usersCol);
      const userIndex = users.findIndex((u) => u.id === userId);
      if (userIndex === -1) {
        const err = new Error('User account not found');
        err.statusCode = 404;
        err.code = 'NOT_FOUND';
        throw err;
      }

      const user = users[userIndex];
      if (user.role !== 'delivery') {
        const err = new Error('Forbidden: User does not have delivery role');
        err.statusCode = 403;
        err.code = 'FORBIDDEN';
        throw err;
      }

      // 2. Read partners and verify uniqueness under lock
      const partners = await store.readCollection(partnersCol);
      const existing = partners.find((p) => p.userId === userId);
      if (existing) {
        const err = new Error('Delivery partner profile already exists for this user');
        err.statusCode = 409;
        err.code = 'CONFLICT';
        throw err;
      }

      // 3. Construct records directly without calling repository methods that re-lock
      const now = new Date().toISOString();
      const newPartner = {
        id: generateId('del'),
        userId,
        vehicleType: data.vehicleType.trim(),
        isAvailable:
          typeof data.isAvailable === 'boolean' ? data.isAvailable : false,
        activeOrderId: null,
        totalDeliveries: 0,
        createdAt: now,
        updatedAt: now,
      };

      const updatedUser = {
        ...user,
        partnerId: newPartner.id,
        updatedAt: now,
      };

      const nextPartners = [...partners, newPartner];
      const nextUsers = [...users];
      nextUsers[userIndex] = updatedUser;

      // 4. Two-phase write: partner profile first, then the user reference.
      await store._writeAtomic(partnersCol, nextPartners);

      try {
        await store._writeAtomic(usersCol, nextUsers);
      } catch (userWriteErr) {
        let rollbackSucceeded = false;
        let rollbackErr = null;
        try {
          await store._writeAtomic(partnersCol, partners);
          rollbackSucceeded = true;
        } catch (rbErr) {
          rollbackErr = rbErr;
        }

        if (!rollbackSucceeded) {
          const err = new Error(
            `Delivery partner profile '${newPartner.id}' created, but user update failed (${userWriteErr.message}) and rollback also failed (${rollbackErr?.message || 'unknown error'})`
          );
          err.statusCode = 500;
          err.code = 'ROLLBACK_FAILED';
          err.rollbackSucceeded = false;
          err.partnerId = newPartner.id;
          err.cause = userWriteErr;
          err.rollbackError = rollbackErr;
          throw err;
        }

        const err = new Error(
          `Delivery partner profile creation rolled back after user update failure: ${userWriteErr.message}`
        );
        err.statusCode = userWriteErr.statusCode || 500;
        err.code = 'DELIVERY_PROFILE_CREATION_FAILED';
        err.rollbackSucceeded = true;
        err.cause = userWriteErr;
        throw err;
      }

      return JSON.parse(JSON.stringify(newPartner));
    });
  }

  /**
   * Retrieves profile of authenticated delivery partner.
   *
   * @param {string} userId
   * @returns {Promise<object>}
   */
  async getProfileByUserId(userId) {
    if (!userId) {
      const err = new Error('User ID is required');
      err.statusCode = 401;
      err.code = 'UNAUTHORIZED';
      throw err;
    }

    const partner = await this.deliveryRepository.findByUserId(userId);
    if (!partner) {
      const err = new Error('Delivery partner profile not found for this user');
      err.statusCode = 404;
      err.code = 'NOT_FOUND';
      throw err;
    }

    return partner;
  }

  /**
   * Retrieves a delivery partner by their unique ID.
   *
   * @param {string} id
   * @param {string} [requestingUserId]
   * @returns {Promise<object>}
   */
  async getProfileById(id, requestingUserId = null) {
    if (!id) {
      const err = new Error('Partner ID is required');
      err.statusCode = 400;
      err.code = 'VALIDATION_ERROR';
      throw err;
    }

    const partner = await this.deliveryRepository.findById(id);
    if (!partner) {
      const err = new Error(`Delivery partner with ID '${id}' not found`);
      err.statusCode = 404;
      err.code = 'NOT_FOUND';
      throw err;
    }

    // If requesting user is provided and not owner, prevent viewing if restricted
    if (requestingUserId && partner.userId !== requestingUserId) {
      const err = new Error('Forbidden: You are not authorized to access this partner profile');
      err.statusCode = 403;
      err.code = 'FORBIDDEN';
      throw err;
    }

    return partner;
  }

  /**
   * Reconciles partner active order status against canonical orders collection.
   * Provides self-healing crash-recovery if a server process terminates between
   * two separate collection writes.
   * @private
   * @param {object} partner
   * @returns {Promise<object>}
   */
  async _reconcilePartnerState(partner) {
    if (!partner) return partner;

    // Case 1: Partner points to an activeOrderId that is missing or already terminal
    if (partner.activeOrderId) {
      const active = await this.orderRepository.findById(partner.activeOrderId);
      if (!active || ['Delivered', 'Cancelled', 'Rejected'].includes(active.status)) {
        const updated = await this.deliveryRepository.update(partner.id, {
          activeOrderId: null,
        });
        return updated || partner;
      }
    } else {
      // Case 2: Partner activeOrderId is null, but an in-flight order is assigned to this partner
      const inFlight = await this.orderRepository.findAll(
        (o) =>
          o.deliveryPartnerId === partner.id &&
          ['Accepted', 'Preparing', 'Ready for Pickup', 'Picked Up', 'Out for Delivery'].includes(o.status)
      );
      if (inFlight.length > 0) {
        const updated = await this.deliveryRepository.update(partner.id, {
          activeOrderId: inFlight[0].id,
          isAvailable: false,
        });
        return updated || partner;
      }
    }

    return partner;
  }

  /**
   * Retrieves the dashboard overview for the authenticated delivery partner.
   *
   * @param {string} userId
   * @returns {Promise<object>}
   */
  async getDashboard(userId) {
    let partner = await this.getProfileByUserId(userId);
    partner = await this._reconcilePartnerState(partner);

    let activeOrder = null;
    if (partner.activeOrderId) {
      activeOrder = await this.getActiveOrder(userId);
    }

    let availableOrders = [];
    if (partner.isAvailable === true && !partner.activeOrderId) {
      availableOrders = await this.getAvailableOrders(userId);
    }

    const deliveredOrders = await this.orderRepository.findAll(
      (o) => o.deliveryPartnerId === partner.id && o.status === 'Delivered'
    );
    const durations = deliveredOrders
      .map((order) => {
        const started = new Date(order.timestamps?.createdAt || order.createdAt || 0).getTime();
        const finished = new Date(order.timestamps?.updatedAt || order.updatedAt || 0).getTime();
        return Number.isFinite(started) && Number.isFinite(finished) && finished > started
          ? (finished - started) / 60000
          : null;
      })
      .filter((minutes) => minutes !== null);

    const promisedOrders = deliveredOrders.filter((order) => order.deliveryPromise?.promisedAt);
    const onTimeOrders = promisedOrders.filter((order) => {
      const finished = new Date(order.timestamps?.updatedAt || order.updatedAt || 0).getTime();
      const promised = new Date(order.deliveryPromise.promisedAt).getTime();
      return Number.isFinite(finished) && Number.isFinite(promised) && finished <= promised;
    });

    const todayKey = new Date().toISOString().slice(0, 10);
    const todayDeliveries = deliveredOrders.filter((order) =>
      String(order.timestamps?.updatedAt || order.updatedAt || '').startsWith(todayKey)
    ).length;

    return {
      partner,
      activeOrder,
      availableOrders,
      performance: {
        totalDeliveries: deliveredOrders.length,
        todayDeliveries,
        averageDeliveryMinutes: durations.length
          ? Math.round(durations.reduce((total, minutes) => total + minutes, 0) / durations.length)
          : null,
        onTimeRate: promisedOrders.length
          ? Math.round((onTimeOrders.length / promisedOrders.length) * 100)
          : null,
        onTimeSample: promisedOrders.length,
        locationShared: Boolean(partner.currentLocation),
      },
    };
  }

  /**
   * Retrieves orders eligible for delivery assignment.
   * Exposes restaurant pickup info and delivery address while safeguarding private customer data.
   *
   * @param {string} userId
   * @returns {Promise<Array<object>>}
   */
  async getAvailableOrders(userId) {
    let partner = await this.getProfileByUserId(userId);
    partner = await this._reconcilePartnerState(partner);

    // If partner is offline or busy with an active order, available pool is empty
    if (!partner.isAvailable || partner.activeOrderId !== null) {
      return [];
    }

    const ELIGIBLE_STATUSES = ['Accepted', 'Preparing', 'Ready for Pickup'];
    const orders = await this.orderRepository.findAll(
      (o) => o.deliveryPartnerId === null && ELIGIBLE_STATUSES.includes(o.status)
    );

    const restaurantIds = [...new Set(orders.map((order) => order.restaurantId).filter(Boolean))];
    const restaurants = await Promise.all(
      restaurantIds.map((id) => this.restaurantRepository.findById(id))
    );
    const restaurantsById = new Map(
      restaurants.filter(Boolean).map((restaurant) => [restaurant.id, restaurant])
    );

    // Rank ready and older orders first, with proximity only when the courier
    // has shared a location. The response is still whitelisted: customer phone
    // and payment data must never leak into the open pool.
    const ranked = rankAvailableOrders(partner, orders, restaurantsById, new Date());

    return ranked.map((order) => {
      const restaurant = restaurantsById.get(order.restaurantId) || null;
      const estimate = buildDeliveryEstimate({
        order,
        restaurant,
        partner,
        now: new Date(),
      });

      return {
        id: order.id,
        restaurantId: order.restaurantId,
        restaurantName: order.restaurantName,
        pickupAddress: restaurant?.address || null,
        pickupLocation: restaurant?.location || null,
        restaurantPhone: restaurant?.phone || null,
        deliveryAddress: order.deliveryAddress,
        items: order.items,
        pricing: order.pricing,
        status: order.status,
        createdAt: order.timestamps?.createdAt || order.createdAt,
        updatedAt: order.timestamps?.updatedAt || order.updatedAt,
        timestamps: order.timestamps,
        priorityScore: order.priorityScore,
        priorityRank: order.priorityRank,
        priorityReasons: order.priorityReasons,
        pickupDistanceKm: order.pickupDistanceKm,
        pickupEtaMinutes: order.pickupEtaMinutes,
        dropDistanceKm: estimate.distanceKm,
        dropDistanceBasis: estimate.distanceBasis,
        tripMinutes: estimate.totalMinutes,
        customerEtaMinutes: estimate.remainingMinutes,
      };
    });
  }

  /**
   * Retrieves complete details of the active order currently assigned to the partner.
   *
   * @param {string} userId
   * @returns {Promise<object|null>}
   */
  async getActiveOrder(userId) {
    let partner = await this.getProfileByUserId(userId);
    partner = await this._reconcilePartnerState(partner);

    if (!partner.activeOrderId) {
      return null;
    }

    const order = await this.orderRepository.findById(partner.activeOrderId);
    if (!order) {
      return null;
    }

    const restaurant = await this.restaurantRepository.findById(order.restaurantId);
    // The rider must ask the customer for the handover code, so it is removed
    // from every courier-facing payload.
    const { deliveryOtp, ...safeOrder } = order;
    return {
      ...safeOrder,
      pickupAddress: restaurant?.address || null,
      pickupLocation: restaurant?.location || null,
      restaurantPhone: restaurant?.phone || null,
      estimate: buildDeliveryEstimate({ order, restaurant, partner, now: new Date() }),
    };
  }

  /**
   * Retrieves completed order history for the authenticated delivery partner.
   *
   * @param {string} userId
   * @returns {Promise<Array<object>>}
   */
  async getDeliveryHistory(userId) {
    const partner = await this.getProfileByUserId(userId);
    const deliveredOrders = await this.orderRepository.findAll(
      (o) => o.deliveryPartnerId === partner.id && o.status === 'Delivered'
    );

    return deliveredOrders
      .sort((a, b) => {
        const timeA = new Date(a.timestamps?.updatedAt || a.updatedAt || 0).getTime();
        const timeB = new Date(b.timestamps?.updatedAt || b.updatedAt || 0).getTime();
        return timeB - timeA;
      })
      .map((order) => {
        const { deliveryOtp, ...safeOrder } = order;
        return safeOrder;
      });
  }

  /**
   * Atomically claims an eligible order for the authenticated delivery partner.
   * Protected by cross-collection mutex serialization.
   *
   * @param {string} userId
   * @param {string} orderId
   * @returns {Promise<object>}
   */
  async acceptOrder(userId, orderId) {
    if (!orderId) {
      const err = new Error('Order ID is required');
      err.statusCode = 400;
      err.code = 'VALIDATION_ERROR';
      throw err;
    }

    const partner = await this.getProfileByUserId(userId);
    const partnerUser = this.authRepository?.findById
      ? await this.authRepository.findById(userId)
      : null;

    // Fast pre-check before serialization. A busy partner is reported as busy
    // first so two concurrent claims always produce one ACTIVE_ORDER_RESTRICTION.
    if (partner.activeOrderId !== null) {
      const err = new Error('A partner with an active order cannot claim another order');
      err.statusCode = 400;
      err.code = 'ACTIVE_ORDER_RESTRICTION';
      throw err;
    }

    if (!partner.isAvailable) {
      const err = new Error('Partner is currently offline and cannot accept orders');
      err.statusCode = 400;
      err.code = 'PARTNER_UNAVAILABLE';
      throw err;
    }

    return this.orderRepository.store._serializeMulti(
      [this.deliveryRepository.collection, this.orderRepository.collection],
      async () => {
        // 1. Re-read delivery partners
        const partners = await this.deliveryRepository.store.readCollection(
          this.deliveryRepository.collection
        );
        const partnerIndex = partners.findIndex((p) => p.userId === userId);
        if (partnerIndex === -1) {
          const err = new Error('Delivery partner profile not found');
          err.statusCode = 404;
          err.code = 'NOT_FOUND';
          throw err;
        }
        const currentPartner = partners[partnerIndex];

        if (currentPartner.activeOrderId !== null) {
          const err = new Error('A partner with an active order cannot claim another order');
          err.statusCode = 400;
          err.code = 'ACTIVE_ORDER_RESTRICTION';
          throw err;
        }

        if (!currentPartner.isAvailable) {
          const err = new Error('Partner is currently offline and cannot accept orders');
          err.statusCode = 400;
          err.code = 'PARTNER_UNAVAILABLE';
          throw err;
        }

        // 2. Re-read orders
        const orders = await this.orderRepository.store.readCollection(
          this.orderRepository.collection
        );
        const orderIndex = orders.findIndex((o) => o.id === orderId);
        if (orderIndex === -1) {
          const err = new Error(`Order with ID '${orderId}' not found`);
          err.statusCode = 404;
          err.code = 'NOT_FOUND';
          throw err;
        }
        const currentOrder = orders[orderIndex];

        // 3. Concurrency check: already claimed?
        if (currentOrder.deliveryPartnerId !== null) {
          const err = new Error('Order is already assigned to a delivery partner');
          err.statusCode = 409;
          err.code = 'CONFLICT';
          throw err;
        }

        // 4. Status eligibility check
        const ELIGIBLE_STATUSES = ['Accepted', 'Preparing', 'Ready for Pickup'];
        if (!ELIGIBLE_STATUSES.includes(currentOrder.status)) {
          const err = new Error(
            `Order with status '${currentOrder.status}' is not eligible for delivery assignment`
          );
          err.statusCode = 400;
          err.code = 'ORDER_NOT_ELIGIBLE';
          throw err;
        }

        const now = new Date().toISOString();

        // 5. Update order (preserves immutable fields)
        const updatedOrder = {
          ...currentOrder,
          deliveryPartnerId: currentPartner.id,
          deliveryPartnerName: partnerUser?.name || '',
          deliveryPartnerPhone: partnerUser?.phone || '',
          deliveryVehicleType: currentPartner.vehicleType || '',
          assignedAt: now,
          updatedAt: now,
          timestamps: {
            createdAt: currentOrder.timestamps?.createdAt || currentOrder.createdAt || now,
            updatedAt: now,
          },
        };
        orders[orderIndex] = updatedOrder;

        // 6. Update partner
        const updatedPartner = {
          ...currentPartner,
          activeOrderId: currentOrder.id,
          isAvailable: false,
          updatedAt: now,
        };
        partners[partnerIndex] = updatedPartner;

        // 7. Atomic writes to disk
        await this.orderRepository.store._writeAtomic(
          this.orderRepository.collection,
          orders
        );
        await this.deliveryRepository.store._writeAtomic(
          this.deliveryRepository.collection,
          partners
        );

        return stripOrderOtp(JSON.parse(JSON.stringify(updatedOrder)));
      }
    );
  }

  /**
   * Confirms package pickup by the assigned delivery partner once order is Ready for Pickup.
   *
   * @param {string} userId
   * @param {string} orderId
   * @returns {Promise<object>}
   */
  async pickupOrder(userId, orderId) {
    if (!orderId) {
      const err = new Error('Order ID is required');
      err.statusCode = 400;
      err.code = 'VALIDATION_ERROR';
      throw err;
    }

    const partner = await this.getProfileByUserId(userId);

    return this.orderRepository.store._serialize(
      this.orderRepository.collection,
      async () => {
        const orders = await this.orderRepository.store.readCollection(
          this.orderRepository.collection
        );
        const orderIndex = orders.findIndex((o) => o.id === orderId);
        if (orderIndex === -1) {
          const err = new Error(`Order with ID '${orderId}' not found`);
          err.statusCode = 404;
          err.code = 'NOT_FOUND';
          throw err;
        }
        const order = orders[orderIndex];

        // Authorization: must be assigned partner
        if (order.deliveryPartnerId !== partner.id) {
          const err = new Error('Forbidden: You are not the assigned delivery partner for this order');
          err.statusCode = 403;
          err.code = 'FORBIDDEN';
          throw err;
        }

        // Terminal invariance
        if (['Delivered', 'Cancelled', 'Rejected'].includes(order.status)) {
          const err = new Error(`Cannot transition terminal order with status '${order.status}'`);
          err.statusCode = 400;
          err.code = 'INVALID_STATE_TRANSITION';
          throw err;
        }

        // Must be in "Ready for Pickup"
        if (order.status !== 'Ready for Pickup') {
          const err = new Error(
            `Order is not ready for pickup yet (current status: '${order.status}')`
          );
          err.statusCode = 400;
          err.code = 'INVALID_STATE_TRANSITION';
          throw err;
        }

        const now = new Date().toISOString();
        const updatedOrder = {
          ...order,
          status: 'Picked Up',
          statusHistory: appendStatusHistory(order, 'Picked Up', now, 'delivery'),
          updatedAt: now,
          timestamps: {
            createdAt: order.timestamps?.createdAt || order.createdAt || now,
            updatedAt: now,
          },
        };
        orders[orderIndex] = updatedOrder;

        await this.orderRepository.store._writeAtomic(
          this.orderRepository.collection,
          orders
        );

        return stripOrderOtp(JSON.parse(JSON.stringify(updatedOrder)));
      }
    );
  }

  /**
   * Marks order Out for Delivery once departure from restaurant premises occurs.
   *
   * @param {string} userId
   * @param {string} orderId
   * @returns {Promise<object>}
   */
  async outForDelivery(userId, orderId) {
    if (!orderId) {
      const err = new Error('Order ID is required');
      err.statusCode = 400;
      err.code = 'VALIDATION_ERROR';
      throw err;
    }

    const partner = await this.getProfileByUserId(userId);

    return this.orderRepository.store._serialize(
      this.orderRepository.collection,
      async () => {
        const orders = await this.orderRepository.store.readCollection(
          this.orderRepository.collection
        );
        const orderIndex = orders.findIndex((o) => o.id === orderId);
        if (orderIndex === -1) {
          const err = new Error(`Order with ID '${orderId}' not found`);
          err.statusCode = 404;
          err.code = 'NOT_FOUND';
          throw err;
        }
        const order = orders[orderIndex];

        // Authorization: must be assigned partner
        if (order.deliveryPartnerId !== partner.id) {
          const err = new Error('Forbidden: You are not the assigned delivery partner for this order');
          err.statusCode = 403;
          err.code = 'FORBIDDEN';
          throw err;
        }

        // Terminal invariance
        if (['Delivered', 'Cancelled', 'Rejected'].includes(order.status)) {
          const err = new Error(`Cannot transition terminal order with status '${order.status}'`);
          err.statusCode = 400;
          err.code = 'INVALID_STATE_TRANSITION';
          throw err;
        }

        // Must be in "Picked Up"
        if (order.status !== 'Picked Up') {
          const err = new Error(
            `Order must be 'Picked Up' before marking Out for Delivery (current status: '${order.status}')`
          );
          err.statusCode = 400;
          err.code = 'INVALID_STATE_TRANSITION';
          throw err;
        }

        const now = new Date().toISOString();
        const updatedOrder = {
          ...order,
          status: 'Out for Delivery',
          statusHistory: appendStatusHistory(order, 'Out for Delivery', now, 'delivery'),
          updatedAt: now,
          timestamps: {
            createdAt: order.timestamps?.createdAt || order.createdAt || now,
            updatedAt: now,
          },
        };
        orders[orderIndex] = updatedOrder;

        await this.orderRepository.store._writeAtomic(
          this.orderRepository.collection,
          orders
        );

        return stripOrderOtp(JSON.parse(JSON.stringify(updatedOrder)));
      }
    );
  }

  /**
   * Confirms final customer handover. Atomically completes order and clears partner active assignment.
   *
   * @param {string} userId
   * @param {string} orderId
   * @returns {Promise<object>}
   */
  async deliverOrder(userId, orderId, otp) {
    if (!orderId) {
      const err = new Error('Order ID is required');
      err.statusCode = 400;
      err.code = 'VALIDATION_ERROR';
      throw err;
    }

    const partner = await this.getProfileByUserId(userId);

    return this.orderRepository.store._serializeMulti(
      [this.deliveryRepository.collection, this.orderRepository.collection],
      async () => {
        // 1. Re-read orders
        const orders = await this.orderRepository.store.readCollection(
          this.orderRepository.collection
        );
        const orderIndex = orders.findIndex((o) => o.id === orderId);
        if (orderIndex === -1) {
          const err = new Error(`Order with ID '${orderId}' not found`);
          err.statusCode = 404;
          err.code = 'NOT_FOUND';
          throw err;
        }
        const order = orders[orderIndex];

        // Authorization: must be assigned partner
        if (order.deliveryPartnerId !== partner.id) {
          const err = new Error('Forbidden: You are not the assigned delivery partner for this order');
          err.statusCode = 403;
          err.code = 'FORBIDDEN';
          throw err;
        }

        // Terminal invariance / duplicate completion prevention:
        if (order.status === 'Delivered') {
          const err = new Error('Order is already delivered (terminal state)');
          err.statusCode = 400;
          err.code = 'INVALID_STATE_TRANSITION';
          throw err;
        }
        if (['Cancelled', 'Rejected'].includes(order.status)) {
          const err = new Error(`Cannot transition terminal order with status '${order.status}'`);
          err.statusCode = 400;
          err.code = 'INVALID_STATE_TRANSITION';
          throw err;
        }

        // Must be in "Out for Delivery"
        if (order.status !== 'Out for Delivery') {
          const err = new Error(
            `Order must be 'Out for Delivery' before completing delivery (current status: '${order.status}')`
          );
          err.statusCode = 400;
          err.code = 'INVALID_STATE_TRANSITION';
          throw err;
        }

        const now = new Date().toISOString();

        // Handover proof: newer orders carry a 4-digit code that only the
        // customer can see. Legacy orders created before OTPs existed remain
        // completable without one so old data never gets stuck.
        if (order.deliveryOtp) {
          const submitted = String(otp ?? '').trim();
          if (!/^\d{4}$/.test(submitted)) {
            const err = new Error(
              "Enter the 4-digit delivery OTP shown on the customer's app."
            );
            err.statusCode = 400;
            err.code = 'OTP_REQUIRED';
            throw err;
          }
          if (submitted !== String(order.deliveryOtp)) {
            const attempts = (Number(order.deliveryOtpAttempts) || 0) + 1;
            orders[orderIndex] = {
              ...order,
              deliveryOtpAttempts: attempts,
              updatedAt: now,
            };
            await this.orderRepository.store._writeAtomic(
              this.orderRepository.collection,
              orders
            );
            const err = new Error(
              'Incorrect delivery OTP. Ask the customer for the 4-digit code.'
            );
            err.statusCode = 400;
            err.code = 'INVALID_OTP';
            err.attempts = attempts;
            throw err;
          }
        }

        // 2. Re-read partners
        const partners = await this.deliveryRepository.store.readCollection(
          this.deliveryRepository.collection
        );
        const partnerIndex = partners.findIndex((p) => p.id === partner.id);

        // 3. Update order
        const updatedOrder = {
          ...order,
          status: 'Delivered',
          deliveryOtpVerifiedAt: order.deliveryOtp ? now : order.deliveryOtpVerifiedAt || null,
          statusHistory: appendStatusHistory(order, 'Delivered', now, 'delivery'),
          updatedAt: now,
          timestamps: {
            createdAt: order.timestamps?.createdAt || order.createdAt || now,
            updatedAt: now,
          },
        };
        orders[orderIndex] = updatedOrder;

        // 4. Update partner (clear activeOrderId, increment totalDeliveries, restore availability)
        if (partnerIndex !== -1) {
          const currentPartner = partners[partnerIndex];
          partners[partnerIndex] = {
            ...currentPartner,
            activeOrderId: null,
            totalDeliveries: (currentPartner.totalDeliveries || 0) + 1,
            isAvailable: true,
            updatedAt: now,
          };
        }

        // 5. Atomic writes to both collections
        await this.orderRepository.store._writeAtomic(
          this.orderRepository.collection,
          orders
        );
        await this.deliveryRepository.store._writeAtomic(
          this.deliveryRepository.collection,
          partners
        );

        return stripOrderOtp(JSON.parse(JSON.stringify(updatedOrder)));
      }
    );
  }

  /**
   * Updates allowed profile fields.
   *
   * @param {string} userId
   * @param {object} updateData
   * @param {string} [partnerId]
   * @returns {Promise<object>}
   */
  async updateProfile(userId, updateData, partnerId = null) {
    if (!userId) {
      const err = new Error('User ID is required');
      err.statusCode = 401;
      err.code = 'UNAUTHORIZED';
      throw err;
    }

    // 1. Validate update payload
    const validation = validateDeliveryPartnerUpdate(updateData);
    if (!validation.valid) {
      const err = new Error(validation.errors[0]?.message || 'Validation error');
      err.statusCode = 400;
      err.code = 'VALIDATION_ERROR';
      err.details = validation.errors;
      throw err;
    }

    // 2. Fetch existing profile
    let partner;
    if (partnerId) {
      partner = await this.deliveryRepository.findById(partnerId);
      if (!partner) {
        const err = new Error(`Delivery partner with ID '${partnerId}' not found`);
        err.statusCode = 404;
        err.code = 'NOT_FOUND';
        throw err;
      }
      if (partner.userId !== userId) {
        const err = new Error('Forbidden: You are not authorized to update this profile');
        err.statusCode = 403;
        err.code = 'FORBIDDEN';
        throw err;
      }
    } else {
      partner = await this.getProfileByUserId(userId);
    }

    // 3. Availability rule: cannot become available if activeOrderId is not null
    if (updateData.isAvailable === true && partner.activeOrderId !== null) {
      const err = new Error('A partner with an active order cannot become available for another order');
      err.statusCode = 400;
      err.code = 'ACTIVE_ORDER_RESTRICTION';
      throw err;
    }

    // 4. Strip protected fields
    // eslint-disable-next-line no-unused-vars
    const {
      id: _id,
      userId: _userId,
      activeOrderId: _activeOrderId,
      totalDeliveries: _totalDeliveries,
      createdAt: _createdAt,
      updatedAt: _updatedAt,
      ...safeUpdates
    } = updateData;

    return this.deliveryRepository.update(partner.id, safeUpdates);
  }

  /**
   * Stores the courier's last shared location so dispatch can rank nearby
   * pickups. This is intentionally a dedicated endpoint: profile updates may
   * never write location fields.
   *
   * @param {string} userId
   * @param {{ latitude: number, longitude: number }} data
   * @returns {Promise<object>}
   */
  async updateLocation(userId, data) {
    const validation = validateLocationUpdate(data);
    if (!validation.valid) {
      const err = new Error(validation.errors[0]?.message || 'Invalid location');
      err.statusCode = 400;
      err.code = 'VALIDATION_ERROR';
      err.details = validation.errors;
      throw err;
    }

    const partner = await this.getProfileByUserId(userId);
    const now = new Date().toISOString();

    return this.deliveryRepository.update(partner.id, {
      currentLocation: {
        latitude: Number(data.latitude),
        longitude: Number(data.longitude),
      },
      locationUpdatedAt: now,
    });
  }

  /**
   * Toggles availability status for the authenticated partner.
   *
   * @param {string} userId
   * @param {boolean} isAvailable
   * @returns {Promise<object>}
   */
  async setAvailability(userId, isAvailable) {
    if (typeof isAvailable !== 'boolean') {
      const err = new Error("Field 'isAvailable' must be a boolean value");
      err.statusCode = 400;
      err.code = 'VALIDATION_ERROR';
      throw err;
    }

    const partner = await this.getProfileByUserId(userId);

    if (isAvailable === true && partner.activeOrderId !== null) {
      const err = new Error('A partner with an active order cannot become available for another order');
      err.statusCode = 400;
      err.code = 'ACTIVE_ORDER_RESTRICTION';
      throw err;
    }

    return this.deliveryRepository.update(partner.id, { isAvailable });
  }
}

const defaultDeliveryService = new DeliveryService();
export default defaultDeliveryService;

// Workflow: State transitions enforce OUT_FOR_DELIVERY prior to DELIVERED resolution.
