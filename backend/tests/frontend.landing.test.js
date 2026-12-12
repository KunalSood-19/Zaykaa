import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const root = new URL('../../', import.meta.url);
const read = (path) => fs.readFile(new URL(path, root), 'utf8');

describe('Public landing page', () => {
  test('ships a root HTML entry wired to the landing bundle', async () => {
    const html = await read('frontend/index.html');
    assert.match(html, /src="\/src\/entries\/landing\.jsx"/);
    assert.match(html, /<div id="root">/);
  });

  test('is part of the Vite multi-page build', async () => {
    const config = await read('frontend/vite.config.js');
    assert.match(config, /landing: resolve\(import\.meta\.dirname, 'index\.html'\)/);
  });

  test('never ships a fallback entry that redirects the root to a portal', async () => {
    const entries = await fs.readdir(new URL('frontend/src/entries', root));
    assert.equal(entries.includes('main.jsx'), false);
    const html = await read('frontend/index.html');
    assert.doesNotMatch(html, /entries\/main\.jsx/);
  });

  test('the server serves the landing shell at the marketing routes', async () => {
    const app = await read('backend/src/app.js');
    assert.match(app, /app\.get\(\['\/', '\/about', '\/support', '\/privacy', '\/terms'\]/);
    assert.match(app, /index\.html/);
    assert.doesNotMatch(app, /res\.redirect\('\/customer'\)/);
  });

  test('links to all four portals and never offers admin registration', async () => {
    const landing = await read('frontend/src/apps/landing/LandingApp.jsx');
    for (const href of ['/customer', '/restaurant', '/delivery', '/admin']) {
      assert.ok(landing.includes(href), `expected a link to ${href}`);
    }
    assert.match(landing, /Authorized personnel only/);
    assert.doesNotMatch(landing, /admin.*register/i);
  });

  test('promotes the branded differentiators', async () => {
    const landing = await read('frontend/src/apps/landing/LandingApp.jsx');
    for (const label of ['Smart Budget', 'FoodMatch', 'Kitchen Pulse', 'Zaykaa Rescue', 'Zaykaa Assist']) {
      assert.ok(landing.includes(label), `expected ${label} to be advertised`);
    }
  });

  test('respects reduced-motion preferences', async () => {
    const css = await read('frontend/src/styles/landing.css');
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  });
});

describe('Customer dietary discovery UI', () => {
  test('shows prominent All, Veg and Non-Veg controls with advanced chips', async () => {
    const home = await read('frontend/src/apps/customer/pages/HomePage.jsx');
    // The prominent filters live in the inline group; the secondary chips bar
    // appears only when a rating/cuisine filter is active.
    assert.match(home, /dietary-(inline-group|bar)/);
    for (const label of ["'all', 'All'", "'veg', 'Veg'", "'nonveg', 'Non-Veg'"]) {
      assert.ok(home.includes(label), `expected ${label}`);
    }
    for (const label of ['Eggetarian', 'Vegan', 'Jain']) {
      assert.ok(home.includes(label), `expected ${label}`);
    }
    assert.match(home, /dietary,/);
  });

  test('restaurant owners classify dishes and the badge reflects it', async () => {
    const modal = await read('frontend/src/apps/restaurant/components/RestaurantMenuItemModal.jsx');
    assert.match(modal, /id="item-dietary"/);
    assert.match(modal, /dietaryType: form\.dietaryType/);

    const page = await read('frontend/src/apps/restaurant/pages/RestaurantMenuPage.jsx');
    assert.match(page, /dietary-badge is-/);
  });

  test('the API client forwards dietary and rating filters', async () => {
    const api = await read('frontend/src/lib/api.js');
    assert.match(api, /query\.append\('dietary', dietary\)/);
    assert.match(api, /query\.append\('minRating', String\(minRating\)\)/);
    assert.match(api, /query\.append\('dietaryType', dietaryType\)/);
  });
});
