import { useEffect } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { useTheme } from '../../context/ThemeContext.jsx';
import Icon from '../../components/Icon.jsx';
import { SupportButton } from '../../components/SupportWidget.jsx';
import { initials } from '../../lib/format.js';
import useSidebarState from '../../lib/useSidebarState.js';

const navItems = [
  { to: '/', label: 'Trust Overview', icon: '📊', end: true },
  { to: '/complaints', label: 'Complaint Queue', icon: '📨' },
  { to: '/subjects', label: 'Accounts & Dossiers', icon: '🗂️' },
  { to: '/suspensions', label: 'Suspensions', icon: '⛔' },
  { to: '/appeals', label: 'Appeals', icon: '⚖️' },
  { to: '/payments', label: 'Payments & Refunds', icon: '💳' },
  { to: '/delivery', label: 'Delivery Dispatch', icon: '🛵' },
  { to: '/audit', label: 'Audit History', icon: '🧾' },
];

const titles = {
  '/': 'Trust & Safety Overview',
  '/complaints': 'Complaint Queue',
  '/subjects': 'Accounts & Trust Dossiers',
  '/suspensions': 'Suspension Register',
  '/appeals': 'Appeal Review',
  '/payments': 'Payments & Refunds',
  '/delivery': 'Delivery Dispatch',
  '/audit': 'Audit History',
};

export default function AdminLayout({ children }) {
  const { user, logout } = useAuth();
  const { activeTheme, toggleTheme } = useTheme();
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

  return (
    <div className={`app-layout admin-layout ${collapsed ? 'sidebar-collapsed' : ''}`}>
      <aside className={`sidebar ${mobileOpen ? 'mobile-open' : ''}`} id="sidebar">
        <div className="sidebar-header">
          <button type="button" className="brand-logo brand-button" onClick={() => navigate('/')}>
            <span className="brand-leaf-icon">🌿</span>
            <span className="brand-name">
              zaykaa<span className="brand-dot">.</span>
            </span>
            <span className="brand-badge admin-badge">Trust</span>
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
              </NavLink>
            </li>
          ))}
        </ul>

        <div className="sidebar-footer">
          <div className="user-snippet">
            <div className="user-avatar">{initials(user?.name)}</div>
            <div className="user-info">
              <div className="user-name">{user?.name || 'Trust & Safety'}</div>
              <div className="user-role">Authorized Staff</div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ width: '100%' }}
            onClick={logout}
          >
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
            <h1 className="header-title">{titles[location.pathname] || 'Trust Console'}</h1>
          </div>

          <div className="header-right">
            <span className="admin-access-pill">Restricted access</span>
            <button
              type="button"
              className="theme-toggle-btn"
              aria-label="Toggle theme"
              onClick={toggleTheme}
            >
              <span className="theme-toggle-icon">{activeTheme === 'dark' ? '☀️' : '🌙'}</span>
              <span className="theme-toggle-label desktop-only">
                {activeTheme === 'dark' ? 'Light' : 'Dark'}
              </span>
            </button>
            <SupportButton />
          </div>
        </header>

        {children}
      </div>
    </div>
  );
}

// Layout: Persistent navigation for the internal trust and safety console.

// End of AdminLayout.jsx

// Layout: Admin console shell providing navigation links, theme toggle, and header bar.
