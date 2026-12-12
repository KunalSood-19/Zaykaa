/**
 * @file review.controller.js
 * @description HTTP handlers for verified ratings, edits and restaurant replies.
 */
import defaultReviewService from './review.service.js';

export class ReviewController {
  /**
   * @param {import('./review.service.js').ReviewService} [service]
   */
  constructor(service = defaultReviewService) {
    this.service = service;
  }

  /**
   * Creates a verified review for a delivered order.
   * POST /api/reviews
   */
  create = async (req, res, next) => {
    try {
      const review = await this.service.createReview(req.user, req.body);
      return res.status(201).json({
        success: true,
        data: review,
        message: 'Review submitted successfully',
      });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * Edits a review inside its correction window.
   * PATCH /api/reviews/:id
   */
  update = async (req, res, next) => {
    try {
      const review = await this.service.updateReview(req.params.id, req.user, req.body);
      return res.status(200).json({
        success: true,
        data: review,
        message: 'Review updated successfully',
      });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * Adds the restaurant's single reply to a review.
   * POST /api/reviews/:id/reply
   */
  reply = async (req, res, next) => {
    try {
      const review = await this.service.replyToReview(req.params.id, req.user, req.body);
      return res.status(201).json({
        success: true,
        data: review,
        message: 'Reply posted successfully',
      });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * Returns the caller's review eligibility for an order.
   * GET /api/reviews/eligibility/:orderId
   */
  eligibility = async (req, res, next) => {
    try {
      const result = await this.service.getEligibility(req.params.orderId, req.user);
      return res.status(200).json({
        success: true,
        data: result,
        message: 'Review eligibility retrieved successfully',
      });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * Returns the reviews on an order that the caller may see.
   * GET /api/reviews/order/:orderId
   */
  orderReviews = async (req, res, next) => {
    try {
      const result = await this.service.getOrderReviews(req.params.orderId, req.user);
      return res.status(200).json({
        success: true,
        data: result.reviews,
        meta: { orderId: result.orderId },
        message: 'Order reviews retrieved successfully',
      });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * Returns every review written by the caller.
   * GET /api/reviews/me
   */
  myReviews = async (req, res, next) => {
    try {
      const reviews = await this.service.getMyReviews(req.user);
      return res.status(200).json({
        success: true,
        data: reviews,
        message: 'Your reviews retrieved successfully',
      });
    } catch (err) {
      return next(err);
    }
  };

  /**
   * Public paginated reviews for a restaurant.
   * GET /api/reviews/restaurant/:restaurantId
   */
  restaurantReviews = async (req, res, next) => {
    try {
      const { page, limit, sortBy } = req.query;
      const result = await this.service.listRestaurantReviews(req.params.restaurantId, {
        page,
        limit,
        sortBy,
      });
      return res.status(200).json({
        success: true,
        data: result.reviews,
        summary: result.summary,
        meta: result.meta,
        message: 'Restaurant reviews retrieved successfully',
      });
    } catch (err) {
      return next(err);
    }
  };
}

const defaultReviewController = new ReviewController();
export const reviewController = defaultReviewController;
export default defaultReviewController;

// End of review.controller.js
