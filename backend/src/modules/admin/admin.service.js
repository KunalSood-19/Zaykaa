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
  effectiveSuspensionStatus,
} from '../../constants/moderation.js';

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
