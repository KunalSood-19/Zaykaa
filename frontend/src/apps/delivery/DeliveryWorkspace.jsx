import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { showToast } from '../../lib/toast.js';

const DeliveryWorkspaceContext = createContext(null);

export function DeliveryWorkspaceProvider({ children }) {
  const { isAuthenticated, role, logout } = useAuth();
  const navigate = useNavigate();
  const [partner, setPartner] = useState(null);
  const [profileLoaded, setProfileLoaded] = useState(false);
  const [dashboard, setDashboard] = useState(null);
  const [availableOrders, setAvailableOrders] = useState([]);
  const [activeOrder, setActiveOrder] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const fetching = useRef(false);
  const requestSeq = useRef(0);

  const authorized = isAuthenticated && role === 'delivery';

  const loadProfile = useCallback(async () => {
    if (!authorized) return null;
    try {
      const profile = await api.getPartnerProfile();
      setPartner(profile);
      setProfileLoaded(true);
      return profile;
    } catch (err) {
      if (err.status === 404) {
        setPartner(null);
        setProfileLoaded(true);
        return null;
      }
      setProfileLoaded(true);
      showToast(err.message || 'Failed to load delivery partner profile', 'error');
      return null;
    }
  }, [authorized]);

  const refreshAll = useCallback(
    async ({ announce = false } = {}) => {
      if (!authorized || fetching.current) return;
      fetching.current = true;
      const seq = ++requestSeq.current;
      setLoading(true);
      try {
        const [dashboardData, active, available, historyRows] = await Promise.all([
          api.getPartnerDashboard().catch(() => null),
          api.getPartnerActiveOrder().catch(() => null),
          api.getPartnerAvailableOrders().catch(() => []),
          api.getPartnerHistory().catch(() => []),
        ]);
        if (seq !== requestSeq.current || !authorized) return;

        setDashboard(dashboardData);
        if (dashboardData?.partner) setPartner(dashboardData.partner);
        setActiveOrder(active || null);
        setAvailableOrders(Array.isArray(available) ? available : []);
        setHistory(Array.isArray(historyRows) ? historyRows : []);
        setError(null);
        if (announce) showToast('Dashboard refreshed with latest orders', 'info');
      } catch (err) {
        if (seq === requestSeq.current) {
          setError(err);
          if (announce) showToast(err.message || 'Failed to refresh dashboard', 'error');
        }
      } finally {
        // Clear the lock even when a newer mutation invalidated this response.
        fetching.current = false;
        if (seq === requestSeq.current) setLoading(false);
      }
    },
    [authorized]
  );

  // Initial profile load.
  useEffect(() => {
    if (!authorized) {
      setPartner(null);
      setProfileLoaded(false);
      setDashboard(null);
      setAvailableOrders([]);
      setActiveOrder(null);
      setHistory([]);
      return;
    }
    setProfileLoaded(false);
    loadProfile().then((profile) => {
      if (profile) refreshAll();
    });
  }, [authorized, loadProfile, refreshAll]);

  // Poll every 15 seconds while visible.
  useEffect(() => {
    if (!authorized || !partner) return undefined;
    const timer = window.setInterval(() => {
      if (!document.hidden) refreshAll();
    }, 15000);
    return () => window.clearInterval(timer);
  }, [authorized, partner, refreshAll]);

  // Send couriers without a profile to onboarding.
  useEffect(() => {
    if (authorized && profileLoaded && partner === null) {
      navigate('/profile', { replace: true });
    }
  }, [authorized, profileLoaded, partner, navigate]);

  useEffect(() => {
    const onExpired = () => {
      requestSeq.current += 1;
      setPartner(null);
      setActiveOrder(null);
      setAvailableOrders([]);
      setHistory([]);
    };
    window.addEventListener('zaykaa:session-expired', onExpired);
    return () => window.removeEventListener('zaykaa:session-expired', onExpired);
  }, []);

  const updateAvailability = useCallback(
    async (nextAvailable) => {
      if (partner?.activeOrderId && nextAvailable) {
        showToast('Cannot go online while an active delivery is in progress', 'error');
        return partner;
      }
      try {
        const updated = await api.setPartnerAvailability(nextAvailable);
        setPartner(updated);
        showToast(`Duty status: ${nextAvailable ? 'Online' : 'Offline'}`, 'info');
        return updated;
      } catch (err) {
        showToast(err.message || 'Failed to update availability', 'error');
        throw err;
      }
    },
    [partner]
  );

  /**
   * Asks the browser for the courier's current position and stores it so
   * dispatch can rank nearby pickups. Resolves to the updated partner.
   */
  const shareLocation = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      throw new Error('This browser cannot share a location');
    }
    const position = await new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: true,
        timeout: 8000,
        maximumAge: 30000,
      });
    });
    const updated = await api.updatePartnerLocation(
      position.coords.latitude,
      position.coords.longitude
    );
    setPartner((current) => ({ ...(current || {}), ...updated }));
    return updated;
  }, []);

  const claimOrder = useCallback(async (orderId) => {
    const accepted = await api.acceptPartnerOrder(orderId);
    requestSeq.current += 1;
    setActiveOrder(accepted);
    setAvailableOrders((current) => current.filter((order) => order.id !== orderId));
    setPartner((current) =>
      current ? { ...current, activeOrderId: accepted.id, isAvailable: false } : current
    );
    return accepted;
  }, []);

  const updateActiveOrder = useCallback((nextOrder) => {
    // Invalidate any poll that started before this mutation so stale data
    // cannot replace the newer lifecycle state.
    requestSeq.current += 1;
    setActiveOrder((current) => (current ? { ...current, ...nextOrder } : current));
  }, []);

  const finishDelivery = useCallback(async () => {
    requestSeq.current += 1;
    setActiveOrder(null);
    setPartner((current) => (current ? { ...current, activeOrderId: null } : current));
    await loadProfile();
    await refreshAll();
  }, [loadProfile, refreshAll]);

  const value = useMemo(
    () => ({
      authorized,
      partner,
      setPartner,
      profileLoaded,
      dashboard,
      availableOrders,
      setAvailableOrders,
      activeOrder,
      setActiveOrder,
      history,
      setHistory,
      loading,
      error,
      loadProfile,
      refreshAll,
      updateAvailability,
      shareLocation,
      claimOrder,
      updateActiveOrder,
      finishDelivery,
      logout,
    }),
    [
      authorized,
      partner,
      profileLoaded,
      dashboard,
      availableOrders,
      activeOrder,
      history,
      loading,
      error,
      loadProfile,
      refreshAll,
      updateAvailability,
      shareLocation,
      claimOrder,
      updateActiveOrder,
      finishDelivery,
      logout,
    ]
  );

  return <DeliveryWorkspaceContext.Provider value={value}>{children}</DeliveryWorkspaceContext.Provider>;
}

export function useDeliveryWorkspace() {
  const context = useContext(DeliveryWorkspaceContext);
  if (!context) {
    throw new Error('useDeliveryWorkspace must be used inside DeliveryWorkspaceProvider');
  }
  return context;
}

// End of DeliveryWorkspace.jsx
