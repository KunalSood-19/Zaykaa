import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../../context/AuthContext.jsx';
import { api } from '../../../lib/api.js';
import { formatDateTime, formatPaise } from '../../../lib/format.js';
import { showToast } from '../../../lib/toast.js';

const STATUS_COPY = {
  pending: 'Confirm the food is packed and still fresh',
  available: 'Live for rescuers',
  reserved: 'Reserved and paid — expect a pickup',
  sold: 'Rescued',
  expired: 'Expired',
  withdrawn: 'Withdrawn',
};

function statusTone(status) {
  if (status === 'sold') return 'var(--color-success)';
  if (status === 'available') return 'var(--color-primary)';
  if (status === 'reserved') return 'var(--color-warning, #B45309)';
  return 'var(--color-text-subtle)';
}

export default function RestaurantRescuePage() {
  const { isAuthenticated } = useAuth();
  const [queue, setQueue] = useState({ settings: null, offers: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [busySettings, setBusySettings] = useState(false);
  const [codes, setCodes] = useState({});

  const load = useCallback(async () => {
    if (!isAuthenticated) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await api.getMyRescueQueue();
      setQueue({
        settings: data?.settings || null,
        offers: Array.isArray(data?.offers) ? data.offers : [],
      });
      setError('');
    } catch (err) {
      setError(err.message || 'Unable to load the rescue queue.');
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    load();
  }, [load]);

  const grouped = useMemo(() => {
    const groups = { pending: [], available: [], reserved: [], done: [] };
    for (const offer of queue.offers) {
      if (['sold', 'expired', 'withdrawn'].includes(offer.status)) groups.done.push(offer);
      else if (groups[offer.status]) groups[offer.status].push(offer);
    }
    return groups;
  }, [queue.offers]);

  async function saveSettings(patch) {
    setBusySettings(true);
    try {
      const settings = await api.updateMyRescueSettings(patch);
      setQueue((current) => ({ ...current, settings }));
      showToast('Rescue settings saved');
    } catch (err) {
      showToast(err.message || 'Could not save rescue settings', 'error');
    } finally {
      setBusySettings(false);
    }
  }

  async function runAction(offer, action) {
    setBusyId(offer.id);
    try {
      if (action === 'confirm') await api.confirmRescueListing(offer.id);
      if (action === 'withdraw') await api.withdrawRescueOffer(offer.id);
      await load();
      showToast(action === 'confirm' ? 'Meal listed for 30 minutes' : 'Offer withdrawn');
    } catch (err) {
      showToast(err.message || 'Action failed', 'error');
    } finally {
      setBusyId(null);
    }
  }

  async function collect(offer) {
    const code = (codes[offer.id] || '').trim();
    if (!/^\d{6}$/.test(code)) {
      showToast('Enter the 6-digit pickup code from the customer', 'error');
      return;
    }
    setBusyId(offer.id);
    try {
      await api.collectRescueOffer(offer.id, code);
      setCodes((current) => ({ ...current, [offer.id]: '' }));
      await load();
      showToast('Rescue meal handed over');
    } catch (err) {
      showToast(err.message || 'Pickup code did not match', 'error');
    } finally {
      setBusyId(null);
    }
  }

  const settings = queue.settings;

  return (
    <div className="content-view active-view" id="view-restaurant-rescue">
      <section className="section-top-row">
        <div>
          <h1 className="section-heading">Rescue Queue</h1>
          <p className="orders-page-sub">
            Cancelled meals that were already cooking. Confirm they are fresh, list them at a
            discount, and hand them over with the customer&apos;s pickup code.
          </p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={load} disabled={loading}>
          {loading ? 'Refreshing…' : 'Refresh queue'}
        </button>
      </section>

      {error && (
        <div className="state-overlay error" style={{ position: 'static', marginTop: '1rem' }}>
          <span>{error}</span>
        </div>
      )}

      <div
        style={{
          marginTop: '1rem',
          padding: '1.1rem 1.25rem',
          border: '1px solid var(--color-border)',
          borderRadius: 'var(--radius-lg)',
          background: 'var(--color-surface)',
          display: 'flex',
          gap: '1.5rem',
          flexWrap: 'wrap',
          alignItems: 'center',
        }}
      >
        <div style={{ minWidth: 220 }}>
          <strong style={{ display: 'block', marginBottom: '0.25rem' }}>Rescue participation</strong>
          <span style={{ fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
            {!settings
              ? 'Loading rescue settings…'
              : settings.enabled
                ? 'Offers are created for prepared cancellations.'
                : 'Offers are paused for your kitchen.'}
          </span>
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <input
            type="checkbox"
            checked={settings?.enabled !== false}
            disabled={busySettings || !settings}
            onChange={(event) => saveSettings({ enabled: event.target.checked })}
          />
          Enabled
        </label>
        <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <span style={{ fontSize: '0.85rem' }}>Rescue price</span>
          <select
            className="form-input"
            style={{ width: 110, padding: '0.35rem 0.5rem' }}
            value={settings?.discountPercent ?? 65}
            disabled={busySettings || !settings}
            onChange={(event) => saveSettings({ discountPercent: Number(event.target.value) })}
          >
            <option value={60}>60%</option>
            <option value={65}>65%</option>
            <option value={70}>70%</option>
          </select>
          <span style={{ fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>
            of the original food value
          </span>
        </label>
      </div>

      {loading && queue.offers.length === 0 && (
        <div className="state-overlay" style={{ position: 'static', marginTop: '1.5rem' }}>
          <div className="spinner" />
          <span>Loading the rescue queue…</span>
        </div>
      )}

      {!loading && queue.offers.length === 0 && !error && (
        <div className="empty-state" style={{ marginTop: '1.5rem' }}>
          <span style={{ fontSize: '2rem' }} aria-hidden="true">🍲</span>
          <p>Nothing to rescue right now. When a customer cancels during cooking, the meal lands here.</p>
        </div>
      )}

      {[
        ['pending', 'Needs your confirmation'],
        ['available', 'Live for rescuers'],
        ['reserved', 'Pickups expected'],
        ['done', 'History'],
      ].map(([key, label]) =>
        grouped[key].length === 0 ? null : (
          <section key={key} style={{ marginTop: '1.75rem' }}>
            <h2 className="section-heading" style={{ fontSize: 'var(--font-size-md)' }}>
              {label}
            </h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem', marginTop: '0.75rem' }}>
              {grouped[key].map((offer) => (
                <article
                  key={offer.id}
                  style={{
                    border: '1px solid var(--color-border)',
                    borderRadius: 'var(--radius-lg)',
                    background: 'var(--color-surface)',
                    padding: '1rem 1.25rem',
                    display: 'flex',
                    gap: '1rem',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                  }}
                >
                  <div style={{ flex: 1, minWidth: 240 }}>
                    <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', flexWrap: 'wrap' }}>
                      <strong>{formatPaise(offer.rescuePrice)}</strong>
                      <span style={{ fontSize: '0.8rem', color: 'var(--color-text-subtle)', textDecoration: 'line-through' }}>
                        {formatPaise(offer.originalSubtotal)}
                      </span>
                      <span
                        style={{
                          fontSize: '0.72rem',
                          fontWeight: 700,
                          color: statusTone(offer.status),
                          textTransform: 'uppercase',
                          letterSpacing: '0.04em',
                        }}
                      >
                        {offer.status}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.85rem', color: 'var(--color-text-secondary)', marginTop: '0.2rem' }}>
                      {(offer.items || []).map((item) => `${item.quantity}x ${item.name}`).join(' · ')}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: 'var(--color-text-subtle)', marginTop: '0.2rem' }}>
                      {STATUS_COPY[offer.status] || ''}
                      {offer.status === 'available' && offer.expiresAt
                        ? ` · ends ${formatDateTime(offer.expiresAt)}`
                        : ''}
                      {offer.status === 'sold' && offer.bonusAmount
                        ? ` · ₹${(offer.bonusAmount / 100).toFixed(2)} bonus paid to the customer`
                        : ''}
                    </div>
                  </div>

                  {offer.status === 'pending' && (
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={busyId === offer.id}
                        onClick={() => runAction(offer, 'confirm')}
                      >
                        Food is fresh — list it
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={busyId === offer.id}
                        onClick={() => runAction(offer, 'withdraw')}
                      >
                        Discard
                      </button>
                    </div>
                  )}

                  {offer.status === 'available' && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={busyId === offer.id}
                      onClick={() => runAction(offer, 'withdraw')}
                    >
                      Withdraw
                    </button>
                  )}

                  {offer.status === 'reserved' && (
                    <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '0.78rem', color: 'var(--color-text-secondary)' }}>
                        Code <strong style={{ letterSpacing: '0.15em' }}>{offer.pickupCode}</strong>
                      </span>
                      <input
                        className="form-input"
                        style={{ width: 120, padding: '0.4rem 0.6rem' }}
                        placeholder="Customer code"
                        inputMode="numeric"
                        maxLength={6}
                        value={codes[offer.id] || ''}
                        onChange={(event) =>
                          setCodes((current) => ({
                            ...current,
                            [offer.id]: event.target.value.replace(/\D/g, '').slice(0, 6),
                          }))
                        }
                        aria-label={`Pickup code for rescue ${offer.id}`}
                      />
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={busyId === offer.id}
                        onClick={() => collect(offer)}
                      >
                        Hand over
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
          </section>
        )
      )}
    </div>
  );
}

// Component View: Kitchen rescue queue with freshness confirmation and pickup codes.
