/**
 * @file restaurant.service.js
 * @description Business service for restaurant registration, operating hours, and profile updates.
 */
import defaultRestaurantRepository from './restaurant.repository.js';
import defaultAuthRepository, { AuthRepository } from '../auth/auth.repository.js';
import { generateId } from '../../utils/mongoStore.js';
import {
  validateRestaurantCreate,
  validateRestaurantUpdate,
} from './restaurant.validation.js';
import {
  matchesDietaryFilter,
  normalizeDietaryTags,
} from '../../constants/dietary.js';

export class RestaurantService {
  /**
   * @param {import('./restaurant.repository.js').RestaurantRepository} [repository]
   * @param {import('../auth/auth.repository.js').AuthRepository} [authRepository]
   */
  constructor(repository = defaultRestaurantRepository, authRepository = null) {
    this.repository = repository;
    this.authRepository =
      authRepository ||
      (repository?.store ? new AuthRepository(repository.store) : defaultAuthRepository);
  }

  /**
   * Creates a restaurant profile for an authenticated owner.
   * Enforces that the user has role 'restaurant' and does not already own a restaurant.
   * @param {string} ownerId
   * @param {object} data
   * @returns {Promise<object>}
   */
  async createRestaurant(ownerId, data) {
    if (!ownerId) {
      const err = new Error('Owner ID is required');
      err.statusCode = 401;
      err.code = 'UNAUTHORIZED';
      throw err;
    }

    // 1. Validation
    const validation = validateRestaurantCreate(data);
    if (!validation.valid) {
      const err = new Error(validation.errors[0]?.message || 'Validation error');
      err.statusCode = 400;
      err.code = 'VALIDATION_ERROR';
      err.details = validation.errors;
      throw err;
    }

    // 2. Coordinated atomic execution if shared JsonStore with _serializeMulti
    const store = this.repository?.store;
    const canCoordinateAtomically =
      store &&
      this.authRepository?.store === store &&
      typeof store._serializeMulti === 'function';

    if (canCoordinateAtomically) {
      return this._createRestaurantAtomically(ownerId, data);
    }

    // 3. Fallback path for external / injected repositories
    if (this.authRepository && typeof this.authRepository.findById === 'function') {
      const user = await this.authRepository.findById(ownerId);
      if (!user) {
        const err = new Error('User account not found');
        err.statusCode = 404;
        err.code = 'NOT_FOUND';
        throw err;
      }
      if (user.role !== 'restaurant') {
        const err = new Error('Forbidden: User does not have restaurant role');
        err.statusCode = 403;
        err.code = 'FORBIDDEN';
        throw err;
      }
    }

    const existing = await this.repository.findByOwnerId(ownerId);
    if (existing) {
      const err = new Error('Restaurant owner already has a registered restaurant');
      err.statusCode = 409;
      err.code = 'CONFLICT';
      throw err;
    }

    const created = await this.repository.createRestaurantWithUniqueOwner({
      ...data,
      ownerId,
    });

    if (this.authRepository && typeof this.authRepository.update === 'function') {
      try {
        const updated = await this.authRepository.update(ownerId, { restaurantId: created.id });
        if (!updated) {
          throw new Error('User account could not be updated with restaurant link');
        }
      } catch (linkErr) {
        let rollbackSucceeded = false;
        let rollbackErr = null;
        try {
          if (typeof this.repository.delete === 'function') {
            await this.repository.delete(created.id);
            rollbackSucceeded = true;
          }
        } catch (rbErr) {
          rollbackSucceeded = false;
          rollbackErr = rbErr;
        }

        if (!rollbackSucceeded) {
          const err = new Error(
            `Restaurant profile '${created.id}' was created, but user update failed (${linkErr.message}) and rollback also failed (${rollbackErr?.message || 'unknown error'})`
          );
          err.statusCode = 500;
          err.code = 'ROLLBACK_FAILED';
          err.rollbackSucceeded = false;
          err.restaurantId = created.id;
          err.cause = linkErr;
          throw err;
        }

        const err = new Error(
          `Restaurant profile creation rolled back after user update failure: ${linkErr.message}`
        );
        err.statusCode = linkErr.statusCode || 500;
        err.code = 'RESTAURANT_CREATION_FAILED';
        err.rollbackSucceeded = true;
        err.cause = linkErr;
        throw err;
      }
    }

    return created;
  }

