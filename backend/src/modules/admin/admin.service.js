/**
 * @file admin.service.js
 * @description Read models and moderation actions for the admin console.
 */
import defaultAuthRepository from '../auth/auth.repository.js';
import defaultRestaurantRepository from '../restaurants/restaurant.repository.js';
import defaultDeliveryRepository from '../delivery/delivery.repository.js';
import defaultCustomerRepository from '../customers/customer.repository.js';
import defaultOrderRepository from '../orders/order.repository.js';
import defaultComplaintService from '../complaints/complaint.service.js';
import defaultSuspensionService from '../suspensions/suspension.service.js';
import defaultAuditService from '../audit/audit.service.js';
import {
  COMPLAINT_CLOSED_STATUSES,
  SUSPENSION_STATUS,
  AUDIT_ACTIONS,
  effectiveSuspensionStatus,
} from '../../constants/moderation.js';
import {
  buildDeliveryEstimate,
  scorePartnerForOrder,
} from '../delivery/intelligence.js';

function sanitizeUser(user) {
  if (!user) return null;
  // eslint-disable-next-line no-unused-vars
  const {
    passwordHash,
    passwordResetCodeHash,
    passwordResetExpiresAt,
    passwordResetAttempts,
    passwordResetRequestedAt,
    ...safe
  } = user;
  return {
    ...safe,
    suspensionStatus: safe.suspension ? effectiveSuspensionStatus(safe.suspension) : null,
  };
}

export class AdminService {
  /**
   * @param {object} [deps]
   */
  constructor({
    authRepository = defaultAuthRepository,
    restaurantRepository = defaultRestaurantRepository,
    deliveryRepository = defaultDeliveryRepository,
    customerRepository = defaultCustomerRepository,
    orderRepository = defaultOrderRepository,
    complaintService = defaultComplaintService,
    suspensionService = defaultSuspensionService,
    auditService = defaultAuditService,
  } = {}) {
    this.authRepository = authRepository;
    this.restaurantRepository = restaurantRepository;
    this.deliveryRepository = deliveryRepository;
    this.customerRepository = customerRepository;
    this.orderRepository = orderRepository;
    this.complaintService = complaintService;
    this.suspensionService = suspensionService;
    this.auditService = auditService;
  }

  /**
   * Platform counters for the admin landing view.
   *
   * @returns {Promise<object>}
   */
  async getOverview() {
    const [users, restaurants, partners, orders, complaints, suspensions, appeals, audit] =
      await Promise.all([
        this.authRepository.findAll ? this.authRepository.findAll() : [],
        this.restaurantRepository.findAll(),
        this.deliveryRepository.findAll(),
        this.orderRepository.findAll(),
        this.complaintService.listComplaints({ limit: 100 }),
        this.suspensionService.listSuspensions({ limit: 100 }),
        this.suspensionService.listAppeals({ limit: 100 }),
        this.auditService.list({ limit: 8 }),
      ]);

    const byRole = users.reduce((acc, user) => {
      acc[user.role] = (acc[user.role] || 0) + 1;
      return acc;
    }, {});

    return {
      users: {
        total: users.length,
        byRole,
        suspended: users.filter(
          (user) => user.suspension && effectiveSuspensionStatus(user.suspension) === SUSPENSION_STATUS.ACTIVE
        ).length,
      },
      restaurants: restaurants.length,
      deliveryPartners: partners.length,
      orders: {
        total: orders.length,
        delivered: orders.filter((order) => order.status === 'Delivered').length,
        cancelled: orders.filter((order) => order.status === 'Cancelled').length,
      },
      complaints: {
        total: complaints.meta.total,
        open: complaints.complaints.filter(
          (complaint) => !COMPLAINT_CLOSED_STATUSES.includes(complaint.status)
        ).length,
      },
      suspensions: {
        total: suspensions.meta.total,
        active: suspensions.suspensions.filter((row) => row.status === SUSPENSION_STATUS.ACTIVE).length,
      },
      appeals: {
        total: appeals.meta.total,
        pending: appeals.appeals.filter((row) => row.appeal.status === 'pending').length,
      },
      recentAudit: audit.logs,
    };
  }

