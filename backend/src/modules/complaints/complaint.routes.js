/**
 * @file complaint.routes.js
 * @description Routes for filing and reading verified complaints.
 */
import { Router } from 'express';
import defaultComplaintController from './complaint.controller.js';
import { authenticateToken } from '../../middleware/auth.middleware.js';

/**
 * @param {import('./complaint.controller.js').ComplaintController} [controller]
 * @param {{ authenticateToken: Function }} [auth]
 * @returns {Router}
 */
export function createComplaintRouter(
  controller = defaultComplaintController,
  auth = { authenticateToken }
) {
  const router = Router();

  router.post('/', auth.authenticateToken, controller.create);
  router.get('/me', auth.authenticateToken, controller.mine);
  router.get('/:id', auth.authenticateToken, controller.getById);

  // No DELETE route: complaints remain part of the trust record.
  return router;
}

const defaultComplaintRouter = createComplaintRouter();
export default defaultComplaintRouter;

// End of complaint.routes.js

// Routes: Endpoints for customer complaint submission and administrative triage.