  /**
   * Concurrency-safe atomic restaurant creation and user link update
   * protected by a multi-collection mutex over ['restaurants', 'users'].
   * @private
   * @param {string} ownerId
   * @param {object} data
   * @returns {Promise<object>}
   */
  async _createRestaurantAtomically(ownerId, data) {
    const store = this.repository.store;
    const restCol = this.repository.collection || 'restaurants';
    const usersCol = this.authRepository?.collection || 'users';

    return store._serializeMulti([restCol, usersCol], async () => {
      // 1. Read users and verify existence & role under lock
      const users = await store.readCollection(usersCol);
      const userIndex = users.findIndex((u) => u.id === ownerId);
      if (userIndex === -1) {
        const err = new Error('User account not found');
        err.statusCode = 404;
        err.code = 'NOT_FOUND';
        throw err;
      }

      const user = users[userIndex];
      if (user.role !== 'restaurant') {
        const err = new Error('Forbidden: User does not have restaurant role');
        err.statusCode = 403;
        err.code = 'FORBIDDEN';
        throw err;
      }

      // 2. Read restaurants and verify uniqueness under lock
      const restaurants = await store.readCollection(restCol);
      const existing = restaurants.find((r) => r.ownerId === ownerId);
      if (existing) {
        const err = new Error('Restaurant owner already has a registered restaurant');
        err.statusCode = 409;
        err.code = 'CONFLICT';
        throw err;
      }

      // 3. Construct records directly without calling repository methods that re-lock
      const now = new Date().toISOString();
      const restaurantId = generateId('rst');

      const newRestaurant = {
        id: restaurantId,
        ownerId,
        name: data.name.trim(),
        description: data.description ? data.description.trim() : '',
        cuisineTypes: data.cuisineTypes,
        address: data.address,
        location: data.location || null,
        phone: data.phone.trim(),
        imageUrl: data.imageUrl || '',
        isOpen: typeof data.isOpen === 'boolean' ? data.isOpen : true,
        isVegOnly: typeof data.isVegOnly === 'boolean' ? data.isVegOnly : false,
        dietaryTags: normalizeDietaryTags(data.dietaryTags),
        createdAt: now,
        updatedAt: now,
      };

      const updatedUser = {
        ...user,
        restaurantId,
        updatedAt: now,
      };

      const nextRestaurants = [...restaurants, newRestaurant];
      const nextUsers = [...users];
      nextUsers[userIndex] = updatedUser;

      // 4. Two-phase write: First write restaurant profile, then update user reference
      await store._writeAtomic(restCol, nextRestaurants);

      try {
        await store._writeAtomic(usersCol, nextUsers);
      } catch (userWriteErr) {
        // Rollback restaurants collection
        let rollbackSucceeded = false;
        let rollbackErr = null;
        try {
          await store._writeAtomic(restCol, restaurants);
          rollbackSucceeded = true;
        } catch (rbErr) {
          rollbackSucceeded = false;
          rollbackErr = rbErr;
        }

        if (!rollbackSucceeded) {
          const err = new Error(
            `Restaurant profile '${restaurantId}' created, but user update failed (${userWriteErr.message}) and rollback also failed (${rollbackErr?.message || 'unknown error'})`
          );
          err.statusCode = 500;
          err.code = 'ROLLBACK_FAILED';
          err.rollbackSucceeded = false;
          err.restaurantId = restaurantId;
          err.cause = userWriteErr;
          err.rollbackError = rollbackErr;
          throw err;
        }

        const err = new Error(
          `Restaurant profile creation rolled back after user update failure: ${userWriteErr.message}`
        );
        err.statusCode = userWriteErr.statusCode || 500;
        err.code = 'RESTAURANT_CREATION_FAILED';
        err.rollbackSucceeded = true;
        err.cause = userWriteErr;
        throw err;
      }

      return JSON.parse(JSON.stringify(newRestaurant));
    });
  }

  /**
   * Lists restaurants with optional search, cuisine, vegetarian, sorting, and pagination filters.
   * Supports both M2 (`cuisineTypes`) and M1 (`cuisines`, `isVeg`, `sortBy`, `page`, `limit`) schemas.
   * @param {object} [filters]
   * @returns {Promise<Array<object>>}
   */
  async getRestaurants(filters = {}) {
    const { restaurants } = await this.listRestaurants(filters);
    return restaurants;
  }

