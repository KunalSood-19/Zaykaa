import {
  formatDateTime,
  formatPaise,
  getStatusBadgeClass,
} from '../../../lib/format.js';

export default function DeliveryOrderDetailsModal({ order, onClose, onAccept, busy }) {
  if (!order) return null;

  const pickup = order.pickupAddress || {};
  const dropoff = order.deliveryAddress || {};
  const items = order.items || [];

  return (
    <div
      className="modal-backdrop active"
      role="dialog"
      aria-modal="true"
      aria-label="Delivery order details"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal-card" style={{ maxWidth: 620 }}>
        <div className="modal-header">
          <h3 style={{ fontSize: '1.25rem' }}>Order Details</h3>
          <button type="button" className="modal-close" aria-label="Close modal" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="modal-body">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                borderBottom: '1px solid var(--border-subtle)',
                paddingBottom: '0.75rem',
              }}
            >
              <div>
                <div
                  style={{
                    fontFamily: 'var(--font-mono)',
                    fontWeight: 700,
                    fontSize: '1.05rem',
                    color: 'var(--text-main)',
                  }}
                >
                  {order.id}
                </div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  {formatDateTime(order.createdAt)}
                </div>
              </div>
              <span className={`badge ${getStatusBadgeClass(order.status)}`}>{order.status}</span>
            </div>

            <div className="route-grid">
              <div className="route-card" style={{ borderLeft: '3px solid var(--brand-primary)' }}>
                <span className="route-card-tag pickup">🏬 Pickup Location</span>
                <div className="route-title">{order.restaurantName || 'Restaurant'}</div>
                <div className="route-address">
                  {pickup.street || ''}, {pickup.city || ''} {pickup.pincode || ''}
                </div>
                {order.restaurantPhone && (
                  <div className="route-contact">
                    📞{' '}
                    <a href={`tel:${order.restaurantPhone}`} style={{ color: 'inherit' }}>
                      {order.restaurantPhone}
                    </a>
                  </div>
                )}
              </div>

              <div className="route-card" style={{ borderLeft: '3px solid var(--olive-primary)' }}>
                <span className="route-card-tag dropoff" style={{ color: 'var(--olive-primary)' }}>
                  📍 Drop-off Destination
                </span>
                <div className="route-title">Customer Destination</div>
                <div className="route-address">
                  {dropoff.street || ''}, {dropoff.city || ''} — {dropoff.pincode || ''}
                </div>
              </div>
            </div>

            <div>
              <h4
                style={{
                  fontSize: '0.85rem',
                  textTransform: 'uppercase',
                  color: 'var(--text-muted)',
                  marginBottom: '0.5rem',
                  letterSpacing: '0.04em',
                }}
              >
                Ordered Dishes ({items.length})
              </h4>
              <ul
                className="order-items-snippet"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  padding: '0.75rem 1rem',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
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
            </div>

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                borderTop: '1px solid var(--border-subtle)',
                paddingTop: '1rem',
              }}
            >
              <div>
                <div style={{ fontSize: '0.75rem', textTransform: 'uppercase', color: 'var(--text-muted)' }}>
                  Delivery Fee
                </div>
                <div style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--status-delivered-text)' }}>
                  {formatPaise(order.pricing?.deliveryFee || 0)}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() => onAccept(order.id)}
              >
                {busy ? 'Accepting…' : 'Accept Delivery'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// End of DeliveryOrderDetailsModal.jsx
