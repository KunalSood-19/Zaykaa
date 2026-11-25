#!/usr/bin/env node
/**
 * Zaykaa Data Integrity Audit
 *
 * Read-only audit of the JSON collections. It never mutates data. It reports
 * broken cross-collection references (hard errors) and demo restaurants that
 * intentionally have no owner (warnings), so they are visible instead of
 * silently broken.
 *
 * Usage:
 *   node scripts/audit-data-integrity.js
 *   npm run audit:data
 *
 * Exit codes:
 *   0 - no hard integrity errors (warnings may still be printed)
 *   1 - at least one hard integrity error
 */

import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '../data');

const errors = [];
const warnings = [];

function error(message) {
  errors.push(message);
}

function warn(message) {
  warnings.push(message);
}

async function readCollection(name) {
  const filePath = path.join(DATA_DIR, `${name}.json`);
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      error(`Collection '${name}.json' must contain a JSON array`);
      return [];
    }
    return parsed;
  } catch (err) {
    error(`Unable to read '${name}.json': ${err.message}`);
    return [];
  }
}

const collections = [
  'users',
  'customers',
  'restaurants',
  'menus',
  'orders',
  'delivery_partners',
];

const data = {};
for (const name of collections) {
  data[name] = await readCollection(name);
}

const indexById = (rows) => new Map(rows.map((row) => [row.id, row]));

const usersById = indexById(data.users);
const restaurantsById = indexById(data.restaurants);
const menusById = indexById(data.menus);
const partnersById = indexById(data.delivery_partners);

// --- 1. Restaurant <-> owner user linkage ---------------------------------
for (const restaurant of data.restaurants) {
  if (!restaurant.ownerId) {
    warn(
      `restaurant '${restaurant.id}' (${restaurant.name || 'unnamed'}) has no ownerId; ` +
        'treated as an unmanaged demo restaurant (read-only, cannot be operated)'
    );
    if (restaurant.unmanaged !== true) {
      warn(
        `restaurant '${restaurant.id}' is ownerless but is not marked with "unmanaged": true`
      );
    }
    continue;
  }

  const owner = usersById.get(restaurant.ownerId);
  if (!owner) {
    error(
      `restaurant '${restaurant.id}' references missing owner user '${restaurant.ownerId}'`
    );
    continue;
  }
  if (owner.role !== 'restaurant') {
    error(
      `restaurant '${restaurant.id}' owner '${owner.id}' has role '${owner.role}', expected 'restaurant'`
    );
  }
  if (owner.restaurantId !== restaurant.id) {
    error(
      `restaurant '${restaurant.id}' owner '${owner.id}' has restaurantId '${owner.restaurantId}', ` +
        `expected '${restaurant.id}'`
    );
  }
}

// --- 2. User -> restaurant / partner back-references ----------------------
for (const user of data.users) {
  if (user.restaurantId) {
    const restaurant = restaurantsById.get(user.restaurantId);
    if (!restaurant) {
      error(
        `user '${user.id}' references missing restaurant '${user.restaurantId}'`
      );
    } else if (restaurant.ownerId && restaurant.ownerId !== user.id) {
      error(
        `user '${user.id}' points at restaurant '${restaurant.id}', but that restaurant is owned by '${restaurant.ownerId}'`
      );
    }
  }

  if (user.partnerId) {
    const partner = partnersById.get(user.partnerId);
    if (!partner) {
      error(`user '${user.id}' references missing delivery partner '${user.partnerId}'`);
    } else if (partner.userId !== user.id) {
      error(
        `user '${user.id}' points at partner '${partner.id}', but that partner belongs to '${partner.userId}'`
      );
    }
  }
}

// --- 3. Delivery partner -> user linkage ----------------------------------
for (const partner of data.delivery_partners) {
  const user = usersById.get(partner.userId);
  if (!user) {
    error(
      `delivery partner '${partner.id}' references missing user '${partner.userId}'`
    );
    continue;
  }
  if (user.role !== 'delivery') {
    error(
      `delivery partner '${partner.id}' user '${user.id}' has role '${user.role}', expected 'delivery'`
    );
  }
  if (user.partnerId !== partner.id) {
    error(
      `delivery partner '${partner.id}' user '${user.id}' has partnerId '${user.partnerId}', ` +
        `expected '${partner.id}'`
    );
  }
}

// --- 4. Menu -> restaurant linkage ----------------------------------------
for (const item of data.menus) {
  if (!restaurantsById.has(item.restaurantId)) {
    error(
      `menu item '${item.id}' references missing restaurant '${item.restaurantId}'`
    );
  }
}

// --- 5. Orders: restaurant, partner, menu item linkage --------------------
for (const order of data.orders) {
  if (!restaurantsById.has(order.restaurantId)) {
    error(
      `order '${order.id}' references missing restaurant '${order.restaurantId}'`
    );
  }

  if (order.deliveryPartnerId) {
    if (!partnersById.has(order.deliveryPartnerId)) {
      error(
        `order '${order.id}' is assigned to missing delivery partner '${order.deliveryPartnerId}'`
      );
    }
  }

  for (const orderItem of order.items || []) {
    const itemId = orderItem.itemId || orderItem.id;
    if (!itemId) {
      warn(`order '${order.id}' contains an item without itemId`);
      continue;
    }
    const menuItem = menusById.get(itemId);
    if (!menuItem) {
      warn(`order '${order.id}' references menu item '${itemId}' that no longer exists`);
    } else if (menuItem.restaurantId !== order.restaurantId) {
      warn(
        `order '${order.id}' item '${itemId}' belongs to restaurant '${menuItem.restaurantId}', ` +
          `not '${order.restaurantId}'`
      );
    }
  }
}

// --- 6. Orphaned partner assignments in order flow ------------------------
for (const partner of data.delivery_partners) {
  if (partner.activeOrderId) {
    const order = data.orders.find((o) => o.id === partner.activeOrderId);
    if (!order) {
      error(
        `delivery partner '${partner.id}' points at missing active order '${partner.activeOrderId}'`
      );
    } else if (order.deliveryPartnerId !== partner.id) {
      error(
        `delivery partner '${partner.id}' active order '${order.id}' is assigned to '${order.deliveryPartnerId}'`
      );
    }
  }
}

// --- Report ----------------------------------------------------------------
const counts = collections
  .map((name) => `${name}=${data[name].length}`)
  .join(', ');

console.log('Zaykaa data integrity audit');
console.log(`Collections: ${counts}`);

if (warnings.length > 0) {
  console.log(`\nWarnings (${warnings.length}):`);
  for (const message of warnings) console.log(`  - ${message}`);
}

if (errors.length > 0) {
  console.log(`\nErrors (${errors.length}):`);
  for (const message of errors) console.log(`  - ${message}`);
  console.log('\nResult: FAILED');
  process.exit(1);
}

console.log('\nResult: PASSED (no hard integrity errors)');
