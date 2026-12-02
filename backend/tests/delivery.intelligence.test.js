import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDeliveryEstimate,
  buildDeliveryPromise,
  buildTrackingTimeline,
  estimateDistanceKm,
  estimatePrepMinutes,
  estimateTransitMinutes,
  haversineKm,
  normalizeLocation,
  rankAvailableOrders,
  scorePartnerForOrder,
} from '../src/modules/delivery/intelligence.js';

const NOW = new Date('2026-12-02T12:00:00.000Z');

function makeOrder(overrides = {}) {
  return {
    id: 'ord_intel',
    status: 'Placed',
    items: [{ itemId: 'item_1', quantity: 2, price: 15000 }],
    deliveryAddress: {
      street: '1 Test Lane',
      city: 'Bengaluru',
      pincode: '560001',
      location: { latitude: 12.9716, longitude: 77.5946 },
    },
    timestamps: {
      createdAt: '2026-12-02T11:40:00.000Z',
      updatedAt: '2026-12-02T11:40:00.000Z',
    },
    ...overrides,
  };
}

describe('Delivery intelligence: distance and coordinates', () => {
  test('haversine returns a sane great-circle distance', () => {
    const distance = haversineKm(
      { latitude: 0, longitude: 0 },
      { latitude: 0, longitude: 1 }
    );
    assert.ok(distance > 110 && distance < 112, `expected ~111 km, got ${distance}`);
  });

  test('normalizeLocation accepts both naming conventions and rejects bad input', () => {
    assert.deepEqual(normalizeLocation({ latitude: 12.9, longitude: 77.6 }), {
      latitude: 12.9,
      longitude: 77.6,
    });
    assert.deepEqual(normalizeLocation({ lat: 12.9, lng: 77.6 }), {
      latitude: 12.9,
      longitude: 77.6,
    });
    assert.deepEqual(
      normalizeLocation({ location: { latitude: 12.9, longitude: 77.6 } }),
      { latitude: 12.9, longitude: 77.6 }
    );
    assert.equal(normalizeLocation({ latitude: 200, longitude: 77.6 }), null);
    assert.equal(normalizeLocation({ latitude: 'nope', longitude: 77.6 }), null);
    assert.equal(normalizeLocation(null), null);
  });

  test('distance falls back to pincode, then city, then a labelled default', () => {
    const coordinates = estimateDistanceKm({
      pickup: { latitude: 12.9716, longitude: 77.5946 },
      drop: { latitude: 12.9352, longitude: 77.6245 },
    });
    assert.equal(coordinates.basis, 'coordinates');
    assert.ok(coordinates.km > 0);

    assert.deepEqual(
      estimateDistanceKm({
        pickup: { city: 'Bengaluru', pincode: '560001' },
        drop: { city: 'Bengaluru', pincode: '560001' },
      }),
      { km: 2.5, basis: 'pincode' }
    );
    assert.deepEqual(
      estimateDistanceKm({
        pickup: { city: 'Bengaluru', pincode: '560001' },
        drop: { city: 'bengaluru', pincode: '560095' },
      }),
      { km: 6, basis: 'city' }
    );
    assert.deepEqual(
      estimateDistanceKm({
        pickup: { city: 'Bengaluru', pincode: '560001' },
        drop: { city: 'Ludhiana', pincode: '141002' },
      }),
      { km: 12, basis: 'default' }
    );
  });
});

describe('Delivery intelligence: prep and transit time', () => {
  test('prep time grows with units and respects a restaurant override', () => {
    const one = estimatePrepMinutes({ items: [{ quantity: 1 }] });
    const five = estimatePrepMinutes({ items: [{ quantity: 5 }] });
    assert.ok(five > one);
    assert.equal(estimatePrepMinutes({ items: [{ quantity: 1 }] }, { prepTimeMinutes: 20 }), 20);
    assert.ok(estimatePrepMinutes({ items: [{ quantity: 40 }] }) <= 45);
  });

  test('transit time depends on vehicle speed and never goes below the floor', () => {
    const bicycle = estimateTransitMinutes(8, 'Bicycle');
    const motorcycle = estimateTransitMinutes(8, 'Motorcycle');
    assert.ok(bicycle > motorcycle, 'bicycle should take longer than a motorcycle');
    assert.equal(estimateTransitMinutes(0, 'Motorcycle'), 6);
    assert.ok(estimateTransitMinutes(500, 'Motorcycle') <= 90);
  });
});

describe('Delivery intelligence: ETA estimation', () => {
  const restaurant = {
    id: 'rest_intel',
    address: { street: 'Kitchen', city: 'Bengaluru', pincode: '560001' },
    location: { latitude: 12.9716, longitude: 77.5946 },
  };

  test('the estimate tightens as the order progresses', () => {
    const statuses = ['Placed', 'Accepted', 'Preparing', 'Ready for Pickup', 'Picked Up', 'Out for Delivery'];
    const remaining = statuses.map(
      (status) => buildDeliveryEstimate({ order: makeOrder({ status }), restaurant, now: NOW }).remainingMinutes
    );

    for (let index = 1; index < remaining.length; index += 1) {
      assert.ok(
        remaining[index] <= remaining[index - 1],
        `remaining time should not grow from ${statuses[index - 1]} to ${statuses[index]}`
      );
    }
  });

  test('a stored promise keeps the promised time stable and drives delay detection', () => {
    const promise = buildDeliveryPromise(makeOrder(), restaurant, NOW);
    assert.equal(promise.distanceBasis, 'coordinates');

    const late = buildDeliveryEstimate({
      order: makeOrder({ status: 'Out for Delivery', deliveryPromise: promise }),
      restaurant,
      now: new Date(new Date(promise.promisedAt).getTime() + 10 * 60000),
    });
    assert.equal(late.promisedAt, promise.promisedAt);
    assert.equal(late.delayed, true);
    assert.ok(late.delayMinutes >= 10);

    const onTime = buildDeliveryEstimate({
      order: makeOrder({ status: 'Preparing', deliveryPromise: promise }),
      restaurant,
      now: NOW,
    });
    assert.equal(onTime.delayed, false);
    assert.equal(onTime.delayMinutes, 0);
  });

  test('delivered orders stop counting down and are never delayed', () => {
    const delivered = buildDeliveryEstimate({
      order: makeOrder({ status: 'Delivered' }),
      restaurant,
      now: new Date('2027-01-01T00:00:00.000Z'),
    });
    assert.equal(delivered.remainingMinutes, 0);
    assert.equal(delivered.delayed, false);
    assert.equal(delivered.etaAt, '2026-12-02T11:40:00.000Z');
  });
});

