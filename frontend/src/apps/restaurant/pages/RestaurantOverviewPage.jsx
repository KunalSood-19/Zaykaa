import { useNavigate } from 'react-router-dom';
import { useRestaurantWorkspace } from '../RestaurantWorkspace.jsx';
import { formatDateTime, formatPaise, getStatusBadgeClass } from '../../../lib/format.js';

function MetricCard({ label, value, color, barColor }) {
  return (
    <div className="metric-card">
      <div className="metric-accent-bar" style={{ backgroundColor: barColor }} />
      <span className="metric-label">{label}</span>
      <span className="metric-value" style={color ? { color } : undefined}>
        {value}
      </span>
    </div>
  );
}

export default function RestaurantOverviewPage() {
  const { restaurant, orders, ordersLoading } = useRestaurantWorkspace();
  const navigate = useNavigate();

  const newCount = orders.filter((order) => order.status === 'Placed').length;
  const kitchenCount = orders.filter(
    (order) => order.status === 'Accepted' || order.status === 'Preparing'
  ).length;
  const readyCount = orders.filter((order) => order.status === 'Ready for Pickup').length;
  const delivered = orders.filter((order) => order.status === 'Delivered');
  const revenuePaise = delivered.reduce((sum, order) => sum + (order.pricing?.total || 0), 0);
  const isOpen = restaurant ? restaurant.isOpen !== false : false;
  const recentOrders = orders.slice(0, 5);

  return (
    <main className="page-view active">
      <section className="restaurant-hero-banner">
        <div className="hero-decorative-leaf" aria-hidden="true">🍃</div>
        <div className="hero-header">
          <div>
            <div className="badge badge-gold-leaf" style={{ marginBottom: '0.6rem' }}>
              <span>🌿</span> Zaykaa Gold Leaf Kitchen Console
            </div>
            <h2 style={{ fontSize: '1.85rem', marginBottom: '0.35rem' }}>
              {restaurant?.name || 'Restaurant Console'}
            </h2>
            <p style={{ maxWidth: 600, fontSize: '0.95rem', color: 'var(--text-secondary)' }}>
              {restaurant?.description ||
                'Monitor order fulfillment, live kitchen queue, and daily revenue in real time.'}
            </p>
          </div>
          <div className={`status-indicator ${isOpen ? 'open' : 'closed'}`}>
            <span className="indicator-dot" />
            <span className="indicator-text">{isOpen ? 'Open for Orders' : 'Currently Closed'}</span>
          </div>
        </div>
      </section>

      <section aria-label="Operational Metrics">
        <div className="metrics-grid">
          <MetricCard label="Total Orders" value={orders.length} barColor="var(--brand-primary)" />
          <MetricCard
            label="New Placed"
            value={newCount}
            color="var(--status-placed-text)"
            barColor="var(--status-placed-text)"
          />
          <MetricCard
            label="Cooking in Kitchen"
            value={kitchenCount}
            color="var(--status-preparing-text)"
            barColor="var(--status-preparing-text)"
          />
          <MetricCard
            label="Ready for Pickup"
            value={readyCount}
            color="var(--status-ready-text)"
            barColor="var(--status-ready-text)"
          />
          <MetricCard
            label="Delivered Orders"
            value={delivered.length}
            color="var(--status-delivered-text)"
            barColor="var(--status-delivered-text)"
          />
          <MetricCard
            label="Completed Revenue"
            value={formatPaise(revenuePaise)}
            color="var(--status-delivered-text)"
            barColor="var(--olive-primary)"
          />
        </div>
      </section>

      <section className="overview-table-card">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '1.25rem',
            flexWrap: 'wrap',
            gap: '0.75rem',
          }}
        >
          <div>
            <h3 style={{ fontSize: '1.2rem', fontWeight: 700 }}>Recent Incoming Orders</h3>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
              Latest orders received by your restaurant
            </p>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => navigate('/orders')}>
            View All Orders →
          </button>
        </div>

        {ordersLoading && recentOrders.length === 0 ? (
          <div className="loading-block">
            <span className="spinner" />
            <span>Loading recent activity...</span>
          </div>
        ) : recentOrders.length === 0 ? (
          <div className="empty-state" style={{ padding: '2rem 1rem' }}>
            <span className="empty-state-icon">📋</span>
            <div className="empty-state-title">No orders yet</div>
            <div className="empty-state-desc">
              New customer orders will appear here automatically in real time.
            </div>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.9rem' }}>
              <thead>
                <tr
                  style={{
                    borderBottom: '1px solid var(--border-medium)',
                    color: 'var(--text-muted)',
                    fontSize: '0.75rem',
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                  }}
                >
                  <th style={{ padding: '0.75rem 1rem' }}>Order ID</th>
                  <th style={{ padding: '0.75rem 1rem' }}>Time</th>
                  <th style={{ padding: '0.75rem 1rem' }}>Customer</th>
                  <th style={{ padding: '0.75rem 1rem' }}>Items</th>
                  <th style={{ padding: '0.75rem 1rem' }}>Status</th>
                  <th style={{ padding: '0.75rem 1rem' }}>Total</th>
                </tr>
              </thead>
              <tbody>
                {recentOrders.map((order) => (
                  <tr key={order.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                    <td
                      style={{
                        padding: '0.85rem 1rem',
                        fontFamily: 'var(--font-mono)',
                        fontWeight: 700,
                        fontSize: '0.85rem',
                      }}
                    >
                      {order.id.slice(0, 14)}...
                    </td>
                    <td style={{ padding: '0.85rem 1rem', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                      {formatDateTime(order.timestamps?.createdAt || order.createdAt)}
                    </td>
                    <td style={{ padding: '0.85rem 1rem', fontWeight: 600 }}>
                      {order.customerName || 'Customer'}
                    </td>
                    <td
                      style={{
                        padding: '0.85rem 1rem',
                        color: 'var(--text-secondary)',
                        maxWidth: 260,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {(order.items || [])
                        .map((item) => `${item.name} × ${item.quantity}`)
                        .join(', ')}
                    </td>
                    <td style={{ padding: '0.85rem 1rem' }}>
                      <span className={`badge ${getStatusBadgeClass(order.status)}`}>
                        <span className="badge-dot" />
                        {order.status}
                      </span>
                    </td>
                    <td style={{ padding: '0.85rem 1rem', fontWeight: 700, color: 'var(--text-main)' }}>
                      {formatPaise(order.pricing?.total || 0)}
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

// Component View: Restaurant manager overview presenting active order metrics and revenue totals.

// End of RestaurantOverviewPage.jsx
