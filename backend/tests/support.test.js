import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import express from 'express';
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
import { SupportRepository } from '../src/modules/support/support.repository.js';
import { SupportService } from '../src/modules/support/support.service.js';
import { SupportController } from '../src/modules/support/support.controller.js';
import { createSupportRouter } from '../src/modules/support/support.routes.js';
import { createAuthMiddleware } from '../src/middleware/auth.middleware.js';
import {
  detectIntent,
  generateSupportReply,
  resolveAiConfig,
  ruleBasedReply,
} from '../src/modules/support/support.responder.js';
import { SUPPORT_INTENTS } from '../src/constants/support.js';

process.env.JWT_SECRET = 'test_jwt_secret_for_support_suite_123456789';

const USER_PASSWORD = 'UserPass123!';

describe('Support assistant rules', () => {
  test('classifies the messages customers actually send', () => {
    assert.equal(detectIntent('Where is my order?'), SUPPORT_INTENTS.ORDER_STATUS);
    assert.equal(detectIntent('my food is late'), SUPPORT_INTENTS.LATE_DELIVERY);
    assert.equal(detectIntent('I want a refund'), SUPPORT_INTENTS.REFUND);
    assert.equal(detectIntent('an item is missing'), SUPPORT_INTENTS.MISSING_ITEM);
    assert.equal(detectIntent('I got the wrong item'), SUPPORT_INTENTS.WRONG_ITEM);
    assert.equal(detectIntent('the food was cold'), SUPPORT_INTENTS.FOOD_QUALITY);
    assert.equal(detectIntent('talk to a human'), SUPPORT_INTENTS.HUMAN);
    assert.equal(detectIntent('hello there'), SUPPORT_INTENTS.GREETING);
    assert.equal(detectIntent('dancing pineapple'), SUPPORT_INTENTS.UNKNOWN);
  });

  test('answers order questions from the provided context and never invents facts', () => {
    const reply = ruleBasedReply({
      text: 'where is my order',
      context: {
        role: 'customer',
        name: 'Priya Sharma',
        order: { id: 'ord_1', status: 'Accepted', restaurantName: 'Spice Garden' },
      },
    });
    assert.equal(reply.intent, SUPPORT_INTENTS.ORDER_STATUS);
    assert.equal(reply.source, 'rule-based');
    assert.match(reply.reply, /ord_1/);
    assert.match(reply.reply, /Accepted/);

    const noOrder = ruleBasedReply({ text: 'where is my order', context: { role: 'customer' } });
    assert.match(noOrder.reply, /can't see an active order/i);
  });

  test('offers escalation for refunds and missing items without promising an outcome', () => {
    const refund = ruleBasedReply({ text: 'I want a refund', context: { role: 'customer' } });
    assert.equal(refund.escalate, true);
    assert.match(refund.reply, /can't promise/i);

    const missing = ruleBasedReply({ text: 'item missing', context: { role: 'customer' } });
    assert.equal(missing.escalate, true);
    assert.ok(missing.suggestions.includes('Open a complaint'));
  });

  test('the default provider needs no key and resolves to the rule-based assistant', () => {
    const config = resolveAiConfig({});
    assert.equal(config.configured, false);
    assert.equal(config.provider, 'rule-based');
    assert.match(config.reason, /built-in guided assistant/);
  });

  test('a configured provider that fails still returns a useful answer', async () => {
    const config = resolveAiConfig({
      SUPPORT_AI_PROVIDER: 'openai',
      SUPPORT_AI_API_KEY: 'sk-test',
    });
    assert.equal(config.configured, true);

    const result = await generateSupportReply({
      config,
      messages: [{ role: 'user', text: 'where is my order' }],
      context: { role: 'customer', order: { id: 'ord_9', status: 'Placed' } },
      fetchImpl: async () => ({ ok: false, status: 503 }),
    });
    assert.equal(result.source, 'rule-based-fallback');
    assert.equal(result.intent, SUPPORT_INTENTS.ORDER_STATUS);
    assert.match(result.reply, /ord_9/);
  });

  test('a working provider reply is used and keys never reach the client view', async () => {
    const config = resolveAiConfig({
      SUPPORT_AI_PROVIDER: 'openai',
      SUPPORT_AI_API_KEY: 'sk-secret',
    });
    const result = await generateSupportReply({
      config,
      messages: [{ role: 'user', text: 'hello' }],
      context: { role: 'customer' },
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({ choices: [{ message: { content: 'Happy to help.' } }] }),
      }),
    });
    assert.equal(result.reply, 'Happy to help.');
    assert.equal(result.source, 'openai');

    const service = new SupportService({ aiConfig: config });
    assert.deepEqual(service.getStatus(), { provider: 'openai', configured: true });
    assert.equal(JSON.stringify(service.getStatus()).includes('sk-secret'), false);
  });
});

