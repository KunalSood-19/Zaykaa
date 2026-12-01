import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const root = new URL('../../', import.meta.url);
const read = (path) => fs.readFile(new URL(path, root), 'utf8');

describe('Verified rating UI', () => {
  test('the customer review modal offers a star rating, comment and tags', async () => {
    const modal = await read('frontend/src/apps/customer/components/ReviewModal.jsx');
    assert.match(modal, /aria-label="Rating out of five"/);
    assert.match(modal, /createReview\(/);
    assert.match(modal, /updateReview\(/);
    assert.match(modal, /Verified order/);
    assert.match(modal, /Reviews are never deleted/);
  });

  test('delivered orders expose a rate action in both the list and details', async () => {
    const orders = await read('frontend/src/apps/customer/pages/OrdersPage.jsx');
    assert.match(orders, /openReviews\(order\.id\)/);
    assert.match(orders, /status\.toLowerCase\(\) === 'delivered'/);

    const details = await read('frontend/src/apps/customer/components/OrderDetailsModal.jsx');
    assert.match(details, /Rate your order/);
  });

  test('restaurant pages show verified reviews and public replies', async () => {
    const restaurantModal = await read('frontend/src/apps/customer/components/RestaurantModal.jsx');
    assert.match(restaurantModal, /getRestaurantReviews/);
    assert.match(restaurantModal, /restaurant-review-section/);
    assert.match(restaurantModal, /review\.reply/);
  });

  test('restaurant owners can reply but not delete reviews', async () => {
    const page = await read('frontend/src/apps/restaurant/pages/RestaurantReviewsPage.jsx');
    assert.match(page, /replyToReview/);
    assert.match(page, /Replies are permanent and cannot be deleted/);
    assert.doesNotMatch(page, /deleteReview/);

    const app = await read('frontend/src/apps/restaurant/RestaurantApp.jsx');
    assert.match(app, /path="\/reviews"/);
  });

  test('the API client exposes review calls and no deletion path', async () => {
    const api = await read('frontend/src/lib/api.js');
    for (const method of [
      'getReviewEligibility',
      'getOrderReviews',
      'getMyReviews',
      'createReview',
      'updateReview',
      'replyToReview',
      'getRestaurantReviews',
    ]) {
      assert.ok(api.includes(method), `expected api.${method}`);
    }
    assert.doesNotMatch(api, /deleteReview|DELETE.*reviews/);
  });
});
