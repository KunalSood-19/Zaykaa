// Browser smoke test for the admin trust console. Fixtures are seeded directly;
// every moderation action after sign-in goes through the UI.
import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { chromium } from 'playwright-core';
import store from '../src/utils/mongoStore.js';
import { startMemoryMongo } from './memory-mongo.js';
import { AuthRepository } from '../src/modules/auth/auth.repository.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { CustomerRepository } from '../src/modules/customers/customer.repository.js';
import { RestaurantRepository } from '../src/modules/restaurants/restaurant.repository.js';
import { DeliveryRepository } from '../src/modules/delivery/delivery.repository.js';
import { OrderRepository } from '../src/modules/orders/order.repository.js';
import { ComplaintService } from '../src/modules/complaints/complaint.service.js';

const testDb = 'zja_' + randomUUID().replaceAll('-', '');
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

const ADMIN_EMAIL = 'trust@zaykaa.test';
const ADMIN_PASSWORD = 'TrustConsole123!';
let browser;

try {
  const authRepository = new AuthRepository(store);
  const customerRepository = new CustomerRepository(store);
  const restaurantRepository = new RestaurantRepository(store);
  const deliveryRepository = new DeliveryRepository(store);
  const orderRepository = new OrderRepository(store);
  const authService = new AuthService(authRepository, customerRepository);
  const complaintService = new ComplaintService({
    orderRepository,
    restaurantRepository,
    deliveryRepository,
    customerRepository,
  });

  await authRepository.createUserWithUniqueEmail({
    id: 'usr_admin_journey',
    name: 'Journey Admin',
    email: ADMIN_EMAIL,
    phone: '',
    role: 'admin',
    passwordHash: await bcrypt.hash(ADMIN_PASSWORD, 10),
  });

  const customer = await authService.register({
    name: 'Journey Customer',
    email: 'customer@zaykaa.test',
    password: 'CustomerPass123!',
    phone: '9876500001',
    role: 'customer',
  });
  const owner = await authService.register({
    name: 'Journey Owner',
    email: 'owner@zaykaa.test',
    password: 'OwnerPass123!',
    phone: '9876500002',
    role: 'restaurant',
  });
  const rider = await authService.register({
    name: 'Journey Rider',
    email: 'rider@zaykaa.test',
    password: 'RiderPass123!',
    phone: '9876500003',
    role: 'delivery',
  });

  await store.create('restaurants', {
    id: 'rst_journey',
    ownerId: owner.user.id,
    name: 'Journey Kitchen',
    rating: 3.1,
    ratingCount: 10,
    verifiedRating: 2.5,
    verifiedRatingCount: 2,
  });
  await store.create('delivery_partners', {
    id: 'del_journey',
    userId: rider.user.id,
    vehicleType: 'Bicycle',
    totalDeliveries: 12,
    rating: 4.4,
    ratingCount: 8,
  });

  const now = new Date().toISOString();
  const order = await orderRepository.create({
    customerId: customer.user.id,
    customerName: customer.user.name,
    restaurantId: 'rst_journey',
    restaurantName: 'Journey Kitchen',
    deliveryPartnerId: 'del_journey',
    status: 'Delivered',
    items: [{ itemId: 'itm_1', name: 'Thali', quantity: 1, price: 20000 }],
    pricing: { subtotal: 20000, deliveryFee: 4000, tax: 1000, total: 25000 },
    deliveryAddress: { street: '1 Test Lane', city: 'Bengaluru', pincode: '560001' },
    timestamps: { createdAt: now, updatedAt: now, deliveredAt: now },
  });

  await complaintService.fileComplaint(customer.user, {
    orderId: order.id,
    subjectType: 'restaurant',
    category: 'hygiene',
    severity: 'critical',
    description: 'Packaging was torn and the food arrived cold and unsafe.',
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

  await page.goto(`${origin}/admin/`, { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Staff Email *').fill(ADMIN_EMAIL);
  await page.getByLabel('Password *').fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Sign In to Console', exact: true }).click();

  await page.getByRole('heading', { name: 'Trust & Safety Overview', level: 2 }).waitFor();
  await page.getByText('Open complaints').waitFor();
  await page.getByRole('link', { name: /Complaint Queue/ }).click();
  await page.getByText('Journey Kitchen', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Review', exact: true }).click();
  await page.getByLabel('Decision').selectOption('resolved');
  await page.getByLabel('Resolution note').fill('Reviewed with the kitchen and refunded the customer.');
  await page.getByRole('button', { name: 'Save decision', exact: true }).click();
  await page.getByText('Resolved', { exact: true }).first().waitFor();

  await page.getByRole('link', { name: /Accounts & Dossiers/ }).click();
  await page.getByText('Journey Kitchen', { exact: true }).click();
  await page.getByText('blended rating').waitFor();
  await page.getByText('Critical safety or hygiene complaint on record').waitFor();
  await page.getByLabel('Reason (shown to the account)').fill(
    'Critical hygiene complaint confirmed after evidence review.'
  );
  await page.getByLabel('Duration (days)').fill('7');
  await page.getByRole('button', { name: 'Suspend account', exact: true }).click();
  await page.getByText('Active until', { exact: false }).waitFor();
  await page.getByRole('button', { name: 'Close', exact: true }).click();

  // Seed the appeal through the API as the suspended owner, then decide it in the UI.
  const ownerLogin = await authService.login({ email: 'owner@zaykaa.test', password: 'OwnerPass123!' });
  const suspensionResponse = await fetch(`${origin}/api/appeals/me`, {
    headers: { Authorization: `Bearer ${ownerLogin.token}` },
  });
  const suspension = (await suspensionResponse.json()).data;
  await fetch(`${origin}/api/appeals`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${ownerLogin.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      suspensionId: suspension.id,
      message: 'The packaging failure was a one-off courier issue and we have corrected it.',
    }),
  });

  await page.getByRole('link', { name: /Appeals/ }).click();
  await page.getByText('Journey Kitchen', { exact: true }).waitFor();
  await page.getByLabel('Decision', { exact: true }).selectOption('overturned');
  await page.getByLabel('Decision reason').fill('Evidence did not support the severity.');
  await page.getByRole('button', { name: 'Record decision', exact: true }).click();
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await page.getByText('Overturned', { exact: true }).first().waitFor();

  await page.getByRole('link', { name: /Audit History/ }).click();
  await page.getByText('suspension · created', { exact: false }).waitFor();
  await page.getByText('appeal · overturned', { exact: false }).waitFor();

  const [suspensions] = await Promise.all([store.readCollection('suspensions')]);
  assert.equal(suspensions.length, 1);
  assert.equal(suspensions[0].status, 'lifted');
  assert.equal(suspensions[0].appeal.status, 'overturned');
  const [complaints] = await Promise.all([store.readCollection('complaints')]);
  assert.equal(complaints[0].status, 'resolved');
  assert.deepEqual([...errors], []);

  console.log(
    'PASS: admin sign-in, complaint resolution, evidence dossier, suspension, appeal overturn, audit trail and no browser errors.'
  );
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
  await memory?.stop();
}
