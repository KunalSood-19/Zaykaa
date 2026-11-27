import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  formatDateTime,
  formatPaise,
  getStatusBadgeClass,
} from '../../../lib/format.js';
import { showToast } from '../../../lib/toast.js';
import { api } from '../../../lib/api.js';
import { useDeliveryWorkspace } from '../DeliveryWorkspace.jsx';

function Stepper({ status }) {
  const step1 = ['Placed', 'Accepted', 'Preparing'].includes(status);
  const step2 = status === 'Ready for Pickup';
  const step3 = status === 'Picked Up';
  const step4 = status === 'Out for Delivery';
  const after1 = step2 || step3 || step4;

  const items = [
    { label: '1. Kitchen Prep', active: step1, completed: after1 },
    { label: '2. Ready Pickup', active: step2, completed: step3 || step4 },
    { label: '3. Picked Up', active: step3, completed: step4 },
    { label: '4. Out for Delivery', active: step4, completed: false },
  ];

  return (
    <div className="delivery-stepper" aria-label="Order Progress">
      {items.map((item, index) => (
        <div
          key={item.label}
          className={`step-item ${item.active ? 'active' : ''} ${item.completed ? 'completed' : ''}`}
        >
          <div className="step-circle">
            {item.completed ? '✓' : item.active ? index + 1 : index + 1}
          </div>
          <span className="step-label">{item.label}</span>
        </div>
      ))}
    </div>
  );
}

