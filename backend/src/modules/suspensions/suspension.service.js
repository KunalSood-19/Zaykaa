/**
 * @file suspension.service.js
 * @description Admin-reviewed suspensions, trust dossiers and the appeal path.
 */
import { generateId } from '../../utils/mongoStore.js';
import defaultSuspensionRepository from './suspension.repository.js';
import defaultAuthRepository from '../auth/auth.repository.js';
import defaultRestaurantRepository from '../restaurants/restaurant.repository.js';
import defaultDeliveryRepository from '../delivery/delivery.repository.js';
import defaultCustomerRepository from '../customers/customer.repository.js';
import defaultOrderRepository from '../orders/order.repository.js';
import defaultComplaintService from '../complaints/complaint.service.js';
import defaultAuditService from '../audit/audit.service.js';
import {
  APPEAL_STATUS,
  AUDIT_ACTIONS,
  MODERATION_SUBJECT_TYPES,
  SUSPENSION_STATUS,
  assessRisk,
  computeSuspensionEnd,
  effectiveSuspensionStatus,
  isSuspensionActive,
} from '../../constants/moderation.js';
import {
  validateAppealCreate,
  validateAppealDecision,
  validateSuspensionCreate,
  validateSuspensionLift,
} from './suspension.validation.js';

function httpError(statusCode, code, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

const SUSPENSION_POLICY =
  'A suspension requires explicit admin review of verified ratings, complaints, performance and the full dossier. Low ratings alone never trigger an action.';

export class SuspensionService {
  /**
   * @param {object} [deps]
   */
  constructor({
    suspensionRepository = defaultSuspensionRepository,
    authRepository = defaultAuthRepository,
    restaurantRepository = defaultRestaurantRepository,
    deliveryRepository = defaultDeliveryRepository,
    customerRepository = defaultCustomerRepository,
    orderRepository = defaultOrderRepository,
    complaintService = defaultComplaintService,
    auditService = defaultAuditService,
  } = {}) {
    this.suspensionRepository = suspensionRepository;
    this.authRepository = authRepository;
    this.restaurantRepository = restaurantRepository;
    this.deliveryRepository = deliveryRepository;
    this.customerRepository = customerRepository;
    this.orderRepository = orderRepository;
    this.complaintService = complaintService;
    this.auditService = auditService;
  }

  /**
   * Resolves the account behind a moderation subject.
   *
   * @param {string} subjectType
   * @param {string} subjectId
   * @returns {Promise<{ userId: string, displayName: string, record: object }>}
   */
  async resolveSubject(subjectType, subjectId) {
    if (subjectType === MODERATION_SUBJECT_TYPES.RESTAURANT) {
      const record = await this.restaurantRepository.findById(subjectId);
      if (!record) throw httpError(404, 'SUBJECT_NOT_FOUND', 'Restaurant not found');
      return { userId: record.ownerId, displayName: record.name, record };
    }

    if (subjectType === MODERATION_SUBJECT_TYPES.DELIVERY) {
      const record = await this.deliveryRepository.findById(subjectId);
      if (!record) throw httpError(404, 'SUBJECT_NOT_FOUND', 'Delivery partner not found');
      const user = await this.authRepository.findById(record.userId);
      return {
        userId: record.userId,
        displayName: user?.name || 'Delivery partner',
        record,
      };
    }

    if (subjectType === MODERATION_SUBJECT_TYPES.CUSTOMER) {
      const record = await this.customerRepository.findById(subjectId);
      const user = await this.authRepository.findById(subjectId);
      if (!record && !user) throw httpError(404, 'SUBJECT_NOT_FOUND', 'Customer not found');
      return {
        userId: subjectId,
        displayName: record?.name || user?.name || 'Customer',
        record: record || user,
      };
    }

    throw httpError(400, 'VALIDATION_ERROR', 'Unknown moderation subject type');
  }

  /**
   * Builds the evidence an admin must review before suspending anyone.
   *
   * @param {string} subjectType
   * @param {string} subjectId
   * @returns {Promise<object>}
   */
  async getTrustDossier(subjectType, subjectId) {
    const { userId, displayName, record } = await this.resolveSubject(subjectType, subjectId);
    const complaints = await this.complaintService.summarizeForSubject(subjectType, subjectId);
    const complaintsList = await this.complaintService.listComplaints({
      subjectType,
      subjectId,
      limit: 10,
    });
    const suspensions = await this.suspensionRepository.findBySubject(subjectType, subjectId);
    const orders = await this.orderRepository.findAll((order) => {
      if (subjectType === MODERATION_SUBJECT_TYPES.RESTAURANT) {
        return String(order.restaurantId) === String(subjectId);
      }
      if (subjectType === MODERATION_SUBJECT_TYPES.DELIVERY) {
        return String(order.deliveryPartnerId) === String(subjectId);
      }
      return String(order.customerId) === String(subjectId);
    });

    const delivered = orders.filter((order) => order.status === 'Delivered');
    const cancelled = orders.filter((order) => order.status === 'Cancelled');
    const rejected = orders.filter((order) => order.status === 'Rejected');
    const revenue = delivered.reduce(
      (sum, order) => sum + Number(order.pricing?.total || 0),
      0
    );

    const ratings =
      subjectType === MODERATION_SUBJECT_TYPES.RESTAURANT
        ? {
            rating: Number(record.rating) || 0,
            ratingCount: Number(record.ratingCount) || 0,
            verifiedRating: Number(record.verifiedRating) || 0,
            verifiedRatingCount: Number(record.verifiedRatingCount) || 0,
            breakdown: record.ratingBreakdown || null,
          }
        : subjectType === MODERATION_SUBJECT_TYPES.DELIVERY
          ? {
              rating: Number(record.rating) || 0,
              ratingCount: Number(record.ratingCount) || 0,
              verifiedRating: Number(record.verifiedRating) || 0,
              verifiedRatingCount: Number(record.verifiedRatingCount) || 0,
            }
          : {
              trustRating: Number(record.trustRating) || 0,
              trustRatingCount: Number(record.trustRatingCount) || 0,
            };

    const performance = {
      orders: orders.length,
      delivered: delivered.length,
      cancelled: cancelled.length,
      rejected: rejected.length,
      cancellationRate:
        orders.length === 0 ? 0 : Number(((cancelled.length + rejected.length) / orders.length).toFixed(2)),
      revenuePaise: revenue,
      totalDeliveries: Number(record.totalDeliveries) || 0,
    };

    const activeSuspension = suspensions.find((row) => isSuspensionActive(row)) || null;
    const risk = assessRisk({
      rating: ratings.rating || ratings.trustRating || 0,
      ratingCount: ratings.ratingCount || ratings.trustRatingCount || 0,
      openComplaints: complaints.open,
      criticalComplaints: complaints.critical,
    });

    return {
      subjectType,
      subjectId,
      userId,
      displayName,
      ratings,
      complaints: { ...complaints, recent: complaintsList.complaints },
      performance,
      suspensions: {
        active: activeSuspension ? this.toView(activeSuspension) : null,
        total: suspensions.length,
        history: suspensions.map((row) => this.toView(row)),
      },
      risk,
      automaticAction: false,
      requiresAdminReview: true,
      policy: SUSPENSION_POLICY,
    };
  }

  /**
   * Creates a suspension only after an admin supplies a reason and duration.
   * The dossier is snapshotted into the record so later evidence changes do
   * not rewrite history.
   *
   * @param {{ id: string, name?: string }} admin
   * @param {object} payload
   * @returns {Promise<object>}
   */
  async createSuspension(admin, payload) {
    const { valid, errors } = validateSuspensionCreate(payload);
    if (!valid) {
      const err = httpError(400, 'VALIDATION_ERROR', errors[0].message);
      err.details = errors;
      throw err;
    }

    const { userId, displayName, record } = await this.resolveSubject(
      payload.subjectType,
      payload.subjectId
    );
    const user = await this.authRepository.findById(userId);
    if (!user) throw httpError(404, 'SUBJECT_NOT_FOUND', 'Account for this subject was not found');

    const existing = await this.suspensionRepository.findActiveBySubject(
      payload.subjectType,
      payload.subjectId
    );
    if (existing && isSuspensionActive(existing)) {
      throw httpError(409, 'SUSPENSION_ALREADY_ACTIVE', 'This account is already suspended');
    }

    const now = new Date().toISOString();
    const durationDays = Number(payload.durationDays);
    const endsAt = computeSuspensionEnd(now, durationDays);
    const complaints = await this.complaintService.summarizeForSubject(
      payload.subjectType,
      payload.subjectId
    );

    const evidence = {
      ratings:
        payload.subjectType === MODERATION_SUBJECT_TYPES.CUSTOMER
          ? {
              trustRating: Number(record.trustRating) || 0,
              trustRatingCount: Number(record.trustRatingCount) || 0,
            }
          : {
              rating: Number(record.rating) || 0,
              ratingCount: Number(record.ratingCount) || 0,
              verifiedRating: Number(record.verifiedRating) || 0,
              verifiedRatingCount: Number(record.verifiedRatingCount) || 0,
            },
      complaints,
      performance: {
        totalDeliveries: Number(record.totalDeliveries) || 0,
      },
      capturedAt: now,
    };

    const suspension = await this.suspensionRepository.create({
      subjectType: payload.subjectType,
      subjectId: payload.subjectId,
      userId,
      subjectName: displayName,
      reason: payload.reason.trim(),
      notes: payload.notes ? payload.notes.trim() : '',
      durationDays,
      startsAt: now,
      endsAt,
      status: SUSPENSION_STATUS.ACTIVE,
      evidence,
      createdBy: admin.id,
      createdByName: admin.name || '',
      appeal: null,
      history: [
        {
          action: 'created',
          actorId: admin.id,
          actorName: admin.name || '',
          reason: payload.reason.trim(),
          at: now,
        },
      ],
    });

    await this.authRepository.update(userId, {
      suspension: {
        id: suspension.id,
        status: SUSPENSION_STATUS.ACTIVE,
        reason: suspension.reason,
        startsAt: now,
        endsAt,
        appealPath: '/appeal',
      },
    });

    await this.auditService.record({
      actor: admin,
      action: AUDIT_ACTIONS.SUSPENSION_CREATED,
      targetType: 'suspension',
      targetId: suspension.id,
      reason: suspension.reason,
      metadata: {
        subjectType: suspension.subjectType,
        subjectId: suspension.subjectId,
        userId,
        durationDays,
        endsAt,
        evidence,
      },
    });

    return this.toView(suspension);
  }

  /**
   * Lifts a suspension early, always with a written reason.
   *
   * @param {string} id
   * @param {{ id: string, name?: string }} admin
   * @param {object} payload
   * @returns {Promise<object>}
   */
  async liftSuspension(id, admin, payload) {
    const { valid, errors } = validateSuspensionLift(payload);
    if (!valid) {
      const err = httpError(400, 'VALIDATION_ERROR', errors[0].message);
      err.details = errors;
      throw err;
    }

    const suspension = await this.suspensionRepository.findById(id);
    if (!suspension) throw httpError(404, 'SUSPENSION_NOT_FOUND', 'Suspension not found');
    if (suspension.status !== SUSPENSION_STATUS.ACTIVE) {
      throw httpError(409, 'SUSPENSION_NOT_ACTIVE', 'This suspension is not active');
    }

    const now = new Date().toISOString();
    const history = [
      ...(Array.isArray(suspension.history) ? suspension.history : []),
      {
        action: 'lifted',
        actorId: admin.id,
        actorName: admin.name || '',
        reason: payload.reason.trim(),
        at: now,
      },
    ];

    const updated = await this.suspensionRepository.update(id, {
      status: SUSPENSION_STATUS.LIFTED,
      liftedBy: admin.id,
      liftedByName: admin.name || '',
      liftedAt: now,
      liftReason: payload.reason.trim(),
      history,
    });

    await this.authRepository.update(suspension.userId, {
      suspension: {
        id: suspension.id,
        status: SUSPENSION_STATUS.LIFTED,
        reason: suspension.reason,
        startsAt: suspension.startsAt,
        endsAt: suspension.endsAt,
        liftedAt: now,
        appealPath: '/appeal',
      },
    });

    await this.auditService.record({
      actor: admin,
      action: AUDIT_ACTIONS.SUSPENSION_LIFTED,
      targetType: 'suspension',
      targetId: suspension.id,
      reason: payload.reason.trim(),
      metadata: {
        subjectType: suspension.subjectType,
        subjectId: suspension.subjectId,
        userId: suspension.userId,
      },
    });

    return this.toView(updated);
  }

  /**
   * Lists suspensions for the admin console.
   *
   * @param {{ status?: string, subjectType?: string, subjectId?: string, page?: number|string, limit?: number|string }} [filters]
   * @returns {Promise<{ suspensions: Array<object>, meta: object }>}
   */
  async listSuspensions({ status, subjectType, subjectId, page = 1, limit = 25 } = {}) {
    const rows = await this.suspensionRepository.findAll((row) => {
      if (status && effectiveSuspensionStatus(row) !== status) return false;
      if (subjectType && row.subjectType !== subjectType) return false;
      if (subjectId && String(row.subjectId) !== String(subjectId)) return false;
      return true;
    });

    rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const parsedPage = Math.max(1, parseInt(page, 10) || 1);
    const parsedLimit = Math.max(1, Math.min(100, parseInt(limit, 10) || 25));
    const start = (parsedPage - 1) * parsedLimit;

    return {
      suspensions: rows.slice(start, start + parsedLimit).map((row) => this.toView(row)),
      meta: {
        page: parsedPage,
        limit: parsedLimit,
        total: rows.length,
        totalPages: Math.max(1, Math.ceil(rows.length / parsedLimit)),
      },
    };
  }

  /**
   * The suspended user's own suspension and appeal state.
   *
   * @param {{ id: string }} user
   * @returns {Promise<object|null>}
   */
  async getMySuspension(user) {
    const rows = await this.suspensionRepository.findByUserId(user.id);
    const latest = rows[0] || null;
    return latest ? this.toView(latest) : null;
  }

  /**
   * Files the single appeal allowed per suspension.
   *
   * @param {{ id: string, name?: string }} user
   * @param {object} payload
   * @returns {Promise<object>}
   */
  async submitAppeal(user, payload) {
    const { valid, errors } = validateAppealCreate(payload);
    if (!valid) {
      const err = httpError(400, 'VALIDATION_ERROR', errors[0].message);
      err.details = errors;
      throw err;
    }

    const suspension = await this.suspensionRepository.findById(payload.suspensionId);
    if (!suspension) throw httpError(404, 'SUSPENSION_NOT_FOUND', 'Suspension not found');
    if (String(suspension.userId) !== String(user.id)) {
      throw httpError(403, 'FORBIDDEN', 'This suspension is not yours');
    }
    if (suspension.status !== SUSPENSION_STATUS.ACTIVE) {
      throw httpError(409, 'SUSPENSION_NOT_ACTIVE', 'This suspension is no longer active');
    }
    if (suspension.appeal) {
      throw httpError(409, 'APPEAL_ALREADY_FILED', 'An appeal has already been filed');
    }

    const now = new Date().toISOString();
    const appeal = {
      id: generateId('apl'),
      message: payload.message.trim(),
      status: APPEAL_STATUS.PENDING,
      submittedAt: now,
      decidedBy: null,
      decidedByName: null,
      decidedAt: null,
      decisionReason: null,
    };

    const history = [
      ...(Array.isArray(suspension.history) ? suspension.history : []),
      {
        action: 'appeal_submitted',
        actorId: user.id,
        actorName: user.name || '',
        reason: appeal.message,
        at: now,
      },
    ];

    const updated = await this.suspensionRepository.update(suspension.id, { appeal, history });

    await this.auditService.record({
      actor: user,
      action: AUDIT_ACTIONS.APPEAL_SUBMITTED,
      targetType: 'suspension',
      targetId: suspension.id,
      reason: appeal.message,
      metadata: { appealId: appeal.id, subjectType: suspension.subjectType },
    });

    return this.toView(updated);
  }

  /**
   * Admin appeal queue.
   *
   * @param {{ status?: string, page?: number|string, limit?: number|string }} [filters]
   * @returns {Promise<{ appeals: Array<object>, meta: object }>}
   */
  async listAppeals({ status, page = 1, limit = 25 } = {}) {
    const rows = await this.suspensionRepository.findAll((row) => Boolean(row.appeal));
    const filtered = rows.filter((row) => !status || row.appeal.status === status);
    filtered.sort(
      (a, b) =>
        new Date(b.appeal.submittedAt).getTime() - new Date(a.appeal.submittedAt).getTime()
    );

    const parsedPage = Math.max(1, parseInt(page, 10) || 1);
    const parsedLimit = Math.max(1, Math.min(100, parseInt(limit, 10) || 25));
    const start = (parsedPage - 1) * parsedLimit;

    return {
      appeals: filtered.slice(start, start + parsedLimit).map((row) => ({
        appeal: row.appeal,
        suspension: this.toView(row),
      })),
      meta: {
        page: parsedPage,
        limit: parsedLimit,
        total: filtered.length,
        totalPages: Math.max(1, Math.ceil(filtered.length / parsedLimit)),
      },
    };
  }

  /**
   * Decides an appeal. Overturning it lifts the suspension immediately.
   *
   * @param {string} appealId
   * @param {{ id: string, name?: string }} admin
   * @param {object} payload
   * @returns {Promise<object>}
   */
  async decideAppeal(appealId, admin, payload) {
    const { valid, errors } = validateAppealDecision(payload);
    if (!valid) {
      const err = httpError(400, 'VALIDATION_ERROR', errors[0].message);
      err.details = errors;
      throw err;
    }

    const rows = await this.suspensionRepository.findAll(
      (row) => row.appeal && row.appeal.id === appealId
    );
    const suspension = rows[0];
    if (!suspension) throw httpError(404, 'APPEAL_NOT_FOUND', 'Appeal not found');
    if (suspension.appeal.status !== APPEAL_STATUS.PENDING) {
      throw httpError(409, 'APPEAL_ALREADY_DECIDED', 'This appeal has already been decided');
    }

    const now = new Date().toISOString();
    const decision = payload.decision === APPEAL_STATUS.OVERTURNED
      ? APPEAL_STATUS.OVERTURNED
      : APPEAL_STATUS.UPHELD;

    const appeal = {
      ...suspension.appeal,
      status: decision,
      decidedBy: admin.id,
      decidedByName: admin.name || '',
      decidedAt: now,
      decisionReason: payload.reason.trim(),
    };

    let updated = await this.suspensionRepository.update(suspension.id, { appeal });

    if (decision === APPEAL_STATUS.OVERTURNED) {
      updated = await this.liftSuspension(suspension.id, admin, {
        reason: `Appeal overturned: ${payload.reason.trim()}`,
      });
      updated = await this.suspensionRepository.update(suspension.id, { appeal });
    }

    await this.auditService.record({
      actor: admin,
      action:
        decision === APPEAL_STATUS.OVERTURNED
          ? AUDIT_ACTIONS.APPEAL_OVERTURNED
          : AUDIT_ACTIONS.APPEAL_UPHELD,
      targetType: 'suspension',
      targetId: suspension.id,
      reason: payload.reason.trim(),
      metadata: { appealId, decision },
    });

    return this.toView(updated);
  }

  /**
   * Safe admin/user view of a suspension.
   *
   * @param {object} row
   * @returns {object}
   */
  toView(row) {
    const status = effectiveSuspensionStatus(row);
    return {
      id: row.id,
      subjectType: row.subjectType,
      subjectId: row.subjectId,
      subjectName: row.subjectName,
      userId: row.userId,
      reason: row.reason,
      notes: row.notes || '',
      durationDays: row.durationDays,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      status,
      evidence: row.evidence || null,
      createdBy: row.createdBy,
      createdByName: row.createdByName || '',
      createdAt: row.createdAt,
      liftedBy: row.liftedBy || null,
      liftedByName: row.liftedByName || null,
      liftedAt: row.liftedAt || null,
      liftReason: row.liftReason || null,
      appeal: row.appeal || null,
      canAppeal: status === SUSPENSION_STATUS.ACTIVE && !row.appeal,
      appealPath: '/appeal',
      history: Array.isArray(row.history) ? row.history : [],
    };
  }
}

const defaultSuspensionService = new SuspensionService();
export const suspensionService = defaultSuspensionService;
export default defaultSuspensionService;

// Summary: Admin-reviewed suspensions with evidence snapshots and one appeal.

// End of suspension.service.js
