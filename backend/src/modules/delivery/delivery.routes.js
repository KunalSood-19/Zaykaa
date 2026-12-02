/**
 * @file delivery.routes.js
 * @description Express routes for delivery partner operations guarded by role authorization.
 */
import { Router } from 'express';
import defaultDeliveryController from './delivery.controller.js';
import { authenticateToken, authorizeRoles } from '../../middleware/auth.middleware.js';

/**
 * Factory to create delivery partner routes with optional custom controller or auth middleware.
 *
 * @param {import('./delivery.controller.js').DeliveryController} [controller]
 * @param {{ authenticateToken: Function, authorizeRoles: Function }} [auth]
 * @returns {Router}
 */
export function createDeliveryRouter(
  controller = defaultDeliveryController,
  auth = { authenticateToken, authorizeRoles }
) {
  const router = Router();

  // All delivery partner routes require authenticated role: delivery
  const deliveryGuard = [
    auth.authenticateToken,
    auth.authorizeRoles('delivery'),
  ];

  // 1. Dashboard overview
  router.get('/dashboard', ...deliveryGuard, controller.getDashboard);

  // 2. Profile creation (POST /api/partners and POST /api/partners/profile)
  router.post('/', ...deliveryGuard, controller.create);
  router.post('/profile', ...deliveryGuard, controller.create);

  // 3. Authenticated partner profile retrieval (GET /api/partners/me and /profile)
  router.get('/me', ...deliveryGuard, controller.getMe);
  router.get('/profile', ...deliveryGuard, controller.getMe);

  // 4. Availability toggle (PATCH /api/partners/availability)
  router.patch('/availability', ...deliveryGuard, controller.toggleAvailability);

  // 5. Live location sharing for proximity-aware dispatch
  router.patch('/location', ...deliveryGuard, controller.updateLocation);

  // 6. Profile update (PUT /api/partners/profile and PUT /api/partners/me)
  router.put('/profile', ...deliveryGuard, controller.update);
  router.put('/me', ...deliveryGuard, controller.update);

  // 6. Delivery order operations (MUST precede /:id to prevent route collision)
  router.get('/orders/available', ...deliveryGuard, controller.getAvailableOrders);
  router.get('/orders/active', ...deliveryGuard, controller.getActiveOrder);
  router.get('/orders/history', ...deliveryGuard, controller.getDeliveryHistory);
  router.patch('/orders/:id/accept', ...deliveryGuard, controller.acceptOrder);
  router.patch('/orders/:id/pickup', ...deliveryGuard, controller.pickupOrder);
  router.patch('/orders/:id/out-for-delivery', ...deliveryGuard, controller.outForDelivery);
  router.patch('/orders/:id/deliver', ...deliveryGuard, controller.deliverOrder);

  // 7. Direct resource operations by ID (MUST follow specific named routes)
  router.get('/:id', ...deliveryGuard, controller.getById);
  router.put('/:id', ...deliveryGuard, controller.update);
  router.patch('/:id/availability', ...deliveryGuard, controller.toggleAvailability);

  return router;
}

const defaultDeliveryRouter = createDeliveryRouter();
export default defaultDeliveryRouter;

// Routes: Delivery workflow actions including available order polling and claim dispatch.