  /**
   * Sanitized account directory.
   *
   * @param {{ role?: string, search?: string, page?: number|string, limit?: number|string }} [filters]
   * @returns {Promise<{ users: Array<object>, meta: object }>}
   */
  async listUsers({ role, search, page = 1, limit = 25 } = {}) {
    if (typeof this.authRepository.findAll !== 'function') {
      return { users: [], meta: { page: 1, limit, total: 0, totalPages: 1 } };
    }

    const term = typeof search === 'string' ? search.trim().toLowerCase() : '';
    const rows = await this.authRepository.findAll((user) => {
      if (role && user.role !== role) return false;
      if (!term) return true;
      return (
        String(user.name || '').toLowerCase().includes(term) ||
        String(user.email || '').toLowerCase().includes(term) ||
        String(user.id || '').toLowerCase().includes(term)
      );
    });

    rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const parsedPage = Math.max(1, parseInt(page, 10) || 1);
    const parsedLimit = Math.max(1, Math.min(100, parseInt(limit, 10) || 25));
    const start = (parsedPage - 1) * parsedLimit;

    return {
      users: rows.slice(start, start + parsedLimit).map(sanitizeUser),
      meta: {
        page: parsedPage,
        limit: parsedLimit,
        total: rows.length,
        totalPages: Math.max(1, Math.ceil(rows.length / parsedLimit)),
      },
    };
  }

  /**
   * Moderation subject directory with live trust indicators.
   *
   * @param {{ type?: string, search?: string }} [filters]
   * @returns {Promise<Array<object>>}
   */
  async listSubjects({ type, search } = {}) {
    const term = typeof search === 'string' ? search.trim().toLowerCase() : '';
    const matches = (value) => !term || String(value || '').toLowerCase().includes(term);

    const [restaurants, partners, suspensions] = await Promise.all([
      this.restaurantRepository.findAll(),
      this.deliveryRepository.findAll(),
      this.suspensionService.listSuspensions({ limit: 1000 }),
    ]);

    const activeBySubject = new Map(
      suspensions.suspensions
        .filter((row) => row.status === SUSPENSION_STATUS.ACTIVE)
        .map((row) => [`${row.subjectType}:${row.subjectId}`, row])
    );

    const rows = [];

    if (!type || type === 'restaurant') {
      for (const restaurant of restaurants) {
        if (!matches(restaurant.name)) continue;
        const complaints = await this.complaintService.summarizeForSubject(
          'restaurant',
          restaurant.id
        );
        rows.push({
          subjectType: 'restaurant',
          subjectId: restaurant.id,
          name: restaurant.name,
          rating: Number(restaurant.rating) || 0,
          ratingCount: Number(restaurant.ratingCount) || 0,
          openComplaints: complaints.open,
          totalComplaints: complaints.total,
          activeSuspension: activeBySubject.get(`restaurant:${restaurant.id}`) || null,
        });
      }
    }

    if (!type || type === 'delivery') {
      for (const partner of partners) {
        const user = await this.authRepository.findById(partner.userId);
        if (!matches(user?.name) && !matches(partner.id)) continue;
        const complaints = await this.complaintService.summarizeForSubject(
          'delivery',
          partner.id
        );
        rows.push({
          subjectType: 'delivery',
          subjectId: partner.id,
          name: user?.name || 'Delivery partner',
          rating: Number(partner.rating) || 0,
          ratingCount: Number(partner.ratingCount) || 0,
          totalDeliveries: Number(partner.totalDeliveries) || 0,
          openComplaints: complaints.open,
          totalComplaints: complaints.total,
          activeSuspension: activeBySubject.get(`delivery:${partner.id}`) || null,
        });
      }
    }

    if (!type || type === 'customer') {
      const customers = await this.customerRepository.findAll();
      for (const customer of customers) {
        if (!matches(customer.name)) continue;
        const complaints = await this.complaintService.summarizeForSubject(
          'customer',
          customer.id
        );
        rows.push({
          subjectType: 'customer',
          subjectId: customer.id,
          name: customer.name || 'Customer',
          trustRating: Number(customer.trustRating) || 0,
          trustRatingCount: Number(customer.trustRatingCount) || 0,
          openComplaints: complaints.open,
          totalComplaints: complaints.total,
          activeSuspension: activeBySubject.get(`customer:${customer.id}`) || null,
        });
      }
    }

    return rows.sort((a, b) => {
      const aSuspended = a.activeSuspension ? 1 : 0;
      const bSuspended = b.activeSuspension ? 1 : 0;
      return bSuspended - aSuspended || b.openComplaints - a.openComplaints;
    });
  }

