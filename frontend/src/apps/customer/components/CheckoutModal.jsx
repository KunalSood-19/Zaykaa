import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../../lib/api.js';
import {
  buildPaymentCallbackUrl,
  closeActiveCheckout,
  loadRazorpayCheckout,
  openRazorpayCheckout,
} from '../../../lib/razorpay.js';
import { showToast } from '../../../lib/toast.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import { useCart } from '../../../context/CartContext.jsx';
import Icon from '../../../components/Icon.jsx';

export default function CheckoutModal({ open, onClose, onPlaced }) {
  const cart = useCart();
  const { isAuthenticated, user } = useAuth();
  const [street, setStreet] = useState('');
  const [city, setCity] = useState('Ludhiana');
  const [pincode, setPincode] = useState('141002');
  const [coords, setCoords] = useState(null);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [stage, setStage] = useState('');
  const [placedSummary, setPlacedSummary] = useState(null);
  const errorRef = useRef(null);
  const submittingRef = useRef(false);
  const onCloseRef = useRef(onClose);
  submittingRef.current = submitting;
  onCloseRef.current = onClose;

  const requestClose = useCallback(() => {
    // If a payment sheet is mid-open, tear it down so it cannot outlive the
    // dialog. The order (if already created) stays saved and payable later.
    closeActiveCheckout();
    if (submittingRef.current) {
      showToast('Order saved. You can complete payment from My Orders.', 'info');
    }
    onCloseRef.current();
  }, []);

  useEffect(() => {
    if (error && errorRef.current) {
      errorRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [error]);

  useEffect(() => {
    if (!open) return undefined;
    document.body.style.overflow = 'hidden';
    setError('');
    setSubmitting(false);
    setStage('');
    // Warm the Razorpay script while the customer fills the address, so the
    // payment sheet is not stuck behind a cold CDN fetch.
    loadRazorpayCheckout().catch(() => {});
    if (isAuthenticated) {
      api
        .getCustomerProfile()
        .then((response) => {
          const addresses = response?.data?.addresses;
          if (Array.isArray(addresses) && addresses.length) {
            const address = addresses.find((row) => row.isDefault) || addresses[0];
            setStreet((current) => current || address.street || '');
            setCity((current) => current || address.city || 'Ludhiana');
            setPincode((current) => current || address.pincode || '141002');
          }
        })
        .catch(() => {
          // keep defaults
        });
    }
    const onKey = (event) => {
      if (event.key === 'Escape') requestClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', onKey);
      closeActiveCheckout();
    };
  }, [open, isAuthenticated, requestClose]);

  if (!open) return null;

  // After the order is created the cart is emptied; keep showing the snapshot
  // of the order the customer is paying for.
  const summary = cart.items.length ? cart : placedSummary || cart;

  const shareLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoError('This browser cannot share a location. Your order still works with a city-level ETA.');
      return;
    }
    setLocating(true);
    setGeoError('');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setCoords({
          latitude: Number(position.coords.latitude.toFixed(6)),
          longitude: Number(position.coords.longitude.toFixed(6)),
        });
        setLocating(false);
      },
      () => {
        setGeoError('We could not read your location. Your order still works with a city-level ETA.');
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    );
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!cart.items.length) {
      setError('Your cart is empty. Please add items to checkout.');
      return;
    }
    if (!street.trim()) {
      setError('Please enter a delivery street address.');
      return;
    }
    if (!city.trim()) {
      setError('Please enter a delivery city.');
      return;
    }
    if (!/^\d{6}$/.test(pincode.trim())) {
      setError('Please enter a valid 6-digit delivery pincode (e.g. 560100).');
      return;
    }
    if (!isAuthenticated) {
      setError('Please sign in before placing your order.');
      return;
    }

    setSubmitting(true);
    setError('');
    setStage('Creating your order…');
    let createdOrder = null;
    try {
      const response = await api.createOrder({
        restaurantId: cart.restaurantId,
        items: cart.items.map((item) => ({ itemId: item.itemId, quantity: item.quantity })),
        deliveryAddress: {
          street: street.trim(),
          city: city.trim(),
          pincode: pincode.trim(),
          ...(coords ? { location: coords } : {}),
        },
      });
      if (!response?.success || !response.data) {
        throw new Error(response?.error?.message || 'Failed to place order.');
      }
      createdOrder = response.data;

      // Keep a snapshot of what was ordered: the cart is cleared next so a
      // retry cannot create a second order, but the dialog must still show the
      // amount being paid instead of an empty ₹0.00 summary.
      setPlacedSummary({
        restaurantName: cart.restaurantName,
        itemCount: cart.itemCount,
        total: cart.total,
        items: cart.items,
      });

      // The order now exists. Clearing the cart here prevents a retry from
      // creating a second order if the payment is cancelled.
      cart.clearCart();

      setStage('Opening secure payment…');
      const config = await api.getPaymentConfig();
      if (!config?.enabled) {
        // No keys on this deployment: keep the order, but be explicit that it is
        // unpaid. This is a real state, not a simulated payment.
        showToast('Order saved as unpaid — online payments are not configured.', 'info');
        setStage('');
        onPlaced(createdOrder);
        return;
      }

      const intent = await api.createPaymentIntent(createdOrder.id);
      const callback = await openRazorpayCheckout({
        keyId: intent.keyId || config.keyId,
        razorpayOrderId: intent.razorpayOrderId,
        amount: intent.amount,
        currency: intent.currency || 'INR',
        description: `Order #${createdOrder.id}`,
        prefill: {
          name: user?.name || '',
          email: user?.email || '',
          contact: user?.phone || '',
        },
        notes: { orderId: createdOrder.id },
        callbackUrl: buildPaymentCallbackUrl(createdOrder.id),
      });

      setStage('Confirming payment…');
      const verified = await api.verifyPayment(createdOrder.id, callback);
      setStage('');
      onPlaced(verified?.order || createdOrder);
    } catch (err) {
      const savedNote = createdOrder
        ? ` Order ${createdOrder.id} is saved as unpaid — open My Orders to complete payment.`
        : '';
      setError(`${err.message || 'Unable to complete payment.'}${savedNote}`);
    } finally {
      setSubmitting(false);
      setStage('');
    }
  };

  return (
    <div
      id="checkout-modal"
      className="modal-backdrop open"
      role="dialog"
      aria-modal="true"
      aria-hidden="false"
      onClick={(event) => {
        if (event.target === event.currentTarget) requestClose();
      }}
    >
      <div className="modal-card checkout-modal-card">
        <div className="modal-header">
          <h3 className="modal-restaurant-title">Complete Your Order</h3>
          <button className="modal-close-btn" type="button" aria-label="Close checkout" onClick={requestClose}>
            <Icon name="close" />
          </button>
        </div>

        <div className="modal-body-scroll" style={{ padding: '1.5rem' }}>
          {error && (
            <div
              id="checkout-error-banner"
              className="error-banner is-sticky"
              role="alert"
              aria-live="assertive"
              ref={errorRef}
            >
              {error}
            </div>
          )}

          <div className="checkout-summary-box">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
              <h4 style={{ fontSize: 'var(--font-size-base)', fontWeight: 700 }}>
                {summary.restaurantName || 'Restaurant'}
              </h4>
              <span style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)' }}>
                {summary.itemCount} {summary.itemCount === 1 ? 'item' : 'items'}
              </span>
            </div>
            <div>
              {summary.items.map((item) => {
                const lineTotal =
                  (Math.round((Number(item.price) || 0) * 100) * item.quantity) / 100;
                return (
                  <div
                    key={item.itemId}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: 'var(--font-size-sm)',
                      marginBottom: '0.35rem',
                    }}
                  >
                    <span style={{ color: 'var(--color-text-main)', fontWeight: 500 }}>
                      {item.quantity} × {item.name}
                    </span>
                    <span style={{ fontWeight: 600 }}>₹{lineTotal.toFixed(2)}</span>
                  </div>
                );
              })}
            </div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontWeight: 800,
                fontSize: 'var(--font-size-md)',
                marginTop: '0.75rem',
                paddingTop: '0.75rem',
                borderTop: '1px dashed var(--color-border)',
              }}
            >
              <span>Authoritative Total to Pay</span>
              <span id="checkout-total-val" style={{ color: 'var(--color-primary)' }}>
                ₹{summary.total.toFixed(2)}
              </span>
            </div>
          </div>

          <form className="checkout-form" onSubmit={submit} noValidate>
            <h4
              style={{
                fontSize: 'var(--font-size-sm)',
                fontWeight: 800,
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
                color: 'var(--color-text-muted)',
                marginBottom: '0.75rem',
              }}
            >
              Delivery Address
            </h4>

            <div className="form-group">
              <label htmlFor="address-street" className="form-label">
                Street Address *
              </label>
              <input
                type="text"
                id="address-street"
                className="form-input"
                placeholder="e.g. 91, Model Town or 123 Tech Park Road"
                required
                value={street}
                onChange={(event) => setStreet(event.target.value)}
              />
            </div>

            <div className="form-grid-2">
              <div className="form-group">
                <label htmlFor="address-city" className="form-label">
                  City *
                </label>
                <input
                  type="text"
                  id="address-city"
                  className="form-input"
                  required
                  value={city}
                  onChange={(event) => setCity(event.target.value)}
                />
              </div>
              <div className="form-group">
                <label htmlFor="address-pincode" className="form-label">
                  PIN Code *
                </label>
                <input
                  type="text"
                  id="address-pincode"
                  className="form-input"
                  placeholder="6-digit PIN"
                  maxLength={6}
                  required
                  value={pincode}
                  onChange={(event) => setPincode(event.target.value)}
                />
              </div>
            </div>

            <div className="location-optin">
              <div className="location-optin-copy">
                <span className="location-optin-icon">📍</span>
                <div>
                  <div className="location-optin-title">
                    {coords ? 'Exact location shared' : 'Share your exact location (optional)'}
                  </div>
                  <div className="location-optin-desc">
                    {coords
                      ? 'We use this only to calculate a more accurate arrival time.'
                      : 'Helps us give you an accurate ETA. Your address still works without it.'}
                  </div>
                </div>
              </div>
              {coords ? (
                <button
                  type="button"
                  className="btn-outline btn-sm"
                  onClick={() => setCoords(null)}
                >
                  Remove
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-outline btn-sm"
                  onClick={shareLocation}
                  disabled={locating}
                >
                  {locating ? 'Locating…' : 'Use my location'}
                </button>
              )}
            </div>
            {geoError && <p className="form-hint location-optin-error">{geoError}</p>}

            <div
              style={{
                background: 'var(--color-surface-hover)',
                borderRadius: 'var(--radius-md)',
                padding: '0.85rem',
                marginTop: '0.5rem',
                display: 'flex',
                alignItems: 'center',
                gap: '0.75rem',
              }}
            >
              <span style={{ fontSize: '1.25rem' }}>🔒</span>
              <div>
                <div style={{ fontSize: 'var(--font-size-sm)', fontWeight: 700 }}>
                  Secure online payment via Razorpay
                </div>
                <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)' }}>
                  UPI, cards and netbanking. Payment is verified on our server before your order is
                  confirmed.
                </div>
              </div>
            </div>

            <div className="checkout-submit-dock">
              <button
                id="checkout-submit-btn"
                type="submit"
                className="btn-primary"
                style={{ width: '100%', padding: '0.85rem', fontSize: '1rem', justifyContent: 'center' }}
                disabled={submitting}
              >
                <span id="checkout-submit-text">
                  {submitting ? stage || 'Processing…' : `Pay ₹${summary.total.toFixed(2)}`}
                </span>
              </button>
              {submitting && (
                <p className="checkout-payment-hint" role="status">
                  {stage === 'Opening secure payment…'
                    ? 'Razorpay usually appears within a few seconds. If it does not, close this dialog — your order is saved and you can pay from My Orders.'
                    : 'Keep this window open while we confirm your payment.'}
                </p>
              )}
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
