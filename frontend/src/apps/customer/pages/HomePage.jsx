import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../../../lib/api.js';
import Icon from '../../../components/Icon.jsx';
import { useCustomerUI } from '../CustomerUI.jsx';
import { useFavourites } from '../lib/useFavourites.js';
import RestaurantCard from '../components/RestaurantCard.jsx';

const heroSlides = [
  {
    titleLines: ['Discover', 'Local Flavours,', 'Your Way'],
    subtitle: "From favourite classics to hidden gems, Zaykaa brings your city's best food to your doorstep.",
    image: '/images/royal-hero-biryani.jpg',
    imageAlt: 'Authentic Indian biryani in a hammered copper handi with rising steam and spices',
  },
  {
    titleLines: ['Royal Dum', 'Biryani &', 'Kebabs'],
    subtitle: 'Slow-cooked heirloom recipes crafted by top-rated local kitchens and delivered piping hot.',
    image: '/images/khazana-palace.jpg',
    imageAlt: 'Royal Indian feast platter from Khazana Palace',
  },
  {
    titleLines: ['Freshly Made,', 'Delivered', 'In Minutes'],
    subtitle: 'Curated menus, live order tracking, and honest pricing from neighbourhood favourites.',
    image: '/images/spice-garden.jpg',
    imageAlt: 'Traditional Indian thali and spiced curries',
  },
];

const cuisineCategories = [
  { label: 'North Indian', query: 'North Indian', image: '/images/cat-north-indian.jpg' },
  { label: 'Chinese', query: 'Chinese', image: '/images/cat-chinese.jpg' },
  { label: 'Biryani', query: 'Biryani', image: '/images/cat-biryani.jpg' },
  { label: 'Pizza', query: 'Pizzas', image: '/images/cat-pizza.jpg' },
  { label: 'Burgers', query: 'Fast Food', image: '/images/cat-burgers.jpg' },
  { label: 'South Indian', query: 'South Indian', image: '/images/cat-south-indian.jpg' },
  { label: 'Desserts', query: 'Desserts', image: '/images/cat-desserts.jpg' },
  { label: 'Beverages', query: 'Beverages', image: '/images/cat-beverages.jpg' },
  { label: 'Healthy Food', query: 'Healthy Food', image: '/images/cat-healthy.jpg' },
];

const skeletons = Array.from({ length: 6 });

