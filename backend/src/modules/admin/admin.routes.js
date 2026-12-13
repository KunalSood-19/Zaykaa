/**
 * @file admin.routes.js
 * @description Every admin endpoint is guarded by authentication and the admin role.
 */
import { Router } from 'express';
import defaultAdminController from './admin.controller.js';
import { authenticateToken, authorizeRoles } from '../../middleware/auth.middleware.js';

/**
 * @param {import('./admin.controller.js').AdminController} [controller]
 * @param {{ authenticateToken: Function, authorizeRoles: Function }} [auth]
 * @returns {Router}
 */
export function createAdminRouter(
  controller = defaultAdminController,
  auth = { authenticateToken, authorizeRoles }
) {
  const router = Router();

  // Router-level guard: there is no public admin surface and no admin registration.
  router.use(auth.authenticateToken, auth.authorizeRoles('admin'));

  router.get('/overview', controller.overview);
  router.get('/users', controller.users);
  router.get('/subjects', controller.subjects);
  router.get('/dossier/:subjectType/:subjectId', controller.dossier);

  router.get('/complaints', controller.complaints);
  router.patch('/complaints/:id', controller.updateComplaint);

  router.get('/suspensions', controller.suspensions);
  router.post('/suspensions', controller.createSuspension);
  router.post('/suspensions/:id/lift', controller.liftSuspension);

  router.get('/appeals', controller.appeals);
  router.post('/appeals/:appealId/decision', controller.decideAppeal);

  router.get('/audit-logs', controller.auditLogs);
  router.get('/payment-orders', controller.paymentOrders);

  // Live dispatch board and manual assignment (audited).
  router.get('/delivery/board', controller.deliveryBoard);
  router.get('/delivery/orders/:orderId/suggestions', controller.deliverySuggestions);
  router.post('/delivery/orders/:orderId/assign', controller.assignDelivery);

  return router;
}

const defaultAdminRouter = createAdminRouter();
export default defaultAdminRouter;

// Routes: Admin-only control centre with role checked on every request.

// End of admin.routes.js

// Routes: Admin endpoints for platform oversight, moderation actions, and audit inspection.
