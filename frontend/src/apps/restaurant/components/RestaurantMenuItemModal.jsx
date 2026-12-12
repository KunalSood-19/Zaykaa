import { useEffect, useState } from 'react';
import { rupeesToPaise } from '../../../lib/format.js';
import { showToast } from '../../../lib/toast.js';

const emptyForm = {
  name: '',
  category: 'Main Course',
  price: '',
  description: '',
  imageUrl: '',
  dietaryType: 'nonveg',
  isAvailable: true,
};

const dietaryOptions = [
  ['veg', 'Vegetarian'],
  ['nonveg', 'Non-Vegetarian'],
  ['egg', 'Eggetarian'],
  ['vegan', 'Vegan'],
  ['jain', 'Jain'],
];

const VEG_TYPES = new Set(['veg', 'vegan', 'jain']);

export default function RestaurantMenuItemModal({ open, item, saving, onClose, onSave }) {
  const [form, setForm] = useState(emptyForm);

  useEffect(() => {
    if (!open) return;
    if (item) {
      setForm({
        name: item.name || '',
        category: item.category || 'Main Course',
        price: ((item.price || 0) / 100).toFixed(2),
        description: item.description || '',
        imageUrl: item.imageUrl || '',
        dietaryType: item.dietaryType || (item.isVeg ? 'veg' : 'nonveg'),
        isAvailable: item.isAvailable !== false,
      });
    } else {
      setForm(emptyForm);
    }
  }, [open, item]);

  if (!open) return null;

  const submit = (event) => {
    event.preventDefault();
    const name = form.name.trim();
    if (name.length < 2 || name.length > 80) {
      showToast('Dish title must be between 2 and 80 characters', 'error');
      return;
    }
    const price = rupeesToPaise(form.price);
    if (!price || price <= 0) {
      showToast('Please enter a valid positive price in Rupees', 'error');
      return;
    }
    onSave({
      name,
      category: form.category,
      price,
      description: form.description.trim(),
      ...(form.imageUrl.trim() ? { imageUrl: form.imageUrl.trim() } : {}),
      dietaryType: form.dietaryType,
      isVeg: VEG_TYPES.has(form.dietaryType),
      isAvailable: form.isAvailable,
    });
  };

  return (
    <div
      className="modal-backdrop active"
      role="dialog"
      aria-modal="true"
      aria-labelledby="menu-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <div className="modal-card">
        <div className="modal-header">
          <h3 className="modal-title" id="menu-modal-title">
            {item ? 'Edit Menu Item' : 'Add New Dish'}
          </h3>
          <button type="button" className="modal-close" aria-label="Close modal" onClick={onClose}>
            ×
          </button>
        </div>
        <form onSubmit={submit} noValidate>
          <div className="modal-body">
            <div className="form-group">
              <label className="form-label" htmlFor="item-name">Dish Name *</label>
              <input
                type="text"
                id="item-name"
                className="form-input"
                placeholder="e.g., Paneer Butter Masala"
                required
                minLength={2}
                maxLength={80}
                value={form.name}
                onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
              />
            </div>

            <div className="form-grid-2">
              <div className="form-group">
                <label className="form-label" htmlFor="item-category">Category *</label>
                <select
                  id="item-category"
                  className="form-select"
                  required
                  value={form.category}
                  onChange={(event) => setForm((current) => ({ ...current, category: event.target.value }))}
                >
                  <option value="Starters">Starters</option>
                  <option value="Main Course">Main Course</option>
                  <option value="Breads">Breads</option>
                  <option value="Desserts">Desserts</option>
                  <option value="Beverages">Beverages</option>
                </select>
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="item-price">Price in Rupees (₹) *</label>
                <input
                  type="number"
                  id="item-price"
                  className="form-input"
                  placeholder="280.00"
                  step="0.50"
                  min="1"
                  required
                  value={form.price}
                  onChange={(event) => setForm((current) => ({ ...current, price: event.target.value }))}
                />
                <span className="form-hint">Stored as integer paise on backend</span>
              </div>
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="item-desc">Description</label>
              <textarea
                id="item-desc"
                className="form-textarea"
                placeholder="Cottage cheese simmered in rich cashew tomato gravy..."
                maxLength={300}
                value={form.description}
                onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="item-image">Image URL</label>
              <input
                type="url"
                id="item-image"
                className="form-input"
                placeholder="https://images.unsplash.com/..."
                value={form.imageUrl}
                onChange={(event) => setForm((current) => ({ ...current, imageUrl: event.target.value }))}
              />
            </div>

            <div className="form-group" style={{ marginTop: '0.5rem' }}>
              <label className="form-label" htmlFor="item-dietary">Food Classification *</label>
              <select
                id="item-dietary"
                className="form-select"
                required
                value={form.dietaryType}
                onChange={(event) =>
                  setForm((current) => ({ ...current, dietaryType: event.target.value }))
                }
              >
                {dietaryOptions.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              <span className="form-hint">
                Shown to customers in Veg/Non-Veg discovery filters.
              </span>
            </div>

            <div className="form-group" style={{ marginTop: '0.5rem' }}>
              <label className="switch-label">
                <div className="switch">
                  <input
                    type="checkbox"
                    checked={form.isAvailable}
                    onChange={(event) =>
                      setForm((current) => ({ ...current, isAvailable: event.target.checked }))
                    }
                  />
                  <span className="switch-slider" />
                </div>
                <span>Dish available for orders (In Stock)</span>
              </label>
            </div>
          </div>

          <div className="modal-footer">
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving...' : item ? 'Update Dish' : 'Save Dish'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// End of RestaurantMenuItemModal.jsx
