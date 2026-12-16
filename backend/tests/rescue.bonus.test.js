import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { startRescueWorld, RESCUE_SUBTOTAL, RESCUE_TOTAL } from './support/rescueWorld.js';
import { ORDER_STATUS } from '../src/constants/orderStatus.js';
import { RESCUE_POLICY, RESCUE_STATUS, WALLET_REASONS } from '../src/constants/rescue.js';

const ADDRESS = { street: '9 Rescue Street', city: 'Bengaluru', pincode: '560001' };

describe('Rescue Bonus: the cancelling customer earns when their meal is rescued', () => {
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
    for (const row of await world.repos.wallet.listTransactions(world.ids.customerId)) {
      await world.store.delete('wallet_transactions', row.id);
    }
    const account = await world.repos.wallet.findAccount(world.ids.customerId);
    if (account) await world.store.delete('wallet_accounts', account.id);
    const buyerAccount = await world.repos.wallet.findAccount(world.ids.buyerId);
    if (buyerAccount) await world.store.delete('wallet_accounts', buyerAccount.id);
  });

  async function completeRescue(offerId) {
    const { order } = await world.services.rescue.reserveOffer(
      offerId,
      world.entities.buyer
    );
    const stored = await world.repos.order.findById(order.id);
    await world.repos.order.update(stored.id, {
      payment: { ...stored.payment, status: 'Paid', paidAt: new Date().toISOString() },
    });
    const { pickupCode } = await world.services.rescue.confirmReservationPayment(
      offerId,
      world.ids.buyerId
    );
    return world.services.rescue.collectOffer(offerId, world.ids.ownerId, pickupCode);
  }

  test('a rescued meal credits 10% of the food value, once', async () => {
    const { offerId } = await world.cancelPreparedOrder();
    await world.services.rescue.confirmOffer(offerId, world.ids.ownerId);
    const before = await world.services.wallet.getBalance(world.ids.customerId);

    const sold = await completeRescue(offerId);

    assert.equal(sold.status, RESCUE_STATUS.SOLD);
    assert.equal(sold.bonusAmount, Math.round(RESCUE_SUBTOTAL * 0.1));
    assert.ok(sold.bonusAppliedAt);

    const after = await world.services.wallet.getBalance(world.ids.customerId);
    assert.equal(after, before + Math.round(RESCUE_SUBTOTAL * 0.1));

    const transactions = await world.repos.wallet.listTransactions(world.ids.customerId);
    const bonus = transactions.find((row) => row.reason === WALLET_REASONS.RESCUE_BONUS);
    assert.ok(bonus);
    assert.equal(bonus.amount, Math.round(RESCUE_SUBTOTAL * 0.1));
    assert.equal(bonus.rescueOfferId, offerId);
    assert.equal(bonus.idempotencyKey, `rescue_bonus:${offerId}`);
  });

  test('the bonus is capped at ₹100 so it cannot fund a free lunch', async () => {
    const order = await world.services.order.createOrder({
      customerId: world.ids.customerId,
      restaurantId: world.ids.restaurantId,
      items: [{ itemId: world.ids.menuItemId, quantity: 10 }],
      deliveryAddress: ADDRESS,
    });
    const tenPortions = 200000;
    const paid = await world.markPaid(order, {
      amount: tenPortions + 4000 + Math.round(tenPortions * 0.05),
    });
    await world.repos.order.update(paid.id, { status: ORDER_STATUS.PREPARING });
    const cancelled = await world.services.order.cancelOrder(
      paid.id,
      world.ids.customerId,
      'Huge order cancelled'
    );
    const offerId = cancelled.cancellation.rescueOfferId;
    await world.services.rescue.confirmOffer(offerId, world.ids.ownerId);

    const before = await world.services.wallet.getBalance(world.ids.customerId);
    const sold = await completeRescue(offerId);

    assert.equal(sold.bonusAmount, RESCUE_POLICY.BONUS_CAP_PAISE);
    const after = await world.services.wallet.getBalance(world.ids.customerId);
    assert.equal(after, before + RESCUE_POLICY.BONUS_CAP_PAISE);
  });

  test('the buyer pays the rescue price and receives no bonus', async () => {
    const { offerId } = await world.cancelPreparedOrder();
    await world.services.rescue.confirmOffer(offerId, world.ids.ownerId);
    const buyerBefore = await world.services.wallet.getBalance(world.ids.buyerId);

    await completeRescue(offerId);

    assert.equal(await world.services.wallet.getBalance(world.ids.buyerId), buyerBefore);
  });

  test('nothing is credited before the meal is actually collected', async () => {
    const { offerId } = await world.cancelPreparedOrder();
    await world.services.rescue.confirmOffer(offerId, world.ids.ownerId);
    const before = await world.services.wallet.getBalance(world.ids.customerId);

    await world.services.rescue.reserveOffer(offerId, world.entities.buyer);
    assert.equal(await world.services.wallet.getBalance(world.ids.customerId), before);
  });

  test('the cancelled order records that its meal was rescued', async () => {
    const { order, offerId } = await world.cancelPreparedOrder();
    await world.services.rescue.confirmOffer(offerId, world.ids.ownerId);
    await completeRescue(offerId);

    const stored = await world.repos.order.findById(order.id);
    assert.equal(stored.cancellation.rescueStatus, 'rescued');
    assert.equal(stored.cancellation.rescueBonusAmount, Math.round(RESCUE_SUBTOTAL * 0.1));
  });

  test('replaying collection cannot pay the bonus twice', async () => {
    const { offerId } = await world.cancelPreparedOrder();
    await world.services.rescue.confirmOffer(offerId, world.ids.ownerId);
    await completeRescue(offerId);
    const after = await world.services.wallet.getBalance(world.ids.customerId);

    const offer = await world.repos.rescue.findById(offerId);
    await assert.rejects(
      () => world.services.rescue.collectOffer(offerId, world.ids.ownerId, offer.reservation.code),
      (err) => err.code === 'RESCUE_NOT_READY'
    );
    assert.equal(await world.services.wallet.getBalance(world.ids.customerId), after);
  });

  test('a rescue order is never itself offered for rescue', async () => {
    const { offerId } = await world.cancelPreparedOrder();
    await world.services.rescue.confirmOffer(offerId, world.ids.ownerId);
    const { order } = await world.services.rescue.reserveOffer(offerId, world.entities.buyer);

    assert.equal(order.isRescue, true);
    assert.equal(await world.services.rescue.createOfferForCancellation(order), null);
  });

  test('the bonus funds a real checkout redemption', async () => {
    const { offerId } = await world.cancelPreparedOrder();
    await world.services.rescue.confirmOffer(offerId, world.ids.ownerId);
    await completeRescue(offerId);

    const balance = await world.services.wallet.getBalance(world.ids.customerId);
    assert.ok(balance > 0);

    const nextOrder = await world.services.order.createOrder({
      customerId: world.ids.customerId,
      restaurantId: world.ids.restaurantId,
      items: [{ itemId: world.ids.menuItemId, quantity: 1 }],
      deliveryAddress: ADDRESS,
      useCredits: true,
    });
    assert.equal(nextOrder.pricing.creditsApplied, balance);
    assert.equal(nextOrder.pricing.payable, Math.max(0, RESCUE_TOTAL - balance));
    assert.equal(await world.services.wallet.getBalance(world.ids.customerId), 0);
  });
});
