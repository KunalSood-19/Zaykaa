/**
 * @file appeal.routes.js
 * @description Routes that keep the appeal path open while an account is suspended.
 */
import { Router } from 'express';
import defaultAppealController from './appeal.controller.js';
import { authenticateToken } from '../../middleware/auth.middleware.js';

/**
 * @param {import('./appeal.controller.js').AppealController} [controller]
 * @param {{ authenticateToken: Function }} [auth]
 * @returns {Router}
 */
export function createAppealRouter(
  controller = defaultAppealController,
  auth = { authenticateToken }
) {
  const router = Router();
  router.get('/me', auth.authenticateToken, controller.mine);
  router.post('/', auth.authenticateToken, controller.create);
  return router;
}

const defaultAppealRouter = createAppealRouter();
export default defaultAppealRouter;

// End of appeal.routes.js
