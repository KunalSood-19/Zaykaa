import { test, describe, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { JsonStore } from './support/jsonStore.js';
import { ReviewRepository } from '../src/modules/reviews/review.repository.js';
import { ReviewService, maskReviewerName } from '../src/modules/reviews/review.service.js';
import { createReviewRouter } from '../src/modules/reviews/review.routes.js';
import { OrderRepository } from '../src/modules/orders/order.repository.js';
import { RestaurantRepository } from '../src/modules/restaurants/restaurant.repository.js';
import { DeliveryRepository } from '../src/modules/delivery/delivery.repository.js';
import { CustomerRepository } from '../src/modules/customers/customer.repository.js';
import {
  REVIEW_EDIT_WINDOW_HOURS,
  findSuspiciousComment,
  isWithinEditWindow,
  isValidRating,
  normalizeReviewTags,
  summarizeRatings,
} from '../src/constants/review.js';
import {
  validateReviewCreate,
  validateReviewReply,
  validateReviewUpdate,
} from '../src/modules/reviews/review.validation.js';

const customer = { id: 'usr_customer', role: 'customer', name: 'Priya Sharma' };
const owner = { id: 'usr_owner', role: 'restaurant', name: 'Chef Ravi' };
const rider = { id: 'usr_rider', role: 'delivery', name: 'Amit Kumar' };
const stranger = { id: 'usr_stranger', role: 'customer', name: 'Nosy Neighbour' };

async function seedOrder(store, { id = 'ord_1', status = 'Delivered' } = {}) {
  const now = new Date().toISOString();
  return store.create(
    'orders',
    {
      id,
      customerId: customer.id,
      customerName: customer.name,
      restaurantId: 'rst_1',
      restaurantName: 'Spice Garden',
      deliveryPartnerId: 'del_1',
      status,
      items: [],
      pricing: { subtotal: 0, deliveryFee: 0, tax: 0, total: 0 },
      deliveryAddress: { street: '1 Test Lane', city: 'Bengaluru', pincode: '560001' },
      timestamps: { createdAt: now, updatedAt: now, deliveredAt: status === 'Delivered' ? now : null },
    },
    'ord'
  );
}

describe('Review rules', () => {
  test('accepts only whole ratings between 1 and 5', () => {
    assert.equal(isValidRating(1), true);
    assert.equal(isValidRating(5), true);
    assert.equal(isValidRating(0), false);
    assert.equal(isValidRating(6), false);
    assert.equal(isValidRating(4.5), false);
    assert.equal(isValidRating('4'), false);
  });

  test('normalises allowed tags and drops duplicates', () => {
    assert.deepEqual(normalizeReviewTags(['Tasty', 'tasty', 'fresh', 'bogus']), [
      'tasty',
      'fresh',
    ]);
    assert.deepEqual(normalizeReviewTags('tasty'), []);
  });

  test('rejects links, contact details and character spam', () => {
    assert.match(findSuspiciousComment('visit https://spam.example'), /Links/);
    assert.match(findSuspiciousComment('mail me at a@b.com'), /Email/);
    assert.match(findSuspiciousComment('call 98765 43210 now'), /Phone/);
    assert.match(findSuspiciousComment('aaaaaaaaaaaaaaaaaaaa'), /repeat/);
    assert.equal(findSuspiciousComment('The biryani was fresh and hot'), null);
  });

  test('summarises ratings into an average and breakdown', () => {
    const summary = summarizeRatings([{ rating: 5 }, { rating: 3 }, { rating: 5 }]);
    assert.equal(summary.rating, 4.3);
    assert.equal(summary.ratingCount, 3);
    assert.deepEqual(summary.breakdown, { 1: 0, 2: 0, 3: 1, 4: 0, 5: 2 });
    assert.equal(summarizeRatings([]).rating, 0);
  });

  test('closes the edit window after the configured hours', () => {
    const fresh = { submittedAt: new Date().toISOString() };
    assert.equal(isWithinEditWindow(fresh), true);
    const stale = {
      submittedAt: new Date(
        Date.now() - (REVIEW_EDIT_WINDOW_HOURS + 1) * 60 * 60 * 1000
      ).toISOString(),
    };
    assert.equal(isWithinEditWindow(stale), false);
  });

  test('masks reviewer surnames', () => {
    assert.equal(maskReviewerName('Priya Sharma'), 'Priya S.');
    assert.equal(maskReviewerName('Ravi'), 'Ravi');
    assert.equal(maskReviewerName(''), 'Zaykaa diner');
  });
});

describe('Review payload validation', () => {
  const valid = { orderId: 'ord_1', subjectType: 'restaurant', rating: 4, comment: 'Good' };

  test('accepts a complete review', () => {
    assert.equal(validateReviewCreate(valid).valid, true);
  });

  test('rejects out-of-range ratings and unknown fields', () => {
    assert.equal(validateReviewCreate({ ...valid, rating: 9 }).valid, false);
    assert.equal(validateReviewCreate({ ...valid, restaurantId: 'rst_1' }).valid, false);
  });

  test('rejects unsupported tags and contact details', () => {
    assert.equal(validateReviewCreate({ ...valid, tags: ['spam'] }).valid, false);
    assert.equal(validateReviewCreate({ ...valid, comment: 'a@b.com' }).valid, false);
  });

  test('keeps order and subject immutable on edit', () => {
    assert.equal(validateReviewUpdate({ rating: 5 }).valid, true);
    assert.equal(validateReviewUpdate({ orderId: 'ord_2' }).valid, false);
    assert.equal(validateReviewUpdate({}).valid, false);
  });

  test('requires a non-empty reply and nothing else', () => {
    assert.equal(validateReviewReply({ message: 'Thank you!' }).valid, true);
    assert.equal(validateReviewReply({ message: '   ' }).valid, false);
    assert.equal(validateReviewReply({ message: 'Hi', rating: 5 }).valid, false);
  });
});

describe('Verified review service', () => {
  let store;
  let service;
  let orderRepository;

  beforeEach(async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'zaykaa-review-'));
    store = new JsonStore(dir);

    await store.create('restaurants', {
      id: 'rst_1',
      ownerId: owner.id,
      name: 'Spice Garden',
      rating: 0,
      ratingCount: 0,
    });
    await store.create('delivery_partners', {
      id: 'del_1',
      userId: rider.id,
      vehicleType: 'Motorcycle',
      totalDeliveries: 10,
    });
    await store.create('customers', {
      id: customer.id,
      name: customer.name,
      email: 'priya@example.com',
    });

    orderRepository = new OrderRepository(store);
    await seedOrder(store);

    service = new ReviewService({
      reviewRepository: new ReviewRepository(store),
      orderRepository,
      restaurantRepository: new RestaurantRepository(store),
      deliveryRepository: new DeliveryRepository(store),
      customerRepository: new CustomerRepository(store),
    });
  });

  test('refuses reviews on orders that were not delivered', async () => {
    await seedOrder(store, { id: 'ord_pending', status: 'Out for Delivery' });
    await assert.rejects(
      () =>
        service.createReview(customer, {
          orderId: 'ord_pending',
          subjectType: 'restaurant',
          rating: 5,
        }),
      (err) => err.code === 'ORDER_NOT_DELIVERED'
    );
  });

  test('refuses reviews from people who were not on the order', async () => {
    await assert.rejects(
      () =>
        service.createReview(stranger, {
          orderId: 'ord_1',
          subjectType: 'restaurant',
          rating: 1,
        }),
      (err) => err.code === 'FORBIDDEN'
    );
  });

  test('accepts one verified restaurant rating and updates the aggregate', async () => {
    const review = await service.createReview(customer, {
      orderId: 'ord_1',
      subjectType: 'restaurant',
      rating: 5,
      comment: '  The biryani was fresh and hot  ',
      tags: ['tasty', 'fresh'],
    });

    assert.equal(review.verified, true);
    assert.equal(review.comment, 'The biryani was fresh and hot');
    assert.deepEqual(review.tags, ['tasty', 'fresh']);

    const restaurant = await store.findById('restaurants', 'rst_1');
    assert.equal(restaurant.rating, 5);
    assert.equal(restaurant.ratingCount, 1);
  });

  test('blends verified ratings with existing rating history without losing it', async () => {
    await store.update('restaurants', 'rst_1', { rating: 4.0, ratingCount: 9 });
    await service.createReview(customer, {
      orderId: 'ord_1',
      subjectType: 'restaurant',
      rating: 5,
    });

    const restaurant = await store.findById('restaurants', 'rst_1');
    assert.equal(restaurant.rating, 4.1);
    assert.equal(restaurant.ratingCount, 10);
    assert.equal(restaurant.verifiedRating, 5);
    assert.equal(restaurant.verifiedRatingCount, 1);
    assert.deepEqual(restaurant.ratingBaseline, { rating: 4, ratingCount: 9 });
  });

  test('blocks a second review for the same subject on the same order', async () => {
    await service.createReview(customer, {
      orderId: 'ord_1',
      subjectType: 'restaurant',
      rating: 4,
    });

    await assert.rejects(
      () =>
        service.createReview(customer, {
          orderId: 'ord_1',
          subjectType: 'restaurant',
          rating: 5,
        }),
      (err) => err.code === 'REVIEW_ALREADY_EXISTS'
    );
  });

  test('lets the customer also rate the delivery partner separately', async () => {
    await service.createReview(customer, {
      orderId: 'ord_1',
      subjectType: 'restaurant',
      rating: 4,
    });
    const deliveryReview = await service.createReview(customer, {
      orderId: 'ord_1',
      subjectType: 'delivery',
      rating: 3,
    });

    assert.equal(deliveryReview.subjectType, 'delivery');
    assert.equal(deliveryReview.visibility, 'internal');

    const partner = await store.findById('delivery_partners', 'del_1');
    assert.equal(partner.rating, 3);
    assert.equal(partner.ratingCount, 1);
  });

  test('records every edit and recomputes the aggregate', async () => {
    const review = await service.createReview(customer, {
      orderId: 'ord_1',
      subjectType: 'restaurant',
      rating: 2,
      comment: 'Cold food',
    });

    const edited = await service.updateReview(review.id, customer, {
      rating: 4,
      comment: 'Actually the replacement was hot',
    });

    assert.equal(edited.rating, 4);
    assert.equal(edited.editHistory.length, 1);
    assert.equal(edited.editHistory[0].previousRating, 2);

    const restaurant = await store.findById('restaurants', 'rst_1');
    assert.equal(restaurant.rating, 4);
  });

  test('refuses edits after the window and by other people', async () => {
    const review = await service.createReview(customer, {
      orderId: 'ord_1',
      subjectType: 'restaurant',
      rating: 3,
    });

    await assert.rejects(
      () => service.updateReview(review.id, owner, { rating: 1 }),
      (err) => err.code === 'FORBIDDEN'
    );

    await store.update('reviews', review.id, {
      submittedAt: new Date(
        Date.now() - (REVIEW_EDIT_WINDOW_HOURS + 2) * 60 * 60 * 1000
      ).toISOString(),
    });

    await assert.rejects(
      () => service.updateReview(review.id, customer, { rating: 1 }),
      (err) => err.code === 'REVIEW_EDIT_WINDOW_CLOSED'
    );
  });

  test('allows exactly one restaurant reply from the owner', async () => {
    const review = await service.createReview(customer, {
      orderId: 'ord_1',
      subjectType: 'restaurant',
      rating: 4,
      comment: 'Lovely curry',
    });

    const replied = await service.replyToReview(review.id, owner, {
      message: 'Thank you, see you soon!',
    });
    assert.equal(replied.reply.message, 'Thank you, see you soon!');
    assert.equal(replied.reply.authorRole, 'restaurant');

    await assert.rejects(
      () => service.replyToReview(review.id, owner, { message: 'Again' }),
      (err) => err.code === 'REPLY_ALREADY_EXISTS'
    );
  });

  test('only the restaurant owner may reply', async () => {
    const review = await service.createReview(customer, {
      orderId: 'ord_1',
      subjectType: 'restaurant',
      rating: 4,
    });

    await assert.rejects(
      () => service.replyToReview(review.id, stranger, { message: 'Hi' }),
      (err) => err.code === 'FORBIDDEN'
    );
  });

  test('does not allow replies to courier reviews', async () => {
    const review = await service.createReview(customer, {
      orderId: 'ord_1',
      subjectType: 'delivery',
      rating: 5,
    });

    await assert.rejects(
      () => service.replyToReview(review.id, owner, { message: 'Hi' }),
      (err) => err.code === 'FORBIDDEN'
    );
  });

  test('publishes restaurant reviews with masked names and summary', async () => {
    await service.createReview(customer, {
      orderId: 'ord_1',
      subjectType: 'restaurant',
      rating: 4,
      comment: 'Great dal makhani',
    });

    const result = await service.listRestaurantReviews('rst_1');
    assert.equal(result.reviews.length, 1);
    assert.equal(result.reviews[0].reviewerName, 'Priya S.');
    assert.equal(result.reviews[0].reviewerRole, undefined);
    assert.equal(result.summary.rating, 4);
    assert.equal(result.meta.total, 1);
  });

  test('keeps customer feedback private and courier feedback anonymous', async () => {
    await service.createReview(customer, {
      orderId: 'ord_1',
      subjectType: 'restaurant',
      rating: 4,
    });
    await service.createReview(customer, {
      orderId: 'ord_1',
      subjectType: 'delivery',
      rating: 2,
      comment: 'Took a long detour',
    });

    const ownerFeedback = await service.createReview(owner, {
      orderId: 'ord_1',
      subjectType: 'customer',
      rating: 1,
      comment: 'Hard to reach',
    });
    assert.equal(ownerFeedback.visibility, 'private');

    const customerView = await service.getOrderReviews('ord_1', customer);
    assert.ok(customerView.reviews.every((review) => review.subjectType !== 'customer'));

    const publicListing = await service.listRestaurantReviews('rst_1');
    assert.ok(publicListing.reviews.every((review) => review.comment !== 'Hard to reach'));

    const courierView = await service.getOrderReviews('ord_1', rider);
    const courierRating = courierView.reviews.find(
      (review) => review.subjectType === 'delivery' && !review.mine
    );
    assert.equal(courierRating.reviewerName, undefined);
    assert.equal(courierRating.comment, 'Took a long detour');
  });

  test('reports eligibility for each side of a delivered order', async () => {
    const eligibility = await service.getEligibility('ord_1', customer);
    assert.equal(eligibility.canReview, true);
    assert.equal(eligibility.subjects.length, 2);
    assert.ok(eligibility.subjects.every((subject) => subject.canReview));

    await service.createReview(customer, {
      orderId: 'ord_1',
      subjectType: 'restaurant',
      rating: 5,
    });
    const after = await service.getEligibility('ord_1', customer);
    const restaurantSubject = after.subjects.find((s) => s.subjectType === 'restaurant');
    assert.equal(restaurantSubject.canReview, false);
    assert.equal(restaurantSubject.reason, 'ALREADY_REVIEWED');
  });

  test('exposes no delete capability on the router', () => {
    const router = createReviewRouter();
    const methods = router.stack
      .filter((layer) => layer.route)
      .flatMap((layer) => Object.keys(layer.route.methods));
    assert.equal(methods.includes('delete'), false);
  });
});

// Test Suite: Validates review creation eligibility and restaurant rating aggregation.
