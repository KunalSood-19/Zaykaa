import { useEffect, useState } from 'react';
import { api } from '../../../lib/api.js';
import Icon from '../../../components/Icon.jsx';
import { formatDateTime, getStatusBadgeClass } from '../../../lib/format.js';

const steps = [
  { key: 'placed', label: 'Order Placed', desc: 'Received & sent to kitchen' },
  { key: 'accepted', label: 'Confirmed', desc: 'Restaurant confirmed' },
  { key: 'preparing', label: 'Cooking', desc: 'Prepared with fresh ingredients' },
  { key: 'ready for pickup', label: 'Food Packed', desc: 'Waiting for pickup' },
  { key: 'out for delivery', label: 'En Route', desc: 'Delivery partner on the way' },
  { key: 'delivered', label: 'Delivered', desc: 'Enjoy your cravings!' },
];

function isTerminal(status) {
  return ['delivered', 'cancelled', 'rejected'].includes(String(status || '').toLowerCase());
}

function activeIndex(status) {
  const value = String(status || '').toLowerCase().trim();
  if (value === 'accepted') return 1;
  if (value === 'preparing') return 2;
  if (value === 'ready for pickup') return 3;
  if (value === 'picked up' || value === 'out for delivery') return 4;
  if (value === 'delivered') return 5;
  return 0;
}

