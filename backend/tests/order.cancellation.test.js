import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';

import { JsonStore } from './support/jsonStore.js';
import { AuthRepository } from '../src/modules/auth/auth.repository.js';
import { AuthService } from '../src/modules/auth/auth.service.js';
import { CustomerRepository } from '../src/modules/customers/customer.repository.js';
import { RestaurantRepository } from '../src/modules/restaurants/restaurant.repository.js';
import { DeliveryRepository } from '../src/modules/delivery/delivery.repository.js';
import { MenuRepository } from '../src/modules/menus/menu.repository.js';
import { OrderRepository } from '../src/modules/orders/order.repository.js';
import { OrderService } from '../src/modules/orders/order.service.js';
import { WalletRepository } from '../src/modules/wallet/wallet.repository.js';
import { WalletService } from '../src/modules/wallet/wallet.service.js';
import { normalizePayment } from '../src/modules/payments/payments.service.js';
import { PAYMENT_STATUS } from '../src/constants/payments.js';
import { ORDER_STATUS } from '../src/constants/orderStatus.js';
import { REFUND_STATE, REFUND_CHOICES } from '../src/constants/rescue.js';

process.env.JWT_SECRET = 'test_jwt_secret_for_cancellation_tests_12345';

const ADDRESS = { street: '7 Fair Cancel Way', city: 'Bengaluru', pincode: '560001' };
const SUBTOTAL = 20000;
const TOTAL = 25000; // ₹200 food + ₹40 delivery + ₹10 GST

