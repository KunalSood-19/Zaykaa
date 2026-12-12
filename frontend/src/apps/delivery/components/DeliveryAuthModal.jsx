import { useEffect, useState } from 'react';
import { useAuth } from '../../../context/AuthContext.jsx';
import { useTheme } from '../../../context/ThemeContext.jsx';
import { showToast } from '../../../lib/toast.js';
import PasswordField from '../../../components/PasswordField.jsx';
import PasswordResetForm from '../../../components/PasswordResetForm.jsx';

const emptyLogin = { email: '', password: '' };
const emptyRegister = { name: '', email: '', password: '', phone: '' };

export default function DeliveryAuthModal({ open, initialTab = 'login' }) {
  const { login, register, logout } = useAuth();
  const { activeTheme, toggleTheme } = useTheme();
  const [tab, setTab] = useState(initialTab);
  const [loginForm, setLoginForm] = useState(emptyLogin);
  const [registerForm, setRegisterForm] = useState(emptyRegister);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setError('');
      setNotice('');
    }
  }, [open, initialTab]);

  if (!open) return null;

  const handleLogin = async (event) => {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const user = await login({
        email: loginForm.email.trim(),
        password: loginForm.password,
      });
      if (user?.role !== 'delivery') {
        logout();
        throw new Error('Access restricted: this portal is for delivery couriers only.');
      }
      setLoginForm(emptyLogin);
      showToast(`Welcome back, ${user.name}!`, 'success');
    } catch (err) {
      setError(err.message || 'Login failed. Please check your credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (event) => {
    event.preventDefault();
    setError('');
    if (registerForm.name.trim().length < 2) {
      setError('Please enter your full name.');
      return;
    }
    if (registerForm.password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (!registerForm.phone.trim()) {
      setError('Please enter a contact phone number.');
      return;
    }
    setSubmitting(true);
    try {
      const user = await register({
        name: registerForm.name.trim(),
        email: registerForm.email.trim(),
        password: registerForm.password,
        phone: registerForm.phone.trim(),
        role: 'delivery',
      });
      showToast(`Account registered successfully. Welcome, ${user?.name || 'Rider'}!`, 'success');
      setRegisterForm(emptyRegister);
    } catch (err) {
      setError(err.message || 'Registration failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="modal-backdrop active"
      role="dialog"
      aria-modal="true"
      aria-label="Delivery partner authentication"
    >
      <div className="modal-card" style={{ maxWidth: 440, position: 'relative' }}>
        <div className="modal-header" style={{ position: 'relative' }}>
          <button
            type="button"
            className="theme-toggle-btn auth-theme-toggle"
            aria-label="Toggle theme"
            style={{ position: 'absolute', top: '0.25rem', right: '0.25rem' }}
            onClick={toggleTheme}
          >
            <span className="theme-toggle-icon">{activeTheme === 'dark' ? '☀️' : '🌙'}</span>
            <span className="theme-toggle-label desktop-only">
              {activeTheme === 'dark' ? 'Light' : 'Dark'}
            </span>
          </button>
          <div className="delivery-brand-logo" style={{ fontSize: '1.35rem' }}>
            <span className="brand-leaf-icon">🌿</span>
            <span className="brand-name">
              zaykaa<span className="brand-dot">.</span>
            </span>
            <span className="delivery-brand-badge">Rider Auth</span>
          </div>
        </div>

        <div className="modal-body" style={{ paddingTop: '1rem' }}>
          <div
            className="tabs-nav"
            style={{
              display: 'flex',
              gap: '0.5rem',
              marginBottom: '1.5rem',
              borderBottom: '1px solid var(--border-subtle)',
              paddingBottom: '0.5rem',
            }}
          >
            <button
              type="button"
              className={`btn btn-secondary btn-sm ${tab === 'login' ? 'active' : ''}`}
              style={{ flex: 1, textAlign: 'center' }}
              onClick={() => {
                setTab('login');
                setError('');
                setNotice('');
              }}
            >
              Sign In
            </button>
            <button
              type="button"
              className={`btn btn-secondary btn-sm ${tab === 'register' ? 'active' : ''}`}
              style={{ flex: 1, textAlign: 'center' }}
              onClick={() => {
                setTab('register');
                setError('');
                setNotice('');
              }}
            >
              Register Courier
            </button>
          </div>

          {tab !== 'reset' && notice && (
            <div className="auth-success-banner" role="status">{notice}</div>
          )}
          {tab !== 'reset' && error && <div className="error-banner" role="alert">{error}</div>}

          {tab === 'reset' ? (
            <PasswordResetForm
              variant="partner"
              initialEmail={loginForm.email}
              onCancel={() => {
                setTab('login');
                setNotice('');
              }}
              onSuccess={({ email, message }) => {
                setLoginForm({ email, password: '' });
                setTab('login');
                setError('');
                setNotice(message);
                showToast(message, 'success');
              }}
            />
          ) : tab === 'login' ? (
            <form onSubmit={handleLogin} noValidate>
              <div className="form-group">
                <label className="form-label" htmlFor="login-email">Courier Email *</label>
                <input
                  type="email"
                  id="login-email"
                  className="form-input"
                  placeholder="rider@zaykaa.com"
                  required
                  autoComplete="email"
                  value={loginForm.email}
                  onChange={(event) => setLoginForm((form) => ({ ...form, email: event.target.value }))}
                />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="login-password">Password *</label>
                <PasswordField
                  id="login-password"
                  className="form-input"
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  label="password"
                  value={loginForm.password}
                  onChange={(event) => setLoginForm((form) => ({ ...form, password: event.target.value }))}
                />
                <div className="auth-helper-row">
                  <span />
                  <button
                    type="button"
                    className="auth-inline-link"
                    onClick={() => {
                      setTab('reset');
                      setError('');
                      setNotice('');
                    }}
                  >
                    Forgot password?
                  </button>
                </div>
              </div>
              <button
                type="submit"
                className="btn btn-primary"
                style={{ width: '100%', marginTop: '1rem', padding: '0.8rem' }}
                disabled={submitting}
              >
                {submitting ? 'Signing In...' : 'Sign In to Fleet'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleRegister} noValidate>
              <div className="form-group">
                <label className="form-label" htmlFor="reg-name">Full Name *</label>
                <input
                  type="text"
                  id="reg-name"
                  className="form-input"
                  placeholder="e.g. Ramesh Kumar"
                  required
                  minLength={2}
                  maxLength={80}
                  value={registerForm.name}
                  onChange={(event) => setRegisterForm((form) => ({ ...form, name: event.target.value }))}
                />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="reg-email">Email Address *</label>
                <input
                  type="email"
                  id="reg-email"
                  className="form-input"
                  placeholder="ramesh@courier.com"
                  required
                  value={registerForm.email}
                  onChange={(event) => setRegisterForm((form) => ({ ...form, email: event.target.value }))}
                />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="reg-password">Password *</label>
                <PasswordField
                  id="reg-password"
                  className="form-input"
                  placeholder="Min 8 characters"
                  minLength={8}
                  autoComplete="new-password"
                  label="password"
                  showStrength
                  value={registerForm.password}
                  onChange={(event) => setRegisterForm((form) => ({ ...form, password: event.target.value }))}
                />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="reg-phone">Phone Number *</label>
                <input
                  type="tel"
                  id="reg-phone"
                  className="form-input"
                  placeholder="+91 98765 43210"
                  required
                  value={registerForm.phone}
                  onChange={(event) => setRegisterForm((form) => ({ ...form, phone: event.target.value }))}
                />
              </div>
              <button
                type="submit"
                className="btn btn-primary"
                style={{ width: '100%', marginTop: '1rem', padding: '0.8rem' }}
                disabled={submitting}
              >
                {submitting ? 'Creating Account...' : 'Create Delivery Account'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

// End of DeliveryAuthModal.jsx
