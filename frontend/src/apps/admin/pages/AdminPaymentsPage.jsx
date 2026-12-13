import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../../lib/api.js';
import { showToast } from '../../../lib/toast.js';
import { useDialogA11y } from '../../../lib/useDialogA11y.js';
import { formatWhen } from '../adminHelpers.js';

const FILTERS = [
  ['all', 'All'],
  ['refund_pending', 'Refund pending'],
  ['paid', 'Paid'],
  ['unpaid', 'Unpaid'],
  ['refunded', 'Refunded'],
];

function rupees(paise) {
  return (Number(paise || 0) / 100).toFixed(2);
}

function remainingRefundable(payment) {
  const committed = (payment?.refunds || [])
    .filter((refund) => refund.status !== 'Failed')
    .reduce((total, refund) => total + Number(refund.amount || 0), 0);
  return Math.max(0, Number(payment?.amount || 0) - committed);
}

/**
 * One key per refund dialog. If the admin double-clicks or the network retries,
 * the backend returns the first refund instead of moving money twice.
 */
function newRefundKey() {
  return globalThis.crypto?.randomUUID?.() || `refund-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export default function AdminPaymentsPage() {
  const [orders, setOrders] = useState([]);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeOrder, setActiveOrder] = useState(null);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [refundKey, setRefundKey] = useState('');
  const refundDialogRef = useRef(null);
  const refundAmountRef = useRef(null);

  useDialogA11y({
    active: Boolean(activeOrder),
    onClose: () => {
      if (!submitting) setActiveOrder(null);
    },
    containerRef: refundDialogRef,
    initialFocusRef: refundAmountRef,
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await api.getAdminPaymentOrders({
        status: filter === 'all' ? undefined : filter,
        search: query || undefined,
        limit: 100,
      });
      setOrders(response.data || []);
      setError('');
    } catch (err) {
      setError(err.message || 'Could not load payments.');
    } finally {
      setLoading(false);
    }
  }, [filter, query]);

  useEffect(() => {
    load();
  }, [load]);

  const openRefund = (order) => {
    setActiveOrder(order);
    setAmount(String((remainingRefundable(order.payment) / 100).toFixed(2)));
    setReason('');
    setRefundKey(newRefundKey());
    setError('');
  };

  const submitRefund = async (event) => {
    event.preventDefault();
    if (!activeOrder) return;

    const paise = Math.round(Number(amount) * 100);
    if (!Number.isFinite(paise) || paise <= 0) {
      showToast('Enter a valid refund amount in rupees.', 'error');
      return;
    }
    if (reason.trim().length < 5) {
      showToast('Give a refund reason (at least 5 characters).', 'error');
      return;
    }

    setSubmitting(true);
    try {
      await api.refundOrder(activeOrder.id, {
        amount: paise,
        reason: reason.trim(),
        idempotencyKey: refundKey || newRefundKey(),
      });
      showToast('Refund initiated and written to the audit log.', 'success');
      setActiveOrder(null);
      load();
    } catch (err) {
      showToast(err.message || 'Refund could not be issued.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="page-view active admin-page">
      <section className="admin-page-head">
        <div>
          <h2>Payments &amp; Refunds</h2>
          <p>
            Every order records its Razorpay payment, and every refund carries an amount,
            a reason and the admin who issued it. Rejected or cancelled paid orders appear
            as <strong>Refund pending</strong>.
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={load} disabled={loading}>
          {loading ? 'Refreshing…' : '↻ Refresh'}
        </button>
      </section>

      <section className="admin-toolbar">
        <div className="admin-filter-group">
          {FILTERS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={`admin-filter ${filter === value ? 'active' : ''}`}
              onClick={() => setFilter(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <form
          className="admin-search"
          onSubmit={(event) => {
            event.preventDefault();
            setQuery(search.trim());
          }}
        >
          <input
            className="form-input"
            type="search"
            placeholder="Search order, customer or payment id"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <button type="submit" className="btn btn-secondary btn-sm">
            Search
          </button>
        </form>
      </section>

      {error && <div className="error-banner" role="alert">{error}</div>}

      {!loading && orders.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state-icon">💳</div>
          <h3 className="empty-state-title">No payments in this view</h3>
          <p className="empty-state-desc">
            Payments appear here as soon as a customer completes Razorpay checkout.
          </p>
        </div>
      ) : (
        <div className="admin-suspension-list">
          {orders.map((order) => {
            const payment = order.payment || {};
            const refundable = remainingRefundable(payment);
            const canRefund =
              ['Paid', 'Partially Refunded', 'Refund Pending'].includes(payment.status) &&
              refundable > 0;

            return (
              <article key={order.id} className="admin-suspension-card">
                <div className="admin-suspension-head">
                  <div>
                    <span className="admin-chip order-id">Order {order.id}</span>
                    <h3>{order.restaurantName || 'Restaurant'}</h3>
                    <p className="admin-muted">
                      {order.customerName || 'Customer'} · {formatWhen(order.createdAt)}
                    </p>
                  </div>
                  <span className="admin-chip">{payment.status || 'Unknown'}</span>
                </div>

                <dl className="admin-suspension-facts">
                  <div>
                    <dt>Order status</dt>
                    <dd>{order.orderStatus || '—'}</dd>
                  </div>
                  <div>
                    <dt>Order total</dt>
                    <dd>₹{rupees(order.pricing?.total)}</dd>
                  </div>
                  <div>
                    <dt>Paid amount</dt>
                    <dd>₹{rupees(payment.amount)}</dd>
                  </div>
                  <div>
                    <dt>Still refundable</dt>
                    <dd>₹{rupees(refundable)}</dd>
                  </div>
                  <div>
                    <dt>Razorpay payment</dt>
                    <dd>{payment.razorpayPaymentId || 'Not captured'}</dd>
                  </div>
                  <div>
                    <dt>Payment method</dt>
                    <dd className="admin-capitalize">{payment.method || '—'}</dd>
                  </div>
                </dl>

                {Array.isArray(payment.refunds) && payment.refunds.length > 0 && (
                  <ul className="admin-timeline compact">
                    {payment.refunds.map((refund) => (
                      <li key={refund.id}>
                        <span className="admin-timeline-dot" aria-hidden="true" />
                        <div>
                          <strong>₹{rupees(refund.amount)} · {refund.status}</strong>
                          <span className="admin-timeline-when">
                            {refund.reason} — {refund.createdByName || refund.createdBy || 'admin'},{' '}
                            {formatWhen(refund.createdAt)}
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}

                {canRefund && (
                  <div className="admin-form-actions">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => openRefund(order)}
                    >
                      Issue refund
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {activeOrder && (
        <div
          ref={refundDialogRef}
          className="modal-backdrop active"
          role="dialog"
          aria-modal="true"
          aria-label="Issue refund"
          onClick={(event) => {
            if (event.target === event.currentTarget && !submitting) setActiveOrder(null);
          }}
        >
          <div className="modal-card admin-modal-card">
            <div className="modal-header">
              <h3 className="modal-title">Refund order {activeOrder.id}</h3>
              <button
                type="button"
                className="modal-close"
                aria-label="Close refund dialog"
                onClick={() => setActiveOrder(null)}
                disabled={submitting}
              >
                ✕
              </button>
            </div>
            <form onSubmit={submitRefund} style={{ padding: '1.25rem 1.5rem' }}>
              <p className="admin-muted" style={{ marginTop: 0 }}>
                Refundable now: ₹{rupees(remainingRefundable(activeOrder.payment))} of ₹
                {rupees(activeOrder.payment?.amount)} paid.
              </p>
              <div className="form-group">
                <label className="form-label" htmlFor="refund-amount">
                  Amount (₹)
                </label>
                <input
                  id="refund-amount"
                  ref={refundAmountRef}
                  className="form-input"
                  type="number"
                  min="1"
                  step="0.01"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  required
                />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="refund-reason">
                  Reason
                </label>
                <textarea
                  id="refund-reason"
                  className="form-textarea"
                  rows={3}
                  placeholder="What was verified and why is this being refunded?"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  maxLength={500}
                  required
                />
              </div>
              <div className="admin-form-actions">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setActiveOrder(null)}
                  disabled={submitting}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting ? 'Refunding…' : 'Issue refund'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}

// Component View: Lists payment transactions, statuses, and Razorpay reference IDs.
