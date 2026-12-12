import { useEffect, useState } from 'react';
import { api } from '../../../lib/api.js';
import { useRestaurantWorkspace } from '../RestaurantWorkspace.jsx';
import { useTheme } from '../../../context/ThemeContext.jsx';
import { showToast } from '../../../lib/toast.js';

const themeOptions = [
  ['light', '☀️', 'Light Mode', 'Warm Ivory'],
  ['dark', '🌙', 'Dark Mode', 'Obsidian Gold'],
  ['system', '🖥️', 'System Default', 'Follow OS'],
];

const emptyOnboarding = {
  name: '',
  description: '',
  cuisineTypes: '',
  street: '',
  city: '',
  pincode: '',
  phone: '',
  imageUrl: '',
};

function restaurantToForm(restaurant) {
  const address = restaurant?.address || {};
  return {
    name: restaurant?.name || '',
    description: restaurant?.description || '',
    cuisineTypes: Array.isArray(restaurant?.cuisineTypes)
      ? restaurant.cuisineTypes.join(', ')
      : '',
    street: address.street || '',
    city: address.city || '',
    pincode: address.pincode || '',
    phone: restaurant?.phone || '',
    imageUrl: restaurant?.imageUrl || '',
  };
}

export default function RestaurantProfilePage() {
  const { restaurant, setRestaurant, loadProfile } = useRestaurantWorkspace();
  const { theme, setTheme } = useTheme();
  const [form, setForm] = useState(() => restaurantToForm(restaurant));
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  const [onboarding, setOnboarding] = useState(emptyOnboarding);
  const [locationBusy, setLocationBusy] = useState(false);
  const [manualCoords, setManualCoords] = useState({ latitude: '', longitude: '' });

  useEffect(() => {
    setForm(restaurantToForm(restaurant));
  }, [restaurant]);

  useEffect(() => {
    const location = restaurant?.location;
    setManualCoords({
      latitude: location?.latitude != null ? String(location.latitude) : '',
      longitude: location?.longitude != null ? String(location.longitude) : '',
    });
  }, [restaurant?.location]);

  const saveKitchenLocation = async (location) => {
    const updated = await api.updateMyRestaurant({ location });
    setRestaurant(updated);
  };

  // The kitchen is stationary, so the owner only needs to capture it once. The
  // browser prompt is opt-in; declining falls back to pincode/city estimates.
  const useCurrentKitchenLocation = () => {
    if (!navigator.geolocation) {
      showToast('This browser cannot share a location. Enter coordinates instead.', 'error');
      return;
    }
    setLocationBusy(true);
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        try {
          await saveKitchenLocation({
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
          });
          showToast('Kitchen location saved. Delivery estimates are now GPS-based.', 'success');
        } catch (err) {
          showToast(err.message || 'Failed to save kitchen location', 'error');
        } finally {
          setLocationBusy(false);
        }
      },
      () => {
        setLocationBusy(false);
        showToast('Location permission was denied. You can enter coordinates manually.', 'error');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  };

  const saveManualKitchenLocation = async (event) => {
    event.preventDefault();
    const latitude = Number(manualCoords.latitude);
    const longitude = Number(manualCoords.longitude);
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
      showToast('Latitude must be a number between -90 and 90', 'error');
      return;
    }
    if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      showToast('Longitude must be a number between -180 and 180', 'error');
      return;
    }
    setLocationBusy(true);
    try {
      await saveKitchenLocation({ latitude, longitude });
      showToast('Kitchen location saved.', 'success');
    } catch (err) {
      showToast(err.message || 'Failed to save kitchen location', 'error');
    } finally {
      setLocationBusy(false);
    }
  };

  const clearKitchenLocation = async () => {
    setLocationBusy(true);
    try {
      await saveKitchenLocation(null);
      showToast('Kitchen location removed. Estimates fall back to your pincode.', 'info');
    } catch (err) {
      showToast(err.message || 'Failed to remove kitchen location', 'error');
    } finally {
      setLocationBusy(false);
    }
  };

  const updateField = (field) => (event) => {
    setForm((current) => ({ ...current, [field]: event.target.value }));
  };

  const parseCuisines = (value) =>
    value
      .split(',')
      .map((row) => row.trim())
      .filter(Boolean);

  const validate = (values) => {
    if (!values.name.trim() || values.name.trim().length < 3) {
      showToast('Restaurant name must be at least 3 characters', 'error');
      return false;
    }
    if (!values.street.trim() || values.street.trim().length < 3) {
      showToast('Please enter a valid street address', 'error');
      return false;
    }
    if (!values.city.trim()) {
      showToast('Please enter a city', 'error');
      return false;
    }
    if (!/^[1-9][0-9]{5}$/.test(values.pincode.trim())) {
      showToast('Pincode must be 6 digits and cannot start with 0', 'error');
      return false;
    }
    if (!values.phone.trim()) {
      showToast('Please enter a contact phone number', 'error');
      return false;
    }
    if (parseCuisines(values.cuisineTypes).length === 0) {
      showToast('Please add at least one cuisine type', 'error');
      return false;
    }
    return true;
  };

  const createRestaurant = async (event) => {
    event.preventDefault();
    if (!validate(onboarding)) return;
    setCreating(true);
    try {
      const created = await api.createRestaurant({
        name: onboarding.name.trim(),
        ...(onboarding.description.trim() ? { description: onboarding.description.trim() } : {}),
        cuisineTypes: parseCuisines(onboarding.cuisineTypes),
        address: {
          street: onboarding.street.trim(),
          city: onboarding.city.trim(),
          pincode: onboarding.pincode.trim(),
        },
        phone: onboarding.phone.trim(),
        ...(onboarding.imageUrl.trim() ? { imageUrl: onboarding.imageUrl.trim() } : {}),
      });
      setRestaurant(created);
      setOnboarding(emptyOnboarding);
      showToast('Restaurant profile created successfully!', 'success');
    } catch (err) {
      showToast(err.message || 'Failed to create restaurant profile', 'error');
    } finally {
      setCreating(false);
    }
  };

  const saveProfile = async (event) => {
    event.preventDefault();
    if (!validate(form)) return;
    setSaving(true);
    try {
      const updated = await api.updateMyRestaurant({
        name: form.name.trim(),
        description: form.description.trim(),
        cuisineTypes: parseCuisines(form.cuisineTypes),
        address: {
          street: form.street.trim(),
          city: form.city.trim(),
          pincode: form.pincode.trim(),
        },
        phone: form.phone.trim(),
        imageUrl: form.imageUrl.trim() || null,
      });
      setRestaurant(updated);
      showToast('Restaurant profile updated successfully!', 'success');
    } catch (err) {
      showToast(err.message || 'Failed to update restaurant profile', 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleKitchen = async () => {
    if (!restaurant) return;
    const nextStatus = restaurant.isOpen === false;
    try {
      const updated = await api.updateMyRestaurant({ isOpen: nextStatus });
      setRestaurant(updated);
      showToast(nextStatus ? 'Kitchen is now OPEN for customer orders' : 'Kitchen is now CLOSED', 'info');
    } catch (err) {
      showToast(err.message || 'Failed to update kitchen status', 'error');
      loadProfile();
    }
  };

  if (!restaurant) {
    return (
      <section className="page-view active">
        <div
          style={{
            maxWidth: 680,
            margin: '0 auto',
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border-gold)',
            borderRadius: 'var(--radius-lg)',
            padding: '2.5rem 2rem',
            boxShadow: 'var(--shadow-lg)',
          }}
        >
          <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
            <div style={{ fontSize: '3.5rem', lineHeight: 1, marginBottom: '0.75rem' }}>🌿 🏪</div>
            <div className="badge badge-gold-leaf" style={{ marginBottom: '0.5rem' }}>
              Zaykaa Gold Leaf Kitchen Network
            </div>
            <h2 style={{ fontSize: '1.75rem', marginBottom: '0.5rem' }}>Register Your Restaurant</h2>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.95rem' }}>
              Set up your restaurant profile on Zaykaa to start publishing your menu and receiving
              customer orders.
            </p>
          </div>

          <form onSubmit={createRestaurant} noValidate>
            <div className="form-group">
              <label className="form-label" htmlFor="onboard-name">Restaurant Name *</label>
              <input
                type="text"
                id="onboard-name"
                className="form-input"
                placeholder="e.g., Royal Spice Symphony"
                required
                minLength={3}
                maxLength={100}
                value={onboarding.name}
                onChange={(event) => setOnboarding((current) => ({ ...current, name: event.target.value }))}
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="onboard-desc">Description</label>
              <textarea
                id="onboard-desc"
                className="form-textarea"
                placeholder="Share a few words about your signature culinary dishes and kitchen history..."
                maxLength={300}
                value={onboarding.description}
                onChange={(event) =>
                  setOnboarding((current) => ({ ...current, description: event.target.value }))
                }
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="onboard-cuisines">Cuisine Types (comma separated) *</label>
              <input
                type="text"
                id="onboard-cuisines"
                className="form-input"
                placeholder="North Indian, Mughlai, Biryani"
                required
                value={onboarding.cuisineTypes}
                onChange={(event) =>
                  setOnboarding((current) => ({ ...current, cuisineTypes: event.target.value }))
                }
              />
              <span className="form-hint">Separate multiple cuisines with commas</span>
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="onboard-street">Street Address *</label>
              <input
                type="text"
                id="onboard-street"
                className="form-input"
                placeholder="123 Palace Road, Indiranagar"
                required
                minLength={3}
                maxLength={150}
                value={onboarding.street}
                onChange={(event) => setOnboarding((current) => ({ ...current, street: event.target.value }))}
              />
            </div>

            <div className="form-grid-2">
              <div className="form-group">
                <label className="form-label" htmlFor="onboard-city">City *</label>
                <input
                  type="text"
                  id="onboard-city"
                  className="form-input"
                  placeholder="Bengaluru"
                  required
                  value={onboarding.city}
                  onChange={(event) => setOnboarding((current) => ({ ...current, city: event.target.value }))}
                />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="onboard-pincode">Pincode (6 digits) *</label>
                <input
                  type="text"
                  id="onboard-pincode"
                  className="form-input"
                  placeholder="560001"
                  required
                  maxLength={6}
                  value={onboarding.pincode}
                  onChange={(event) =>
                    setOnboarding((current) => ({ ...current, pincode: event.target.value }))
                  }
                />
              </div>
            </div>

            <div className="form-grid-2">
              <div className="form-group">
                <label className="form-label" htmlFor="onboard-phone">Phone Number *</label>
                <input
                  type="tel"
                  id="onboard-phone"
                  className="form-input"
                  placeholder="+91 98765 43210"
                  required
                  value={onboarding.phone}
                  onChange={(event) => setOnboarding((current) => ({ ...current, phone: event.target.value }))}
                />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="onboard-img">Banner Image URL</label>
                <input
                  type="url"
                  id="onboard-img"
                  className="form-input"
                  placeholder="https://images.unsplash.com/..."
                  value={onboarding.imageUrl}
                  onChange={(event) =>
                    setOnboarding((current) => ({ ...current, imageUrl: event.target.value }))
                  }
                />
              </div>
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              style={{ width: '100%', marginTop: '1rem', padding: '0.85rem', fontSize: '1rem' }}
              disabled={creating}
            >
              {creating ? 'Creating...' : 'Create Restaurant Profile'}
            </button>
          </form>
        </div>
      </section>
    );
  }

  const isOpen = restaurant.isOpen !== false;

  return (
    <section className="page-view active">
      <div className="profile-container">
        <img
          className="profile-banner"
          src={restaurant.imageUrl || '/images/khazana-palace.jpg'}
          alt={restaurant.name}
          onError={(event) => {
            event.currentTarget.onerror = null;
            event.currentTarget.src = '/images/khazana-palace.jpg';
          }}
        />

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            marginBottom: '1.5rem',
            flexWrap: 'wrap',
            gap: '1rem',
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <h2 style={{ fontSize: '1.6rem', fontWeight: 800, color: 'var(--text-main)' }}>
                {restaurant.name}
              </h2>
              <span className={`status-indicator ${isOpen ? 'open' : 'closed'}`}>
                <span className="indicator-dot" />
                <span className="indicator-text">
                  {isOpen ? 'Kitchen Open' : 'Kitchen Closed'}
                </span>
              </span>
            </div>
            <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: '0.35rem' }}>
              Restaurant ID: <code style={{ fontFamily: 'var(--font-mono)' }}>{restaurant.id}</code> •{' '}
              Cuisines: {restaurant.cuisineTypes?.join(', ') || 'Multi-cuisine'}
            </div>
          </div>

          <button
            type="button"
            className={`btn ${isOpen ? 'btn-danger' : 'btn-success'}`}
            onClick={toggleKitchen}
          >
            {isOpen ? 'Close Kitchen for Orders' : 'Open Kitchen for Orders'}
          </button>
        </div>

        <form onSubmit={saveProfile} noValidate>
          <div className="form-group">
            <label className="form-label" htmlFor="edit-name">Restaurant Name *</label>
            <input
              type="text"
              id="edit-name"
              className="form-input"
              value={form.name}
              required
              minLength={3}
              maxLength={100}
              onChange={updateField('name')}
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="edit-desc">Description</label>
            <textarea
              id="edit-desc"
              className="form-textarea"
              maxLength={300}
              value={form.description}
              onChange={updateField('description')}
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="edit-cuisines">Cuisine Types (comma separated) *</label>
            <input
              type="text"
              id="edit-cuisines"
              className="form-input"
              value={form.cuisineTypes}
              required
              onChange={updateField('cuisineTypes')}
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="edit-street">Street Address *</label>
            <input
              type="text"
              id="edit-street"
              className="form-input"
              value={form.street}
              required
              onChange={updateField('street')}
            />
          </div>

          <div className="form-grid-2">
            <div className="form-group">
              <label className="form-label" htmlFor="edit-city">City *</label>
              <input
                type="text"
                id="edit-city"
                className="form-input"
                value={form.city}
                required
                onChange={updateField('city')}
              />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="edit-pincode">Pincode (6 digits) *</label>
              <input
                type="text"
                id="edit-pincode"
                className="form-input"
                value={form.pincode}
                required
                maxLength={6}
                onChange={updateField('pincode')}
              />
            </div>
          </div>

          <div className="form-grid-2">
            <div className="form-group">
              <label className="form-label" htmlFor="edit-phone">Phone Number *</label>
              <input
                type="tel"
                id="edit-phone"
                className="form-input"
                value={form.phone}
                required
                onChange={updateField('phone')}
              />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="edit-img">Banner Image URL</label>
              <input
                type="url"
                id="edit-img"
                className="form-input"
                value={form.imageUrl}
                placeholder="https://images.unsplash.com/..."
                onChange={updateField('imageUrl')}
              />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.5rem' }}>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving...' : 'Save Profile Changes'}
            </button>
          </div>
        </form>

        <div className="settings-section-card">
          <h3 style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: '0.5rem' }}>
            Kitchen Location
          </h3>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem', marginBottom: '1rem' }}>
            Optional. Sharing your kitchen&apos;s coordinates puts it on the customer&apos;s live
            delivery map and makes the ETA GPS-accurate instead of a pincode estimate. Only your
            own customers see it, and only while their order is active.
          </p>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '1rem',
              flexWrap: 'wrap',
              marginBottom: '1rem',
            }}
          >
            <div>
              <div style={{ fontWeight: 700, color: 'var(--text-main)' }}>
                {restaurant.location ? 'Location shared' : 'Location not shared'}
              </div>
              <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                {restaurant.location
                  ? `${Number(restaurant.location.latitude).toFixed(5)}, ${Number(
                      restaurant.location.longitude
                    ).toFixed(5)}`
                  : 'Delivery estimates currently use your pincode and city.'}
              </div>
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={locationBusy}
                onClick={useCurrentKitchenLocation}
              >
                {locationBusy ? 'Locating…' : 'Use my current location'}
              </button>
              {restaurant.location && (
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={locationBusy}
                  onClick={clearKitchenLocation}
                >
                  Remove
                </button>
              )}
            </div>
          </div>

          <details>
            <summary
              style={{ cursor: 'pointer', fontSize: '0.9rem', color: 'var(--text-secondary)' }}
            >
              Enter coordinates manually
            </summary>
            <form onSubmit={saveManualKitchenLocation} noValidate style={{ marginTop: '1rem' }}>
              <div className="form-grid-2">
                <div className="form-group">
                  <label className="form-label" htmlFor="kitchen-latitude">Latitude</label>
                  <input
                    type="number"
                    id="kitchen-latitude"
                    className="form-input"
                    step="any"
                    min={-90}
                    max={90}
                    placeholder="12.9352"
                    value={manualCoords.latitude}
                    onChange={(event) =>
                      setManualCoords((current) => ({ ...current, latitude: event.target.value }))
                    }
                  />
                </div>
                <div className="form-group">
                  <label className="form-label" htmlFor="kitchen-longitude">Longitude</label>
                  <input
                    type="number"
                    id="kitchen-longitude"
                    className="form-input"
                    step="any"
                    min={-180}
                    max={180}
                    placeholder="77.6245"
                    value={manualCoords.longitude}
                    onChange={(event) =>
                      setManualCoords((current) => ({ ...current, longitude: event.target.value }))
                    }
                  />
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button type="submit" className="btn btn-secondary" disabled={locationBusy}>
                  Save coordinates
                </button>
              </div>
            </form>
          </details>
        </div>

        <div className="settings-section-card">
          <h3 style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: '0.5rem' }}>
            Appearance Theme
          </h3>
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
      </div>
    </section>
  );
}

// Component View: Restaurant settings view for managing opening hours, contact info, and delivery range.

// End of RestaurantProfilePage.jsx
