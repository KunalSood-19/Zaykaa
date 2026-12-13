/**
 * @file review.routes.js
 * @description Routes for verified order ratings and public restaurant reviews.
 */
import { Router } from 'express';
import defaultReviewController from './review.controller.js';
import { authenticateToken } from '../../middleware/auth.middleware.js';

/**
 * Factory to create review routes with optional custom controller or auth guard.
 *
 * @param {import('./review.controller.js').ReviewController} [controller]
 * @param {{ authenticateToken: Function }} [auth]
 * @returns {Router}
 */
export function createReviewRouter(
  controller = defaultReviewController,
  auth = { authenticateToken }
) {
  const router = Router();

  // Public: published reviews for a restaurant.
  router.get('/restaurant/:restaurantId', controller.restaurantReviews);

  // Authenticated participant routes. Named paths precede any future /:id GET.
  router.get('/me', auth.authenticateToken, controller.myReviews);
  router.get('/eligibility/:orderId', auth.authenticateToken, controller.eligibility);
  router.get('/order/:orderId', auth.authenticateToken, controller.orderReviews);

  router.post('/', auth.authenticateToken, controller.create);
  router.patch('/:id', auth.authenticateToken, controller.update);
  router.post('/:id/reply', auth.authenticateToken, controller.reply);

  // There is deliberately no DELETE route: reviews and replies are permanent.
  return router;
}

const defaultReviewRouter = createReviewRouter();
export default defaultReviewRouter;

// Routes: Verified rating submission, correction, reply and public listing.

// End of review.routes.js

// Routes: Endpoints for submitting order ratings and querying restaurant feedback.
