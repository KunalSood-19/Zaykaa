import fs from 'fs/promises';
import os from 'os';
import path from 'path';

import { JsonStore } from './jsonStore.js';
import { AuthRepository } from '../../src/modules/auth/auth.repository.js';
import { AuthService } from '../../src/modules/auth/auth.service.js';
import { CustomerRepository } from '../../src/modules/customers/customer.repository.js';
import { RestaurantRepository } from '../../src/modules/restaurants/restaurant.repository.js';
import { DeliveryRepository } from '../../src/modules/delivery/delivery.repository.js';
import { MenuRepository } from '../../src/modules/menus/menu.repository.js';
import { OrderRepository } from '../../src/modules/orders/order.repository.js';
import { OrderService } from '../../src/modules/orders/order.service.js';
import { WalletRepository } from '../../src/modules/wallet/wallet.repository.js';
import { WalletService } from '../../src/modules/wallet/wallet.service.js';
import { RescueRepository } from '../../src/modules/rescue/rescue.repository.js';
import { RescueService } from '../../src/modules/rescue/rescue.service.js';
import { normalizePayment } from '../../src/modules/payments/payments.service.js';
import { PAYMENT_STATUS } from '../../src/constants/payments.js';
import { ORDER_STATUS } from '../../src/constants/orderStatus.js';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test_jwt_secret_for_rescue_tests_12345';

const ADDRESS = { street: '9 Rescue Street', city: 'Bengaluru', pincode: '560001' };
export const RESCUE_SUBTOTAL = 20000;
export const RESCUE_TOTAL = 25000; // ₹200 food + ₹40 delivery + ₹10 GST at 5%

/**
 * Builds an isolated world with a kitchen, a menu item, two customers, the
 * wallet and the rescue service wired together. Tests can then create real
 * orders and cancel them instead of hand-writing fixtures.
 */
export async function startRescueWorld() {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'zaykaa-rescue-'));
  const store = new JsonStore(tempDir);

  const authRepository = new AuthRepository(store);
  const customerRepository = new CustomerRepository(store);
  const restaurantRepository = new RestaurantRepository(store);
  const deliveryRepository = new DeliveryRepository(store);
  const menuRepository = new MenuRepository(store);
  const orderRepository = new OrderRepository(store);
  const walletRepository = new WalletRepository(store);
  const rescueRepository = new RescueRepository(store);

  const authService = new AuthService(authRepository, customerRepository);
  const wallet = new WalletService(walletRepository);
  const rescue = new RescueService({
    repository: rescueRepository,
    orderRepository,
    restaurantRepository,
    customerRepository,
    walletService: wallet,
  });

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

  const orderService = new OrderService(
    orderRepository,
    restaurantRepository,
    deliveryRepository,
    menuRepository,
    customerRepository,
    wallet,
    paymentService,
    rescue
  );

  const owner = await authService.register({
    name: 'Rescue Owner',
    email: 'rescue.owner@zaykaa.test',
    password: 'RescuePass123!',
    phone: '9876500301',
    role: 'restaurant',
  });
  const restaurant = await restaurantRepository.createRestaurantWithUniqueOwner({
    ownerId: owner.user.id,
    name: 'Rescue Kitchen',
    description: 'Kitchen that rescues cancelled meals',
    cuisineTypes: ['Indian'],
    dietaryTags: ['veg'],
    address: { street: '2 Rescue Road', city: 'Bengaluru', pincode: '560001' },
    location: { latitude: 12.9716, longitude: 77.5946 },
    phone: '9876500302',
    isOpen: true,
  });
  // The repository whitelists core profile fields, so tags are set explicitly
  // the same way the onboarding service persists them.
  await restaurantRepository.update(restaurant.id, { dietaryTags: ['veg'] });
  const menuItem = await menuRepository.create({
    restaurantId: restaurant.id,
    name: 'Rescue Biryani',
    price: RESCUE_SUBTOTAL,
    isAvailable: true,
    dietaryType: 'veg',
  });

  const customer = await authService.register({
    name: 'Cancelling Customer',
    email: 'rescue.customer@zaykaa.test',
    password: 'RescuePass123!',
    phone: '9876500303',
    role: 'customer',
  });
  const buyer = await authService.register({
    name: 'Rescue Buyer',
    email: 'rescue.buyer@zaykaa.test',
    password: 'RescuePass123!',
    phone: '9876500304',
    role: 'customer',
  });

  async function placeOrder() {
    return orderService.createOrder({
      customerId: customer.user.id,
      restaurantId: restaurant.id,
      items: [{ itemId: menuItem.id, quantity: 1 }],
      deliveryAddress: ADDRESS,
    });
  }

  async function markPaid(order, { amount = RESCUE_TOTAL } = {}) {
    const payment = normalizePayment(order);
    return orderRepository.update(order.id, {
      pricing: { ...order.pricing, payable: amount },
      payment: {
        ...payment,
        status: PAYMENT_STATUS.PAID,
        amount,
        razorpayPaymentId: `pay_${order.id}`,
        paidAt: new Date().toISOString(),
      },
    });
  }

  /** Cancels a real prepared order so the offer comes from production code. */
  async function cancelPreparedOrder() {
    const order = await markPaid(await placeOrder());
    await orderRepository.update(order.id, { status: ORDER_STATUS.PREPARING });
    const cancelled = await orderService.cancelOrder(
      order.id,
      customer.user.id,
      'Kitchen was too slow'
    );
    return { order: cancelled, offerId: cancelled.cancellation.rescueOfferId };
  }

  return {
    tempDir,
    store,
    repos: {
      auth: authRepository,
      customer: customerRepository,
      restaurant: restaurantRepository,
      order: orderRepository,
      wallet: walletRepository,
      rescue: rescueRepository,
      menu: menuRepository,
    },
    services: { auth: authService, wallet, rescue, order: orderService, paymentService },
    ids: {
      ownerId: owner.user.id,
      restaurantId: restaurant.id,
      menuItemId: menuItem.id,
      customerId: customer.user.id,
      buyerId: buyer.user.id,
    },
    entities: { owner: owner.user, customer: customer.user, buyer: buyer.user, restaurant },
    placeOrder,
    markPaid,
    cancelPreparedOrder,
    async cleanup() {
      await fs.rm(tempDir, { recursive: true, force: true });
    },
  };
}
