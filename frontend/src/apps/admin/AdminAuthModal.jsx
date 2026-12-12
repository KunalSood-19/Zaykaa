import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext.jsx';
import { useTheme } from '../../context/ThemeContext.jsx';
import { showToast } from '../../lib/toast.js';
import PasswordField from '../../components/PasswordField.jsx';
import PasswordResetForm from '../../components/PasswordResetForm.jsx';

const emptyLogin = { email: '', password: '' };

/**
 * Admin sign-in only. There is deliberately no registration tab: admin
 * accounts are provisioned from a trusted shell, never from the browser.
 */
export default function AdminAuthModal({ open }) {
  const { login, logout } = useAuth();
  const { activeTheme, toggleTheme } = useTheme();
  const [tab, setTab] = useState('login');
  const [loginForm, setLoginForm] = useState(emptyLogin);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setError('');
      setNotice('');
    }
  }, [open]);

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
      if (user?.role !== 'admin') {
        logout();
        throw new Error('Access denied: this console is for authorized staff only.');
      }
      setLoginForm(emptyLogin);
      showToast(`Signed in as ${user.name}.`, 'success');
    } catch (err) {
      setError(err.message || 'Sign-in failed. Please check your credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      id="admin-auth-modal"
      className="modal-backdrop active"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-auth-title"
    >
      <div className="modal-card admin-auth-card">
        <div className="modal-header admin-auth-header">
          <button
            type="button"
            className="theme-toggle-btn auth-theme-toggle"
            aria-label="Toggle theme"
            style={{ position: 'absolute', top: '0.25rem', right: '0.25rem' }}
            onClick={toggleTheme}
          >
            <span className="theme-toggle-icon">{activeTheme === 'dark' ? '☀️' : '🌙'}</span>
          </button>
          <div className="brand-logo" style={{ justifyContent: 'center' }}>
            <span className="brand-leaf-icon">🌿</span>
            <span className="brand-name">
              zaykaa<span className="brand-dot">.</span>
            </span>
            <span className="brand-badge admin-badge">Trust Console</span>
          </div>
          <h2 id="admin-auth-title" className="admin-auth-title">
            Trust &amp; Safety Sign-In
          </h2>
          <p className="admin-auth-sub">
            Restricted to authorized personnel. Accounts are provisioned internally and
            never self-registered.
          </p>
        </div>

        <div className="modal-body">
          {tab !== 'reset' && notice && (
            <div className="auth-success-banner" role="status">
              {notice}
            </div>
          )}
          {tab !== 'reset' && error && (
            <div className="error-banner" role="alert">
              {error}
            </div>
          )}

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
          ) : (
            <form onSubmit={handleLogin} noValidate>
              <div className="form-group">
                <label className="form-label" htmlFor="admin-email">
                  Staff Email *
                </label>
                <input
                  type="email"
                  id="admin-email"
                  className="form-input"
                  placeholder="ops@zaykaa.com"
                  required
                  autoComplete="email"
                  value={loginForm.email}
                  onChange={(event) =>
                    setLoginForm((form) => ({ ...form, email: event.target.value }))
                  }
                />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="admin-password">
                  Password *
                </label>
                <PasswordField
                  id="admin-password"
                  className="form-input"
                  placeholder="••••••••"
                  autoComplete="current-password"
                  label="password"
                  value={loginForm.password}
                  onChange={(event) =>
                    setLoginForm((form) => ({ ...form, password: event.target.value }))
                  }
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
                {submitting ? 'Verifying…' : 'Sign In to Console'}
              </button>
            </form>
          )}

          <p className="admin-auth-footnote">
            All moderation actions are attributed to your account and written to an
            append-only audit log.
          </p>
        </div>
      </div>
    </div>
  );
}

// Auth: Admin login only. No self-registration surface exists by design.

// End of AdminAuthModal.jsx
