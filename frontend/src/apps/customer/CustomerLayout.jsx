import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import { useCart } from '../../context/CartContext.jsx';
import { useTheme } from '../../context/ThemeContext.jsx';
import { useCustomerUI } from './CustomerUI.jsx';
import Icon from '../../components/Icon.jsx';
import { SupportButton } from '../../components/SupportWidget.jsx';
import { api } from '../../lib/api.js';
import { initials } from '../../lib/format.js';
import useSidebarState from '../../lib/useSidebarState.js';

const RECENT_SEARCHES_KEY = 'zaykaa_recent_searches';

function readRecentSearches() {
  try {
    const raw = localStorage.getItem(RECENT_SEARCHES_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.slice(0, 5) : [];
  } catch {
    return [];
  }
}

function saveRecentSearch(term) {
  const clean = term.trim();
  if (!clean) return readRecentSearches();
  const next = [clean, ...readRecentSearches().filter((t) => t.toLowerCase() !== clean.toLowerCase())].slice(0, 5);
  try {
    localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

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
          <svg className="brand-chef-icon" width="34" height="34" viewBox="0 0 36 36" fill="none">
            <path
              d="M9 19.5C6.5 19.5 4.8 17.6 4.8 15.2C4.8 13.1 6.3 11.3 8.3 10.9C9.1 7.6 12.1 5.2 15.7 5.2C16.6 5.2 17.3 5.4 18 5.7C18.7 5.4 19.4 5.2 20.3 5.2C23.9 5.2 26.9 7.6 27.7 10.9C29.7 11.3 31.2 13.1 31.2 15.2C31.2 17.6 29.5 19.5 27 19.5V26.5C27 27.6 26.1 28.5 25 28.5H11C9.9 28.5 9 27.6 9 26.5V19.5Z"
              stroke="#D4AD72"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path d="M10.5 23.5H25.5" stroke="#D4AD72" strokeWidth="1.5" strokeLinecap="round" />
            <path d="M14 14.5C14 13.4 14.9 12.5 16 12.5" stroke="#D4AD72" strokeWidth="1.4" strokeLinecap="round" />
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

function SidebarCulinaryArt() {
  return (
    <img
      src="/images/sidebar-culinary-art.png"
      alt=""
      className="sidebar-culinary-art"
      aria-hidden="true"
    />
  );
}

const navItems = [
  { to: '/', label: 'Home', icon: 'home', end: true },
  { to: '/browse', label: 'Explore', icon: 'compass' },
  { to: '/rescue', label: 'Rescue', icon: 'leaf' },
  { to: '/orders', label: 'My Orders', icon: 'orders' },
  { to: '/favourites', label: 'Favourites', icon: 'heart' },
  { to: '/wallet', label: 'Wallet & Payments', icon: 'wallet' },
];

export default function CustomerLayout({ children }) {
  const { user, isAuthenticated, logout } = useAuth();
  const cart = useCart();
  const { activeTheme, toggleTheme } = useTheme();
  const { openCart, openAuth, openRestaurant, openOffers } = useCustomerUI();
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
  const [notifOpen, setNotifOpen] = useState(false);
  const [locationName, setLocationName] = useState('Model Town, Ludhiana');
  const [query, setQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const [recentSearches, setRecentSearches] = useState(() => readRecentSearches());
  const [activeSuggestionIdx, setActiveSuggestionIdx] = useState(-1);
  const [rescueCount, setRescueCount] = useState(0);

  const menuRef = useRef(null);
  const notifRef = useRef(null);
  const searchWrapRef = useRef(null);
  const searchInputRef = useRef(null);

  useEffect(() => {
    closeMobile();
    setMenuOpen(false);
    setNotifOpen(false);
    setSearchFocused(false);
  }, [location.pathname, closeMobile]);

  useEffect(() => {
    const close = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) setMenuOpen(false);
      if (notifRef.current && !notifRef.current.contains(event.target)) setNotifOpen(false);
      if (searchWrapRef.current && !searchWrapRef.current.contains(event.target)) {
        setSearchFocused(false);
      }
    };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, []);

  // A quiet live count tells customers there is food worth rescuing right now.
  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      api
        .getRescueOffers({ limit: 50 })
        .then((data) => {
          if (!cancelled) setRescueCount(Array.isArray(data?.offers) ? data.offers.length : 0);
        })
        .catch(() => {
          if (!cancelled) setRescueCount(0);
        });
    };
    refresh();
    const timer = window.setInterval(refresh, 60000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  // Global Ctrl+K / Cmd+K shortcut to focus search
  useEffect(() => {
    const onKeyDown = (event) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchInputRef.current?.focus();
        setSearchFocused(true);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  // Debounced restaurant suggestions for header search
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setSuggestions([]);
      setActiveSuggestionIdx(-1);
      return undefined;
    }
    const timer = window.setTimeout(() => {
      api
        .getRestaurants({ search: trimmed, limit: 5 })
        .then((res) => {
          setSuggestions(Array.isArray(res.data) ? res.data : []);
          setActiveSuggestionIdx(-1);
        })
        .catch(() => setSuggestions([]));
    }, 200);
    return () => window.clearTimeout(timer);
  }, [query]);

  const submitSearch = (event) => {
    event?.preventDefault();
    const trimmed = query.trim();
    if (trimmed) {
      setRecentSearches(saveRecentSearch(trimmed));
    }
    setSearchFocused(false);
    navigate(trimmed ? `/browse?q=${encodeURIComponent(trimmed)}` : '/browse');
  };

  const handleSearchKeyDown = (event) => {
    const items = query.trim() ? suggestions : recentSearches;
    if (!items.length) {
      if (event.key === 'Escape') {
        setSearchFocused(false);
        searchInputRef.current?.blur();
      }
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveSuggestionIdx((idx) => (idx + 1) % items.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveSuggestionIdx((idx) => (idx <= 0 ? items.length - 1 : idx - 1));
    } else if (event.key === 'Enter' && activeSuggestionIdx >= 0) {
      event.preventDefault();
      const picked = items[activeSuggestionIdx];
      if (typeof picked === 'string') {
        setQuery(picked);
        setRecentSearches(saveRecentSearch(picked));
        setSearchFocused(false);
        navigate(`/browse?q=${encodeURIComponent(picked)}`);
      } else if (picked?.id) {
        setRecentSearches(saveRecentSearch(picked.name));
        setSearchFocused(false);
        openRestaurant(picked.id);
      }
    } else if (event.key === 'Escape') {
      setSearchFocused(false);
      searchInputRef.current?.blur();
    }
  };

  const showDropdown = searchFocused && (query.trim() ? suggestions.length > 0 : recentSearches.length > 0);

  return (
    <div className={`app-layout ${collapsed ? 'sidebar-collapsed' : ''}`}>
      <aside
        className={`app-sidebar ${mobileOpen ? 'sidebar-open' : ''}`}
        id="customer-sidebar"
        aria-label="Customer Navigation"
      >
        <Brand onNavigate={() => navigate('/')} />

        <nav className="sidebar-nav" aria-label="Primary Portal Navigation">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => `sidebar-nav-item ${isActive ? 'active' : ''}`}
            >
              <Icon name={item.icon} size={20} className="nav-icon" />
              <span className="nav-label">{item.label}</span>
              {item.to === '/rescue' && rescueCount > 0 && (
                <span
                  className="nav-count-badge"
                  aria-label={`${rescueCount} rescue meals available`}
                >
                  {rescueCount}
                </span>
              )}
            </NavLink>
          ))}
        </nav>

        <SidebarCulinaryArt />

        <div className="sidebar-bottom">
          {isAuthenticated ? (
            <button
              type="button"
              className="sidebar-profile-card"
              onClick={() => navigate('/profile')}
            >
              <span className="sidebar-profile-avatar">{initials(user?.name)}</span>
              <span className="sidebar-profile-meta">
                <strong className="sidebar-profile-name">{user?.name || 'Customer'}</strong>
                <span className="sidebar-profile-sub">View Profile</span>
              </span>
              <Icon name="chevronRight" size={16} className="sidebar-profile-chevron" />
            </button>
          ) : (
            <button
              type="button"
              className="sidebar-profile-card"
              onClick={() => openAuth('login')}
            >
              <span className="sidebar-profile-avatar">
                <Icon name="profile" size={16} />
              </span>
              <span className="sidebar-profile-meta">
                <strong className="sidebar-profile-name">Sign In / Register</strong>
                <span className="sidebar-profile-sub">Access orders &amp; wallet</span>
              </span>
              <Icon name="chevronRight" size={16} className="sidebar-profile-chevron" />
            </button>
          )}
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
            <div className="header-left-group">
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

              <button
                type="button"
                className="header-location-pill"
                title="Click to switch delivery location"
                onClick={() =>
                  setLocationName((current) =>
                    current.includes('Ludhiana') ? 'Indiranagar, Bengaluru' : 'Model Town, Ludhiana'
                  )
                }
              >
                <Icon name="pin" size={16} className="location-pin-icon" />
                <span className="location-text-col">
                  <span className="location-overline">Deliver to</span>
                  <strong id="header-location-name" className="location-city">
                    {locationName}
                  </strong>
                </span>
                <Icon name="chevron" size={13} className="location-drop-icon" />
              </button>
            </div>

            <div className="header-search-wrap" ref={searchWrapRef}>
              <form className="header-search-form" role="search" onSubmit={submitSearch}>
                <Icon name="search" size={18} className="search-icon" />
                <input
                  ref={searchInputRef}
                  type="search"
                  id="search-input"
                  className="header-search-input"
                  placeholder="Search for restaurants, cuisines, or dishes..."
                  aria-label="Search for restaurants, cuisines, or dishes"
                  autoComplete="off"
                  value={query}
                  onFocus={() => setSearchFocused(true)}
                  onKeyDown={handleSearchKeyDown}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setSearchFocused(true);
                  }}
                />
                <kbd className="search-kbd-hint" aria-hidden="true">
                  Ctrl + K
                </kbd>
              </form>

              {showDropdown && (
                <div className="search-suggestions-card" role="listbox" aria-label="Search suggestions">
                  <div className="search-suggestions-header">
                    {query.trim() ? 'Matching Restaurants' : 'Recent Searches'}
                  </div>
                  {query.trim()
                    ? suggestions.map((rest, idx) => (
                        <button
                          key={rest.id}
                          type="button"
                          role="option"
                          aria-selected={idx === activeSuggestionIdx}
                          className={`search-suggestion-row ${idx === activeSuggestionIdx ? 'is-active' : ''}`}
                          onClick={() => {
                            setRecentSearches(saveRecentSearch(rest.name));
                            setSearchFocused(false);
                            openRestaurant(rest.id);
                          }}
                        >
                          <Icon name="search" size={14} />
                          <span className="suggestion-main">{rest.name}</span>
                          <span className="suggestion-meta">
                            {Array.isArray(rest.cuisines) ? rest.cuisines.slice(0, 2).join(', ') : ''}
                          </span>
                        </button>
                      ))
                    : recentSearches.map((term, idx) => (
                        <button
                          key={term}
                          type="button"
                          role="option"
                          aria-selected={idx === activeSuggestionIdx}
                          className={`search-suggestion-row ${idx === activeSuggestionIdx ? 'is-active' : ''}`}
                          onClick={() => {
                            setQuery(term);
                            setSearchFocused(false);
                            navigate(`/browse?q=${encodeURIComponent(term)}`);
                          }}
                        >
                          <Icon name="clock" size={14} />
                          <span className="suggestion-main">{term}</span>
                        </button>
                      ))}
                </div>
              )}
            </div>

            <div className="header-actions">
              <button
                type="button"
                className="header-icon-btn"
                aria-label="Toggle theme mode"
                title={activeTheme === 'dark' ? 'Switch to Royal Ivory Light Theme' : 'Switch to Royal Forest Theme'}
                onClick={toggleTheme}
              >
                <Icon name={activeTheme === 'dark' ? 'sun' : 'moon'} size={18} />
              </button>

              <div className="header-notif-wrap" ref={notifRef}>
                <button
                  type="button"
                  className="header-icon-btn"
                  aria-label="Notifications"
                  aria-expanded={notifOpen}
                  onClick={(event) => {
                    event.stopPropagation();
                    setNotifOpen((open) => !open);
                  }}
                >
                  <Icon name="bell" size={18} />
                  <span className="notification-dot" aria-hidden="true" />
                </button>
                {notifOpen && (
                  <div className="user-dropdown-card notif-dropdown-card">
                    <div className="dropdown-header">
                      <div className="dropdown-name">Notifications</div>
                      <div className="dropdown-email">Live updates &amp; kitchen offers</div>
                    </div>
                    <div className="dropdown-items">
                      <button
                        type="button"
                        className="dropdown-link"
                        onClick={() => {
                          setNotifOpen(false);
                          openOffers();
                        }}
                      >
                        Explore active kitchen deals
                      </button>
                      <button
                        type="button"
                        className="dropdown-link"
                        onClick={() => {
                          setNotifOpen(false);
                          navigate('/orders');
                        }}
                      >
                        Track your active orders
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <button
                type="button"
                className="header-icon-btn header-cart-circle-btn"
                aria-label="View shopping cart"
                onClick={openCart}
              >
                <Icon name="cart" size={18} />
                <span id="nav-cart-count" className="cart-count-pill">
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
                      className="header-icon-btn header-avatar-btn"
                      aria-haspopup="true"
                      aria-expanded={menuOpen}
                      aria-label={user?.name || 'Account menu'}
                      onClick={(event) => {
                        event.stopPropagation();
                        setMenuOpen((open) => !open);
                      }}
                    >
                      <span id="user-avatar" className="avatar-circle">
                        {initials(user?.name)}
                      </span>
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
                          <button type="button" className="dropdown-link" onClick={() => navigate('/wallet')}>
                            Wallet &amp; Payments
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
                    className="header-icon-btn header-avatar-btn"
                    aria-label="Log In"
                    title="Log In / Register"
                    onClick={() => openAuth('login')}
                  >
                    <Icon name="profile" size={18} />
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
        <NavLink to="/browse" className={({ isActive }) => `mob-nav-tab ${isActive ? 'active' : ''}`}>
          <Icon name="compass" size={18} />
          <span>Explore</span>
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
