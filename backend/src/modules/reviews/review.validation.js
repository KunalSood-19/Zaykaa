/**
 * @file review.validation.js
 * @description Input validation for verified ratings, edits and restaurant replies.
 */
import {
  MAX_COMMENT_LENGTH,
  MAX_REPLY_LENGTH,
  MAX_TAG_LENGTH,
  MAX_REVIEW_TAGS,
  REVIEW_SUBJECT_TYPES,
  findSuspiciousComment,
  isValidRating,
  normalizeReviewTags,
} from '../../constants/review.js';

const CREATE_FIELDS = ['orderId', 'subjectType', 'rating', 'comment', 'tags'];
const UPDATE_FIELDS = ['rating', 'comment', 'tags'];

/**
 * Validates a review creation payload.
 *
 * @param {object} data
 * @returns {{ valid: boolean, errors: Array<{ field: string, message: string }> }}
 */
export function validateReviewCreate(data) {
  const errors = [];
  const payload = data && typeof data === 'object' && !Array.isArray(data) ? data : {};

  if (!payload || Object.keys(payload).length === 0) {
    return {
      valid: false,
      errors: [{ field: 'body', message: 'Request body is required' }],
    };
  }

  for (const key of Object.keys(payload)) {
    if (!CREATE_FIELDS.includes(key)) {
      errors.push({ field: key, message: `'${key}' is not an allowed review field` });
    }
  }

  if (typeof payload.orderId !== 'string' || !payload.orderId.trim()) {
    errors.push({ field: 'orderId', message: 'orderId is required' });
  }

  if (
    typeof payload.subjectType !== 'string' ||
    !Object.values(REVIEW_SUBJECT_TYPES).includes(payload.subjectType.trim())
  ) {
    errors.push({
      field: 'subjectType',
      message: `subjectType must be one of: ${Object.values(REVIEW_SUBJECT_TYPES).join(', ')}`,
    });
  }

  if (!isValidRating(payload.rating)) {
    errors.push({ field: 'rating', message: 'rating must be an integer between 1 and 5' });
  }

  if (payload.comment !== undefined && payload.comment !== null) {
    if (typeof payload.comment !== 'string') {
      errors.push({ field: 'comment', message: 'comment must be a string' });
    } else {
      const trimmed = payload.comment.trim();
      if (trimmed.length > MAX_COMMENT_LENGTH) {
        errors.push({
          field: 'comment',
          message: `comment cannot exceed ${MAX_COMMENT_LENGTH} characters`,
        });
      }
      const suspicious = findSuspiciousComment(trimmed);
      if (suspicious) {
        errors.push({ field: 'comment', message: suspicious });
      }
    }
  }

  if (payload.tags !== undefined && payload.tags !== null) {
    if (!Array.isArray(payload.tags)) {
      errors.push({ field: 'tags', message: 'tags must be an array' });
    } else {
      if (payload.tags.length > MAX_REVIEW_TAGS) {
        errors.push({ field: 'tags', message: `at most ${MAX_REVIEW_TAGS} tags are allowed` });
      }
      for (const tag of payload.tags) {
        if (typeof tag !== 'string' || tag.trim().length > MAX_TAG_LENGTH) {
          errors.push({ field: 'tags', message: 'each tag must be a short string' });
          break;
        }
      }
      const requested = new Set(
        payload.tags
          .filter((tag) => typeof tag === 'string')
          .map((tag) => tag.trim().toLowerCase())
      );
      const normalized = normalizeReviewTags(payload.tags);
      if (normalized.length !== requested.size) {
        errors.push({ field: 'tags', message: 'tags contain unsupported values' });
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Validates a review edit payload. Order and subject are immutable.
 *
 * @param {object} data
 * @returns {{ valid: boolean, errors: Array<{ field: string, message: string }> }}
 */
export function validateReviewUpdate(data) {
  const errors = [];
  const payload = data && typeof data === 'object' && !Array.isArray(data) ? data : {};

  if (Object.keys(payload).length === 0) {
    return { valid: false, errors: [{ field: 'body', message: 'At least one field is required' }] };
  }

  for (const key of Object.keys(payload)) {
    if (!UPDATE_FIELDS.includes(key)) {
      errors.push({ field: key, message: `'${key}' cannot be changed on a review` });
    }
  }

  if ('rating' in payload && !isValidRating(payload.rating)) {
    errors.push({ field: 'rating', message: 'rating must be an integer between 1 and 5' });
  }

  if ('comment' in payload) {
    if (payload.comment !== null && typeof payload.comment !== 'string') {
      errors.push({ field: 'comment', message: 'comment must be a string or null' });
    } else if (typeof payload.comment === 'string') {
      const trimmed = payload.comment.trim();
      if (trimmed.length > MAX_COMMENT_LENGTH) {
        errors.push({
          field: 'comment',
          message: `comment cannot exceed ${MAX_COMMENT_LENGTH} characters`,
        });
      }
      const suspicious = findSuspiciousComment(trimmed);
      if (suspicious) {
        errors.push({ field: 'comment', message: suspicious });
      }
    }
  }

  if ('tags' in payload) {
    if (!Array.isArray(payload.tags)) {
      errors.push({ field: 'tags', message: 'tags must be an array' });
    } else if (payload.tags.length > MAX_REVIEW_TAGS) {
      errors.push({ field: 'tags', message: `at most ${MAX_REVIEW_TAGS} tags are allowed` });
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Validates a restaurant reply.
 *
 * @param {object} data
 * @returns {{ valid: boolean, errors: Array<{ field: string, message: string }> }}
 */
export function validateReviewReply(data) {
  const errors = [];
  const payload = data && typeof data === 'object' && !Array.isArray(data) ? data : {};

  if (Object.keys(payload).length !== 1 || !('message' in payload)) {
    return {
      valid: false,
      errors: [{ field: 'body', message: 'A reply must contain only a message field' }],
    };
  }

  if (typeof payload.message !== 'string' || !payload.message.trim()) {
    errors.push({ field: 'message', message: 'message is required' });
  } else {
    if (payload.message.trim().length > MAX_REPLY_LENGTH) {
      errors.push({
        field: 'message',
        message: `message cannot exceed ${MAX_REPLY_LENGTH} characters`,
      });
    }
    const suspicious = findSuspiciousComment(payload.message);
    if (suspicious) {
      errors.push({ field: 'message', message: suspicious });
    }
  }

  return { valid: errors.length === 0, errors };
}

// End of review.validation.js
