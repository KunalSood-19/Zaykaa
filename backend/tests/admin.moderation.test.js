import { test, describe, before, after } from 'node:test';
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
import { ComplaintRepository } from '../src/modules/complaints/complaint.repository.js';
import { ComplaintService } from '../src/modules/complaints/complaint.service.js';
import { ComplaintController } from '../src/modules/complaints/complaint.controller.js';
import { createComplaintRouter } from '../src/modules/complaints/complaint.routes.js';
import { SuspensionRepository } from '../src/modules/suspensions/suspension.repository.js';
import { SuspensionService } from '../src/modules/suspensions/suspension.service.js';
import { AppealController } from '../src/modules/suspensions/appeal.controller.js';
import { createAppealRouter } from '../src/modules/suspensions/appeal.routes.js';
import { AdminService } from '../src/modules/admin/admin.service.js';
import { AdminController } from '../src/modules/admin/admin.controller.js';
import { createAdminRouter } from '../src/modules/admin/admin.routes.js';
import { createAuthMiddleware } from '../src/middleware/auth.middleware.js';
import { validateSuspensionCreate, validateSuspensionLift } from '../src/modules/suspensions/suspension.validation.js';
import {
  APPEAL_STATUS,
  AUDIT_ACTIONS,
  assessRisk,
  computeSuspensionEnd,
  isSuspensionActive,
} from '../src/constants/moderation.js';

process.env.JWT_SECRET = 'test_jwt_secret_for_admin_moderation_suite_12345';

const ADMIN_PASSWORD = 'AdminPass123!';
const USER_PASSWORD = 'UserPass123!';

describe('Moderation rules', () => {
  test('risk bands are advisory and never act on a low rating alone', () => {
    const lowRating = assessRisk({ rating: 1.2, ratingCount: 200, openComplaints: 0 });
    assert.equal(lowRating.level, 'medium');
    assert.ok(lowRating.reasons.some((reason) => /rating/i.test(reason)));
    assert.equal(assessRisk({ rating: 4.8, ratingCount: 50 }).level, 'low');
    assert.equal(
      assessRisk({ rating: 4.8, ratingCount: 50, openComplaints: 6, criticalComplaints: 1 }).level,
      'high'
    );
  });

  test('suspension end times and active checks are deterministic', () => {
    const start = '2026-01-01T00:00:00.000Z';
    assert.equal(computeSuspensionEnd(start, 7), '2026-01-08T00:00:00.000Z');
    assert.equal(
      isSuspensionActive({ status: 'active', endsAt: '2026-01-08T00:00:00.000Z' }, new Date('2026-01-02T00:00:00.000Z')),
      true
    );
    assert.equal(
      isSuspensionActive({ status: 'active', endsAt: '2026-01-08T00:00:00.000Z' }, new Date('2026-02-01T00:00:00.000Z')),
      false
    );
  });

  test('suspension validation demands a real reason, duration and lift reason', () => {
    const base = { subjectType: 'restaurant', subjectId: 'rst_1', reason: 'Repeated hygiene failures', durationDays: 7 };
    assert.equal(validateSuspensionCreate(base).valid, true);
    assert.equal(validateSuspensionCreate({ ...base, reason: 'bad' }).valid, false);
    assert.equal(validateSuspensionCreate({ ...base, durationDays: 0 }).valid, false);
    assert.equal(validateSuspensionCreate({ ...base, durationDays: 400 }).valid, false);
    assert.equal(validateSuspensionLift({ reason: 'Appeal accepted' }).valid, true);
    assert.equal(validateSuspensionLift({ reason: '' }).valid, false);
  });

  test('the audit repository is append-only', () => {
    const repository = new AuditRepository({});
    assert.equal(typeof repository.append, 'function');
    assert.equal(repository.update, undefined);
    assert.equal(repository.delete, undefined);
  });
});