  /**
   * @param {string} subjectType
   * @param {string} subjectId
   * @returns {Promise<object>}
   */
  getDossier(subjectType, subjectId) {
    return this.suspensionService.getTrustDossier(subjectType, subjectId);
  }

  /**
   * @param {object} filters
   * @returns {Promise<object>}
   */
  listComplaints(filters) {
    return this.complaintService.listComplaints(filters);
  }

  /**
   * @param {string} id
   * @param {object} admin
   * @param {object} payload
   * @returns {Promise<object>}
   */
  updateComplaint(id, admin, payload) {
    return this.complaintService.updateComplaint(id, admin, payload);
  }

  /**
   * @param {object} filters
   * @returns {Promise<object>}
   */
  listSuspensions(filters) {
    return this.suspensionService.listSuspensions(filters);
  }

  /**
   * @param {object} admin
   * @param {object} payload
   * @returns {Promise<object>}
   */
  createSuspension(admin, payload) {
    return this.suspensionService.createSuspension(admin, payload);
  }

  /**
   * @param {string} id
   * @param {object} admin
   * @param {object} payload
   * @returns {Promise<object>}
   */
  liftSuspension(id, admin, payload) {
    return this.suspensionService.liftSuspension(id, admin, payload);
  }

  /**
   * @param {object} filters
   * @returns {Promise<object>}
   */
  listAppeals(filters) {
    return this.suspensionService.listAppeals(filters);
  }

  /**
   * @param {string} appealId
   * @param {object} admin
   * @param {object} payload
   * @returns {Promise<object>}
   */
  decideAppeal(appealId, admin, payload) {
    return this.suspensionService.decideAppeal(appealId, admin, payload);
  }

  /**
   * Orders with payment information, newest first. Refund-pending orders are
   * what the trust team actually acts on, so they can be filtered directly.
   *
   * @param {{ status?: string, search?: string, page?: number|string, limit?: number|string }} [filters]
   * @returns {Promise<{ orders: Array<object>, meta: object }>}
   */
  async listPaymentOrders({ status, search, page = 1, limit = 25 } = {}) {
    const orders = await this.orderRepository.findAll();
    const normalisedStatus = typeof status === 'string' ? status.trim().toLowerCase() : '';
    const needle = typeof search === 'string' ? search.trim().toLowerCase() : '';

    const filtered = orders.filter((order) => {
      const payment = order.payment;
      if (!payment || typeof payment !== 'object') return false;

      if (normalisedStatus && normalisedStatus !== 'all') {
        const paymentStatus = String(payment.status || '').toLowerCase();
        if (normalisedStatus === 'refund_pending') {
          if (paymentStatus !== 'refund pending') return false;
        } else if (normalisedStatus === 'paid') {
          if (paymentStatus !== 'paid') return false;
        } else if (normalisedStatus === 'refunded') {
          if (!['refunded', 'partially refunded'].includes(paymentStatus)) return false;
        } else if (normalisedStatus === 'unpaid') {
          if (!['pending', 'failed'].includes(paymentStatus)) return false;
        } else if (paymentStatus !== normalisedStatus) {
          return false;
        }
      }

      if (needle) {
        return [order.id, order.customerName, order.restaurantName, payment.razorpayPaymentId]
          .some((value) => String(value || '').toLowerCase().includes(needle));
      }
      return true;
    });

    filtered.sort(
      (a, b) =>
        new Date(b.timestamps?.createdAt || b.createdAt || 0).getTime() -
        new Date(a.timestamps?.createdAt || a.createdAt || 0).getTime()
    );

    const parsedPage = Math.max(1, parseInt(page, 10) || 1);
    const parsedLimit = Math.max(1, Math.min(100, parseInt(limit, 10) || 25));
    const start = (parsedPage - 1) * parsedLimit;
    const pageRows = filtered.slice(start, start + parsedLimit);

    return {
      orders: pageRows.map((order) => ({
        id: order.id,
        customerId: order.customerId,
        customerName: order.customerName || '',
        restaurantId: order.restaurantId,
        restaurantName: order.restaurantName || '',
        orderStatus: order.status,
        createdAt: order.timestamps?.createdAt || order.createdAt || null,
        pricing: order.pricing || {},
        payment: order.payment,
      })),
      meta: { page: parsedPage, limit: parsedLimit, total: filtered.length },
    };
  }

