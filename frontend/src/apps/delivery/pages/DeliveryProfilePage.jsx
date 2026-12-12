import { useEffect, useState } from 'react';
import { api } from '../../../lib/api.js';
import { useDeliveryWorkspace } from '../DeliveryWorkspace.jsx';
import { useTheme } from '../../../context/ThemeContext.jsx';
import { formatDateTime } from '../../../lib/format.js';
import { showToast } from '../../../lib/toast.js';
import { VEHICLE_TYPES } from '../../../lib/deliveryWorkflow.js';

const themeOptions = [
  ['light', '☀️', 'Light Mode', 'Warm Ivory'],
  ['dark', '🌙', 'Dark Mode', 'Obsidian Gold'],
  ['system', '🖥️', 'System Default', 'Follow OS'],
];

export default function DeliveryProfilePage() {
  const { partner, setPartner, loadProfile, updateAvailability, shareLocation } =
    useDeliveryWorkspace();
  const { theme, setTheme } = useTheme();
  const [vehicle, setVehicle] = useState(partner?.vehicleType || 'Motorcycle');
  const [onboardVehicle, setOnboardVehicle] = useState('Motorcycle');
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [locationBusy, setLocationBusy] = useState(false);

  const shareNow = async () => {
    setLocationBusy(true);
    try {
      await shareLocation();
      showToast('Location updated. Nearby orders can now be ranked for you.', 'success');
    } catch {
      showToast('Location permission is needed to share your position.', 'error');
    } finally {
      setLocationBusy(false);
    }
  };

  useEffect(() => {
    if (partner?.vehicleType) setVehicle(partner.vehicleType);
  }, [partner?.vehicleType]);

  if (!partner) {
    const createProfile = async (event) => {
      event.preventDefault();
      setCreating(true);
      try {
        const created = await api.createPartnerProfile({
          vehicleType: onboardVehicle,
          isAvailable: false,
        });
        setPartner(created);
        showToast('Delivery partner profile created! Welcome to Zaykaa.', 'success');
        await loadProfile();
      } catch (err) {
        showToast(err.message || 'Failed to create partner profile', 'error');
      } finally {
        setCreating(false);
      }
    };

    return (
      <section className="delivery-page-view active">
        <div
          style={{
            maxWidth: 580,
            margin: '0 auto',
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border-gold)',
            borderRadius: 'var(--radius-lg)',
            padding: '2.5rem 2rem',
            boxShadow: 'var(--shadow-lg)',
          }}
        >
          <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
            <div style={{ fontSize: '3.5rem', lineHeight: 1, marginBottom: '0.75rem' }}>🌿 🛵</div>
            <div className="badge badge-gold-leaf" style={{ marginBottom: '0.5rem' }}>
              Zaykaa Gold Leaf Delivery Fleet
            </div>
            <h2 style={{ fontSize: '1.75rem', marginBottom: '0.5rem' }}>Join Zaykaa Courier Network</h2>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.95rem' }}>
              Complete your courier profile to start receiving order deliveries and servicing local
              restaurants.
            </p>
          </div>

          <form onSubmit={createProfile}>
            <div className="form-group">
              <label className="form-label" htmlFor="onboard-vehicle">
                Select Your Delivery Vehicle <span className="required">*</span>
              </label>
              <select
                id="onboard-vehicle"
                className="form-select"
                required
                value={onboardVehicle}
                onChange={(event) => setOnboardVehicle(event.target.value)}
              >
                {VEHICLE_TYPES.map((type) => (
                  <option value={type} key={type}>
                    {type}
                  </option>
                ))}
              </select>
              <span className="form-hint">
                Vehicle classification determines delivery dispatch eligibility
              </span>
            </div>

            <div
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderRadius: 'var(--radius-md)',
                padding: '1rem',
                margin: '1.5rem 0',
                fontSize: '0.85rem',
                color: 'var(--text-secondary)',
                lineHeight: 1.5,
                borderLeft: '3px solid var(--brand-primary)',
              }}
            >
              ℹ️ <strong>Courier Note:</strong> Your account starts in an <em>Offline</em> status by
              default. Once registered, switch duty to Online in the top header whenever you are
              ready to accept orders.
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              style={{ width: '100%', padding: '0.85rem', fontSize: '1rem' }}
              disabled={creating}
            >
              {creating ? 'Registering...' : 'Register as Delivery Partner'}
            </button>
          </form>
        </div>
      </section>
    );
  }

  const isOnline = partner.isAvailable === true;
  const hasActiveOrder = Boolean(partner.activeOrderId);

  const handleAvailability = async (next) => {
    setToggling(true);
    try {
      await updateAvailability(next);
    } finally {
      setToggling(false);
    }
  };

  const saveVehicle = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const updated = await api.updatePartnerProfile({ vehicleType: vehicle });
      setPartner(updated);
      showToast(`Vehicle updated to ${vehicle}`, 'success');
    } catch (err) {
      showToast(err.message || 'Failed to update vehicle', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="delivery-page-view active">
      <div style={{ maxWidth: 680, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
        <div
          style={{
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border-gold)',
            borderRadius: 'var(--radius-lg)',
            padding: '1.5rem',
            display: 'flex',
            alignItems: 'center',
            gap: '1.25rem',
            boxShadow: 'var(--shadow-sm)',
          }}
        >
          <div className="partner-avatar" style={{ width: 60, height: 60, fontSize: '1.75rem' }}>
            🛵
          </div>
          <div style={{ flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <h2 style={{ fontSize: '1.5rem', fontWeight: 800 }}>Fleet Partner</h2>
              <span className={`badge ${isOnline ? 'badge-accepted' : 'badge-placed'}`}>
                {isOnline ? 'Online for Duty' : 'Currently Offline'}
              </span>
            </div>
            <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: '0.25rem' }}>
              Partner ID: <code style={{ fontFamily: 'var(--font-mono)' }}>{partner.id}</code> • Joined{' '}
              {formatDateTime(partner.createdAt)}
            </div>
          </div>
        </div>

        <div className="settings-section-card">
          <h3 style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: '0.5rem' }}>Duty Availability</h3>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginBottom: '1.25rem' }}>
            When Online, you can discover and claim orders in the Available Orders pool.
          </p>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              backgroundColor: 'var(--bg-surface)',
              padding: '1rem 1.25rem',
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border-subtle)',
              gap: '1rem',
            }}
          >
            <div>
              <div style={{ fontWeight: 700, color: 'var(--text-main)' }}>Duty Status</div>
              <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                {hasActiveOrder
                  ? '🔒 Cannot switch availability while delivering an active order.'
                  : isOnline
                    ? 'You are receiving delivery requests.'
                    : 'You are currently off duty.'}
              </div>
            </div>

            <label className="switch-label">
              <div className="switch">
                <input
                  type="checkbox"
                  checked={isOnline}
                  disabled={hasActiveOrder || toggling}
                  onChange={(event) => handleAvailability(event.target.checked)}
                />
                <span className="switch-slider" />
              </div>
              <span style={{ fontWeight: 700 }}>{isOnline ? 'Online' : 'Offline'}</span>
            </label>
          </div>
        </div>

        <div className="settings-section-card">
          <h3 style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: '0.5rem' }}>Live Location</h3>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginBottom: '1.25rem' }}>
            Optional. Sharing your position lets us rank nearby pickups first and lets customers
            follow an active delivery. You can stop sharing at any time.
          </p>

          <div className="location-status-row">
            <div>
              <div style={{ fontWeight: 700, color: 'var(--text-main)' }}>
                {partner.currentLocation ? 'Location shared' : 'Location not shared'}
              </div>
              <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                {partner.currentLocation && partner.locationUpdatedAt
                  ? `Last updated ${formatDateTime(partner.locationUpdatedAt)}`
                  : 'Enable location access to improve dispatch accuracy.'}
              </div>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={locationBusy}
              onClick={shareNow}
            >
              {locationBusy ? 'Locating…' : partner.currentLocation ? 'Update location' : 'Share location'}
            </button>
          </div>
        </div>

        <div className="settings-section-card">
          <h3 style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: '0.5rem' }}>Vehicle Settings</h3>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginBottom: '1.25rem' }}>
            Update your registered mode of transportation.
          </p>

          <form onSubmit={saveVehicle}>
            <div className="form-group">
              <label className="form-label" htmlFor="edit-vehicle">
                Vehicle Type <span className="required">*</span>
              </label>
              <select
                id="edit-vehicle"
                className="form-select"
                required
                value={vehicle}
                onChange={(event) => setVehicle(event.target.value)}
              >
                {VEHICLE_TYPES.map((type) => (
                  <option value={type} key={type}>
                    {type}
                  </option>
                ))}
              </select>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '1.25rem' }}>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Saving...' : 'Save Vehicle Changes'}
              </button>
            </div>
          </form>
        </div>

        <div className="settings-section-card">
          <h3 style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: '0.5rem' }}>Appearance Theme</h3>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginBottom: '1rem' }}>
            Choose between Gold Leaf Ivory (Light), Obsidian Charcoal (Dark), or sync with your
            system preference.
          </p>

          <div className="theme-options-grid" role="group" aria-label="Theme Selection">
            {themeOptions.map(([value, icon, label, hint]) => (
              <button
                key={value}
                type="button"
                className={`theme-option-btn ${theme === value ? 'active' : ''}`}
                onClick={() => {
                  setTheme(value);
                  showToast(`Theme changed to ${value} mode`, 'info');
                }}
              >
                <span style={{ fontSize: '1.25rem' }}>{icon}</span>
                <span>{label}</span>
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>{hint}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="settings-section-card">
          <h3 style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: '1rem' }}>Lifetime Record</h3>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '1rem' }}>
            <div
              style={{
                backgroundColor: 'var(--bg-surface)',
                padding: '1.15rem',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <div
                style={{
                  fontSize: '0.75rem',
                  textTransform: 'uppercase',
                  color: 'var(--text-muted)',
                  fontWeight: 600,
                }}
              >
                Completed Drops
              </div>
              <div style={{ fontSize: '1.6rem', fontWeight: 800, color: 'var(--status-delivered-text)', marginTop: '0.25rem' }}>
                {partner.totalDeliveries || 0}
              </div>
            </div>
            <div
              style={{
                backgroundColor: 'var(--bg-surface)',
                padding: '1.15rem',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border-subtle)',
              }}
            >
              <div
                style={{
                  fontSize: '0.75rem',
                  textTransform: 'uppercase',
                  color: 'var(--text-muted)',
                  fontWeight: 600,
                }}
              >
                Active Order
              </div>
              <div
                style={{
                  fontSize: '1.1rem',
                  fontWeight: 700,
                  color: 'var(--text-main)',
                  fontFamily: 'var(--font-mono)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  marginTop: '0.25rem',
                }}
              >
                {partner.activeOrderId ? `${partner.activeOrderId.slice(0, 16)}...` : 'None (Idle)'}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

// Component View: Delivery courier profile settings displaying vehicle type and active status.

// End of DeliveryProfilePage.jsx
