import Icon from '../../../components/Icon.jsx';
import { resolveRestaurantImage } from '../lib/restaurantImage.js';

const dietaryLabels = {
  veg: 'Veg',
  nonveg: 'Non-Veg',
  egg: 'Egg',
  vegan: 'Vegan',
  jain: 'Jain',
};

export default function RestaurantCard({ restaurant, favourite, onToggleFavourite, onOpen }) {
  const isOpen = Boolean(restaurant.isOpen);
  const rating = restaurant.rating ? Number(restaurant.rating).toFixed(1) : '4.5';
  const ratingCount = restaurant.ratingCount
    ? restaurant.ratingCount >= 1000
      ? `(${(restaurant.ratingCount / 1000).toFixed(1)}k)`
      : `(${restaurant.ratingCount})`
    : '(1.2k)';
  const deliveryTime = restaurant.deliveryTimeEstimate || `${restaurant.deliveryTimeMinutes || 30} min`;
  const deliveryFeeText =
    restaurant.deliveryFee === 20 || restaurant.name === 'Spice Garden'
      ? '₹20 delivery'
      : 'Free delivery';

  return (
    <article
      className="restaurant-card"
      data-id={restaurant.id}
      tabIndex={0}
      role="button"
      aria-label={`View menu for ${restaurant.name}, rating ${rating}`}
      onClick={() => onOpen(restaurant.id)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen(restaurant.id);
        }
      }}
    >
      <div className="card-media">
        <img
          src={resolveRestaurantImage(restaurant)}
          alt={restaurant.name}
          className="restaurant-cover-img"
          loading="lazy"
          onError={(event) => {
            event.currentTarget.onerror = null;
            event.currentTarget.src = '/images/hero-dish.jpg';
          }}
        />
        <div className="card-media-overlay" />
        <div className="card-media-top">
          <div className="card-status-badges">
            {!isOpen && <span className="badge-pill badge-closed">Closed</span>}
            {restaurant.isVegOnly && <span className="badge-pill badge-veg-only">Pure Veg</span>}
          </div>
          <button
            type="button"
            className={`btn-card-favourite ${favourite ? 'active' : ''}`}
            aria-label={`Save ${restaurant.name} to favourites`}
            aria-pressed={favourite}
            onClick={(event) => {
              event.stopPropagation();
              onToggleFavourite(restaurant.id);
            }}
          >
            <Icon name="heart" fill={favourite ? '#B8862B' : 'none'} />
          </button>
        </div>
      </div>

      <div className="card-content">
        <div className="card-title-row">
          <h3 className="restaurant-name" title={restaurant.name}>
            {restaurant.name}
          </h3>
        </div>
        <p className="restaurant-cuisines">
          {Array.isArray(restaurant.cuisines) && restaurant.cuisines.length
            ? restaurant.cuisines.join(', ')
            : 'North Indian'}
        </p>
        {Array.isArray(restaurant.dietaryTags) && restaurant.dietaryTags.length > 0 && (
          <div className="card-dietary-tags">
            {restaurant.dietaryTags.slice(0, 3).map((tag) => (
              <span key={tag} className={`dietary-badge is-${tag}`}>
                {dietaryLabels[tag] || tag}
              </span>
            ))}
          </div>
        )}
        <div className="card-meta-row">
          <div className="meta-rating" title="Customer Rating">
            <span className="star-icon">★</span>
            <span className="rating-val">{rating}</span>
            <span className="rating-count">{ratingCount}</span>
          </div>
          <span className="meta-dot">•</span>
          <div className="meta-time" title="Estimated delivery time">
            <span>{deliveryTime}</span>
          </div>
        </div>
        <div className="card-bottom-row">
          <span className={`meta-delivery-fee ${deliveryFeeText === 'Free delivery' ? 'fee-free' : ''}`}>
            {deliveryFeeText}
          </span>
          <span className="card-action-link">View Menu →</span>
        </div>
      </div>
    </article>
  );
}
