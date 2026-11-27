/**
 * @file restaurantWorkflow.js
 * @description UI state machine helpers for restaurant incoming orders and kitchen progression.
 */
export const ORDER_FILTERS = [
  ['All', 'All Orders'],
  ['New', 'New (Placed)'],
  ['Accepted', 'Accepted'],
  ['Kitchen', 'In Kitchen'],
  ['Ready', 'Ready for Pickup'],
  ['InTransit', 'In Delivery'],
  ['Delivered', 'Completed'],
  ['Cancelled', 'Cancelled/Rejected'],
];

export function matchesOrderFilter(order, filter) {
  const status = order?.status;
  if (filter === 'New') return status === 'Placed';
  if (filter === 'Accepted') return status === 'Accepted';
  if (filter === 'Kitchen') return status === 'Preparing';
  if (filter === 'Ready') return status === 'Ready for Pickup';
  if (filter === 'InTransit') return status === 'Picked Up' || status === 'Out for Delivery';
  if (filter === 'Delivered') return status === 'Delivered';
  if (filter === 'Cancelled') return status === 'Cancelled' || status === 'Rejected';
  return true;
}

/**
 * Resolves the owner-facing actions for an order status.
 *
 * `actions` are mutations the kitchen may trigger. When the order has moved
 * past the kitchen, `label` and `tone` describe the read-only status tag.
 */
export function restaurantOrderState(status) {
  switch (status) {
    case 'Placed':
      return {
        actions: [
          { label: 'Accept', nextStatus: 'Accepted', variant: 'success' },
          { label: 'Reject', nextStatus: 'Rejected', variant: 'danger' },
        ],
        label: null,
        tone: null,
      };
    case 'Accepted':
      return {
        actions: [{ label: 'Start Cooking', nextStatus: 'Preparing', variant: 'primary' }],
        label: null,
        tone: null,
      };
    case 'Preparing':
      return {
        actions: [{ label: 'Mark Ready', nextStatus: 'Ready for Pickup', variant: 'primary' }],
        label: null,
        tone: null,
      };
    case 'Ready for Pickup':
      return { actions: [], label: 'Awaiting Courier', tone: 'ready' };
    case 'Picked Up':
    case 'Out for Delivery':
      return { actions: [], label: 'In Transit', tone: 'transit' };
    case 'Delivered':
      return { actions: [], label: 'Completed', tone: 'delivered' };
    case 'Rejected':
    case 'Cancelled':
      return { actions: [], label: status, tone: 'cancelled' };
    default:
      return { actions: [], label: null, tone: null };
  }
}

// Kitchen: State machine helpers determining valid transitions between PLACED, PREPARING, and READY.
