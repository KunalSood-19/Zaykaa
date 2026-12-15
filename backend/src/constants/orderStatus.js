/**
 * @file orderStatus.js
 * @description Canonical order status state machine definitions and terminal state sets.
 */
/**
 * Canonical Order Status Lifecycle Constants for Zaykaa Platform
 * Adheres strictly to docs/api-contracts.md Section 6 and docs/architecture.md Section 5
 */

export const ORDER_STATUS = Object.freeze({
  PLACED: 'Placed',
  ACCEPTED: 'Accepted',
  PREPARING: 'Preparing',
  READY_FOR_PICKUP: 'Ready for Pickup',
  PICKED_UP: 'Picked Up',
  OUT_FOR_DELIVERY: 'Out for Delivery',
  DELIVERED: 'Delivered',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled'
});

export const ALL_ORDER_STATUSES = Object.freeze(Object.values(ORDER_STATUS));

export const TERMINAL_STATUSES = Object.freeze([
  ORDER_STATUS.DELIVERED,
  ORDER_STATUS.REJECTED,
  ORDER_STATUS.CANCELLED
]);

/**
 * Statuses from which a customer is permitted to cancel an order.
 *
 * Cancelling before the kitchen accepts is free. Once cooking has started the
 * customer can still cancel, but only half of the food value is refunded and
 * the meal is offered to rescuers instead of being thrown away. After pickup
 * the food is with a courier, so cancellation moves to support.
 */
export const CUSTOMER_CANCELLABLE_STATUSES = Object.freeze([
  ORDER_STATUS.PLACED,
  ORDER_STATUS.ACCEPTED,
  ORDER_STATUS.PREPARING,
  ORDER_STATUS.READY_FOR_PICKUP
]);

/**
 * Appends one immutable status event to an order's tracking history.
 *
 * @param {object} order
 * @param {string} status
 * @param {string} at ISO timestamp
 * @param {string} [by]
 * @returns {Array<{ status: string, at: string, by: string }>}
 */
export function appendStatusHistory(order, status, at, by = 'system') {
  const existing = Array.isArray(order?.statusHistory) ? order.statusHistory : [];
  return [...existing, { status, at, by }];
}

// Summary: Canonical order statuses representing end-to-end lifecycle from creation to delivery.
