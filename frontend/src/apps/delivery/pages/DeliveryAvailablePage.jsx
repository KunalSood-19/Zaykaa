import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  formatDateTime,
  formatPaise,
  getStatusBadgeClass,
  timeAgo,
} from '../../../lib/format.js';
import { showToast } from '../../../lib/toast.js';
import { useDeliveryWorkspace } from '../DeliveryWorkspace.jsx';
import DeliveryOrderDetailsModal from '../components/DeliveryOrderDetailsModal.jsx';

export default function DeliveryAvailablePage() {
  const {
    partner,
    availableOrders,
    loading,
    refreshAll,
    updateAvailability,
    claimOrder,
  } = useDeliveryWorkspace();
  const navigate = useNavigate();
  const [detailsOrder, setDetailsOrder] = useState(null);
  const [busyId, setBusyId] = useState(null);

  // Load the pool when the courier opens it, or goes online from this page.
  useEffect(() => {
    if (partner?.isAvailable) refreshAll();
  }, [partner?.isAvailable, refreshAll]);

  const accept = async (orderId) => {
    setBusyId(orderId);
    try {
      await claimOrder(orderId);
      setDetailsOrder(null);
      showToast('Delivery order accepted! Navigate to Active Delivery to proceed.', 'success');
      navigate('/active');
    } catch (err) {
      if (err.status === 409) {
        showToast(
          'This order was just claimed by another courier. Refreshing available pool...',
          'error'
        );
        await refreshAll();
      } else if (err.code === 'PARTNER_UNAVAILABLE') {
        showToast('You must be Online to accept orders. Turn on duty first.', 'error');
      } else if (err.code === 'ACTIVE_ORDER_RESTRICTION') {
        showToast('You cannot accept an order while an active delivery is in progress.', 'error');
      } else {
        showToast(err.message || 'Failed to accept order', 'error');
      }
    } finally {
      setBusyId(null);
    }
  };

  const renderBody = () => {
    if (!partner?.isAvailable) {
      return (
        <div
          className="empty-state"
          style={{ border: '1px dashed var(--border-medium)', padding: '3rem 1.5rem' }}
        >
          <span className="empty-state-icon">💤</span>
          <div className="empty-state-title">You Are Currently Offline</div>
          <div className="empty-state-desc" style={{ maxWidth: 480, margin: '0 auto 1.5rem' }}>
            Switch your duty status to Online in the top header or click below to start receiving
            orders from local restaurants.
          </div>
          <button type="button" className="btn btn-primary" onClick={() => updateAvailability(true)}>
            Go Online Now
          </button>
        </div>
      );
    }

    if (partner?.activeOrderId) {
      return (
        <div
          className="empty-state"
          style={{
            border: '1px solid var(--border-gold)',
            backgroundColor: 'var(--brand-light)',
            padding: '3rem 1.5rem',
          }}
        >
          <span className="empty-state-icon">🛵</span>
          <div className="empty-state-title">Active Delivery In Progress</div>
          <div className="empty-state-desc" style={{ maxWidth: 480, margin: '0 auto 1.5rem' }}>
            You are currently assigned to order{' '}
            <code style={{ fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
              {partner.activeOrderId.slice(0, 16)}...
            </code>
            . Complete your active delivery before accepting new orders.
          </div>
          <button type="button" className="btn btn-primary" onClick={() => navigate('/active')}>
            Go to Active Delivery
          </button>
        </div>
      );
    }

    if (availableOrders.length === 0) {
      return (
        <div className="empty-state" style={{ padding: '3rem 1.5rem' }}>
          <span className="empty-state-icon">⏳</span>
          <div className="empty-state-title">No Available Orders Right Now</div>
          <div className="empty-state-desc" style={{ maxWidth: 480, margin: '0 auto 1.5rem' }}>
            You are online and ready! As soon as customers place orders and restaurants begin
            preparing, they will appear here automatically.
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ marginTop: '1rem' }}
            disabled={loading}
            onClick={() => refreshAll({ announce: true })}
          >
            ↻ Check Again
          </button>
        </div>
      );
    }

    return (
      <div className="orders-list-grid">
        {availableOrders.map((order) => {
          const pickup = order.pickupAddress || {};
          const dropoff = order.deliveryAddress || {};
          const itemsCount = (order.items || []).reduce(
            (sum, item) => sum + (item.quantity || 1),
            0
          );
          return (
            <article className="delivery-order-card" key={order.id}>
              <div className="delivery-card-top">
                <div>
                  <span className="order-code">{order.id.slice(0, 16)}...</span>
                  <div className="order-timing">
                    {timeAgo(order.createdAt)} • {formatDateTime(order.createdAt)}
                  </div>
                </div>
                <span className={`badge ${getStatusBadgeClass(order.status)}`}>{order.status}</span>
              </div>

              <div className="route-steps-compact">
                <div className="step-row">
                  <span className="step-row-icon" title="Restaurant Pickup">🏬</span>
                  <div className="step-row-text">
                    <div className="step-row-name">{order.restaurantName || 'Restaurant'}</div>
                    <div className="step-row-sub">
                      {pickup.street || ''}, {pickup.city || ''}
                    </div>
                  </div>
                </div>
                <div className="step-row">
                  <span className="step-row-icon" title="Delivery Destination">📍</span>
                  <div className="step-row-text">
                    <div className="step-row-name">Customer Drop-off</div>
                    <div className="step-row-sub">
                      {dropoff.street || ''}, {dropoff.city || ''}
                    </div>
                  </div>
                </div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
                  🍱 {itemsCount} items • Total Value: {formatPaise(order.pricing?.total || 0)}
                </div>
              </div>

              {(Number.isFinite(order.pickupDistanceKm) ||
                Number.isFinite(order.tripMinutes) ||
                Number.isFinite(order.pickupEtaMinutes)) && (
                <div className="dispatch-chips">
                  {Number.isFinite(order.pickupDistanceKm) && (
                    <span className="dispatch-chip">🏬 {order.pickupDistanceKm} km to pickup</span>
                  )}
                  {Number.isFinite(order.pickupEtaMinutes) && (
                    <span className="dispatch-chip">⏱ {order.pickupEtaMinutes} min to reach</span>
                  )}
                  {Number.isFinite(order.tripMinutes) && (
                    <span className="dispatch-chip">🛵 ~{order.tripMinutes} min trip</span>
                  )}
                  {(order.priorityReasons || []).includes('ready now') && (
                    <span className="dispatch-chip is-ready">Ready now</span>
                  )}
                </div>
              )}

              <div className="delivery-card-bottom">
                <div className="order-fee-badge">
                  <span className="fee-label">Delivery Fee</span>
                  <span className="fee-amount">{formatPaise(order.pricing?.deliveryFee || 0)}</span>
                </div>

                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setDetailsOrder(order)}
                  >
                    Details
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busyId === order.id}
                    onClick={() => accept(order.id)}
                  >
                    {busyId === order.id ? 'Accepting…' : 'Accept Delivery'}
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    );
  };

  return (
    <section className="delivery-page-view active">
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '1.5rem',
          flexWrap: 'wrap',
          gap: '0.75rem',
        }}
      >
        <div>
          <h2 style={{ fontSize: '1.5rem', marginBottom: '0.25rem' }}>Available Delivery Pool</h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
            Orders prepared by restaurants waiting for partner pickup and dispatch.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={loading}
          onClick={() => refreshAll({ announce: true })}
        >
          <span>↻ Refresh Pool</span>
        </button>
      </div>

      <div>{renderBody()}</div>

      <DeliveryOrderDetailsModal
        order={detailsOrder}
        busy={busyId === detailsOrder?.id}
        onClose={() => setDetailsOrder(null)}
        onAccept={accept}
      />
    </section>
  );
}

// Component View: Feed of ready orders awaiting courier pickup with distance indicators.

// End of DeliveryAvailablePage.jsx
