import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { useCart } from '../../context/CartContext.jsx';
import { useTheme } from '../../context/ThemeContext.jsx';
import { useCustomerUI } from './CustomerUI.jsx';
import Icon from '../../components/Icon.jsx';
import { SupportButton } from '../../components/SupportWidget.jsx';
import { initials } from '../../lib/format.js';
import useSidebarState from '../../lib/useSidebarState.js';

function Brand({ onNavigate }) {
  return (
    <div className="sidebar-brand">
      <a
        href="/customer"
        className="brand-link"
        aria-label="Zaykaa Home"
        onClick={(event) => {
          event.preventDefault();
          onNavigate();
        }}
      >
        <div className="brand-emblem-wrap" aria-hidden="true">
          <svg className="brand-leaf-icon" width="28" height="28" viewBox="0 0 32 32" fill="none">
            <path d="M7 26C11 19 16 13 25 8C20 17 14 22 7 26Z" fill="#B8862B" />
            <path d="M12 24C16 19 19 16 25 12" stroke="#8D5E14" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </div>
        <div className="brand-text-block">
          <span className="brand-title">Zaykaa</span>
          <span className="brand-tagline">Good Food. Together.</span>
        </div>
      </a>
    </div>
  );
}

const navItems = [
  { to: '/', label: 'Home', icon: 'home', end: true },
  { to: '/browse', label: 'Browse Restaurants', icon: 'search' },
  { to: '/orders', label: 'My Orders', icon: 'orders' },
  { to: '/favourites', label: 'Favourites', icon: 'heart' },
  { to: '/wallet', label: 'Wallet & Payments', icon: 'wallet' },
  { to: '/profile', label: 'Profile', icon: 'profile' },
];

