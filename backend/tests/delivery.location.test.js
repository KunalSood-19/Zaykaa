import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import express from 'express';
import { JsonStore } from './support/jsonStore.js';
import { AuthRepository } from '../src/modules/auth/auth.repository.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { createAuthMiddleware } from '../src/middleware/auth.middleware.js';
import { RestaurantRepository } from '../src/modules/restaurants/restaurant.repository.js';
import { DeliveryRepository } from '../src/modules/delivery/delivery.repository.js';
import { DeliveryService } from '../src/modules/delivery/delivery.service.js';
import { DeliveryController } from '../src/modules/delivery/delivery.controller.js';
import { createDeliveryRouter } from '../src/modules/delivery/delivery.routes.js';
import { OrderRepository } from '../src/modules/orders/order.repository.js';
import { MenuRepository } from '../src/modules/menus/menu.repository.js';
import { CustomerRepository } from '../src/modules/customers/customer.repository.js';
import { OrderService } from '../src/modules/orders/order.service.js';
import { RestaurantService } from '../src/modules/restaurants/restaurant.service.js';
import { validateRestaurantCreate } from '../src/modules/restaurants/restaurant.validation.js';
import { validateLocationUpdate } from '../src/modules/delivery/delivery.validation.js';

process.env.JWT_SECRET = 'test_jwt_secret_for_delivery_location_tests_12345';

