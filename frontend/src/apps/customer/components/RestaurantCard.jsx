import Icon from '../../../components/Icon.jsx';
import { resolveRestaurantImage } from '../lib/restaurantImage.js';

function resolveEmblem(restaurant) {
  if (restaurant?.isVegOnly) {
    return { tone: 'is-green', icon: 'leaf' };
  }
  const cuisines = Array.isArray(restaurant?.cuisines)
    ? restaurant.cuisines.join(' ').toLowerCase()
    : '';
  if (cuisines.includes('south indian') || cuisines.includes('healthy')) {
    return { tone: 'is-green', icon: 'leaf' };
  }
  if (cuisines.includes('fast food') || cuisines.includes('burger') || cuisines.includes('pizza') || cuisines.includes('chinese')) {
    return { tone: 'is-gold', icon: 'chefHat' };
  }
  return { tone: 'is-terracotta', icon: 'chefHat' };
}

export default function RestaurantCard({ restaurant, favourite, onToggleFavourite, onOpen }) {
  const isOpen = Boolean(restaurant.isOpen);
  const rating = restaurant.rating ? Number(restaurant.rating).toFixed(1) : '4.5';
  const deliveryTime = restaurant.deliveryTimeEstimate || `${restaurant.deliveryTimeMinutes || 30} min`;
  const distanceLabel = restaurant.distanceKm ? `${Number(restaurant.distanceKm).toFixed(1)} km` : deliveryTime;
  const costLabel = restaurant.costForTwo
    ? `₹${restaurant.costForTwo} for two`
    : restaurant.deliveryFee === 20 || restaurant.name === 'Spice Garden'
      ? '₹20 delivery'
      : 'Free delivery';
  const cuisinesText =
    Array.isArray(restaurant.cuisines) && restaurant.cuisines.length
      ? restaurant.cuisines.slice(0, 2).join('  •  ')
      : 'North Indian';
  const emblem = resolveEmblem(restaurant);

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
            event.currentTarget.src = '/images/royal-hero-biryani.jpg';
          }}
        />
        <div className="card-media-overlay" />
        <div className="card-media-top">
          <div className="card-floating-left">
            <span className="card-floating-rating" title="Customer Rating">
              <span className="star-icon">★</span>
              <span>{rating}</span>
              <span className="floating-sep">|</span>
              <span>{distanceLabel}</span>
            </span>
            {!isOpen && <span className="badge-pill badge-closed">Closed</span>}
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
            <Icon name="heart" size={18} fill={favourite ? '#B54C20' : 'none'} />
          </button>
        </div>
      </div>

      <div className="card-compact-footer">
        <span className={`card-emblem-circle ${emblem.tone}`} aria-hidden="true">
          <Icon name={emblem.icon} size={19} />
        </span>

        <div className="card-info-main">
          <h3 className="restaurant-name" title={restaurant.name}>
            {restaurant.name}
          </h3>
          <p className="restaurant-cuisines" title={cuisinesText}>
            {cuisinesText}
          </p>
        </div>

        <div className="card-info-meta">
          <span className="meta-time" title="Estimated delivery time">
            <Icon name="clock" size={13} />
            <span>{deliveryTime}</span>
          </span>
          <span className="meta-cost">{costLabel}</span>
        </div>
      </div>
    </article>
  );
}

// Component: Restaurant preview card showing rating, cuisine tags, and favorite toggle.
