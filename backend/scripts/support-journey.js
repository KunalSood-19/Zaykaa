// Browser smoke test for the support assistant. A customer signs in, asks an
// order question, and escalates the conversation into a verified complaint.
import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';
import store from '../src/utils/mongoStore.js';
import { startMemoryMongo } from './memory-mongo.js';
import { AuthRepository } from '../src/modules/auth/auth.repository.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { CustomerRepository } from '../src/modules/customers/customer.repository.js';
import { RestaurantRepository } from '../src/modules/restaurants/restaurant.repository.js';
import { DeliveryRepository } from '../src/modules/delivery/delivery.repository.js';
import { OrderRepository } from '../src/modules/orders/order.repository.js';

const testDb = 'zjs_' + randomUUID().replaceAll('-', '');
process.env.JWT_SECRET = randomUUID();
const memory = process.env.ZAYKAA_MEMORY_DB === '1'
  ? await startMemoryMongo({ dbName: testDb })
  : null;
if (!memory) process.env.MONGODB_DB_NAME = testDb;
await store.connect();
const { default: app } = await import('../src/app.js');
const server = app.listen(0, '127.0.0.1');
await new Promise(resolve => server.once('listening', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;

const CUSTOMER_EMAIL = 'support-customer@zaykaa.test';
const CUSTOMER_PASSWORD = 'SupportPass123!';
let browser;

try {
  const authRepository = new AuthRepository(store);
  const customerRepository = new CustomerRepository(store);
  const restaurantRepository = new RestaurantRepository(store);
  const deliveryRepository = new DeliveryRepository(store);
  const orderRepository = new OrderRepository(store);
  const authService = new AuthService(authRepository, customerRepository);

  const customer = await authService.register({
    name: 'Support Customer',
    email: CUSTOMER_EMAIL,
    password: CUSTOMER_PASSWORD,
    phone: '9876500011',
    role: 'customer',
  });
  const owner = await authService.register({
    name: 'Support Owner',
    email: 'support-owner@zaykaa.test',
    password: 'SupportOwner123!',
    phone: '9876500012',
    role: 'restaurant',
  });
  const rider = await authService.register({
    name: 'Support Rider',
    email: 'support-rider@zaykaa.test',
    password: 'SupportRider123!',
    phone: '9876500013',
    role: 'delivery',
  });

  await store.create('restaurants', {
    id: 'rst_support_journey',
    ownerId: owner.user.id,
    name: 'Support Kitchen',
    rating: 4.1,
    ratingCount: 30,
  });
  await store.create('delivery_partners', {
    id: 'del_support_journey',
    userId: rider.user.id,
    vehicleType: 'Bicycle',
    totalDeliveries: 18,
    rating: 4.5,
    ratingCount: 9,
  });

  const now = new Date().toISOString();
  const order = await orderRepository.create({
    customerId: customer.user.id,
    customerName: customer.user.name,
    restaurantId: 'rst_support_journey',
    restaurantName: 'Support Kitchen',
    deliveryPartnerId: 'del_support_journey',
    status: 'Accepted',
    items: [
      { itemId: 'itm_1', name: 'Paneer Thali', quantity: 1, price: 20000 },
      { itemId: 'itm_2', name: 'Masala Chai', quantity: 1, price: 3000 },
    ],
    pricing: { subtotal: 23000, deliveryFee: 4000, tax: 1000, total: 28000 },
    deliveryAddress: { street: '7 Test Lane', city: 'Bengaluru', pincode: '560001' },
    timestamps: { createdAt: now, updatedAt: now },
  });

  browser = await chromium.launch({ channel: 'chrome' });
  const errors = new Set();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(22000);
  page.on('dialog', dialog => dialog.accept());
  page.on('pageerror', err => errors.add(err.message));
  page.on('console', msg => {
    if (msg.type() === 'error' && !msg.text().startsWith('Failed to load resource:')) {
      errors.add(msg.text());
    }
  });
  page.on('requestfailed', req => {
    if (req.url().startsWith(origin) && req.failure()?.errorText !== 'net::ERR_ABORTED') {
      errors.add(`${req.failure()?.errorText} ${new URL(req.url()).pathname}`);
    }
  });

  await page.goto(`${origin}/customer/`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Sign In' }).first().click();
  await page.getByLabel('Email Address *').fill(CUSTOMER_EMAIL);
  await page.getByLabel('Password *').fill(CUSTOMER_PASSWORD);
  await page.locator('#login-submit-btn').click();
  await page.getByText('Support Customer').first().waitFor();

  await page.getByRole('button', { name: 'Open support assistant' }).click();
  await page.getByText('Zaykaa Support').waitFor();
  await page.getByText('Guided assistant').waitFor();

  const composer = page.getByLabel('Message the support assistant');
  await composer.fill('Where is my order?');
  await composer.press('Enter');
  await page.getByText(order.id, { exact: false }).waitFor();
  await page.getByText('Accepted', { exact: false }).first().waitFor();

  await page.getByRole('button', { name: 'I want a refund' }).first().click();
  await page.getByRole('button', { name: 'File a verified complaint' }).waitFor();
  await page.getByRole('button', { name: 'File a verified complaint' }).click();
  await page.getByText('filed for review', { exact: false }).waitFor();

  const conversations = await store.readCollection('support_conversations');
  assert.equal(conversations.length, 1);
  assert.equal(conversations[0].status, 'escalated');
  assert.equal(conversations[0].userId, customer.user.id);
  assert.equal(conversations[0].escalation.complaintId.startsWith('cmp_'), true);

  const complaints = await store.readCollection('complaints');
  assert.equal(complaints.length, 1);
  assert.equal(complaints[0].orderId, order.id);
  assert.equal(complaints[0].complainantId, customer.user.id);
  assert.equal(complaints[0].category, 'payment');

  // Reloading must restore the same conversation rather than starting over.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByText('Support Customer').first().waitFor();
  await page.getByRole('button', { name: 'Open support assistant' }).click();
  await page.getByText('filed for review', { exact: false }).waitFor();
  assert.deepEqual([...errors], []);

  console.log(
    'PASS: support assistant answered from live order context, kept history across reloads and filed a verified complaint.'
  );
} finally {
  if (browser) await browser.close();
  await new Promise(resolve => server.close(resolve));
  if (memory) await memory.stop();
}

// Smoke script: exit explicitly so a lingering browser helper cannot hold the
// process open after the journey passed.
process.exit(0);
