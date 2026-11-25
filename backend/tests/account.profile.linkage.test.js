import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import express from 'express';
import { fileURLToPath } from 'url';

import { JsonStore } from '../src/utils/jsonStore.js';
import { AuthRepository } from '../src/modules/auth/auth.repository.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { AuthController } from '../src/modules/auth/auth.controller.js';
import { createAuthMiddleware } from '../src/middleware/auth.middleware.js';

import { RestaurantRepository } from '../src/modules/restaurants/restaurant.repository.js';
import { RestaurantService } from '../src/modules/restaurants/restaurant.service.js';
import { RestaurantController } from '../src/modules/restaurants/restaurant.controller.js';
import { createRestaurantRouter } from '../src/modules/restaurants/restaurant.routes.js';

import { MenuRepository } from '../src/modules/menus/menu.repository.js';
import { MenuService } from '../src/modules/menus/menu.service.js';
import { MenuController } from '../src/modules/menus/menu.controller.js';
import { createMenuRouter } from '../src/modules/menus/menu.routes.js';

import { OrderRepository } from '../src/modules/orders/order.repository.js';
import { OrderService } from '../src/modules/orders/order.service.js';
import { OrderController } from '../src/modules/orders/order.controller.js';
import { createOrderRouter } from '../src/modules/orders/order.routes.js';

import { DeliveryRepository } from '../src/modules/delivery/delivery.repository.js';
import { DeliveryService } from '../src/modules/delivery/delivery.service.js';
import { DeliveryController } from '../src/modules/delivery/delivery.controller.js';
import { createDeliveryRouter } from '../src/modules/delivery/delivery.routes.js';

import { CustomerRepository } from '../src/modules/customers/customer.repository.js';
import { sendSuccess } from '../src/utils/apiResponse.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROD_DATA_DIR = path.resolve(__dirname, '../data');

process.env.JWT_SECRET = 'test_jwt_secret_for_account_linkage_suite_12345';
process.env.JWT_EXPIRES_IN = '24h';

