import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../../context/AuthContext.jsx';
import { useCustomerUI } from '../CustomerUI.jsx';
import Icon from '../../../components/Icon.jsx';
import { api } from '../../../lib/api.js';
import { formatDateTime, formatPaise } from '../../../lib/format.js';

const REASON_LABELS = {
  cancellation_refund: 'Cancellation refund',
  rescue_bonus: 'Rescue bonus',
  checkout_redemption: 'Used at checkout',
  admin_adjustment: 'Adjustment',
};

function reasonLabel(reason) {
  return REASON_LABELS[reason] || 'Zaykaa Credits';
}

export default function WalletPage() {
  const { isAuthenticated, user } = useAuth();
  const { openAuth } = useCustomerUI();
  const [wallet, setWallet] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!isAuthenticated) {
      setWallet(null);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const data = await api.getWallet({ limit: 50 });
      setWallet(data || { balance: 0, transactions: [] });
    } catch (err) {
      setError(err.message || 'Unable to load your credits right now.');
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    load();
  }, [load]);

  const balance = Number(wallet?.balance) || 0;
  const transactions = Array.isArray(wallet?.transactions) ? wallet.transactions : [];

  return (
    <div className="content-view active-view" id="view-wallet">
      <section className="section-top-row">
        <div>
          <h1 className="section-heading">Wallet &amp; Credits</h1>
          <p className="orders-page-sub">
            Cancellation refunds, rescue bonuses and credits you spend at checkout.
          </p>
        </div>
        {isAuthenticated && (
          <button
            type="button"
            className="btn-outline"
            onClick={load}
            disabled={loading}
          >
            {loading ? 'Refreshing…' : 'Refresh'}
          </button>
        )}
      </section>

      {!isAuthenticated ? (
        <div className="empty-state" style={{ marginTop: '1.5rem' }}>
          <Icon name="wallet" size={32} />
          <p>Sign in to see your Zaykaa Credits and their history.</p>
          <button type="button" className="btn-primary" onClick={() => openAuth('login')}>
            Sign in
          </button>
        </div>
      ) : (
        <div
          className="wallet-dashboard-grid"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
            gap: '1.5rem',
            marginTop: '1.5rem',
          }}
        >
          <div
            className="wallet-balance-card"
            style={{
              background: 'linear-gradient(135deg, #1C1917 0%, #2A241C 100%)',
              color: '#FFFEFA',
              padding: '1.75rem',
              borderRadius: 'var(--radius-lg)',
              border: '1px solid #8D5E14',
              boxShadow: 'var(--shadow-md)',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '1rem',
              }}
            >
              <span
                style={{
                  fontSize: 'var(--font-size-xs)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.1em',
                  color: '#D4A24C',
                  fontWeight: 700,
                }}
              >
                Zaykaa Credits
              </span>
              <span style={{ fontSize: '1.5rem' }} aria-hidden="true">
                ✨
              </span>
            </div>
            <div
              style={{
                fontSize: '2.5rem',
                fontWeight: 800,
                color: '#FFFEFA',
                marginBottom: '0.5rem',
              }}
            >
              {formatPaise(balance)}
            </div>
            <p style={{ fontSize: 'var(--font-size-xs)', color: '#C5BAA8', marginBottom: '1rem' }}>
              Credits never expire. Use them at checkout to pay part or all of an order.
            </p>
            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
              <a className="btn-primary" href="/customer/browse" style={{ padding: '0.5rem 1rem', fontSize: '0.85rem' }}>
                Order with credits
              </a>
              <a
                className="btn-outline"
                href="/customer/rescue"
                style={{ padding: '0.5rem 1rem', fontSize: '0.85rem', borderColor: '#797366', color: '#FFFEFA' }}
              >
                Rescue a meal
              </a>
            </div>
          </div>

          <div
            className="wallet-card"
            style={{
              background: 'var(--color-surface)',
              padding: '1.75rem',
              borderRadius: 'var(--radius-lg)',
              border: '1px solid var(--color-border)',
              boxShadow: 'var(--shadow-sm)',
            }}
          >
            <h3 style={{ fontSize: 'var(--font-size-md)', fontWeight: 700, marginBottom: '0.75rem' }}>
              How credits arrive
            </h3>
            <ul
              style={{
                margin: 0,
                paddingLeft: '1.1rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.6rem',
                fontSize: '0.88rem',
                color: 'var(--color-text-muted)',
                lineHeight: 1.5,
              }}
            >
              <li>Cancel before the kitchen accepts — the full food value comes back.</li>
              <li>Cancel while cooking — half the food value returns, instantly as credits if you choose.</li>
              <li>If your cancelled meal is rescued by someone else, you earn an extra 10% (up to ₹100).</li>
              <li>Refunds sent to your bank or UPI appear in the original payment, not here.</li>
            </ul>
            <p style={{ fontSize: '0.78rem', color: 'var(--color-text-subtle)', marginTop: '1rem' }}>
              Signed in as {user?.name || user?.email || 'customer'}.
            </p>
          </div>
        </div>
      )}

      {isAuthenticated && (
        <section style={{ marginTop: '2rem' }}>
          <h2 className="section-heading" style={{ fontSize: 'var(--font-size-lg)' }}>
            Credit history
          </h2>
          {error && (
            <div className="state-overlay error" style={{ position: 'static', marginTop: '1rem' }}>
              <span>{error}</span>
            </div>
          )}
          {loading && !wallet && (
            <div className="state-overlay" style={{ position: 'static', marginTop: '1rem' }}>
              <div className="spinner" />
              <span>Loading credits…</span>
            </div>
          )}
          {!loading && !error && transactions.length === 0 && wallet && (
            <p className="orders-page-sub" style={{ marginTop: '0.75rem' }}>
              No credit movements yet. Your first refund or rescue bonus will show up here.
            </p>
          )}
          {transactions.length > 0 && (
            <ul
              style={{
                listStyle: 'none',
                margin: '0.75rem 0 0',
                padding: 0,
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-lg)',
                overflow: 'hidden',
              }}
            >
              {transactions.map((txn) => {
                const credit = txn.direction === 'credit';
                return (
                  <li
                    key={txn.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.9rem',
                      padding: '0.9rem 1.1rem',
                      borderBottom: '1px solid var(--color-border)',
                      background: 'var(--color-surface)',
                    }}
                  >
                    <span
                      aria-hidden="true"
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: '50%',
                        display: 'grid',
                        placeItems: 'center',
                        background: credit ? 'var(--color-success-bg)' : 'var(--color-surface-hover)',
                        color: credit ? 'var(--color-success)' : 'var(--color-text-muted)',
                        fontWeight: 800,
                      }}
                    >
                      {credit ? '+' : '−'}
                    </span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{reasonLabel(txn.reason)}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>
                        {formatDateTime(txn.createdAt)}
                        {txn.orderId ? ` • ${txn.orderId}` : ''}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div
                        style={{
                          fontWeight: 700,
                          color: credit ? 'var(--color-success)' : 'var(--color-text)',
                        }}
                      >
                        {credit ? '+' : '−'}
                        {formatPaise(txn.amount)}
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--color-text-subtle)' }}>
                        Balance {formatPaise(txn.balanceAfter)}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

// Component View: Live Zaykaa Credits balance and an auditable movement history.
