import { useEffect, useState } from 'react';

const features = [
  {
    icon: '💰',
    title: 'Big cravings. Small budget.',
    copy: 'Find meals within your real spending limit, including delivery charges.',
    tag: 'Smart Budget',
  },
  {
    icon: '🥗',
    title: 'Food that fits you.',
    copy: 'Veg, non-veg, eggetarian, vegan or Jain — filter by what you actually eat.',
    tag: 'FoodMatch',
  },
  {
    icon: '🔥',
    title: 'Know before you order.',
    copy: 'See how busy a kitchen is right now with live Kitchen Pulse.',
    tag: 'Kitchen Pulse',
  },
  {
    icon: '♻️',
    title: 'Give good food a second chance.',
    copy: 'Rescue eligible meals at a discount instead of letting them go to waste.',
    tag: 'Zaykaa Rescue',
  },
  {
    icon: '🛰️',
    title: 'Every kilometre, accounted for.',
    copy: 'Live tracking and intelligent nearby delivery assignment.',
    tag: 'Smart Dispatch',
  },
  {
    icon: '🤖',
    title: 'Support that understands.',
    copy: 'AI assistance connected to your actual orders, payments and refunds.',
    tag: 'Zaykaa Assist',
  },
];

const steps = [
  ['01', 'Discover', 'Browse restaurants and dishes with dietary and budget filters.'],
  ['02', 'Order', 'Checkout securely and pay the way you prefer.'],
  ['03', 'Track', 'Follow your kitchen and courier in real time.'],
  ['04', 'Enjoy', 'Receive your food and rate the full experience.'],
];

const portals = [
  {
    role: 'Customer',
    title: "I'm a Customer",
    copy: 'Discover, order and enjoy your favourite food.',
    primary: { label: 'Customer Login', href: '/customer' },
    secondary: { label: 'Create an account', href: '/customer?auth=register' },
    icon: '🍽️',
  },
  {
    role: 'Restaurant',
    title: "I'm a Restaurant Owner",
    copy: 'Grow your business and manage your kitchen.',
    primary: { label: 'Restaurant Login', href: '/restaurant' },
    secondary: { label: 'Partner with Zaykaa', href: '/restaurant?auth=register' },
    icon: '👨‍🍳',
  },
  {
    role: 'Delivery',
    title: "I'm a Delivery Partner",
    copy: 'Deliver locally and earn on your schedule.',
    primary: { label: 'Delivery Login', href: '/delivery' },
    secondary: { label: 'Become a partner', href: '/delivery?auth=register' },
    icon: '🛵',
  },
  {
    role: 'Admin',
    title: "I'm an Administrator",
    copy: 'Manage and monitor the Zaykaa ecosystem.',
    primary: { label: 'Admin Login', href: '/admin' },
    secondary: { label: 'Authorized personnel only', href: '/admin' },
    icon: '🛡️',
    restricted: true,
  },
];

function useScrolled(threshold = 24) {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > threshold);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [threshold]);
  return scrolled;
}