  /**
   * Live dispatch board: every in-flight order with its ETA, delay flag and
   * courier load, plus the fleet snapshot an operator needs to intervene.
   *
   * @returns {Promise<object>}
   */
  async getDeliveryBoard() {
    const ACTIVE_STATUSES = ['Accepted', 'Preparing', 'Ready for Pickup', 'Picked Up', 'Out for Delivery'];
    const [orders, partners, restaurants, users] = await Promise.all([
      this.orderRepository.findAll((order) => ACTIVE_STATUSES.includes(order.status)),
      this.deliveryRepository.findAll(),
      this.restaurantRepository.findAll(),
      this.authRepository.findAll ? this.authRepository.findAll() : [],
    ]);

    const restaurantById = new Map(restaurants.map((restaurant) => [restaurant.id, restaurant]));
    const partnerById = new Map(partners.map((partner) => [partner.id, partner]));
    const userById = new Map(users.map((user) => [user.id, user]));
    const now = new Date();

    const rows = orders.map((order) => {
      const restaurant = restaurantById.get(order.restaurantId) || null;
      const partner = order.deliveryPartnerId
        ? partnerById.get(order.deliveryPartnerId) || null
        : null;
      const partnerUser = partner ? userById.get(partner.userId) : null;
      const estimate = buildDeliveryEstimate({ order, restaurant, partner, now });

      return {
        id: order.id,
        status: order.status,
        restaurantId: order.restaurantId,
        restaurantName: order.restaurantName || restaurant?.name || '',
        restaurantLocation: restaurant?.location || null,
        customerName: order.customerName || '',
        deliveryAddress: order.deliveryAddress || null,
        total: Number(order.pricing?.total) || 0,
        assigned: Boolean(order.deliveryPartnerId),
        deliveryPartnerId: order.deliveryPartnerId || null,
        courierName:
          order.deliveryPartnerName || partnerUser?.name || (partner ? 'Delivery partner' : null),
        courierVehicle: order.deliveryVehicleType || partner?.vehicleType || '',
        courierPhone: order.deliveryPartnerPhone || partnerUser?.phone || '',
        courierLocation: partner?.currentLocation || null,
        courierLocationUpdatedAt: partner?.locationUpdatedAt || null,
        assignedAt: order.assignedAt || null,
        createdAt: order.timestamps?.createdAt || order.createdAt || null,
        estimate,
      };
    });

    rows.sort((a, b) => {
      if (a.estimate.delayed !== b.estimate.delayed) return b.estimate.delayed ? 1 : -1;
      const aPromised = new Date(a.estimate.promisedAt || 0).getTime();
      const bPromised = new Date(b.estimate.promisedAt || 0).getTime();
      return aPromised - bPromised;
    });

    const couriers = partners
      .map((partner) => ({
        id: partner.id,
        name: userById.get(partner.userId)?.name || 'Delivery partner',
        phone: userById.get(partner.userId)?.phone || '',
        vehicleType: partner.vehicleType || '',
        isAvailable: partner.isAvailable === true,
        activeOrderId: partner.activeOrderId || null,
        totalDeliveries: Number(partner.totalDeliveries) || 0,
        rating: Number(partner.rating) || 0,
        ratingCount: Number(partner.ratingCount) || 0,
        currentLocation: partner.currentLocation || null,
        locationUpdatedAt: partner.locationUpdatedAt || null,
      }))
      .sort((a, b) => {
        const aFree = a.isAvailable && !a.activeOrderId ? 1 : 0;
        const bFree = b.isAvailable && !b.activeOrderId ? 1 : 0;
        return bFree - aFree || b.totalDeliveries - a.totalDeliveries;
      });

    return {
      generatedAt: now.toISOString(),
      counts: {
        active: rows.length,
        unassigned: rows.filter((row) => !row.assigned).length,
        delayed: rows.filter((row) => row.estimate.delayed).length,
        availableCouriers: couriers.filter((courier) => courier.isAvailable && !courier.activeOrderId).length,
        busyCouriers: couriers.filter((courier) => courier.activeOrderId).length,
        offlineCouriers: couriers.filter((courier) => !courier.isAvailable && !courier.activeOrderId).length,
      },
      orders: rows,
      couriers,
    };
  }

