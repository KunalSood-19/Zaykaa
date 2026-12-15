import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { startRescueWorld, RESCUE_SUBTOTAL } from './support/rescueWorld.js';
import { ORDER_STATUS } from '../src/constants/orderStatus.js';
import { RESCUE_STATUS, WALLET_REASONS } from '../src/constants/rescue.js';

/**
 * One customer's whole unhappy-then-happy path, run against the real services:
 * order, pay, cancel while cooking, choose the refund destination, the kitchen
 * rescues it, a second customer buys it, collects it with a code, and the first
 * customer spends the bonus.
 */
describe('Journey: a cancelled dinner becomes someone else rescue and a credit', () => {
  let world;

  before(async () => {
    world = await startRescueWorld();
  });

  after(async () => {
    await world.cleanup();
  });

  test('cancel, refund, rescue, collect, bonus, spend', async () => {
    // 1. The customer orders and pays ₹250 for a ₹200 meal.
    const order = await world.markPaid(await world.placeOrder());
    assert.equal(order.status, ORDER_STATUS.PLACED);

    // 2. The kitchen starts cooking.
    await world.repos.order.update(order.id, { status: ORDER_STATUS.PREPARING });

    // 3. The customer cancels and asks for the refund on their original payment.
    const cancelled = await world.services.order.cancelOrder(
      order.id,
      world.ids.customerId,
      'Change of plans',
      { refundChoice: 'source' }
    );
    assert.equal(cancelled.status, ORDER_STATUS.CANCELLED);
    assert.equal(cancelled.cancellation.refundPercent, 50);
    assert.equal(cancelled.cancellation.refundAmount, RESCUE_SUBTOTAL / 2);
    assert.equal(cancelled.cancellation.refundChoice, 'source');
    assert.equal(cancelled.cancellation.refundStatus, 'processed');
    // Delivery and GST stayed with the order.
    assert.equal(world.services.paymentService.calls.length, 1);
    assert.equal(world.services.paymentService.calls[0].amount, RESCUE_SUBTOTAL / 2);

    // 4. The cancellation created a pending rescue offer, not a live listing.
    const offerId = cancelled.cancellation.rescueOfferId;
    assert.ok(offerId);
    assert.equal(cancelled.cancellation.rescueEligible, true);
    assert.equal((await world.repos.rescue.findById(offerId)).status, RESCUE_STATUS.PENDING);
    assert.equal((await world.services.rescue.listPublicOffers()).length, 0);

    // 5. The kitchen confirms the food is fresh and it goes live at 65%.
    const listed = await world.services.rescue.confirmOffer(offerId, world.ids.ownerId);
    assert.equal(listed.status, RESCUE_STATUS.AVAILABLE);
    assert.equal(listed.rescuePrice, Math.round((RESCUE_SUBTOTAL * 65) / 100));

    const marketplace = await world.services.rescue.listPublicOffers();
    assert.equal(marketplace.length, 1);
    assert.equal(marketplace[0].savingsPercent, 35);
    assert.equal(marketplace[0].restaurantName, 'Rescue Kitchen');

    // 6. A second customer reserves it and pays through the pickup order.
    const reserved = await world.services.rescue.reserveOffer(
      offerId,
      world.entities.buyer
    );
    assert.equal(reserved.order.fulfilment, 'pickup');
    assert.equal(reserved.order.pricing.deliveryFee, 0);
    assert.equal(reserved.order.pricing.tax, 0);
    assert.equal(reserved.order.pricing.total, listed.rescuePrice);

    const pickupOrder = await world.repos.order.findById(reserved.order.id);
    await world.repos.order.update(pickupOrder.id, {
      payment: { ...pickupOrder.payment, status: 'Paid', paidAt: new Date().toISOString() },
    });
    const confirmed = await world.services.rescue.confirmReservationPayment(
      offerId,
      world.ids.buyerId
    );
    assert.match(confirmed.pickupCode, /^\d{6}$/);

    // 7. The kitchen hands it over with that code.
    const sold = await world.services.rescue.collectOffer(
      offerId,
      world.ids.ownerId,
      confirmed.pickupCode
    );
    assert.equal(sold.status, RESCUE_STATUS.SOLD);
    assert.equal((await world.repos.order.findById(pickupOrder.id)).status, ORDER_STATUS.DELIVERED);
    assert.equal((await world.services.rescue.listPublicOffers()).length, 0);

    // 8. The original customer earns the 10% rescue bonus, once.
    const bonus = Math.round(RESCUE_SUBTOTAL * 0.1);
    assert.equal(sold.bonusAmount, bonus);
    const balance = await world.services.wallet.getBalance(world.ids.customerId);
    assert.equal(balance, bonus);
    const ledger = await world.repos.wallet.listTransactions(world.ids.customerId);
    assert.equal(ledger.filter((row) => row.reason === WALLET_REASONS.RESCUE_BONUS).length, 1);

    const sourceOrder = await world.repos.order.findById(order.id);
    assert.equal(sourceOrder.cancellation.rescueStatus, 'rescued');

    // 9. That bonus is real money at checkout.
    const lunch = await world.services.order.createOrder({
      customerId: world.ids.customerId,
      restaurantId: world.ids.restaurantId,
      items: [{ itemId: world.ids.menuItemId, quantity: 1 }],
      deliveryAddress: { street: '9 Rescue Street', city: 'Bengaluru', pincode: '560001' },
      useCredits: true,
    });
    assert.equal(lunch.pricing.creditsApplied, bonus);
    assert.equal(lunch.pricing.payable, lunch.pricing.total - bonus);
    assert.equal(await world.services.wallet.getBalance(world.ids.customerId), 0);
  });

  test('a cancellation before the kitchen accepts is fully refunded and never listed', async () => {
    const order = await world.markPaid(await world.placeOrder());
    const cancelled = await world.services.order.cancelOrder(
      order.id,
      world.ids.customerId,
      'Ordered by mistake'
    );

    assert.equal(cancelled.cancellation.refundPercent, 100);
    assert.equal(cancelled.cancellation.refundAmount, RESCUE_SUBTOTAL);
    assert.equal(cancelled.cancellation.rescueEligible, false);
    assert.equal(cancelled.cancellation.rescueOfferId, null);
    assert.equal(await world.repos.rescue.findBySourceOrderId(order.id), null);
  });
});
