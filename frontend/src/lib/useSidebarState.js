import { useCallback, useEffect, useState } from 'react';

export const SIDEBAR_STORAGE_KEY = 'zaykaa_sidebar_collapsed';
export const MOBILE_BREAKPOINT = '(max-width: 900px)';

function readCollapsedPreference() {
  try {
    return localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function sidebarToggleLabel({ isMobile, open }) {
  if (isMobile) return open ? 'Hide navigation menu' : 'Open navigation menu';
  return open ? 'Hide navigation sidebar' : 'Show navigation sidebar';
}

/**
 * Shared sidebar behaviour for all portals.
 *
 * Desktop keeps a persisted collapsed/unfolded preference; mobile uses a
 * temporary drawer that closes whenever the route changes.
 */
export default function useSidebarState() {
  const [collapsed, setCollapsed] = useState(readCollapsedPreference);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(MOBILE_BREAKPOINT).matches
  );

  useEffect(() => {
    const query = window.matchMedia(MOBILE_BREAKPOINT);
    const onChange = (event) => setIsMobile(event.matches);
    query.addEventListener?.('change', onChange);
    return () => query.removeEventListener?.('change', onChange);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? '1' : '0');
    } catch {
      // storage can be unavailable
    }
  }, [collapsed]);

  const toggle = useCallback(() => {
    if (isMobile) {
      setMobileOpen((open) => !open);
    } else {
      setCollapsed((current) => !current);
    }
  }, [isMobile]);

  const closeMobile = useCallback(() => setMobileOpen(false), []);

  const open = isMobile ? mobileOpen : !collapsed;

  return {
    collapsed,
    mobileOpen,
    isMobile,
    open,
    toggle,
    closeMobile,
    toggleLabel: sidebarToggleLabel({ isMobile, open }),
  };
}

// Navigation: Custom hook tracking collapsed/expanded sidebar layout state across screens.
