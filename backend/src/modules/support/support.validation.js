/**
 * @file support.validation.js
 * @description Validation for support conversations, messages and escalation.
 */
import {
  COMPLAINT_CATEGORIES,
  COMPLAINT_SEVERITIES,
  getAllowedComplaintSubjects,
} from '../../constants/moderation.js';
import { SUPPORT_MESSAGE_MAX_LENGTH, SUPPORT_TOPICS } from '../../constants/support.js';

/**
 * @param {object} data
 * @returns {{ valid: boolean, errors: Array<{ field: string, message: string }> }}
 */
export function validateConversationCreate(data) {
  const errors = [];
  const payload = data && typeof data === 'object' && !Array.isArray(data) ? data : {};

  for (const key of Object.keys(payload)) {
    if (!['orderId', 'topic'].includes(key)) {
      errors.push({ field: key, message: `'${key}' is not an allowed conversation field` });
    }
  }

  if (payload.orderId !== undefined && (typeof payload.orderId !== 'string' || !payload.orderId.trim())) {
    errors.push({ field: 'orderId', message: 'orderId must be a non-empty string' });
  }

  if (payload.topic !== undefined && !SUPPORT_TOPICS.includes(payload.topic)) {
    errors.push({
      field: 'topic',
      message: `topic must be one of: ${SUPPORT_TOPICS.join(', ')}`,
    });
  }

  return { valid: errors.length === 0, errors };
}

/**
 * @param {object} data
 * @returns {{ valid: boolean, errors: Array<{ field: string, message: string }> }}
 */
export function validateMessage(data) {
  const errors = [];
  const payload = data && typeof data === 'object' && !Array.isArray(data) ? data : {};

  if (Object.keys(payload).length !== 1 || !('message' in payload)) {
    return { valid: false, errors: [{ field: 'body', message: 'A message is required' }] };
  }

  if (typeof payload.message !== 'string' || !payload.message.trim()) {
    errors.push({ field: 'message', message: 'message must be a non-empty string' });
  } else if (payload.message.trim().length > SUPPORT_MESSAGE_MAX_LENGTH) {
    errors.push({
      field: 'message',
      message: `message cannot exceed ${SUPPORT_MESSAGE_MAX_LENGTH} characters`,
    });
  }

  return { valid: errors.length === 0, errors };
}

/**
 * @param {object} data
 * @param {string} role
 * @returns {{ valid: boolean, errors: Array<{ field: string, message: string }> }}
 */
export function validateEscalation(data, role) {
  const errors = [];
  const payload = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  const allowedSubjects = getAllowedComplaintSubjects(role);

  for (const key of Object.keys(payload)) {
    if (!['subjectType', 'category', 'severity', 'description'].includes(key)) {
      errors.push({ field: key, message: `'${key}' is not an allowed escalation field` });
    }
  }

  if (payload.subjectType !== undefined && !allowedSubjects.includes(payload.subjectType)) {
    errors.push({
      field: 'subjectType',
      message: `subjectType must be one of: ${allowedSubjects.join(', ') || 'none for this role'}`,
    });
  }

  if (payload.category !== undefined && !COMPLAINT_CATEGORIES.includes(payload.category)) {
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

  if (payload.description !== undefined) {
    if (typeof payload.description !== 'string' || payload.description.trim().length < 10) {
      errors.push({
        field: 'description',
        message: 'description must be at least 10 characters',
      });
    } else if (payload.description.trim().length > 2000) {
      errors.push({ field: 'description', message: 'description cannot exceed 2000 characters' });
    }
  }

  return { valid: errors.length === 0, errors };
}

// End of support.validation.js
