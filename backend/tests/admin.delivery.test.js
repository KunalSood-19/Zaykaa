import { test, describe, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import express from 'express';
import bcrypt from 'bcryptjs';
import { JsonStore } from './support/jsonStore.js';
import { AuthRepository } from '../src/modules/auth/auth.repository.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { CustomerRepository } from '../src/modules/customers/customer.repository.js';
import { RestaurantRepository } from '../src/modules/restaurants/restaurant.repository.js';
import { DeliveryRepository } from '../src/modules/delivery/delivery.repository.js';
import { OrderRepository } from '../src/modules/orders/order.repository.js';
import { AuditRepository } from '../src/modules/audit/audit.repository.js';
import { AuditService } from '../src/modules/audit/audit.service.js';
import { AdminService } from '../src/modules/admin/admin.service.js';
import { AdminController } from '../src/modules/admin/admin.controller.js';
import { createAdminRouter } from '../src/modules/admin/admin.routes.js';
import { createAuthMiddleware } from '../src/middleware/auth.middleware.js';

process.env.JWT_SECRET = 'test_jwt_secret_for_admin_delivery_suite_12345';

const ADMIN_PASSWORD = 'AdminPass123!';
const USER_PASSWORD = 'UserPass123!';

describe('Admin delivery dispatch', () => {
  let tempDir;
  let store;
  let server;
  let origin;
  let authService;
  let auditService;
  let adminService;
  let orderRepository;

  let adminToken;
  let customerToken;
  let outsiderToken;

  let customerUser;
  let restaurantId = 'rst_dispatch';
  let availablePartner;
  let offlinePartner;

  const call = async (pathname, { method = 'GET', token, body } = {}) => {
    const response = await fetch(`${origin}${pathname}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const json = await response.json().catch(() => ({}));
    return { status: response.status, body: json };
  };

  const createOrder = (overrides = {}) => {
    const now = new Date().toISOString();
    return store.create('orders', {
      customerId: customerUser.id,
      customerName: 'Dispatch Customer',
      customerPhone: '9876500111',
      restaurantId,
      restaurantName: 'Dispatch Kitchen',
      status: 'Preparing',
      items: [{ itemId: 'item_dispatch', name: 'Dispatch Dish', quantity: 1, price: 20000 }],
      pricing: { subtotal: 20000, deliveryFee: 4000, tax: 1000, total: 25000 },
      deliveryAddress: {
        street: '5 Dispatch Road',
        city: 'Bengaluru',
        pincode: '560001',
        location: { latitude: 12.975, longitude: 77.605 },
      },
      timestamps: { createdAt: now, updatedAt: now },
      ...overrides,
    });
  };

  before(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'zaykaa-admin-dispatch-'));
    store = new JsonStore(tempDir);

    const authRepository = new AuthRepository(store);
    const customerRepository = new CustomerRepository(store);
    const restaurantRepository = new RestaurantRepository(store);
    const deliveryRepository = new DeliveryRepository(store);
    orderRepository = new OrderRepository(store);
    const auditRepository = new AuditRepository(store);

    authService = new AuthService(authRepository, customerRepository);
    auditService = new AuditService(auditRepository);
    adminService = new AdminService({
      authRepository,
      restaurantRepository,
      deliveryRepository,
      customerRepository,
      orderRepository,
      auditService,
    });

    const controller = new AdminController(adminService);
    const router = createAdminRouter(controller, createAuthMiddleware(authRepository));

    const app = express();
    app.use(express.json());
    app.use('/api/admin', router);
    // eslint-disable-next-line no-unused-vars
    app.use((err, req, res, next) => {
      res.status(err.statusCode || 500).json({
        success: false,
        error: {
          code: err.code || 'INTERNAL_SERVER_ERROR',
          message: err.message,
          ...(err.details ? { details: err.details } : {}),
        },
      });
    });

    await new Promise((resolve) => {
      server = app.listen(0, () => {
        origin = `http://localhost:${server.address().port}`;
        resolve();
      });
    });

    await authRepository.createUserWithUniqueEmail({
      id: 'usr_dispatch_admin',
      name: 'Dispatch Admin',
      email: 'dispatch.admin@zaykaa.test',
      phone: '',
      role: 'admin',
      passwordHash: await bcrypt.hash(ADMIN_PASSWORD, 10),
    });

    const customer = await authService.register({
      name: 'Dispatch Customer',
      email: 'dispatch.customer@zaykaa.test',
      password: USER_PASSWORD,
      phone: '9876500111',
      role: 'customer',
    });
    customerUser = customer.user;
    customerToken = customer.token;

    const outsider = await authService.register({
      name: 'Outsider',
      email: 'dispatch.outsider@zaykaa.test',
      password: USER_PASSWORD,
      phone: '9876500222',
      role: 'customer',
    });
    outsiderToken = outsider.token;

    const owner = await authService.register({
      name: 'Dispatch Owner',
      email: 'dispatch.owner@zaykaa.test',
      password: USER_PASSWORD,
      phone: '9876500333',
      role: 'restaurant',
    });
    await store.create('restaurants', {
      id: restaurantId,
      ownerId: owner.user.id,
      name: 'Dispatch Kitchen',
      address: { street: '9 Kitchen Lane', city: 'Bengaluru', pincode: '560001' },
      location: { latitude: 12.9716, longitude: 77.5946 },
      phone: '9876500444',
      isOpen: true,
    });

    const availableRider = await authService.register({
      name: 'Near Rider',
      email: 'near.rider@zaykaa.test',
      password: USER_PASSWORD,
      phone: '9876500555',
      role: 'delivery',
    });
    availablePartner = await store.create('delivery_partners', {
      id: 'del_near',
      userId: availableRider.user.id,
      vehicleType: 'Motorcycle',
      isAvailable: true,
      activeOrderId: null,
      totalDeliveries: 42,
      rating: 4.8,
      ratingCount: 12,
      currentLocation: { latitude: 12.972, longitude: 77.595 },
      locationUpdatedAt: new Date().toISOString(),
    });

    const offlineRider = await authService.register({
      name: 'Offline Rider',
      email: 'offline.rider@zaykaa.test',
      password: USER_PASSWORD,
      phone: '9876500666',
      role: 'delivery',
    });
    offlinePartner = await store.create('delivery_partners', {
      id: 'del_offline',
      userId: offlineRider.user.id,
      vehicleType: 'Bicycle',
      isAvailable: false,
      activeOrderId: null,
      totalDeliveries: 4,
      rating: 4.1,
      ratingCount: 2,
    });

    adminToken = (await authService.login({ email: 'dispatch.admin@zaykaa.test', password: ADMIN_PASSWORD })).token;
  });

  beforeEach(async () => {
    await store._writeAtomic('orders', []);
    await store._writeAtomic('delivery_partners', [availablePartner, offlinePartner]);
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (tempDir) await fs.rm(tempDir, { recursive: true, force: true });
  });

  test('the board surfaces delayed and unassigned orders with courier load', async () => {
    const old = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    const promised = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const delayed = await createOrder({
      status: 'Out for Delivery',
      deliveryPartnerId: availablePartner.id,
      deliveryPartnerName: 'Near Rider',
      deliveryPartnerPhone: '9876500555',
      deliveryVehicleType: 'Motorcycle',
      timestamps: { createdAt: old, updatedAt: old },
      deliveryPromise: { promisedAt: promised, totalMinutes: 40 },
    });
    await store.update('delivery_partners', availablePartner.id, {
      activeOrderId: delayed.id,
      isAvailable: false,
    });
    const unassigned = await createOrder({ status: 'Ready for Pickup' });

    const res = await call('/api/admin/delivery/board', { token: adminToken });
    assert.equal(res.status, 200);
    const data = res.body.data;
    assert.equal(data.counts.active, 2);
    assert.equal(data.counts.unassigned, 1);
    assert.equal(data.counts.delayed, 1);
    assert.equal(data.counts.busyCouriers, 1);
    assert.equal(data.counts.availableCouriers, 0);
    assert.equal(data.counts.offlineCouriers, 1);
    assert.equal(data.orders[0].id, delayed.id, 'delayed orders should sort first');
    assert.equal(data.orders[0].estimate.delayed, true);
    assert.equal(data.orders[0].courierName, 'Near Rider');
    assert.equal(data.orders.find((order) => order.id === unassigned.id).assigned, false);
  });

  test('only admins can read the board or request suggestions', async () => {
    const order = await createOrder();
    assert.equal((await call('/api/admin/delivery/board', { token: customerToken })).status, 403);
    assert.equal(
      (await call(`/api/admin/delivery/orders/${order.id}/suggestions`, { token: outsiderToken }))
        .status,
      403
    );
  });

  test('suggestions rank free couriers and explain ineligible ones', async () => {
    const order = await createOrder();

    const res = await call(`/api/admin/delivery/orders/${order.id}/suggestions`, {
      token: adminToken,
    });
    assert.equal(res.status, 200);
    const data = res.body.data;
    assert.equal(data.order.id, order.id);
    assert.equal(data.suggestions.length, 2);
    assert.equal(data.suggestions[0].partnerId, availablePartner.id);
    assert.equal(data.suggestions[0].eligible, true);
    assert.ok(data.suggestions[0].score > 0);
    assert.ok(data.suggestions[0].distanceKm !== null);
    const offline = data.suggestions.find((row) => row.partnerId === offlinePartner.id);
    assert.equal(offline.eligible, false);
    assert.ok(offline.reasons.includes('offline'));
  });

  test('an assigned order cannot be suggested again', async () => {
    const order = await createOrder({ deliveryPartnerId: availablePartner.id });
    const res = await call(`/api/admin/delivery/orders/${order.id}/suggestions`, {
      token: adminToken,
    });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'CONFLICT');
  });

  test('assignment is atomic, audited and frees no second slot', async () => {
    const order = await createOrder();

    const res = await call(`/api/admin/delivery/orders/${order.id}/assign`, {
      method: 'POST',
      token: adminToken,
      body: { partnerId: availablePartner.id, reason: 'Manual dispatch: no courier claimed in time' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.order.deliveryPartnerId, availablePartner.id);
    assert.equal(res.body.data.order.deliveryPartnerName, 'Near Rider');

    const savedOrder = await orderRepository.findById(order.id);
    assert.equal(savedOrder.deliveryPartnerId, availablePartner.id);
    const savedPartner = await store.findById('delivery_partners', availablePartner.id);
    assert.equal(savedPartner.activeOrderId, order.id);
    assert.equal(savedPartner.isAvailable, false);

    const logs = await auditService.list({ action: 'delivery.partner_assigned', limit: 10 });
    assert.equal(logs.logs.length, 1);
    assert.equal(logs.logs[0].targetId, order.id);
    assert.equal(logs.logs[0].reason, 'Manual dispatch: no courier claimed in time');
    assert.equal(logs.logs[0].metadata.partnerId, availablePartner.id);

    const second = await call(`/api/admin/delivery/orders/${order.id}/assign`, {
      method: 'POST',
      token: adminToken,
      body: { partnerId: availablePartner.id, reason: 'Trying to assign twice' },
    });
    assert.equal(second.status, 409);
  });

  test('assignment refuses an offline courier, a missing reason and an ineligible order', async () => {
    const order = await createOrder();

    const offline = await call(`/api/admin/delivery/orders/${order.id}/assign`, {
      method: 'POST',
      token: adminToken,
      body: { partnerId: offlinePartner.id, reason: 'Manual dispatch attempt' },
    });
    assert.equal(offline.status, 400);
    assert.equal(offline.body.error.code, 'PARTNER_UNAVAILABLE');

    const noReason = await call(`/api/admin/delivery/orders/${order.id}/assign`, {
      method: 'POST',
      token: adminToken,
      body: { partnerId: availablePartner.id, reason: 'x' },
    });
    assert.equal(noReason.status, 400);
    assert.equal(noReason.body.error.code, 'VALIDATION_ERROR');

    const placed = await createOrder({ status: 'Placed' });
    const notEligible = await call(`/api/admin/delivery/orders/${placed.id}/assign`, {
      method: 'POST',
      token: adminToken,
      body: { partnerId: availablePartner.id, reason: 'Assign before acceptance' },
    });
    assert.equal(notEligible.status, 400);
    assert.equal(notEligible.body.error.code, 'ORDER_NOT_ELIGIBLE');
  });
});

// Test Suite: Verifies administrative inspection and management of delivery partners.