describe('Phase 2, Batch 1: Account-to-Profile Integration Tests', () => {
  let tempDir;
  let isolatedStore;
  let server;
  let baseUrl;

  let authRepo;
  let authService;
  let authMiddleware;
  let restaurantRepo;
  let restaurantService;
  let menuRepo;
  let menuService;
  let orderRepo;
  let orderService;
  let deliveryRepo;
  let deliveryService;
  let customerRepo;

  before(async () => {
    // 1. Create temporary directory and copy seeded demo data to ensure isolated testing
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'zaykaa-linkage-test-'));
    const collections = [
      'users',
      'customers',
      'restaurants',
      'menus',
      'orders',
      'delivery_partners',
    ];

    for (const col of collections) {
      const srcPath = path.join(PROD_DATA_DIR, `${col}.json`);
      const destPath = path.join(tempDir, `${col}.json`);
      const content = await fs.readFile(srcPath, 'utf8');
      await fs.writeFile(destPath, content, 'utf8');
    }

    // 2. Instantiate isolated store & repositories
    isolatedStore = new JsonStore(tempDir);
    authRepo = new AuthRepository(isolatedStore);
    customerRepo = new CustomerRepository(isolatedStore);
    restaurantRepo = new RestaurantRepository(isolatedStore);
    menuRepo = new MenuRepository(isolatedStore);
    orderRepo = new OrderRepository(isolatedStore);
    deliveryRepo = new DeliveryRepository(isolatedStore);

    // 3. Instantiate domain services
    authService = new AuthService(authRepo, customerRepo);
    restaurantService = new RestaurantService(restaurantRepo, authRepo);
    menuService = new MenuService(menuRepo, restaurantRepo);
    orderService = new OrderService(
      orderRepo,
      restaurantRepo,
      menuRepo,
      customerRepo,
      deliveryRepo
    );
    deliveryService = new DeliveryService(
      deliveryRepo,
      orderRepo,
      restaurantRepo,
      authRepo
    );

    // 4. Instantiate isolated middleware & controllers
    authMiddleware = createAuthMiddleware(authRepo);
    const authController = new AuthController(authService);
    const restaurantController = new RestaurantController(restaurantService);
    const menuController = new MenuController(menuService);
    const orderController = new OrderController(orderService);
    const deliveryController = new DeliveryController(deliveryService);

    const menuRouter = createMenuRouter(menuController, authMiddleware);
    const restaurantRouter = createRestaurantRouter(
      restaurantController,
      authMiddleware,
      menuRouter
    );
    const orderRouter = createOrderRouter(orderController, authMiddleware);
    const deliveryRouter = createDeliveryRouter(deliveryController, authMiddleware);

    // Auth router
    const authRouter = express.Router();
    authRouter.post('/register', authController.register);
    authRouter.post('/login', authController.login);
    authRouter.get('/me', authMiddleware.authenticateToken, authController.getMe);

    // Customer router
    const customerRouter = express.Router();
    customerRouter.use(authMiddleware.authenticateToken);
    customerRouter.get('/profile', async (req, res, next) => {
      try {
        const customer = await customerRepo.findById(req.user.id);
        if (!customer) {
          return res.status(404).json({ success: false, error: { message: 'Customer not found' } });
        }
        return sendSuccess(res, { statusCode: 200, data: customer });
      } catch (err) {
        next(err);
      }
    });

    // 5. Build isolated Express app
    const app = express();
    app.use(express.json());
    app.use('/api/auth', authRouter);
    app.use('/api/restaurants', restaurantRouter);
    app.use('/api/orders', orderRouter);
    app.use('/api/partners', deliveryRouter);
    app.use('/api/customers', customerRouter);

    // Error handler
    // eslint-disable-next-line no-unused-vars
    app.use((err, req, res, next) => {
      const statusCode = err.statusCode || err.status || 500;
      res.status(statusCode).json({
        success: false,
        error: {
          code: err.code || 'INTERNAL_SERVER_ERROR',
          message: err.message || 'An error occurred',
        },
      });
    });

    await new Promise((resolve) => {
      server = app.listen(0, () => {
        const port = server.address().port;
        baseUrl = `http://localhost:${port}/api`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    try {
      await fs.rm(tempDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup error
    }
  });

  // Helper function to login and get token
  async function login(email, password = 'password123') {
    const res = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const body = await res.json();
    const user = body.user || body.data?.user;
    const token = body.token || body.data?.token;
    return { status: res.status, body, user, token };
  }

  // --- 1. Existing seeded restaurant owner can retrieve their restaurant ---
  test('1. Existing seeded restaurant owner can retrieve their restaurant', async () => {
    const { status, user, token } = await login('punjabgrill@restaurant.com', 'password123');
    assert.equal(status, 200, 'Login for rest_user_01 must succeed');
    assert.ok(token, 'Must return JWT token');
    assert.equal(user?.role, 'restaurant');

    const res = await fetch(`${baseUrl}/restaurants/mine`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(res.status, 200, 'GET /restaurants/mine must return 200');
    const restData = await res.json();
    assert.equal(restData.success, true);
    assert.equal(restData.data.id, 'rest_001', 'Must return rest_001');
    assert.equal(restData.data.name, 'Spice Symphony');
    assert.equal(restData.data.ownerId, 'rest_user_01', 'Must be owned by rest_user_01');
  });

  // --- 2. Existing seeded restaurant owner can retrieve their orders ---
  test('2. Existing seeded restaurant owner can retrieve their orders', async () => {
    const { token } = await login('punjabgrill@restaurant.com', 'password123');

    const res = await fetch(`${baseUrl}/orders/restaurant/rest_001`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(res.status, 200, 'GET /orders/restaurant/rest_001 must return 200');
    const orderData = await res.json();
    assert.equal(orderData.success, true);
    assert.ok(Array.isArray(orderData.data), 'Orders must be an array');
    assert.equal(orderData.data.length, 4, 'Must return exactly 4 orders for rest_001');
    assert.ok(orderData.data.every((o) => o.restaurantId === 'rest_001'), 'All orders must belong to rest_001');
  });

  // --- 3. Another restaurant owner receives 403 when attempting unauthorized modifications ---
  test('3. Another restaurant owner receives 403 when attempting unauthorized modifications', async () => {
    // Register a second restaurant owner
    const regRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Competitor Chef',
        email: 'competitor@restaurant.com',
        password: 'Password123!',
        phone: '+91 98999 11111',
        role: 'restaurant',
      }),
    });
    const regData = await regRes.json();
    const otherToken = regData.token || regData.data?.token;
    assert.ok(otherToken, 'Second restaurant owner must obtain token');

    // 1. Attempt to view orders of rest_001
    const orderRes = await fetch(`${baseUrl}/orders/restaurant/rest_001`, {
      headers: { Authorization: `Bearer ${otherToken}` },
    });
    assert.equal(orderRes.status, 403, 'Competitor must receive 403 for rest_001 orders');

    // 2. Attempt to update a menu item belonging to rest_001
    const menuRes = await fetch(`${baseUrl}/restaurants/rest_001/menu/menu_12`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${otherToken}`,
      },
      body: JSON.stringify({ name: 'Tampered Dish', price: 99900 }),
    });
    assert.equal(menuRes.status, 403, 'Competitor must receive 403 for rest_001 menu update');

    // 3. Attempt to update restaurant profile of rest_001
    const updateRes = await fetch(`${baseUrl}/restaurants/rest_001`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${otherToken}`,
      },
      body: JSON.stringify({ name: 'Hijacked Restaurant' }),
    });
    assert.equal(updateRes.status, 403, 'Competitor must receive 403 for rest_001 profile update');
  });

  // --- 4. Existing seeded courier can retrieve their profile ---
  test('4. Existing seeded courier can retrieve their profile', async () => {
    const { status, user, token } = await login('ramesh@delivery.com', 'password123');
    assert.equal(status, 200, 'Login for del_user_01 must succeed');
    assert.ok(token, 'Must return JWT token');
    assert.equal(user?.role, 'delivery');

    const res = await fetch(`${baseUrl}/partners/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(res.status, 200, 'GET /partners/me must return 200');
    const partnerData = await res.json();
    assert.equal(partnerData.success, true);
    assert.equal(partnerData.data.id, 'del_01', 'Must return partner ID del_01');
    assert.equal(partnerData.data.userId, 'del_user_01', 'Must link to del_user_01');
    assert.equal(partnerData.data.vehicleType, 'Motorcycle');
  });

  // --- 5. Courier availability updates correctly ---
  test('5. Courier availability updates correctly', async () => {
    const { token } = await login('ramesh@delivery.com', 'password123');

    // Toggle to offline (isAvailable: false)
    const toggleOff = await fetch(`${baseUrl}/partners/availability`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ isAvailable: false }),
    });
    assert.equal(toggleOff.status, 200);
    const offData = await toggleOff.json();
    assert.equal(offData.data.isAvailable, false);

    // Toggle back to online (isAvailable: true)
    const toggleOn = await fetch(`${baseUrl}/partners/availability`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ isAvailable: true }),
    });
    assert.equal(toggleOn.status, 200);
    const onData = await toggleOn.json();
    assert.equal(onData.data.isAvailable, true);
  });

  // --- 6. New restaurant registration -> restaurant creation -> ownership works ---
  test('6. New restaurant registration -> restaurant creation -> ownership works', async () => {
    // 1. Register new restaurant user
    const regRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Fresh Kitchen Owner',
        email: 'fresh.owner@restaurant.com',
        password: 'OwnerPassword123!',
        phone: '+91 98111 77777',
        role: 'restaurant',
      }),
    });
    assert.equal(regRes.status, 201);
    const regData = await regRes.json();
    const newOwnerToken = regData.token || regData.data?.token;
    const newOwnerId = regData.user?.id || regData.data?.user?.id;
    assert.ok(newOwnerToken);
    assert.ok(newOwnerId);

    // 2. Verify /mine is initially 404
    const initialMine = await fetch(`${baseUrl}/restaurants/mine`, {
      headers: { Authorization: `Bearer ${newOwnerToken}` },
    });
    assert.equal(initialMine.status, 404, 'New owner should not have a restaurant initially');

    // 3. Create restaurant
    const createRes = await fetch(`${baseUrl}/restaurants`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${newOwnerToken}`,
      },
      body: JSON.stringify({
        name: 'The Royal Tandoor',
        description: 'Authentic coal-fired delicacies and gravies',
        cuisineTypes: ['North Indian', 'Mughlai'],
        address: {
          street: '100 Feet Road, Indiranagar',
          city: 'Bengaluru',
          pincode: '560038',
        },
        phone: '+91 98111 77777',
        imageUrl: '/assets/images/restaurants/royal-tandoor.jpg',
        isOpen: true,
      }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.data.ownerId, newOwnerId);
    assert.ok(created.data.id.startsWith('rst_'));

    // 4. Verify /mine now returns the created restaurant
    const afterMine = await fetch(`${baseUrl}/restaurants/mine`, {
      headers: { Authorization: `Bearer ${newOwnerToken}` },
    });
    assert.equal(afterMine.status, 200);
    const mineData = await afterMine.json();
    assert.equal(mineData.data.id, created.data.id);
    assert.equal(mineData.data.name, 'The Royal Tandoor');

    // 5. Verify owner can query orders (empty list)
    const ordersRes = await fetch(`${baseUrl}/orders/restaurant/${created.data.id}`, {
      headers: { Authorization: `Bearer ${newOwnerToken}` },
    });
    assert.equal(ordersRes.status, 200);
    const ordersData = await ordersRes.json();
    assert.deepEqual(ordersData.data, []);
  });

  // --- 7. New delivery registration -> profile onboarding -> dashboard works ---
  test('7. New delivery registration -> profile onboarding -> dashboard works', async () => {
    // 1. Register new delivery courier
    const regRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Suresh Express',
        email: 'suresh@delivery.com',
        password: 'DeliveryPassword123!',
        phone: '+91 98222 88888',
        role: 'delivery',
      }),
    });
    assert.equal(regRes.status, 201);
    const regData = await regRes.json();
    const courierToken = regData.token || regData.data?.token;
    const courierUserId = regData.user?.id || regData.data?.user?.id;

    // 2. Verify /partners/me is initially 404
    const initialMe = await fetch(`${baseUrl}/partners/me`, {
      headers: { Authorization: `Bearer ${courierToken}` },
    });
    assert.equal(initialMe.status, 404, 'New courier should not have a partner profile initially');

    // 3. Create partner profile
    const createRes = await fetch(`${baseUrl}/partners`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${courierToken}`,
      },
      body: JSON.stringify({
        vehicleType: 'Electric Vehicle',
        isAvailable: false,
      }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.data.userId, courierUserId);
    assert.equal(created.data.vehicleType, 'Electric Vehicle');
    assert.equal(created.data.isAvailable, false);
    assert.ok(created.data.id.startsWith('del_'));

    // 4. Verify /me and /dashboard work
    const meRes = await fetch(`${baseUrl}/partners/me`, {
      headers: { Authorization: `Bearer ${courierToken}` },
    });
    assert.equal(meRes.status, 200);

    const dashRes = await fetch(`${baseUrl}/partners/dashboard`, {
      headers: { Authorization: `Bearer ${courierToken}` },
    });
    assert.equal(dashRes.status, 200);
    const dashData = await dashRes.json();
    assert.equal(dashData.data.partner.id, created.data.id);
    assert.equal(dashData.data.activeOrder, null);
    assert.deepEqual(dashData.data.availableOrders, []);
  });

  // --- 8. Existing Customer registration and profile behavior remain unchanged ---
  test('8. Existing Customer registration and profile behavior remain unchanged', async () => {
    // 1. Customer registration creates user AND customer profile atomically
    const regRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Pooja Sharma',
        email: 'pooja.sharma@example.com',
        password: 'PoojaPassword123!',
        phone: '+91 98333 44444',
        role: 'customer',
      }),
    });
    assert.equal(regRes.status, 201);
    const regData = await regRes.json();
    const custToken = regData.token || regData.data?.token;
    const custId = regData.user?.id || regData.data?.user?.id;
    assert.ok(custToken);

    // 2. Customer profile is immediately retrievable
    const profileRes = await fetch(`${baseUrl}/customers/profile`, {
      headers: { Authorization: `Bearer ${custToken}` },
    });
    assert.equal(profileRes.status, 200);
    const profileData = await profileRes.json();
    assert.equal(profileData.data.id, custId);
    assert.equal(profileData.data.name, 'Pooja Sharma');
    assert.equal(profileData.data.email, 'pooja.sharma@example.com');
  });

  // --- 9. No duplicate restaurant/partner profiles are created by repeated onboarding ---
  test('9. No duplicate restaurant/partner profiles are created by repeated onboarding', async () => {
    // 1. Seeded restaurant owner attempting to create another restaurant -> 409
    const { token: restToken } = await login('punjabgrill@restaurant.com', 'password123');
    const dupRestRes = await fetch(`${baseUrl}/restaurants`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${restToken}`,
      },
      body: JSON.stringify({
        name: 'Duplicate Grill',
        cuisineTypes: ['North Indian'],
        address: {
          street: '12 Brigade Road',
          city: 'Bengaluru',
          pincode: '560001',
        },
        phone: '+91 98765 11111',
      }),
    });
    assert.equal(dupRestRes.status, 409, 'Duplicate restaurant creation must be rejected with 409 CONFLICT');

    // 2. Seeded courier attempting to create another partner profile -> 409
    const { token: delToken } = await login('ramesh@delivery.com', 'password123');
    const dupDelRes = await fetch(`${baseUrl}/partners`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${delToken}`,
      },
      body: JSON.stringify({
        vehicleType: 'Scooter',
      }),
    });
    assert.equal(dupDelRes.status, 409, 'Duplicate partner profile creation must be rejected with 409 CONFLICT');
  });

  // --- 9b. PUT/PATCH /restaurants/mine updates the authenticated owner's profile ---
  test("9b. PUT/PATCH /restaurants/mine updates the authenticated owner's profile", async () => {
    const regRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Mine Update Owner',
        email: 'mine.update@restaurant.com',
        password: 'OwnerPassword123!',
        phone: '+91 98444 12345',
        role: 'restaurant',
      }),
    });
    assert.equal(regRes.status, 201);
    const regData = await regRes.json();
    const token = regData.token || regData.data?.token;

    // No profile yet -> 404
    const beforeCreate = await fetch(`${baseUrl}/restaurants/mine`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ isOpen: false }),
    });
    assert.equal(beforeCreate.status, 404);

    const createRes = await fetch(`${baseUrl}/restaurants`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        name: 'Mine Update Kitchen',
        cuisineTypes: ['North Indian'],
        address: { street: '1 Test Street', city: 'Bengaluru', pincode: '560001' },
        phone: '+91 98444 12345',
      }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();

    const putRes = await fetch(`${baseUrl}/restaurants/mine`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: 'Mine Update Kitchen Renamed', isOpen: false }),
    });
    assert.equal(putRes.status, 200);
    const putBody = await putRes.json();
    assert.equal(putBody.data.id, created.data.id);
    assert.equal(putBody.data.name, 'Mine Update Kitchen Renamed');
    assert.equal(putBody.data.isOpen, false);

    const patchRes = await fetch(`${baseUrl}/restaurants/mine`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ description: 'Patched description' }),
    });
    assert.equal(patchRes.status, 200);
    const patchBody = await patchRes.json();
    assert.equal(patchBody.data.description, 'Patched description');
    assert.equal(patchBody.data.name, 'Mine Update Kitchen Renamed');

    // Persisted, not just echoed
    const mineRes = await fetch(`${baseUrl}/restaurants/mine`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const mineBody = await mineRes.json();
    assert.equal(mineBody.data.name, 'Mine Update Kitchen Renamed');
    assert.equal(mineBody.data.description, 'Patched description');
    assert.equal(mineBody.data.isOpen, false);

    // Invalid update rejected
    const invalidRes = await fetch(`${baseUrl}/restaurants/mine`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ address: { pincode: 'abc' } }),
    });
    assert.equal(invalidRes.status, 400);
  });

  // --- 9c. Vegetarian flag is validated, persisted, and filters menus ---
  test('9c. Vegetarian flag is validated, persisted, and filters menus', async () => {
    const { token } = await login('punjabgrill@restaurant.com', 'password123');

    const createRes = await fetch(`${baseUrl}/restaurants/rest_001/menu`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        name: 'Test Veg Delight',
        category: 'Main Course',
        price: 19900,
        isVeg: true,
        isAvailable: true,
      }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.data.isVeg, true, 'isVeg must be persisted on create');

    // Non-boolean isVeg rejected
    const badRes = await fetch(`${baseUrl}/restaurants/rest_001/menu`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: 'Bad Veg', category: 'Main Course', price: 100, isVeg: 'yes' }),
    });
    assert.equal(badRes.status, 400);

    // Filter includes the new veg item
    const vegRes = await fetch(`${baseUrl}/restaurants/rest_001/menu?isVeg=true`);
    assert.equal(vegRes.status, 200);
    const vegBody = await vegRes.json();
    const vegItems = (vegBody.data.categories || []).flatMap((group) => group.items);
    assert.ok(vegItems.some((item) => item.id === created.data.id));

    // Toggle to non-veg through update
    const updateRes = await fetch(`${baseUrl}/restaurants/rest_001/menu/${created.data.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ isVeg: false }),
    });
    assert.equal(updateRes.status, 200);
    const updateBody = await updateRes.json();
    assert.equal(updateBody.data.isVeg, false);

    const vegAfter = await fetch(`${baseUrl}/restaurants/rest_001/menu?isVeg=true`);
    const vegAfterBody = await vegAfter.json();
    const vegItemsAfter = (vegAfterBody.data.categories || []).flatMap((group) => group.items);
    assert.ok(!vegItemsAfter.some((item) => item.id === created.data.id));

    const diskItems = JSON.parse(
      await fs.readFile(path.join(tempDir, 'menus.json'), 'utf8')
    );
    const diskItem = diskItems.find((item) => item.id === created.data.id);
    assert.equal(diskItem.isVeg, false, 'isVeg update must be written to disk');
  });

  // --- 9d. Failed user-link writes roll back the created profile ---
  test('9d. Failed user-link writes roll back the created profile', async () => {
    const rollbackDir = await fs.mkdtemp(path.join(os.tmpdir(), 'zaykaa-rollback-test-'));
    try {
      const store = new JsonStore(rollbackDir);
      const rollbackAuthRepo = new AuthRepository(store);
      const rollbackDeliveryRepo = new DeliveryRepository(store);
      const rollbackRestaurantRepo = new RestaurantRepository(store);
      const rollbackOrderRepo = new OrderRepository(store);

      // Seed users/customers via the real auth service
      const rollbackAuthService = new AuthService(rollbackAuthRepo, new CustomerRepository(store));
      const courier = await rollbackAuthService.register({
        name: 'Rollback Courier',
        email: 'rollback.courier@example.com',
        password: 'RollbackPassword123!',
        phone: '+91 98555 11111',
        role: 'delivery',
      });
      const owner = await rollbackAuthService.register({
        name: 'Rollback Owner',
        email: 'rollback.owner@example.com',
        password: 'RollbackPassword123!',
        phone: '+91 98555 22222',
        role: 'restaurant',
      });

      const originalWrite = store._writeAtomic.bind(store);
      store._writeAtomic = async (collection, data) => {
        if (collection === 'users') {
          throw new Error('simulated users.json write failure');
        }
        return originalWrite(collection, data);
      };

      const deliveryService = new DeliveryService(
        rollbackDeliveryRepo,
        rollbackOrderRepo,
        rollbackRestaurantRepo,
        rollbackAuthRepo
      );
      await assert.rejects(
        () => deliveryService.createProfile(courier.user.id, { vehicleType: 'Scooter' }),
        (err) => {
          assert.equal(err.code, 'DELIVERY_PROFILE_CREATION_FAILED');
          assert.equal(err.rollbackSucceeded, true);
          return true;
        }
      );

      const restaurantService = new RestaurantService(rollbackRestaurantRepo, rollbackAuthRepo);
      await assert.rejects(
        () =>
          restaurantService.createRestaurant(owner.user.id, {
            name: 'Rollback Kitchen',
            cuisineTypes: ['North Indian'],
            address: { street: '1 Rollback Street', city: 'Bengaluru', pincode: '560001' },
            phone: '+91 98555 22222',
          }),
        (err) => {
          assert.equal(err.code, 'RESTAURANT_CREATION_FAILED');
          assert.equal(err.rollbackSucceeded, true);
          return true;
        }
      );

      store._writeAtomic = originalWrite;

      // Nothing must be left behind in either collection
      const partners = JSON.parse(
        await fs.readFile(path.join(rollbackDir, 'delivery_partners.json'), 'utf8')
      );
      const restaurants = JSON.parse(
        await fs.readFile(path.join(rollbackDir, 'restaurants.json'), 'utf8')
      );
      const users = JSON.parse(await fs.readFile(path.join(rollbackDir, 'users.json'), 'utf8'));
      assert.equal(partners.length, 0, 'Delivery profile must be rolled back');
      assert.equal(restaurants.length, 0, 'Restaurant profile must be rolled back');

      const courierAfter = users.find((u) => u.id === courier.user.id);
      const ownerAfter = users.find((u) => u.id === owner.user.id);
      assert.equal(courierAfter.partnerId, undefined);
      assert.equal(ownerAfter.restaurantId, undefined);
    } finally {
      await fs.rm(rollbackDir, { recursive: true, force: true });
    }
  });

  // --- 10. Seed data counts, IDs, prices and existing order histories remain preserved ---
  test('10. Seed data counts, IDs, prices and existing order histories remain preserved', async () => {
    // Read the real production data files on disk directly
    const users = JSON.parse(await fs.readFile(path.join(PROD_DATA_DIR, 'users.json'), 'utf8'));
    const customers = JSON.parse(await fs.readFile(path.join(PROD_DATA_DIR, 'customers.json'), 'utf8'));
    const restaurants = JSON.parse(await fs.readFile(path.join(PROD_DATA_DIR, 'restaurants.json'), 'utf8'));
    const menus = JSON.parse(await fs.readFile(path.join(PROD_DATA_DIR, 'menus.json'), 'utf8'));
    const orders = JSON.parse(await fs.readFile(path.join(PROD_DATA_DIR, 'orders.json'), 'utf8'));
    const partners = JSON.parse(await fs.readFile(path.join(PROD_DATA_DIR, 'delivery_partners.json'), 'utf8'));

    // Record counts
    assert.equal(users.length, 6, 'users.json must maintain 6 records');
    assert.equal(customers.length, 4, 'customers.json must maintain 4 records');
    assert.equal(restaurants.length, 7, 'restaurants.json must maintain 7 records');
    assert.equal(menus.length, 20, 'menus.json must maintain 20 records');
    assert.equal(orders.length, 13, 'orders.json must maintain 13 records');
    assert.equal(partners.length, 1, 'delivery_partners.json must have exactly 1 record (del_01)');

    // Specific linkage checks
    const rest001 = restaurants.find((r) => r.id === 'rest_001');
    assert.equal(rest001.ownerId, 'rest_user_01', 'rest_001 must have ownerId = rest_user_01');

    const restUser01 = users.find((u) => u.id === 'rest_user_01');
    assert.equal(restUser01.restaurantId, 'rest_001', 'rest_user_01 must have restaurantId = rest_001');

    const del01 = partners.find((p) => p.id === 'del_01');
    assert.equal(del01.userId, 'del_user_01', 'del_01 must have userId = del_user_01');

    const delUser01 = users.find((u) => u.id === 'del_user_01');
    assert.equal(delUser01.partnerId, 'del_01', 'del_user_01 must have partnerId = del_01');

    // Historical orders preservation check
    const ordHistorical = orders.find((o) => o.id === 'ord_102938475');
    assert.equal(ordHistorical.status, 'Placed');
    assert.equal(ordHistorical.pricing.total, 62800, 'Price must be 62800 paise');
    assert.equal(ordHistorical.items[0].price, 28000, 'Item price must be 28000 paise');

    // Menu prices in paise
    const paneer = menus.find((m) => m.id === 'menu_12');
    assert.equal(paneer.price, 28000, 'Menu item price must remain in integer paise');
  });
});
