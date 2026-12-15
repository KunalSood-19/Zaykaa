import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../../lib/api.js';
import { buildPaymentCallbackUrl, openRazorpayCheckout } from '../../../lib/razorpay.js';
import { getPaymentBrowserWarning } from '../../../lib/paymentBrowser.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import { useCustomerUI } from '../CustomerUI.jsx';
import { formatDateTime, formatPaise, getStatusBadgeClass } from '../../../lib/format.js';
import Icon from '../../../components/Icon.jsx';

const filters = [
  ['all', 'All Orders'],
  ['active', 'Active Orders'],
  ['delivered', 'Delivered'],
  ['cancelled', 'Cancelled'],
];

const activeStatuses = [
  'placed',
  'accepted',
  'preparing',
  'ready for pickup',
  'picked up',
  'out for delivery',
];

/** One line that explains where a cancelled order's money went. */
function refundSummary(cancellation) {
  const amount = formatPaise(cancellation.refundAmount || 0);
  switch (cancellation.refundStatus) {
    case 'credited':
      return `↩ ${amount} refunded instantly to Zaykaa Credits`;
    case 'processed':
      return `↩ ${amount} refunded to your original payment (5-7 days)`;
    case 'partially_refunded':
      return `↩ ${amount} refunded across credits and your original payment`;
    case 'processing':
      return `↩ ${amount} refund is processing`;
    case 'pending':
      return `↩ ${amount} refund pending — support is finishing it`;
    case 'review':
      return `↩ ${amount} refund under review`;
    default:
      return 'No payment was taken for this order';
  }
}

