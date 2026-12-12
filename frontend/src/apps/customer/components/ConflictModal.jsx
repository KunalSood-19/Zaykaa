import Icon from '../../../components/Icon.jsx';

export default function ConflictModal({ conflict, onCancel, onConfirm }) {
  if (!conflict) return null;

  return (
    <div
      id="cart-conflict-modal"
      className="modal-backdrop open"
      role="dialog"
      aria-modal="true"
      aria-hidden="false"
      onClick={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div className="modal-card dialog-card" style={{ maxWidth: 460 }}>
        <div className="modal-header">
          <h3 className="modal-restaurant-title">Replace Cart Items?</h3>
          <button className="modal-close-btn" type="button" aria-label="Close dialog" onClick={onCancel}>
            <Icon name="close" />
          </button>
        </div>
        <div className="modal-body-scroll" style={{ padding: '1.5rem' }}>
          <p style={{ color: 'var(--color-text-secondary)', lineHeight: 1.6 }}>
            Your cart already contains items from "{conflict.currentRestaurant}". Would you like to
            discard them to add items from "{conflict.newRestaurant}"?
          </p>
          <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1.5rem', justifyContent: 'flex-end' }}>
            <button type="button" className="btn-outline" onClick={onCancel}>
              Keep Existing Cart
            </button>
            <button type="button" className="btn-primary" onClick={onConfirm}>
              Discard &amp; Add
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// End of ConflictModal.jsx
