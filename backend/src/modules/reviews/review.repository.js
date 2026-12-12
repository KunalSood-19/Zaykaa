/**
 * @file review.repository.js
 * @description Persistence for verified order ratings, edits and restaurant replies.
 */
import defaultStore, { generateId } from '../../utils/mongoStore.js';

export class ReviewRepository {
  /**
   * @param {typeof import('../../utils/mongoStore.js').default} [store]
   */
  constructor(store = defaultStore) {
    this.store = store;
    this.collection = 'reviews';
  }

  /**
   * Finds a review by its unique ID.
   * @param {string} id
   * @returns {Promise<object|null>}
   */
  async findById(id) {
    if (!id) return null;
    return this.store.findById(this.collection, id);
  }

  /**
   * Finds every review attached to an order.
   * @param {string} orderId
   * @returns {Promise<Array<object>>}
   */
  async findByOrderId(orderId) {
    if (!orderId) return [];
    return this.store.findAll(
      this.collection,
      (review) => String(review.orderId) === String(orderId)
    );
  }

  /**
   * Finds every review written by a participant.
   * @param {string} reviewerId
   * @returns {Promise<Array<object>>}
   */
  async findByReviewerId(reviewerId) {
    if (!reviewerId) return [];
    return this.store.findAll(
      this.collection,
      (review) => String(review.reviewerId) === String(reviewerId)
    );
  }

  /**
   * Finds reviews about a subject, optionally filtered by status.
   * @param {string} subjectType
   * @param {string} subjectId
   * @param {{ status?: string }} [options]
   * @returns {Promise<Array<object>>}
   */
  async findBySubject(subjectType, subjectId, { status } = {}) {
    if (!subjectType || !subjectId) return [];
    return this.store.findAll(this.collection, (review) => {
      if (review.subjectType !== subjectType) return false;
      if (String(review.subjectId) !== String(subjectId)) return false;
      if (status && review.status !== status) return false;
      return true;
    });
  }

  /**
   * Finds all reviews matching an optional predicate (admin tooling).
   * @param {Function} [filterFn]
   * @returns {Promise<Array<object>>}
   */
  async findAll(filterFn) {
    return this.store.findAll(this.collection, filterFn);
  }

  /**
   * Atomically creates a review while enforcing one review per reviewer per
   * subject per order. The uniqueness check runs inside the store's write lock
   * so two simultaneous submissions cannot both succeed.
   *
   * @param {object} reviewData
   * @returns {Promise<object>}
   */
  async create(reviewData) {
    return this.store._serialize(this.collection, async () => {
      const reviews = await this.store.readCollection(this.collection);

      const duplicate = reviews.find(
        (review) =>
          String(review.orderId) === String(reviewData.orderId) &&
          String(review.reviewerId) === String(reviewData.reviewerId) &&
          review.subjectType === reviewData.subjectType
      );

      if (duplicate) {
        const err = new Error('You have already reviewed this part of the order');
        err.statusCode = 409;
        err.code = 'REVIEW_ALREADY_EXISTS';
        throw err;
      }

      const now = new Date().toISOString();
      const review = {
        ...reviewData,
        id: reviewData.id || generateId('rev'),
        submittedAt: reviewData.submittedAt || now,
        createdAt: reviewData.createdAt || now,
        updatedAt: now,
      };

      reviews.push(review);
      await this.store._writeAtomic(this.collection, reviews);
      return JSON.parse(JSON.stringify(review));
    });
  }

  /**
   * Updates a review in place. Callers are responsible for authorization and
   * immutable-field protection.
   *
   * @param {string} id
   * @param {object} updateData
   * @returns {Promise<object|null>}
   */
  async update(id, updateData) {
    if (!id) return null;
    return this.store.update(this.collection, id, updateData);
  }
}

const defaultReviewRepository = new ReviewRepository();
export const reviewRepository = defaultReviewRepository;
export default defaultReviewRepository;

// Repository: Enforces verified, one-per-participant review records with atomic writes.

// End of review.repository.js
