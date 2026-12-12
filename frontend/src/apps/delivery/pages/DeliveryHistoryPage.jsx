import { useDeliveryWorkspace } from '../DeliveryWorkspace.jsx';
import { formatDateTime, formatPaise, timeAgo } from '../../../lib/format.js';
import { totalDeliveryFees } from '../../../lib/deliveryWorkflow.js';

export default function DeliveryHistoryPage() {
  const { history, loading, refreshAll } = useDeliveryWorkspace();
  const totalFees = totalDeliveryFees(history);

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
          <h2 style={{ fontSize: '1.5rem', marginBottom: '0.25rem' }}>Delivery History</h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>
            Completed deliveries and recorded fees for your courier account.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={loading}
          onClick={() => refreshAll({ announce: true })}
        >
          <span>↻ Refresh History</span>
        </button>
      </div>

      {history.length === 0 ? (
        <div
          className="empty-state"
          style={{ padding: '3rem 1.5rem', border: '1px dashed var(--border-medium)' }}
        >
          <span className="empty-state-icon">📜</span>
          <div className="empty-state-title">No Delivery History</div>
          <div className="empty-state-desc" style={{ maxWidth: 480, margin: '0 auto' }}>
            You have not completed any deliveries yet. As soon as you deliver an order to a
            customer, it will be cataloged here.
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          <div
            style={{
              backgroundColor: 'var(--bg-card)',
              border: '1px solid var(--border-gold)',
              borderRadius: 'var(--radius-lg)',
              padding: '1.35rem 1.5rem',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '1rem',
              boxShadow: 'var(--shadow-sm)',
            }}
          >
            <div>
              <div
                style={{
                  fontSize: '0.78rem',
                  textTransform: 'uppercase',
                  color: 'var(--text-muted)',
                  fontWeight: 700,
                  letterSpacing: '0.04em',
                }}
              >
                Completed Deliveries
              </div>
              <div style={{ fontSize: '1.6rem', fontWeight: 800, color: 'var(--text-main)', marginTop: '0.2rem' }}>
                {history.length} Orders
              </div>
            </div>
            <div>
              <div
                style={{
                  fontSize: '0.78rem',
                  textTransform: 'uppercase',
                  color: 'var(--text-muted)',
                  fontWeight: 700,
                  letterSpacing: '0.04em',
                }}
              >
                Recorded Delivery Fees
              </div>
              <div style={{ fontSize: '1.6rem', fontWeight: 800, color: 'var(--status-delivered-text)', marginTop: '0.2rem' }}>
                {formatPaise(totalFees)}
              </div>
            </div>
          </div>

          <div className="history-table-container">
            <table className="history-table">
              <thead>
                <tr>
                  <th>Order ID</th>
                  <th>Delivered Time</th>
                  <th>Restaurant</th>
                  <th>Destination</th>
                  <th>Delivery Fee</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {history.map((order) => {
                  const dropoff = order.deliveryAddress || {};
                  return (
                    <tr key={order.id}>
                      <td>
                        <code style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--text-main)' }}>
                          {order.id.slice(0, 16)}...
                        </code>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                          {timeAgo(order.timestamps?.updatedAt || order.updatedAt)}
                        </div>
                      </td>
                      <td>{formatDateTime(order.timestamps?.updatedAt || order.updatedAt)}</td>
                      <td style={{ fontWeight: 600 }}>{order.restaurantName || 'Restaurant'}</td>
                      <td>
                        {dropoff.street || ''}, {dropoff.city || ''}
                      </td>
                      <td style={{ fontWeight: 700, color: 'var(--status-delivered-text)' }}>
                        {formatPaise(order.pricing?.deliveryFee || 0)}
                      </td>
                      <td>
                        <span className="badge badge-delivered">Delivered</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

// Component View: Historical log of completed delivery runs with timestamps and payout values.

// End of DeliveryHistoryPage.jsx
