import { useEffect, useMemo, useState } from 'react';
import { api } from '../../../lib/api.js';
import { useRestaurantWorkspace } from '../RestaurantWorkspace.jsx';
import {
  formatDateTime,
  formatPaise,
  getStatusBadgeClass,
  timeAgo,
} from '../../../lib/format.js';
import { showToast } from '../../../lib/toast.js';
import RestaurantOrderDetailsModal from '../components/RestaurantOrderDetailsModal.jsx';

const filters = [
  ['All', 'All Orders'],
  ['New', 'New (Placed)'],
  ['Accepted', 'Accepted'],
  ['Kitchen', 'In Kitchen'],
  ['Ready', 'Ready for Pickup'],
  ['InTransit', 'In Delivery'],
  ['Delivered', 'Completed'],
  ['Cancelled', 'Cancelled/Rejected'],
];

function matchesFilter(order, filter) {
  const status = order.status;
  if (filter === 'New') return status === 'Placed';
  if (filter === 'Accepted') return status === 'Accepted';
  if (filter === 'Kitchen') return status === 'Preparing';
  if (filter === 'Ready') return status === 'Ready for Pickup';
  if (filter === 'InTransit') return status === 'Picked Up' || status === 'Out for Delivery';
  if (filter === 'Delivered') return status === 'Delivered';
  if (filter === 'Cancelled') return status === 'Cancelled' || status === 'Rejected';
  return true;
}

function OrderActions({ order, busy, onAction }) {
  switch (order.status) {
    case 'Placed':
      return (
        <>
          <button
            type="button"
            className="btn btn-success btn-sm"
            disabled={busy}
            onClick={() => onAction(order, 'Accepted')}
          >
            Accept
          </button>
          <button
            type="button"
            className="btn btn-danger btn-sm"
            disabled={busy}
            onClick={() => onAction(order, 'Rejected')}
          >
            Reject
          </button>
        </>
      );
    case 'Accepted':
      return (
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={busy}
          onClick={() => onAction(order, 'Preparing')}
        >
          Start Cooking
        </button>
      );
    case 'Preparing':
      return (
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={busy}
          onClick={() => onAction(order, 'Ready for Pickup')}
        >
          Mark Ready
        </button>
      );
    case 'Ready for Pickup':
      return (
        <span style={{ fontSize: '0.8rem', color: 'var(--status-ready-text)', alignSelf: 'center', fontWeight: 600 }}>
          Awaiting Courier
        </span>
      );
    case 'Picked Up':
    case 'Out for Delivery':
      return (
        <span style={{ fontSize: '0.8rem', color: 'var(--status-transit-text)', alignSelf: 'center', fontWeight: 600 }}>
          In Transit
        </span>
      );
    case 'Delivered':
      return (
        <span style={{ fontSize: '0.8rem', color: 'var(--status-delivered-text)', alignSelf: 'center', fontWeight: 600 }}>
          Completed
        </span>
      );
    case 'Rejected':
    case 'Cancelled':
      return (
        <span style={{ fontSize: '0.8rem', color: 'var(--status-cancelled-text)', alignSelf: 'center', fontWeight: 600 }}>
          {order.status}
        </span>
      );
    default:
      return null;
  }
}

