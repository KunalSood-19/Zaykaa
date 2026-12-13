/**
 * @file review.service.js
 * @description Verified, multi-sided order ratings with an edit window and replies.
 */
import defaultReviewRepository from './review.repository.js';
import defaultOrderRepository from '../orders/order.repository.js';
import defaultRestaurantRepository from '../restaurants/restaurant.repository.js';
import defaultDeliveryRepository from '../delivery/delivery.repository.js';
import defaultCustomerRepository from '../customers/customer.repository.js';
import { ORDER_STATUS } from '../../constants/orderStatus.js';
import {
  REVIEW_EDIT_WINDOW_HOURS,
  REVIEW_REPLY_WINDOW_DAYS,
  REVIEW_STATUS,
  REVIEW_SUBJECT_TYPES,
  getReviewDirection,
  isWithinEditWindow,
  normalizeReviewTags,
  summarizeRatings,
} from '../../constants/review.js';
import {
  validateReviewCreate,
  validateReviewReply,
  validateReviewUpdate,
} from './review.validation.js';

const SUBJECT_LABELS = {
  restaurant: 'Restaurant',
  delivery: 'Delivery partner',
  customer: 'Customer',
};

function httpError(statusCode, code, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

/**
 * Masks a display name so public reviews never expose a full identity.
 * "Priya Sharma" becomes "Priya S."
 *
 * @param {string} name
 * @returns {string}
 */
export function maskReviewerName(name) {
  if (typeof name !== 'string' || !name.trim()) return 'Zaykaa diner';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

function sortReviews(reviews, sortBy) {
  const byNewest = (a, b) =>
    new Date(b.submittedAt || b.createdAt || 0).getTime() -
    new Date(a.submittedAt || a.createdAt || 0).getTime();

  if (sortBy === 'highest') {
    return [...reviews].sort((a, b) => b.rating - a.rating || byNewest(a, b));
  }
  if (sortBy === 'lowest') {
    return [...reviews].sort((a, b) => a.rating - b.rating || byNewest(a, b));
  }
  return [...reviews].sort(byNewest);
}

export class ReviewService {
  /**
   * @param {object} [deps]
   * @param {import('./review.repository.js').ReviewRepository} [deps.reviewRepository]
   * @param {import('../orders/order.repository.js').OrderRepository} [deps.orderRepository]
   * @param {import('../restaurants/restaurant.repository.js').RestaurantRepository} [deps.restaurantRepository]
   * @param {import('../delivery/delivery.repository.js').DeliveryRepository} [deps.deliveryRepository]
   * @param {import('../customers/customer.repository.js').CustomerRepository} [deps.customerRepository]
   */
  constructor({
    reviewRepository = defaultReviewRepository,
    orderRepository = defaultOrderRepository,
    restaurantRepository = defaultRestaurantRepository,
    deliveryRepository = defaultDeliveryRepository,
    customerRepository = defaultCustomerRepository,
  } = {}) {
    this.reviewRepository = reviewRepository;
    this.orderRepository = orderRepository;
    this.restaurantRepository = restaurantRepository;
    this.deliveryRepository = deliveryRepository;
    this.customerRepository = customerRepository;
  }

  /**
   * Resolves who the authenticated user is on an order and refuses anyone who
   * did not take part in it. This is the single gate that makes reviews
   * verified — there is no path to rate an order you were not part of.
   *
   * @param {string} orderId
   * @param {{ id: string, role: string, name?: string }} user
   * @returns {Promise<{ order: object, role: string, reviewerId: string, restaurant?: object, partner?: object }>}
   */
  async resolveParticipant(orderId, user) {
    if (!orderId) {
      throw httpError(400, 'VALIDATION_ERROR', 'orderId is required');
    }
    if (!user?.id || !user?.role) {
      throw httpError(401, 'UNAUTHORIZED', 'Authentication is required');
    }

    const order = await this.orderRepository.findById(orderId);
    if (!order) {
      throw httpError(404, 'ORDER_NOT_FOUND', 'Order not found');
    }

    if (user.role === 'customer' && String(order.customerId) === String(user.id)) {
      return { order, role: 'customer', reviewerId: user.id };
    }

    if (user.role === 'restaurant') {
      const restaurant = await this.restaurantRepository.findById(order.restaurantId);
      if (restaurant && String(restaurant.ownerId) === String(user.id)) {
        return { order, role: 'restaurant', reviewerId: user.id, restaurant };
      }
    }

    if (user.role === 'delivery' && order.deliveryPartnerId) {
      const partner = await this.deliveryRepository.findByUserId(user.id);
      if (partner && String(partner.id) === String(order.deliveryPartnerId)) {
        return { order, role: 'delivery', reviewerId: user.id, partner };
      }
    }

    throw httpError(403, 'FORBIDDEN', 'You did not take part in this order');
  }

  /**
   * Resolves the subject a participant is allowed to rate for a given order.
   *
   * @param {object} order
   * @param {string} role
   * @param {string} subjectType
   * @returns {{ subjectId: string, subjectName: string, visibility: string }}
   */
  resolveSubject(order, role, subjectType) {
    const direction = getReviewDirection(role, subjectType);
    if (!direction) {
      throw httpError(
        403,
        'REVIEW_DIRECTION_FORBIDDEN',
        `A ${role} cannot review a ${subjectType} on this order`
      );
    }

    if (subjectType === REVIEW_SUBJECT_TYPES.RESTAURANT) {
      if (!order.restaurantId) {
        throw httpError(400, 'SUBJECT_UNAVAILABLE', 'This order has no restaurant');
      }
      return {
        subjectId: order.restaurantId,
        subjectName: order.restaurantName || 'Restaurant',
        visibility: direction.visibility,
      };
    }

    if (subjectType === REVIEW_SUBJECT_TYPES.DELIVERY) {
      if (!order.deliveryPartnerId) {
        throw httpError(
          400,
          'SUBJECT_UNAVAILABLE',
          'This order has no assigned delivery partner to review'
        );
      }
      return {
        subjectId: order.deliveryPartnerId,
        subjectName: 'Delivery partner',
        visibility: direction.visibility,
      };
    }

    if (!order.customerId) {
      throw httpError(400, 'SUBJECT_UNAVAILABLE', 'This order has no customer');
    }
    return {
      subjectId: order.customerId,
      subjectName: order.customerName || 'Customer',
      visibility: direction.visibility,
    };
  }

  /**
   * Builds a participant-facing view of a review. Private feedback never
   * exposes who wrote it, and internal feedback hides the identity from the
   * courier so a low rating cannot trigger retaliation.
   *
   * @param {object} review
   * @param {{ id: string }} user
   * @param {boolean} [anonymize]
   * @returns {object}
   */
  toParticipantView(review, user, anonymize = false) {
    const mine = String(review.reviewerId) === String(user.id);
    const canEdit = mine && isWithinEditWindow(review) && review.status === REVIEW_STATUS.PUBLISHED;

    return {
      id: review.id,
      orderId: review.orderId,
      reviewerRole: review.reviewerRole,
      subjectType: review.subjectType,
      subjectId: review.subjectId,
      subjectName: review.subjectName,
      rating: review.rating,
      comment: review.comment || '',
      tags: Array.isArray(review.tags) ? review.tags : [],
      verified: review.verified === true,
      status: review.status,
      visibility: review.visibility,
      mine,
      reviewerName: mine || anonymize ? undefined : maskReviewerName(review.reviewerName),
      reply: review.reply || null,
      editHistory: mine ? review.editHistory || [] : undefined,
      canEdit,
      submittedAt: review.submittedAt || review.createdAt,
      editedAt: review.editedAt || null,
      editDeadline: new Date(
        new Date(review.submittedAt || review.createdAt || 0).getTime() +
          REVIEW_EDIT_WINDOW_HOURS * 60 * 60 * 1000
      ).toISOString(),
    };
  }

  /**
   * Public review shape used on restaurant pages.
   *
   * @param {object} review
   * @returns {object}
   */
  toPublicView(review) {
    return {
      id: review.id,
      rating: review.rating,
      comment: review.comment || '',
      tags: Array.isArray(review.tags) ? review.tags : [],
      reviewerName: maskReviewerName(review.reviewerName),
      verified: review.verified === true,
      reply: review.reply || null,
      submittedAt: review.submittedAt || review.createdAt,
      editedAt: review.editedAt || null,
    };
  }

  /**
   * Lists every review the caller may leave on an order, including anything
   * already submitted.
   *
   * @param {string} orderId
   * @param {{ id: string, role: string, name?: string }} user
   * @returns {Promise<object>}
   */
  async getEligibility(orderId, user) {
    const context = await this.resolveParticipant(orderId, user);
    const { order, role } = context;
    const delivered = order.status === ORDER_STATUS.DELIVERED;
    const existing = await this.reviewRepository.findByOrderId(orderId);
    const mine = existing.filter((review) => String(review.reviewerId) === String(user.id));

    const subjectTypes =
      role === 'customer'
        ? [
            REVIEW_SUBJECT_TYPES.RESTAURANT,
            ...(order.deliveryPartnerId ? [REVIEW_SUBJECT_TYPES.DELIVERY] : []),
          ]
        : [REVIEW_SUBJECT_TYPES.CUSTOMER];

    const subjects = subjectTypes.map((subjectType) => {
      const { subjectId, subjectName } = this.resolveSubject(order, role, subjectType);
      const review = mine.find((entry) => entry.subjectType === subjectType) || null;

      let reason = null;
      if (!delivered) reason = 'ORDER_NOT_DELIVERED';
      else if (review) reason = 'ALREADY_REVIEWED';

      return {
        subjectType,
        subjectId,
        subjectName,
        label: SUBJECT_LABELS[subjectType] || subjectType,
        canReview: reason === null,
        reason,
        review: review ? this.toParticipantView(review, user) : null,
      };
    });

    return {
      orderId: order.id,
      orderStatus: order.status,
      delivered,
      deliveredAt: order.timestamps?.deliveredAt || null,
      canReview: delivered && subjects.some((subject) => subject.canReview),
      subjects,
    };
  }

  /**
   * Creates a verified rating. Only delivered orders qualify and only a
   * participant may rate the counterpart they actually dealt with.
   *
   * @param {{ id: string, role: string, name?: string }} user
   * @param {object} payload
   * @returns {Promise<object>}
   */
  async createReview(user, payload) {
    const { valid, errors } = validateReviewCreate(payload);
    if (!valid) {
      const err = httpError(400, 'VALIDATION_ERROR', errors[0].message);
      err.details = errors;
      throw err;
    }

    const context = await this.resolveParticipant(payload.orderId, user);
    const { order, role, reviewerId } = context;

    if (order.status !== ORDER_STATUS.DELIVERED) {
      throw httpError(
        403,
        'ORDER_NOT_DELIVERED',
        'Only delivered orders can be rated'
      );
    }

    const subjectType = payload.subjectType.trim();
    const { subjectId, subjectName, visibility } = this.resolveSubject(
      order,
      role,
      subjectType
    );

    if (String(subjectId) === String(reviewerId)) {
      throw httpError(403, 'SELF_REVIEW_FORBIDDEN', 'You cannot review yourself');
    }

    const review = await this.reviewRepository.create({
      orderId: order.id,
      reviewerId,
      reviewerRole: role,
      reviewerName: user.name || '',
      subjectType,
      subjectId,
      subjectName,
      rating: payload.rating,
      comment: typeof payload.comment === 'string' ? payload.comment.trim() : '',
      tags: normalizeReviewTags(payload.tags),
      verified: true,
      visibility,
      status: REVIEW_STATUS.PUBLISHED,
      reply: null,
      editHistory: [],
      flags: [],
      orderSnapshot: {
        restaurantName: order.restaurantName || '',
        deliveredAt: order.timestamps?.deliveredAt || order.updatedAt || null,
      },
    });

    await this.recomputeSubjectRating(subjectType, subjectId);
    return this.toParticipantView(review, user);
  }

  /**
   * Edits a review inside the correction window. History is appended, never
   * replaced, and nothing is ever deleted.
   *
   * @param {string} reviewId
   * @param {{ id: string, role: string, name?: string }} user
   * @param {object} payload
   * @returns {Promise<object>}
   */
  async updateReview(reviewId, user, payload) {
    const { valid, errors } = validateReviewUpdate(payload);
    if (!valid) {
      const err = httpError(400, 'VALIDATION_ERROR', errors[0].message);
      err.details = errors;
      throw err;
    }

    const review = await this.reviewRepository.findById(reviewId);
    if (!review) {
      throw httpError(404, 'REVIEW_NOT_FOUND', 'Review not found');
    }

    if (String(review.reviewerId) !== String(user.id)) {
      throw httpError(403, 'FORBIDDEN', 'You can only edit your own review');
    }

    if (!isWithinEditWindow(review)) {
      throw httpError(
        403,
        'REVIEW_EDIT_WINDOW_CLOSED',
        'This review can no longer be edited'
      );
    }

    const now = new Date().toISOString();
    const editHistory = [
      ...(Array.isArray(review.editHistory) ? review.editHistory : []),
      {
        editedAt: now,
        previousRating: review.rating,
        previousComment: review.comment || '',
        previousTags: Array.isArray(review.tags) ? review.tags : [],
      },
    ];

    const updates = {
      editHistory,
      editedAt: now,
    };

    if ('rating' in payload) updates.rating = payload.rating;
    if ('comment' in payload) {
      updates.comment = typeof payload.comment === 'string' ? payload.comment.trim() : '';
    }
    if ('tags' in payload) updates.tags = normalizeReviewTags(payload.tags);

    const updated = await this.reviewRepository.update(review.id, updates);

    if (updates.rating !== undefined && updates.rating !== review.rating) {
      await this.recomputeSubjectRating(review.subjectType, review.subjectId);
    }

    return this.toParticipantView(updated, user);
  }

  /**
   * Adds the single restaurant reply allowed per review. Replies cannot be
   * deleted or replaced, so the record stays honest.
   *
   * @param {string} reviewId
   * @param {{ id: string, role: string, name?: string }} user
   * @param {object} payload
   * @returns {Promise<object>}
   */
  async replyToReview(reviewId, user, payload) {
    const { valid, errors } = validateReviewReply(payload);
    if (!valid) {
      const err = httpError(400, 'VALIDATION_ERROR', errors[0].message);
      err.details = errors;
      throw err;
    }

    if (user.role !== 'restaurant') {
      throw httpError(403, 'FORBIDDEN', 'Only a restaurant can reply to a review');
    }

    const review = await this.reviewRepository.findById(reviewId);
    if (!review) {
      throw httpError(404, 'REVIEW_NOT_FOUND', 'Review not found');
    }

    if (review.subjectType !== REVIEW_SUBJECT_TYPES.RESTAURANT) {
      throw httpError(403, 'FORBIDDEN', 'Replies are only available on restaurant reviews');
    }

    const restaurant = await this.restaurantRepository.findById(review.subjectId);
    if (!restaurant || String(restaurant.ownerId) !== String(user.id)) {
      throw httpError(403, 'FORBIDDEN', 'You do not own the restaurant in this review');
    }

    if (review.reply) {
      throw httpError(409, 'REPLY_ALREADY_EXISTS', 'This review already has a reply');
    }

    const submittedAt = new Date(review.submittedAt || review.createdAt || 0).getTime();
    const replyWindowMs = REVIEW_REPLY_WINDOW_DAYS * 24 * 60 * 60 * 1000;
    if (Date.now() - submittedAt > replyWindowMs) {
      throw httpError(403, 'REPLY_WINDOW_CLOSED', 'The reply window for this review has closed');
    }

    const reply = {
      authorId: user.id,
      authorRole: 'restaurant',
      authorName: restaurant.name || user.name || 'Restaurant',
      message: payload.message.trim(),
      createdAt: new Date().toISOString(),
    };

    const updated = await this.reviewRepository.update(review.id, { reply });
    return this.toParticipantView(updated, user);
  }

  /**
   * Returns the reviews on an order that the caller is allowed to see.
   *
   * @param {string} orderId
   * @param {{ id: string, role: string, name?: string }} user
   * @returns {Promise<{ orderId: string, reviews: Array<object> }>}
   */
  async getOrderReviews(orderId, user) {
    const context = await this.resolveParticipant(orderId, user);
    const reviews = await this.reviewRepository.findByOrderId(orderId);

    const visible = reviews.filter((review) => {
      if (String(review.reviewerId) === String(user.id)) return true;
      if (review.visibility === 'public') return true;
      if (
        review.visibility === 'internal' &&
        context.role === 'delivery' &&
        review.subjectType === REVIEW_SUBJECT_TYPES.DELIVERY &&
        context.partner &&
        String(review.subjectId) === String(context.partner.id)
      ) {
        return true;
      }
      return false;
    });

    return {
      orderId,
      reviews: visible.map((review) =>
        this.toParticipantView(
          review,
          user,
          String(review.reviewerId) !== String(user.id) && review.visibility !== 'public'
        )
      ),
    };
  }

  /**
   * Lists every review the caller has written, newest first.
   *
   * @param {{ id: string }} user
   * @returns {Promise<Array<object>>}
   */
  async getMyReviews(user) {
    const reviews = await this.reviewRepository.findByReviewerId(user.id);
    return sortReviews(reviews, 'recent').map((review) =>
      this.toParticipantView(review, user)
    );
  }

  /**
   * Public paginated restaurant reviews with an aggregate summary.
   *
   * @param {string} restaurantId
   * @param {{ page?: number|string, limit?: number|string, sortBy?: string }} [options]
   * @returns {Promise<{ reviews: Array<object>, summary: object, meta: object }>}
   */
  async listRestaurantReviews(restaurantId, { page = 1, limit = 10, sortBy = 'recent' } = {}) {
    if (!restaurantId) {
      throw httpError(400, 'VALIDATION_ERROR', 'restaurantId is required');
    }

    const restaurant = await this.restaurantRepository.findById(restaurantId);
    if (!restaurant) {
      throw httpError(404, 'RESTAURANT_NOT_FOUND', 'Restaurant not found');
    }

    const all = await this.reviewRepository.findBySubject(
      REVIEW_SUBJECT_TYPES.RESTAURANT,
      restaurantId,
      { status: REVIEW_STATUS.PUBLISHED }
    );
    const publicReviews = all.filter((review) => review.visibility === 'public');
    const sorted = sortReviews(publicReviews, sortBy);

    const parsedPage = Math.max(1, parseInt(page, 10) || 1);
    const parsedLimit = Math.max(1, Math.min(50, parseInt(limit, 10) || 10));
    const start = (parsedPage - 1) * parsedLimit;

    return {
      reviews: sorted.slice(start, start + parsedLimit).map((review) => this.toPublicView(review)),
      summary: summarizeRatings(publicReviews),
      meta: {
        page: parsedPage,
        limit: parsedLimit,
        total: publicReviews.length,
        totalPages: Math.max(1, Math.ceil(publicReviews.length / parsedLimit)),
      },
    };
  }

  /**
   * Blends verified review ratings with whatever rating history a subject
   * already had. The baseline is captured once so historic ratings are never
   * lost, and later recomputations stay idempotent.
   *
   * @param {object} subject
   * @param {{ rating: number, ratingCount: number }} summary
   * @returns {{ rating: number, ratingCount: number, baseline: { rating: number, ratingCount: number } }}
   */
  blendWithBaseline(subject, summary) {
    const baseline =
      subject.ratingBaseline &&
      Number.isFinite(Number(subject.ratingBaseline.ratingCount))
        ? {
            rating: Number(subject.ratingBaseline.rating) || 0,
            ratingCount: Number(subject.ratingBaseline.ratingCount) || 0,
          }
        : {
            rating: Number(subject.rating) || 0,
            ratingCount: Number(subject.ratingCount) || 0,
          };

    const ratingCount = baseline.ratingCount + summary.ratingCount;
    const total =
      baseline.rating * baseline.ratingCount + summary.rating * summary.ratingCount;

    return {
      rating: ratingCount === 0 ? 0 : Number((total / ratingCount).toFixed(1)),
      ratingCount,
      baseline,
    };
  }

  /**
   * Recomputes and stores the aggregate rating for a subject after a rating
   * changes. Restaurant aggregates drive public discovery; courier and
   * customer aggregates feed operations and trust decisions.
   *
   * @param {string} subjectType
   * @param {string} subjectId
   * @returns {Promise<object>}
   */
  async recomputeSubjectRating(subjectType, subjectId) {
    if (subjectType === REVIEW_SUBJECT_TYPES.RESTAURANT) {
      const [restaurant, reviews] = await Promise.all([
        this.restaurantRepository.findById(subjectId),
        this.reviewRepository.findBySubject(subjectType, subjectId, {
          status: REVIEW_STATUS.PUBLISHED,
        }),
      ]);
      if (!restaurant) return null;

      const publicReviews = reviews.filter((review) => review.visibility === 'public');
      const summary = summarizeRatings(publicReviews);
      const blended = this.blendWithBaseline(restaurant, summary);

      return this.restaurantRepository.update(subjectId, {
        rating: blended.rating,
        ratingCount: blended.ratingCount,
        verifiedRating: summary.rating,
        verifiedRatingCount: summary.ratingCount,
        ratingBreakdown: summary.breakdown,
        ratingBaseline: blended.baseline,
      });
    }

    if (subjectType === REVIEW_SUBJECT_TYPES.DELIVERY) {
      const [partner, reviews] = await Promise.all([
        this.deliveryRepository.findById(subjectId),
        this.reviewRepository.findBySubject(subjectType, subjectId, {
          status: REVIEW_STATUS.PUBLISHED,
        }),
      ]);
      if (!partner) return null;

      const internal = reviews.filter((review) => review.visibility === 'internal');
      const summary = summarizeRatings(internal);
      const blended = this.blendWithBaseline(partner, summary);

      return this.deliveryRepository.update(subjectId, {
        rating: blended.rating,
        ratingCount: blended.ratingCount,
        verifiedRating: summary.rating,
        verifiedRatingCount: summary.ratingCount,
        ratingBaseline: blended.baseline,
      });
    }

    if (subjectType === REVIEW_SUBJECT_TYPES.CUSTOMER) {
      const reviews = await this.reviewRepository.findBySubject(subjectType, subjectId, {
        status: REVIEW_STATUS.PUBLISHED,
      });
      const privateReviews = reviews.filter((review) => review.visibility === 'private');
      const summary = summarizeRatings(privateReviews);
      return this.customerRepository.update(subjectId, {
        trustRating: summary.rating,
        trustRatingCount: summary.ratingCount,
      });
    }

    return null;
  }
}

const defaultReviewService = new ReviewService();
export const reviewService = defaultReviewService;
export default defaultReviewService;

// Summary: Verified order ratings with edit history, single replies and safe aggregates.

// End of review.service.js

// Service: Ensures only delivered orders are eligible for rating submission.