describe('Delivery intelligence: tracking timeline', () => {
  test('marks past stages complete, the current stage active and later stages upcoming', () => {
    const timeline = buildTrackingTimeline(
      makeOrder({
        status: 'Preparing',
        statusHistory: [
          { status: 'Placed', at: '2026-12-02T11:40:00.000Z' },
          { status: 'Accepted', at: '2026-12-02T11:42:00.000Z' },
          { status: 'Preparing', at: '2026-12-02T11:44:00.000Z' },
        ],
      })
    );

    assert.equal(timeline.find((stage) => stage.key === 'Placed').state, 'completed');
    assert.equal(timeline.find((stage) => stage.key === 'Accepted').state, 'completed');
    assert.equal(timeline.find((stage) => stage.key === 'Preparing').state, 'current');
    assert.equal(timeline.find((stage) => stage.key === 'Delivered').state, 'upcoming');
    assert.equal(timeline.find((stage) => stage.key === 'Accepted').at, '2026-12-02T11:42:00.000Z');
  });

  test('a cancelled order keeps its reached stages and does not highlight a future stage', () => {
    const timeline = buildTrackingTimeline(
      makeOrder({
        status: 'Cancelled',
        statusHistory: [
          { status: 'Placed', at: '2026-12-02T11:40:00.000Z' },
          { status: 'Accepted', at: '2026-12-02T11:42:00.000Z' },
        ],
      })
    );
    assert.equal(timeline.some((stage) => stage.state === 'current'), false);
    assert.equal(timeline.find((stage) => stage.key === 'Accepted').state, 'completed');
    assert.equal(timeline.find((stage) => stage.key === 'Preparing').state, 'upcoming');
  });
});

describe('Delivery intelligence: dispatch ranking', () => {
  const restaurant = {
    id: 'rest_rank',
    location: { latitude: 12.9716, longitude: 77.5946 },
  };

  test('ready orders rank above accepted orders, and proximity breaks ties', () => {
    const partner = {
      isAvailable: true,
      currentLocation: { latitude: 12.97, longitude: 77.59 },
      locationUpdatedAt: NOW.toISOString(),
      totalDeliveries: 10,
    };
    const orders = [
      makeOrder({ id: 'ord_accepted', restaurantId: 'rest_rank', status: 'Accepted' }),
      makeOrder({ id: 'ord_ready', restaurantId: 'rest_rank', status: 'Ready for Pickup' }),
    ];
    const ranked = rankAvailableOrders(partner, orders, { rest_rank: restaurant }, NOW);
    assert.equal(ranked[0].id, 'ord_ready');
    assert.equal(ranked[0].priorityRank, 1);
    assert.ok(ranked[0].pickupDistanceKm !== null);
  });

  test('without shared coordinates the pool still ranks but reports no fake distance', () => {
    const ranked = rankAvailableOrders(
      { isAvailable: true },
      [makeOrder({ id: 'ord_ready', restaurantId: 'rest_rank', status: 'Ready for Pickup' })],
      { rest_rank: restaurant },
      NOW
    );
    assert.equal(ranked[0].pickupDistanceKm, null);
    assert.equal(ranked[0].pickupEtaMinutes, null);
  });

  test('offline and busy couriers are ineligible; fresh location lifts the score', () => {
    const restaurant = { location: { latitude: 12.9716, longitude: 77.5946 } };
    const order = makeOrder();

    assert.equal(
      scorePartnerForOrder({ isAvailable: false, totalDeliveries: 10 }, restaurant, order, NOW).eligible,
      false
    );
    assert.equal(
      scorePartnerForOrder(
        { isAvailable: true, activeOrderId: 'ord_other', totalDeliveries: 10 },
        restaurant,
        order,
        NOW
      ).eligible,
      false
    );

    const fresh = scorePartnerForOrder(
      {
        isAvailable: true,
        totalDeliveries: 20,
        rating: 4.8,
        currentLocation: { latitude: 12.97, longitude: 77.59 },
        locationUpdatedAt: NOW.toISOString(),
      },
      restaurant,
      order,
      NOW
    );
    const stale = scorePartnerForOrder(
      {
        isAvailable: true,
        totalDeliveries: 20,
        rating: 4.8,
        currentLocation: { latitude: 12.97, longitude: 77.59 },
        locationUpdatedAt: '2026-12-01T00:00:00.000Z',
      },
      restaurant,
      order,
      NOW
    );
    assert.ok(fresh.score > stale.score);
  });
});