  /**
   * Ranks free couriers for one unassigned order. Ineligible couriers are kept
   * in the response with a reason so an operator understands an empty pool.
   *
   * @param {string} orderId
   * @returns {Promise<object>}
   */
  async getAssignmentSuggestions(orderId) {
    const order = await this.orderRepository.findById(orderId);
    if (!order) {
      const err = new Error(`Order with ID '${orderId}' not found`);
      err.statusCode = 404;
      err.code = 'NOT_FOUND';
      throw err;
    }
    if (order.deliveryPartnerId) {
      const err = new Error('Order is already assigned to a delivery partner');
      err.statusCode = 409;
      err.code = 'CONFLICT';
      throw err;
    }
    if (!['Accepted', 'Preparing', 'Ready for Pickup'].includes(order.status)) {
      const err = new Error(
        `Order with status '${order.status}' is not eligible for delivery assignment`
      );
      err.statusCode = 400;
      err.code = 'ORDER_NOT_ELIGIBLE';
      throw err;
    }

    const [restaurant, partners, users] = await Promise.all([
      this.restaurantRepository.findById(order.restaurantId),
      this.deliveryRepository.findAll(),
      this.authRepository.findAll ? this.authRepository.findAll() : [],
    ]);
    const userById = new Map(users.map((user) => [user.id, user]));
    const now = new Date();

    const suggestions = partners
      .map((partner) => {
        const score = scorePartnerForOrder(partner, restaurant, order, now);
        const user = userById.get(partner.userId);
        return {
          partnerId: partner.id,
          name: user?.name || 'Delivery partner',
          phone: user?.phone || '',
          vehicleType: partner.vehicleType || '',
          totalDeliveries: Number(partner.totalDeliveries) || 0,
          rating: Number(partner.rating) || 0,
          ratingCount: Number(partner.ratingCount) || 0,
          currentLocation: partner.currentLocation || null,
          locationUpdatedAt: partner.locationUpdatedAt || null,
          ...score,
        };
      })
      .sort((a, b) => {
        if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
        return b.score - a.score;
      });

    return {
      order: {
        id: order.id,
        status: order.status,
        restaurantId: order.restaurantId,
        restaurantName: order.restaurantName || restaurant?.name || '',
        deliveryAddress: order.deliveryAddress || null,
        createdAt: order.timestamps?.createdAt || order.createdAt || null,
      },
      restaurant: restaurant
        ? {
            id: restaurant.id,
            name: restaurant.name,
            address: restaurant.address || null,
            location: restaurant.location || null,
          }
        : null,
      suggestions,
    };
  }