export default function HomePage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const isExplorePage = location.pathname === '/browse';
  const { openRestaurant, openOffers } = useCustomerUI();
  const { favourites, isFavourite, toggle } = useFavourites();

  const [slideIdx, setSlideIdx] = useState(0);
  const [searchInput, setSearchInput] = useState(params.get('q') || '');
  const [search, setSearch] = useState(params.get('q') || '');
  const [cuisine, setCuisine] = useState('All');
  const [dietary, setDietary] = useState('all');
  const [sortBy, setSortBy] = useState('rating');
  const [minRating, setMinRating] = useState(0);
  const [restaurants, setRestaurants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const requestId = useRef(0);
  const categoryTrackRef = useRef(null);
  const discoveryRef = useRef(null);
  const cuisineSectionRef = useRef(null);

  useEffect(() => {
    setSearchInput(params.get('q') || '');
    setSearch(params.get('q') || '');
  }, [params]);

  useEffect(() => {
    if (isExplorePage) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [isExplorePage, location.key]);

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

  const visibleRestaurants = useMemo(() => {
    if (!minRating) return restaurants;
    return restaurants.filter((r) => Number(r.rating || 0) >= minRating);
  }, [restaurants, minRating]);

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
    setMinRating(0);
  };

  const scrollCategories = (direction) => {
    const track = categoryTrackRef.current;
    if (!track) return;
    track.scrollBy({ left: direction * 320, behavior: 'smooth' });
  };

  const scrollToDiscovery = () => {
    discoveryRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const activeSlide = heroSlides[slideIdx] || heroSlides[0];

  return (
    <div id="view-restaurants" className="content-view active-view">
      {!isExplorePage && (
        <>
          {/* 8. Royal Hero Banner — Clean Split Layout */}
          <section className="royal-hero-banner" aria-label="Featured Culinary Showcase">
            <div className="hero-content">
              <h1 className="hero-title">
                {activeSlide.titleLines.map((line) => (
                  <span key={line} className="hero-title-line">
                    {line}
                  </span>
                ))}
              </h1>
              <p className="hero-subtitle">{activeSlide.subtitle}</p>
              <div className="hero-cta-row">
                <button type="button" className="btn-royal-primary" onClick={scrollToDiscovery}>
                  <Icon name="scooter" size={18} />
                  <span>Order Food Now</span>
                  <Icon name="arrowRight" size={16} />
                </button>
                <button type="button" className="btn-royal-secondary" onClick={() => navigate('/browse')}>
                  <Icon name="compass" size={17} />
                  <span>Explore Restaurants</span>
                </button>
              </div>
            </div>

            <div className="hero-visual-stage">
              <img
                src={activeSlide.image}
                alt={activeSlide.imageAlt}
                className="hero-biryani-photo"
                onError={(event) => {
                  event.currentTarget.onerror = null;
                  event.currentTarget.src = '/images/hero-dish.jpg';
                }}
              />
            </div>

            <div className="hero-carousel-dots" role="tablist" aria-label="Hero showcase slides">
              {heroSlides.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  role="tab"
                  aria-selected={slideIdx === idx}
                  aria-label={`Slide ${idx + 1}`}
                  className={`hero-dot ${slideIdx === idx ? 'active' : ''}`}
                  onClick={() => setSlideIdx(idx)}
                />
              ))}
            </div>
          </section>

      {/* 9. Quick-Access Feature Cards */}
      <section className="quick-access-row" aria-label="Quick discovery shortcuts">
        <button
          type="button"
          className={`quick-feature-card ${sortBy === 'deliveryTime' ? 'is-selected' : ''}`}
          onClick={() => {
            setSortBy('deliveryTime');
            setMinRating(0);
            scrollToDiscovery();
          }}
        >
          <span className="quick-feature-icon">
            <Icon name="bolt" size={20} />
          </span>
          <span className="quick-feature-text">
            <strong>Fast Delivery</strong>
            <span>Avg. 25–30 min</span>
          </span>
        </button>

        <button
          type="button"
          className={`quick-feature-card ${minRating >= 4 ? 'is-selected' : ''}`}
          onClick={() => {
            setSortBy('rating');
            setMinRating((prev) => (prev >= 4 ? 0 : 4));
            scrollToDiscovery();
          }}
        >
          <span className="quick-feature-icon">
            <Icon name="award" size={20} />
          </span>
          <span className="quick-feature-text">
            <strong>Top Rated</strong>
            <span>4.0+ Restaurants</span>
          </span>
        </button>

        <button
          type="button"
          className="quick-feature-card"
          onClick={() => {
            setCuisine('All');
            cuisineSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }}
        >
          <span className="quick-feature-icon">
            <Icon name="leaf" size={20} />
          </span>
          <span className="quick-feature-text">
            <strong>Multiple Cuisines</strong>
            <span>From Indian to Global</span>
          </span>
        </button>

        <button type="button" className="quick-feature-card" onClick={openOffers}>
          <span className="quick-feature-icon">
            <Icon name="tag" size={20} />
          </span>
          <span className="quick-feature-text">
            <strong>Exciting Offers</strong>
            <span>Up to 60% Off</span>
          </span>
        </button>
      </section>
        </>
      )}

      {isExplorePage && (
        <div className="craving-heading-wrap" style={{ marginBottom: '1.25rem' }}>
          <h1 className="craving-heading" style={{ fontSize: 'clamp(1.75rem, 2.5vw, 2.15rem)' }}>
            {search ? `Results for "${search}"` : 'Explore Restaurants & Cuisines'}
          </h1>
          <svg className="craving-underline" width="140" height="10" viewBox="0 0 120 10" fill="none" aria-hidden="true">
            <path d="M2 7C34 2 84 2 118 6" stroke="#B54C20" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        </div>
      )}

      {/* 10. Signature Cuisine Discovery Section */}
      <section
        ref={cuisineSectionRef}
        id="cuisine-discovery-section"
        className="cuisine-strip-section"
        aria-label="Cuisine Categories"
      >
        <div className="craving-heading-wrap">
          <h2 className="craving-heading">What are you craving today?</h2>
          <svg className="craving-underline" width="120" height="10" viewBox="0 0 120 10" fill="none" aria-hidden="true">
            <path d="M2 7C34 2 84 2 118 6" stroke="#B54C20" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        </div>

        <div className="cuisine-carousel-shell">
          <button
            type="button"
            className="carousel-nav-btn carousel-prev"
            aria-label="Previous cuisines"
            onClick={() => scrollCategories(-1)}
          >
            <Icon name="chevronLeft" size={18} />
          </button>

          <div
            ref={categoryTrackRef}
            className="cuisine-arch-track"
            role="group"
            aria-label="Cuisine category filters"
          >
            {cuisineCategories.map((cat) => {
              const isActive = cuisine === cat.query;
              return (
                <button
                  key={cat.label}
                  type="button"
                  className={`category-card ${isActive ? 'active' : ''}`}
                  aria-pressed={isActive}
                  onClick={() => setCuisine((current) => (current === cat.query ? 'All' : cat.query))}
                >
                  <div className="category-arch-media">
                    <img
                      src={cat.image}
                      alt={cat.label}
                      className="category-food-img"
                      loading="lazy"
                    />
                  </div>
                  <span className="category-label">{cat.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            className="carousel-nav-btn carousel-next"
            aria-label="Next cuisines"
            onClick={() => scrollCategories(1)}
          >
            <Icon name="chevronRight" size={18} />
          </button>
        </div>
      </section>

      {/* 11 & 12. Warm Ivory Restaurant Discovery Section */}
      <section
        ref={discoveryRef}
        id="restaurant-discovery-section"
        className="restaurants-discovery-surface"
        aria-label="Restaurant Discovery Grid"
      >
        <div className="section-top-row">
          <div className="section-title-wrap">
            <h2 className="section-heading">Top Rated Restaurants</h2>
            <span id="result-count" className="result-count-badge" aria-live="polite">
              {loading
                ? 'Loading...'
                : `${visibleRestaurants.length} kitchen${visibleRestaurants.length === 1 ? '' : 's'}`}
            </span>
          </div>

          <div className="section-controls-wrap">
            <div className="dietary-inline-group" role="group" aria-label="Food preference filters">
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
                  {value === 'veg' && <Icon name="leaf" size={14} className="pill-leaf-icon" />}
                  {value === 'nonveg' && <span className="dietary-dot is-nonveg" aria-hidden="true" />}
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <div className="sort-select-pill">
              <select
                className="sort-select-native"
                aria-label="Dietary preference"
                value={dietary}
                onChange={(event) => setDietary(event.target.value)}
              >
                <option value="all">Dietary: Any</option>
                <option value="veg">Veg Only</option>
                <option value="nonveg">Non-Veg</option>
                <option value="egg">Eggetarian</option>
                <option value="vegan">Vegan</option>
                <option value="jain">Jain</option>
              </select>
            </div>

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
              <Icon name="arrowRight" size={15} />
            </button>
          </div>
        </div>

        {(minRating >= 4 || cuisine !== 'All') && (
          <div className="dietary-secondary-bar">
            {minRating >= 4 && (
              <button
                type="button"
                className="dietary-chip active"
                onClick={() => setMinRating(0)}
              >
                4.0+ Rated ×
              </button>
            )}
            {cuisine !== 'All' && (
              <button
                type="button"
                className="dietary-chip active"
                onClick={() => setCuisine('All')}
              >
                {cuisine} ×
              </button>
            )}
          </div>
        )}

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
                <Icon name="alert" size={28} />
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

          {!loading && !error && visibleRestaurants.length === 0 && (
            <div className="state-container" style={{ gridColumn: '1 / -1' }}>
              <div className="state-icon" aria-hidden="true">
                <Icon name="compass" size={28} />
              </div>
              <h3 className="state-title">No Restaurants Found</h3>
              <p className="state-message">
                We couldn&apos;t find any restaurants matching your current search or filters.
              </p>
              <button className="btn-outline" type="button" onClick={resetFilters}>
                Reset All Filters
              </button>
            </div>
          )}

          {!loading &&
            !error &&
            visibleRestaurants.map((restaurant) => (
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

      {favouriteRestaurants.length > 0 && (
        <section className="restaurants-discovery-surface" style={{ marginTop: '1.75rem' }}>
          <div className="section-top-row">
            <div className="section-title-wrap">
              <h2 className="section-heading">Your Favourites</h2>
            </div>
          </div>
          <div className="restaurant-cards-grid">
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
