// Exercises courier claim contention against a throwaway MongoDB database.
import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import store from '../src/utils/mongoStore.js';
import { DeliveryRepository } from '../src/modules/delivery/delivery.repository.js';
import { OrderRepository } from '../src/modules/orders/order.repository.js';
import { RestaurantRepository } from '../src/modules/restaurants/restaurant.repository.js';
import { DeliveryService } from '../src/modules/delivery/delivery.service.js';

process.env.MONGODB_DB_NAME = 'zc_' + randomUUID().replaceAll('-', '');
await store.connect();

const deliveryRepository = new DeliveryRepository(store);
const orderRepository = new OrderRepository(store);
const service = new DeliveryService(
  deliveryRepository,
  orderRepository,
  new RestaurantRepository(store)
);

const now = new Date().toISOString();
const partner = (id, userId) => ({
  id,
  userId,
  vehicleType: 'Motorcycle',
  isAvailable: true,
  activeOrderId: null,
  totalDeliveries: 0,
  createdAt: now,
  updatedAt: now,
});
const order = (id) => ({
  id,
  restaurantId: 'rest_test',
  customerId: 'cust_test',
  status: 'Accepted',
  deliveryPartnerId: null,
  createdAt: now,
  updatedAt: now,
  timestamps: { createdAt: now, updatedAt: now },
});
const outcome = async (promise) => {
  try {
    return { value: await promise };
  } catch (error) {
    return { error };
  }
};

try {
  await store.db.collection('delivery_partners').insertMany([
    partner('del_a', 'user_a'),
    partner('del_b', 'user_b'),
  ]);
  await store.db.collection('orders').insertOne(order('ord_race'));

  // Two partners race for the same order: exactly one claim may commit.
  const race = await Promise.all([
    outcome(service.acceptOrder('user_a', 'ord_race')),
    outcome(service.acceptOrder('user_b', 'ord_race')),
  ]);
  const winners = race.filter((result) => result.value);
  const losers = race.filter((result) => result.error);
  assert.equal(winners.length, 1, 'expected exactly one successful claim');
  assert.equal(losers.length, 1, 'expected exactly one rejected claim');
  assert.equal(losers[0].error.statusCode, 409);
  assert.equal(losers[0].error.code, 'CONFLICT');

  const claimed = await orderRepository.findById('ord_race');
  const partners = await store.readCollection('delivery_partners');
  const winningPartner = partners.find((row) => row.activeOrderId === 'ord_race');
  const idlePartner = partners.find((row) => row.id !== winningPartner?.id);
  assert.ok(winningPartner, 'winning partner must keep the claimed order');
  assert.equal(claimed.deliveryPartnerId, winningPartner.id);
  assert.equal(winningPartner.isAvailable, false);
  assert.equal(idlePartner.activeOrderId, null, 'losing partner must stay free');
  assert.equal(idlePartner.isAvailable, true);

  // One idle partner races for two orders: the single active-order slot serializes.
  await store.db.collection('delivery_partners').insertOne(partner('del_c', 'user_c'));
  await store.db.collection('orders').insertMany([order('ord_one'), order('ord_two')]);
  const doubleClaim = await Promise.all([
    outcome(service.acceptOrder('user_c', 'ord_one')),
    outcome(service.acceptOrder('user_c', 'ord_two')),
  ]);
  assert.equal(doubleClaim.filter((result) => result.value).length, 1);
  const rejected = doubleClaim.find((result) => result.error)?.error;
  assert.equal(rejected?.statusCode, 400);
  assert.equal(rejected?.code, 'ACTIVE_ORDER_RESTRICTION');

  const active = await deliveryRepository.findByUserId('user_c');
  assert.ok(
    ['ord_one', 'ord_two'].includes(active.activeOrderId),
    'partner must hold exactly one of the contested orders'
  );
  console.log('PASS: MongoDB serialized both same-order and same-partner claim races.');
} finally {
  await store.db.dropDatabase();
  await store.close();
}

// Test Script: Validates that simultaneous delivery claim attempts resolve atomically.
