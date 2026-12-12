import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../../lib/api.js';
import { useRestaurantWorkspace } from '../RestaurantWorkspace.jsx';
import { formatPaise } from '../../../lib/format.js';
import { showToast } from '../../../lib/toast.js';
import RestaurantMenuItemModal from '../components/RestaurantMenuItemModal.jsx';

const categories = ['All', 'Starters', 'Main Course', 'Breads', 'Desserts', 'Beverages'];

const dietaryLabels = {
  veg: 'Veg',
  nonveg: 'Non-Veg',
  egg: 'Egg',
  vegan: 'Vegan',
  jain: 'Jain',
};

export default function RestaurantMenuPage() {
  const { restaurant } = useRestaurantWorkspace();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [category, setCategory] = useState('All');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [saving, setSaving] = useState(false);
  const [pendingId, setPendingId] = useState(null);

  const loadMenu = useCallback(async () => {
    if (!restaurant?.id) {
      setItems([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const rows = await api.getOwnerMenu(restaurant.id);
      setItems(Array.isArray(rows) ? rows : []);
      setError(null);
    } catch (err) {
      setError(err);
      showToast(err.message || 'Failed to load menu items', 'error');
    } finally {
      setLoading(false);
    }
  }, [restaurant?.id]);

  useEffect(() => {
    loadMenu();
  }, [loadMenu]);

  const visible = useMemo(() => {
    let filtered = items;
    if (category !== 'All') filtered = filtered.filter((item) => item.category === category);
    const query = search.trim().toLowerCase();
    if (query) filtered = filtered.filter((item) => (item.name || '').toLowerCase().includes(query));
    return filtered;
  }, [items, category, search]);

  const openAdd = () => {
    setEditingItem(null);
    setModalOpen(true);
  };

  const openEdit = (item) => {
    setEditingItem(item);
    setModalOpen(true);
  };

  const saveItem = async (payload) => {
    if (!restaurant?.id) {
      showToast('Please create a restaurant profile before adding menu items', 'error');
      return;
    }
    setSaving(true);
    try {
      if (editingItem) {
        await api.updateMenuItem(restaurant.id, editingItem.id, payload);
        showToast('Menu item updated successfully', 'success');
      } else {
        await api.createMenuItem(restaurant.id, payload);
        showToast('Menu item added successfully', 'success');
      }
      setModalOpen(false);
      setEditingItem(null);
      await loadMenu();
    } catch (err) {
      showToast(err.message || 'Failed to save menu item', 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleAvailability = async (item, isAvailable) => {
    if (!restaurant?.id) return;
    setPendingId(item.id);
    setItems((current) =>
      current.map((row) => (row.id === item.id ? { ...row, isAvailable } : row))
    );
    try {
      await api.setMenuItemAvailability(restaurant.id, item.id, isAvailable);
      showToast(`'${item.name}' is now ${isAvailable ? 'In Stock' : 'Out of Stock'}`, 'info');
    } catch (err) {
      showToast(err.message || 'Failed to update availability', 'error');
      setItems((current) =>
        current.map((row) => (row.id === item.id ? { ...row, isAvailable: !isAvailable } : row))
      );
    } finally {
      setPendingId(null);
    }
  };

  const deleteItem = async (item) => {
    if (!restaurant?.id) return;
    if (
      !window.confirm(
        `Are you sure you want to permanently delete "${item.name}" from your menu?`
      )
    ) {
      return;
    }
    setPendingId(item.id);
    try {
      await api.deleteMenuItem(restaurant.id, item.id);
      showToast(`"${item.name}" deleted`, 'success');
      setItems((current) => current.filter((row) => row.id !== item.id));
    } catch (err) {
      showToast(err.message || 'Failed to delete dish', 'error');
    } finally {
      setPendingId(null);
    }
  };

  return (
    <section className="page-view active">
      <div className="menu-toolbar">
        <div className="status-tabs" role="tablist">
          {categories.map((name) => (
            <button
              key={name}
              type="button"
              className={`status-tab menu-category-tab ${category === name ? 'active' : ''}`}
              onClick={() => setCategory(name)}
            >
              {name === 'All' ? 'All Dishes' : name}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <div className="search-box">
            <span className="search-icon">🔍</span>
            <input
              type="text"
              className="form-input"
              placeholder="Search dishes by name..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>

          <button type="button" className="btn btn-primary" onClick={openAdd}>
            <span>+ Add Dish</span>
          </button>
        </div>
      </div>

      <div className="menu-grid">
        {loading && (
          <div className="loading-block">
            <span className="spinner" />
            <span>Loading menu catalog...</span>
          </div>
        )}

        {!loading && error && items.length === 0 && (
          <div className="empty-state">
            <span className="empty-state-icon">⚠️</span>
            <div className="empty-state-title">Unable to load menu</div>
            <div className="empty-state-desc">{error.message}</div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={loadMenu}>
              Try Again
            </button>
          </div>
        )}

        {!loading && !error && visible.length === 0 && (
          <div className="empty-state" style={{ gridColumn: '1 / -1' }}>
            <span className="empty-state-icon">🍽️</span>
            <div className="empty-state-title">No menu items found</div>
            <div className="empty-state-desc">
              {search || category !== 'All'
                ? 'Try adjusting your search or category filter.'
                : 'Add your first dish to start receiving orders.'}
            </div>
            {!search && category === 'All' && (
              <button type="button" className="btn btn-primary" onClick={openAdd}>
                Add First Dish
              </button>
            )}
          </div>
        )}

        {!loading &&
          visible.map((item) => {
            const isAvailable = item.isAvailable !== false;
            return (
              <article className="menu-card" key={item.id}>
                <img
                  className="menu-card-img"
                  src={item.imageUrl || '/images/hero-dish.jpg'}
                  alt={item.name}
                  onError={(event) => {
                    event.currentTarget.onerror = null;
                    event.currentTarget.src = '/images/hero-dish.jpg';
                  }}
                />
                <div className="menu-card-content">
                  <div className="menu-card-header">
                    <div>
                      <span className="dish-category">{item.category}</span>
                      <span
                        className={`dietary-badge is-${item.dietaryType || (item.isVeg ? 'veg' : 'nonveg')}`}
                      >
                        {dietaryLabels[item.dietaryType || (item.isVeg ? 'veg' : 'nonveg')] ||
                          'Non-Veg'}
                      </span>
                      <h3 className="dish-name">{item.name}</h3>
                    </div>
                    <span className="dish-price">{formatPaise(item.price)}</span>
                  </div>
                  <p className="dish-desc">{item.description || 'Delicious freshly prepared dish.'}</p>
                </div>
                <div className="menu-card-footer">
                  <label className="switch-label">
                    <div className="switch">
                      <input
                        type="checkbox"
                        checked={isAvailable}
                        disabled={pendingId === item.id}
                        onChange={(event) => toggleAvailability(item, event.target.checked)}
                      />
                      <span className="switch-slider" />
                    </div>
                    <span>{isAvailable ? 'In Stock' : 'Out of Stock'}</span>
                  </label>
                  <div style={{ display: 'flex', gap: '0.4rem' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      title="Edit Dish"
                      disabled={pendingId === item.id}
                      onClick={() => openEdit(item)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      title="Delete Dish"
                      disabled={pendingId === item.id}
                      onClick={() => deleteItem(item)}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
      </div>

      <RestaurantMenuItemModal
        open={modalOpen}
        item={editingItem}
        saving={saving}
        onClose={() => {
          if (!saving) {
            setModalOpen(false);
            setEditingItem(null);
          }
        }}
        onSave={saveItem}
      />
    </section>
  );
}

// Component View: Dish inventory view allowing real-time price updates and out-of-stock toggling.

// End of RestaurantMenuPage.jsx
