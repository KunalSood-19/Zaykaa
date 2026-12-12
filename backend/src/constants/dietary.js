/**
 * @file dietary.js
 * @description Canonical food classification taxonomy shared by menus, restaurants and discovery filters.
 */

export const DIETARY_TYPES = Object.freeze({
  VEG: 'veg',
  NON_VEG: 'nonveg',
  EGG: 'egg',
  VEGAN: 'vegan',
  JAIN: 'jain',
});

export const ALL_DIETARY_TYPES = Object.freeze(Object.values(DIETARY_TYPES));

export const DIETARY_LABELS = Object.freeze({
  veg: 'Vegetarian',
  nonveg: 'Non-Vegetarian',
  egg: 'Eggetarian',
  vegan: 'Vegan',
  jain: 'Jain',
});

/** Types that count as vegetarian for the simple Veg/Non-Veg toggle. */
const VEGETARIAN_TYPES = new Set([
  DIETARY_TYPES.VEG,
  DIETARY_TYPES.VEGAN,
  DIETARY_TYPES.JAIN,
]);

const ALIASES = Object.freeze({
  veg: DIETARY_TYPES.VEG,
  vegetarian: DIETARY_TYPES.VEG,
  'pure-veg': DIETARY_TYPES.VEG,
  pureveg: DIETARY_TYPES.VEG,
  nonveg: DIETARY_TYPES.NON_VEG,
  'non-veg': DIETARY_TYPES.NON_VEG,
  non_veg: DIETARY_TYPES.NON_VEG,
  'non-vegetarian': DIETARY_TYPES.NON_VEG,
  nonvegetarian: DIETARY_TYPES.NON_VEG,
  egg: DIETARY_TYPES.EGG,
  eggitarian: DIETARY_TYPES.EGG,
  eggetarian: DIETARY_TYPES.EGG,
  vegan: DIETARY_TYPES.VEGAN,
  jain: DIETARY_TYPES.JAIN,
});

/**
 * Normalises user input into a canonical dietary type.
 *
 * @param {unknown} value
 * @returns {string|null} canonical type, or null when the value is unknown.
 */
export function normalizeDietaryType(value) {
  if (typeof value !== 'string') return null;
  return ALIASES[value.trim().toLowerCase()] ?? null;
}

/**
 * @param {unknown} value
 * @returns {boolean}
 */
export function isValidDietaryType(value) {
  return normalizeDietaryType(value) !== null;
}

/**
 * Derives the legacy boolean `isVeg` flag from a dietary type.
 *
 * @param {string|null} dietaryType
 * @returns {boolean}
 */
export function isVegDietaryType(dietaryType) {
  return VEGETARIAN_TYPES.has(dietaryType);
}

/**
 * Resolves the canonical type from either a dietaryType field or the legacy
 * isVeg boolean. Defaults to non-vegetarian when nothing is supplied, matching
 * the original menu default.
 *
 * @param {{ dietaryType?: unknown, isVeg?: unknown }} data
 * @returns {string}
 */
export function resolveDietaryType(data = {}) {
  const explicit = normalizeDietaryType(data.dietaryType);
  if (explicit) return explicit;
  if (typeof data.isVeg === 'boolean') {
    return data.isVeg ? DIETARY_TYPES.VEG : DIETARY_TYPES.NON_VEG;
  }
  return DIETARY_TYPES.NON_VEG;
}

/**
 * Whether a dish of `itemType` satisfies a discovery filter.
 *
 * - `all`/undefined matches everything.
 * - `veg` matches vegetarian, vegan and Jain dishes.
 * - `nonveg`, `egg`, `vegan`, `jain` match exactly.
 *
 * @param {string|null|undefined} itemType
 * @param {string|null|undefined} filter
 * @returns {boolean}
 */
export function matchesDietaryFilter(itemType, filter) {
  const normalizedFilter = normalizeDietaryType(filter);
  if (!normalizedFilter) return true;
  const normalizedItem = normalizeDietaryType(itemType);
  if (!normalizedItem) return false;
  if (normalizedFilter === DIETARY_TYPES.VEG) return isVegDietaryType(normalizedItem);
  return normalizedItem === normalizedFilter;
}

/**
 * Lists dietary types a restaurant can advertise (e.g. pure veg, Jain friendly).
 *
 * @param {unknown} tags
 * @returns {Array<string>}
 */
export function normalizeDietaryTags(tags) {
  if (!Array.isArray(tags)) return [];
  const unique = new Set();
  for (const tag of tags) {
    const normalized = normalizeDietaryType(tag);
    if (normalized) unique.add(normalized);
  }
  return [...unique];
}

// End of dietary.js
