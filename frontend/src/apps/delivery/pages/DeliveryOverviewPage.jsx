import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../../context/AuthContext.jsx';
import { useDeliveryWorkspace } from '../DeliveryWorkspace.jsx';
import { formatDateTime, formatPaise } from '../../../lib/format.js';

export default function DeliveryOverviewPage() {
  const { user } = useAuth();
  const { partner, availableOrders, activeOrder, history } = useDeliveryWorkspace();
  const navigate = useNavigate();
  const isOnline = partner?.isAvailable === true;

  const recent = history.slice(0, 5);

  return (
    <main className="delivery-page-view active">
      <section className="active-hero-banner">
        <div className="hero-decorative-leaf" aria-hidden="true">🍃</div>
        <div className="hero-header">
          <div>
            <div className="badge badge-gold-leaf" style={{ marginBottom: '0.5rem' }}>
              <span>🌿</span> Zaykaa Gold Leaf Fleet
            </div>
            <h2 style={{ fontSize: '1.75rem', marginBottom: '0.25rem' }}>
              Welcome, {user?.name || 'Partner'}!
            </h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem' }}>
              Stay safe on the road. Keep your availability online to receive incoming delivery
              requests from local kitchens.
            </p>
          </div>
          <div className={`badge ${isOnline ? 'badge-accepted' : 'badge-placed'}`}>
            Duty: {isOnline ? 'Online' : 'Offline'}
          </div>
        </div>

        <div className="overview-active-box">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: '0.5rem',
            }}
          >
            <span className="snippet-label">Current Active Assignment</span>
            <span className={`badge ${activeOrder ? 'badge-transit' : 'badge-placed'}`}>
              {activeOrder ? activeOrder.status : 'No Active Delivery'}
            </span>
          </div>
          <div style={{ fontSize: '0.95rem', color: 'var(--text-secondary)' }}>
            {activeOrder ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginTop: '0.25rem' }}>
                <div style={{ fontWeight: 600, color: 'var(--text-main)' }}>
                  Order:{' '}
                  <code style={{ fontFamily: 'var(--font-mono)' }}>
                    {activeOrder.id.slice(0, 16)}...
                  </code>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem' }}>
                  <span>🏬 <strong>{activeOrder.restaurantName || 'Restaurant'}</strong></span>
                  <span>→</span>
                  <span>📍 <strong>{activeOrder.deliveryAddress?.street || 'Customer Address'}</strong></span>
                </div>
                <div style={{ marginTop: '0.5rem' }}>
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => navigate('/active')}>
                    View Active Order
                  </button>
                </div>
              </div>
            ) : (
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '0.75rem',
                }}
              >
                <span>
                  {isOnline
                    ? 'You are online and ready to accept orders from the pool.'
                    : 'You are currently offline. Switch your duty to Online to view and claim delivery orders.'}
                </span>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate('/available')}>
                  Browse Pool ({availableOrders.length})
                </button>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="delivery-stats-grid" aria-label="Partner Statistics">
        <div className="stat-card">
          <div className="stat-icon success">📦</div>
          <div className="stat-details">
            <span className="stat-label">Total Deliveries</span>
            <span className="stat-value">{partner?.totalDeliveries || 0}</span>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon info">🛎️</div>
          <div className="stat-details">
            <span className="stat-label">Available Orders</span>
            <span className="stat-value">{availableOrders.length}</span>
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-icon primary">🛵</div>
          <div className="stat-details">
            <span className="stat-label">Vehicle Type</span>
            <span className="stat-value" style={{ fontSize: '1.25rem' }}>
              {partner?.vehicleType || 'Not Set'}
            </span>
          </div>
        </div>
      </section>

      <section>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '1rem',
          }}
        >
          <h3 style={{ fontSize: '1.2rem', fontWeight: 700 }}>Recent Completed Deliveries</h3>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate('/history')}>
            View All
          </button>
        </div>

        {recent.length === 0 ? (
          <div className="empty-state" style={{ padding: '2.5rem 1rem' }}>
            <span className="empty-state-icon">🛵</span>
            <div className="empty-state-title">No completed deliveries yet</div>
            <div className="empty-state-desc">
              Your fulfilled deliveries will appear here with delivery timestamps.
            </div>
          </div>
        ) : (
          <div className="history-table-container">
            <table className="history-table">
              <thead>
                <tr>
                  <th>Order ID</th>
                  <th>Restaurant</th>
                  <th>Delivered Time</th>
                  <th>Destination</th>
                  <th>Delivery Fee</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((order) => (
                  <tr key={order.id}>
                    <td>
                      <code
                        style={{
                          fontFamily: 'var(--font-mono)',
                          fontWeight: 700,
                          color: 'var(--text-main)',
                        }}
                      >
                        {order.id.slice(0, 14)}...
                      </code>
                    </td>
                    <td style={{ fontWeight: 600 }}>{order.restaurantName || 'Restaurant'}</td>
                    <td>{formatDateTime(order.timestamps?.updatedAt || order.updatedAt)}</td>
                    <td>{order.deliveryAddress?.city || 'Local'}</td>
                    <td style={{ fontWeight: 700, color: 'var(--status-delivered-text)' }}>
                      {formatPaise(order.pricing?.deliveryFee || 0)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}

// Component View: Delivery partner dashboard displaying daily completed drops and earnings overview.

// End of DeliveryOverviewPage.jsx
