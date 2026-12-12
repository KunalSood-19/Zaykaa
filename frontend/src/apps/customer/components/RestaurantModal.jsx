import { useEffect, useMemo, useState } from 'react';
import { api } from '../../../lib/api.js';
import { useCart } from '../../../context/CartContext.jsx';
import Icon from '../../../components/Icon.jsx';

export default function RestaurantModal({ restaurantId, onClose, onConflict }) {
  const cart = useCart();
  const [restaurant, setRestaurant] = useState(null);
  const [menu, setMenu] = useState(null);
  const [category, setCategory] = useState('All');
  const [vegOnly, setVegOnly] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [reviews, setReviews] = useState([]);
  const [reviewSummary, setReviewSummary] = useState(null);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    if (!restaurantId) return undefined;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setRestaurant(null);
    setMenu(null);
    setCategory('All');
    document.body.style.overflow = 'hidden';
    Promise.all([
      api.getRestaurantById(restaurantId),
      api.getRestaurantMenu(restaurantId, { isVeg: vegOnly ? 'true' : undefined }),
    ])
      .then(([restaurantResponse, menuResponse]) => {
        if (cancelled) return;
        setRestaurant(restaurantResponse.data);
        setMenu(menuResponse.data);
      })
      .catch((err) => {
        if (!cancelled) setError(err);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
      document.body.style.overflow = '';
    };
  }, [restaurantId, vegOnly, retryKey]);

  useEffect(() => {
    if (!restaurantId) return undefined;
    let cancelled = false;
    setReviews([]);
    setReviewSummary(null);
    api
      .getRestaurantReviews(restaurantId, { limit: 3 })
      .then((response) => {
        if (cancelled) return;
        setReviews(Array.isArray(response.data) ? response.data : []);
        setReviewSummary(response.summary || null);
      })
      .catch(() => {
        if (!cancelled) {
          setReviews([]);
          setReviewSummary(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [restaurantId]);

  useEffect(() => {
    if (!restaurantId) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [restaurantId, onClose]);

  const categories = useMemo(() => menu?.categories || [], [menu]);
  const visibleCategories = useMemo(
    () => (category === 'All' ? categories : categories.filter((row) => row.name === category)),
    [categories, category]
  );

  const add = (item) => {
    const result = cart.addItem(item, restaurant);
    if (result.conflict) {
      onConflict({
        ...result,
        onDiscardAndAdd: () => cart.clearAndAdd(result.item, result.restaurant),
      });
    }
  };

  if (!restaurantId) return null;

  return (
    <div
      id="restaurant-modal"
      className="modal-backdrop open"
      role="dialog"
      aria-modal="true"
      aria-hidden="false"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal-card">
        <div className="modal-header">
          <button className="modal-close-btn" type="button" aria-label="Close restaurant details" onClick={onClose}>
            <Icon name="close" />
          </button>
          <div className="modal-restaurant-meta">
            <h3 className="modal-restaurant-title">{restaurant?.name || 'Loading Restaurant...'}</h3>
            <p className="modal-restaurant-desc">{restaurant?.description || ''}</p>
            {restaurant && (
              <div className="modal-tags-row">
                <span className="modal-info-pill" style={{ color: '#b45309', fontWeight: 700 }}>
                  ★ {restaurant.rating ? Number(restaurant.rating).toFixed(1) : 'New'}
                </span>
                <span className="modal-info-pill">
                  ⏱ {restaurant.deliveryTimeEstimate || `${restaurant.deliveryTimeMinutes || 30} mins`}
                </span>
                <span className="modal-info-pill">
                  {restaurant.costForTwo ? `₹${restaurant.costForTwo} for two` : '₹500 for two'}
                </span>
                {restaurant.address && (
                  <span className="modal-info-pill">
                    📍 {restaurant.address.street}, {restaurant.address.city}
                  </span>
                )}
                {restaurant.contact?.phone && (
                  <span className="modal-info-pill">📞 {restaurant.contact.phone}</span>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="modal-menu-controls">
          <div className="modal-category-tabs" role="tablist">
            <button
              type="button"
              className={`menu-tab-btn ${category === 'All' ? 'active' : ''}`}
              onClick={() => setCategory('All')}
            >
              All Items
            </button>
            {categories.map((row) => (
              <button
                key={row.name}
                type="button"
                className={`menu-tab-btn ${category === row.name ? 'active' : ''}`}
                onClick={() => setCategory(row.name)}
              >
                {row.name} ({row.items.length})
              </button>
            ))}
            <button
              type="button"
              className={`menu-tab-btn ${vegOnly ? 'active' : ''}`}
              onClick={() => setVegOnly((value) => !value)}
            >
              Pure Veg
            </button>
          </div>
        </div>

        <div className="modal-body-scroll">
          {loading && (
            <div style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--color-text-muted)' }}>
              <div style={{ fontSize: '2rem', marginBottom: '0.5rem' }}>🍲</div>
              <p>Fetching fresh menu...</p>
            </div>
          )}

          {!loading && error && (
            <div className="state-container">
              <div className="state-icon">⚠️</div>
              <h3 className="state-title">Failed to Load Menu</h3>
              <p className="state-message">{error.message || 'Unable to retrieve menu details.'}</p>
              <button
                type="button"
                className="btn-primary"
                style={{ marginTop: '1rem' }}
                onClick={() => setRetryKey((value) => value + 1)}
              >
                Try again
              </button>
            </div>
          )}

          {!loading && !error && categories.length === 0 && (
            <div style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--color-text-muted)' }}>
              <div style={{ fontSize: '2.5rem', marginBottom: '0.5rem' }}>🍽️</div>
              <h4 style={{ fontSize: '1.1rem', marginBottom: '0.25rem' }}>No Menu Items Available</h4>
              <p style={{ fontSize: '0.9rem' }}>This restaurant currently has no items matching your criteria.</p>
            </div>
          )}

          {!loading && !error && reviews.length > 0 && (
            <section className="restaurant-review-section" aria-label="Verified customer reviews">
              <div className="restaurant-review-head">
                <h4 className="menu-category-heading">Verified reviews</h4>
                {reviewSummary && (
                  <span className="restaurant-review-summary">
                    <strong>★ {Number(reviewSummary.rating).toFixed(1)}</strong>
                    <span>{reviewSummary.ratingCount} rating{reviewSummary.ratingCount === 1 ? '' : 's'}</span>
                  </span>
                )}
              </div>
              <div className="restaurant-review-list">
                {reviews.map((review) => (
                  <article className="restaurant-review-card" key={review.id}>
                    <div className="restaurant-review-meta">
                      <span className="restaurant-review-stars" aria-label={`${review.rating} out of 5`}>
                        {'★'.repeat(review.rating)}
                        <span className="is-empty">{'★'.repeat(5 - review.rating)}</span>
                      </span>
                      <span className="restaurant-review-author">{review.reviewerName}</span>
                      {review.verified && <span className="review-verified-pill">Verified order</span>}
                    </div>
                    {review.comment && <p className="restaurant-review-comment">{review.comment}</p>}
                    {review.reply && (
                      <div className="review-reply">
                        <span className="review-reply-author">{review.reply.authorName} replied</span>
                        <p>{review.reply.message}</p>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            </section>
          )}

          {!loading &&
            !error &&
            visibleCategories.map((row) => (
              <section className="menu-category-section" key={row.name}>
                <h4 className="menu-category-heading">
                  {row.name}
                  <span className="category-count-badge">{row.items.length}</span>
                </h4>
                <div className="menu-items-grid">
                  {row.items.map((item) => {
                    const quantity = cart.quantityFor(item.itemId, restaurant?.id);
                    const available = item.isAvailable !== false && restaurant?.isOpen !== false;
                    return (
                      <div
                        className={`menu-item-card ${!available ? 'out-of-stock' : ''}`}
                        key={item.itemId}
                      >
                        <div className="item-info">
                          <span
                            className={`veg-icon ${item.isVeg ? 'veg' : 'non-veg'}`}
                            title={item.isVeg ? 'Vegetarian' : 'Non-Vegetarian'}
                          />
                          <h5 className="item-name">{item.name}</h5>
                          <div className="item-price">₹{item.price}</div>
                          {item.description && <p className="item-desc">{item.description}</p>}
                        </div>
                        <div className="item-action-wrapper">
                          {!available ? (
                            <span className="item-status-badge">
                              {restaurant?.isOpen === false ? 'Kitchen closed' : 'Sold Out'}
                            </span>
                          ) : quantity > 0 ? (
                            <div className="cart-stepper">
                              <button
                                type="button"
                                className="stepper-btn"
                                aria-label="Decrease quantity"
                                onClick={() => cart.updateQuantity(item.itemId, -1, restaurant?.id)}
                              >
                                −
                              </button>
                              <span className="stepper-count">{quantity}</span>
                              <button
                                type="button"
                                className="stepper-btn"
                                aria-label="Increase quantity"
                                onClick={() => cart.updateQuantity(item.itemId, 1, restaurant?.id)}
                              >
                                +
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="btn-add-item"
                              aria-label={`Add ${item.name} to cart`}
                              onClick={() => add(item)}
                            >
                              + ADD
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
        </div>
      </div>
    </div>
  );
}
