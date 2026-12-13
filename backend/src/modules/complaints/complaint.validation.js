/**
 * @file complaint.validation.js
 * @description Validation for order-linked complaints and admin resolutions.
 */
import {
  COMPLAINT_CATEGORIES,
  COMPLAINT_SEVERITIES,
  COMPLAINT_STATUS,
  MODERATION_SUBJECT_TYPES,
  getAllowedComplaintSubjects,
} from '../../constants/moderation.js';

const CREATE_FIELDS = ['orderId', 'subjectType', 'category', 'severity', 'description'];
const UPDATE_FIELDS = ['status', 'resolution'];

/**
 * @param {object} data
 * @param {string} role
 * @returns {{ valid: boolean, errors: Array<{ field: string, message: string }> }}
 */
export function validateComplaintCreate(data, role) {
  const errors = [];
  const payload = data && typeof data === 'object' && !Array.isArray(data) ? data : {};

  if (Object.keys(payload).length === 0) {
    return { valid: false, errors: [{ field: 'body', message: 'Request body is required' }] };
  }

  for (const key of Object.keys(payload)) {
    if (!CREATE_FIELDS.includes(key)) {
      errors.push({ field: key, message: `'${key}' is not an allowed complaint field` });
    }
  }

  if (typeof payload.orderId !== 'string' || !payload.orderId.trim()) {
    errors.push({ field: 'orderId', message: 'orderId is required' });
  }

  const allowedSubjects = getAllowedComplaintSubjects(role);
  if (!allowedSubjects.length) {
    errors.push({ field: 'subjectType', message: `Role '${role}' cannot file complaints` });
  } else if (!allowedSubjects.includes(payload.subjectType)) {
    errors.push({
      field: 'subjectType',
      message: `subjectType must be one of: ${allowedSubjects.join(', ')}`,
    });
  }

  if (!COMPLAINT_CATEGORIES.includes(payload.category)) {
    errors.push({
      field: 'category',
      message: `category must be one of: ${COMPLAINT_CATEGORIES.join(', ')}`,
    });
  }

  if (payload.severity !== undefined && !COMPLAINT_SEVERITIES.includes(payload.severity)) {
    errors.push({
      field: 'severity',
      message: `severity must be one of: ${COMPLAINT_SEVERITIES.join(', ')}`,
    });
  }

  if (typeof payload.description !== 'string' || payload.description.trim().length < 10) {
    errors.push({
      field: 'description',
      message: 'description must be at least 10 characters',
    });
  } else if (payload.description.trim().length > 2000) {
    errors.push({ field: 'description', message: 'description cannot exceed 2000 characters' });
  }

  return { valid: errors.length === 0, errors };
}

/**
 * @param {object} data
 * @returns {{ valid: boolean, errors: Array<{ field: string, message: string }> }}
 */
export function validateComplaintUpdate(data) {
  const errors = [];
  const payload = data && typeof data === 'object' && !Array.isArray(data) ? data : {};

  if (Object.keys(payload).length === 0) {
    return { valid: false, errors: [{ field: 'body', message: 'At least one field is required' }] };
  }

  for (const key of Object.keys(payload)) {
    if (!UPDATE_FIELDS.includes(key)) {
      errors.push({ field: key, message: `'${key}' cannot be changed` });
    }
  }

  if (!Object.values(COMPLAINT_STATUS).includes(payload.status)) {
    errors.push({
      field: 'status',
      message: `status must be one of: ${Object.values(COMPLAINT_STATUS).join(', ')}`,
    });
  }

  if (
    [COMPLAINT_STATUS.RESOLVED, COMPLAINT_STATUS.REJECTED].includes(payload.status) &&
    (typeof payload.resolution !== 'string' || payload.resolution.trim().length < 5)
  ) {
    errors.push({
      field: 'resolution',
      message: 'A resolution note of at least 5 characters is required to close a complaint',
    });
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Ensures a subject type is one of the supported moderation subjects.
 *
 * @param {string} value
 * @returns {boolean}
 */
export function isModerationSubject(value) {
  return Object.values(MODERATION_SUBJECT_TYPES).includes(value);
}

// End of complaint.validation.js

// Validation: Validates complaint category, severity, and description length bounds.
