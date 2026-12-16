/**
 * @file rescue.routes.js
 * @description Routes for the rescue marketplace. Browsing is open to guests so
 * the discount is visible before sign-up; reserving, owning a kitchen queue and
 * collecting a pickup require the matching role.
 */
import { Router } from 'express';
import defaultRescueController from './rescue.controller.js';
import { authenticateToken, authorizeRoles } from '../../middleware/auth.middleware.js';

/**
 * @param {import('./rescue.controller.js').RescueController} [controller]
 * @param {{ authenticateToken: Function, authorizeRoles: Function }} [auth]
 * @returns {Router}
 */
export function createRescueRouter(
  controller = defaultRescueController,
  auth = { authenticateToken, authorizeRoles }
) {
  const router = Router();

  // Public discovery: guests can browse rescue deals without an account.
  router.get('/offers', controller.listOffers);
  router.get('/offers/:id', controller.getOffer);

  // Customer actions.
  router.post(
    '/offers/:id/reserve',
    auth.authenticateToken,
    auth.authorizeRoles('customer'),
    controller.reserve
  );
  router.post(
    '/offers/:id/confirm',
    auth.authenticateToken,
    auth.authorizeRoles('customer'),
    controller.confirmPayment
  );

  // Kitchen actions (declared before /offers/:id/collect for clarity).
  router.get(
    '/mine',
    auth.authenticateToken,
    auth.authorizeRoles('restaurant'),
    controller.listMine
  );
  router.patch(
    '/settings',
    auth.authenticateToken,
    auth.authorizeRoles('restaurant'),
    controller.updateSettings
  );
  router.post(
    '/offers/:id/confirm-listing',
    auth.authenticateToken,
    auth.authorizeRoles('restaurant'),
    controller.confirmListing
  );
  router.post(
    '/offers/:id/withdraw',
    auth.authenticateToken,
    auth.authorizeRoles('restaurant'),
    controller.withdraw
  );
  router.post(
    '/offers/:id/collect',
    auth.authenticateToken,
    auth.authorizeRoles('restaurant'),
    controller.collect
  );

  return router;
}

const defaultRescueRouter = createRescueRouter();
export default defaultRescueRouter;

// Routes: Guest browsing plus role-gated rescue actions for buyers and kitchens.