  /**
   * Customer-compatible discovery listing returning paginated items and metadata.
   * Preserves all records when page/limit are not provided.
   * @param {object} [filters]
   * @returns {Promise<{ restaurants: Array<object>, meta: { page: number, limit: number, total: number } }>}
   */
  async listRestaurants({ search, cuisine, isVeg, dietary, minRating, sortBy, page, limit } = {}) {
    const searchLower = typeof search === 'string' && search.trim() ? search.trim().toLowerCase() : null;
    const cuisineLower = typeof cuisine === 'string' && cuisine.trim() ? cuisine.trim().toLowerCase() : null;
    const filterVeg = isVeg === true || isVeg === 'true' || isVeg === '1';
    const dietaryFilter =
      typeof dietary === 'string' && dietary.trim() && dietary.trim().toLowerCase() !== 'all'
        ? dietary.trim().toLowerCase()
        : null;
    const parsedMinRating = Number(minRating);
    const hasMinRating = Number.isFinite(parsedMinRating) && parsedMinRating > 0;

    const filtered = await this.repository.findAll((restaurant) => {
      const tags = Array.isArray(restaurant.cuisineTypes)
        ? restaurant.cuisineTypes
        : Array.isArray(restaurant.cuisines)
        ? restaurant.cuisines
        : [];

      // Search filter matches name, description, or cuisine tags (case-insensitive substring)
      if (searchLower) {
        const nameMatch = restaurant.name?.toLowerCase().includes(searchLower);
        const descMatch = restaurant.description?.toLowerCase().includes(searchLower);
        const tagMatch = tags.some((c) => typeof c === 'string' && c.toLowerCase().includes(searchLower));
        if (!nameMatch && !descMatch && !tagMatch) {
          return false;
        }
      }

      // Cuisine filter matches any element in cuisineTypes or cuisines
      if (cuisineLower && cuisineLower !== 'all') {
        const hasCuisine = tags.some(
          (c) =>
            typeof c === 'string' &&
            (c.toLowerCase() === cuisineLower || c.toLowerCase().includes(cuisineLower))
        );
        if (!hasCuisine) {
          return false;
        }
      }

      // Vegetarian filter (if requested)
      if (filterVeg && !restaurant.isVegOnly) {
        return false;
      }

      // Dietary classification filter (veg, nonveg, egg, vegan, jain)
      if (dietaryFilter) {
        const restaurantTags = Array.isArray(restaurant.dietaryTags) ? restaurant.dietaryTags : [];
        if (dietaryFilter === 'nonveg') {
          if (restaurant.isVegOnly) return false;
          // Restaurants that publish tags must explicitly serve non-veg.
          if (restaurantTags.length > 0 && !restaurantTags.includes('nonveg')) return false;
        } else if (dietaryFilter === 'veg') {
          const servesVeg =
            restaurant.isVegOnly ||
            restaurantTags.some((tag) => matchesDietaryFilter(tag, 'veg'));
          if (!servesVeg) return false;
        } else if (!restaurantTags.some((tag) => matchesDietaryFilter(tag, dietaryFilter))) {
          return false;
        }
      }

      // Minimum rating filter (restaurants without a rating are excluded)
      if (hasMinRating && (Number(restaurant.rating) || 0) < parsedMinRating) {
        return false;
      }

      return true;
    });

    if (sortBy) {
      filtered.sort((a, b) => {
        if (sortBy === 'deliveryTime') {
          return (a.deliveryTimeMinutes || 30) - (b.deliveryTimeMinutes || 30);
        }
        if (sortBy === 'costForTwo') {
          return (a.costForTwo || 0) - (b.costForTwo || 0);
        }
        // 'rating' or default sortBy
        return (b.rating || 0) - (a.rating || 0);
      });
    }

    const total = filtered.length;
    const hasPagination = page !== undefined || limit !== undefined;
    const parsedPage = Math.max(1, parseInt(page, 10) || 1);
    const parsedLimit = hasPagination
      ? Math.max(1, Math.min(100, parseInt(limit, 10) || 10))
      : Math.max(total, 10);

    const items = hasPagination
      ? filtered.slice((parsedPage - 1) * parsedLimit, (parsedPage - 1) * parsedLimit + parsedLimit)
      : filtered;

    return {
      restaurants: items,
      meta: {
        page: parsedPage,
        limit: parsedLimit,
        total,
      },
    };
  }

  /**
   * Gets a restaurant by its unique ID.
   * @param {string} id
   * @returns {Promise<object>}
   */
  async getRestaurantById(id) {
    if (!id || typeof id !== 'string') {
      const err = new Error('Restaurant ID is required');
      err.statusCode = 400;
      err.code = 'VALIDATION_ERROR';
      throw err;
    }

    const restaurant = await this.repository.findById(id);
    if (!restaurant) {
      const err = new Error(`Restaurant with ID '${id}' not found`);
      err.statusCode = 404;
      err.code = 'NOT_FOUND';
      throw err;
    }

    return restaurant;
  }

  /**
   * Gets the authenticated owner's restaurant profile.
   * @param {string} ownerId
   * @returns {Promise<object>}
   */
  async getMyRestaurant(ownerId) {
    if (!ownerId) {
      const err = new Error('Owner ID is required');
      err.statusCode = 401;
      err.code = 'UNAUTHORIZED';
      throw err;
    }

    const restaurant = await this.repository.findByOwnerId(ownerId);
    if (!restaurant) {
      const err = new Error('No restaurant profile found for current user');
      err.statusCode = 404;
      err.code = 'NOT_FOUND';
      throw err;
    }

    return restaurant;
  }

