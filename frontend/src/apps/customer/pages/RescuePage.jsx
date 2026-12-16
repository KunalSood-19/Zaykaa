import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../../context/AuthContext.jsx';
import { useCustomerUI } from '../CustomerUI.jsx';
import Icon from '../../../components/Icon.jsx';
import { api } from '../../../lib/api.js';
import { formatPaise } from '../../../lib/format.js';
import { buildPaymentCallbackUrl, openRazorpayCheckout } from '../../../lib/razorpay.js';
import { getPaymentBrowserWarning } from '../../../lib/paymentBrowser.js';

function minutesLeft(expiresAt) {
  if (!expiresAt) return 0;
  return Math.max(0, Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 60000));
}

function itemLine(offer) {
  return (offer.items || [])
    .map((item) => `${item.quantity}x ${item.name}`)
    .join(' · ');
}

export default function RescuePage() {
  const { isAuthenticated, user } = useAuth();
  const { openAuth } = useCustomerUI();
  const [offers, setOffers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [workingId, setWorkingId] = useState(null);
  const [pendingPayment, setPendingPayment] = useState(null);
  const [reservation, setReservation] = useState(null);
  const [tick, setTick] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getRescueOffers({ limit: 50 });
      setOffers(Array.isArray(data?.offers) ? data.offers : []);
      setError('');
    } catch (err) {
      setError(err.message || 'Unable to load rescue meals right now.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const timer = window.setInterval(() => setTick((value) => value + 1), 30000);
    return () => window.clearInterval(timer);
  }, []);

  const liveOffers = useMemo(
    () => offers.filter((offer) => minutesLeft(offer.expiresAt) > 0),
    // tick keeps the countdowns fresh without refetching
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [offers, tick]
  );

  const totals = liveOffers.reduce(
    (acc, offer) => ({
      savings: acc.savings + Number(offer.savings || 0),
      meals: acc.meals + (offer.items || []).reduce((sum, item) => sum + Number(item.quantity || 0), 0),
    }),
    { savings: 0, meals: 0 }
  );

  async function payReservation(orderId, offerId) {
    const config = await api.getPaymentConfig();
    if (!config?.configured) {
      throw new Error('Online payments are not configured right now. Your meal is held for 10 minutes.');
    }
    const browserWarning = getPaymentBrowserWarning?.();
    if (browserWarning) throw new Error(browserWarning);

    const intent = await api.createPaymentIntent(orderId);
    const callback = await openRazorpayCheckout({
      keyId: intent.keyId || config.keyId,
      razorpayOrderId: intent.razorpayOrderId,
      amount: intent.amount,
      currency: intent.currency || 'INR',
      description: `Zaykaa Rescue • ${offerId}`,
      prefill: {
        name: user?.name || '',
        email: user?.email || '',
        contact: user?.phone || '',
      },
      notes: { orderId, rescueOfferId: offerId },
      callbackUrl: buildPaymentCallbackUrl(orderId),
    });
    await api.verifyPayment(orderId, callback);
    return api.confirmRescuePayment(offerId);
  }

  async function reserveAndPay(offer) {
    if (!isAuthenticated) {
      openAuth('login');
      return;
    }
    setWorkingId(offer.id);
    setError('');
    try {
      const created = await api.reserveRescueOffer(offer.id);
      setPendingPayment({
        offerId: offer.id,
        orderId: created.order.id,
        restaurantName: offer.restaurantName,
        amount: offer.rescuePrice,
      });
      const confirmed = await payReservation(created.order.id, offer.id);
      setReservation({ ...confirmed, restaurantName: offer.restaurantName, restaurantAddress: offer.restaurantAddress });
      setPendingPayment(null);
      setOffers((rows) => rows.filter((row) => row.id !== offer.id));
    } catch (err) {
      setError(
        `${err.message || 'Payment did not complete.'} Your meal is held for 10 minutes — use "Complete payment" below.`
      );
    } finally {
      setWorkingId(null);
    }
  }

  async function finishPendingPayment() {
    if (!pendingPayment) return;
    setWorkingId(pendingPayment.offerId);
    setError('');
    try {
      const confirmed = await payReservation(pendingPayment.orderId, pendingPayment.offerId);
      setReservation({ ...confirmed, restaurantName: pendingPayment.restaurantName });
      setOffers((rows) => rows.filter((row) => row.id !== pendingPayment.offerId));
      setPendingPayment(null);
    } catch (err) {
      setError(`${err.message || 'Payment did not complete.'} Try again while the hold lasts.`);
    } finally {
      setWorkingId(null);
    }
  }

  return (
    <div className="content-view active-view" id="view-rescue">
      <section className="section-top-row">
        <div>
          <h1 className="section-heading">Zaykaa Rescue</h1>
          <p className="orders-page-sub">
            Meals cancelled after cooking, confirmed fresh by the kitchen, at 30-40% off for pickup.
            Rescue one instead of letting it go to waste.
          </p>
        </div>
        <button type="button" className="btn-outline" onClick={load} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </section>

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '1.25rem',
          marginTop: '1rem',
          padding: '0.9rem 1.1rem',
          border: '1px solid var(--color-border)',
          borderRadius: 'var(--radius-lg)',
          background: 'var(--color-surface-hover)',
          fontSize: '0.85rem',
        }}
      >
        <span>🍲 <strong>{totals.meals}</strong> portions live</span>
        <span>💰 <strong>{formatPaise(totals.savings)}</strong> off original prices</span>
        <span>🏃 Pickup only · 30-minute window</span>
      </div>

      {error && (
        <div className="state-overlay error" style={{ position: 'static', marginTop: '1rem' }}>
          <span>{error}</span>
        </div>
      )}

      {pendingPayment && (
        <div
          style={{
            marginTop: '1rem',
            padding: '1rem',
            border: '1px solid var(--color-border)',
            borderRadius: 'var(--radius-lg)',
            display: 'flex',
            alignItems: 'center',
            gap: '1rem',
            flexWrap: 'wrap',
            background: 'var(--color-surface)',
          }}
        >
          <div style={{ flex: 1, minWidth: 220 }}>
            <strong>{pendingPayment.restaurantName}</strong>
            <div style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
              Reserved for you · {formatPaise(pendingPayment.amount)} · payment not completed
            </div>
          </div>
          <button
            type="button"
            className="btn-primary"
            onClick={finishPendingPayment}
            disabled={workingId === pendingPayment.offerId}
          >
            {workingId === pendingPayment.offerId ? 'Opening…' : 'Complete payment'}
          </button>
          <button type="button" className="btn-outline" onClick={() => setPendingPayment(null)}>
            Dismiss
          </button>
        </div>
      )}

      {reservation && (
        <div
          style={{
            marginTop: '1rem',
            padding: '1.25rem',
            border: '1px solid var(--color-success)',
            borderRadius: 'var(--radius-lg)',
            background: 'var(--color-success-bg)',
          }}
        >
          <strong style={{ display: 'block', marginBottom: '0.35rem' }}>Your rescue is confirmed 🎉</strong>
          <div style={{ fontSize: '0.9rem', color: 'var(--color-text-secondary)' }}>
            {reservation.restaurantName}
            {reservation.restaurantAddress
              ? ` · ${reservation.restaurantAddress.street}, ${reservation.restaurantAddress.city}`
              : ''}
          </div>
          <div
            style={{
              marginTop: '0.75rem',
              fontSize: '1.8rem',
              fontWeight: 800,
              letterSpacing: '0.2em',
              fontFamily: 'monospace',
            }}
          >
            {reservation.pickupCode}
          </div>
          <div style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
            Show this 6-digit code at the counter. Already paid online — nothing to pay at pickup.
          </div>
        </div>
      )}

      {loading && liveOffers.length === 0 && (
        <div className="state-overlay" style={{ position: 'static', marginTop: '1.5rem' }}>
          <div className="spinner" />
          <span>Finding rescued meals near you…</span>
        </div>
      )}

      {!loading && liveOffers.length === 0 && !error && (
        <div className="empty-state" style={{ marginTop: '1.5rem' }}>
          <Icon name="leaf" size={32} />
          <p>No rescue meals right now. Good news for the kitchens — and a reason to check back soon.</p>
          <button type="button" className="btn-outline" onClick={load}>
            Check again
          </button>
        </div>
      )}

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))',
          gap: '1.25rem',
          marginTop: '1.5rem',
        }}
      >
        {liveOffers.map((offer) => {
          const left = minutesLeft(offer.expiresAt);
          return (
            <article
              key={offer.id}
              style={{
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-lg)',
                background: 'var(--color-surface)',
                padding: '1.25rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.75rem',
                boxShadow: 'var(--shadow-sm)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.05rem' }}>{offer.restaurantName}</h3>
                  <div style={{ fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>
                    {offer.restaurantAddress
                      ? `${offer.restaurantAddress.street}, ${offer.restaurantAddress.city}`
                      : 'Pickup at kitchen'}
                  </div>
                </div>
                <span
                  style={{
                    alignSelf: 'flex-start',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    color: 'var(--color-success)',
                    background: 'var(--color-success-bg)',
                    padding: '3px 8px',
                    borderRadius: 999,
                    whiteSpace: 'nowrap',
                  }}
                >
                  {offer.savingsPercent}% off
                </span>
              </div>

              <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--color-text-secondary)' }}>
                {itemLine(offer)}
              </p>

              <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.6rem' }}>
                <span style={{ fontSize: '1.5rem', fontWeight: 800 }}>{formatPaise(offer.rescuePrice)}</span>
                <span style={{ textDecoration: 'line-through', color: 'var(--color-text-subtle)', fontSize: '0.85rem' }}>
                  {formatPaise(offer.originalSubtotal)}
                </span>
                <span style={{ marginLeft: 'auto', fontSize: '0.75rem', color: 'var(--color-text-secondary)' }}>
                  ⏱ {left} min left
                </span>
              </div>

              {(offer.dietaryTags || []).length > 0 && (
                <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                  {offer.dietaryTags.map((tag) => (
                    <span
                      key={tag}
                      style={{
                        fontSize: '0.7rem',
                        padding: '2px 8px',
                        borderRadius: 999,
                        border: '1px solid var(--color-border)',
                        color: 'var(--color-text-secondary)',
                        textTransform: 'capitalize',
                      }}
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              <button
                type="button"
                className="btn-primary"
                style={{ marginTop: 'auto' }}
                onClick={() => reserveAndPay(offer)}
                disabled={workingId === offer.id}
              >
                {workingId === offer.id
                  ? 'Opening payment…'
                  : isAuthenticated
                    ? `Rescue for ${formatPaise(offer.rescuePrice)}`
                    : 'Sign in to rescue'}
              </button>
            </article>
          );
        })}
      </div>
    </div>
  );
}

// Component View: Guest-browsable rescue marketplace with pickup checkout.