describe('Fair-cancel refund policy', () => {
  let tempDir;
  let store;
  let orderRepository;
  let orderService;
  let wallet;
  let customerId;
  let restaurantId;
  let menuItemId;

  const paymentService = {
    calls: [],
    rejectWith: null,
    async refundForCancellation(orderId, payload) {
      this.calls.push({ orderId, ...payload });
      if (this.rejectWith) throw new Error(this.rejectWith);
      const order = await orderRepository.findById(orderId);
      const payment = normalizePayment(order);
      const refund = {
        id: `rfd_${this.calls.length}`,
        amount: payload.amount,
        status: 'processed',
        idempotencyKey: payload.idempotencyKey,
      };
      await orderRepository.update(orderId, {
        payment: {
          ...payment,
          refunds: [...payment.refunds, refund],
          status: PAYMENT_STATUS.PARTIALLY_REFUNDED,
        },
      });
      return { refund };
    },
  };

  before(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'zaykaa-cancel-'));
    store = new JsonStore(tempDir);
    const authRepository = new AuthRepository(store);
    const customerRepository = new CustomerRepository(store);
    const restaurantRepository = new RestaurantRepository(store);
    const deliveryRepository = new DeliveryRepository(store);
    const menuRepository = new MenuRepository(store);
    orderRepository = new OrderRepository(store);
    const authService = new AuthService(authRepository, customerRepository);

    wallet = new WalletService(new WalletRepository(store));
    orderService = new OrderService(
      orderRepository,
      restaurantRepository,
      deliveryRepository,
      menuRepository,
      customerRepository,
      wallet,
      paymentService
    );

    const restaurant = await restaurantRepository.createRestaurantWithUniqueOwner({
      ownerId: 'usr_cancel_owner',
      name: 'Fair Cancel Kitchen',
      description: 'Cancellation test kitchen',
      cuisineTypes: ['Indian'],
      address: { street: '1 Refund Road', city: 'Bengaluru', pincode: '560001' },
      location: { latitude: 12.9716, longitude: 77.5946 },
      phone: '9876500201',
      isOpen: true,
    });
    restaurantId = restaurant.id;

    const menuItem = await menuRepository.create({
      restaurantId,
      name: 'Refund Biryani',
      price: SUBTOTAL,
      isAvailable: true,
      dietaryType: 'non-veg',
    });
    menuItemId = menuItem.id;

    const customer = await authService.register({
      name: 'Fair Cancel Customer',
      email: 'cancel.customer@zaykaa.test',
      password: 'CancelPass123!',
      phone: '9876500202',
      role: 'customer',
    });
    customerId = customer.user.id;
  });

  after(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    paymentService.calls = [];
    paymentService.rejectWith = null;
    // Orders and the ledger are isolated per test so abuse windows and balances
    // start from a clean slate.
    const orders = await store.findAll('orders', () => true);
    for (const row of orders) await store.delete('orders', row.id);
    const transactions = await store.findAll('wallet_transactions', () => true);
    for (const row of transactions) await store.delete('wallet_transactions', row.id);
    const accounts = await store.findAll('wallet_accounts', () => true);
    for (const row of accounts) await store.delete('wallet_accounts', row.id);
  });

  async function placeOrder() {
    return orderService.createOrder({
      customerId,
      restaurantId,
      items: [{ itemId: menuItemId, quantity: 1 }],
      deliveryAddress: ADDRESS,
    });
  }

  async function setStatus(order, status) {
    return orderRepository.update(order.id, { status });
  }

  async function markPaid(order, { amount = TOTAL, creditsApplied = 0 } = {}) {
    const payment = normalizePayment(order);
    return orderRepository.update(order.id, {
      pricing: { ...order.pricing, creditsApplied, payable: amount },
      payment: {
        ...payment,
        status: PAYMENT_STATUS.PAID,
        amount,
        razorpayPaymentId: `pay_${order.id}`,
        paidAt: new Date().toISOString(),
      },
    });
  }

  test('is pure policy inside the order status state machine', async () => {
    const { resolveCancellationPolicy } = await import('../src/constants/rescue.js');
    assert.deepEqual(resolveCancellationPolicy(ORDER_STATUS.PLACED, SUBTOTAL), {
      cancellable: true,
      refundPercent: 100,
      refundAmount: SUBTOTAL,
      rescueEligible: false,
    });
    for (const status of [ORDER_STATUS.ACCEPTED, ORDER_STATUS.PREPARING]) {
      const policy = resolveCancellationPolicy(status, SUBTOTAL);
      assert.equal(policy.refundPercent, 50);
      assert.equal(policy.refundAmount, SUBTOTAL / 2);
    }
    assert.equal(resolveCancellationPolicy(ORDER_STATUS.PREPARING, SUBTOTAL).rescueEligible, true);
    assert.equal(resolveCancellationPolicy(ORDER_STATUS.READY_FOR_PICKUP, SUBTOTAL).rescueEligible, true);
    assert.equal(resolveCancellationPolicy(ORDER_STATUS.ACCEPTED, SUBTOTAL).rescueEligible, false);
    for (const status of [ORDER_STATUS.PICKED_UP, ORDER_STATUS.DELIVERED, ORDER_STATUS.CANCELLED]) {
      assert.equal(resolveCancellationPolicy(status, SUBTOTAL).cancellable, false);
      assert.equal(resolveCancellationPolicy(status, SUBTOTAL).refundAmount, 0);
    }
  });

  test('cancelling before the kitchen accepts refunds the full food value', async () => {
    const order = await markPaid(await placeOrder());
    const before = await wallet.getBalance(customerId);

    const cancelled = await orderService.cancelOrder(order.id, customerId, 'Ordered by mistake');

    assert.equal(cancelled.status, ORDER_STATUS.CANCELLED);
    assert.equal(cancelled.cancellation.stage, ORDER_STATUS.PLACED);
    assert.equal(cancelled.cancellation.refundPercent, 100);
    assert.equal(cancelled.cancellation.refundAmount, SUBTOTAL);
    assert.equal(cancelled.cancellation.refundStatus, REFUND_STATE.CREDITED);
    assert.equal(cancelled.cancellation.rescueEligible, false);
    assert.equal(await wallet.getBalance(customerId), before + SUBTOTAL);

    const [transaction] = await wallet.repository.listTransactions(customerId);
    assert.equal(transaction.orderId, order.id);
    assert.equal(transaction.idempotencyKey, `cancel_refund:${order.id}:credits`);
  });

  test('cancelling while cooking refunds half and marks the meal rescuable', async () => {
    const order = await markPaid(await setStatus(await placeOrder(), ORDER_STATUS.PREPARING));
    const before = await wallet.getBalance(customerId);

    const cancelled = await orderService.cancelOrder(order.id, customerId, 'Taking too long');

    assert.equal(cancelled.cancellation.stage, ORDER_STATUS.PREPARING);
    assert.equal(cancelled.cancellation.refundPercent, 50);
    assert.equal(cancelled.cancellation.refundAmount, SUBTOTAL / 2);
    assert.equal(cancelled.cancellation.refundStatus, REFUND_STATE.CREDITED);
    assert.equal(cancelled.cancellation.rescueEligible, true);
    // Delivery and GST were consumed, so the wallet grows by the food share only.
    assert.equal(await wallet.getBalance(customerId), before + SUBTOTAL / 2);
  });

  test('the customer can send the refund back to the original payment', async () => {
    const order = await markPaid(await setStatus(await placeOrder(), ORDER_STATUS.PREPARING));

    const cancelled = await orderService.cancelOrder(order.id, customerId, 'Changed plans', {
      refundChoice: REFUND_CHOICES.SOURCE,
    });

    assert.equal(paymentService.calls.length, 1);
    assert.equal(paymentService.calls[0].amount, SUBTOTAL / 2);
    assert.equal(paymentService.calls[0].idempotencyKey, `cancel_refund:${order.id}`);
    assert.equal(cancelled.cancellation.refundChoice, REFUND_CHOICES.SOURCE);
    assert.equal(cancelled.cancellation.refundStatus, REFUND_STATE.PROCESSED);
    assert.equal(cancelled.cancellation.refundId, 'rfd_1');
    assert.equal(await wallet.getBalance(customerId), 0);
  });

  test('a partly credit-paid order splits between the card and credits', async () => {
    const order = await placeOrder();
    // The customer covered most of the bill with credits, so only ₹40 reached
    // the card. A ₹100 refund has to come from both rails.
    await markPaid(order, { amount: 4000, creditsApplied: TOTAL - 4000 });
    await setStatus(order, ORDER_STATUS.PREPARING);

    const cancelled = await orderService.cancelOrder(order.id, customerId, 'Split refund', {
      refundChoice: REFUND_CHOICES.SOURCE,
    });

    assert.equal(paymentService.calls[0].amount, 4000);
    assert.equal(cancelled.cancellation.refundStatus, REFUND_STATE.PARTIAL);
    assert.equal(await wallet.getBalance(customerId), SUBTOTAL / 2 - 4000);
  });

  test('a rejected provider refund keeps the cancellation and flags it for review', async () => {
    paymentService.rejectWith = 'Razorpay rejected this refund';
    const order = await markPaid(await setStatus(await placeOrder(), ORDER_STATUS.PREPARING));

    const cancelled = await orderService.cancelOrder(order.id, customerId, 'Provider said no', {
      refundChoice: REFUND_CHOICES.SOURCE,
    });

    assert.equal(cancelled.status, ORDER_STATUS.CANCELLED);
    assert.equal(cancelled.cancellation.refundStatus, REFUND_STATE.PENDING);
    assert.match(cancelled.cancellation.refundMessage, /Razorpay rejected/);
    assert.equal(cancelled.payment.status, PAYMENT_STATUS.REFUND_PENDING);
  });

  test('an unpaid cancellation moves no money but can still be rescued', async () => {
    const order = await setStatus(await placeOrder(), ORDER_STATUS.PREPARING);

    const cancelled = await orderService.cancelOrder(order.id, customerId, 'Never paid');

    assert.equal(cancelled.status, ORDER_STATUS.CANCELLED);
    assert.equal(cancelled.cancellation.refundAmount, 0);
    assert.equal(cancelled.cancellation.refundStatus, REFUND_STATE.NONE);
    assert.equal(cancelled.cancellation.rescueEligible, true);
    assert.equal(await wallet.getBalance(customerId), 0);
  });

  test('after pickup the customer must go through support', async () => {
    const order = await markPaid(await setStatus(await placeOrder(), ORDER_STATUS.PICKED_UP));
    await assert.rejects(
      () => orderService.cancelOrder(order.id, customerId, 'Too late'),
      (err) => err.statusCode === 400 && err.code === 'ORDER_CANNOT_BE_CANCELLED'
    );
  });

  test('a retried cancellation never refunds twice', async () => {
    const order = await markPaid(await setStatus(await placeOrder(), ORDER_STATUS.PREPARING));
    await orderService.cancelOrder(order.id, customerId, 'First click');
    const balance = await wallet.getBalance(customerId);

    const replay = await orderService.cancelOrder(order.id, customerId, 'Second click');
    assert.equal(replay.status, ORDER_STATUS.CANCELLED);
    assert.equal(await wallet.getBalance(customerId), balance);

    const transactions = await wallet.repository.listTransactions(customerId);
    assert.equal(transactions.filter((row) => row.orderId === order.id).length, 1);
  });

  test('an invalid refund choice is rejected before anything is cancelled', async () => {
    const order = await placeOrder();
    await assert.rejects(
      () => orderService.cancelOrder(order.id, customerId, 'Nope', { refundChoice: 'cash' }),
      (err) => err.statusCode === 400 && err.code === 'INVALID_REFUND_CHOICE'
    );
    const stored = await orderRepository.findById(order.id);
    assert.equal(stored.status, ORDER_STATUS.PLACED);
  });

  test('the fourth refunded cancellation in 30 days goes to review', async () => {
    const before = await wallet.getBalance(customerId);
    for (let i = 0; i < 3; i += 1) {
      const order = await markPaid(await placeOrder());
      const cancelled = await orderService.cancelOrder(order.id, customerId, `Routine ${i}`);
      assert.equal(cancelled.cancellation.refundStatus, REFUND_STATE.CREDITED);
    }
    const afterThree = await wallet.getBalance(customerId);
    assert.equal(afterThree, before + SUBTOTAL * 3);

    const fourth = await markPaid(await placeOrder());
    const cancelled = await orderService.cancelOrder(fourth.id, customerId, 'One too many');
    assert.equal(cancelled.cancellation.refundStatus, REFUND_STATE.REVIEW);
    assert.match(cancelled.cancellation.refundMessage, /review/i);
    assert.equal(await wallet.getBalance(customerId), afterThree);
    assert.equal(paymentService.calls.length, 0);
  });

  test('another customer cancelling does not count against this one', async () => {
    const order = await markPaid(await placeOrder());
    await assert.rejects(
      () => orderService.cancelOrder(order.id, 'usr_someone_else', 'Not mine'),
      (err) => err.statusCode === 403
    );
  });
});

// Tests: The cancellation matrix, wallet/source refunds, splits, retries and abuse caps.
