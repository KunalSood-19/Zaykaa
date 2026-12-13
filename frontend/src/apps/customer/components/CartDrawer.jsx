import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCart } from '../../../context/CartContext.jsx';
import { useCustomerUI } from '../CustomerUI.jsx';
import Icon from '../../../components/Icon.jsx';

export default function CartDrawer({ open, onClose }) {
  const cart = useCart();
  const { openCheckout } = useCustomerUI();
  const navigate = useNavigate();

  useEffect(() => {
    if (!open) return undefined;
    document.body.style.overflow = 'hidden';
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const hasItems = cart.groups.length > 0;
  const groupCount = cart.groups.length;

  return (
    <div
      id="cart-drawer"
      className="cart-drawer-backdrop open"
      role="dialog"
      aria-modal="true"
      aria-hidden="false"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="cart-drawer-panel">
        <div className="cart-drawer-header">
          <div>
            <h3 className="cart-header-title">Your Cart</h3>
            <span id="cart-restaurant-name" className="cart-restaurant-subtitle">
              {hasItems
                ? groupCount > 1
                  ? `${groupCount} restaurants • ${cart.itemCount} items`
                  : `from ${cart.groups[0].restaurantName}`
                : ''}
            </span>
          </div>
          <button
            id="cart-drawer-close-btn"
            className="modal-close-btn"
            type="button"
            aria-label="Close cart drawer"
            style={{ position: 'static', width: 32, height: 32 }}
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        </div>

        {!hasItems ? (
          <div
            id="cart-empty-view"
            className="state-container"
            style={{ margin: 'auto 1.5rem', display: 'flex', flexDirection: 'column', alignItems: 'center' }}
          >
            <div className="state-icon" aria-hidden="true">
              🛒
            </div>
            <h4 className="state-title" style={{ fontSize: '1.15rem' }}>
              Your Cart is Empty
            </h4>
            <p className="state-message" style={{ fontSize: '0.85rem' }}>
              Good food is always a good idea! Add dishes from one or multiple restaurants to place
              your orders together.
            </p>
            <button
              className="btn-primary"
              type="button"
              onClick={() => {
                onClose();
                navigate('/');
              }}
            >
              Explore Restaurants
            </button>
          </div>
        ) : (
          <div id="cart-content-view" style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
            <div id="cart-items-container" className="cart-items-scroll">
              {cart.groups.map((group) => (
                <div className="cart-restaurant-group" key={group.restaurantId}>
                  <div className="cart-group-header">
                    <span className="cart-group-title">{group.restaurantName}</span>
                    {groupCount > 1 && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                        <button
                          type="button"
                          className="cart-group-pay"
                          onClick={() => openCheckout(group.restaurantId)}
                        >
                          Pay ₹{group.total.toFixed(2)}
                        </button>
                        <button
                          type="button"
                          className="cart-group-remove"
                          onClick={() => cart.removeRestaurant(group.restaurantId)}
                        >
                          Remove
                        </button>
                      </div>
                    )}
                  </div>
                  {group.items.map((item) => {
                    const lineTotal =
                      (Math.round((Number(item.price) || 0) * 100) * item.quantity) / 100;
                    return (
                      <div className="cart-item-row" key={`${group.restaurantId}-${item.itemId}`}>
                        <div className="cart-item-info">
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                            <span className={`veg-icon ${item.isVeg ? 'veg' : 'non-veg'}`} style={{ marginBottom: 0 }} />
                            <span className="cart-item-name">{item.name}</span>
                          </div>
                          <span className="cart-item-price">₹{item.price} each</span>
                        </div>
                        <div className="cart-stepper">
                          <button
                            className="stepper-btn"
                            type="button"
                            aria-label="Decrease quantity"
                            onClick={() => cart.updateQuantity(item.itemId, -1, group.restaurantId)}
                          >
                            −
                          </button>
                          <span className="stepper-count">{item.quantity}</span>
                          <button
                            className="stepper-btn"
                            type="button"
                            aria-label="Increase quantity"
                            onClick={() => cart.updateQuantity(item.itemId, 1, group.restaurantId)}
                          >
                            +
                          </button>
                        </div>
                        <div className="cart-item-total">₹{lineTotal.toFixed(2)}</div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>

            <div className="bill-breakdown-card">
              <div
                style={{
                  fontSize: '0.75rem',
                  fontWeight: 800,
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                  color: 'var(--color-text-main)',
                  marginBottom: '0.25rem',
                }}
              >
                Bill Details {groupCount > 1 ? `(${groupCount} orders)` : ''}
              </div>
              <div className="bill-row">
                <span>Item Total (Subtotal)</span>
                <span id="cart-subtotal">₹{cart.subtotal.toFixed(2)}</span>
              </div>
              <div className="bill-row">
                <span>
                  Delivery Fee {groupCount > 1 ? `(₹40 × ${groupCount} kitchens)` : '(Flat Rate CE-1)'}
                </span>
                <span id="cart-delivery-fee">₹{cart.deliveryFee.toFixed(2)}</span>
              </div>
              <div className="bill-row">
                <span>Government Taxes (5% GST)</span>
                <span id="cart-tax">₹{cart.tax.toFixed(2)}</span>
              </div>
              <div className="bill-row total">
                <span>To Pay</span>
                <span id="cart-total" style={{ color: 'var(--color-primary)' }}>
                  ₹{cart.total.toFixed(2)}
                </span>
              </div>
            </div>

            <div className="cart-drawer-footer">
              <button
                id="cart-checkout-btn"
                className="btn-primary"
                type="button"
                style={{ width: '100%', padding: '0.85rem', fontSize: '1rem', justifyContent: 'center' }}
                onClick={() => openCheckout(null)}
              >
                {groupCount > 1
                  ? `Pay ${groupCount} Separate Orders • ₹${cart.total.toFixed(2)}`
                  : `Proceed to Checkout • ₹${cart.total.toFixed(2)}`}
              </button>
              <button
                type="button"
                style={{
                  fontSize: 'var(--font-size-xs)',
                  color: 'var(--color-text-muted)',
                  textAlign: 'center',
                  padding: '0.3rem',
                  textDecoration: 'underline',
                }}
                onClick={cart.clearCart}
              >
                Clear Cart
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// Component: Slide-over cart drawer displaying line items, quantity controls, and totals.
