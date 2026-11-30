import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '../../../lib/api.js';
import { useCustomerUI } from '../CustomerUI.jsx';
import { useFavourites } from '../lib/useFavourites.js';
import RestaurantCard from '../components/RestaurantCard.jsx';

const cuisines = [
  ['North Indian', '🍛'],
  ['Chinese', '🍜'],
  ['Biryani', '🍲'],
  ['Pizzas', '🍕'],
  ['Fast Food', '🍔'],
  ['Desserts', '🧁'],
  ['Beverages', '🥤'],
];

const skeletons = Array.from({ length: 6 });

export default function HomePage() {
  const [params] = useSearchParams();
  const { openRestaurant, openOffers } = useCustomerUI();
  const { favourites, isFavourite, toggle } = useFavourites();
  const [searchInput, setSearchInput] = useState(params.get('q') || '');
  const [search, setSearch] = useState(params.get('q') || '');
  const [cuisine, setCuisine] = useState('All');
  const [dietary, setDietary] = useState('all');
  const [sortBy, setSortBy] = useState('rating');
  const [restaurants, setRestaurants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const requestId = useRef(0);

  useEffect(() => {
    setSearchInput(params.get('q') || '');
    setSearch(params.get('q') || '');
  }, [params]);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    api
      .getRestaurants({ search, cuisine, dietary, sortBy, page: 1, limit: 20 })
      .then((response) => {
        if (id !== requestId.current) return;
        setRestaurants(Array.isArray(response.data) ? response.data : []);
      })
      .catch((err) => {
        if (id !== requestId.current) return;
        setError(err);
      })
      .finally(() => {
        if (id === requestId.current) setLoading(false);
      });
    return () => {
      requestId.current += 1;
    };
  }, [search, cuisine, dietary, sortBy]);

  const favouriteRestaurants = useMemo(
    () => restaurants.filter((restaurant) => favourites.includes(restaurant.id)),
    [restaurants, favourites]
  );

  const resetFilters = () => {
    setSearchInput('');
    setSearch('');
    setCuisine('All');
    setDietary('all');
    setSortBy('rating');
  };

  return (
    <div id="view-restaurants" className="content-view active-view">
      <section className="hero-card-banner" aria-label="Promotional Announcement">
        <div className="hero-content">
          <h1 className="hero-title">
            Good Food
            <br />
            Brings People Together
          </h1>
          <p className="hero-subtitle">Discover the best restaurants near you</p>
        </div>
        <div className="hero-dish-wrapper">
          <div className="hero-dish-circle">
            <img
              src="/images/hero-dish.jpg"
              alt="Authentic traditional Indian biryani and curry feast"
              className="hero-dish-img"
              onError={(event) => {
                event.currentTarget.src = '/images/khazana-palace.jpg';
              }}
            />
          </div>
        </div>
      </section>

      <section className="cuisine-strip-section" aria-label="Cuisine Categories">
        <div className="cuisine-categories-scroll" role="group" aria-label="Cuisine category filters">
          {cuisines.map(([name, icon]) => (
            <button
              key={name}
              type="button"
              className={`cuisine-tile ${cuisine === name ? 'active' : ''}`}
              aria-pressed={cuisine === name}
              onClick={() => setCuisine((current) => (current === name ? 'All' : name))}
            >
              <div className="tile-icon-circle">{icon}</div>
              <span className="tile-label">{name}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="dietary-section" aria-label="Food preference filters">
        <div className="dietary-bar" role="group" aria-label="Food preference">
          {[
            ['all', 'All'],
            ['veg', 'Veg'],
            ['nonveg', 'Non-Veg'],
          ].map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={`dietary-pill ${dietary === value ? 'active' : ''}`}
              aria-pressed={dietary === value}
              onClick={() => setDietary(value)}
            >
              {value === 'veg' && <span className="dietary-dot is-veg" aria-hidden="true" />}
              {value === 'nonveg' && <span className="dietary-dot is-nonveg" aria-hidden="true" />}
              <span>{label}</span>
            </button>
          ))}
          <span className="dietary-divider" aria-hidden="true" />
          {[
            ['egg', 'Eggetarian'],
            ['vegan', 'Vegan'],
            ['jain', 'Jain'],
          ].map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={`dietary-chip ${dietary === value ? 'active' : ''}`}
              aria-pressed={dietary === value}
              onClick={() => setDietary((current) => (current === value ? 'all' : value))}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      <section className="restaurants-section" aria-label="Restaurant Discovery Grid">
        <div className="section-top-row">
          <div className="section-title-wrap">
            <h2 className="section-heading">Top Rated Restaurants</h2>
            <span id="result-count" className="result-count-badge" aria-live="polite">
              {loading
                ? 'Searching restaurants...'
                : `${restaurants.length} restaurant${restaurants.length === 1 ? '' : 's'} available`}
            </span>
          </div>
          <div className="section-controls-wrap">
            <div className="sort-select-pill">
              <select
                id="sort-select"
                className="sort-select-native"
                aria-label="Sort restaurants by"
                value={sortBy}
                onChange={(event) => setSortBy(event.target.value)}
              >
                <option value="rating">Rating: High to Low</option>
                <option value="deliveryTime">Fastest Delivery</option>
                <option value="costForTwo">Cost: Low to High</option>
              </select>
            </div>
            <button type="button" className="btn-link-action" onClick={resetFilters}>
              <span>View All</span>
              <span aria-hidden="true">→</span>
            </button>
          </div>
        </div>

        <div id="restaurant-grid" className="restaurant-cards-grid" aria-live="polite">
          {loading &&
            skeletons.map((_, index) => (
              <div className="skeleton-card" aria-hidden="true" key={index}>
                <div className="skeleton-media" />
                <div className="skeleton-body">
                  <div className="skeleton-line w-75" />
                  <div className="skeleton-line w-50" />
                  <div className="skeleton-line w-35" style={{ marginTop: 'auto' }} />
                </div>
              </div>
            ))}

          {!loading && error && (
            <div className="state-container" style={{ gridColumn: '1 / -1' }}>
              <div className="state-icon" aria-hidden="true">
                ⚠️
              </div>
              <h3 className="state-title">Unable to Load Restaurants</h3>
              <p className="state-message">
                {error.message || 'Something went wrong while connecting to Zaykaa API.'}
              </p>
              <button className="btn-primary" type="button" onClick={() => setSortBy((value) => value)}>
                Try Again
              </button>
            </div>
          )}

          {!loading && !error && restaurants.length === 0 && (
            <div className="state-container" style={{ gridColumn: '1 / -1' }}>
              <div className="state-icon" aria-hidden="true">
                🍽️
              </div>
              <h3 className="state-title">No Restaurants Found</h3>
              <p className="state-message">
                We couldn't find any restaurants matching your current search or filters.
              </p>
              <button className="btn-outline" type="button" onClick={resetFilters}>
                Reset All Filters
              </button>
            </div>
          )}

          {!loading &&
            !error &&
            restaurants.map((restaurant) => (
              <RestaurantCard
                key={restaurant.id}
                restaurant={restaurant}
                favourite={isFavourite(restaurant.id)}
                onToggleFavourite={toggle}
                onOpen={openRestaurant}
              />
            ))}
        </div>
      </section>

      <section className="deals-banner-card" aria-label="Delicious Deals on Your Favourite Food">
        <div className="deals-text-content">
          <span className="deals-badge-pill">LIMITED TIME OFFERS</span>
          <h2 className="deals-title">Delicious Deals</h2>
          <p className="deals-subtitle">On Your Favourite Food</p>
          <button type="button" className="deals-action-btn" onClick={openOffers}>
            <span>Explore Offers</span>
            <span aria-hidden="true">→</span>
          </button>
        </div>
        <div className="deals-visual-wrap" aria-hidden="true">
          <img src="/images/biryani-house.jpg" alt="" />
        </div>
      </section>

      {favouriteRestaurants.length > 0 && (
        <section className="restaurants-section" style={{ marginTop: '2rem' }}>
          <div className="section-title-wrap">
            <h2 className="section-heading">Your Favourites</h2>
          </div>
          <div className="restaurant-cards-grid" style={{ marginTop: '1.5rem' }}>
            {favouriteRestaurants.map((restaurant) => (
              <RestaurantCard
                key={restaurant.id}
                restaurant={restaurant}
                favourite
                onToggleFavourite={toggle}
                onOpen={openRestaurant}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

// Component View: Customer landing view featuring hero banner, cuisine filter chips, and restaurant grid.
