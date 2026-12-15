import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { startRescueWorld } from './support/rescueWorld.js';
import { ORDER_STATUS } from '../src/constants/orderStatus.js';
import { RESCUE_STATUS } from '../src/constants/rescue.js';

describe('Rescue pickup: verified payment and code handover', () => {
  let world;
  let offerId;
  let pickupOrder;

  before(async () => {
    world = await startRescueWorld();
  });

  after(async () => {
    await world.cleanup();
  });

  beforeEach(async () => {
    for (const row of await world.repos.rescue.findAll()) {
      await world.store.delete('rescue_offers', row.id);
    }
    for (const row of await world.repos.order.findAll()) {
      await world.store.delete('orders', row.id);
    }
    const { offerId: created } = await world.cancelPreparedOrder();
    offerId = created;
    await world.services.rescue.confirmOffer(offerId, world.ids.ownerId);
    const reservation = await world.services.rescue.reserveOffer(
      offerId,
      world.entities.buyer
    );
    pickupOrder = reservation.order;
  });

  async function markPickupPaid() {
    const order = await world.repos.order.findById(pickupOrder.id);
    await world.repos.order.update(order.id, {
      payment: { ...order.payment, status: 'Paid', paidAt: new Date().toISOString() },
    });
  }

  test('a reservation cannot be confirmed before the pickup order is paid', async () => {
    await assert.rejects(
      () => world.services.rescue.confirmReservationPayment(offerId, world.ids.buyerId),
      (err) => err.statusCode === 409 && err.code === 'RESCUE_NOT_PAID'
    );
    assert.equal((await world.repos.rescue.findById(offerId)).paidAt, null);
  });

  test('the server confirms the payment it finds on the pickup order', async () => {
    await markPickupPaid();
    const confirmed = await world.services.rescue.confirmReservationPayment(
      offerId,
      world.ids.buyerId
    );

    assert.match(confirmed.pickupCode, /^\d{6}$/);
    assert.equal(confirmed.offer.status, RESCUE_STATUS.RESERVED);
    assert.ok(confirmed.offer.paidAt);
    // The short payment hold is replaced by the listing's pickup deadline.
    assert.equal(
      confirmed.offer.reservation.expiresAt,
      confirmed.offer.expiresAt
    );

    const stored = await world.repos.order.findById(pickupOrder.id);
    assert.equal(stored.payment.status, 'Paid');
  });

  test('another customer cannot confirm someone else reservation', async () => {
    await markPickupPaid();
    const other = await world.services.auth.register({
      name: 'Nosy Neighbour',
      email: 'nosy.neighbour@zaykaa.test',
      password: 'NosyPass123!',
      phone: '9876500399',
      role: 'customer',
    });
    await assert.rejects(
      () => world.services.rescue.confirmReservationPayment(offerId, other.user.id),
      (err) => err.statusCode === 403 && err.code === 'FORBIDDEN'
    );
  });

  test('a pickup cannot be handed over before payment', async () => {
    const offer = await world.repos.rescue.findById(offerId);
    await assert.rejects(
      () =>
        world.services.rescue.collectOffer(
          offerId,
          world.ids.ownerId,
          offer.reservation.code
        ),
      (err) => err.statusCode === 409 && err.code === 'RESCUE_NOT_READY'
    );
  });

  test('the wrong pickup code is refused and changes nothing', async () => {
    await markPickupPaid();
    await world.services.rescue.confirmReservationPayment(offerId, world.ids.buyerId);
    const before = await world.repos.order.findById(pickupOrder.id);

    await assert.rejects(
      () => world.services.rescue.collectOffer(offerId, world.ids.ownerId, '000000'),
      (err) => err.statusCode === 403 && err.code === 'INVALID_PICKUP_CODE'
    );

    const after = await world.repos.order.findById(pickupOrder.id);
    assert.equal(after.status, before.status);
    assert.equal((await world.repos.rescue.findById(offerId)).status, RESCUE_STATUS.RESERVED);
  });

  test('a malformed code is a validation error, not a wrong-code guess', async () => {
    await markPickupPaid();
    await world.services.rescue.confirmReservationPayment(offerId, world.ids.buyerId);
    for (const code of ['', '12345', 'abcdef', null, undefined, '1234567']) {
      await assert.rejects(
        () => world.services.rescue.collectOffer(offerId, world.ids.ownerId, code),
        (err) => err.statusCode === 400 && err.code === 'VALIDATION_ERROR'
      );
    }
  });

  test('the right code completes the offer and the pickup order', async () => {
    await markPickupPaid();
    const { pickupCode } = await world.services.rescue.confirmReservationPayment(
      offerId,
      world.ids.buyerId
    );

    const sold = await world.services.rescue.collectOffer(
      offerId,
      world.ids.ownerId,
      pickupCode
    );
    assert.equal(sold.status, RESCUE_STATUS.SOLD);
    assert.ok(sold.collectedAt);
    assert.equal(sold.pickupCode, null);

    const order = await world.repos.order.findById(pickupOrder.id);
    assert.equal(order.status, ORDER_STATUS.DELIVERED);
    const history = order.statusHistory.map((row) => row.status);
    assert.deepEqual(history.slice(-2), [ORDER_STATUS.PLACED, ORDER_STATUS.DELIVERED]);

    // A sold meal disappears from the marketplace and cannot be collected twice.
    assert.equal((await world.services.rescue.listPublicOffers()).length, 0);
    await assert.rejects(
      () => world.services.rescue.collectOffer(offerId, world.ids.ownerId, pickupCode),
      (err) => err.code === 'RESCUE_NOT_READY'
    );
  });

  test('only the owning kitchen can hand over or even see the code', async () => {
    await markPickupPaid();
    const { pickupCode } = await world.services.rescue.confirmReservationPayment(
      offerId,
      world.ids.buyerId
    );
    await assert.rejects(
      () => world.services.rescue.collectOffer(offerId, world.ids.buyerId, pickupCode),
      (err) => err.statusCode === 404
    );
  });

  test('confirming the same paid reservation again is harmless', async () => {
    await markPickupPaid();
    const first = await world.services.rescue.confirmReservationPayment(
      offerId,
      world.ids.buyerId
    );
    const second = await world.services.rescue.confirmReservationPayment(
      offerId,
      world.ids.buyerId
    );
    assert.equal(second.pickupCode, first.pickupCode);
    assert.equal(second.offer.paidAt, first.offer.paidAt);
    const orders = await world.repos.order.findAll(
      (row) => row.rescueOfferId === offerId
    );
    assert.equal(orders.length, 1);
  });
});
