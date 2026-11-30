import { useEffect, useRef, useState } from 'react';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import { useCart } from '../../../context/CartContext.jsx';
import Icon from '../../../components/Icon.jsx';

export default function CheckoutModal({ open, onClose, onPlaced }) {
  const cart = useCart();
  const { isAuthenticated } = useAuth();
  const [street, setStreet] = useState('');
  const [city, setCity] = useState('Ludhiana');
  const [pincode, setPincode] = useState('141002');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const errorRef = useRef(null);

  useEffect(() => {
    if (error && errorRef.current) {
      errorRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [error]);

  useEffect(() => {
    if (!open) return undefined;
    document.body.style.overflow = 'hidden';
    setError('');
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
      if (event.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', onKey);
    };
  }, [open, isAuthenticated, submitting, onClose]);

  if (!open) return null;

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
    try {
      const response = await api.createOrder({
        restaurantId: cart.restaurantId,
        items: cart.items.map((item) => ({ itemId: item.itemId, quantity: item.quantity })),
        deliveryAddress: {
          street: street.trim(),
          city: city.trim(),
          pincode: pincode.trim(),
        },
      });
      if (!response?.success || !response.data) {
        throw new Error(response?.error?.message || 'Failed to place order.');
      }
      cart.clearCart();
      onPlaced(response.data);
    } catch (err) {
      setError(err.message || 'Unable to create order. Please try again.');
    } finally {
      setSubmitting(false);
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
        if (event.target === event.currentTarget && !submitting) onClose();
      }}
    >
      <div className="modal-card checkout-modal-card">
        <div className="modal-header">
          <h3 className="modal-restaurant-title">Complete Your Order</h3>
          <button className="modal-close-btn" type="button" aria-label="Close checkout" onClick={onClose}>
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
                {cart.restaurantName || 'Restaurant'}
              </h4>
              <span style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)' }}>
                {cart.itemCount} {cart.itemCount === 1 ? 'item' : 'items'}
              </span>
            </div>
            <div>
              {cart.items.map((item) => {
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
                ₹{cart.total.toFixed(2)}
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
              <span style={{ fontSize: '1.25rem' }}>💵</span>
              <div>
                <div style={{ fontSize: 'var(--font-size-sm)', fontWeight: 700 }}>
                  Pay on Delivery (Cash / UPI)
                </div>
                <div style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-text-muted)' }}>
                  No online card required for Phase CE-1. Pay safely at your door.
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
                  {submitting
                    ? 'Placing Order...'
                    : `Confirm & Place Order • ₹${cart.total.toFixed(2)}`}
                </span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