describe('Admin moderation workflow', () => {
  let tempDir;
  let store;
  let server;
  let origin;
  let authService;
  let auditService;
  let complaintService;
  let suspensionService;
  let adminService;
  let orderRepository;

  let adminToken;
  let customerToken;
  let ownerToken;
  let riderToken;
  let outsiderToken;

  let customerUser;
  let ownerUser;
  let riderUser;
  let restaurantId = 'rst_admin_test';
  let partnerId = 'del_admin_test';
  let orderId;

  before(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'zaykaa-admin-'));
    store = new JsonStore(tempDir);

    const authRepository = new AuthRepository(store);
    const customerRepository = new CustomerRepository(store);
    const restaurantRepository = new RestaurantRepository(store);
    const deliveryRepository = new DeliveryRepository(store);
    orderRepository = new OrderRepository(store);
    const auditRepository = new AuditRepository(store);

    authService = new AuthService(authRepository, customerRepository);
    auditService = new AuditService(auditRepository);
    complaintService = new ComplaintService({
      complaintRepository: new ComplaintRepository(store),
      orderRepository,
      restaurantRepository,
      deliveryRepository,
      customerRepository,
      auditService,
    });
    suspensionService = new SuspensionService({
      suspensionRepository: new SuspensionRepository(store),
      authRepository,
      restaurantRepository,
      deliveryRepository,
      customerRepository,
      orderRepository,
      complaintService,
      auditService,
    });
    adminService = new AdminService({
      authRepository,
      restaurantRepository,
      deliveryRepository,
      customerRepository,
      orderRepository,
      complaintService,
      suspensionService,
      auditService,
    });

    const admin = await authRepository.createUserWithUniqueEmail({
      id: 'usr_admin_test',
      name: 'Ops Lead',
      email: 'admin@zaykaa.test',
      phone: '',
      role: 'admin',
      passwordHash: await bcrypt.hash(ADMIN_PASSWORD, 10),
    });
    assert.equal(admin.role, 'admin');

    const customer = await authService.register({
      name: 'Priya Sharma',
      email: 'priya@zaykaa.test',
      password: USER_PASSWORD,
      phone: '9876543210',
      role: 'customer',
    });
    customerUser = customer.user;

    const owner = await authService.register({
      name: 'Ravi Owner',
      email: 'owner@zaykaa.test',
      password: USER_PASSWORD,
      phone: '9876543211',
      role: 'restaurant',
    });
    ownerUser = owner.user;

    const rider = await authService.register({
      name: 'Amit Rider',
      email: 'rider@zaykaa.test',
      password: USER_PASSWORD,
      phone: '9876543212',
      role: 'delivery',
    });
    riderUser = rider.user;

    const outsider = await authService.register({
      name: 'Nosy Neighbour',
      email: 'outsider@zaykaa.test',
      password: USER_PASSWORD,
      phone: '9876543213',
      role: 'customer',
    });

    await store.create('restaurants', {
      id: restaurantId,
      ownerId: ownerUser.id,
      name: 'Spice Garden',
      rating: 4.4,
      ratingCount: 20,
      verifiedRating: 4.2,
      verifiedRatingCount: 5,
    });
    await store.create('delivery_partners', {
      id: partnerId,
      userId: riderUser.id,
      vehicleType: 'Motorcycle',
      totalDeliveries: 42,
      rating: 4.6,
      ratingCount: 10,
    });

    const now = new Date().toISOString();
    const order = await orderRepository.create({
      customerId: customerUser.id,
      customerName: customerUser.name,
      restaurantId,
      restaurantName: 'Spice Garden',
      deliveryPartnerId: partnerId,
      status: 'Delivered',
      items: [{ itemId: 'itm_1', name: 'Thali', quantity: 1, price: 20000 }],
      pricing: { subtotal: 20000, deliveryFee: 4000, tax: 1000, total: 25000 },
      deliveryAddress: { street: '1 Test Lane', city: 'Bengaluru', pincode: '560001' },
      timestamps: { createdAt: now, updatedAt: now, deliveredAt: now },
    });
    orderId = order.id;

    const login = async (email, password) => {
      const result = await authService.login({ email, password });
      return result.token;
    };
    adminToken = await login('admin@zaykaa.test', ADMIN_PASSWORD);
    customerToken = customer.token;
    ownerToken = owner.token;
    riderToken = rider.token;
    outsiderToken = outsider.token;

    const authMiddleware = createAuthMiddleware(authRepository);
    const app = express();
    app.use(express.json());
    app.use('/api/admin', createAdminRouter(new AdminController(adminService), authMiddleware));
    app.use(
      '/api/complaints',
      createComplaintRouter(new ComplaintController(complaintService), authMiddleware)
    );
    app.use(
      '/api/appeals',
      createAppealRouter(new AppealController(suspensionService), authMiddleware)
    );
    app.get('/api/orders/ping', authMiddleware.authenticateToken, (req, res) =>
      res.json({ success: true, message: 'orders reachable' })
    );
    app.use('/api', (req, res) =>
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Not found' } })
    );
    // eslint-disable-next-line no-unused-vars
    app.use((err, req, res, next) => {
      const statusCode = err.statusCode || 500;
      res.status(statusCode).json({
        success: false,
        error: {
          code: err.code || 'INTERNAL_SERVER_ERROR',
          message: err.message,
          ...(err.details ? { details: err.details } : {}),
        },
      });
    });

    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    origin = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  const call = async (pathname, { method = 'GET', token, body } = {}) => {
    const response = await fetch(`${origin}${pathname}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: response.status, body: await response.json() };
  };

  test('public registration cannot create an admin', async () => {
    await assert.rejects(
      () =>
        authService.register({
          name: 'Fake Admin',
          email: 'fake-admin@zaykaa.test',
          password: USER_PASSWORD,
          phone: '9876543214',
          role: 'admin',
        }),
      (err) => err.code === 'VALIDATION_ERROR'
    );
  });

  test('admin endpoints reject anonymous and non-admin callers', async () => {
    const anonymous = await call('/api/admin/overview');
    assert.equal(anonymous.status, 401);

    const customer = await call('/api/admin/overview', { token: customerToken });
    assert.equal(customer.status, 403);

    const owner = await call('/api/admin/overview', { token: ownerToken });
    assert.equal(owner.status, 403);
  });

  test('admin sees platform counters', async () => {
    const response = await call('/api/admin/overview', { token: adminToken });
    assert.equal(response.status, 200);
    assert.equal(response.body.data.users.byRole.admin, 1);
    assert.equal(response.body.data.restaurants, 1);
    assert.equal(response.body.data.orders.delivered, 1);
  });

  test('customers can file verified complaints only about their own order', async () => {
    const response = await call('/api/complaints', {
      method: 'POST',
      token: customerToken,
      body: {
        orderId,
        subjectType: 'restaurant',
        category: 'hygiene',
        severity: 'critical',
        description: 'The packaging was torn and the food was cold on arrival.',
      },
    });
    assert.equal(response.status, 201);
    assert.equal(response.body.data.verifiedOrder, true);
    assert.equal(response.body.data.status, 'open');

    const outsider = await call('/api/complaints', {
      method: 'POST',
      token: outsiderToken,
      body: {
        orderId,
        subjectType: 'restaurant',
        category: 'hygiene',
        description: 'I was not even part of this order at all.',
      },
    });
    assert.equal(outsider.status, 403);

    const duplicate = await call('/api/complaints', {
      method: 'POST',
      token: customerToken,
      body: {
        orderId,
        subjectType: 'restaurant',
        category: 'hygiene',
        description: 'Filing the same open complaint a second time.',
      },
    });
    assert.equal(duplicate.status, 409);
  });

  test('the dossier combines ratings, complaints and performance without acting', async () => {
    const response = await call(`/api/admin/dossier/restaurant/${restaurantId}`, {
      token: adminToken,
    });
    assert.equal(response.status, 200);
    const dossier = response.body.data;
    assert.equal(dossier.automaticAction, false);
    assert.equal(dossier.requiresAdminReview, true);
    assert.equal(dossier.ratings.ratingCount, 20);
    assert.equal(dossier.complaints.total, 1);
    assert.equal(dossier.complaints.critical, 1);
    assert.equal(dossier.performance.delivered, 1);
    assert.equal(dossier.suspensions.total, 0);
  });

  test('admin resolution is audited and closed complaints are immutable', async () => {
    const queue = await call('/api/admin/complaints?status=open', { token: adminToken });
    assert.equal(queue.status, 200);
    const complaintId = queue.body.data[0].id;

    const resolved = await call(`/api/admin/complaints/${complaintId}`, {
      method: 'PATCH',
      token: adminToken,
      body: { status: 'resolved', resolution: 'Refunded and warned the kitchen.' },
    });
    assert.equal(resolved.status, 200);
    assert.equal(resolved.body.data.status, 'resolved');
    assert.equal(resolved.body.data.resolvedByName, 'Ops Lead');

    const closed = await call(`/api/admin/complaints/${complaintId}`, {
      method: 'PATCH',
      token: adminToken,
      body: { status: 'investigating', resolution: 'Reopening without cause' },
    });
    assert.equal(closed.status, 409);

    const logs = await call(`/api/admin/audit-logs?targetId=${complaintId}`, {
      token: adminToken,
    });
    assert.equal(logs.status, 200);
    assert.ok(
      logs.body.data.some((entry) => entry.action === AUDIT_ACTIONS.COMPLAINT_STATUS_CHANGED)
    );
  });

  test('suspension requires an admin reason, duration and evidence snapshot', async () => {
    const missing = await call('/api/admin/suspensions', {
      method: 'POST',
      token: adminToken,
      body: { subjectType: 'restaurant', subjectId: restaurantId },
    });
    assert.equal(missing.status, 400);

    const created = await call('/api/admin/suspensions', {
      method: 'POST',
      token: adminToken,
      body: {
        subjectType: 'restaurant',
        subjectId: restaurantId,
        reason: 'Critical hygiene complaint confirmed after review',
        notes: 'Dossier reviewed by ops on call.',
        durationDays: 7,
      },
    });
    assert.equal(created.status, 201);
    const suspension = created.body.data;
    assert.equal(suspension.status, 'active');
    assert.equal(suspension.durationDays, 7);
    assert.equal(suspension.createdByName, 'Ops Lead');
    assert.equal(suspension.evidence.complaints.critical, 1);
    assert.equal(suspension.evidence.ratings.ratingCount, 20);

    const user = await store.findById('users', ownerUser.id);
    assert.equal(user.suspension.status, 'active');
    assert.equal(user.suspension.id, suspension.id);
    assert.equal(user.suspension.appealPath, '/appeal');
  });

  test('suspension blocks the account everywhere except appeals and complaints', async () => {
    const blocked = await call('/api/orders/ping', { token: ownerToken });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.error.code, 'ACCOUNT_SUSPENDED');
    assert.equal(blocked.body.error.details.appealPath, '/appeal');

    const appeals = await call('/api/appeals/me', { token: ownerToken });
    assert.equal(appeals.status, 200);
    assert.equal(appeals.body.data.status, 'active');
    assert.equal(appeals.body.data.canAppeal, true);

    const appeal = await call('/api/appeals', {
      method: 'POST',
      token: ownerToken,
      body: {
        suspensionId: appeals.body.data.id,
        message: 'We corrected the packaging issue and request a review of this decision.',
      },
    });
    assert.equal(appeal.status, 201);
    assert.equal(appeal.body.data.appeal.status, APPEAL_STATUS.PENDING);

    const duplicate = await call('/api/appeals', {
      method: 'POST',
      token: ownerToken,
      body: {
        suspensionId: appeals.body.data.id,
        message: 'Trying to file a second appeal for the same suspension.',
      },
    });
    assert.equal(duplicate.status, 409);

    const complaints = await call('/api/complaints/me', { token: ownerToken });
    assert.equal(complaints.status, 200);
  });

  test('admin overturning an appeal lifts the suspension and restores access', async () => {
    const queue = await call('/api/admin/appeals?status=pending', { token: adminToken });
    assert.equal(queue.status, 200);
    assert.equal(queue.body.data.length, 1);
    const appealId = queue.body.data[0].appeal.id;

    const decision = await call(`/api/admin/appeals/${appealId}/decision`, {
      method: 'POST',
      token: adminToken,
      body: { decision: 'overturned', reason: 'Evidence did not support the critical rating.' },
    });
    assert.equal(decision.status, 200);
    assert.equal(decision.body.data.status, 'lifted');
    assert.equal(decision.body.data.appeal.status, APPEAL_STATUS.OVERTURNED);

    const restored = await call('/api/orders/ping', { token: ownerToken });
    assert.equal(restored.status, 200);

    const user = await store.findById('users', ownerUser.id);
    assert.equal(user.suspension.status, 'lifted');

    const logs = await call('/api/admin/audit-logs', { token: adminToken });
    const actions = logs.body.data.map((entry) => entry.action);
    assert.ok(actions.includes(AUDIT_ACTIONS.SUSPENSION_CREATED));
    assert.ok(actions.includes(AUDIT_ACTIONS.APPEAL_SUBMITTED));
    assert.ok(actions.includes(AUDIT_ACTIONS.SUSPENSION_LIFTED));
    assert.ok(actions.includes(AUDIT_ACTIONS.APPEAL_OVERTURNED));
  });

  test('the dossier preserves the full suspension and appeal history', async () => {
    const response = await call(`/api/admin/dossier/restaurant/${restaurantId}`, {
      token: adminToken,
    });
    assert.equal(response.status, 200);
    const dossier = response.body.data;
    assert.equal(dossier.suspensions.total, 1);
    assert.equal(dossier.suspensions.history[0].status, 'lifted');
    assert.equal(dossier.suspensions.history[0].appeal.status, APPEAL_STATUS.OVERTURNED);
    assert.equal(dossier.automaticAction, false);
  });
});

// Test Suite: Validates suspension enforcement, appeal handling, and audit logging.
