import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { JsonStore } from './support/jsonStore.js';
import { MenuRepository } from '../src/modules/menus/menu.repository.js';
import { MenuService } from '../src/modules/menus/menu.service.js';
import { RestaurantService } from '../src/modules/restaurants/restaurant.service.js';
import {
  DIETARY_TYPES,
  isVegDietaryType,
  matchesDietaryFilter,
  normalizeDietaryTags,
  normalizeDietaryType,
  resolveDietaryType,
} from '../src/constants/dietary.js';

const restaurantRepository = {
  findById: async (id) =>
    id === 'rst_test' ? { id: 'rst_test', ownerId: 'owner_test' } : null,
};

describe('Dietary classification', () => {
  test('normalizes aliases to canonical types', () => {
    assert.equal(normalizeDietaryType('Vegetarian'), DIETARY_TYPES.VEG);
    assert.equal(normalizeDietaryType('non-veg'), DIETARY_TYPES.NON_VEG);
    assert.equal(normalizeDietaryType('EGGITARIAN'), DIETARY_TYPES.EGG);
    assert.equal(normalizeDietaryType('Vegan'), DIETARY_TYPES.VEGAN);
    assert.equal(normalizeDietaryType('jain'), DIETARY_TYPES.JAIN);
    assert.equal(normalizeDietaryType('pizza'), null);
    assert.equal(normalizeDietaryType(undefined), null);
  });

  test('derives the legacy isVeg flag from the canonical type', () => {
    assert.equal(isVegDietaryType(DIETARY_TYPES.VEG), true);
    assert.equal(isVegDietaryType(DIETARY_TYPES.VEGAN), true);
    assert.equal(isVegDietaryType(DIETARY_TYPES.JAIN), true);
    assert.equal(isVegDietaryType(DIETARY_TYPES.EGG), false);
    assert.equal(isVegDietaryType(DIETARY_TYPES.NON_VEG), false);
  });

  test('resolves from dietaryType first, then the legacy boolean', () => {
    assert.equal(resolveDietaryType({ dietaryType: 'vegan', isVeg: false }), 'vegan');
    assert.equal(resolveDietaryType({ isVeg: true }), 'veg');
    assert.equal(resolveDietaryType({ isVeg: false }), 'nonveg');
    assert.equal(resolveDietaryType({}), 'nonveg');
  });

  test('veg filter includes vegetarian, vegan and Jain but not egg or meat', () => {
    assert.equal(matchesDietaryFilter('veg', 'veg'), true);
    assert.equal(matchesDietaryFilter('vegan', 'veg'), true);
    assert.equal(matchesDietaryFilter('jain', 'veg'), true);
    assert.equal(matchesDietaryFilter('egg', 'veg'), false);
    assert.equal(matchesDietaryFilter('nonveg', 'veg'), false);
    assert.equal(matchesDietaryFilter('egg', 'egg'), true);
    assert.equal(matchesDietaryFilter('veg', 'all'), true);
    assert.equal(matchesDietaryFilter('veg', undefined), true);
  });

  test('normalizes and de-duplicates restaurant dietary tags', () => {
    assert.deepEqual(normalizeDietaryTags(['Vegan', 'vegan', 'jain', 'bogus']), ['vegan', 'jain']);
    assert.deepEqual(normalizeDietaryTags('veg'), []);
  });
});

