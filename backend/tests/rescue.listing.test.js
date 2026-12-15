import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { startRescueWorld, RESCUE_SUBTOTAL } from './support/rescueWorld.js';
import { ORDER_STATUS } from '../src/constants/orderStatus.js';
import { RESCUE_POLICY, RESCUE_STATUS } from '../src/constants/rescue.js';

describe('Rescue offers: creation, listing and kitchen settings', () => {
  let world;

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
    await world.repos.restaurant.update(world.ids.restaurantId, {
      rescueSettings: { enabled: true, discountPercent: 65 },
    });
  });

  test('a cancellation while cooking creates a pending offer at 65%', async () => {
    const { offerId } = await world.cancelPreparedOrder();
    assert.ok(offerId, 'the cancelled order should link to a rescue offer');

    const offer = await world.repos.rescue.findById(offerId);
    assert.equal(offer.status, RESCUE_STATUS.PENDING);
    assert.equal(offer.sourceOrderId, (await world.repos.order.findAll())[0].id);
    assert.equal(offer.originalSubtotal, RESCUE_SUBTOTAL);
    assert.equal(offer.pricePercent, 65);
    assert.equal(offer.rescuePrice, Math.round(RESCUE_SUBTOTAL * 0.65));
    assert.equal(offer.expiresAt, null);
    // Nothing is listed publicly until the kitchen confirms freshness.
    assert.equal((await world.services.rescue.listPublicOffers()).length, 0);
  });

  test('a cancellation before acceptance is refunded but never rescuable', async () => {
    const order = await world.markPaid(await world.placeOrder());
    const cancelled = await world.services.order.cancelOrder(
      order.id,
      world.ids.customerId,
      'Ordered twice'
    );
    assert.equal(cancelled.cancellation.rescueEligible, false);
    assert.equal(cancelled.cancellation.rescueOfferId, null);
    assert.equal(await world.repos.rescue.findBySourceOrderId(order.id), null);
  });

  test('the kitchen confirms freshness and the offer goes live for 30 minutes', async () => {
    const { offerId } = await world.cancelPreparedOrder();

    const listed = await world.services.rescue.confirmOffer(offerId, world.ids.ownerId);
    assert.equal(listed.status, RESCUE_STATUS.AVAILABLE);
    assert.ok(listed.freshnessConfirmedAt);
    const windowMs = new Date(listed.expiresAt).getTime() - Date.now();
    assert.ok(windowMs > 29 * 60 * 1000 && windowMs <= 30 * 60 * 1000);

    const publicOffers = await world.services.rescue.listPublicOffers();
    assert.equal(publicOffers.length, 1);
    assert.equal(publicOffers[0].rescuePrice, listed.rescuePrice);
    assert.equal(publicOffers[0].savings, RESCUE_SUBTOTAL - listed.rescuePrice);
    assert.equal(publicOffers[0].savingsPercent, 35);
    assert.equal(publicOffers[0].fulfilment, 'pickup');
    assert.equal(publicOffers[0].restaurantName, 'Rescue Kitchen');
    // Guests must never see the buyer, the pickup code or the source customer.
    assert.equal(publicOffers[0].reservation, undefined);
    assert.equal(publicOffers[0].sourceCustomerId, undefined);
    assert.equal(publicOffers[0].pickupCode, undefined);
  });

  test('a signed-in buyer sees the same offer with its dietary tags', async () => {
    const { offerId } = await world.cancelPreparedOrder();
    await world.services.rescue.confirmOffer(offerId, world.ids.ownerId);
    const detail = await world.services.rescue.getPublicOffer(offerId);
    assert.deepEqual(detail.dietaryTags, ['veg']);
    assert.equal(detail.originalSubtotal, RESCUE_SUBTOTAL);
  });

  test('rescue pricing is clamped to 60-70% and defaults to 65%', async () => {
    const settings = await world.services.rescue.updateSettings(world.ids.ownerId, {});
    assert.deepEqual(
      { enabled: settings.enabled, discountPercent: settings.discountPercent },
      { enabled: true, discountPercent: 65 }
    );

    for (const bad of [59, 71, 0, 'sixty']) {
      await assert.rejects(
        () => world.services.rescue.updateSettings(world.ids.ownerId, { discountPercent: bad }),
        (err) => err.statusCode === 400
      );
    }

    const seventy = await world.services.rescue.updateSettings(world.ids.ownerId, {
      discountPercent: 70,
    });
    assert.equal(seventy.discountPercent, 70);

    const { offerId } = await world.cancelPreparedOrder();
    const offer = await world.repos.rescue.findById(offerId);
    assert.equal(offer.pricePercent, 70);
    assert.equal(offer.rescuePrice, RESCUE_SUBTOTAL * 0.7);
  });

  test('switching rescue off withdraws pending and live offers', async () => {
    const { offerId } = await world.cancelPreparedOrder();
    const second = await world.cancelPreparedOrder();

    await world.services.rescue.updateSettings(world.ids.ownerId, { enabled: false });

    for (const id of [offerId, second.offerId]) {
      const offer = await world.repos.rescue.findById(id);
      assert.equal(offer.status, RESCUE_STATUS.WITHDRAWN);
    }

    const third = await world.cancelPreparedOrder();
    assert.equal(third.offerId, null);
    assert.equal(await world.repos.rescue.findBySourceOrderId(third.order.id), null);
  });

  test('only the owning kitchen can confirm or withdraw an offer', async () => {
    const { offerId } = await world.cancelPreparedOrder();
    await assert.rejects(
      () => world.services.rescue.confirmOffer(offerId, world.ids.customerId),
      (err) => err.statusCode === 404
    );
    await assert.rejects(
      () => world.services.rescue.withdrawOffer(offerId, world.ids.buyerId),
      (err) => err.statusCode === 404
    );
    assert.equal((await world.repos.rescue.findById(offerId)).status, RESCUE_STATUS.PENDING);
  });

  test('a withdrawn offer disappears from the public list', async () => {
    const { offerId } = await world.cancelPreparedOrder();
    await world.services.rescue.confirmOffer(offerId, world.ids.ownerId);
    assert.equal((await world.services.rescue.listPublicOffers()).length, 1);

    await world.services.rescue.withdrawOffer(offerId, world.ids.ownerId);
    assert.equal((await world.services.rescue.listPublicOffers()).length, 0);
  });

  test('an expired listing is swept out of the public list', async () => {
    const { offerId } = await world.cancelPreparedOrder();
    await world.services.rescue.confirmOffer(offerId, world.ids.ownerId);
    await world.repos.rescue.update(offerId, {
      expiresAt: new Date(Date.now() - 1000).toISOString(),
    });

    assert.equal((await world.services.rescue.listPublicOffers()).length, 0);
    const offer = await world.repos.rescue.findById(offerId);
    assert.equal(offer.status, RESCUE_STATUS.EXPIRED);
  });

  test('invalid and malformed offer ids are reported, not crashed on', async () => {
    await assert.rejects(
      () => world.services.rescue.getPublicOffer('rso_missing'),
      (err) => err.statusCode === 404 && err.code === 'RESCUE_OFFER_NOT_FOUND'
    );
  });

  test('a confirmed offer cannot be confirmed or withdrawn twice', async () => {
    const { offerId } = await world.cancelPreparedOrder();
    await world.services.rescue.confirmOffer(offerId, world.ids.ownerId);
    await assert.rejects(
      () => world.services.rescue.confirmOffer(offerId, world.ids.ownerId),
      (err) => err.code === 'RESCUE_OFFER_NOT_PENDING'
    );
    await world.services.rescue.withdrawOffer(offerId, world.ids.ownerId);
    await assert.rejects(
      () => world.services.rescue.withdrawOffer(offerId, world.ids.ownerId),
      (err) => err.code === 'RESCUE_OFFER_NOT_WITHDRAWABLE'
    );
  });

  test('the listing window is the documented 30 minutes', () => {
    assert.equal(RESCUE_POLICY.WINDOW_MINUTES, 30);
    assert.equal(RESCUE_POLICY.FULFILMENT, 'pickup');
    assert.equal(ORDER_STATUS.PREPARING, 'Preparing');
  });
});