export default function RestaurantOrdersPage() {
  const { orders, setOrders, ordersLoading, ordersError, loadOrders } = useRestaurantWorkspace();
  const [filter, setFilter] = useState('All');
  const [selectedOrderId, setSelectedOrderId] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const visible = useMemo(
    () => orders.filter((order) => matchesFilter(order, filter)),
    [orders, filter]
  );

  // Fetch the latest queue whenever the owner opens the orders view.
  useEffect(() => {
    loadOrders({ quiet: false });
  }, [loadOrders]);

  const updateStatus = async (order, targetStatus) => {
    if (
      targetStatus === 'Rejected' &&
      !window.confirm(
        'Are you sure you want to decline and reject this order? This action is permanent.'
      )
    ) {
      return;
    }
    setBusyId(order.id);
    try {
      const updated = await api.updateOrderStatus(order.id, targetStatus);
      setOrders((current) =>
        current.map((row) => (row.id === order.id ? { ...row, ...updated } : row))
      );
      showToast(`Order status updated to '${targetStatus}'`, 'success');
    } catch (err) {
      showToast(err.message || 'Failed to update order status', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="page-view active">
      <div className="orders-toolbar">
        <div className="status-tabs" role="tablist">
          {filters.map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`status-tab order-status-tab ${filter === key ? 'active' : ''}`}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={ordersLoading}
          onClick={() => loadOrders({ quiet: false })}
        >
          <span>↻ Refresh Queue</span>
        </button>
      </div>

      <div className="orders-grid">
        {ordersLoading && orders.length === 0 && (
          <div className="loading-block">
            <span className="spinner" />
            <span>Loading incoming orders queue...</span>
          </div>
        )}

        {!ordersLoading && ordersError && orders.length === 0 && (
          <div className="empty-state">
            <span className="empty-state-icon">⚠️</span>
            <div className="empty-state-title">Unable to load orders</div>
            <div className="empty-state-desc">{ordersError.message}</div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => loadOrders({ quiet: false })}>
              Retry
            </button>
          </div>
        )}

        {!ordersLoading && !ordersError && visible.length === 0 && (
          <div className="empty-state" style={{ gridColumn: '1 / -1' }}>
            <span className="empty-state-icon">📦</span>
            <div className="empty-state-title">No orders in this view</div>
            <div className="empty-state-desc">
              {filter === 'All'
                ? 'Incoming customer orders will appear here automatically.'
                : `There are currently no orders with status '${filter}'.`}
            </div>
          </div>
        )}

        {visible.map((order) => {
          const items = order.items || [];
          return (
            <article className="order-card" key={order.id}>
              <div className="order-card-header">
                <div>
                  <span className="order-id-label">{order.id.slice(0, 14)}...</span>
                  <div className="order-time">
                    {timeAgo(order.timestamps?.createdAt || order.createdAt)} •{' '}
                    {formatDateTime(order.timestamps?.createdAt || order.createdAt)}
                  </div>
                </div>
                <span className={`badge ${getStatusBadgeClass(order.status)}`}>
                  <span className="badge-dot" />
                  {order.status}
                </span>
              </div>

              <div className="order-customer-info">
                <div style={{ fontWeight: 600, color: 'var(--text-main)' }}>
                  {order.customerName || 'Customer'}
                </div>
                <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  📍 {order.deliveryAddress?.street || ''}, {order.deliveryAddress?.city || ''}
                </div>
                <div>
                  {order.deliveryPartnerId ? (
                    <span style={{ color: 'var(--status-ready-text)', fontWeight: 600 }}>
                      Delivery: Courier Assigned
                    </span>
                  ) : (
                    <span style={{ color: 'var(--text-muted)' }}>Delivery: Awaiting claim</span>
                  )}
                </div>
              </div>

              <ul className="order-items-snippet">
                {items.slice(0, 3).map((item, index) => (
                  <li className="order-item-row" key={`${item.itemId || item.name}-${index}`}>
                    <span>
                      {item.name} × {item.quantity}
                    </span>
                    <span>{formatPaise((item.price || 0) * item.quantity)}</span>
                  </li>
                ))}
                {items.length > 3 && (
                  <li style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    + {items.length - 3} more items
                  </li>
                )}
              </ul>

              <div className="order-card-footer">
                <div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>
                    Total Bill
                  </div>
                  <div className="order-total-price">{formatPaise(order.pricing?.total || 0)}</div>
                </div>
                <div className="order-actions">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setSelectedOrderId(order.id)}
                  >
                    Details
                  </button>
                  <OrderActions
                    order={order}
                    busy={busyId === order.id}
                    onAction={updateStatus}
                  />
                </div>
              </div>
            </article>
          );
        })}
      </div>

      <RestaurantOrderDetailsModal
        orderId={selectedOrderId}
        onClose={() => setSelectedOrderId(null)}
      />
    </section>
  );
}