export default function OrdersPage() {
  const { isAuthenticated, user } = useAuth();
  const { openOrderDetails, openReviews, openAuth } = useCustomerUI();
  const navigate = useNavigate();
  const [orders, setOrders] = useState([]);
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [payingId, setPayingId] = useState(null);
  const [paymentError, setPaymentError] = useState('');

  useEffect(() => {
    if (!isAuthenticated) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    api
      .getCustomerOrders({ page: 1, limit: 50 })
      .then((response) => {
        if (!cancelled) {
          setOrders(Array.isArray(response.data) ? response.data : []);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, reloadKey]);

  const visible = orders.filter((order) => {
    const status = (order.status || '').toLowerCase().trim();
    if (filter === 'active') return activeStatuses.includes(status);
    if (filter === 'delivered') return status === 'delivered';
    if (filter === 'cancelled') return status === 'cancelled' || status === 'rejected';
    return true;
  });

  const canPay = (order) => {
    if (!order?.payment) return false;
    const orderStatus = String(order.status || '').toLowerCase();
    if (['cancelled', 'rejected', 'delivered'].includes(orderStatus)) return false;
    return ['pending', 'failed'].includes(String(order.payment.status || '').toLowerCase());
  };

  const payNow = async (order) => {
    if (payingId) return;
    const browserWarning = getPaymentBrowserWarning();
    if (browserWarning) {
      setPaymentError(browserWarning);
      return;
    }
    setPayingId(order.id);
    setPaymentError('');
    try {
      const intent = await api.createPaymentIntent(order.id);
      const callback = await openRazorpayCheckout({
        keyId: intent.keyId,
        razorpayOrderId: intent.razorpayOrderId,
        amount: intent.amount,
        currency: intent.currency || 'INR',
        description: `Order #${order.id}`,
        prefill: {
          name: user?.name || '',
          email: user?.email || '',
          contact: user?.phone || '',
        },
        notes: { orderId: order.id },
        callbackUrl: buildPaymentCallbackUrl(order.id),
      });
      await api.verifyPayment(order.id, callback);
      setReloadKey((key) => key + 1);
    } catch (err) {
      setPaymentError(err.message || 'Payment could not be completed.');
    } finally {
      setPayingId(null);
    }
  };

  if (!isAuthenticated) {
    return (
      <div className="content-view active-view" id="view-orders">
        <section className="state-container" style={{ marginTop: '3rem' }}>
          <div className="state-icon">🔐</div>
          <h3 className="state-title">Sign in to view your orders</h3>
          <p className="state-message">
            Your order history and live tracking are available once you sign in.
          </p>
          <button className="btn-primary" type="button" onClick={() => openAuth('login')}>
            Sign In
          </button>
        </section>
      </div>
    );
  }

  return (
    <div className="content-view active-view" id="view-orders">
      <section className="section-top-row">
        <div>
          <h1 className="section-heading">My Orders</h1>
          <p className="orders-page-sub">Track active deliveries and revisit your past cravings.</p>
        </div>
        <button
          id="refresh-orders-btn"
          className="btn-refresh-pill"
          type="button"
          onClick={() => setReloadKey((key) => key + 1)}
        >
          <Icon name="refresh" size={14} />
          <span>Refresh Status</span>
        </button>
      </section>

      <div className="order-status-tabs" role="group" aria-label="Filter orders by status">
        {filters.map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`order-filter-chip ${filter === key ? 'active' : ''}`}
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="orders-content-area">
        {paymentError && (
          <div className="error-banner" role="alert" style={{ marginBottom: '1rem' }}>
            {paymentError}
          </div>
        )}
        {loading && (
          <div className="orders-skeleton-grid">
            <div className="order-skeleton-card shimmer" />
            <div className="order-skeleton-card shimmer" />
            <div className="order-skeleton-card shimmer" />
          </div>
        )}

        {!loading && error && (
          <div className="state-container">
            <div className="state-icon">⚠️</div>
            <h3 className="state-title">Unable to Load Orders</h3>
            <p className="state-message">{error.message || 'Please check your connection and try again.'}</p>
            <button className="btn-primary" type="button" onClick={() => setReloadKey((key) => key + 1)}>
              Retry
            </button>
          </div>
        )}

        {!loading && !error && visible.length === 0 && (
          <div className="state-container">
            <div className="state-icon">📦</div>
            <h3 className="state-title">No Orders Found</h3>
            <p className="state-message">You haven't placed any orders matching this filter yet.</p>
            <button className="btn-primary" type="button" onClick={() => navigate('/')}>
              Explore Restaurants
            </button>
          </div>
        )}

        {!loading && !error && visible.length > 0 && (
          <div className="orders-grid">
            {visible.map((order) => {
              const status = order.status || 'Placed';
              const items = (order.items || [])
                .map((item) => `${item.quantity || 1}x ${item.name || 'Dish'}`)
                .join(', ');
              return (
                <article
                  className="order-card"
                  key={order.id}
                  tabIndex={0}
                  role="button"
                  aria-label={`View order ${order.id} from ${order.restaurantName || 'Restaurant'}`}
                  onClick={() => openOrderDetails(order.id)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      openOrderDetails(order.id);
                    }
                  }}
                >
                  <div className="order-card-header">
                    <div className="order-restaurant-info">
                      <div className="order-restaurant-avatar">🍲</div>
                      <div>
                        <h3 className="order-restaurant-name">{order.restaurantName || 'Restaurant'}</h3>
                        <div className="order-id-meta">
                          Order #{order.id} • {formatDateTime(order.timestamps?.createdAt || order.createdAt)}
                        </div>
                      </div>
                    </div>
                    <span className={`status-badge ${getStatusBadgeClass(status)}`}>{status}</span>
                  </div>
                  <div className="order-card-body">
                    <p className="order-items-preview">{items || 'Delicious curated items'}</p>
                    {order.payment?.status && (
                      <span
                        className={`order-payment-badge ${
                          order.payment.status === 'Paid'
                            ? 'paid'
                            : order.payment.status === 'Failed'
                              ? 'failed'
                              : 'pending'
                        }`}
                      >
                        {order.payment.status === 'Paid'
                          ? '● Payment successful'
                          : `Payment: ${order.payment.status}`}
                      </span>
                    )}
                    {order.cancellation && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', marginTop: '0.4rem' }}>
                        <span style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>
                          {refundSummary(order.cancellation)}
                        </span>
                        {order.cancellation.rescueEligible && (
                          <span style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>
                            {order.cancellation.rescueStatus === 'rescued'
                              ? `🍲 Meal rescued · +${formatPaise(order.cancellation.rescueBonusAmount || 0)} credits`
                              : order.cancellation.rescueOfferId
                                ? '🍲 Meal offered to rescuers at a discount'
                                : '🍲 Rescue listing unavailable at this kitchen'}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="order-card-footer">
                    <div className="order-price-group">
                      <span className="order-price-label">Total Amount</span>
                      <span className="order-price-val">
                        ₹{Number(order.pricing?.total || 0).toFixed(2)}
                      </span>
                    </div>
                    <div className="order-card-actions">
                      {canPay(order) && (
                        <button
                          className="btn-pay-order"
                          type="button"
                          disabled={payingId === order.id}
                          onClick={(event) => {
                            event.stopPropagation();
                            payNow(order);
                          }}
                        >
                          {payingId === order.id
                            ? 'Opening…'
                            : `Pay ₹${Number(order.pricing?.total || 0).toFixed(2)}`}
                        </button>
                      )}
                      {status.toLowerCase() === 'delivered' && (
                        <button
                          className="btn-rate-order"
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            openReviews(order.id);
                          }}
                        >
                          ★ Rate
                        </button>
                      )}
                      <button className="btn-track-order" type="button">
                        <span>Track &amp; Details</span>
                        <span aria-hidden="true">→</span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

// Component View: Chronological order history showing live tracking progress and receipt details.

// End of OrdersPage.jsx
