/**
 * @file moderation.js
 * @description Canonical trust, complaint, suspension and audit definitions.
 */

export const MODERATION_SUBJECT_TYPES = Object.freeze({
  CUSTOMER: 'customer',
  RESTAURANT: 'restaurant',
  DELIVERY: 'delivery',
});

export const COMPLAINT_CATEGORIES = Object.freeze([
  'food-quality',
  'late-delivery',
  'missing-items',
  'wrong-order',
  'hygiene',
  'payment',
  'staff-behaviour',
  'safety',
  'other',
]);

export const COMPLAINT_SEVERITIES = Object.freeze(['low', 'medium', 'high', 'critical']);

export const COMPLAINT_STATUS = Object.freeze({
  OPEN: 'open',
  INVESTIGATING: 'investigating',
  RESOLVED: 'resolved',
  REJECTED: 'rejected',
});

export const COMPLAINT_CLOSED_STATUSES = Object.freeze([
  COMPLAINT_STATUS.RESOLVED,
  COMPLAINT_STATUS.REJECTED,
]);

export const SUSPENSION_STATUS = Object.freeze({
  ACTIVE: 'active',
  LIFTED: 'lifted',
  EXPIRED: 'expired',
});

export const SUSPENSION_MIN_DAYS = 1;
export const SUSPENSION_MAX_DAYS = 365;

export const APPEAL_STATUS = Object.freeze({
  PENDING: 'pending',
  UPHELD: 'upheld',
  OVERTURNED: 'overturned',
});

export const AUDIT_ACTIONS = Object.freeze({
  SUSPENSION_CREATED: 'suspension.created',
  SUSPENSION_LIFTED: 'suspension.lifted',
  SUSPENSION_EXPIRED: 'suspension.expired',
  APPEAL_SUBMITTED: 'appeal.submitted',
  APPEAL_UPHELD: 'appeal.upheld',
  APPEAL_OVERTURNED: 'appeal.overturned',
  COMPLAINT_STATUS_CHANGED: 'complaint.status_changed',
  ADMIN_PROVISIONED: 'admin.provisioned',
  DELIVERY_ASSIGNED: 'delivery.partner_assigned',
});

/** Which subjects a role may complain about, and what a complaint is about. */
export const COMPLAINT_DIRECTIONS = Object.freeze({
  customer: Object.freeze(['restaurant', 'delivery']),
  restaurant: Object.freeze(['customer']),
  delivery: Object.freeze(['customer', 'restaurant']),
});

/**
 * Returns the subject types a complainant role may complain about.
 *
 * @param {string} role
 * @returns {string[]}
 */
export function getAllowedComplaintSubjects(role) {
  return COMPLAINT_DIRECTIONS[role] ? [...COMPLAINT_DIRECTIONS[role]] : [];
}

/**
 * Computes an ISO end timestamp for a suspension.
 *
 * @param {string|Date} startsAt
 * @param {number} durationDays
 * @returns {string}
 */
export function computeSuspensionEnd(startsAt, durationDays) {
  const start = new Date(startsAt);
  const base = Number.isNaN(start.getTime()) ? Date.now() : start.getTime();
  return new Date(base + durationDays * 24 * 60 * 60 * 1000).toISOString();
}

/**
 * True when a suspension currently restricts the account. An active record
 * whose end time has passed is treated as expired without a background job.
 *
 * @param {object|null|undefined} suspension
 * @param {Date} [now]
 * @returns {boolean}
 */
export function isSuspensionActive(suspension, now = new Date()) {
  if (!suspension || suspension.status !== SUSPENSION_STATUS.ACTIVE) return false;
  if (!suspension.endsAt) return true;
  const end = new Date(suspension.endsAt).getTime();
  return Number.isFinite(end) && end > now.getTime();
}

/**
 * Returns the effective status of a suspension, accounting for expiry.
 *
 * @param {object} suspension
 * @param {Date} [now]
 * @returns {string}
 */
export function effectiveSuspensionStatus(suspension, now = new Date()) {
  if (suspension?.status === SUSPENSION_STATUS.ACTIVE && !isSuspensionActive(suspension, now)) {
    return SUSPENSION_STATUS.EXPIRED;
  }
  return suspension?.status || SUSPENSION_STATUS.EXPIRED;
}

/**
 * Risk bands are advisory only. They exist to help an admin read the dossier;
 * they never trigger a suspension on their own.
 *
 * @param {{ rating?: number, ratingCount?: number, openComplaints?: number, criticalComplaints?: number }} input
 * @returns {{ level: 'low'|'medium'|'high', score: number, reasons: string[] }}
 */
export function assessRisk({ rating = 0, ratingCount = 0, openComplaints = 0, criticalComplaints = 0 } = {}) {
  let score = 0;
  const reasons = [];

  if (ratingCount > 0 && rating > 0 && rating < 3) {
    score += 2;
    reasons.push('Average verified rating is below 3.0');
  } else if (ratingCount > 0 && rating > 0 && rating < 4) {
    score += 1;
    reasons.push('Average verified rating is below 4.0');
  }

  if (openComplaints >= 5) {
    score += 2;
    reasons.push('Five or more open complaints');
  } else if (openComplaints >= 2) {
    score += 1;
    reasons.push('Multiple open complaints');
  }

  if (criticalComplaints > 0) {
    score += 3;
    reasons.push('Critical safety or hygiene complaint on record');
  }

  return {
    level: score >= 4 ? 'high' : score >= 2 ? 'medium' : 'low',
    score,
    reasons,
  };
}

// End of moderation.js