describe('Delivery location capture', () => {
  let tempDir;
  let store;
  let server;
  let baseUrl;
  let deliveryService;
  let deliveryToken;
  let partnerId;
  let restaurantId;
  let customerId;
  let orderService;
  let menuItemId;
  let restaurantService;
  let ownerId;

  before(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'zaykaa-location-'));
    store = new JsonStore(tempDir);

    const authRepository = new AuthRepository(store);
    const customerRepository = new CustomerRepository(store);
    const restaurantRepository = new RestaurantRepository(store);
    const deliveryRepository = new DeliveryRepository(store);
    const orderRepository = new OrderRepository(store);
    const menuRepository = new MenuRepository(store);
    const authService = new AuthService(authRepository, customerRepository);
    const authMiddleware = createAuthMiddleware(authRepository);

    deliveryService = new DeliveryService(
      deliveryRepository,
      orderRepository,
      restaurantRepository,
      authRepository
    );
    const controller = new DeliveryController(deliveryService);
    const router = createDeliveryRouter(controller, authMiddleware);

    const app = express();
    app.use(express.json());
    app.use('/api/partners', router);
    // eslint-disable-next-line no-unused-vars
    app.use((err, req, res, next) => {
      res.status(err.statusCode || 500).json({
        success: false,
        error: { code: err.code || 'INTERNAL_SERVER_ERROR', message: err.message },
      });
    });

    await new Promise((resolve) => {
      server = app.listen(0, () => {
        baseUrl = `http://localhost:${server.address().port}/api/partners`;
        resolve();
      });
    });

    const rider = await authService.register({
      name: 'Location Rider',
      email: 'location.rider@zaykaa.test',
      password: 'LocationPass123!',
      phone: '9876500999',
      role: 'delivery',
    });
    deliveryToken = rider.token;
    const partner = await deliveryService.createProfile(rider.user.id, {
      vehicleType: 'Scooter',
      isAvailable: false,
    });
    partnerId = partner.id;

    const owner = await authService.register({
      name: 'Location Owner',
      email: 'location.owner@zaykaa.test',
      password: 'LocationPass123!',
      phone: '9876500888',
      role: 'restaurant',
    });
    ownerId = owner.user.id;
    restaurantService = new RestaurantService(restaurantRepository);
    const restaurant = await restaurantRepository.createRestaurantWithUniqueOwner({
      ownerId: owner.user.id,
      name: 'Pin Point Kitchen',
      description: 'Coordinates test kitchen',
      cuisineTypes: ['Indian'],
      address: { street: '10 Residency Road', city: 'Bengaluru', pincode: '560025' },
      location: { latitude: 12.9716, longitude: 77.5946 },
      phone: '9876500777',
      isOpen: true,
    });
    restaurantId = restaurant.id;

    await menuRepository.create({
      restaurantId,
      name: 'Coordinate Curry',
      price: 19900,
      isAvailable: true,
      dietaryType: 'veg',
    });
    menuItemId = (await menuRepository.findByRestaurantId(restaurantId))[0].id;

    const customer = await authService.register({
      name: 'Location Customer',
      email: 'location.customer@zaykaa.test',
      password: 'LocationPass123!',
      phone: '9876500666',
      role: 'customer',
    });
    customerId = customer.user.id;

    orderService = new OrderService(
      orderRepository,
      restaurantRepository,
      deliveryRepository,
      menuRepository,
      customerRepository
    );
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  test('validation rejects half a coordinate and out-of-range values', () => {
    assert.equal(validateLocationUpdate({ latitude: 12.9, longitude: 77.6 }).valid, true);
    assert.equal(validateLocationUpdate({ latitude: 12.9 }).valid, false);
    assert.equal(validateLocationUpdate({ latitude: 120, longitude: 77.6 }).valid, false);
    assert.equal(validateLocationUpdate({ latitude: 12.9, longitude: 300 }).valid, false);
    assert.equal(validateLocationUpdate({ latitude: 12.9, longitude: 77.6, extra: true }).valid, false);
  });

  test('a restaurant owner can set and clear the kitchen pin from their profile', async () => {
    const saved = await restaurantService.updateMyRestaurant(ownerId, {
      location: { latitude: 12.9352, longitude: 77.6245 },
    });
    assert.deepEqual(saved.location, { latitude: 12.9352, longitude: 77.6245 });

    const stored = await restaurantService.getRestaurantById(restaurantId);
    assert.deepEqual(stored.location, { latitude: 12.9352, longitude: 77.6245 });

    const cleared = await restaurantService.updateMyRestaurant(ownerId, { location: null });
    assert.equal(cleared.location, null);

    await assert.rejects(
      () => restaurantService.updateMyRestaurant(ownerId, { location: { latitude: 12.9 } }),
      (err) => err.statusCode === 400
    );
    // A rejected pin must not silently replace the stored one.
    const afterReject = await restaurantService.getRestaurantById(restaurantId);
    assert.equal(afterReject.location, null);

    // Restore the seeded pin so later order tests keep a real coordinate basis.
    const restored = await restaurantService.updateMyRestaurant(ownerId, {
      location: { latitude: 12.9716, longitude: 77.5946 },
    });
    assert.deepEqual(restored.location, { latitude: 12.9716, longitude: 77.5946 });
  });

  test('a courier can share a location and it is stored with a freshness timestamp', async () => {
    const res = await fetch(`${baseUrl}/location`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${deliveryToken}`,
      },
      body: JSON.stringify({ latitude: 12.9352, longitude: 77.6245 }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.id, partnerId);
    assert.deepEqual(body.data.currentLocation, { latitude: 12.9352, longitude: 77.6245 });
    assert.ok(body.data.locationUpdatedAt);
  });

  test('an invalid location is rejected without changing the stored pin', async () => {
    const before = await deliveryService.getProfileByUserId(
      (await store.findById('delivery_partners', partnerId)).userId
    );

    const res = await fetch(`${baseUrl}/location`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${deliveryToken}`,
      },
      body: JSON.stringify({ latitude: 'north', longitude: 77.6245 }),
    });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error.code, 'VALIDATION_ERROR');

    const after = await deliveryService.getProfileByUserId(before.userId);
    assert.deepEqual(after.currentLocation, before.currentLocation);
  });

  test('the profile update endpoint cannot be used to spoof a location', async () => {
    const res = await fetch(`${baseUrl}/profile`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${deliveryToken}`,
      },
      body: JSON.stringify({
        vehicleType: 'Scooter',
        currentLocation: { latitude: 1, longitude: 1 },
      }),
    });
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error.code, 'VALIDATION_ERROR');
  });

  test('restaurant validation accepts an optional location and rejects a malformed one', () => {
    const base = {
      name: 'Pin Point Kitchen',
      cuisineTypes: ['Indian'],
      address: { street: '10 Residency Road', city: 'Bengaluru', pincode: '560025' },
      phone: '9876500777',
      location: { latitude: 12.9716, longitude: 77.5946 },
    };
    assert.equal(validateRestaurantCreate(base).valid, true);
    assert.equal(
      validateRestaurantCreate({ ...base, location: { latitude: 12.9716 } }).valid,
      false
    );
    assert.equal(
      validateRestaurantCreate({ ...base, location: { latitude: 12.9716, longitude: 77.5946, extra: 1 } }).valid,
      false
    );
  });

  test('a customer location is stored on the order and produces a delivery promise', async () => {
    const order = await orderService.createOrder({
      customerId,
      restaurantId,
      items: [{ itemId: menuItemId, quantity: 1 }],
      deliveryAddress: {
        street: '22 Church Street',
        city: 'Bengaluru',
        pincode: '560001',
        location: { latitude: 12.975, longitude: 77.605 },
      },
    });

    assert.deepEqual(order.deliveryAddress.location, { latitude: 12.975, longitude: 77.605 });
    assert.ok(order.deliveryPromise);
    assert.equal(order.deliveryPromise.distanceBasis, 'coordinates');
    assert.ok(order.deliveryPromise.promisedAt);
    assert.ok(order.statusHistory.some((entry) => entry.status === 'Placed'));
  });

  test('a malformed customer location fails validation', async () => {
    await assert.rejects(
      () =>
        orderService.createOrder({
          customerId,
          restaurantId,
          items: [{ itemId: menuItemId, quantity: 1 }],
          deliveryAddress: {
            street: '22 Church Street',
            city: 'Bengaluru',
            pincode: '560001',
            location: { latitude: 999, longitude: 77.605 },
          },
        }),
      (err) => err.statusCode === 400 && err.code === 'VALIDATION_ERROR'
    );
  });
});
