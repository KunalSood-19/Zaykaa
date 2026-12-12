import { useEffect, useState } from 'react';
import { api } from '../../../lib/api.js';
import { useAuth } from '../../../context/AuthContext.jsx';
import { useCustomerUI } from '../CustomerUI.jsx';

export default function ProfilePage() {
  const { isAuthenticated, user } = useAuth();
  const { openAuth } = useCustomerUI();
  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    street: '',
    city: 'Ludhiana',
    pincode: '141002',
  });
  const [message, setMessage] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isAuthenticated) return;
    api
      .getCustomerProfile()
      .then((response) => {
        const profile = response?.data;
        if (!profile) return;
        const address = (profile.addresses || []).find((row) => row.isDefault) ||
          (profile.addresses || [])[0] ||
          {};
        setForm({
          name: profile.name || '',
          email: profile.email || '',
          phone: profile.phone || '',
          street: address.street || '',
          city: address.city || 'Ludhiana',
          pincode: address.pincode || '141002',
        });
      })
      .catch(() => {
        setForm((current) => ({
          ...current,
          name: user?.name || '',
          email: user?.email || '',
        }));
      });
  }, [isAuthenticated, user]);

  if (!isAuthenticated) {
    return (
      <div className="content-view active-view" id="view-profile">
        <section className="state-container" style={{ marginTop: '3rem' }}>
          <div className="state-icon">👤</div>
          <h3 className="state-title">Sign in to manage your profile</h3>
          <p className="state-message">Update your contact details and default delivery address.</p>
          <button className="btn-primary" type="button" onClick={() => openAuth('login')}>
            Sign In
          </button>
        </section>
      </div>
    );
  }

  const submit = async (event) => {
    event.preventDefault();
    setMessage(null);
    if (!form.name.trim() || !form.phone.trim() || !form.street.trim() || !form.city.trim()) {
      setMessage({ type: 'error', text: 'Please fill in all required profile fields.' });
      return;
    }
    if (!/^\d{6}$/.test(form.pincode.trim())) {
      setMessage({ type: 'error', text: 'PIN code must be exactly 6 digits.' });
      return;
    }
    setSaving(true);
    try {
      await api.updateCustomerProfile({
        name: form.name.trim(),
        phone: form.phone.trim(),
        addresses: [
          {
            street: form.street.trim(),
            city: form.city.trim(),
            pincode: form.pincode.trim(),
            isDefault: true,
          },
        ],
      });
      setMessage({ type: 'success', text: 'Profile updated successfully!' });
    } catch (err) {
      setMessage({ type: 'error', text: err.message || 'Failed to update profile.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="content-view active-view" id="view-profile">
      <section className="section-top-row">
        <div>
          <h1 className="section-heading">Customer Profile</h1>
          <p className="orders-page-sub">
            View and update your personal details and delivery addresses.
          </p>
        </div>
      </section>

      <div
        style={{
          maxWidth: 640,
          marginTop: '1.5rem',
          background: 'var(--color-surface)',
          padding: '2rem',
          borderRadius: 'var(--radius-lg)',
          border: '1px solid var(--color-border)',
          boxShadow: 'var(--shadow-sm)',
        }}
      >
        {message && (
          <div
            id="profile-alert"
            role="status"
            style={{
              padding: '0.75rem 1rem',
              borderRadius: 6,
              marginBottom: '1.25rem',
              fontSize: '0.85rem',
              background: message.type === 'success' ? '#EBF5F0' : '#FDF2F2',
              color: message.type === 'success' ? '#26794C' : '#C53030',
              border: `1px solid ${message.type === 'success' ? '#26794C' : '#C53030'}`,
            }}
          >
            {message.text}
          </div>
        )}

        <form id="profile-edit-form" onSubmit={submit} noValidate>
          <div className="form-group" style={{ marginBottom: '1.25rem' }}>
            <label htmlFor="profile-input-name" className="form-label">
              Full Name *
            </label>
            <input
              type="text"
              id="profile-input-name"
              className="form-input"
              required
              value={form.name}
              onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
            />
          </div>

          <div className="form-grid-2" style={{ marginBottom: '1.25rem' }}>
            <div className="form-group">
              <label htmlFor="profile-input-email" className="form-label">
                Email Address (Read-only)
              </label>
              <input
                type="email"
                id="profile-input-email"
                className="form-input"
                readOnly
                style={{ background: 'var(--color-surface-hover)', cursor: 'not-allowed' }}
                value={form.email}
              />
            </div>
            <div className="form-group">
              <label htmlFor="profile-input-phone" className="form-label">
                Phone Number *
              </label>
              <input
                type="tel"
                id="profile-input-phone"
                className="form-input"
                required
                value={form.phone}
                onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))}
              />
            </div>
          </div>

          <h4
            style={{
              fontSize: 'var(--font-size-sm)',
              fontWeight: 800,
              textTransform: 'uppercase',
              letterSpacing: '0.05em',
              color: 'var(--color-text-muted)',
              marginTop: '1.5rem',
              marginBottom: '0.75rem',
            }}
          >
            Default Delivery Address
          </h4>

          <div className="form-group" style={{ marginBottom: '1rem' }}>
            <label htmlFor="profile-input-street" className="form-label">
              Street Address *
            </label>
            <input
              type="text"
              id="profile-input-street"
              className="form-input"
              required
              value={form.street}
              onChange={(event) => setForm((current) => ({ ...current, street: event.target.value }))}
            />
          </div>

          <div className="form-grid-2" style={{ marginBottom: '1.5rem' }}>
            <div className="form-group">
              <label htmlFor="profile-input-city" className="form-label">
                City *
              </label>
              <input
                type="text"
                id="profile-input-city"
                className="form-input"
                required
                value={form.city}
                onChange={(event) => setForm((current) => ({ ...current, city: event.target.value }))}
              />
            </div>
            <div className="form-group">
              <label htmlFor="profile-input-pincode" className="form-label">
                PIN Code (6 digits) *
              </label>
              <input
                type="text"
                id="profile-input-pincode"
                className="form-input"
                maxLength={6}
                required
                value={form.pincode}
                onChange={(event) => setForm((current) => ({ ...current, pincode: event.target.value }))}
              />
            </div>
          </div>

          <button type="submit" className="btn-primary" style={{ padding: '0.75rem 1.5rem' }} disabled={saving}>
            {saving ? 'Saving...' : 'Save Profile Changes'}
          </button>
        </form>
      </div>
    </div>
  );
}

// Component View: Customer account profile editor managing contact info and delivery addresses.

// End of ProfilePage.jsx
