import { useEffect, useRef, useState } from 'react';
import { api } from '../../../lib/api.js';
import Icon from '../../../components/Icon.jsx';
import LiveMap from '../../../components/LiveMap.jsx';
import { useDialogA11y } from '../../../lib/useDialogA11y.js';
import { formatDateTime, formatPaise, getStatusBadgeClass } from '../../../lib/format.js';

const steps = [
  { key: 'placed', label: 'Order Placed', desc: 'Received & sent to kitchen' },
  { key: 'accepted', label: 'Confirmed', desc: 'Restaurant confirmed' },
  { key: 'preparing', label: 'Cooking', desc: 'Prepared with fresh ingredients' },
  { key: 'ready for pickup', label: 'Food Packed', desc: 'Waiting for pickup' },
  { key: 'picked up', label: 'Picked Up', desc: 'Courier collected your food' },
  { key: 'out for delivery', label: 'En Route', desc: 'Delivery partner on the way' },
  { key: 'delivered', label: 'Delivered', desc: 'Enjoy your cravings!' },
];

const STEP_COPY = {
  Placed: { label: 'Order Placed', desc: 'Received & sent to kitchen' },
  Accepted: { label: 'Confirmed', desc: 'Restaurant confirmed' },
  Preparing: { label: 'Cooking', desc: 'Prepared with fresh ingredients' },
  'Ready for Pickup': { label: 'Food Packed', desc: 'Waiting for pickup' },
  'Picked Up': { label: 'Picked Up', desc: 'Courier collected your food' },
  'Out for Delivery': { label: 'En Route', desc: 'Delivery partner on the way' },
  Delivered: { label: 'Delivered', desc: 'Enjoy your cravings!' },
};

