import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../../lib/api.js';
import { useCustomerUI } from '../CustomerUI.jsx';
import { useFavourites } from '../lib/useFavourites.js';
import RestaurantCard from '../components/RestaurantCard.jsx';

export default function FavouritesPage() {
  const { favourites, isFavourite, toggle } = useFavourites();
  const { openRestaurant } = useCustomerUI();
  const navigate = useNavigate();
  const [restaurants, setRestaurants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .getRestaurants({ page: 1, limit: 50 })
      .then((response) => {
        if (!cancelled) {
          setRestaurants(Array.isArray(response.data) ? response.data : []);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const matches = restaurants.filter((restaurant) => favourites.includes(restaurant.id));

  return (
    <div className="content-view active-view" id="view-favourites">
      <section className="section-top-row">
        <div>
          <h1 className="section-heading">Your Favourites</h1>
          <p className="orders-page-sub">Restaurants you have saved for fast, convenient ordering.</p>
        </div>
      </section>

      {loading && (
        <div className="restaurant-cards-grid" style={{ marginTop: '1.5rem' }}>
          {Array.from({ length: 3 }).map((_, index) => (
            <div className="skeleton-card" key={index}>
              <div className="skeleton-media" />
              <div className="skeleton-body">
                <div className="skeleton-line w-75" />
                <div className="skeleton-line w-50" />
              </div>
            </div>
          ))}
        </div>
      )}

      {!loading && (error || matches.length === 0) && (
        <div className="state-container" style={{ marginTop: '2rem' }}>
          <div className="state-icon">❤️</div>
          <h3 className="state-title">No Favourites Saved Yet</h3>
          <p className="state-message">
            Click the heart icon on any restaurant card to bookmark your top spots for quick access.
          </p>
          <button className="btn-primary" type="button" onClick={() => navigate('/')}>
            Discover Restaurants
          </button>
        </div>
      )}

      {!loading && !error && matches.length > 0 && (
        <div className="restaurant-cards-grid" style={{ marginTop: '1.5rem' }}>
          {matches.map((restaurant) => (
            <RestaurantCard
              key={restaurant.id}
              restaurant={restaurant}
              favourite={isFavourite(restaurant.id)}
              onToggleFavourite={toggle}
              onOpen={openRestaurant}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// Component View: Curated list of customer bookmarked restaurants with quick-order shortcuts.

// End of FavouritesPage.jsx
