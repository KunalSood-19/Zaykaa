import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatPaise,
  rupeesToPaise,
  timeAgo,
  getStatusBadgeClass,
} from '../../frontend/src/lib/format.js';
import {
  ORDER_FILTERS,
  matchesOrderFilter,
  restaurantOrderState,
} from '../../frontend/src/lib/restaurantWorkflow.js';

describe('Restaurant Portal React Modules', () => {
  describe('1. Price Formatting & Paise Conversion (format.js)', () => {
    test('formatPaise converts integer paise to Indian Rupee formatted string', () => {
      assert.equal(formatPaise(28000), '₹280.00');
      assert.equal(formatPaise(0), '₹0.00');
      assert.equal(formatPaise(100), '₹1.00');
      assert.equal(formatPaise(1000000), '₹10,000.00');
      assert.equal(formatPaise(74550), '₹745.50');
      assert.equal(formatPaise('5000'), '₹50.00');
    });

    test('formatPaise safely handles invalid or negative values', () => {
      assert.equal(formatPaise(-100), '₹0.00');
      assert.equal(formatPaise(NaN), '₹0.00');
      assert.equal(formatPaise('invalid'), '₹0.00');
      assert.equal(formatPaise(null), '₹0.00');
      assert.equal(formatPaise(undefined), '₹0.00');
    });

    test('rupeesToPaise accurately converts decimal/integer rupee inputs to integer paise', () => {
      assert.equal(rupeesToPaise(280), 28000);
      assert.equal(rupeesToPaise(280.5), 28050);
      assert.equal(rupeesToPaise('280.50'), 28050);
      assert.equal(rupeesToPaise('0.99'), 99);
      assert.equal(rupeesToPaise(0), 0);
      assert.equal(rupeesToPaise('49.99'), 4999);
    });

    test('rupeesToPaise discards invalid or negative numbers safely', () => {
      assert.equal(rupeesToPaise(-50), 0);
      assert.equal(rupeesToPaise('abc'), 0);
      assert.equal(rupeesToPaise(null), 0);
      assert.equal(rupeesToPaise(undefined), 0);
    });
  });

  describe('2. Status-to-Badge Mapping (format.js)', () => {
    test('returns designated CSS class for every canonical status', () => {
      assert.equal(getStatusBadgeClass('Placed'), 'badge-placed');
      assert.equal(getStatusBadgeClass('Accepted'), 'badge-accepted');
      assert.equal(getStatusBadgeClass('Preparing'), 'badge-preparing');
      assert.equal(getStatusBadgeClass('Ready for Pickup'), 'badge-ready');
      assert.equal(getStatusBadgeClass('Picked Up'), 'badge-transit');
      assert.equal(getStatusBadgeClass('Out for Delivery'), 'badge-transit');
      assert.equal(getStatusBadgeClass('Delivered'), 'badge-delivered');
      assert.equal(getStatusBadgeClass('Rejected'), 'badge-rejected');
      assert.equal(getStatusBadgeClass('Cancelled'), 'badge-cancelled');
      assert.equal(getStatusBadgeClass('Unknown'), 'badge-placed');
    });
  });

  describe('3. Relative Time (format.js)', () => {
    test('computes relative time correctly', () => {
      assert.equal(timeAgo(new Date().toISOString()), 'Just now');

      const fiveMinsAgo = new Date(Date.now() - 5 * 60 * 1000);
      assert.equal(timeAgo(fiveMinsAgo.toISOString()), '5m ago');

      const twoHoursAgo = new Date(Date.now() - 2 * 3600 * 1000);
      assert.equal(timeAgo(twoHoursAgo.toISOString()), '2h ago');

      const twoDaysAgo = new Date(Date.now() - 2 * 86400 * 1000);
      assert.equal(timeAgo(twoDaysAgo.toISOString()), '2d ago');
    });
  });

  describe('4. Kitchen Actions (restaurantWorkflow.js)', () => {
    test('Placed order allows Accept and Reject', () => {
      const { actions } = restaurantOrderState('Placed');
      assert.deepEqual(
        actions.map((action) => [action.label, action.nextStatus]),
        [
          ['Accept', 'Accepted'],
          ['Reject', 'Rejected'],
        ]
      );
    });

    test('Accepted order allows Start Cooking', () => {
      assert.deepEqual(
        restaurantOrderState('Accepted').actions.map((a) => [a.label, a.nextStatus]),
        [['Start Cooking', 'Preparing']]
      );
    });

    test('Preparing order allows Mark Ready', () => {
      assert.deepEqual(
        restaurantOrderState('Preparing').actions.map((a) => [a.label, a.nextStatus]),
        [['Mark Ready', 'Ready for Pickup']]
      );
    });

    test('Ready and in-transit orders are read-only for the kitchen', () => {
      const ready = restaurantOrderState('Ready for Pickup');
      assert.equal(ready.actions.length, 0);
      assert.equal(ready.label, 'Awaiting Courier');

      const transit = restaurantOrderState('Out for Delivery');
      assert.equal(transit.actions.length, 0);
      assert.equal(transit.label, 'In Transit');
    });

    test('terminal orders show a read-only tag without mutations', () => {
      for (const status of ['Delivered', 'Cancelled', 'Rejected']) {
        const state = restaurantOrderState(status);
        assert.equal(state.actions.length, 0);
        assert.equal(state.label, status === 'Delivered' ? 'Completed' : status);
      }
    });
  });

  describe('5. Order Queue Filters (restaurantWorkflow.js)', () => {
    test('every filter key has a label', () => {
      assert.equal(ORDER_FILTERS[0][0], 'All');
      assert.ok(ORDER_FILTERS.every(([key, label]) => key && label));
    });

    test('filters match the canonical statuses', () => {
      assert.equal(matchesOrderFilter({ status: 'Placed' }, 'All'), true);
      assert.equal(matchesOrderFilter({ status: 'Placed' }, 'New'), true);
      assert.equal(matchesOrderFilter({ status: 'Accepted' }, 'New'), false);
      assert.equal(matchesOrderFilter({ status: 'Preparing' }, 'Kitchen'), true);
      assert.equal(matchesOrderFilter({ status: 'Ready for Pickup' }, 'Ready'), true);
      assert.equal(matchesOrderFilter({ status: 'Picked Up' }, 'InTransit'), true);
      assert.equal(matchesOrderFilter({ status: 'Out for Delivery' }, 'InTransit'), true);
      assert.equal(matchesOrderFilter({ status: 'Delivered' }, 'Delivered'), true);
      assert.equal(matchesOrderFilter({ status: 'Rejected' }, 'Cancelled'), true);
      assert.equal(matchesOrderFilter({ status: 'Cancelled' }, 'Cancelled'), true);
      assert.equal(matchesOrderFilter({ status: 'Delivered' }, 'New'), false);
    });
  });

  describe('6. Gold Leaf Tokens (src/styles)', () => {
    test('variables.css defines canonical Light mode tokens', async () => {
      const fs = await import('node:fs/promises');
      const css = await fs.readFile(
        new URL('../../frontend/src/styles/variables.css', import.meta.url),
        'utf8'
      );

      assert.ok(css.toLowerCase().includes('#faf7f0'), 'Light background #FAF7F0 missing');
      assert.ok(css.toLowerCase().includes('#ffffff'), 'Light surface #FFFFFF missing');
      assert.ok(css.toLowerCase().includes('#b8862b'), 'Light primary gold #B8862B missing');
      assert.ok(css.toLowerCase().includes('#24231f'), 'Light primary text #24231F missing');
      assert.ok(css.toLowerCase().includes('#60764b'), 'Light supporting olive #60764B missing');
    });

    test('variables.css defines canonical Dark mode tokens', async () => {
      const fs = await import('node:fs/promises');
      const css = await fs.readFile(
        new URL('../../frontend/src/styles/variables.css', import.meta.url),
        'utf8'
      );

      assert.ok(css.toLowerCase().includes('#101311'), 'Dark background #101311 missing');
      assert.ok(css.toLowerCase().includes('#1c211e'), 'Dark surface #1C211E missing');
      assert.ok(css.toLowerCase().includes('#e4b75e'), 'Dark primary gold #E4B75E missing');
      assert.ok(css.toLowerCase().includes('#f5f0e5'), 'Dark primary text #F5F0E5 missing');
      assert.ok(css.toLowerCase().includes('#94a67c'), 'Dark supporting olive #94A67C missing');
    });

    test('restaurant.css adopts the shared tokens', async () => {
      const fs = await import('node:fs/promises');
      const css = await fs.readFile(
        new URL('../../frontend/src/styles/restaurant.css', import.meta.url),
        'utf8'
      );

      assert.ok(css.includes('var(--bg-primary)'));
      assert.ok(css.includes('var(--bg-surface)'));
      assert.ok(css.includes('var(--brand-primary)'));
      assert.ok(css.includes('var(--text-main)'));
      assert.ok(css.includes('var(--olive-primary)'));
      assert.ok(css.includes('var(--border-gold)'));
      assert.ok(css.includes('.theme-toggle-btn'));
    });

    test('restaurant.css styles router links and resets the brand button', async () => {
      const fs = await import('node:fs/promises');
      const css = await fs.readFile(
        new URL('../../frontend/src/styles/restaurant.css', import.meta.url),
        'utf8'
      );

      // React Router renders anchors, so the nav rules must not target <button>.
      assert.ok(css.includes('.nav-item .nav-btn'));
      assert.ok(!css.includes('.nav-item button'));
      // The brand is a <button>; it needs native chrome removed.
      assert.match(css, /\.brand-button\s*{[^}]*background: transparent/);
      assert.match(css, /\.brand-button\s*{[^}]*border: 0/);
    });
  });
});
