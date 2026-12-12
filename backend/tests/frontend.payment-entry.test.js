import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const root = new URL('../../', import.meta.url);
const read = (path) => fs.readFile(new URL(path, root), 'utf8');

describe('Payment entry points', () => {
  test('checkout and order retry block unsupported payment browsers early', async () => {
    const checkout = await read('frontend/src/apps/customer/components/CheckoutModal.jsx');
    assert.match(checkout, /getPaymentBrowserWarning/);
    assert.match(checkout, /if \(browserWarning\)/);

    const helper = await read('frontend/src/lib/razorpay.js');
    assert.match(helper, /PAYMENT_BROWSER_UNSUPPORTED/);

    const orders = await read('frontend/src/apps/customer/pages/OrdersPage.jsx');
    assert.match(orders, /getPaymentBrowserWarning/);
    assert.match(orders, /setPaymentError\(browserWarning\)/);
  });
});
