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

  const orders = Array.isArray(order) ? order : [order];
  const primaryOrder = orders[0];
  if (!primaryOrder) return null;

  const isMulti = orders.length > 1;
  const address = primaryOrder.deliveryAddress
    ? `${primaryOrder.deliveryAddress.street}, ${primaryOrder.deliveryAddress.city} - ${primaryOrder.deliveryAddress.pincode}`
    : '';
  const combinedTotal = orders.reduce(
    (sum, row) => sum + Number(row.pricing?.total || 0),
    0
  );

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
            <span className="pulse-beacon" /> {isMulti ? `${orders.length} Live Orders` : 'Live Order'}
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
          <h2 className="confirmation-title">
            {isMulti ? `${orders.length} Orders Placed Successfully!` : 'Order Placed Successfully!'}
          </h2>
          <p className="confirmation-subtitle">
            {isMulti
              ? 'All kitchens have received your orders and started preparing your meals.'
              : 'Your culinary journey has begun. Kitchen is preparing your freshly made delights.'}
          </p>
        </div>

        <div className="confirmation-body-scroll">
          {orders.map((ord) => (
            <div className="order-ticket-card" key={ord.id} style={{ marginBottom: '0.85rem' }}>
              <div className="ticket-row-header">
                <div>
                  <span className="ticket-label">CANONICAL ORDER ID</span>
                  <div className="ticket-order-id-wrap">
                    <span className="ticket-order-id">{ord.id}</span>
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <span className="ticket-label">STATUS</span>
                  <div>
                    <span className={`status-badge badge-${(ord.status || 'Placed').toLowerCase()}`}>
                      <span className="status-indicator-dot" /> {ord.status || 'Placed'}
                    </span>
                  </div>
                </div>
              </div>
              <div className="ticket-divider" />
              <div className="ticket-restaurant-row">
                <div className="restaurant-avatar-chip">🍽️</div>
                <div className="restaurant-info-text" style={{ flex: 1 }}>
                  <div className="ticket-restaurant-name">{ord.restaurantName || 'Restaurant'}</div>
                  <div className="ticket-time-eta">
                    {ord.timestamps?.createdAt
                      ? `Placed ${formatDateTime(ord.timestamps.createdAt)}`
                      : 'Estimated delivery: 25–35 mins'}
                  </div>
                </div>
                {isMulti && (
                  <strong style={{ fontSize: '0.9rem', color: 'var(--color-primary)' }}>
                    ₹{Number(ord.pricing?.total || 0).toFixed(2)}
                  </strong>
                )}
              </div>
            </div>
          ))}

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
              {orders.flatMap((ord) =>
                (ord.items || []).map((item, index) => (
                  <div className="confirmation-item-row" key={`${ord.id}-${item.itemId || item.name}-${index}`}>
                    <div className="item-name-col">
                      <span className="item-qty-tag">{item.quantity || 1}×</span>
                      <span className="item-name-text">
                        {item.name || 'Dish'}
                        {isMulti ? ` (${ord.restaurantName})` : ''}
                      </span>
                    </div>
                    <span className="item-price-text">
                      ₹{((item.price || 0) * (item.quantity || 1)).toFixed(2)}
                    </span>
                  </div>
                ))
              )}
            </div>
            <div className="receipt-price-breakdown">
              <div className="breakdown-row total-row">
                <span className="total-label">Total Amount Paid / Due</span>
                <span className="total-value">₹{combinedTotal.toFixed(2)}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="confirmation-footer-actions">
          {isMulti ? (
            <button
              className="btn-primary confirmation-primary-btn"
              type="button"
              onClick={() => {
                onClose();
                navigate('/orders');
              }}
            >
              <span>View &amp; Track All Orders</span>
              <span aria-hidden="true">→</span>
            </button>
          ) : (
            <button className="btn-primary confirmation-primary-btn" type="button" onClick={() => onTrack(primaryOrder)}>
              <span>Track Live Order Status</span>
              <span aria-hidden="true">→</span>
            </button>
          )}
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
