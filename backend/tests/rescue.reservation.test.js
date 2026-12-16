import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { startRescueWorld } from './support/rescueWorld.js';
import { ORDER_STATUS } from '../src/constants/orderStatus.js';
import { RESCUE_POLICY, RESCUE_STATUS } from '../src/constants/rescue.js';

describe('Rescue reservations: holds, races and expiry', () => {
  let world;
  let offerId;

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
  });

  async function reserve(user = world.entities.buyer) {
    return world.services.rescue.reserveOffer(offerId, user);
  }

  test('reserving holds the meal for ten minutes and creates a pickup order', async () => {
    const { offer, order, pickupCode } = await reserve();

    assert.equal(offer.status, RESCUE_STATUS.RESERVED);
    assert.equal(offer.pickupCode, pickupCode);
    assert.match(pickupCode, /^\d{6}$/);
    // A buyer never learns who cancelled the meal or which order it came from.
    assert.equal(offer.sourceCustomerId, undefined);
    assert.equal(offer.sourceOrderId, undefined);

    const holdMs = new Date(offer.reservation.expiresAt).getTime() - Date.now();
    assert.ok(holdMs > 9 * 60 * 1000 && holdMs <= 10 * 60 * 1000);

    assert.equal(order.customerId, world.ids.buyerId);
    assert.equal(order.isRescue, true);
    assert.equal(order.rescueOfferId, offerId);
    assert.equal(order.fulfilment, RESCUE_POLICY.FULFILMENT);
    assert.equal(order.pricing.deliveryFee, 0);
    assert.equal(order.pricing.tax, 0);
    assert.equal(order.pricing.total, offer.rescuePrice);
    assert.equal(order.payment.status, 'Pending');
    assert.equal(order.payment.amount, offer.rescuePrice);
    assert.equal(order.status, ORDER_STATUS.PLACED);
  });

  test('a reserved meal cannot be grabbed by a second buyer', async () => {
    await reserve();
    await assert.rejects(
      () => reserve(),
      (err) => err.statusCode === 409 && err.code === 'RESCUE_OFFER_UNAVAILABLE'
    );
  });

  test('two simultaneous buyers produce exactly one reservation', async () => {
    const results = await Promise.allSettled([reserve(), reserve()]);
    const fulfilled = results.filter((row) => row.status === 'fulfilled');
    const rejected = results.filter((row) => row.status === 'rejected');
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.equal(rejected[0].reason.code, 'RESCUE_OFFER_UNAVAILABLE');
    assert.equal((await world.repos.rescue.findById(offerId)).status, RESCUE_STATUS.RESERVED);
  });

  test('an unconfirmed offer cannot be reserved', async () => {
    const { offerId: pendingId } = await world.cancelPreparedOrder();
    await assert.rejects(
      () => world.services.rescue.reserveOffer(pendingId, world.entities.buyer),
      (err) => err.code === 'RESCUE_OFFER_UNAVAILABLE'
    );
  });

  test('an expired offer refuses the reservation and marks itself expired', async () => {
    await world.repos.rescue.update(offerId, {
      expiresAt: new Date(Date.now() - 1000).toISOString(),
    });
    await assert.rejects(
      () => reserve(),
      (err) => err.statusCode === 410 && err.code === 'RESCUE_OFFER_EXPIRED'
    );
    assert.equal((await world.repos.rescue.findById(offerId)).status, RESCUE_STATUS.EXPIRED);
  });

  test('an abandoned hold is released and its unpaid order cancelled', async () => {
    const { order } = await reserve();
    await world.repos.rescue.update(offerId, {
      reservation: {
        ...(await world.repos.rescue.findById(offerId)).reservation,
        expiresAt: new Date(Date.now() - 1000).toISOString(),
      },
    });

    const sweep = await world.services.rescue.sweep();
    assert.equal(sweep.released, 1);

    const offer = await world.repos.rescue.findById(offerId);
    assert.equal(offer.status, RESCUE_STATUS.AVAILABLE);
    assert.equal(offer.reservation, null);

    const storedOrder = await world.repos.order.findById(order.id);
    assert.equal(storedOrder.status, ORDER_STATUS.CANCELLED);
    assert.equal(storedOrder.cancellationReason, 'Rescue reservation expired');
  });

  test('a hold that outlives the listing window expires the offer', async () => {
    await reserve();
    await world.repos.rescue.update(offerId, {
      expiresAt: new Date(Date.now() - 1000).toISOString(),
      reservation: {
        ...(await world.repos.rescue.findById(offerId)).reservation,
        expiresAt: new Date(Date.now() - 1000).toISOString(),
      },
    });

    await world.services.rescue.sweep();
    assert.equal((await world.repos.rescue.findById(offerId)).status, RESCUE_STATUS.EXPIRED);
  });

  test('a paid hold is never released by the sweep', async () => {
    const { order } = await reserve();
    await world.repos.order.update(order.id, {
      payment: {
        ...(await world.repos.order.findById(order.id)).payment,
        status: 'Paid',
      },
    });
    await world.services.rescue.confirmReservationPayment(offerId, world.ids.buyerId);

    await world.repos.rescue.update(offerId, {
      reservation: {
        ...(await world.repos.rescue.findById(offerId)).reservation,
        expiresAt: new Date(Date.now() - 1000).toISOString(),
      },
    });
    await world.services.rescue.sweep();

    const offer = await world.repos.rescue.findById(offerId);
    assert.equal(offer.status, RESCUE_STATUS.RESERVED);
    assert.ok(offer.paidAt);
    assert.notEqual(
      (await world.repos.order.findById(order.id)).status,
      ORDER_STATUS.CANCELLED
    );
  });

  test('guests must sign in before reserving', async () => {
    await assert.rejects(
      () => world.services.rescue.reserveOffer(offerId, null),
      (err) => err.statusCode === 401
    );
  });

  test('the kitchen queue shows the pickup code only on a live reservation', async () => {
    await reserve();
    const queue = await world.services.rescue.listForOwner(world.ids.ownerId);
    const live = queue.offers.find((row) => row.id === offerId);
    assert.equal(live.status, RESCUE_STATUS.RESERVED);
    assert.match(live.pickupCode, /^\d{6}$/);
    assert.equal(live.reservation.buyerName, 'Rescue Buyer');
  });
});
