import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { showToast } from '../../lib/toast.js';

const RestaurantWorkspaceContext = createContext(null);

export function RestaurantWorkspaceProvider({ children }) {
  const { isAuthenticated, role, logout } = useAuth();
  const navigate = useNavigate();
  const [restaurant, setRestaurant] = useState(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [orders, setOrders] = useState([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const ordersInFlight = useRef(false);
  const requestSeq = useRef(0);

  const authorized = isAuthenticated && role === 'restaurant';

  const loadProfile = useCallback(async () => {
    if (!authorized) return null;
    try {
      const profile = await api.getMyRestaurant();
      setRestaurant(profile);
      setProfileLoaded(true);
      return profile;
    } catch (err) {
      if (err.status === 404) {
        setRestaurant(null);
        setProfileLoaded(true);
        return null;
      }
      setProfileLoaded(true);
      showToast(err.message || 'Failed to load restaurant profile', 'error');
      return null;
    }
  }, [authorized]);

  const loadOrders = useCallback(
    async ({ quiet = false } = {}) => {
      if (!authorized || !restaurant?.id) return [];
      if (ordersInFlight.current) return [];
      ordersInFlight.current = true;
      const seq = ++requestSeq.current;
      if (!quiet) setOrdersLoading(true);
      try {
        const rows = await api.getRestaurantOrders(restaurant.id);
        if (seq !== requestSeq.current) return [];
        const list = Array.isArray(rows) ? rows : [];
        setOrders(list);
        setOrdersError(null);
        return list;
      } catch (err) {
        if (seq === requestSeq.current) {
          setOrdersError(err);
          if (!quiet) showToast(err.message || 'Failed to load orders', 'error');
        }
        return [];
      } finally {
        if (seq === requestSeq.current) {
          ordersInFlight.current = false;
          setOrdersLoading(false);
        }
      }
    },
    [authorized, restaurant]
  );

  const refreshAll = useCallback(
    async ({ announce = false } = {}) => {
      setRefreshing(true);
      try {
        const profile = await loadProfile();
        if (profile?.id) await loadOrders({ quiet: true });
        if (announce) showToast('Live data refreshed', 'info');
      } finally {
        setRefreshing(false);
      }
    },
    [loadProfile, loadOrders]
  );

  // Initial profile load.
  useEffect(() => {
    if (!authorized) {
      setRestaurant(null);
      setOrders([]);
      setProfileLoaded(false);
      return;
    }
    setProfileLoaded(false);
    loadProfile();
  }, [authorized, loadProfile]);

  // Load the order queue once a restaurant exists.
  useEffect(() => {
    if (!authorized || !restaurant?.id) return;
    loadOrders({ quiet: false });
  }, [authorized, restaurant?.id, loadOrders]);

  // Poll the queue every 15 seconds while the tab is visible.
  useEffect(() => {
    if (!authorized || !restaurant?.id) return undefined;
    const timer = window.setInterval(() => {
      if (!document.hidden) loadOrders({ quiet: true });
    }, 15000);
    return () => window.clearInterval(timer);
  }, [authorized, restaurant?.id, loadOrders]);

  // Send owners without a restaurant to onboarding.
  useEffect(() => {
    if (authorized && profileLoaded && restaurant === null) {
      navigate('/profile', { replace: true });
    }
  }, [authorized, profileLoaded, restaurant, navigate]);

  // A session expiry from the API client should return the owner to sign-in.
  useEffect(() => {
    const onExpired = () => {
      requestSeq.current += 1;
      setRestaurant(null);
      setOrders([]);
    };
    window.addEventListener('zaykaa:session-expired', onExpired);
    return () => window.removeEventListener('zaykaa:session-expired', onExpired);
  }, []);

  const value = useMemo(
    () => ({
      authorized,
      restaurant,
      setRestaurant,
      profileLoaded,
      orders,
      setOrders,
      ordersLoading,
      ordersError,
      refreshing,
      loadProfile,
      loadOrders,
      refreshAll,
      logout,
    }),
    [
      authorized,
      restaurant,
      profileLoaded,
      orders,
      ordersLoading,
      ordersError,
      refreshing,
      loadProfile,
      loadOrders,
      refreshAll,
      logout,
    ]
  );

  return (
    <RestaurantWorkspaceContext.Provider value={value}>
      {children}
    </RestaurantWorkspaceContext.Provider>
  );
}

export function useRestaurantWorkspace() {
  const context = useContext(RestaurantWorkspaceContext);
  if (!context) {
    throw new Error('useRestaurantWorkspace must be used inside RestaurantWorkspaceProvider');
  }
  return context;
}

// End of RestaurantWorkspace.jsx
