import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../context/AuthContext.jsx';
import { authTabFromUrl, clearAuthDeepLink } from '../../lib/authDeepLink.js';
import RestaurantModal from './components/RestaurantModal.jsx';
import CartDrawer from './components/CartDrawer.jsx';
import CheckoutModal from './components/CheckoutModal.jsx';
import OrderConfirmationModal from './components/OrderConfirmationModal.jsx';
import ConflictModal from './components/ConflictModal.jsx';
import OrderDetailsModal from './components/OrderDetailsModal.jsx';
import ReviewModal from './components/ReviewModal.jsx';
import AuthModal from './components/AuthModal.jsx';
import OffersModal from './components/OffersModal.jsx';

const CustomerUIContext = createContext(null);

export function CustomerUIProvider({ children }) {
  const { isAuthenticated } = useAuth();
  const [restaurantId, setRestaurantId] = useState(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkoutRestaurantId, setCheckoutRestaurantId] = useState(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [authTab, setAuthTab] = useState('login');
  const [confirmationOrder, setConfirmationOrder] = useState(null);
  const [detailsOrderId, setDetailsOrderId] = useState(null);
  const [reviewOrderId, setReviewOrderId] = useState(null);
  const [conflict, setConflict] = useState(null);
  const [offersOpen, setOffersOpen] = useState(false);

  // Landing-page calls to action link to ?auth=register. Open the matching tab
  // once, then drop the flag so closing the modal does not reopen it.
  useEffect(() => {
    const tab = authTabFromUrl();
    if (!tab || isAuthenticated) return;
    setAuthTab(tab);
    setAuthOpen(true);
    clearAuthDeepLink();
  }, [isAuthenticated]);

  const value = useMemo(
    () => ({
      openRestaurant: setRestaurantId,
      openCart: () => setCartOpen(true),
      openCheckout: (targetRestaurantId = null) => {
        // Normalise ids so a numeric restaurant id still scopes the checkout to
        // one kitchen instead of silently paying every group in the cart.
        setCheckoutRestaurantId(
          targetRestaurantId === null || targetRestaurantId === undefined
            ? null
            : String(targetRestaurantId)
        );
        setCartOpen(false);
        setCheckoutOpen(true);
      },
      openAuth: (tab = 'login') => {
        setAuthTab(tab);
        setAuthOpen(true);
      },
      openConfirmation: setConfirmationOrder,
      openOrderDetails: setDetailsOrderId,
      openReviews: (orderId) => {
        setDetailsOrderId(null);
        setReviewOrderId(orderId);
      },
      openConflict: setConflict,
      openOffers: () => setOffersOpen(true),
    }),
    []
  );

  return (
    <CustomerUIContext.Provider value={value}>
      {children}
      <RestaurantModal
        restaurantId={restaurantId}
        onClose={() => setRestaurantId(null)}
        onConflict={setConflict}
      />
      <CartDrawer open={cartOpen} onClose={() => setCartOpen(false)} />
      <CheckoutModal
        open={checkoutOpen}
        targetRestaurantId={checkoutRestaurantId}
        onClose={() => {
          setCheckoutOpen(false);
          setCheckoutRestaurantId(null);
        }}
        onPlaced={(order) => {
          setConfirmationOrder(order);
          setCheckoutOpen(false);
          setCheckoutRestaurantId(null);
        }}
      />
      <OrderConfirmationModal
        order={confirmationOrder}
        onClose={() => setConfirmationOrder(null)}
        onTrack={(order) => {
          setConfirmationOrder(null);
          if (order?.id) setDetailsOrderId(order.id);
        }}
      />
      <OrderDetailsModal
        orderId={detailsOrderId}
        onClose={() => setDetailsOrderId(null)}
        onRate={(orderId) => {
          setDetailsOrderId(null);
          setReviewOrderId(orderId);
        }}
      />
      <ReviewModal
        orderId={reviewOrderId}
        onClose={() => setReviewOrderId(null)}
      />
      <ConflictModal
        conflict={conflict}
        onCancel={() => setConflict(null)}
        onConfirm={() => {
          if (conflict) {
            // CartDrawer/restaurant modal handles the confirmed addition via
            // the conflict payload callback below.
            conflict.onDiscardAndAdd?.();
          }
          setConflict(null);
        }}
      />
      <AuthModal
        open={authOpen}
        initialTab={authTab}
        onClose={() => setAuthOpen(false)}
      />
      <OffersModal open={offersOpen} onClose={() => setOffersOpen(false)} />
    </CustomerUIContext.Provider>
  );
}

export function useCustomerUI() {
  const context = useContext(CustomerUIContext);
  if (!context) throw new Error('useCustomerUI must be used inside CustomerUIProvider');
  return context;
}