describe('Support conversation workflow', () => {
  let tempDir;
  let store;
  let server;
  let origin;
  let supportService;
  let orderRepository;
  let complaintService;

  let customerToken;
  let ownerToken;
  let riderToken;
  let outsiderToken;
  let customerUser;
  let restaurantId = 'rst_support_test';
  let partnerId = 'del_support_test';
  let orderId;

  before(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'zaykaa-support-'));
    store = new JsonStore(tempDir);

    const authRepository = new AuthRepository(store);
    const customerRepository = new CustomerRepository(store);
    const restaurantRepository = new RestaurantRepository(store);
    const deliveryRepository = new DeliveryRepository(store);
    orderRepository = new OrderRepository(store);
    const auditRepository = new AuditRepository(store);

    const authService = new AuthService(authRepository, customerRepository);
    const auditService = new AuditService(auditRepository);
    complaintService = new ComplaintService({
      complaintRepository: new ComplaintRepository(store),
      orderRepository,
      restaurantRepository,
      deliveryRepository,
      customerRepository,
      auditService,
    });

    supportService = new SupportService({
      supportRepository: new SupportRepository(store),
      orderRepository,
      restaurantRepository,
      deliveryRepository,
      complaintService,
      aiConfig: resolveAiConfig({}),
    });

    const customer = await authService.register({
      name: 'Priya Sharma',
      email: 'priya-support@zaykaa.test',
      password: USER_PASSWORD,
      phone: '9876500001',
      role: 'customer',
    });
    customerUser = customer.user;
    customerToken = customer.token;

    const owner = await authService.register({
      name: 'Ravi Owner',
      email: 'owner-support@zaykaa.test',
      password: USER_PASSWORD,
      phone: '9876500002',
      role: 'restaurant',
    });
    ownerToken = owner.token;

    const rider = await authService.register({
      name: 'Amit Rider',
      email: 'rider-support@zaykaa.test',
      password: USER_PASSWORD,
      phone: '9876500003',
      role: 'delivery',
    });
    riderToken = rider.token;

    const outsider = await authService.register({
      name: 'Nosy Neighbour',
      email: 'outsider-support@zaykaa.test',
      password: USER_PASSWORD,
      phone: '9876500004',
      role: 'customer',
    });
    outsiderToken = outsider.token;

    await store.create('restaurants', {
      id: restaurantId,
      ownerId: owner.user.id,
      name: 'Spice Garden',
      rating: 4.4,
      ratingCount: 20,
    });
    await store.create('delivery_partners', {
      id: partnerId,
      userId: rider.user.id,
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
      status: 'Accepted',
      items: [{ itemId: 'itm_1', name: 'Thali', quantity: 1, price: 20000 }],
      pricing: { subtotal: 20000, deliveryFee: 4000, tax: 1000, total: 25000 },
      deliveryAddress: { street: '1 Test Lane', city: 'Bengaluru', pincode: '560001' },
      timestamps: { createdAt: now, updatedAt: now },
    });
    orderId = order.id;

    const authMiddleware = createAuthMiddleware(authRepository);
    const app = express();
    app.use(express.json());
    app.use(
      '/api/support',
      createSupportRouter(new SupportController(supportService), authMiddleware)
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

  test('support requires sign-in and exposes the assistant status', async () => {
    const unauthenticated = await call('/api/support/status');
    assert.equal(unauthenticated.status, 401);

    const status = await call('/api/support/status', { token: customerToken });
    assert.equal(status.status, 200);
    assert.equal(status.body.data.provider, 'rule-based');
    assert.equal(status.body.data.configured, false);
    assert.ok(status.body.data.quickReplies.length > 0);
  });

  test('a customer opens an order-anchored conversation', async () => {
    const created = await call('/api/support/conversations', {
      method: 'POST',
      token: customerToken,
      body: { orderId, topic: 'order' },
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.data.orderId, orderId);
    assert.equal(created.body.data.messages.length, 1);
    assert.equal(created.body.data.messages[0].role, 'assistant');
    assert.equal(created.body.data.status, 'open');
  });

  test('an outsider cannot anchor a conversation to someone else\'s order', async () => {
    const forbidden = await call('/api/support/conversations', {
      method: 'POST',
      token: outsiderToken,
      body: { orderId },
    });
    assert.equal(forbidden.status, 403);
    assert.equal(forbidden.body.error.code, 'FORBIDDEN');
  });

  test('sending a message appends the user turn and a grounded reply', async () => {
    const created = await call('/api/support/conversations', {
      method: 'POST',
      token: customerToken,
      body: { orderId },
    });
    const id = created.body.data.id;

    const sent = await call(`/api/support/conversations/${id}/messages`, {
      method: 'POST',
      token: customerToken,
      body: { message: 'Where is my order?' },
    });
    assert.equal(sent.status, 201);
    assert.equal(sent.body.reply.role, 'assistant');
    assert.match(sent.body.reply.text, new RegExp(orderId));
    assert.equal(sent.body.reply.source, 'rule-based');

    const messages = sent.body.data.messages;
    assert.equal(messages.length, 3);
    assert.equal(messages[1].role, 'user');
    assert.equal(messages[1].text, 'Where is my order?');

    const fetched = await call(`/api/support/conversations/${id}`, { token: customerToken });
    assert.equal(fetched.body.data.messages.length, 3);
  });

  test('escalation files a verified complaint and cannot be repeated', async () => {
    const created = await call('/api/support/conversations', {
      method: 'POST',
      token: customerToken,
      body: { orderId },
    });
    const id = created.body.data.id;

    await call(`/api/support/conversations/${id}/messages`, {
      method: 'POST',
      token: customerToken,
      body: { message: 'An item is missing from my order' },
    });

    const escalated = await call(`/api/support/conversations/${id}/escalate`, {
      method: 'POST',
      token: customerToken,
      body: { description: 'The paneer dish never arrived in the sealed bag.' },
    });
    assert.equal(escalated.status, 201);
    assert.equal(escalated.body.data.status, 'escalated');
    assert.equal(escalated.body.data.escalation.complaintId, escalated.body.complaint.id);
    assert.equal(escalated.body.complaint.orderId, orderId);
    assert.equal(escalated.body.complaint.category, 'missing-items');

    const again = await call(`/api/support/conversations/${id}/escalate`, {
      method: 'POST',
      token: customerToken,
      body: {},
    });
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, 'ALREADY_ESCALATED');
  });

  test('escalation requires an order and a participant', async () => {
    const noOrder = await call('/api/support/conversations', {
      method: 'POST',
      token: outsiderToken,
      body: {},
    });
    const id = noOrder.body.data.id;
    const result = await call(`/api/support/conversations/${id}/escalate`, {
      method: 'POST',
      token: outsiderToken,
      body: {},
    });
    assert.equal(result.status, 400);
    assert.equal(result.body.error.code, 'ORDER_REQUIRED');
  });

  test('the restaurant and delivery roles get their own quick replies', async () => {
    const owner = await call('/api/support/status', { token: ownerToken });
    assert.ok(owner.body.data.quickReplies.includes('How do I update my menu?'));

    const rider = await call('/api/support/status', { token: riderToken });
    assert.ok(rider.body.data.quickReplies.includes('How do I claim an order?'));
  });

  test('an admin cannot read another account\'s support conversation', async () => {
    const created = await call('/api/support/conversations', {
      method: 'POST',
      token: customerToken,
      body: { orderId },
    });
    const conversationId = created.body.data.id;

    await assert.rejects(
      () =>
        supportService.getConversation(
          { id: 'usr_admin_probe', role: 'admin' },
          conversationId
        ),
      (err) => err.statusCode === 403 && err.code === 'FORBIDDEN'
    );

    const listed = await supportService.listConversations({
      id: 'usr_admin_probe',
      role: 'admin',
    });
    assert.equal(listed.length, 0);
  });

  test('conversations are private and history is append-only', async () => {
    const created = await call('/api/support/conversations', {
      method: 'POST',
      token: customerToken,
      body: { orderId },
    });
    const id = created.body.data.id;

    const peek = await call(`/api/support/conversations/${id}`, { token: outsiderToken });
    assert.equal(peek.status, 403);

    const list = await call('/api/support/conversations', { token: outsiderToken });
    assert.equal(list.status, 200);
    assert.equal(
      list.body.data.conversations.some((conversation) => conversation.id === id),
      false
    );

    const remove = await call(`/api/support/conversations/${id}`, {
      method: 'DELETE',
      token: customerToken,
    });
    assert.equal(remove.status, 404);
  });
});

// Test Suite: Verifies support ticket creation, automated responses, and access checks.