  /**
   * Atomically assigns a free courier to an eligible order and records why.
   * The courier's active order and the order's assignment move together, so a
   * crash cannot leave both sides disagreeing.
   *
   * @param {string} orderId
   * @param {string} partnerId
   * @param {{ reason?: string, actor: { id: string, name?: string, role?: string } }} input
   * @returns {Promise<object>}
   */
  async assignDeliveryPartner(orderId, partnerId, { reason, actor } = {}) {
    if (!partnerId || typeof partnerId !== 'string') {
      const err = new Error('A valid partnerId is required');
      err.statusCode = 400;
      err.code = 'VALIDATION_ERROR';
      throw err;
    }
    if (typeof reason !== 'string' || reason.trim().length < 5) {
      const err = new Error('Give a reason for this assignment (at least 5 characters)');
      err.statusCode = 400;
      err.code = 'VALIDATION_ERROR';
      throw err;
    }
    if (!actor?.id) {
      const err = new Error('An authenticated admin is required');
      err.statusCode = 401;
      err.code = 'UNAUTHORIZED';
      throw err;
    }

    const store = this.orderRepository.store;
    const ordersCollection = this.orderRepository.collection;
    const partnersCollection = this.deliveryRepository.collection;

    const assigned = await store._serializeMulti(
      [ordersCollection, partnersCollection],
      async () => {
        const orders = await store.readCollection(ordersCollection);
        const orderIndex = orders.findIndex((order) => order.id === orderId);
        if (orderIndex === -1) {
          const err = new Error(`Order with ID '${orderId}' not found`);
          err.statusCode = 404;
          err.code = 'NOT_FOUND';
          throw err;
        }
        const order = orders[orderIndex];
        if (order.deliveryPartnerId) {
          const err = new Error('Order is already assigned to a delivery partner');
          err.statusCode = 409;
          err.code = 'CONFLICT';
          throw err;
        }
        if (!['Accepted', 'Preparing', 'Ready for Pickup'].includes(order.status)) {
          const err = new Error(
            `Order with status '${order.status}' is not eligible for delivery assignment`
          );
          err.statusCode = 400;
          err.code = 'ORDER_NOT_ELIGIBLE';
          throw err;
        }

        const partners = await store.readCollection(partnersCollection);
        const partnerIndex = partners.findIndex((partner) => partner.id === partnerId);
        if (partnerIndex === -1) {
          const err = new Error(`Delivery partner with ID '${partnerId}' not found`);
          err.statusCode = 404;
          err.code = 'NOT_FOUND';
          throw err;
        }
        const partner = partners[partnerIndex];
        if (!partner.isAvailable) {
          const err = new Error('Partner is currently offline and cannot be assigned');
          err.statusCode = 400;
          err.code = 'PARTNER_UNAVAILABLE';
          throw err;
        }
        if (partner.activeOrderId) {
          const err = new Error('Partner already has an active order');
          err.statusCode = 400;
          err.code = 'ACTIVE_ORDER_RESTRICTION';
          throw err;
        }

        const partnerUser = await this.authRepository.findById(partner.userId);
        const now = new Date().toISOString();

        const updatedOrder = {
          ...order,
          deliveryPartnerId: partner.id,
          deliveryPartnerName: partnerUser?.name || '',
          deliveryPartnerPhone: partnerUser?.phone || '',
          deliveryVehicleType: partner.vehicleType || '',
          assignedAt: now,
          updatedAt: now,
          timestamps: {
            createdAt: order.timestamps?.createdAt || order.createdAt || now,
            updatedAt: now,
          },
        };
        const updatedPartner = {
          ...partner,
          activeOrderId: order.id,
          isAvailable: false,
          updatedAt: now,
        };

        orders[orderIndex] = updatedOrder;
        partners[partnerIndex] = updatedPartner;

        await store._writeAtomic(ordersCollection, orders);
        await store._writeAtomic(partnersCollection, partners);

        return { order: updatedOrder, partner: updatedPartner, partnerUser };
      }
    );

    await this.auditService.record({
      actor,
      action: AUDIT_ACTIONS.DELIVERY_ASSIGNED,
      targetType: 'order',
      targetId: orderId,
      reason: reason.trim(),
      metadata: {
        partnerId: assigned.partner.id,
        partnerName: assigned.partnerUser?.name || '',
        previousStatus: assigned.order.status,
      },
    });

    return {
      order: assigned.order,
      partner: {
        id: assigned.partner.id,
        name: assigned.partnerUser?.name || 'Delivery partner',
        vehicleType: assigned.partner.vehicleType || '',
      },
    };
  }

  /**
   * @param {object} filters
   * @returns {Promise<object>}
   */
  listAuditLogs(filters) {
    return this.auditService.list(filters);
  }
}

const defaultAdminService = new AdminService();
export const adminService = defaultAdminService;
export default defaultAdminService;

// Summary: Composes trust, complaint, suspension and audit services for admins.

// End of admin.service.js

// Service: Coordinates platform-wide moderation workflows, suspensions, and summary metrics.
