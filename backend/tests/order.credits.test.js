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
import { PAYMENT_STATUS } from '../src/constants/payments.js';
import { WALLET_REASONS } from '../src/constants/rescue.js';

process.env.JWT_SECRET = 'test_jwt_secret_for_order_credit_tests_12345';

const ADDRESS = { street: '12 Credits Lane', city: 'Bengaluru', pincode: '560001' };

describe('Checkout redemption with Zaykaa Credits', () => {
  let tempDir;
  let store;
  let orderService;
  let wallet;
  let menuItemId;
  let restaurantId;
  let customerId;

  before(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'zaykaa-credit-order-'));
    store = new JsonStore(tempDir);
    const authRepository = new AuthRepository(store);
    const customerRepository = new CustomerRepository(store);
    const restaurantRepository = new RestaurantRepository(store);
    const deliveryRepository = new DeliveryRepository(store);
    const menuRepository = new MenuRepository(store);
    const orderRepository = new OrderRepository(store);
    const authService = new AuthService(authRepository, customerRepository);

    wallet = new WalletService(new WalletRepository(store));
    orderService = new OrderService(
      orderRepository,
      restaurantRepository,
      deliveryRepository,
      menuRepository,
      customerRepository,
      wallet
    );

    const restaurant = await restaurantRepository.createRestaurantWithUniqueOwner({
      ownerId: 'usr_credit_owner',
      name: 'Credit Curry House',
      description: 'Kitchen for credit tests',
      cuisineTypes: ['Indian'],
      address: { street: '1 Ledger Road', city: 'Bengaluru', pincode: '560001' },
      location: { latitude: 12.9716, longitude: 77.5946 },
      phone: '9876500101',
      isOpen: true,
    });
    restaurantId = restaurant.id;

    const menuItem = await menuRepository.create({
      restaurantId,
      name: 'Ledger Thali',
      price: 20000,
      isAvailable: true,
      dietaryType: 'veg',
    });
    menuItemId = menuItem.id;

    const customer = await authService.register({
      name: 'Credit Customer',
      email: 'credit.customer@zaykaa.test',
      password: 'CreditPass123!',
      phone: '9876500102',
      role: 'customer',
    });
    customerId = customer.user.id;
  });

  after(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    // Each test starts from a zero balance; individual tests top it up.
    const account = await wallet.repository.findAccount(customerId);
    if (account) {
      await store.update('wallet_accounts', account.id, { balance: 0 });
    }
    const transactions = await store.findAll('wallet_transactions', (row) => row.userId === customerId);
    for (const txn of transactions) {
      await store.delete('wallet_transactions', txn.id);
    }
  });

  async function placeOrder({ useCredits = false } = {}) {
    return orderService.createOrder({
      customerId,
      restaurantId,
      items: [{ itemId: menuItemId, quantity: 1 }],
      deliveryAddress: ADDRESS,
      useCredits,
    });
  }

  test('an order without credits is payable in full', async () => {
    const order = await placeOrder();
    assert.equal(order.pricing.subtotal, 20000);
    assert.equal(order.pricing.creditsApplied, 0);
    assert.equal(order.pricing.payable, order.pricing.total);
    assert.equal(order.payment.amount, order.pricing.total);
    assert.equal(order.payment.status, PAYMENT_STATUS.PENDING);
  });

  test('credits reduce the payable amount and leave the rest due', async () => {
    await wallet.credit({
      userId: customerId,
      amount: 5000,
      reason: WALLET_REASONS.CANCELLATION_REFUND,
    });

    const order = await placeOrder({ useCredits: true });

    assert.equal(order.pricing.creditsApplied, 5000);
    assert.equal(order.pricing.payable, order.pricing.total - 5000);
    assert.equal(order.payment.amount, order.pricing.total - 5000);
    assert.equal(order.payment.status, PAYMENT_STATUS.PENDING);
    assert.equal(await wallet.getBalance(customerId), 0);

    const [transaction] = await wallet.repository.listTransactions(customerId);
    assert.equal(transaction.reason, WALLET_REASONS.CHECKOUT_REDEMPTION);
    assert.equal(transaction.orderId, order.id);
    assert.equal(transaction.direction, 'debit');
  });

  test('a fully covered order is marked paid without a Razorpay step', async () => {
    const probe = await placeOrder();
    await wallet.credit({
      userId: customerId,
      amount: probe.pricing.total,
      reason: WALLET_REASONS.CANCELLATION_REFUND,
    });

    const order = await placeOrder({ useCredits: true });

    assert.equal(order.pricing.payable, 0);
    assert.equal(order.pricing.creditsApplied, probe.pricing.total);
    assert.equal(order.payment.status, PAYMENT_STATUS.PAID);
    assert.equal(order.payment.amount, 0);
    assert.equal(order.payment.method, 'Zaykaa Credits');
    assert.ok(order.payment.paidAt);
  });

  test('a balance smaller than the order is applied once and never overdrawn', async () => {
    await wallet.credit({
      userId: customerId,
      amount: 2500,
      reason: WALLET_REASONS.RESCUE_BONUS,
    });

    const first = await placeOrder({ useCredits: true });
    assert.equal(first.pricing.creditsApplied, 2500);
    assert.equal(await wallet.getBalance(customerId), 0);

    // A second order has nothing left to redeem and must stay at full price.
    const second = await placeOrder({ useCredits: true });
    assert.equal(second.pricing.creditsApplied, 0);
    assert.equal(second.pricing.payable, second.pricing.total);
    assert.equal(second.payment.status, PAYMENT_STATUS.PENDING);
  });
});

// Tests: Credits at checkout lower the Razorpay amount and never overdraw.