function formatClock(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function isTerminal(status) {
  return ['delivered', 'cancelled', 'rejected'].includes(String(status || '').toLowerCase());
}

function activeIndex(status) {
  const value = String(status || '').toLowerCase().trim();
  if (value === 'accepted') return 1;
  if (value === 'preparing') return 2;
  if (value === 'ready for pickup') return 3;
  if (value === 'picked up' || value === 'out for delivery') return 4;
  if (value === 'delivered') return 5;
  return 0;
}

export default function OrderDetailsModal({ orderId, onClose, onRate }) {
  const [order, setOrder] = useState(null);
  const [tracking, setTracking] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [refundChoice, setRefundChoice] = useState('credits');
  const [cancelResult, setCancelResult] = useState(null);
  const [cancelling, setCancelling] = useState(false);
  const dialogRef = useRef(null);
  const cancelDialogRef = useRef(null);
  const cancelReasonRef = useRef(null);

  // Only one dialog may own the keyboard at a time. While the confirmation is
  // open, Escape and the focus trap belong to it, not to the order sheet.
  useDialogA11y({
    active: Boolean(orderId) && !cancelOpen,
    onClose,
    containerRef: dialogRef,
  });
  useDialogA11y({
    active: cancelOpen,
    onClose: () => {
      if (!cancelling) setCancelOpen(false);
    },
    containerRef: cancelDialogRef,
    initialFocusRef: cancelReasonRef,
  });

  useEffect(() => {
    if (!orderId) return undefined;
    let cancelled = false;
    let timer;

    const load = async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const [response, trackingResponse] = await Promise.all([
          api.getOrderById(orderId),
          api.getOrderTracking(orderId).catch(() => null),
        ]);
        if (cancelled) return;
        setOrder(response.data);
        setTracking(trackingResponse?.data || null);
        setError(null);
        if (!isTerminal(response.data?.status)) {
          timer = window.setTimeout(() => load(true), 5000);
        }
      } catch (err) {
        if (!cancelled && !silent) setError(err);
      } finally {
        if (!cancelled && !silent) setLoading(false);
      }
    };

    document.body.style.overflow = 'hidden';
    load();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      document.body.style.overflow = '';
    };
  }, [orderId, onClose]);

  if (!orderId) return null;

  const status = order?.status || 'Placed';
  const cancellableStatuses = ['Placed', 'Accepted', 'Preparing', 'Ready for Pickup'];
  const canCancel = cancellableStatuses.includes(status);
  const isPaid = ['Paid', 'Partially Refunded'].includes(order?.payment?.status);
  const refundPercent = status === 'Placed' ? 100 : 50;
  const refundRupees = (Number(order?.pricing?.subtotal || 0) * refundPercent) / 100;
  const currentStep = activeIndex(status);
  const timelineSteps = tracking?.timeline?.length
    ? tracking.timeline
    : steps.map((step, index) => ({
        key: step.key,
        label: step.label,
        state:
          index < currentStep ? 'completed' : index === currentStep ? 'current' : 'upcoming',
        at: null,
      }));

  const cancel = async () => {
    setCancelling(true);
    try {
      const response = await api.cancelOrder(
        orderId,
        reason.trim() || 'Cancelled by customer',
        refundChoice
      );
      setOrder(response.data);
      setCancelResult(response.data?.cancellation || null);
    } catch (err) {
      setError(err);
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div
      id="order-details-modal"
      ref={dialogRef}
      className="modal-backdrop open"
      role="dialog"
      aria-modal="true"
      aria-hidden="false"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal-card order-details-modal-card">
        <div className="modal-header">
          <div className="order-details-title-group">
            <div className="order-id-badge-row">
              <h3 className="details-order-id">{order?.id || 'Order Details'}</h3>
              <span className={`status-badge ${getStatusBadgeClass(status)}`}>{status}</span>
            </div>
            <span className="details-order-date">
              {order?.timestamps?.createdAt
                ? `Placed ${formatDateTime(order.timestamps.createdAt)}`
                : 'Loading order...'}
            </span>
          </div>
          <button className="modal-close-btn" type="button" aria-label="Close order details" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>

        <div className="details-action-toolbar">
          <div className="details-toolbar-left">
            <button
              className="btn-details-action"
              type="button"
              onClick={async () => {
                setLoading(true);
                try {
                  const [response, trackingResponse] = await Promise.all([
                    api.getOrderById(orderId),
                    api.getOrderTracking(orderId).catch(() => null),
                  ]);
                  setOrder(response.data);
                  setTracking(trackingResponse?.data || null);
                  setError(null);
                } catch (err) {
                  setError(err);
                } finally {
                  setLoading(false);
                }
              }}
            >
              <Icon name="refresh" size={14} />
              <span>Refresh Status</span>
            </button>
          </div>
          {status.toLowerCase() === 'delivered' && onRate && (
            <div className="details-toolbar-right">
              <button
                className="btn-details-rate"
                type="button"
                onClick={() => onRate(orderId)}
              >
                ★ Rate your order
              </button>
            </div>
          )}
          {canCancel && (
            <div className="details-toolbar-right">
              <button
                className="btn-details-cancel"
                type="button"
                onClick={() => {
                  setCancelResult(null);
                  setCancelOpen(true);
                }}
              >
                Cancel Order
              </button>
            </div>
          )}
        </div>

        <div className="modal-body-scroll details-body-content">
          {loading && !order && (
            <div className="state-overlay" style={{ position: 'static' }}>
              <div className="spinner" />
              <span>Retrieving order details...</span>
            </div>
          )}

          {error && !order && (
            <div className="state-overlay error" style={{ position: 'static' }}>
              <span style={{ fontSize: '2rem' }}>⚠️</span>
              <span>{error.message || 'Unable to load order.'}</span>
            </div>
          )}

          {order && (
            <>
              <div className="details-section">
                <h4 className="details-section-heading">Live Order Status</h4>
                {['cancelled', 'rejected'].includes(status.toLowerCase()) ? (
                  <div className={`terminal-alert-box ${status.toLowerCase() === 'cancelled' ? 'alert-cancelled' : 'alert-rejected'}`}>
                    <div className="terminal-alert-icon">{status.toLowerCase() === 'cancelled' ? '🛑' : '❌'}</div>
                    <div>
                      <h4 className="terminal-alert-title">
                        {status.toLowerCase() === 'cancelled'
                          ? 'Order Cancelled'
                          : 'Order Rejected by Restaurant'}
                      </h4>
                      <p className="terminal-alert-desc">
                        {order.cancellationReason ||
                          (status.toLowerCase() === 'cancelled'
                            ? 'This order was cancelled before cooking started.'
                            : 'The restaurant could not fulfill this order.')}
                      </p>
                    </div>
                  </div>
                ) : (
                  <>
                    {tracking?.estimate && (
                      <div
                        className={`tracking-eta-banner${tracking.estimate.delayed ? ' is-delayed' : ''}`}
                      >
                        <div className="tracking-eta-main">
                          <span className="tracking-eta-label">
                            {tracking.isTerminal
                              ? 'Delivered'
                              : tracking.estimate.delayed
                                ? 'Running late'
                                : 'Estimated arrival'}
                          </span>
                          <span className="tracking-eta-value">
                            {tracking.isTerminal
                              ? 'Enjoy your meal'
                              : formatClock(tracking.estimate.etaAt)}
                          </span>
                        </div>
                        {!tracking.isTerminal && (
                          <span className="tracking-eta-meta">
                            {tracking.estimate.remainingMinutes} min remaining ·{' '}
                            {tracking.estimate.distanceKm !== null
                              ? `${tracking.estimate.distanceKm} km ${
                                  tracking.estimate.distanceBasis === 'coordinates'
                                    ? 'away'
                                    : `approx. (${
                                        tracking.estimate.distanceBasis === 'pincode'
                                          ? 'pincode estimate'
                                          : tracking.estimate.distanceBasis === 'city'
                                            ? 'city estimate'
                                            : 'route estimate'
                                      })`
                                }`
                              : 'Distance unavailable'}
                          </span>
                        )}
                      </div>
                    )}
                    {tracking?.deliveryOtp && !tracking.isTerminal && (
                      <div className="delivery-otp-card">
                        <div className="delivery-otp-copy">
                          <span className="delivery-otp-label">Delivery OTP</span>
                          <p className="delivery-otp-help">
                            Share this 4-digit code with your rider only when they hand over
                            your order.
                          </p>
                        </div>
                        <div
                          className="delivery-otp-code"
                          aria-label={`Delivery OTP ${String(tracking.deliveryOtp)
                            .split('')
                            .join(' ')}`}
                        >
                          {String(tracking.deliveryOtp)
                            .split('')
                            .map((digit, index) => (
                              <span className="delivery-otp-digit" key={`${digit}-${index}`}>
                                {digit}
                              </span>
                            ))}
                        </div>
                      </div>
                    )}
                    {tracking && !tracking.isTerminal && (
                      <LiveMap
                        points={[
                          tracking.restaurant?.location
                            ? {
                                ...tracking.restaurant.location,
                                kind: 'restaurant',
                                label: tracking.restaurant.name || 'Restaurant',
                              }
                            : null,
                          tracking.courier?.currentLocation
                            ? {
                                ...tracking.courier.currentLocation,
                                kind: 'courier',
                                label: tracking.courier.name || 'Courier',
                              }
                            : null,
                          tracking.deliveryAddress?.location
                            ? {
                                ...tracking.deliveryAddress.location,
                                kind: 'customer',
                                label: 'Delivery address',
                              }
                            : null,
                        ].filter(Boolean)}
                        height={230}
                        caption={
                          tracking.courier?.locationUpdatedAt
                            ? `Courier location updated ${formatClock(tracking.courier.locationUpdatedAt)}`
                            : 'Route overview'
                        }
                      />
                    )}
                    <div className="timeline-stepper">
                      {timelineSteps.map((step, index, list) => {
                        const copy = STEP_COPY[step.key] || {
                          label: step.label || step.key,
                          desc: '',
                        };
                        const stateClass =
                          step.state === 'completed'
                            ? 'step-completed'
                            : step.state === 'current'
                              ? 'step-current'
                              : 'step-upcoming';
                        return (
                          <div className={`timeline-step ${stateClass}`} key={step.key || step.label}>
                            <div className="step-indicator">
                              <div className="step-dot">
                                {step.state === 'completed' ? '✓' : index + 1}
                              </div>
                              {index < list.length - 1 && <div className="step-line" />}
                            </div>
                            <div className="step-content">
                              <div className="step-title">{copy.label}</div>
                              <div className="step-desc">{copy.desc}</div>
                              {step.at && (
                                <div className="step-time">{formatClock(step.at)}</div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>

              <div className="details-cards-grid">
                <div className="info-card">
                  <div className="info-card-header">
                    <span className="info-card-icon">🏪</span>
                    <span className="info-card-title">Restaurant Details</span>
                  </div>
                  <div className="info-card-primary">{order.restaurantName || 'Restaurant'}</div>
                  <div className="info-card-secondary">
                    {order.restaurantAddress
                      ? `${order.restaurantAddress.street}, ${order.restaurantAddress.city}`
                      : 'Kitchen address available on request'}
                  </div>
                </div>
                <div className="info-card">
                  <div className="info-card-header">
                    <span className="info-card-icon">📍</span>
                    <span className="info-card-title">Delivery Details</span>
                  </div>
                  <div className="info-card-primary">
                    <span>{order.customerName || 'Customer'}</span>
                    {order.customerPhone && <span className="phone-badge">{order.customerPhone}</span>}
                  </div>
                  <div className="info-card-secondary">
                    {order.deliveryAddress
                      ? `${order.deliveryAddress.street}, ${order.deliveryAddress.city} - ${order.deliveryAddress.pincode}`
                      : '—'}
                  </div>
                </div>
                {tracking?.courier && (
                  <div className="info-card">
                    <div className="info-card-header">
                      <span className="info-card-icon">🛵</span>
                      <span className="info-card-title">Your Delivery Partner</span>
                    </div>
                    <div className="info-card-primary">
                      <span>{tracking.courier.name}</span>
                      {tracking.courier.ratingCount > 0 && (
                        <span className="phone-badge">
                          ★ {Number(tracking.courier.rating).toFixed(1)}
                        </span>
                      )}
                    </div>
                    <div className="info-card-secondary">
                      {tracking.courier.vehicleType || 'Delivery partner'}
                      {tracking.courier.phone ? ` · ${tracking.courier.phone}` : ''}
                    </div>
                    {tracking.courier.locationUpdatedAt && (
                      <div className="info-card-secondary">
                        Live location shared {formatClock(tracking.courier.locationUpdatedAt)}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="details-section">
                <h4 className="details-section-heading">Ordered Items</h4>
                <div className="details-items-table">
                  {(order.items || []).map((item, index) => {
                    const quantity = Number(item.quantity) || 1;
                    const price = Number(item.price) || 0;
                    return (
                      <div className="order-detail-item-row" key={`${item.itemId || item.name}-${index}`}>
                        <div className="detail-item-info">
                          <span className="detail-item-qty">{quantity}x</span>
                          <span className="detail-item-name">{item.name || 'Dish'}</span>
                        </div>
                        <div className="detail-item-pricing">
                          <span className="detail-item-unit">₹{price.toFixed(2)} each</span>
                          <span className="detail-item-total">₹{(price * quantity).toFixed(2)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="details-section">
                <h4 className="details-section-heading">Bill Breakdown</h4>
                <div className="details-bill-card">
                  <div className="bill-row">
                    <span>Items Subtotal</span>
                    <span>₹{Number(order.pricing?.subtotal || 0).toFixed(2)}</span>
                  </div>
                  <div className="bill-row">
                    <span>Delivery Fee (Flat Rate CE-1)</span>
                    <span>₹{Number(order.pricing?.deliveryFee || 0).toFixed(2)}</span>
                  </div>
                  <div className="bill-row">
                    <span>Government Taxes (5% GST)</span>
                    <span>₹{Number(order.pricing?.tax || 0).toFixed(2)}</span>
                  </div>
                  <div className="bill-row total">
                    <span>Total Paid</span>
                    <span style={{ color: 'var(--color-primary)' }}>
                      ₹{Number(order.pricing?.total || 0).toFixed(2)}
                    </span>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        {cancelOpen && (
          <div
            id="order-cancel-confirm-modal"
            ref={cancelDialogRef}
            className="modal-backdrop open"
            role="dialog"
            aria-modal="true"
            aria-labelledby="order-cancel-confirm-title"
            style={{ position: 'absolute', inset: 0, zIndex: 3 }}
          >
            <div className="modal-card dialog-card" style={{ maxWidth: 440 }}>
              <div className="modal-header">
                <h3 className="modal-restaurant-title" id="order-cancel-confirm-title">
                  Cancel this order?
                </h3>
                <button
                  className="modal-close-btn"
                  type="button"
                  aria-label="Close cancellation dialog"
                  onClick={() => setCancelOpen(false)}
                >
                  <Icon name="close" />
                </button>
              </div>
              <div style={{ padding: '1.5rem' }}>
                {cancelResult ? (
                  <div>
                    <div className="terminal-alert-box alert-cancelled" style={{ marginBottom: '1rem' }}>
                      <strong>Order cancelled.</strong>{' '}
                      {cancelResult.refundAmount > 0
                        ? `${formatPaise(cancelResult.refundAmount)} (${cancelResult.refundPercent}% of your food value) is on its way.`
                        : 'No payment was taken, so there is nothing to refund.'}
                    </div>
                    {cancelResult.refundStatus === 'review' && (
                      <p style={{ color: 'var(--color-text-secondary)', marginBottom: '0.75rem' }}>
                        {cancelResult.refundMessage ||
                          'Our team will review this refund because of several recent cancellations.'}
                      </p>
                    )}
                    {cancelResult.refundStatus === 'pending' && (
                      <p style={{ color: 'var(--color-text-secondary)', marginBottom: '0.75rem' }}>
                        {cancelResult.refundMessage ||
                          'The refund could not complete automatically. Support will finish it for you.'}
                      </p>
                    )}
                    {cancelResult.refundAmount > 0 &&
                      ['credited', 'processed', 'partially_refunded'].includes(cancelResult.refundStatus) && (
                        <p style={{ color: 'var(--color-text-secondary)', marginBottom: '0.75rem' }}>
                          {cancelResult.refundChoice === 'credits'
                            ? 'Added instantly to your Zaykaa Credits.'
                            : 'Sent back to your original payment method. Banks usually take 5-7 days.'}
                        </p>
                      )}
                    {cancelResult.rescueEligible && (
                      <p style={{ color: 'var(--color-text-secondary)', marginBottom: '0.75rem' }}>
                        Your kitchen was already preparing this meal, so it has been offered to a
                        rescuer at a discount. If someone rescues it, you earn an extra 10% in
                        credits (up to ₹100).
                      </p>
                    )}
                    <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '1.25rem' }}>
                      <button className="btn-primary" type="button" onClick={() => setCancelOpen(false)}>
                        Done
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <p style={{ color: 'var(--color-text-secondary)' }}>
                      {status === 'Placed'
                        ? 'Nothing has been cooked yet, so your full food value comes back. Delivery and GST are not refunded.'
                        : 'The kitchen has already started cooking. You get half of your food value back, and the meal is offered to a rescuer instead of being wasted.'}
                    </p>
                    <div
                      style={{
                        marginTop: '0.9rem',
                        padding: '0.9rem 1rem',
                        border: '1px solid var(--color-border)',
                        borderRadius: 'var(--radius-md)',
                        background: 'var(--color-surface-hover)',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                        <span>You get back</span>
                        <span>{isPaid ? formatPaise(Math.round(refundRupees * 100)) : '₹0.00'}</span>
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--color-text-subtle)', marginTop: 4 }}>
                        {refundPercent}% of the food value · delivery and GST are not refunded
                      </div>
                    </div>

                    {isPaid && (
                      <fieldset style={{ border: 0, padding: 0, margin: '1rem 0 0' }}>
                        <legend style={{ fontSize: '0.8rem', fontWeight: 700, marginBottom: '0.5rem' }}>
                          Send the refund to
                        </legend>
                        <label style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginBottom: '0.5rem' }}>
                          <input
                            type="radio"
                            name="refund-choice"
                            value="credits"
                            checked={refundChoice === 'credits'}
                            onChange={() => setRefundChoice('credits')}
                          />
                          <span>
                            <strong>Zaykaa Credits</strong> — instant, spend on any order
                          </span>
                        </label>
                        <label style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                          <input
                            type="radio"
                            name="refund-choice"
                            value="source"
                            checked={refundChoice === 'source'}
                            onChange={() => setRefundChoice('source')}
                          />
                          <span>
                            <strong>Original payment</strong> — bank or UPI, 5-7 days
                          </span>
                        </label>
                      </fieldset>
                    )}

                    <input
                      ref={cancelReasonRef}
                      className="form-input"
                      style={{ marginTop: '1rem' }}
                      placeholder="Reason (optional)"
                      aria-label="Cancellation reason"
                      value={reason}
                      onChange={(event) => setReason(event.target.value)}
                    />
                    <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end', marginTop: '1.25rem' }}>
                      <button className="btn-outline" type="button" onClick={() => setCancelOpen(false)}>
                        Keep Order
                      </button>
                      <button className="btn-primary" type="button" disabled={cancelling} onClick={cancel}>
                        {cancelling ? 'Cancelling...' : 'Confirm Cancellation'}
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// End of OrderDetailsModal.jsx
