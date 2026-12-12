export default function WalletPage() {
  return (
    <div className="content-view active-view" id="view-wallet">
      <section className="section-top-row">
        <div>
          <h1 className="section-heading">Wallet &amp; Payments</h1>
          <p className="orders-page-sub">
            Manage your Zaykaa Credits, payment preferences, and cashback history.
          </p>
        </div>
      </section>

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
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
            <span
              style={{
                fontSize: 'var(--font-size-xs)',
                textTransform: 'uppercase',
                letterSpacing: '0.1em',
                color: '#D4A24C',
                fontWeight: 700,
              }}
            >
              Zaykaa Cash Balance
            </span>
            <span style={{ fontSize: '1.5rem' }}>✨</span>
          </div>
          <div style={{ fontSize: '2.5rem', fontWeight: 800, color: '#FFFEFA', marginBottom: '0.5rem' }}>
            ₹350.00
          </div>
          <p style={{ fontSize: 'var(--font-size-xs)', color: '#C5BAA8', marginBottom: '1.25rem' }}>
            Includes ₹150 joining reward and ₹200 promo cashback credits.
          </p>
          <div style={{ display: 'flex', gap: '0.75rem' }}>
            <button type="button" className="btn-primary" style={{ padding: '0.5rem 1rem', fontSize: '0.85rem' }}>
              Add Funds
            </button>
            <button
              type="button"
              className="btn-outline"
              style={{ padding: '0.5rem 1rem', fontSize: '0.85rem', borderColor: '#797366', color: '#FFFEFA' }}
            >
              View Vouchers
            </button>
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
            Payment Methods
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.75rem',
                padding: '0.75rem',
                border: '1px solid var(--color-border)',
                borderRadius: 'var(--radius-md)',
                background: 'var(--color-surface-hover)',
              }}
            >
              <span style={{ fontSize: '1.25rem' }}>💵</span>
              <div>
                <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>Pay on Delivery (Cash / UPI)</div>
                <div style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
                  Default option for Phase CE-1
                </div>
              </div>
              <span
                style={{
                  marginLeft: 'auto',
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  color: 'var(--color-success)',
                  background: 'var(--color-success-bg)',
                  padding: '2px 8px',
                  borderRadius: 4,
                }}
              >
                ACTIVE
              </span>
            </div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.75rem',
                padding: '0.75rem',
                border: '1px dashed var(--color-border)',
                borderRadius: 'var(--radius-md)',
              }}
            >
              <span style={{ fontSize: '1.25rem' }}>💳</span>
              <div>
                <div style={{ fontWeight: 600, fontSize: '0.9rem', color: 'var(--color-text-muted)' }}>
                  Credit / Debit Cards
                </div>
                <div style={{ fontSize: '0.75rem', color: 'var(--color-text-subtle)' }}>
                  Direct gateway integration coming soon
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// Component View: Digital wallet management showing balance in paise and mock top-up triggers.

// End of WalletPage.jsx
