/**
 * @file payments.routes.js
 * @description Razorpay checkout, verification, refunds and webhook routes.
 *
 * The webhook is the only unauthenticated route: it is authenticated by the
 * provider's HMAC signature instead of a bearer token.
 */
import { Router } from 'express';
import defaultPaymentController from './payments.controller.js';
import { authenticateToken, authorizeRoles } from '../../middleware/auth.middleware.js';

/**
 * @param {import('./payments.controller.js').PaymentController} [controller]
 * @param {{ authenticateToken: Function, authorizeRoles: Function }} [auth]
 * @returns {Router}
 */
export function createPaymentRouter(
  controller = defaultPaymentController,
  auth = { authenticateToken, authorizeRoles }
) {
  const router = Router();

  // Public-ish: the key id is designed to be embedded in the browser checkout.
  router.get('/config', auth.authenticateToken, controller.config);

  // Webhook must be registered before the authenticated order routes.
  router.post('/webhook', controller.webhook);

  // Razorpay return path for redirect-based payment methods.
  router.get('/callback', controller.callback);
  router.post('/callback', controller.callback);

  router.post(
    '/orders/:orderId/intent',
    auth.authenticateToken,
    auth.authorizeRoles('customer'),
    controller.intent
  );
  router.post(
    '/orders/:orderId/verify',
    auth.authenticateToken,
    auth.authorizeRoles('customer'),
    controller.verify
  );
  router.get('/orders/:orderId', auth.authenticateToken, controller.status);
  router.post(
    '/orders/:orderId/refund',
    auth.authenticateToken,
    auth.authorizeRoles('admin'),
    controller.refund
  );

  // Admin-triggered safety net for refunds whose webhook never arrived.
  router.post(
    '/reconcile',
    auth.authenticateToken,
    auth.authorizeRoles('admin'),
    controller.reconcile
  );

  return router;
}

const defaultPaymentRouter = createPaymentRouter();
export default defaultPaymentRouter;

// End of payments.routes.js

// Routes: Razorpay order creation, callback verification, and webhook endpoints.