export default function CustomerLayout({ children }) {
  const { user, isAuthenticated, logout } = useAuth();
  const cart = useCart();
  const { activeTheme, toggleTheme } = useTheme();
  const { openCart, openAuth } = useCustomerUI();
  const navigate = useNavigate();
  const location = useLocation();
  const {
    collapsed,
    mobileOpen,
    toggle: toggleSidebar,
    closeMobile,
    toggleLabel,
    open: sidebarVisible,
  } = useSidebarState();
  const [menuOpen, setMenuOpen] = useState(false);
  const [locationName, setLocationName] = useState('91, Model Town, Ludhiana');
  const [query, setQuery] = useState('');
  const menuRef = useRef(null);

  useEffect(() => {
    closeMobile();
    setMenuOpen(false);
  }, [location.pathname, closeMobile]);

  useEffect(() => {
    const close = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) setMenuOpen(false);
    };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, []);

  const submitSearch = (event) => {
    event.preventDefault();
    const trimmed = query.trim();
    navigate(trimmed ? `/browse?q=${encodeURIComponent(trimmed)}` : '/browse');
  };

  return (
    <div className={`app-layout ${collapsed ? 'sidebar-collapsed' : ''}`}>
      <aside className={`app-sidebar ${mobileOpen ? 'sidebar-open' : ''}`} id="customer-sidebar" aria-label="Customer Navigation">
        <Brand onNavigate={() => navigate('/')} />
        <nav className="sidebar-nav" aria-label="Primary Portal Navigation">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}
            >
              <Icon name={item.icon} className="nav-icon" />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-secondary-links">
            <button type="button" className="sidebar-action-item" onClick={toggleTheme}>
              <Icon name={activeTheme === 'dark' ? 'sun' : 'moon'} size={16} />
              <span>{activeTheme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
            </button>
            {isAuthenticated ? (
              <button type="button" className="sidebar-action-item" onClick={logout}>
                <Icon name="logout" size={16} />
                <span>Sign Out</span>
              </button>
            ) : (
              <button type="button" className="sidebar-action-item" onClick={() => openAuth('login')}>
                <Icon name="profile" size={16} />
                <span>Sign In</span>
              </button>
            )}
          </div>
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

      <div className="app-main-area">
        <header className="app-header" role="banner">
          <div className="header-inner">
            <button
              type="button"
              className="sidebar-toggle-btn"
              id="sidebar-toggle"
              aria-label={toggleLabel}
              aria-controls="customer-sidebar"
              aria-expanded={sidebarVisible}
              onClick={toggleSidebar}
            >
              <Icon name="menu" size={20} />
            </button>
            <div className="mobile-header-brand">
              <span className="mobile-brand-title">Zaykaa</span>
            </div>

            <form className="header-search-wrap" role="search" onSubmit={submitSearch}>
              <Icon name="search" className="search-icon" />
              <input
                type="search"
                id="search-input"
                className="header-search-input"
                placeholder="Search for restaurants, cuisines or dishes..."
                aria-label="Search for restaurants or cuisines"
                autoComplete="off"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </form>

            <div className="header-actions">
              <button
                type="button"
                className="header-location-pill"
                title="Click to change location"
                onClick={() =>
                  setLocationName((current) =>
                    current.includes('Ludhiana')
                      ? '45, Indiranagar, Bengaluru'
                      : '91, Model Town, Ludhiana'
                  )
                }
              >
                <Icon name="pin" size={14} className="location-pin-icon" />
                <span className="location-label">
                  Deliver to : <strong id="header-location-name">{locationName}</strong>
                </span>
                <Icon name="chevron" size={10} className="location-drop-icon" />
              </button>

              <button
                type="button"
                className="header-icon-btn"
                aria-label="Toggle theme mode"
                title="Switch Theme (Gold Leaf / Midnight)"
                onClick={toggleTheme}
              >
                <Icon name={activeTheme === 'dark' ? 'sun' : 'moon'} />
              </button>

              <button type="button" className="header-icon-btn" aria-label="Notifications">
                <Icon name="bell" />
                <span className="notification-dot" aria-hidden="true" />
              </button>

              <button
                type="button"
                className="header-cart-btn"
                aria-label="View shopping cart"
                onClick={openCart}
              >
                <Icon name="cart" />
                <span className="cart-label">Cart</span>
                <span id="nav-cart-count" className="cart-count-badge">
                  {cart.itemCount}
                </span>
              </button>

              <SupportButton />

              <div className="user-auth-wrap" ref={menuRef}>
                {isAuthenticated ? (
                  <>
                    <button
                      type="button"
                      id="user-profile-badge"
                      className="header-user-avatar"
                      aria-haspopup="true"
                      aria-expanded={menuOpen}
                      onClick={(event) => {
                        event.stopPropagation();
                        setMenuOpen((open) => !open);
                      }}
                    >
                      <span id="user-avatar" className="avatar-circle">
                        {initials(user?.name)}
                      </span>
                      <span id="user-profile-name" className="user-name-text">
                        {user?.name || 'Customer'}
                      </span>
                      <Icon name="chevron" size={10} />
                    </button>
                    {menuOpen && (
                      <div id="user-dropdown-menu" className="user-dropdown-card" style={{ display: 'block' }}>
                        <div className="dropdown-header">
                          <div className="dropdown-name">{user?.name || 'Customer'}</div>
                          <div className="dropdown-email">{user?.email || ''}</div>
                          <span className="dropdown-role-badge">CUSTOMER</span>
                        </div>
                        <div className="dropdown-items">
                          <button type="button" className="dropdown-link" onClick={() => navigate('/profile')}>
                            My Profile
                          </button>
                          <button type="button" className="dropdown-link" onClick={() => navigate('/orders')}>
                            My Orders
                          </button>
                          <button type="button" className="dropdown-link" onClick={() => navigate('/favourites')}>
                            Favourites
                          </button>
                        </div>
                        <div className="dropdown-footer">
                          <button type="button" className="dropdown-logout-btn" onClick={logout}>
                            Log Out
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <button
                    type="button"
                    id="nav-login-btn"
                    className="btn-primary-sm"
                    onClick={() => openAuth('login')}
                  >
                    Log In
                  </button>
                )}
              </div>
            </div>
          </div>
        </header>

        <div className="view-viewport">{children}</div>
      </div>

      <nav className="mobile-bottom-nav" aria-label="Mobile Navigation">
        <NavLink to="/" end className={({ isActive }) => `mob-nav-tab ${isActive ? 'active' : ''}`}>
          <Icon name="home" size={18} />
          <span>Home</span>
        </NavLink>
        <NavLink to="/orders" className={({ isActive }) => `mob-nav-tab ${isActive ? 'active' : ''}`}>
          <Icon name="orders" size={18} />
          <span>Orders</span>
        </NavLink>
        <NavLink to="/favourites" className={({ isActive }) => `mob-nav-tab ${isActive ? 'active' : ''}`}>
          <Icon name="heart" size={18} />
          <span>Favourites</span>
        </NavLink>
        <NavLink to="/profile" className={({ isActive }) => `mob-nav-tab ${isActive ? 'active' : ''}`}>
          <Icon name="profile" size={18} />
          <span>Profile</span>
        </NavLink>
      </nav>

      {cart.itemCount > 0 && (
        <div className="mobile-sticky-cart-bar" style={{ display: 'flex' }} onClick={openCart}>
          <span id="sticky-cart-count">
            {cart.itemCount} {cart.itemCount === 1 ? 'Item' : 'Items'}
          </span>
          <span id="sticky-cart-total">₹{cart.total.toFixed(2)}</span>
          <button type="button" id="sticky-cart-view-btn" className="btn-primary-sm">
            View Cart
          </button>
        </div>
      )}
    </div>
  );
}