describe('Menu dietary persistence and filtering', () => {
  let menuService;

  beforeEach(async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'zaykaa-dietary-'));
    const store = new JsonStore(dir);
    menuService = new MenuService(new MenuRepository(store), restaurantRepository);
  });

  const baseDish = {
    name: 'Test Dish',
    category: 'Main Course',
    price: 19900,
  };

  test('creates a dish with a canonical dietary type and matching isVeg', async () => {
    const vegan = await menuService.addMenuItem('rst_test', 'owner_test', {
      ...baseDish,
      name: 'Vegan Bowl',
      dietaryType: 'Vegan',
    });
    assert.equal(vegan.dietaryType, 'vegan');
    assert.equal(vegan.isVeg, true);

    const chicken = await menuService.addMenuItem('rst_test', 'owner_test', {
      ...baseDish,
      name: 'Chicken Curry',
      dietaryType: 'non-veg',
    });
    assert.equal(chicken.dietaryType, 'nonveg');
    assert.equal(chicken.isVeg, false);
  });

  test('keeps isVeg and dietaryType in sync when editing', async () => {
    const created = await menuService.addMenuItem('rst_test', 'owner_test', {
      ...baseDish,
      name: 'Paneer Tikka',
      dietaryType: 'veg',
    });

    const toEgg = await menuService.updateMenuItem('rst_test', created.id, 'owner_test', {
      dietaryType: 'egg',
    });
    assert.equal(toEgg.dietaryType, 'egg');
    assert.equal(toEgg.isVeg, false);

    const backToVeg = await menuService.updateMenuItem('rst_test', created.id, 'owner_test', {
      isVeg: true,
    });
    assert.equal(backToVeg.dietaryType, 'veg');
    assert.equal(backToVeg.isVeg, true);
  });

  test('filters dishes by dietary type', async () => {
    await menuService.addMenuItem('rst_test', 'owner_test', { ...baseDish, name: 'Veg Curry', dietaryType: 'veg' });
    await menuService.addMenuItem('rst_test', 'owner_test', { ...baseDish, name: 'Vegan Dal', dietaryType: 'vegan' });
    await menuService.addMenuItem('rst_test', 'owner_test', { ...baseDish, name: 'Egg Curry', dietaryType: 'egg' });
    await menuService.addMenuItem('rst_test', 'owner_test', { ...baseDish, name: 'Chicken', dietaryType: 'nonveg' });

    const vegOnly = await menuService.getMenuItems('rst_test', { dietaryType: 'veg' });
    assert.deepEqual(vegOnly.map((i) => i.name).sort(), ['Veg Curry', 'Vegan Dal']);

    const eggs = await menuService.getMenuItems('rst_test', { dietaryType: 'egg' });
    assert.deepEqual(eggs.map((i) => i.name), ['Egg Curry']);

    const all = await menuService.getMenuItems('rst_test', {});
    assert.equal(all.length, 4);
  });

  test('rejects an unsupported dietary type', async () => {
    await assert.rejects(
      () =>
        menuService.addMenuItem('rst_test', 'owner_test', {
          ...baseDish,
          name: 'Mystery Dish',
          dietaryType: 'seafood',
        }),
      (err) => err.code === 'VALIDATION_ERROR'
    );
  });
});

describe('Restaurant dietary discovery filters', () => {
  const rows = [
    { id: 'a', name: 'Pure Veg Place', isVegOnly: true, dietaryTags: ['veg'], rating: 4.6 },
    { id: 'b', name: 'Vegan Kitchen', isVegOnly: false, dietaryTags: ['vegan'], rating: 4.2 },
    { id: 'c', name: 'Chicken Hub', isVegOnly: false, dietaryTags: ['nonveg'], rating: 3.4 },
    { id: 'd', name: 'Jain Bhojanalaya', isVegOnly: true, dietaryTags: ['veg', 'jain'], rating: 4.8 },
  ];
  const service = new RestaurantService({
    findAll: async (predicate) => (predicate ? rows.filter(predicate) : rows),
  });

  test('filters vegetarian-friendly restaurants', async () => {
    const { restaurants } = await service.listRestaurants({ dietary: 'veg' });
    assert.deepEqual(restaurants.map((r) => r.id).sort(), ['a', 'b', 'd']);
  });

  test('filters non-vegetarian restaurants', async () => {
    const { restaurants } = await service.listRestaurants({ dietary: 'nonveg' });
    assert.deepEqual(restaurants.map((r) => r.id), ['c']);
  });

  test('combines a dietary filter with a minimum rating', async () => {
    const { restaurants } = await service.listRestaurants({ dietary: 'veg', minRating: 4.5 });
    assert.deepEqual(restaurants.map((r) => r.id).sort(), ['a', 'd']);
  });

  test('keeps the legacy pure-veg toggle working', async () => {
    const { restaurants } = await service.listRestaurants({ isVeg: 'true' });
    assert.deepEqual(restaurants.map((r) => r.id).sort(), ['a', 'd']);
  });
});

// Test Suite: Checks vegetarian/vegan dietary classification and menu filtering.
