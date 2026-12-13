import { useEffect, useState } from 'react';
import { useAuth } from '../../../context/AuthContext.jsx';
import Icon from '../../../components/Icon.jsx';
import PasswordField from '../../../components/PasswordField.jsx';
import PasswordResetForm from '../../../components/PasswordResetForm.jsx';

export default function AuthModal({ open, initialTab = 'login', onClose }) {
  const { login, register } = useAuth();
  const [tab, setTab] = useState(initialTab);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [loginForm, setLoginForm] = useState({ email: '', password: '' });
  const [registerForm, setRegisterForm] = useState({
    name: '',
    email: '',
    phone: '',
    password: '',
  });

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setError('');
      setNotice('');
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return undefined;
    document.body.style.overflow = 'hidden';
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const submitLogin = async (event) => {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const user = await login({
        email: loginForm.email.trim(),
        password: loginForm.password,
      });
      if (user?.role && user.role !== 'customer') {
        throw new Error('This portal is for customers. Please use your role-specific portal.');
      }
      onClose();
    } catch (err) {
      setError(err.message || 'Login failed. Please check your credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  const submitRegister = async (event) => {
    event.preventDefault();
    setError('');
    if (!registerForm.name.trim() || !registerForm.email.trim() || !registerForm.phone.trim()) {
      setError('Please complete all required fields.');
      return;
    }
    if (registerForm.password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    setSubmitting(true);
    try {
      await register({
        name: registerForm.name.trim(),
        email: registerForm.email.trim(),
        phone: registerForm.phone.trim(),
        password: registerForm.password,
        role: 'customer',
      });
      onClose();
    } catch (err) {
      setError(err.message || 'Registration failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      id="auth-modal"
      className="modal-backdrop open"
      role="dialog"
      aria-modal="true"
      aria-hidden="false"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal-card auth-modal-card">
        <div className="auth-modal-header">
          <div className="auth-brand-emblem-wrap" aria-hidden="true">
            🌿
          </div>
          <h3 className="auth-title">Welcome to Zaykaa</h3>
          <p className="auth-subtitle">
            Sign in to track orders, save favourite dishes, and checkout seamlessly.
          </p>
          <button className="modal-close-btn auth-close-btn" type="button" aria-label="Close authentication modal" onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>

        <div className="auth-segmented-tabs">
          <button
            id="auth-tab-login"
            type="button"
            className={`auth-tab ${tab === 'login' ? 'active' : ''}`}
            onClick={() => {
              setTab('login');
              setError('');
              setNotice('');
            }}
          >
            <span>Log In</span>
          </button>
          <button
            id="auth-tab-register"
            type="button"
            className={`auth-tab ${tab === 'register' ? 'active' : ''}`}
            onClick={() => {
              setTab('register');
              setError('');
              setNotice('');
            }}
          >
            <span>Sign Up</span>
          </button>
        </div>

        {tab !== 'reset' && notice && (
          <div className="auth-success-banner" role="status">
            {notice}
          </div>
        )}
        {tab !== 'reset' && error && <div className="error-banner" role="alert">{error}</div>}

        {tab === 'reset' ? (
          <div className="auth-form-card">
            <PasswordResetForm
              variant="customer"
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
              }}
            />
          </div>
        ) : tab === 'login' ? (
          <form id="auth-login-form" className="auth-form-card" onSubmit={submitLogin} noValidate>
            <div className="form-group-luxury">
              <label htmlFor="login-email" className="form-label-luxury">
                Email Address *
              </label>
              <div className="input-icon-wrap">
                <input
                  type="email"
                  id="login-email"
                  className="luxury-form-input"
                  placeholder="Enter your email address"
                  required
                  autoComplete="email"
                  value={loginForm.email}
                  onChange={(event) => setLoginForm((form) => ({ ...form, email: event.target.value }))}
                />
              </div>
            </div>
            <div className="form-group-luxury">
              <label htmlFor="login-password" className="form-label-luxury">
                Password *
              </label>
              <PasswordField
                id="login-password"
                className="luxury-form-input"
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
            <button id="login-submit-btn" type="submit" className="btn-primary auth-submit-btn" disabled={submitting}>
              <span>{submitting ? 'Signing In...' : 'Sign In'}</span>
            </button>
          </form>
        ) : (
          <form id="auth-register-form" className="auth-form-card" onSubmit={submitRegister} noValidate>
            <div className="form-group-luxury">
              <label htmlFor="register-name" className="form-label-luxury">
                Full Name *
              </label>
              <div className="input-icon-wrap">
                <input
                  type="text"
                  id="register-name"
                  className="luxury-form-input"
                  placeholder="e.g. Kunal Sharma"
                  required
                  autoComplete="name"
                  value={registerForm.name}
                  onChange={(event) => setRegisterForm((form) => ({ ...form, name: event.target.value }))}
                />
              </div>
            </div>
            <div className="form-group-luxury">
              <label htmlFor="register-email" className="form-label-luxury">
                Email Address *
              </label>
              <div className="input-icon-wrap">
                <input
                  type="email"
                  id="register-email"
                  className="luxury-form-input"
                  placeholder="e.g. kunal@example.com"
                  required
                  autoComplete="email"
                  value={registerForm.email}
                  onChange={(event) => setRegisterForm((form) => ({ ...form, email: event.target.value }))}
                />
              </div>
            </div>
            <div className="form-group-luxury">
              <label htmlFor="register-phone" className="form-label-luxury">
                Phone Number *
              </label>
              <div className="input-icon-wrap">
                <input
                  type="tel"
                  id="register-phone"
                  className="luxury-form-input"
                  placeholder="e.g. +91 98765 43210"
                  required
                  autoComplete="tel"
                  value={registerForm.phone}
                  onChange={(event) => setRegisterForm((form) => ({ ...form, phone: event.target.value }))}
                />
              </div>
            </div>
            <div className="form-group-luxury">
              <label htmlFor="register-password" className="form-label-luxury">
                Password (min 8 characters) *
              </label>
              <PasswordField
                id="register-password"
                className="luxury-form-input"
                placeholder="Create a secure password"
                minLength={8}
                autoComplete="new-password"
                label="password"
                showStrength
                value={registerForm.password}
                onChange={(event) => setRegisterForm((form) => ({ ...form, password: event.target.value }))}
              />
            </div>
            <button id="register-submit-btn" type="submit" className="btn-primary auth-submit-btn" disabled={submitting}>
              <span>{submitting ? 'Creating Account...' : 'Create Account'}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

// End of AuthModal.jsx

// Component: Tabbed authentication modal supporting login, signup, and password reset.
