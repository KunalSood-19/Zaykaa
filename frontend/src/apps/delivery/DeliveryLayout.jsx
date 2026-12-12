import { useEffect } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { useTheme } from '../../context/ThemeContext.jsx';
import { useDeliveryWorkspace } from './DeliveryWorkspace.jsx';
import Icon from '../../components/Icon.jsx';
import { SupportButton } from '../../components/SupportWidget.jsx';
import { initials } from '../../lib/format.js';
import useSidebarState from '../../lib/useSidebarState.js';

const navItems = [
  { to: '/', label: 'Dashboard', icon: '📊', end: true },
  { to: '/available', label: 'Available Orders', icon: '📦', badge: 'available' },
  { to: '/active', label: 'Active Delivery', icon: '🛵', dot: true },
  { to: '/history', label: 'Delivery History', icon: '📜' },
  { to: '/profile', label: 'Partner Profile', icon: '👤' },
];

const mobileItems = [
  { to: '/', label: 'Dashboard', icon: '📊', end: true },
  { to: '/available', label: 'Available', icon: '📦', badge: 'available' },
  { to: '/active', label: 'Active', icon: '🛵' },
  { to: '/history', label: 'History', icon: '📜' },
  { to: '/profile', label: 'Profile', icon: '👤' },
];

const titles = {
  '/': 'Delivery Console',
  '/available': 'Available Orders',
  '/active': 'Active Delivery',
  '/history': 'Delivery History',
  '/profile': 'Partner Profile',
};

export default function DeliveryLayout({ children }) {
  const { user, logout } = useAuth();
  const { activeTheme, toggleTheme } = useTheme();
  const {
    partner,
    availableOrders,
    activeOrder,
    refreshAll,
    loading,
    updateAvailability,
  } = useDeliveryWorkspace();
  const location = useLocation();
  const {
    collapsed,
    mobileOpen,
    toggle: toggleSidebar,
    closeMobile,
    toggleLabel,
    open: sidebarVisible,
  } = useSidebarState();

  useEffect(() => {
    closeMobile();
  }, [location.pathname, closeMobile]);

  const isOnline = partner?.isAvailable === true;
  const availableCount = availableOrders.length;

  return (
    <div className={`delivery-layout ${collapsed ? 'sidebar-collapsed' : ''}`}>
      <aside className={`delivery-sidebar ${mobileOpen ? 'mobile-open' : ''}`} id="delivery-sidebar">
        <div className="delivery-sidebar-header">
          <div className="delivery-brand-logo">
            <span className="brand-leaf-icon">🌿</span>
            <span className="brand-name">
              zaykaa<span className="brand-dot">.</span>
            </span>
            <span className="delivery-brand-badge">Rider</span>
          </div>
        </div>

        <ul className="delivery-nav-list" role="navigation">
          {navItems.map((item) => (
            <li className="nav-item" key={item.to}>
              <NavLink
                to={item.to}
                end={item.end}
                className={({ isActive }) => `delivery-nav-btn ${isActive ? 'active' : ''}`}
              >
                <span className="delivery-nav-icon">{item.icon}</span>
                <span>{item.label}</span>
                {item.badge === 'available' && availableCount > 0 && (
                  <span className="delivery-nav-badge">{availableCount}</span>
                )}
                {item.dot && activeOrder && (
                  <span
                    className="indicator-dot"
                    style={{
                      display: 'inline-block',
                      backgroundColor: 'var(--brand-primary)',
                      width: 8,
                      height: 8,
                      borderRadius: '50%',
                      marginLeft: 'auto',
                    }}
                  />
                )}
              </NavLink>
            </li>
          ))}
        </ul>

        <div className="delivery-sidebar-footer">
          <div className="partner-card-snippet">
            <div className="partner-avatar">{initials(user?.name)}</div>
            <div className="partner-snippet-info">
              <div className="partner-snippet-name">{user?.name || 'Delivery Courier'}</div>
              <div className="partner-snippet-role">{partner?.vehicleType || 'Fleet Partner'}</div>
            </div>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" style={{ width: '100%' }} onClick={logout}>
            Sign Out
          </button>
        </div>
      </aside>

      {mobileOpen && (
        <button
          type="button"
          className="sidebar-backdrop"
          aria-label="Close navigation menu"
          onClick={closeMobile}
        />
      )}

      <div className="delivery-main">
        <header className="delivery-header">
          <div className="delivery-header-left">
            <button
              type="button"
              className="sidebar-toggle-btn"
              id="sidebar-toggle"
              aria-label={toggleLabel}
              aria-controls="delivery-sidebar"
              aria-expanded={sidebarVisible}
              onClick={toggleSidebar}
            >
              <Icon name="menu" size={20} />
            </button>
            <div className="header-branding-mobile">
              <span className="brand-text">zaykaa</span>
              <span className="gold-leaf-mark">🍃</span>
            </div>
            <h1 className="delivery-header-title">{titles[location.pathname] || 'Delivery Console'}</h1>
          </div>

          <div className="delivery-header-right">
            <SupportButton />

            <button type="button" className="theme-toggle-btn" aria-label="Toggle theme" onClick={toggleTheme}>
              <span className="theme-toggle-icon">{activeTheme === 'dark' ? '☀️' : '🌙'}</span>
              <span className="theme-toggle-label desktop-only">
                {activeTheme === 'dark' ? 'Light' : 'Dark'}
              </span>
            </button>

            <div
              className={`duty-toggle-wrapper ${isOnline ? 'online' : 'offline'}`}
              title="Click to change online availability"
              role="button"
              tabIndex={0}
              onClick={() => {
                if (partner) updateAvailability(!isOnline);
              }}
              onKeyDown={(event) => {
                if ((event.key === 'Enter' || event.key === ' ') && partner) {
                  event.preventDefault();
                  updateAvailability(!isOnline);
                }
              }}
            >
              <span className="duty-dot" />
              <span className="duty-label">
                {partner ? (isOnline ? 'Online' : 'Offline') : 'Setup Required'}
              </span>
            </div>

            <button
              type="button"
              className="btn btn-secondary btn-sm"
              title="Refresh Live State"
              aria-label="Refresh live data"
              disabled={loading}
              onClick={() => refreshAll({ announce: true })}
            >
              {loading ? '…' : '↻'}
            </button>
          </div>
        </header>

        {children}
      </div>

      <nav className="mobile-bottom-nav" aria-label="Mobile Navigation">
        {mobileItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) => `mobile-nav-item ${isActive ? 'active' : ''}`}
          >
            <span className="mobile-nav-item-icon">{item.icon}</span>
            <span>{item.label}</span>
            {item.badge === 'available' && availableCount > 0 && (
              <span className="mobile-nav-badge">{availableCount}</span>
            )}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

// End of DeliveryLayout.jsx
