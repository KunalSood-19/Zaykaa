/**
 * @file wallet.routes.js
 * @description Routes for reading Zaykaa Credits. Credits are only created by
 * server-side refunds and rescue bonuses, never by a client request.
 */
import { Router } from 'express';
import defaultWalletController from './wallet.controller.js';
import { authenticateToken, authorizeRoles } from '../../middleware/auth.middleware.js';

export function createWalletRouter(
  controller = defaultWalletController,
  auth = { authenticateToken, authorizeRoles }
) {
  const router = Router();
  router.get('/', auth.authenticateToken, auth.authorizeRoles('customer'), controller.getWallet);
  return router;
}

const defaultWalletRouter = createWalletRouter();
export default defaultWalletRouter;

// Routes: Customer-only wallet balance and transaction history.
