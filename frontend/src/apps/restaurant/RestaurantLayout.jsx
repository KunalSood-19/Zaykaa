import { useEffect } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { useTheme } from '../../context/ThemeContext.jsx';
import { useRestaurantWorkspace } from './RestaurantWorkspace.jsx';
import Icon from '../../components/Icon.jsx';
import { SupportButton } from '../../components/SupportWidget.jsx';
import { initials } from '../../lib/format.js';
import useSidebarState from '../../lib/useSidebarState.js';

const navItems = [
  { to: '/', label: 'Overview', icon: '📊', end: true },
  { to: '/orders', label: 'Incoming Orders', icon: '🛎️', badge: 'orders' },
  { to: '/menu', label: 'Menu Catalog', icon: '🍲' },
  { to: '/reviews', label: 'Guest Reviews', icon: '⭐' },
  { to: '/rescue', label: 'Rescue Queue', icon: '♻️' },
  { to: '/profile', label: 'Restaurant Profile', icon: '🏪' },
];

const titles = {
  '/': 'Restaurant Overview',
  '/orders': 'Incoming Orders Queue',
  '/menu': 'Menu Management',
  '/reviews': 'Guest Reviews',
  '/rescue': 'Rescue Queue',
  '/profile': 'Restaurant Profile',
};

export default function RestaurantLayout({ children }) {
  const { user, logout } = useAuth();
  const { activeTheme, toggleTheme } = useTheme();
  const { restaurant, orders, refreshAll, refreshing } = useRestaurantWorkspace();
  const location = useLocation();
  const navigate = useNavigate();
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

  const newOrderCount = orders.filter((order) => order.status === 'Placed').length;
  const isOpen = restaurant ? restaurant.isOpen !== false : false;

  return (
    <div className={`app-layout ${collapsed ? 'sidebar-collapsed' : ''}`}>
      <aside className={`sidebar ${mobileOpen ? 'mobile-open' : ''}`} id="sidebar">
        <div className="sidebar-header">
          <button
            type="button"
            className="brand-logo brand-button"
            onClick={() => navigate('/')}
          >
            <span className="brand-leaf-icon">🌿</span>
            <span className="brand-name">
              zaykaa<span className="brand-dot">.</span>
            </span>
            <span className="brand-badge">Kitchen</span>
          </button>
        </div>

        <ul className="nav-menu" role="navigation">
          {navItems.map((item) => (
            <li className="nav-item" key={item.to}>
              <NavLink
                to={item.to}
                end={item.end}
                className={({ isActive }) => `nav-btn ${isActive ? 'active' : ''}`}
              >
                <span className="nav-icon">{item.icon}</span>
                <span>{item.label}</span>
                {item.badge === 'orders' && newOrderCount > 0 && (
                  <span className="nav-count">{newOrderCount}</span>
                )}
              </NavLink>
            </li>
          ))}
        </ul>

        <div className="sidebar-footer">
          <div className="user-snippet">
            <div className="user-avatar">{initials(user?.name)}</div>
            <div className="user-info">
              <div className="user-name">{user?.name || 'Restaurant Owner'}</div>
              <div className="user-role">Partner Console</div>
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

      <div className="main-content">
        <header className="top-header">
          <div className="header-left">
            <button
              type="button"
              className="sidebar-toggle-btn"
              id="sidebar-toggle"
              aria-label={toggleLabel}
              aria-controls="sidebar"
              aria-expanded={sidebarVisible}
              onClick={toggleSidebar}
            >
              <Icon name="menu" size={20} />
            </button>
            <div className="header-branding-mobile">
              <span className="brand-text">zaykaa</span>
              <span className="gold-leaf-mark">🍃</span>
            </div>
            <h1 className="header-title">{titles[location.pathname] || 'Restaurant Dashboard'}</h1>
          </div>

          <div className="header-right">
            <span className="header-rest-title">{restaurant?.name || 'Loading...'}</span>
            {restaurant && (
              <span className={`status-indicator ${isOpen ? 'open' : 'closed'}`}>
                <span className="indicator-dot" />
                <span className="indicator-text">{isOpen ? 'Kitchen Open' : 'Kitchen Closed'}</span>
              </span>
            )}

            <SupportButton />

            <button type="button" className="theme-toggle-btn" aria-label="Toggle theme" onClick={toggleTheme}>
              <span className="theme-toggle-icon">{activeTheme === 'dark' ? '☀️' : '🌙'}</span>
              <span className="theme-toggle-label desktop-only">
                {activeTheme === 'dark' ? 'Light' : 'Dark'}
              </span>
            </button>

            <button
              type="button"
              className="btn btn-secondary btn-sm"
              title="Refresh Live Data"
              aria-label="Refresh Live Data"
              disabled={refreshing}
              onClick={() => refreshAll({ announce: true })}
            >
              <span>{refreshing ? 'Refreshing…' : '↻ Refresh'}</span>
            </button>
          </div>
        </header>

        {children}
      </div>
    </div>
  );
}

// End of RestaurantLayout.jsx
