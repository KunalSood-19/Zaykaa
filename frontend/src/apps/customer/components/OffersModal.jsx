import Icon from '../../../components/Icon.jsx';

const offers = [
  ['WELCOME50', 'Flat ₹50 off on your first order above ₹299'],
  ['FREEDEL', 'Free delivery on orders above ₹199'],
  ['GOLDLEAF20', '20% off up to ₹100 on selected kitchens'],
];

export default function OffersModal({ open, onClose }) {
  if (!open) return null;
  return (
    <div
      id="offers-modal"
      className="modal-backdrop open"
      role="dialog"
      aria-modal="true"
      aria-hidden="false"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal-card dialog-card" style={{ maxWidth: 480 }}>
        <div className="modal-header">
          <h3 className="modal-restaurant-title">Delicious Deals &amp; Offers</h3>
          <button className="modal-close-btn" type="button" aria-label="Close offers" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>
        <div style={{ padding: '1.5rem', display: 'grid', gap: '0.85rem' }}>
          {offers.map(([code, description]) => (
            <div
              key={code}
              style={{
                border: '1px dashed var(--color-border)',
                borderRadius: 'var(--radius-md)',
                padding: '1rem',
                background: 'var(--color-surface-hover)',
              }}
            >
              <div style={{ fontWeight: 800, color: 'var(--color-primary)', letterSpacing: '0.08em' }}>
                {code}
              </div>
              <div style={{ fontSize: '0.9rem', color: 'var(--color-text-secondary)' }}>
                {description}
              </div>
            </div>
          ))}
          <p style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>
            Offers are shown for the CE-1 demo and are applied at the restaurant's discretion.
          </p>
        </div>
      </div>
    </div>
  );
}

// End of OffersModal.jsx
