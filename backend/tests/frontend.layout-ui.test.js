import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { sidebarToggleLabel, SIDEBAR_STORAGE_KEY } from '../../frontend/src/lib/useSidebarState.js';
import {
  FOCUSABLE_SELECTOR,
  getFocusableElements,
} from '../../frontend/src/lib/useDialogA11y.js';

const src = (path) => fs.readFile(new URL(`../../frontend/src/${path}`, import.meta.url), 'utf8');

describe('Sidebar Toggle & Checkout Layout', () => {
  test('desktop labels collapse and unfold the sidebar', () => {
    assert.equal(sidebarToggleLabel({ isMobile: false, open: true }), 'Hide navigation sidebar');
    assert.equal(sidebarToggleLabel({ isMobile: false, open: false }), 'Show navigation sidebar');
    assert.equal(sidebarToggleLabel({ isMobile: true, open: false }), 'Open navigation menu');
    assert.equal(sidebarToggleLabel({ isMobile: true, open: true }), 'Hide navigation menu');
    assert.equal(SIDEBAR_STORAGE_KEY, 'zaykaa_sidebar_collapsed');
  });

  test('every layout uses the shared sidebar hook and an always-visible toggle', async () => {
    const layouts = [
      'apps/customer/CustomerLayout.jsx',
      'apps/restaurant/RestaurantLayout.jsx',
      'apps/delivery/DeliveryLayout.jsx',
    ];
    for (const layout of layouts) {
      const text = await src(layout);
      assert.match(text, /useSidebarState/);
      assert.match(text, /sidebar-toggle-btn/);
      assert.match(text, /aria-expanded=\{sidebarVisible\}/);
      assert.match(text, /(app-layout|delivery-layout) \$\{collapsed/);
      assert.match(text, /sidebar-backdrop/);
    }
  });

  test('portal stylesheets hide the sidebar on desktop collapse', async () => {
    const restaurant = await src('styles/restaurant.css');
    const delivery = await src('styles/delivery.css');
    const customer = await src('styles/customer.css');

    assert.match(restaurant, /\.app-layout\.sidebar-collapsed \.sidebar/);
    assert.match(restaurant, /\.app-layout\.sidebar-collapsed \.main-content/);
    assert.match(delivery, /\.delivery-layout\.sidebar-collapsed \.delivery-sidebar/);
    assert.match(delivery, /\.delivery-layout\.sidebar-collapsed \.delivery-main/);
    assert.match(customer, /\.app-layout\.sidebar-collapsed \.app-sidebar/);
  });

  test('checkout errors stick to the top and the CTA stays docked', async () => {
    const checkout = await src('apps/customer/components/CheckoutModal.jsx');
    assert.match(checkout, /error-banner is-sticky/);
    assert.match(checkout, /scrollIntoView/);
    assert.match(checkout, /checkout-submit-dock/);

    const css = await src('styles/customer.css');
    const common = await src('styles/common.css');
    assert.match(css, /\.checkout-submit-dock\s*\{[^}]*position: sticky/);
    assert.match(common, /\.error-banner\.is-sticky/);
  });
});

describe('Dialog accessibility', () => {
  const fakeElement = (attributes = {}) => ({
    hasAttribute: (name) => name in attributes,
    getAttribute: (name) => attributes[name] ?? null,
  });

  test('focusable lookup skips disabled and aria-hidden controls', () => {
    const enabled = fakeElement();
    const disabled = fakeElement({ disabled: '' });
    const hidden = fakeElement({ 'aria-hidden': 'true' });
    const root = {
      querySelectorAll: (selector) => {
        assert.equal(selector, FOCUSABLE_SELECTOR);
        return [enabled, disabled, hidden];
      },
    };

    assert.deepEqual(getFocusableElements(root), [enabled]);
    assert.deepEqual(getFocusableElements(null), []);
  });

  test('the shared hook is wired into the key dialogs', async () => {
    const dialogs = [
      'apps/customer/components/OrderDetailsModal.jsx',
      'apps/delivery/pages/DeliveryActivePage.jsx',
      'apps/admin/pages/AdminPaymentsPage.jsx',
    ];

    for (const dialog of dialogs) {
      const text = await src(dialog);
      assert.match(text, /useDialogA11y/, `${dialog} uses the shared dialog hook`);
      assert.match(text, /aria-modal="true"/, `${dialog} is announced as modal`);
    }

    const orderDetails = await src('apps/customer/components/OrderDetailsModal.jsx');
    assert.match(orderDetails, /ref=\{dialogRef\}/);
    assert.match(orderDetails, /containerRef: dialogRef/);
    // The nested cancellation dialog takes the keyboard while it is open.
    assert.match(orderDetails, /active: Boolean\(orderId\) && !cancelOpen/);
    assert.match(orderDetails, /containerRef: cancelDialogRef/);

    const delivery = await src('apps/delivery/pages/DeliveryActivePage.jsx');
    assert.match(delivery, /ref=\{otpDialogRef\}/);
    assert.match(delivery, /initialFocusRef: otpInputRef/);
    // The delivery portal loads base.css, which only reveals `.modal-backdrop.active`.
    assert.match(delivery, /className="modal-backdrop active"/);
    assert.doesNotMatch(delivery, /className="modal-backdrop open"/);
  });
});
