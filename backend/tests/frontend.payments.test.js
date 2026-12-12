import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const root = new URL('../../', import.meta.url);
const read = (path) => fs.readFile(new URL(path, root), 'utf8');

describe('Payments frontend contract', () => {
  test('the API client exposes the checkout, verification and refund calls', async () => {
    const api = await read('frontend/src/lib/api.js');
    assert.match(api, /getPaymentConfig\(\)/);
    assert.match(api, /\/api\/payments\/config/);
    assert.match(api, /createPaymentIntent\(orderId\)/);
    assert.match(api, /\/api\/payments\/orders\/\$\{encodeURIComponent\(orderId\)\}\/intent/);
    assert.match(api, /verifyPayment\(orderId, payload\)/);
    assert.match(api, /\/verify/);
    assert.match(api, /refundOrder\(orderId, payload\)/);
    assert.match(api, /getAdminPaymentOrders\(/);
    assert.match(api, /\/api\/admin\/payment-orders/);
  });

  test('order and verified payment amounts are converted from paise for display', async () => {
    const api = await read('frontend/src/lib/api.js');
    assert.match(api, /function adaptPaymentForCustomer/);
    assert.match(api, /amount: paiseToRupees\(payment\.amount\)/);
    assert.match(api, /payment: adaptPaymentForCustomer\(order\.payment\)/);
    assert.match(api, /result\.order = adaptOrderForCustomer\(result\.order\)/);
    assert.match(api, /result\.payment = adaptPaymentForCustomer\(result\.payment\)/);
  });

  test('checkout creates the order, opens Razorpay and verifies the signature server-side', async () => {
    const checkout = await read('frontend/src/apps/customer/components/CheckoutModal.jsx');
    assert.match(checkout, /openRazorpayCheckout,/);
    assert.match(checkout, /from '\.\.\/\.\.\/\.\.\/lib\/razorpay\.js'/);
    assert.match(checkout, /api\.createOrder\(/);
    // Checkout may pay a single order (`createdOrder`) or loop over the
    // per-restaurant orders (`ord`) when the cart spans multiple kitchens.
    assert.match(checkout, /api\.createPaymentIntent\((?:createdOrder|ord)\.id\)/);
    assert.match(checkout, /openRazorpayCheckout\(\{/);
    assert.match(checkout, /api\.verifyPayment\((?:createdOrder|ord)\.id, callback\)/);
    // The order exists before payment, so a retry cannot duplicate it.
    assert.match(checkout, /cart\.clearCart\(\)/);
    // A stalled payment sheet must never trap the customer: it can be closed and
    // the saved order paid later from My Orders.
    assert.match(checkout, /closeActiveCheckout\(\)/);
    assert.match(checkout, /checkout-payment-hint/);
    assert.doesNotMatch(checkout, /razorpay_signature\s*:/);
  });

  test('the Razorpay helper only loads the official checkout and never holds a secret', async () => {
    const helper = await read('frontend/src/lib/razorpay.js');
    assert.match(helper, /https:\/\/checkout\.razorpay\.com\/v1\/checkout\.js/);
    assert.match(helper, /new window\.Razorpay/);
    assert.match(helper, /PAYMENT_CANCELLED/);
    assert.match(helper, /payment\.failed/);
    assert.match(helper, /SCRIPT_TIMEOUT_MS/);
    assert.match(helper, /dismissRazorpay/);
    assert.doesNotMatch(helper, /key_secret|keySecret/i);
  });

  test('redirect-based payments return to a verified callback page', async () => {
    const helper = await read('frontend/src/lib/razorpay.js');
    assert.match(helper, /callback_url: callbackUrl/);
    assert.match(helper, /\/api\/payments\/callback/);

    const checkout = await read('frontend/src/apps/customer/components/CheckoutModal.jsx');
    assert.match(checkout, /callbackUrl: buildPaymentCallbackUrl\((?:createdOrder|ord)\.id\)/);

    const orders = await read('frontend/src/apps/customer/pages/OrdersPage.jsx');
    assert.match(orders, /callbackUrl: buildPaymentCallbackUrl\(order\.id\)/);

    const page = await read('frontend/src/apps/customer/pages/PaymentCallbackPage.jsx');
    assert.match(page, /\.verifyPayment\(orderId/);
    assert.match(page, /razorpay_signature/);
    assert.match(page, /error_description/);

    const app = await read('frontend/src/apps/customer/CustomerApp.jsx');
    assert.match(app, /PaymentCallbackPage/);
    assert.match(app, /path="\/payment-callback"/);
  });

  test('no payment secret can leak into the browser bundle sources', async () => {
    const files = [
      'frontend/src/lib/api.js',
      'frontend/src/lib/razorpay.js',
      'frontend/src/apps/customer/components/CheckoutModal.jsx',
      'frontend/src/apps/customer/pages/OrdersPage.jsx',
      'frontend/src/apps/customer/pages/PaymentCallbackPage.jsx',
      'frontend/src/apps/admin/pages/AdminPaymentsPage.jsx',
    ];
    for (const file of files) {
      const source = await read(file);
      assert.doesNotMatch(source, /RAZORPAY_KEY_SECRET|razorpayKeySecret|keySecret/);
    }
  });

  test('orders expose an unpaid retry action and a payment badge', async () => {
    const page = await read('frontend/src/apps/customer/pages/OrdersPage.jsx');
    assert.match(page, /openRazorpayCheckout/);
    assert.match(page, /api\.createPaymentIntent\(order\.id\)/);
    assert.match(page, /api\.verifyPayment\(order\.id, callback\)/);
    assert.match(page, /order-payment-badge/);
    assert.match(page, /Pay ₹/);
    assert.match(page, /canPay/);
  });

  test('the admin console lists payment orders and can refund with a reason', async () => {
    const app = await read('frontend/src/apps/admin/AdminApp.jsx');
    assert.match(app, /AdminPaymentsPage/);
    assert.match(app, /path="\/payments"/);

    const layout = await read('frontend/src/apps/admin/AdminLayout.jsx');
    assert.match(layout, /Payments & Refunds/);

    const page = await read('frontend/src/apps/admin/pages/AdminPaymentsPage.jsx');
    assert.match(page, /api\.getAdminPaymentOrders\(/);
    assert.match(page, /api\.refundOrder\(activeOrder\.id/);
    assert.match(page, /amount: paise/);
    assert.match(page, /reason\.trim\(\)\.length < 5/);
  });

  test('the deployment blueprint and env example document the three Razorpay variables', async () => {
    const render = await read('render.yaml');
    for (const key of ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET']) {
      assert.match(render, new RegExp(key));
    }
    const example = await read('backend/.env.example');
    assert.match(example, /RAZORPAY_KEY_ID=/);
    assert.match(example, /RAZORPAY_KEY_SECRET=/);
    assert.match(example, /RAZORPAY_WEBHOOK_SECRET=/);

    const docs = await read('docs/payments.md');
    assert.match(docs, /razorpay_test_|rzp_test_/);
    assert.match(docs, /\/api\/payments\/webhook/);
    assert.match(docs, /Refund Pending/);
  });

  test('the journey never opens the external checkout', async () => {
    const journey = await read('backend/scripts/browser-journey.js');
    assert.match(journey, /delete process\.env\.RAZORPAY_KEY_ID/);
    assert.match(journey, /delete process\.env\.RAZORPAY_KEY_SECRET/);
  });
});
