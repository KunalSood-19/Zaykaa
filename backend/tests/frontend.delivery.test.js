import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatPaise,
  formatDateTime,
  timeAgo,
  getStatusBadgeClass,
} from '../../frontend/src/lib/format.js';
import {
  VEHICLE_TYPES,
  canSetAvailability,
  resolveDeliveryAction,
  deliveryActionPath,
  totalDeliveryFees,
} from '../../frontend/src/lib/deliveryWorkflow.js';
import { resolveThemePreference } from '../../frontend/src/lib/theme.js';

describe('Delivery Partner Portal React Modules', () => {
  describe('1. Vehicle Types & Availability (deliveryWorkflow.js)', () => {
    test('contains all canonical vehicle types supported by backend contract', () => {
      assert.deepEqual(VEHICLE_TYPES, [
        'Motorcycle',
        'Scooter',
        'Bicycle',
        'Electric Vehicle',
      ]);
    });

    test('a courier with an active assignment cannot go online', () => {
      const busyPartner = { id: 'del_123', isAvailable: false, activeOrderId: 'ord_active_456' };
      const idlePartner = { id: 'del_789', isAvailable: false, activeOrderId: null };

      assert.equal(canSetAvailability(busyPartner, true), false);
      assert.equal(canSetAvailability(busyPartner, false), true);
      assert.equal(canSetAvailability(idlePartner, true), true);
    });
  });

  describe('2. Delivery Status to Action Mapping (deliveryWorkflow.js)', () => {
    test('kitchen preparation disables pickup action until Ready', () => {
      for (const status of ['Placed', 'Accepted', 'Preparing']) {
        const action = resolveDeliveryAction(status);
        assert.equal(action.allowed, false);
        assert.equal(action.step, 1);
        assert.equal(action.action, null);
      }
    });

    test('Ready for Pickup allows courier pickup confirmation', () => {
      const action = resolveDeliveryAction('Ready for Pickup');
      assert.equal(action.allowed, true);
      assert.equal(action.step, 2);
      assert.equal(deliveryActionPath('ord_101', action.action), '/api/partners/orders/ord_101/pickup');
    });

    test('Picked Up allows courier departure', () => {
      const action = resolveDeliveryAction('Picked Up');
      assert.equal(action.allowed, true);
      assert.equal(action.step, 3);
      assert.equal(
        deliveryActionPath('ord_101', action.action),
        '/api/partners/orders/ord_101/out-for-delivery'
      );
    });

    test('Out for Delivery allows delivery completion handover', () => {
      const action = resolveDeliveryAction('Out for Delivery');
      assert.equal(action.allowed, true);
      assert.equal(action.step, 4);
      assert.equal(deliveryActionPath('ord_101', action.action), '/api/partners/orders/ord_101/deliver');
    });

    test('Delivered order is terminal and offers no further state actions', () => {
      const action = resolveDeliveryAction('Delivered');
      assert.equal(action.allowed, false);
      assert.equal(action.action, null);
    });
  });

  describe('3. Payout & Fees Aggregation (deliveryWorkflow.js)', () => {
    test('calculates total courier delivery fees from completed history', () => {
      const completedHistory = [
        { id: 'ord_1', pricing: { deliveryFee: 4000 } },
        { id: 'ord_2', pricing: { deliveryFee: 6500 } },
        { id: 'ord_3', pricing: { deliveryFee: 5000 } },
      ];

      const totalFeesPaise = totalDeliveryFees(completedHistory);
      assert.equal(totalFeesPaise, 15500);
      assert.equal(formatPaise(totalFeesPaise), '₹155.00');
    });

    test('handles missing or zero delivery fee gracefully', () => {
      assert.equal(totalDeliveryFees([{ id: 'ord_empty' }]), 0);
      assert.equal(totalDeliveryFees([]), 0);
    });
  });

  describe('4. Status Badge & Relative Timestamps (format.js)', () => {
    test('maps pickup and in-transit statuses to correct badge classes', () => {
      assert.equal(getStatusBadgeClass('Ready for Pickup'), 'badge-ready');
      assert.equal(getStatusBadgeClass('Picked Up'), 'badge-transit');
      assert.equal(getStatusBadgeClass('Out for Delivery'), 'badge-transit');
      assert.equal(getStatusBadgeClass('Delivered'), 'badge-delivered');
    });

    test('formatDateTime handles ISO timestamps and empty inputs', () => {
      assert.equal(formatDateTime(''), '—');
      assert.equal(formatDateTime(null), '—');
      const formatted = formatDateTime('2026-10-27T10:30:00.000Z');
      assert.ok(formatted.includes('2026') || formatted.includes('Oct'));
    });

    test('timeAgo reports recent activity', () => {
      assert.equal(timeAgo(new Date().toISOString()), 'Just now');
    });
  });

  describe('5. Theme Preference Resolution (theme.js)', () => {
    test('explicit preferences win over the OS theme', () => {
      assert.equal(resolveThemePreference('light', true), 'light');
      assert.equal(resolveThemePreference('light', false), 'light');
      assert.equal(resolveThemePreference('dark', false), 'dark');
    });

    test('system preference follows the OS theme', () => {
      assert.equal(resolveThemePreference('system', true), 'dark');
      assert.equal(resolveThemePreference('system', false), 'light');
    });
  });

  describe('6. Gold Leaf Tokens (src/styles)', () => {
    test('variables.css preserves distinct semantic status tokens', async () => {
      const fs = await import('node:fs/promises');
      const css = await fs.readFile(
        new URL('../../frontend/src/styles/variables.css', import.meta.url),
        'utf8'
      );

      assert.ok(css.includes('--status-delivered-bg'));
      assert.ok(css.includes('--status-cancelled-bg'));
      assert.ok(css.includes('--status-ready-bg'));
    });

    test('delivery.css uses the shared Gold Leaf tokens', async () => {
      const fs = await import('node:fs/promises');
      const css = await fs.readFile(
        new URL('../../frontend/src/styles/delivery.css', import.meta.url),
        'utf8'
      );

      assert.ok(css.includes('var(--bg-primary)'));
      assert.ok(css.includes('var(--brand-primary)'));
      assert.ok(css.includes('var(--border-gold)'));
      assert.ok(css.includes('var(--olive-primary)'));
    });
  });

  describe('7. Live map, realtime tracking and handover OTP', () => {
    test('the map supports zoom, pan and centring on the rider without an API key', async () => {
      const fs = await import('node:fs/promises');
      const map = await fs.readFile(
        new URL('../../frontend/src/components/LiveMap.jsx', import.meta.url),
        'utf8'
      );

      assert.ok(map.includes('aria-label="Zoom in"'));
      assert.ok(map.includes('aria-label="Zoom out"'));
      assert.ok(map.includes('aria-label="Centre on courier"'));
      assert.ok(map.includes('onPointerMove'));
      assert.ok(map.includes('live-map-pulse'));
      assert.ok(map.includes('tile.openstreetmap.org'));
      assert.ok(!map.includes('maps.googleapis.com'));
    });

    test('customer tracking refreshes during transit and shows the handover code', async () => {
      const fs = await import('node:fs/promises');
      const modal = await fs.readFile(
        new URL('../../frontend/src/apps/customer/components/OrderDetailsModal.jsx', import.meta.url),
        'utf8'
      );

      assert.ok(modal.includes('load(true), 5000'));
      assert.ok(modal.includes('delivery-otp-code'));
      assert.ok(modal.includes('tracking.deliveryOtp'));
    });

    test('the courier must enter the customer 4-digit OTP to finish a delivery', async () => {
      const fs = await import('node:fs/promises');
      const page = await fs.readFile(
        new URL('../../frontend/src/apps/delivery/pages/DeliveryActivePage.jsx', import.meta.url),
        'utf8'
      );
      const api = await fs.readFile(
        new URL('../../frontend/src/lib/api.js', import.meta.url),
        'utf8'
      );

      assert.ok(page.includes('completePartnerDelivery(order.id, code)'));
      assert.ok(page.includes('inputMode="numeric"'));
      assert.ok(page.includes('maxLength={4}'));
      assert.ok(!page.includes('window.confirm('));
      assert.match(api, /completePartnerDelivery\(orderId, otp\)/);
      assert.match(api, /deliver`, \{ otp \}/);
    });
  });
});