export default function DeliveryActivePage() {
  const { partner, activeOrder, setActiveOrder, updateActiveOrder, finishDelivery, refreshAll } =
    useDeliveryWorkspace();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);

  if (!activeOrder) {
    return (
      <section className="delivery-page-view active">
        <div
          className="empty-state"
          style={{ padding: '3.5rem 1.5rem', border: '1px dashed var(--border-medium)' }}
        >
          <span className="empty-state-icon">🛵</span>
          <div className="empty-state-title">No Active Delivery</div>
          <div className="empty-state-desc" style={{ maxWidth: 480, margin: '0 auto 1.5rem' }}>
            You do not have any delivery assigned right now. Browse available orders from nearby
            restaurants to claim your next package.
          </div>
          <button type="button" className="btn btn-primary" onClick={() => navigate('/available')}>
            Browse Available Orders
          </button>
        </div>
      </section>
    );
  }

  const order = activeOrder;
  const pickup = order.pickupAddress || {};
  const dropoff = order.deliveryAddress || {};
  const items = order.items || [];
  const fee = order.pricing?.deliveryFee || 0;
  const status = order.status;

  const runAction = async (action, successMessage) => {
    setBusy(true);
    try {
      const updated = await action(order.id);
      showToast(successMessage, 'success');
      updateActiveOrder(updated);
      await refreshAll();
    } catch (err) {
      showToast(err.message || 'Failed to update delivery status', 'error');
    } finally {
      setBusy(false);
    }
  };

  const confirmPickup = () =>
    runAction((orderId) => api.confirmPartnerPickup(orderId), 'Package picked up! Ready to depart.');

  const startDelivery = () =>
    runAction(
      (orderId) => api.markPartnerOutForDelivery(orderId),
      'Out for delivery! Navigate safely to the customer.'
    );

  const completeDelivery = async () => {
    if (
      !window.confirm(
        'Confirm customer handover? This completes the order and logs the delivery.'
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      await api.completePartnerDelivery(order.id);
      showToast('Delivery completed successfully! Great job.', 'success');
      setActiveOrder(null);
      await finishDelivery();
    } catch (err) {
      showToast(err.message || 'Failed to complete delivery', 'error');
    } finally {
      setBusy(false);
    }
  };

  let actionNode = null;
  if (['Placed', 'Accepted', 'Preparing'].includes(status)) {
    actionNode = (
      <>
        <button
          type="button"
          className="btn btn-action-large btn-secondary"
          disabled
          style={{ opacity: 0.7, cursor: 'not-allowed' }}
        >
          <span>⏳ Kitchen is Preparing Food...</span>
        </button>
        <p
          style={{
            fontSize: '0.82rem',
            color: 'var(--text-muted)',
            textAlign: 'center',
            marginTop: '0.5rem',
          }}
        >
          The restaurant will mark the order &quot;Ready for Pickup&quot; when packaged.
        </p>
      </>
    );
  } else if (status === 'Ready for Pickup') {
    actionNode = (
      <button type="button" className="btn btn-action-large btn-primary" disabled={busy} onClick={confirmPickup}>
        <span>{busy ? 'Confirming Pickup...' : '🛍️ Confirm Package Pickup'}</span>
      </button>
    );
  } else if (status === 'Picked Up') {
    actionNode = (
      <button type="button" className="btn btn-action-large btn-primary" disabled={busy} onClick={startDelivery}>
        <span>{busy ? 'Starting Delivery Route...' : '🛵 Depart Restaurant & Start Delivery'}</span>
      </button>
    );
  } else if (status === 'Out for Delivery') {
    actionNode = (
      <button type="button" className="btn btn-action-large btn-success" disabled={busy} onClick={completeDelivery}>
        <span>{busy ? 'Completing Delivery...' : '✅ Confirm Delivery Handover to Customer'}</span>
      </button>
    );
  }

  return (
    <section className="delivery-page-view active">
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
        <div
          style={{
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border-gold)',
            borderRadius: 'var(--radius-lg)',
            padding: '1.25rem 1.5rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '0.75rem',
            boxShadow: 'var(--shadow-sm)',
          }}
        >
          <div>
            <span
              style={{
                fontSize: '0.75rem',
                textTransform: 'uppercase',
                color: 'var(--text-muted)',
                fontWeight: 700,
                letterSpacing: '0.04em',
              }}
            >
              Active Delivery Assignment
            </span>
            <div
              style={{
                fontFamily: 'var(--font-mono)',
                fontSize: '1.25rem',
                fontWeight: 800,
                color: 'var(--text-main)',
              }}
            >
              {order.id}
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
              Assigned Order • Placed: {formatDateTime(order.timestamps?.createdAt || order.createdAt)}
            </div>
          </div>
          <span
            className={`badge ${getStatusBadgeClass(status)}`}
            style={{ fontSize: '0.9rem', padding: '0.4rem 0.85rem' }}
          >
            {status}
          </span>
        </div>

        <Stepper status={status} />

        <div className="action-card-wrapper">{actionNode}</div>

        <div className="route-grid">
          <div className="route-card" style={{ borderLeft: '4px solid var(--brand-primary)' }}>
            <span className="route-card-tag pickup">🏬 1. Pickup From</span>
            <div className="route-title">{order.restaurantName || 'Restaurant'}</div>
            <div className="route-address">
              {pickup.street || ''}, {pickup.city || ''} — {pickup.pincode || ''}
            </div>
            {order.restaurantPhone && (
              <div className="route-contact">
                <a
                  href={`tel:${order.restaurantPhone}`}
                  className="btn btn-secondary btn-sm"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', marginTop: '0.4rem' }}
                >
                  <span>📞 Call Restaurant ({order.restaurantPhone})</span>
                </a>
              </div>
            )}
          </div>

          <div className="route-card" style={{ borderLeft: '4px solid var(--olive-primary)' }}>
            <span className="route-card-tag dropoff" style={{ color: 'var(--olive-primary)' }}>
              📍 2. Deliver To
            </span>
            <div className="route-title">{order.customerName || 'Customer'}</div>
            <div className="route-address">
              {dropoff.street || ''}, {dropoff.city || ''} — {dropoff.pincode || ''}
            </div>
            {order.customerPhone && (
              <div className="route-contact">
                <a
                  href={`tel:${order.customerPhone}`}
                  className="btn btn-secondary btn-sm"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', marginTop: '0.4rem' }}
                >
                  <span>📞 Call Customer ({order.customerPhone})</span>
                </a>
              </div>
            )}
          </div>
        </div>

        <div
          style={{
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-lg)',
            padding: '1.25rem 1.5rem',
            boxShadow: 'var(--shadow-sm)',
          }}
        >
          <h4
            style={{
              fontSize: '0.85rem',
              textTransform: 'uppercase',
              color: 'var(--text-muted)',
              marginBottom: '0.75rem',
              letterSpacing: '0.04em',
            }}
          >
            Package Items ({items.length})
          </h4>
          <ul className="order-items-snippet" style={{ marginBottom: '1rem' }}>
            {items.map((item, index) => (
              <li className="order-item-row" key={`${item.itemId || item.name}-${index}`}>
                <span>
                  {item.name} × {item.quantity}
                </span>
                <span style={{ fontWeight: 600 }}>
                  {formatPaise((item.price || 0) * item.quantity)}
                </span>
              </li>
            ))}
          </ul>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              borderTop: '1px solid var(--border-subtle)',
              paddingTop: '0.85rem',
            }}
          >
            <span style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
              Order Delivery Fee
            </span>
            <span style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--status-delivered-text)' }}>
              {formatPaise(fee)}
            </span>
          </div>
        </div>

        {!partner?.isAvailable && (
          <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', textAlign: 'center' }}>
            Duty status is offline while an active delivery is in progress.
          </p>
        )}
      </div>
    </section>
  );
}
