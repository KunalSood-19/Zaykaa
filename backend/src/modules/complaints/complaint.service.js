/**
 * @file complaint.service.js
 * @description Verified complaints with an admin resolution trail.
 */
import defaultComplaintRepository from './complaint.repository.js';
import defaultOrderRepository from '../orders/order.repository.js';
import defaultRestaurantRepository from '../restaurants/restaurant.repository.js';
import defaultDeliveryRepository from '../delivery/delivery.repository.js';
import defaultCustomerRepository from '../customers/customer.repository.js';
import defaultAuditService from '../audit/audit.service.js';
import { ORDER_STATUS } from '../../constants/orderStatus.js';
import {
  AUDIT_ACTIONS,
  COMPLAINT_CLOSED_STATUSES,
  COMPLAINT_STATUS,
  getAllowedComplaintSubjects,
} from '../../constants/moderation.js';
import {
  validateComplaintCreate,
  validateComplaintUpdate,
} from './complaint.validation.js';

function httpError(statusCode, code, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

export class ComplaintService {
  /**
   * @param {object} [deps]
   */
  constructor({
    complaintRepository = defaultComplaintRepository,
    orderRepository = defaultOrderRepository,
    restaurantRepository = defaultRestaurantRepository,
    deliveryRepository = defaultDeliveryRepository,
    customerRepository = defaultCustomerRepository,
    auditService = defaultAuditService,
  } = {}) {
    this.complaintRepository = complaintRepository;
    this.orderRepository = orderRepository;
    this.restaurantRepository = restaurantRepository;
    this.deliveryRepository = deliveryRepository;
    this.customerRepository = customerRepository;
    this.auditService = auditService;
  }

  /**
   * Resolves the caller's role on an order and rejects outsiders.
   *
   * @param {object} order
   * @param {{ id: string, role: string }} user
   * @returns {Promise<string>}
   */
  async resolveParticipantRole(order, user) {
    if (user.role === 'customer' && String(order.customerId) === String(user.id)) {
      return 'customer';
    }
    if (user.role === 'restaurant') {
      const restaurant = await this.restaurantRepository.findById(order.restaurantId);
      if (restaurant && String(restaurant.ownerId) === String(user.id)) return 'restaurant';
    }
    if (user.role === 'delivery' && order.deliveryPartnerId) {
      const partner = await this.deliveryRepository.findByUserId(user.id);
      if (partner && String(partner.id) === String(order.deliveryPartnerId)) return 'delivery';
    }
    throw httpError(403, 'FORBIDDEN', 'You did not take part in this order');
  }

  /**
   * Maps a subject type to the identifier used on the order.
   *
   * @param {object} order
   * @param {string} subjectType
   * @returns {{ subjectId: string, subjectName: string }}
   */
  resolveSubject(order, subjectType) {
    if (subjectType === 'restaurant') {
      if (!order.restaurantId) throw httpError(400, 'SUBJECT_UNAVAILABLE', 'Order has no restaurant');
      return { subjectId: order.restaurantId, subjectName: order.restaurantName || 'Restaurant' };
    }
    if (subjectType === 'delivery') {
      if (!order.deliveryPartnerId) {
        throw httpError(400, 'SUBJECT_UNAVAILABLE', 'Order has no delivery partner');
      }
      return { subjectId: order.deliveryPartnerId, subjectName: 'Delivery partner' };
    }
    if (!order.customerId) throw httpError(400, 'SUBJECT_UNAVAILABLE', 'Order has no customer');
    return { subjectId: order.customerId, subjectName: order.customerName || 'Customer' };
  }

  /**
   * Files a complaint tied to an order the caller actually took part in.
   *
   * @param {{ id: string, role: string, name?: string }} user
   * @param {object} payload
   * @returns {Promise<object>}
   */
  async fileComplaint(user, payload) {
    const { valid, errors } = validateComplaintCreate(payload, user.role);
    if (!valid) {
      const err = httpError(400, 'VALIDATION_ERROR', errors[0].message);
      err.details = errors;
      throw err;
    }

    const order = await this.orderRepository.findById(payload.orderId);
    if (!order) throw httpError(404, 'ORDER_NOT_FOUND', 'Order not found');

    const role = await this.resolveParticipantRole(order, user);
    const allowed = getAllowedComplaintSubjects(role);
    if (!allowed.includes(payload.subjectType)) {
      throw httpError(
        403,
        'COMPLAINT_DIRECTION_FORBIDDEN',
        `A ${role} cannot complain about a ${payload.subjectType}`
      );
    }

    const { subjectId, subjectName } = this.resolveSubject(order, payload.subjectType);

    if (String(subjectId) === String(user.id)) {
      throw httpError(403, 'SELF_COMPLAINT_FORBIDDEN', 'You cannot complain about yourself');
    }

    const existing = await this.complaintRepository.findByOrderId(order.id);
    const duplicate = existing.find(
      (row) =>
        String(row.complainantId) === String(user.id) &&
        row.subjectType === payload.subjectType &&
        row.category === payload.category &&
        !COMPLAINT_CLOSED_STATUSES.includes(row.status)
    );
    if (duplicate) {
      throw httpError(409, 'COMPLAINT_ALREADY_OPEN', 'This complaint is already open');
    }

    const now = new Date().toISOString();
    const complaint = await this.complaintRepository.create({
      orderId: order.id,
      orderStatus: order.status,
      complainantId: user.id,
      complainantRole: role,
      complainantName: user.name || '',
      subjectType: payload.subjectType,
      subjectId,
      subjectName,
      category: payload.category,
      severity: payload.severity || 'medium',
      description: payload.description.trim(),
      status: COMPLAINT_STATUS.OPEN,
      resolution: null,
      verifiedOrder: order.status === ORDER_STATUS.DELIVERED,
      history: [
        {
          action: 'created',
          actorId: user.id,
          actorName: user.name || '',
          note: payload.description.trim(),
          at: now,
        },
      ],
      createdAt: now,
      updatedAt: now,
    });

    return this.toView(complaint);
  }

  /**
   * @param {string} id
   * @param {{ id: string, role: string }} user
   * @returns {Promise<object>}
   */
  async getComplaint(id, user) {
    const complaint = await this.complaintRepository.findById(id);
    if (!complaint) throw httpError(404, 'COMPLAINT_NOT_FOUND', 'Complaint not found');
    if (user.role !== 'admin' && String(complaint.complainantId) !== String(user.id)) {
      throw httpError(403, 'FORBIDDEN', 'You cannot view this complaint');
    }
    return this.toView(complaint);
  }

  /**
   * @param {{ id: string }} user
   * @returns {Promise<Array<object>>}
   */
  async getMyComplaints(user) {
    const rows = await this.complaintRepository.findByComplainantId(user.id);
    return rows
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map((row) => this.toView(row));
  }

  /**
   * Admin queue with filters.
   *
   * @param {{ status?: string, subjectType?: string, subjectId?: string, severity?: string, page?: number|string, limit?: number|string }} [filters]
   * @returns {Promise<{ complaints: Array<object>, meta: object }>}
   */
  async listComplaints({
    status,
    subjectType,
    subjectId,
    severity,
    page = 1,
    limit = 25,
  } = {}) {
    const rows = await this.complaintRepository.findAll((row) => {
      if (status && row.status !== status) return false;
      if (subjectType && row.subjectType !== subjectType) return false;
      if (subjectId && String(row.subjectId) !== String(subjectId)) return false;
      if (severity && row.severity !== severity) return false;
      return true;
    });

    rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const parsedPage = Math.max(1, parseInt(page, 10) || 1);
    const parsedLimit = Math.max(1, Math.min(100, parseInt(limit, 10) || 25));
    const start = (parsedPage - 1) * parsedLimit;

    return {
      complaints: rows.slice(start, start + parsedLimit).map((row) => this.toView(row)),
      meta: {
        page: parsedPage,
        limit: parsedLimit,
        total: rows.length,
        totalPages: Math.max(1, Math.ceil(rows.length / parsedLimit)),
      },
    };
  }

  /**
   * Admin resolution. Closed complaints cannot be reopened.
   *
   * @param {string} id
   * @param {{ id: string, name?: string }} admin
   * @param {object} payload
   * @returns {Promise<object>}
   */
  async updateComplaint(id, admin, payload) {
    const { valid, errors } = validateComplaintUpdate(payload);
    if (!valid) {
      const err = httpError(400, 'VALIDATION_ERROR', errors[0].message);
      err.details = errors;
      throw err;
    }

    const complaint = await this.complaintRepository.findById(id);
    if (!complaint) throw httpError(404, 'COMPLAINT_NOT_FOUND', 'Complaint not found');

    if (COMPLAINT_CLOSED_STATUSES.includes(complaint.status)) {
      throw httpError(409, 'COMPLAINT_CLOSED', 'A closed complaint cannot be changed');
    }

    const now = new Date().toISOString();
    const history = [
      ...(Array.isArray(complaint.history) ? complaint.history : []),
      {
        action: 'status_changed',
        actorId: admin.id,
        actorName: admin.name || '',
        note: payload.resolution || '',
        from: complaint.status,
        to: payload.status,
        at: now,
      },
    ];

    const updated = await this.complaintRepository.update(id, {
      status: payload.status,
      resolution: payload.resolution ? payload.resolution.trim() : complaint.resolution,
      resolvedBy: COMPLAINT_CLOSED_STATUSES.includes(payload.status) ? admin.id : null,
      resolvedByName: COMPLAINT_CLOSED_STATUSES.includes(payload.status) ? admin.name || '' : null,
      resolvedAt: COMPLAINT_CLOSED_STATUSES.includes(payload.status) ? now : null,
      history,
    });

    await this.auditService.record({
      actor: admin,
      action: AUDIT_ACTIONS.COMPLAINT_STATUS_CHANGED,
      targetType: 'complaint',
      targetId: complaint.id,
      reason: payload.resolution || `Status changed to ${payload.status}`,
      metadata: {
        from: complaint.status,
        to: payload.status,
        subjectType: complaint.subjectType,
        subjectId: complaint.subjectId,
      },
    });

    return this.toView(updated);
  }

  /**
   * Aggregates complaint counts for a subject, used by the trust dossier.
   *
   * @param {string} subjectType
   * @param {string} subjectId
   * @returns {Promise<{ total: number, open: number, critical: number, byCategory: Record<string, number> }>}
   */
  async summarizeForSubject(subjectType, subjectId) {
    const rows = await this.complaintRepository.findBySubject(subjectType, subjectId);
    const byCategory = {};
    let open = 0;
    let critical = 0;

    for (const row of rows) {
      byCategory[row.category] = (byCategory[row.category] || 0) + 1;
      if (!COMPLAINT_CLOSED_STATUSES.includes(row.status)) open += 1;
      if (row.severity === 'critical') critical += 1;
    }

    return { total: rows.length, open, critical, byCategory };
  }

  /**
   * @param {object} row
   * @returns {object}
   */
  toView(row) {
    return {
      id: row.id,
      orderId: row.orderId,
      complainantRole: row.complainantRole,
      complainantName: row.complainantName,
      subjectType: row.subjectType,
      subjectId: row.subjectId,
      subjectName: row.subjectName,
      category: row.category,
      severity: row.severity,
      description: row.description,
      status: row.status,
      resolution: row.resolution,
      resolvedByName: row.resolvedByName || null,
      resolvedAt: row.resolvedAt || null,
      verifiedOrder: row.verifiedOrder === true,
      history: Array.isArray(row.history) ? row.history : [],
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}

const defaultComplaintService = new ComplaintService();
export const complaintService = defaultComplaintService;
export default defaultComplaintService;

// Summary: Order-linked complaints with resolution history and admin audit.

// End of complaint.service.js

// Service: Enforces complaint state transitions and links affected order references.
