/**
 * @file deliveryWorkflow.js
 * @description UI state machine helpers for courier order acceptance and transit updates.
 */
export const VEHICLE_TYPES = ['Motorcycle', 'Scooter', 'Bicycle', 'Electric Vehicle'];

/** A courier with an active assignment cannot go online for another pickup. */
export function canSetAvailability(partner, nextValue) {
  return !(nextValue === true && Boolean(partner?.activeOrderId));
}

/**
 * Resolves the single lifecycle action a courier may take for an order status.
 *
 * `action` is the API suffix used by `deliveryActionPath`; `null` means the
 * order is not actionable by the courier yet (or any more).
 */
export function resolveDeliveryAction(status) {
  switch (status) {
    case 'Placed':
    case 'Accepted':
    case 'Preparing':
      return {
        allowed: false,
        step: 1,
        action: null,
        label: '⏳ Kitchen is Preparing Food...',
        hint: 'The restaurant will mark the order "Ready for Pickup" when packaged.',
      };
    case 'Ready for Pickup':
      return {
        allowed: true,
        step: 2,
        action: 'pickup',
        label: '🛍️ Confirm Package Pickup',
        hint: null,
      };
    case 'Picked Up':
      return {
        allowed: true,
        step: 3,
        action: 'out-for-delivery',
        label: '🛵 Depart Restaurant & Start Delivery',
        hint: null,
      };
    case 'Out for Delivery':
      return {
        allowed: true,
        step: 4,
        action: 'deliver',
        label: '✅ Confirm Delivery Handover to Customer',
        hint: null,
      };
    case 'Delivered':
      return { allowed: false, step: 5, action: null, label: 'Completed', hint: null };
    default:
      return { allowed: false, step: 0, action: null, label: status, hint: null };
  }
}

export function deliveryActionPath(orderId, action) {
  return `/api/partners/orders/${orderId}/${action}`;
}

export function totalDeliveryFees(orders = []) {
  return orders.reduce((sum, order) => sum + (order?.pricing?.deliveryFee || 0), 0);
}

// Workflow: Maps allowed next-step actions for delivery agents depending on current status.
