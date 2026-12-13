/**
 * @file support.routes.js
 * @description Routes for the support assistant. Every route requires sign-in.
 */
import { Router } from 'express';
import defaultSupportController from './support.controller.js';
import { authenticateToken } from '../../middleware/auth.middleware.js';

/**
 * @param {import('./support.controller.js').SupportController} [controller]
 * @param {{ authenticateToken: Function }} [auth]
 * @returns {Router}
 */
export function createSupportRouter(
  controller = defaultSupportController,
  auth = { authenticateToken }
) {
  const router = Router();

  router.use(auth.authenticateToken);

  router.get('/status', controller.status);
  router.get('/conversations', controller.list);
  router.post('/conversations', controller.create);
  router.get('/conversations/:id', controller.get);
  router.post('/conversations/:id/messages', controller.send);
  router.post('/conversations/:id/escalate', controller.escalate);

  // Support history is append-only: there is no DELETE route.
  return router;
}

const defaultSupportRouter = createSupportRouter();
export default defaultSupportRouter;

// End of support.routes.js

// Routes: Support ticket and automated assistant conversation endpoints.