  /**
   * Updates an existing restaurant profile.
   * Enforces that the caller is the restaurant's owner.
   * @param {string} id
   * @param {string} ownerId
   * @param {object} updateData
   * @returns {Promise<object>}
   */
  async updateRestaurant(id, ownerId, updateData) {
    if (!id) {
      const err = new Error('Restaurant ID is required');
      err.statusCode = 400;
      err.code = 'VALIDATION_ERROR';
      throw err;
    }

    // 1. Validate update payload
    const validation = validateRestaurantUpdate(updateData);
    if (!validation.valid) {
      const err = new Error(validation.errors[0]?.message || 'Validation error');
      err.statusCode = 400;
      err.code = 'VALIDATION_ERROR';
      err.details = validation.errors;
      throw err;
    }

    // 2. Fetch existing restaurant
    const existing = await this.repository.findById(id);
    if (!existing) {
      const err = new Error(`Restaurant with ID '${id}' not found`);
      err.statusCode = 404;
      err.code = 'NOT_FOUND';
      throw err;
    }

    // 3. Ownership verification
    if (existing.ownerId !== ownerId) {
      const err = new Error('Forbidden: You are not authorized to update this restaurant');
      err.statusCode = 403;
      err.code = 'FORBIDDEN';
      throw err;
    }

    // 4. Sanitize updates to guarantee protected fields remain untouched
    // eslint-disable-next-line no-unused-vars
    const { id: _id, ownerId: _ownerId, createdAt: _createdAt, updatedAt: _updatedAt, ...safeUpdates } = updateData;

    // Deep merge address if provided
    if (safeUpdates.address && typeof safeUpdates.address === 'object' && !Array.isArray(safeUpdates.address)) {
      safeUpdates.address = {
        ...existing.address,
        ...safeUpdates.address,
      };
    }

    // Normalize dietary classification updates
    if ('dietaryTags' in safeUpdates) {
      safeUpdates.dietaryTags = normalizeDietaryTags(safeUpdates.dietaryTags);
    }
    const nextVegOnly =
      'isVegOnly' in safeUpdates ? safeUpdates.isVegOnly : existing.isVegOnly;
    if (nextVegOnly === true) {
      const tags = safeUpdates.dietaryTags ?? normalizeDietaryTags(existing.dietaryTags);
      safeUpdates.dietaryTags = [...new Set([...tags, 'veg'])];
    }

    return this.repository.update(id, {
      ...safeUpdates,
      ownerId: existing.ownerId,
    });
  }

  /**
   * Updates the authenticated owner's own restaurant profile.
   * Resolves the restaurant by owner link so clients never need to know the ID.
   * @param {string} ownerId
   * @param {object} updateData
   * @returns {Promise<object>}
   */
  async updateMyRestaurant(ownerId, updateData) {
    if (!ownerId) {
      const err = new Error('Owner ID is required');
      err.statusCode = 401;
      err.code = 'UNAUTHORIZED';
      throw err;
    }

    const existing = await this.repository.findByOwnerId(ownerId);
    if (!existing) {
      const err = new Error('No restaurant profile found for current user');
      err.statusCode = 404;
      err.code = 'NOT_FOUND';
      throw err;
    }

    return this.updateRestaurant(existing.id, ownerId, updateData);
  }

  /**
   * Deletes a restaurant profile.
   * Enforces that the caller is the restaurant's owner.
   * @param {string} id
   * @param {string} ownerId
   * @returns {Promise<boolean>}
   */
  async deleteRestaurant(id, ownerId) {
    if (!id) {
      const err = new Error('Restaurant ID is required');
      err.statusCode = 400;
      err.code = 'VALIDATION_ERROR';
      throw err;
    }

    const existing = await this.repository.findById(id);
    if (!existing) {
      const err = new Error(`Restaurant with ID '${id}' not found`);
      err.statusCode = 404;
      err.code = 'NOT_FOUND';
      throw err;
    }

    if (existing.ownerId !== ownerId) {
      const err = new Error('Forbidden: You are not authorized to delete this restaurant');
      err.statusCode = 403;
      err.code = 'FORBIDDEN';
      throw err;
    }

    return this.repository.delete(id);
  }
}

const defaultRestaurantService = new RestaurantService();
export const restaurantService = defaultRestaurantService;
export default defaultRestaurantService;

// Logic: Manages restaurant isOpen operational flags and delivery radius validations.
