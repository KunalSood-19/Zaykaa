import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import Icon from '../../../components/Icon.jsx';
import { formatDateTime } from '../../../lib/format.js';

export default function OrderConfirmationModal({ order, onClose, onTrack }) {
  const navigate = useNavigate();

  useEffect(() => {
    if (!order) return undefined;
    document.body.style.overflow = 'hidden';
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', onKey);
    };
  }, [order, onClose]);

  if (!order) return null;

  const address = order.deliveryAddress
    ? `${order.deliveryAddress.street}, ${order.deliveryAddress.city} - ${order.deliveryAddress.pincode}`
    : '';

  return (
    <div
      id="order-confirmation-modal"
      className="modal-backdrop open"
      role="dialog"
      aria-modal="true"
      aria-hidden="false"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal-card confirmation-modal-card">
        <div className="confirmation-top-bar">
          <div className="confirmation-pill-tag">
            <span className="pulse-beacon" /> Live Order
          </div>
          <button className="modal-close-btn" type="button" aria-label="Close confirmation" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>

        <div className="confirmation-hero">
          <div className="confirmation-emblem-wrap">
            <div className="celebration-glow" />
            <div className="celebration-badge">
              <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                <polyline points="22 4 12 14.01 9 11.01" />
              </svg>
            </div>
          </div>
          <h2 className="confirmation-title">Order Placed Successfully!</h2>
          <p className="confirmation-subtitle">
            Your culinary journey has begun. Kitchen is preparing your freshly made delights.
          </p>
        </div>

        <div className="confirmation-body-scroll">
          <div className="order-ticket-card">
            <div className="ticket-row-header">
              <div>
                <span className="ticket-label">CANONICAL ORDER ID</span>
                <div className="ticket-order-id-wrap">
                  <span className="ticket-order-id">{order.id}</span>
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <span className="ticket-label">STATUS</span>
                <div>
                  <span className={`status-badge badge-${(order.status || 'Placed').toLowerCase()}`}>
                    <span className="status-indicator-dot" /> {order.status || 'Placed'}
                  </span>
                </div>
              </div>
            </div>
            <div className="ticket-divider" />
            <div className="ticket-restaurant-row">
              <div className="restaurant-avatar-chip">🍽️</div>
              <div className="restaurant-info-text">
                <div className="ticket-restaurant-name">{order.restaurantName || 'Restaurant'}</div>
                <div className="ticket-time-eta">
                  {order.timestamps?.createdAt
                    ? `Placed ${formatDateTime(order.timestamps.createdAt)}`
                    : 'Estimated delivery: 25–35 mins'}
                </div>
              </div>
            </div>
          </div>

          <div className="confirmation-section-card">
            <div className="section-card-header">
              <span>DELIVERING TO</span>
            </div>
            <p className="confirmation-address-text">{address}</p>
          </div>

          <div className="confirmation-section-card receipt-summary-card">
            <div className="section-card-header">
              <span>ITEMS SUMMARY</span>
            </div>
            <div className="confirmation-items-list">
              {(order.items || []).map((item, index) => (
                <div className="confirmation-item-row" key={`${item.itemId || item.name}-${index}`}>
                  <div className="item-name-col">
                    <span className="item-qty-tag">{item.quantity || 1}×</span>
                    <span className="item-name-text">{item.name || 'Dish'}</span>
                  </div>
                  <span className="item-price-text">
                    ₹{((item.price || 0) * (item.quantity || 1)).toFixed(2)}
                  </span>
                </div>
              ))}
            </div>
            <div className="receipt-price-breakdown">
              <div className="breakdown-row subtotal-row">
                <span>Items Subtotal</span>
                <span>₹{Number(order.pricing?.subtotal || 0).toFixed(2)}</span>
              </div>
              <div className="breakdown-row delivery-row">
                <span>Delivery Partner Fee</span>
                <span className="free-pill">
                  {Number(order.pricing?.deliveryFee || 0) === 0
                    ? 'FREE'
                    : `₹${Number(order.pricing.deliveryFee).toFixed(2)}`}
                </span>
              </div>
              <div className="breakdown-row total-row">
                <span className="total-label">Total Amount Paid / Due</span>
                <span className="total-value">₹{Number(order.pricing?.total || 0).toFixed(2)}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="confirmation-footer-actions">
          <button className="btn-primary confirmation-primary-btn" type="button" onClick={() => onTrack(order)}>
            <span>Track Live Order Status</span>
            <span aria-hidden="true">→</span>
          </button>
          <button
            className="btn-outline confirmation-secondary-btn"
            type="button"
            onClick={() => {
              onClose();
              navigate('/');
            }}
          >
            Browse More Restaurants
          </button>
        </div>
      </div>
    </div>
  );
}
