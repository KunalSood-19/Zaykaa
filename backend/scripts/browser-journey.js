// Only UI controls mutate application records in this private test database.
import 'dotenv/config';
import assert from 'node:assert/strict';
import store from '../src/utils/mongoStore.js';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';
import { startMemoryMongo } from './memory-mongo.js';

const testDb = 'zj_' + randomUUID().replaceAll('-', '');
process.env.JWT_SECRET = randomUUID();
// This deterministic journey must never open the external Razorpay checkout.
// Payments have their own suite; here the order is saved unpaid, which is the
// same behaviour as a deployment with no payment keys.
delete process.env.RAZORPAY_KEY_ID;
delete process.env.RAZORPAY_KEY_SECRET;
delete process.env.RAZORPAY_WEBHOOK_SECRET;
const memory = process.env.ZAYKAA_MEMORY_DB === '1'
  ? await startMemoryMongo({ dbName: testDb })
  : null;
if (!memory) process.env.MONGODB_DB_NAME = testDb;
await store.connect();
const { default: app } = await import('../src/app.js');
const server = app.listen(0, '127.0.0.1');
await new Promise(resolve => server.once('listening', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome' });
  const errors = new Set();
  const pages = {};
  for (const role of ['restaurant', 'delivery', 'customer']) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    pages[role] = page;
    page.setDefaultTimeout(22000);
    page.on('dialog', dialog => dialog.accept());
    page.on('pageerror', err => errors.add(`${role}: ${err.message}`));
    page.on('console', msg => {
      if (msg.type() === 'error' && !msg.text().startsWith('Failed to load resource:')) {
        errors.add(`${role}: ${msg.text()}`);
      }
    });
    page.on('requestfailed', req => {
      if (req.url().startsWith(origin) && req.failure()?.errorText !== 'net::ERR_ABORTED') {
        errors.add(`${role}: ${req.failure()?.errorText} ${new URL(req.url()).pathname}`);
      }
    });
    page.on('response', res => {
      const url = new URL(res.url());
      if (url.origin === origin && res.status() >= 400 &&
          !(res.status() === 404 && ['/api/restaurants/mine', '/api/partners/me'].includes(url.pathname))) {
        errors.add(`${role}: ${res.status()} ${url.pathname}`);
      }
    });
  }
  const {restaurant:r, delivery:d, customer:c} = pages;
  const fill = async (page, fields) => {
    for (const [id, value] of Object.entries(fields)) await page.locator('#'+id).fill(value);
  };
  const register = async (role, page) => {
    await page.goto(`${origin}/${role}/`, { waitUntil: 'domcontentloaded' });
    const customer = role === 'customer';
    if (customer) {
      await page.locator('#nav-login-btn').click();
      await page.locator('#auth-tab-register').click();
    } else {
      await page.getByRole('button', {
        name: role === 'restaurant' ? 'Register' : 'Register Courier',
        exact: true,
      }).click();
    }
    const fields = { name: 'Journey ' + role, email: `${role}@example.test`, phone: '9876543210', password: randomUUID() };
    if (customer) {
      for (const [key, val] of Object.entries(fields)) await page.locator('#register-' + key).fill(val);
      await page.click('#register-submit-btn');
      return;
    }
    await page.getByLabel('Full Name *').fill(fields.name);
    await page.getByLabel('Email Address *').fill(fields.email);
    await page.getByLabel('Password *').fill(fields.password);
    await page.getByLabel('Phone Number *').fill(fields.phone);
    await page.getByRole('button', {
      name: role === 'restaurant' ? 'Create Restaurant Account' : 'Create Delivery Account',
      exact: true,
    }).click();
  };
  await Promise.all([register('restaurant', r), register('delivery', d)]);
  await fill(r, { 'onboard-name': 'Journey Kitchen', 'onboard-cuisines': 'Indian', 'onboard-street': '10 Market Road', 'onboard-city': 'Bengaluru', 'onboard-pincode': '560001', 'onboard-phone': '9876543210' });
  await r.getByRole('button', { name: 'Create Restaurant Profile', exact: true }).click();
  await r.waitForSelector('#edit-name');
  await r.getByRole('link', { name: /Menu Catalog/ }).click();
  await r.getByRole('button', { name: /Add Dish|Add First Dish/ }).first().click();
  await fill(r, { 'item-name': 'Journey Thali', 'item-price': '195.50' });
  await r.getByRole('button', { name: 'Save Dish', exact: true }).click();
  await r.getByText('Journey Thali', { exact: true }).waitFor();
  await r.getByRole('link', { name: /Incoming Orders/ }).click();
  await d.locator('#onboard-vehicle').waitFor();
  await d.selectOption('#onboard-vehicle', 'Bicycle');
  await d.getByRole('button', { name: 'Register as Delivery Partner', exact: true }).click();
  await d.waitForSelector('#edit-vehicle');
  await d.locator('.duty-toggle-wrapper').click();
  await d.getByRole('link', { name: /Available Orders/ }).click();
  await register('customer', c);
  await c.locator('#user-profile-badge').waitFor();
  await c.locator('.restaurant-card').filter({ hasText: 'Journey Kitchen' }).click();
  await c.locator('.btn-add-item').first().click();
  await c.getByRole('button', { name: 'Close restaurant details', exact: true }).click();
  await c.getByRole('button', { name: 'View shopping cart', exact: true }).click();
  await c.click('#cart-checkout-btn');
  await fill(c, { 'address-street': '20 Market Road', 'address-city': 'Bengaluru', 'address-pincode': '560001' });
  await c.click('#checkout-submit-btn');
  await c.getByRole('button', { name: /Track Live Order Status/ }).click();
  const status = s => c.waitForFunction(
    expected => document.querySelector('#order-details-modal .status-badge')?.textContent.trim() === expected,
    s,
    { timeout: 22000 }
  );
  await status('Placed');
  const advance = label => r.getByRole('button', { name: label, exact: true }).click();
  await advance('Accept');
  await d.getByRole('button', { name: 'Accept Delivery', exact: true }).click();
  await advance('Start Cooking');
  await advance('Mark Ready');
  await status('Ready for Pickup');
  await d.getByRole('button', { name: 'Refresh live data', exact: true }).click();
  await d.getByRole('button', { name: /Confirm Package Pickup/ }).click();
  await d.getByRole('button', { name: /Depart Restaurant/ }).click();
  await d.getByRole('button', { name: /Confirm Delivery Handover/ }).click();
  await d.locator('#delivery-otp-input').waitFor();
  // The customer is the only participant who can see the handover code.
  const otp = (await c.locator('.delivery-otp-digit').allTextContents()).join('').trim();
  assert.match(otp, /^[0-9]{4}$/);
  await d.locator('#delivery-otp-input').fill(otp);
  await d.getByRole('button', { name: 'Confirm Delivery', exact: true }).click();
  await status('Delivered');

  // Verified ratings: only the delivered order can be reviewed, once per side.
  await c.getByRole('button', { name: /Rate your order/ }).click();
  const restaurantReview = c.locator('.review-subject-card').first();
  await restaurantReview.locator('.review-star').nth(4).click();
  await restaurantReview.locator('.review-comment-input').fill('The thali was fresh and hot.');
  await restaurantReview.getByRole('button', { name: 'Submit review', exact: true }).click();
  await restaurantReview.getByText(/Verified order/).waitFor();
  await c.getByRole('button', { name: 'Close reviews', exact: true }).click();

  await r.getByRole('link', { name: /Guest Reviews/ }).click();
  await r.getByText('The thali was fresh and hot.', { exact: true }).waitFor();
  await r.getByRole('button', { name: 'Reply publicly', exact: true }).click();
  await r.locator('.review-reply-form textarea').fill('Thank you for the kind words!');
  await r.getByRole('button', { name: 'Publish reply', exact: true }).click();
  await r.getByText('Thank you for the kind words!', { exact: true }).waitFor();

  const rows = name => store.readCollection(name);
  const orders = await rows('orders');
  assert.equal(orders.length,1);
  const [order] = orders;
  assert.equal(order.status,'Delivered');
  assert.equal(order.pricing.total,24528);
  const [partner] = await rows('delivery_partners');
  assert.equal(order.deliveryPartnerId,partner.id);
  assert.equal(partner.activeOrderId,null);
  assert.equal(partner.totalDeliveries,1);
  const [review] = await rows('reviews');
  assert.equal(review.orderId,order.id);
  assert.equal(review.subjectType,'restaurant');
  assert.equal(review.rating,5);
  assert.equal(review.verified,true);
  assert.equal(review.reply.message,'Thank you for the kind words!');
  const [restaurant] = await store.findAll('restaurants', entry => entry.id === order.restaurantId);
  assert.equal(restaurant.rating,5);
  assert.equal(restaurant.ratingCount,1);
  assert.deepEqual([...errors],[]);
  console.log('PASS: three UI registrations, onboarding, menu, checkout, claim, delivery, automatic tracking, verified review, restaurant reply and persisted totals.');
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
  assert.equal(store.db.databaseName,testDb);
  try { await store.db.dropDatabase(); } finally { await store.close(); await memory?.stop(); }
}
