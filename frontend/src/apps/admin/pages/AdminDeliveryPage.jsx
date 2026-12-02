import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../lib/api.js';
import { showToast } from '../../../lib/toast.js';
import LiveMap from '../../../components/LiveMap.jsx';
import { formatPaiseAsRupees, formatWhen } from '../adminHelpers.js';

function clock(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

const UNASSIGNED_STATUSES = ['Accepted', 'Preparing', 'Ready for Pickup'];

export default function AdminDeliveryPage() {
  const [board, setBoard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [assignOrder, setAssignOrder] = useState(null);
  const [suggestions, setSuggestions] = useState(null);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [selectedPartner, setSelectedPartner] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const response = await api.getAdminDeliveryBoard();
      setBoard(response.data || null);
      setError('');
    } catch (err) {
      if (!silent) setError(err.message || 'Could not load the delivery board.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const timer = window.setInterval(() => {
      if (!document.hidden) load(true);
    }, 15000);
    return () => window.clearInterval(timer);
  }, [load]);

  const openAssign = async (order) => {
    setAssignOrder(order);
    setSuggestions(null);
    setSelectedPartner('');
    setReason('');
    setSuggestionsLoading(true);
    try {
      const response = await api.getAdminDeliverySuggestions(order.id);
      setSuggestions(response.data || null);
      const firstEligible = (response.data?.suggestions || []).find((row) => row.eligible);
      if (firstEligible) setSelectedPartner(firstEligible.partnerId);
    } catch (err) {
      showToast(err.message || 'Could not rank couriers for this order.', 'error');
      setAssignOrder(null);
    } finally {
      setSuggestionsLoading(false);
    }
  };

  const submitAssignment = async (event) => {
    event.preventDefault();
    if (!assignOrder || !selectedPartner) {
      showToast('Choose an available courier first.', 'error');
      return;
    }
    if (reason.trim().length < 5) {
      showToast('Give a dispatch reason (at least 5 characters).', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await api.assignAdminDelivery(assignOrder.id, selectedPartner, reason.trim());
      showToast('Courier assigned and written to the audit log.', 'success');
      setAssignOrder(null);
      await load(true);
    } catch (err) {
      showToast(err.message || 'Could not assign this courier.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const counts = board?.counts || {};
  const orders = board?.orders || [];
  const couriers = board?.couriers || [];

  return (
    <main className="page-view active admin-page">
      <section className="admin-page-head">
        <div>
          <h2>Delivery Dispatch</h2>
          <p>
            Every in-flight order with its live ETA and courier load. Unassigned orders can be
            assigned manually; every assignment records the admin and a reason.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => load()}
          disabled={loading}
        >
          {loading ? 'Refreshing…' : '↻ Refresh'}
        </button>
      </section>

      <section className="dispatch-stat-grid">
        {[
          ['Active orders', counts.active ?? 0, '🚚'],
          ['Unassigned', counts.unassigned ?? 0, '⏳'],
          ['Delayed', counts.delayed ?? 0, '⚠️'],
          ['Free couriers', counts.availableCouriers ?? 0, '🛵'],
          ['Busy couriers', counts.busyCouriers ?? 0, '📦'],
          ['Offline couriers', counts.offlineCouriers ?? 0, '💤'],
        ].map(([label, value, icon]) => (
          <div className="dispatch-stat-card" key={label}>
            <span className="dispatch-stat-icon">{icon}</span>
            <span className="dispatch-stat-value">{value}</span>
            <span className="dispatch-stat-label">{label}</span>
          </div>
        ))}
      </section>

      {error && (
        <div className="error-banner" role="alert">
          {error}
        </div>
      )}

      <section className="admin-panel">
        <div className="admin-panel-head">
          <h3>In-flight orders</h3>
          {board?.generatedAt && (
            <span className="admin-muted">Updated {clock(board.generatedAt)}</span>
          )}
        </div>

        {!loading && orders.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-icon">🛵</div>
            <h3 className="empty-state-title">No orders in flight</h3>
            <p className="empty-state-desc">
              Accepted, preparing and en-route orders appear here automatically.
            </p>
          </div>
        ) : (
          <div className="admin-suspension-list">
            {orders.map((order) => (
              <article key={order.id} className="admin-suspension-card">
                <div className="admin-suspension-head">
                  <div>
                    <span className="admin-chip order-id">Order {order.id}</span>
                    <h3>{order.restaurantName || 'Restaurant'}</h3>
                    <p className="admin-muted">
                      {order.customerName || 'Customer'} · {formatWhen(order.createdAt)}
                    </p>
                  </div>
                  <div className="dispatch-badges">
                    <span className="admin-chip">{order.status}</span>
                    {order.estimate?.delayed && (
                      <span className="admin-chip is-danger">Delayed</span>
                    )}
                    {!order.assigned && <span className="admin-chip is-warn">Unassigned</span>}
                  </div>
                </div>

                <dl className="admin-suspension-facts">
                  <div>
                    <dt>Courier</dt>
                    <dd>{order.courierName || 'Not assigned'}</dd>
                  </div>
                  <div>
                    <dt>Vehicle</dt>
                    <dd>{order.courierVehicle || '—'}</dd>
                  </div>
                  <div>
                    <dt>Promised by</dt>
                    <dd>{clock(order.estimate?.promisedAt) || '—'}</dd>
                  </div>
                  <div>
                    <dt>ETA now</dt>
                    <dd>{clock(order.estimate?.etaAt) || '—'}</dd>
                  </div>
                  <div>
                    <dt>Remaining</dt>
                    <dd>
                      {Number.isFinite(order.estimate?.remainingMinutes)
                        ? `${order.estimate.remainingMinutes} min`
                        : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt>Order value</dt>
                    <dd>{formatPaiseAsRupees(order.total)}</dd>
                  </div>
                </dl>

                {order.assigned ? (
                  <p className="admin-muted">
                    {order.courierLocationUpdatedAt
                      ? `Courier location updated ${formatWhen(order.courierLocationUpdatedAt)}`
                      : 'Courier has not shared a live location yet.'}
                  </p>
                ) : (
                  <div className="admin-form-actions">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={!UNASSIGNED_STATUSES.includes(order.status)}
                      onClick={() => openAssign(order)}
                    >
                      Assign courier
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="admin-panel">
        <div className="admin-panel-head">
          <h3>Fleet</h3>
          <span className="admin-muted">{couriers.length} couriers</span>
        </div>
        <div className="dispatch-courier-grid">
          {couriers.map((courier) => (
            <article className="dispatch-courier-card" key={courier.id}>
              <div className="dispatch-courier-head">
                <strong>{courier.name}</strong>
                <span
                  className={`admin-chip ${
                    courier.activeOrderId
                      ? 'is-warn'
                      : courier.isAvailable
                        ? 'is-success'
                        : ''
                  }`}
                >
                  {courier.activeOrderId
                    ? 'Busy'
                    : courier.isAvailable
                      ? 'Available'
                      : 'Offline'}
                </span>
              </div>
              <div className="admin-muted">
                {courier.vehicleType || 'Vehicle not set'} · {courier.totalDeliveries} deliveries
                {courier.ratingCount > 0 ? ` · ★ ${Number(courier.rating).toFixed(1)}` : ''}
              </div>
              <div className="admin-muted">
                {courier.locationUpdatedAt
                  ? `Location updated ${clock(courier.locationUpdatedAt)}`
                  : 'No live location shared'}
              </div>
            </article>
          ))}
        </div>
      </section>

      {assignOrder && (
        <div
          className="modal-backdrop active"
          role="dialog"
          aria-modal="true"
          aria-label="Assign delivery partner"
          onClick={(event) => {
            if (event.target === event.currentTarget && !submitting) setAssignOrder(null);
          }}
        >
          <div className="modal-card admin-modal-card dispatch-assign-modal">
            <div className="modal-header">
              <h3 className="modal-title">Assign order {assignOrder.id}</h3>
              <button
                type="button"
                className="modal-close"
                aria-label="Close assignment dialog"
                onClick={() => setAssignOrder(null)}
                disabled={submitting}
              >
                ✕
              </button>
            </div>
            <form onSubmit={submitAssignment} style={{ padding: '1.25rem 1.5rem' }}>
              <LiveMap
                points={[
                  assignOrder.restaurantLocation
                    ? {
                        ...assignOrder.restaurantLocation,
                        kind: 'restaurant',
                        label: assignOrder.restaurantName || 'Restaurant',
                      }
                    : null,
                  assignOrder.deliveryAddress?.location
                    ? {
                        ...assignOrder.deliveryAddress.location,
                        kind: 'customer',
                        label: 'Delivery address',
                      }
                    : null,
                ].filter(Boolean)}
                height={190}
                caption="Pickup and drop-off"
              />

              <p className="admin-muted" style={{ marginTop: '0.9rem' }}>
                Ranked by proximity, readiness and current load. Ineligible couriers stay listed
                with the reason.
              </p>

              {suggestionsLoading ? (
                <p className="admin-muted">Ranking couriers…</p>
              ) : (
                <div className="dispatch-suggestion-list">
                  {(suggestions?.suggestions || []).map((row) => (
                    <label
                      key={row.partnerId}
                      className={`dispatch-suggestion${row.eligible ? '' : ' is-disabled'}`}
                    >
                      <input
                        type="radio"
                        name="dispatch-partner"
                        value={row.partnerId}
                        checked={selectedPartner === row.partnerId}
                        disabled={!row.eligible}
                        onChange={() => setSelectedPartner(row.partnerId)}
                      />
                      <span className="dispatch-suggestion-body">
                        <span className="dispatch-suggestion-name">
                          {row.name}
                          {row.eligible && <span className="dispatch-score">{row.score}</span>}
                        </span>
                        <span className="admin-muted">
                          {row.vehicleType || 'Vehicle not set'} · {row.totalDeliveries} deliveries
                          {Number.isFinite(row.distanceKm) ? ` · ${row.distanceKm} km away` : ''}
                          {Number.isFinite(row.etaMinutes) ? ` · ~${row.etaMinutes} min` : ''}
                        </span>
                        {!row.eligible && (
                          <span className="dispatch-reason">{(row.reasons || []).join(', ')}</span>
                        )}
                      </span>
                    </label>
                  ))}
                  {!suggestionsLoading && (suggestions?.suggestions || []).length === 0 && (
                    <p className="admin-muted">No couriers are registered yet.</p>
                  )}
                </div>
              )}

              <div className="form-group" style={{ marginTop: '1rem' }}>
                <label className="form-label" htmlFor="dispatch-reason">
                  Dispatch reason
                </label>
                <textarea
                  id="dispatch-reason"
                  className="form-textarea"
                  rows={3}
                  placeholder="Why is this courier being assigned manually?"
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
                  onClick={() => setAssignOrder(null)}
                  disabled={submitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={submitting || !selectedPartner}
                >
                  {submitting ? 'Assigning…' : 'Assign courier'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
