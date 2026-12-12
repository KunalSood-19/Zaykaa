/**
 * @file suspension.validation.js
 * @description Validation for suspensions, lifts and appeals.
 */
import {
  APPEAL_STATUS,
  MODERATION_SUBJECT_TYPES,
  SUSPENSION_MAX_DAYS,
  SUSPENSION_MIN_DAYS,
} from '../../constants/moderation.js';

const CREATE_FIELDS = ['subjectType', 'subjectId', 'reason', 'notes', 'durationDays'];

/**
 * @param {object} data
 * @returns {{ valid: boolean, errors: Array<{ field: string, message: string }> }}
 */
export function validateSuspensionCreate(data) {
  const errors = [];
  const payload = data && typeof data === 'object' && !Array.isArray(data) ? data : {};

  if (Object.keys(payload).length === 0) {
    return { valid: false, errors: [{ field: 'body', message: 'Request body is required' }] };
  }

  for (const key of Object.keys(payload)) {
    if (!CREATE_FIELDS.includes(key)) {
      errors.push({ field: key, message: `'${key}' is not an allowed suspension field` });
    }
  }

  if (!Object.values(MODERATION_SUBJECT_TYPES).includes(payload.subjectType)) {
    errors.push({
      field: 'subjectType',
      message: `subjectType must be one of: ${Object.values(MODERATION_SUBJECT_TYPES).join(', ')}`,
    });
  }

  if (typeof payload.subjectId !== 'string' || !payload.subjectId.trim()) {
    errors.push({ field: 'subjectId', message: 'subjectId is required' });
  }

  if (typeof payload.reason !== 'string' || payload.reason.trim().length < 10) {
    errors.push({ field: 'reason', message: 'A reason of at least 10 characters is required' });
  } else if (payload.reason.trim().length > 500) {
    errors.push({ field: 'reason', message: 'reason cannot exceed 500 characters' });
  }

  if (payload.notes !== undefined) {
    if (typeof payload.notes !== 'string' || payload.notes.length > 2000) {
      errors.push({ field: 'notes', message: 'notes must be a string under 2000 characters' });
    }
  }

  const days = Number(payload.durationDays);
  if (
    !Number.isInteger(days) ||
    days < SUSPENSION_MIN_DAYS ||
    days > SUSPENSION_MAX_DAYS
  ) {
    errors.push({
      field: 'durationDays',
      message: `durationDays must be a whole number between ${SUSPENSION_MIN_DAYS} and ${SUSPENSION_MAX_DAYS}`,
    });
  }

  return { valid: errors.length === 0, errors };
}

/**
 * @param {object} data
 * @returns {{ valid: boolean, errors: Array<{ field: string, message: string }> }}
 */
export function validateSuspensionLift(data) {
  const errors = [];
  const payload = data && typeof data === 'object' && !Array.isArray(data) ? data : {};

  if (Object.keys(payload).length !== 1 || !('reason' in payload)) {
    return { valid: false, errors: [{ field: 'body', message: 'A reason is required' }] };
  }

  if (typeof payload.reason !== 'string' || payload.reason.trim().length < 5) {
    errors.push({ field: 'reason', message: 'A lift reason of at least 5 characters is required' });
  }

  return { valid: errors.length === 0, errors };
}

/**
 * @param {object} data
 * @returns {{ valid: boolean, errors: Array<{ field: string, message: string }> }}
 */
export function validateAppealCreate(data) {
  const errors = [];
  const payload = data && typeof data === 'object' && !Array.isArray(data) ? data : {};

  if (Object.keys(payload).length !== 2 || !('suspensionId' in payload) || !('message' in payload)) {
    return {
      valid: false,
      errors: [{ field: 'body', message: 'suspensionId and message are required' }],
    };
  }

  if (typeof payload.suspensionId !== 'string' || !payload.suspensionId.trim()) {
    errors.push({ field: 'suspensionId', message: 'suspensionId is required' });
  }

  if (typeof payload.message !== 'string' || payload.message.trim().length < 20) {
    errors.push({ field: 'message', message: 'An appeal message of at least 20 characters is required' });
  } else if (payload.message.trim().length > 2000) {
    errors.push({ field: 'message', message: 'message cannot exceed 2000 characters' });
  }

  return { valid: errors.length === 0, errors };
}

/**
 * @param {object} data
 * @returns {{ valid: boolean, errors: Array<{ field: string, message: string }> }}
 */
export function validateAppealDecision(data) {
  const errors = [];
  const payload = data && typeof data === 'object' && !Array.isArray(data) ? data : {};

  if (Object.keys(payload).length !== 2 || !('decision' in payload) || !('reason' in payload)) {
    return {
      valid: false,
      errors: [{ field: 'body', message: 'decision and reason are required' }],
    };
  }

  if (![APPEAL_STATUS.UPHELD, APPEAL_STATUS.OVERTURNED].includes(payload.decision)) {
    errors.push({ field: 'decision', message: 'decision must be upheld or overturned' });
  }

  if (typeof payload.reason !== 'string' || payload.reason.trim().length < 5) {
    errors.push({ field: 'reason', message: 'A decision reason of at least 5 characters is required' });
  }

  return { valid: errors.length === 0, errors };
}

// End of suspension.validation.js
