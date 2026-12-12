import { useEffect, useState } from 'react';
import { api } from '../../../lib/api.js';
import { formatDateTime, formatPaise, getStatusBadgeClass } from '../../../lib/format.js';

export default function RestaurantOrderDetailsModal({ orderId, onClose }) {
  const [order, setOrder] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!orderId) return undefined;
    let cancelled = false;
    setOrder(null);
    setError(null);
    api
      .getOrderById(orderId)
      .then((response) => {
        if (!cancelled) setOrder(response.data);
      })
      .catch((err) => {
        if (!cancelled) setError(err);
      });
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      cancelled = true;
      window.removeEventListener('keydown', onKey);
    };
  }, [orderId, onClose]);

  if (!orderId) return null;

  const address = order?.deliveryAddress || {};
  const pricing = order?.pricing || {};

  return (
    <div
      className="modal-backdrop active"
      role="dialog"
      aria-modal="true"
      aria-label="Order details"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal-card" style={{ maxWidth: 620 }}>
        <div className="modal-header">
          <h3 className="modal-title">Order Details</h3>
          <button type="button" className="modal-close" aria-label="Close modal" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="modal-body">
          {error && (
            <div className="empty-state">
              <span className="empty-state-icon">⚠️</span>
              <div className="empty-state-title">Error Loading Order</div>
              <div className="empty-state-desc">{error.message}</div>
            </div>
          )}

          {!error && !order && (
            <div className="loading-block">
              <span className="spinner" />
              <span>Loading full order details...</span>
            </div>
          )}

          {order && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  borderBottom: '1px solid var(--border-subtle)',
                  paddingBottom: '1rem',
                }}
              >
                <div>
                  <div
                    style={{
                      fontFamily: 'var(--font-mono)',
                      fontSize: '1.05rem',
                      fontWeight: 800,
                      color: 'var(--text-main)',
                    }}
                  >
                    {order.id}
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    Placed at: {formatDateTime(order.timestamps?.createdAt || order.createdAt)}
                  </div>
                </div>
                <span className={`badge ${getStatusBadgeClass(order.status)}`}>
                  <span className="badge-dot" />
                  {order.status}
                </span>
              </div>

              <div>
                <h4
                  style={{
                    fontSize: '0.9rem',
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                    color: 'var(--text-muted)',
                    marginBottom: '0.5rem',
                  }}
                >
                  Customer &amp; Delivery Destination
                </h4>
                <div
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderRadius: 'var(--radius-md)',
                    padding: '0.85rem 1rem',
                    fontSize: '0.9rem',
                  }}
                >
                  <div style={{ fontWeight: 700, color: 'var(--text-main)', marginBottom: '0.25rem' }}>
                    {order.customerName || 'Customer'}
                  </div>
                  <div style={{ color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>
                    📞 {order.customerPhone || 'Not provided'}
                  </div>
                  <div style={{ color: 'var(--text-secondary)' }}>
                    📍 {address.street || ''}, {address.city || ''} — {address.pincode || ''}
                  </div>
                  <div
                    style={{
                      marginTop: '0.5rem',
                      fontSize: '0.85rem',
                      borderTop: '1px solid var(--border-subtle)',
                      paddingTop: '0.5rem',
                    }}
                  >
                    🛵{' '}
                    {order.deliveryPartnerId ? (
                      <span style={{ color: 'var(--status-ready-text)', fontWeight: 600 }}>
                        Assigned Partner: {order.deliveryPartnerId}
                      </span>
                    ) : (
                      <span style={{ color: 'var(--text-muted)' }}>
                        Unassigned (Waiting for delivery pool pickup)
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <h4
                  style={{
                    fontSize: '0.9rem',
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                    color: 'var(--text-muted)',
                    marginBottom: '0.5rem',
                  }}
                >
                  Ordered Dishes
                </h4>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.9rem' }}>
                  <thead>
                    <tr
                      style={{
                        borderBottom: '1px solid var(--border-medium)',
                        fontSize: '0.75rem',
                        textTransform: 'uppercase',
                        color: 'var(--text-muted)',
                      }}
                    >
                      <th style={{ padding: '0.5rem 0', textAlign: 'left' }}>Item</th>
                      <th style={{ padding: '0.5rem 0', textAlign: 'center' }}>Qty</th>
                      <th style={{ padding: '0.5rem 0', textAlign: 'right' }}>Unit</th>
                      <th style={{ padding: '0.5rem 0', textAlign: 'right' }}>Subtotal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(order.items || []).map((item, index) => (
                      <tr key={`${item.itemId || item.name}-${index}`} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                        <td style={{ padding: '0.65rem 0', fontWeight: 600 }}>{item.name}</td>
                        <td style={{ padding: '0.65rem 0', textAlign: 'center' }}>× {item.quantity}</td>
                        <td style={{ padding: '0.65rem 0', textAlign: 'right', color: 'var(--text-muted)' }}>
                          {formatPaise(item.price)}
                        </td>
                        <td style={{ padding: '0.65rem 0', textAlign: 'right', fontWeight: 700 }}>
                          {formatPaise((item.price || 0) * item.quantity)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderRadius: 'var(--radius-md)',
                  padding: '1rem',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.4rem',
                  fontSize: '0.9rem',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-secondary)' }}>
                  <span>Subtotal:</span>
                  <span>{formatPaise(pricing.subtotal || 0)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-secondary)' }}>
                  <span>Delivery Fee:</span>
                  <span>{formatPaise(pricing.deliveryFee || 0)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-secondary)' }}>
                  <span>Taxes (5% GST):</span>
                  <span>{formatPaise(pricing.tax || 0)}</span>
                </div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontWeight: 800,
                    fontSize: '1.15rem',
                    color: 'var(--text-main)',
                    borderTop: '1px solid var(--border-medium)',
                    paddingTop: '0.5rem',
                    marginTop: '0.25rem',
                  }}
                >
                  <span>Total Amount:</span>
                  <span style={{ color: 'var(--brand-primary)' }}>{formatPaise(pricing.total || 0)}</span>
                </div>
              </div>
            </div>
          )}
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

// End of RestaurantOrderDetailsModal.jsx