export default function OrderDetailsModal({ orderId, onClose, onRate }) {
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    if (!orderId) return undefined;
    let cancelled = false;
    let timer;

    const load = async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const response = await api.getOrderById(orderId);
        if (cancelled) return;
        setOrder(response.data);
        setError(null);
        if (!isTerminal(response.data?.status)) {
          timer = window.setTimeout(() => load(true), 8000);
        }
      } catch (err) {
        if (!cancelled && !silent) setError(err);
      } finally {
        if (!cancelled && !silent) setLoading(false);
      }
    };

    document.body.style.overflow = 'hidden';
    load();
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      document.body.style.overflow = '';
      window.removeEventListener('keydown', onKey);
    };
  }, [orderId, onClose]);

  if (!orderId) return null;

  const status = order?.status || 'Placed';
  const terminal = isTerminal(status);
  const currentStep = activeIndex(status);

  const cancel = async () => {
    setCancelling(true);
    try {
      const response = await api.cancelOrder(orderId, reason.trim() || 'Cancelled by customer');
      setOrder(response.data);
      setCancelOpen(false);
    } catch (err) {
      setError(err);
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div
      id="order-details-modal"
      className="modal-backdrop open"
      role="dialog"
      aria-modal="true"
      aria-hidden="false"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal-card order-details-modal-card">
        <div className="modal-header">
          <div className="order-details-title-group">
            <div className="order-id-badge-row">
              <h3 className="details-order-id">{order?.id || 'Order Details'}</h3>
              <span className={`status-badge ${getStatusBadgeClass(status)}`}>{status}</span>
            </div>
            <span className="details-order-date">
              {order?.timestamps?.createdAt
                ? `Placed ${formatDateTime(order.timestamps.createdAt)}`
                : 'Loading order...'}
            </span>
          </div>
          <button className="modal-close-btn" type="button" aria-label="Close order details" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>

        <div className="details-action-toolbar">
          <div className="details-toolbar-left">
            <button
              className="btn-details-action"
              type="button"
              onClick={async () => {
                setLoading(true);
                try {
                  const response = await api.getOrderById(orderId);
                  setOrder(response.data);
                  setError(null);
                } catch (err) {
                  setError(err);
                } finally {
                  setLoading(false);
                }
              }}
            >
              <Icon name="refresh" size={14} />
              <span>Refresh Status</span>
            </button>
          </div>
          {status.toLowerCase() === 'delivered' && onRate && (
            <div className="details-toolbar-right">
              <button
                className="btn-details-rate"
                type="button"
                onClick={() => onRate(orderId)}
              >
                ★ Rate your order
              </button>
            </div>
          )}
          {!terminal && (
            <div className="details-toolbar-right">
              <button className="btn-details-cancel" type="button" onClick={() => setCancelOpen(true)}>
                Cancel Order
              </button>
            </div>
          )}
        </div>

        <div className="modal-body-scroll details-body-content">
          {loading && !order && (
            <div className="state-overlay" style={{ position: 'static' }}>
              <div className="spinner" />
              <span>Retrieving order details...</span>
            </div>
          )}

          {error && !order && (
            <div className="state-overlay error" style={{ position: 'static' }}>
              <span style={{ fontSize: '2rem' }}>⚠️</span>
              <span>{error.message || 'Unable to load order.'}</span>
            </div>
          )}

          {order && (
            <>
              <div className="details-section">
                <h4 className="details-section-heading">Live Order Status</h4>
                {['cancelled', 'rejected'].includes(status.toLowerCase()) ? (
                  <div className={`terminal-alert-box ${status.toLowerCase() === 'cancelled' ? 'alert-cancelled' : 'alert-rejected'}`}>
                    <div className="terminal-alert-icon">{status.toLowerCase() === 'cancelled' ? '🛑' : '❌'}</div>
                    <div>
                      <h4 className="terminal-alert-title">
                        {status.toLowerCase() === 'cancelled'
                          ? 'Order Cancelled'
                          : 'Order Rejected by Restaurant'}
                      </h4>
                      <p className="terminal-alert-desc">
                        {order.cancellationReason ||
                          (status.toLowerCase() === 'cancelled'
                            ? 'This order was cancelled before cooking started.'
                            : 'The restaurant could not fulfill this order.')}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="timeline-stepper">
                    {steps.map((step, index) => {
                      const stateClass =
                        index < currentStep
                          ? 'step-completed'
                          : index === currentStep
                            ? 'step-current'
                            : 'step-upcoming';
                      return (
                        <div className={`timeline-step ${stateClass}`} key={step.key}>
                          <div className="step-indicator">
                            <div className="step-dot">{index < currentStep ? '✓' : index + 1}</div>
                            {index < steps.length - 1 && <div className="step-line" />}
                          </div>
                          <div className="step-content">
                            <div className="step-title">{step.label}</div>
                            <div className="step-desc">{step.desc}</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="details-cards-grid">
                <div className="info-card">
                  <div className="info-card-header">
                    <span className="info-card-icon">🏪</span>
                    <span className="info-card-title">Restaurant Details</span>
                  </div>
                  <div className="info-card-primary">{order.restaurantName || 'Restaurant'}</div>
                  <div className="info-card-secondary">
                    {order.restaurantAddress
                      ? `${order.restaurantAddress.street}, ${order.restaurantAddress.city}`
                      : 'Kitchen address available on request'}
                  </div>
                </div>
                <div className="info-card">
                  <div className="info-card-header">
                    <span className="info-card-icon">📍</span>
                    <span className="info-card-title">Delivery Details</span>
                  </div>
                  <div className="info-card-primary">
                    <span>{order.customerName || 'Customer'}</span>
                    {order.customerPhone && <span className="phone-badge">{order.customerPhone}</span>}
                  </div>
                  <div className="info-card-secondary">
                    {order.deliveryAddress
                      ? `${order.deliveryAddress.street}, ${order.deliveryAddress.city} - ${order.deliveryAddress.pincode}`
                      : '—'}
                  </div>
                </div>
              </div>

              <div className="details-section">
                <h4 className="details-section-heading">Ordered Items</h4>
                <div className="details-items-table">
                  {(order.items || []).map((item, index) => {
                    const quantity = Number(item.quantity) || 1;
                    const price = Number(item.price) || 0;
                    return (
                      <div className="order-detail-item-row" key={`${item.itemId || item.name}-${index}`}>
                        <div className="detail-item-info">
                          <span className="detail-item-qty">{quantity}x</span>
                          <span className="detail-item-name">{item.name || 'Dish'}</span>
                        </div>
                        <div className="detail-item-pricing">
                          <span className="detail-item-unit">₹{price.toFixed(2)} each</span>
                          <span className="detail-item-total">₹{(price * quantity).toFixed(2)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="details-section">
                <h4 className="details-section-heading">Bill Breakdown</h4>
                <div className="details-bill-card">
                  <div className="bill-row">
                    <span>Items Subtotal</span>
                    <span>₹{Number(order.pricing?.subtotal || 0).toFixed(2)}</span>
                  </div>
                  <div className="bill-row">
                    <span>Delivery Fee (Flat Rate CE-1)</span>
                    <span>₹{Number(order.pricing?.deliveryFee || 0).toFixed(2)}</span>
                  </div>
                  <div className="bill-row">
                    <span>Government Taxes (5% GST)</span>
                    <span>₹{Number(order.pricing?.tax || 0).toFixed(2)}</span>
                  </div>
                  <div className="bill-row total">
                    <span>Total Paid</span>
                    <span style={{ color: 'var(--color-primary)' }}>
                      ₹{Number(order.pricing?.total || 0).toFixed(2)}
                    </span>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        {cancelOpen && (
          <div
            id="order-cancel-confirm-modal"
            className="modal-backdrop open"
            role="dialog"
            aria-modal="true"
            style={{ position: 'absolute', inset: 0, zIndex: 3 }}
          >
            <div className="modal-card dialog-card" style={{ maxWidth: 440 }}>
              <div className="modal-header">
                <h3 className="modal-restaurant-title">Cancel this order?</h3>
                <button className="modal-close-btn" type="button" onClick={() => setCancelOpen(false)}>
                  <Icon name="close" />
                </button>
              </div>
              <div style={{ padding: '1.5rem' }}>
                <p style={{ color: 'var(--color-text-secondary)' }}>
                  Cancellation is only guaranteed before the kitchen starts preparing your food.
                </p>
                <input
                  className="form-input"
                  style={{ marginTop: '1rem' }}
                  placeholder="Reason (optional)"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                />
                <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end', marginTop: '1.25rem' }}>
                  <button className="btn-outline" type="button" onClick={() => setCancelOpen(false)}>
                    Keep Order
                  </button>
                  <button className="btn-primary" type="button" disabled={cancelling} onClick={cancel}>
                    {cancelling ? 'Cancelling...' : 'Confirm Cancellation'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
