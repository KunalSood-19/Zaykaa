/**
 * @file customer.routes.js
 * @description Express routing for customer profile management and order retrieval.
 */
import express from 'express';
import { getProfile, updateProfile, getCustomerOrders } from './customer.controller.js';
import { resolveCustomerIdentity } from '../../middleware/identity.middleware.js';
import { authorizeRoles } from '../../middleware/auth.middleware.js';

const router = express.Router();

// All customer routes require resolved customer identity
router.use(resolveCustomerIdentity, authorizeRoles('customer'));

router.get('/profile', getProfile);
router.put('/profile', updateProfile);
router.get('/orders', getCustomerOrders);

export default router;

// Routes: Customer portal endpoints requiring authenticated customer session tokens.
