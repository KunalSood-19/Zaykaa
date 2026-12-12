/**
 * @file review.js
 * @description Canonical review, rating and reply rules shared by services and tests.
 */

export const REVIEW_SUBJECT_TYPES = Object.freeze({
  RESTAURANT: 'restaurant',
  DELIVERY: 'delivery',
  CUSTOMER: 'customer',
});

export const REVIEW_REVIEWER_ROLES = Object.freeze({
  CUSTOMER: 'customer',
  RESTAURANT: 'restaurant',
  DELIVERY: 'delivery',
});

export const REVIEW_STATUS = Object.freeze({
  PUBLISHED: 'published',
  HIDDEN: 'hidden',
  UNDER_REVIEW: 'under_review',
});

export const MIN_RATING = 1;
export const MAX_RATING = 5;

/** Reviews may be corrected for this long after they are submitted. */
export const REVIEW_EDIT_WINDOW_HOURS = 48;

/** A restaurant may answer a review for this long after it was submitted. */
export const REVIEW_REPLY_WINDOW_DAYS = 30;

export const MAX_COMMENT_LENGTH = 1000;
export const MAX_REPLY_LENGTH = 600;
export const MAX_REVIEW_TAGS = 5;
export const MAX_TAG_LENGTH = 32;

/**
 * Tags a reviewer may attach. Kept small and intentional so ratings stay
 * comparable instead of turning into free-form marketing.
 */
export const ALLOWED_REVIEW_TAGS = Object.freeze([
  'tasty',
  'fresh',
  'value-for-money',
  'fast-delivery',
  'well-packaged',
  'polite-staff',
  'portion-size',
  'late-delivery',
  'cold-food',
  'missing-items',
  'poor-packaging',
  'hygiene',
]);

/**
 * Which subject a reviewer role is allowed to rate, and whether that review is
 * publicly readable. Customer feedback about restaurants is public. Feedback
 * about couriers and customers is operational only, which stops tit-for-tat
 * public ratings between the two sides of a delivery.
 */
export const REVIEW_DIRECTIONS = Object.freeze({
  customer: Object.freeze({
    restaurant: { visibility: 'public' },
    delivery: { visibility: 'internal' },
  }),
  restaurant: Object.freeze({
    customer: { visibility: 'private' },
  }),
  delivery: Object.freeze({
    customer: { visibility: 'private' },
  }),
});

/**
 * Returns the review direction rule for a reviewer role and subject type.
 *
 * @param {string} reviewerRole
 * @param {string} subjectType
 * @returns {{ visibility: 'public'|'internal'|'private' } | null}
 */
export function getReviewDirection(reviewerRole, subjectType) {
  const allowed = REVIEW_DIRECTIONS[reviewerRole];
  if (!allowed) return null;
  return allowed[subjectType] || null;
}

/**
 * True when a rating value is an integer between 1 and 5.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
export function isValidRating(value) {
  return Number.isInteger(value) && value >= MIN_RATING && value <= MAX_RATING;
}

/**
 * Normalises a tag list: lower-cases, trims, keeps allowed values and removes
 * duplicates while preserving order.
 *
 * @param {unknown} tags
 * @returns {string[]}
 */
export function normalizeReviewTags(tags) {
  if (!Array.isArray(tags)) return [];
  const seen = new Set();
  const normalized = [];
  for (const raw of tags) {
    if (typeof raw !== 'string') continue;
    const tag = raw.trim().toLowerCase();
    if (!ALLOWED_REVIEW_TAGS.includes(tag) || seen.has(tag)) continue;
    seen.add(tag);
    normalized.push(tag);
    if (normalized.length >= MAX_REVIEW_TAGS) break;
  }
  return normalized;
}

/**
 * Rejects comments that are only a URL, contain contact details, or repeat the
 * same character endlessly. These are the cheap signatures of fake reviews.
 *
 * @param {string} comment
 * @returns {string|null} A human-readable reason, or null when acceptable.
 */
export function findSuspiciousComment(comment) {
  if (typeof comment !== 'string') return null;
  const text = comment.trim();
  if (!text) return null;

  if (/https?:\/\//i.test(text) || /www\./i.test(text)) {
    return 'Links are not allowed in reviews';
  }

  // Phone numbers and email addresses used to move conversations off-platform.
  if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(text)) {
    return 'Email addresses are not allowed in reviews';
  }
  if (/(?:\+?\d[\d\s-]{8,}\d)/.test(text)) {
    return 'Phone numbers are not allowed in reviews';
  }

  if (/(.)\1{14,}/.test(text)) {
    return 'Reviews cannot repeat the same character';
  }

  return null;
}

/**
 * Computes an aggregate rating from a list of reviews.
 *
 * @param {Array<{ rating: number }>} reviews
 * @returns {{ rating: number, ratingCount: number, breakdown: Record<string, number> }}
 */
export function summarizeRatings(reviews = []) {
  const breakdown = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let total = 0;
  let count = 0;

  for (const review of reviews) {
    if (!isValidRating(review?.rating)) continue;
    breakdown[review.rating] += 1;
    total += review.rating;
    count += 1;
  }

  return {
    rating: count === 0 ? 0 : Number((total / count).toFixed(1)),
    ratingCount: count,
    breakdown,
  };
}

/**
 * True when the review is still inside its correction window.
 *
 * @param {{ createdAt?: string, submittedAt?: string }} review
 * @param {Date} [now]
 * @returns {boolean}
 */
export function isWithinEditWindow(review, now = new Date()) {
  const submitted = new Date(review?.submittedAt || review?.createdAt || 0).getTime();
  if (!Number.isFinite(submitted) || submitted <= 0) return false;
  return now.getTime() - submitted <= REVIEW_EDIT_WINDOW_HOURS * 60 * 60 * 1000;
}

// End of review.js