export default function LandingApp() {
  const scrolled = useScrolled();

  return (
    <div className="landing-page">
      <header className={`landing-nav ${scrolled ? 'is-scrolled' : ''}`}>
        <a className="landing-brand" href="#top" aria-label="Zaykaa home">
          <span className="landing-brand-mark">z</span>
          <span className="landing-brand-text">
            zaykaa<span className="landing-brand-dot">.</span>
          </span>
        </a>
        <nav className="landing-nav-links" aria-label="Main navigation">
          <a href="#features">Features</a>
          <a href="#how-it-works">How it works</a>
          <a href="#portals">Get started</a>
        </nav>
        <div className="landing-nav-actions">
          <a className="landing-btn landing-btn-ghost" href="/customer">
            Sign in
          </a>
          <a className="landing-btn landing-btn-primary" href="/customer">
            Order now
          </a>
        </div>
      </header>

      <main id="top">
        <section className="landing-hero" aria-labelledby="hero-title">
          <div className="landing-hero-copy">
            <span className="landing-eyebrow">A smarter way to order food</span>
            <h1 id="hero-title" className="landing-hero-title">
              Good food.
              <br />
              Better choices.
              <br />
              <em>Delivered smarter.</em>
            </h1>
            <p className="landing-hero-sub">
              Discover food that fits your taste, budget and lifestyle — with transparent
              pricing, intelligent deliveries and less food waste.
            </p>
            <div className="landing-hero-actions">
              <a className="landing-btn landing-btn-primary landing-btn-lg" href="/customer">
                Order now <span aria-hidden="true">→</span>
              </a>
              <a className="landing-btn landing-btn-outline landing-btn-lg" href="#features">
                Explore Zaykaa
              </a>
            </div>
            <ul className="landing-hero-points">
              <li>✓ Transparent pricing</li>
              <li>✓ Live tracking</li>
              <li>✓ Less food waste</li>
            </ul>
          </div>
          <div className="landing-hero-visual" aria-hidden="true">
            <div className="landing-hero-blob" />
            <div className="landing-hero-plate">
              <img
                src="/images/hero-dish.jpg"
                alt=""
                onError={(event) => {
                  event.currentTarget.src = '/images/khazana-palace.jpg';
                }}
              />
            </div>
            <div className="landing-float-card landing-float-card--top">
              <span className="landing-float-icon">🛵</span>
              <div>
                <strong>Arriving in 12 min</strong>
                <span>Live GPS tracking</span>
              </div>
            </div>
            <div className="landing-float-card landing-float-card--bottom">
              <span className="landing-float-icon">♻️</span>
              <div>
                <strong>Rescued 86 meals</strong>
                <span>This week on Zaykaa</span>
              </div>
            </div>
          </div>
        </section>

        <section id="features" className="landing-section" aria-labelledby="features-title">
          <div className="landing-section-head">
            <span className="landing-eyebrow">Why Zaykaa</span>
            <h2 id="features-title">Built around how you actually eat</h2>
            <p>Six connected capabilities, not six disconnected pages.</p>
          </div>
          <div className="landing-feature-grid">
            {features.map((feature, index) => (
              <article
                className="landing-feature-card"
                key={feature.title}
                style={{ '--delay': `${index * 60}ms` }}
              >
                <span className="landing-feature-icon" aria-hidden="true">
                  {feature.icon}
                </span>
                <span className="landing-feature-tag">{feature.tag}</span>
                <h3>{feature.title}</h3>
                <p>{feature.copy}</p>
              </article>
            ))}
          </div>
        </section>

        <section id="how-it-works" className="landing-section landing-steps-section" aria-labelledby="steps-title">
          <div className="landing-section-head">
            <span className="landing-eyebrow">How it works</span>
            <h2 id="steps-title">From craving to doorstep</h2>
          </div>
          <ol className="landing-steps">
            {steps.map(([number, title, copy]) => (
              <li key={number} className="landing-step">
                <span className="landing-step-number">{number}</span>
                <h3>{title}</h3>
                <p>{copy}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="landing-rescue" aria-labelledby="rescue-title">
          <div className="landing-rescue-copy">
            <span className="landing-eyebrow landing-eyebrow--light">Zaykaa Rescue</span>
            <h2 id="rescue-title">Give good food a second chance.</h2>
            <p>
              When a customer cancels after cooking, the kitchen confirms the food is fresh and
              lists it for pickup at 30-40% off. Same kitchen, same quality, better price, and the
              meal does not go to waste.
            </p>
            <a className="landing-btn landing-btn-light" href="/customer/rescue">
              Explore Rescue meals
            </a>
          </div>
          <div className="landing-rescue-stats" aria-label="Rescue impact">
            <div>
              <strong>30 min</strong>
              <span>pickup window after listing</span>
            </div>
            <div>
              <strong>30–40%</strong>
              <span>off the original food value</span>
            </div>
            <div>
              <strong>0</strong>
              <span>compromises on safety</span>
            </div>
          </div>
        </section>

        <section id="portals" className="landing-section" aria-labelledby="portals-title">
          <div className="landing-section-head">
            <span className="landing-eyebrow">Find your place</span>
            <h2 id="portals-title">One platform. Four connected experiences.</h2>
            <p>Choose the portal that matches how you use Zaykaa.</p>
          </div>
          <div className="landing-portal-grid">
            {portals.map((portal) => (
              <article
                className={`landing-portal-card ${portal.restricted ? 'is-restricted' : ''}`}
                key={portal.role}
              >
                <span className="landing-portal-icon" aria-hidden="true">
                  {portal.icon}
                </span>
                <h3>{portal.title}</h3>
                <p>{portal.copy}</p>
                <div className="landing-portal-actions">
                  <a className="landing-btn landing-btn-primary" href={portal.primary.href}>
                    {portal.primary.label}
                  </a>
                  <a className="landing-link" href={portal.secondary.href}>
                    {portal.secondary.label}
                  </a>
                </div>
              </article>
            ))}
          </div>
          <p className="landing-portal-note">
            Admin access is provisioned by the platform team. Selecting a portal never grants a
            role — permissions are verified by the backend on every request.
          </p>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-footer-brand">
          <span className="landing-brand-text">
            zaykaa<span className="landing-brand-dot">.</span>
          </span>
          <p>Cravings, delivered — with better choices built in.</p>
        </div>
        <div className="landing-footer-links">
          <a href="#features">Features</a>
          <a href="#how-it-works">How it works</a>
          <a href="/customer">Order</a>
          <a href="/admin">Admin</a>
        </div>
        <p className="landing-footer-copy">© {new Date().getFullYear()} Zaykaa. All rights reserved.</p>
      </footer>
    </div>
  );
}

// End of LandingApp.jsx
