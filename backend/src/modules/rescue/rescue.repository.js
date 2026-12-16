/**
 * @file rescue.repository.js
 * @description Data access for rescue offers: meals cancelled by one customer
 * and re-offered to another at a discount instead of being thrown away.
 */
import defaultStore from '../../utils/mongoStore.js';

export class RescueRepository {
  /**
   * @param {typeof import('../../utils/mongoStore.js').default} [store]
   */
  constructor(store = defaultStore) {
    this.store = store;
    this.collection = 'rescue_offers';
  }

  /**
   * @param {string} id
   * @returns {Promise<object|null>}
   */
  async findById(id) {
    if (!id) return null;
    return this.store.findById(this.collection, id);
  }

  /**
   * @param {string} sourceOrderId
   * @returns {Promise<object|null>}
   */
  async findBySourceOrderId(sourceOrderId) {
    if (!sourceOrderId) return null;
    const rows = await this.store.findAll(
      this.collection,
      (row) => row.sourceOrderId === sourceOrderId
    );
    return rows[0] || null;
  }

  /**
   * @param {Function} [predicate]
   * @returns {Promise<Array<object>>}
   */
  async findAll(predicate) {
    return this.store.findAll(this.collection, predicate);
  }

  /**
   * @param {object} data
   * @returns {Promise<object>}
   */
  async create(data) {
    return this.store.create(this.collection, data, 'rso');
  }

  /**
   * @param {string} id
   * @param {object} updateData
   * @returns {Promise<object|null>}
   */
  async update(id, updateData) {
    return this.store.update(this.collection, id, updateData);
  }

  /**
   * Writes a row without acquiring the collection lock.
   *
   * Only safe inside `serialize()`. The public `update` would queue behind the
   * lock its caller already holds, which deadlocks a non-reentrant store.
   *
   * @param {string} id
   * @param {object} updateData
   * @returns {Promise<object|null>}
   */
  async updateUnlocked(id, updateData) {
    const rows = await this.store.readCollection(this.collection);
    const index = rows.findIndex((row) => row.id === id);
    if (index === -1) return null;
    // eslint-disable-next-line no-unused-vars
    const { id: _id, createdAt: _createdAt, ...updates } = updateData;
    const next = {
      ...rows[index],
      ...updates,
      id,
      updatedAt: new Date().toISOString(),
    };
    rows[index] = next;
    await this.store._writeAtomic(this.collection, rows);
    return JSON.parse(JSON.stringify(next));
  }

  /**
   * Runs a read-modify-write unit with the rescue collection locked so two
   * buyers cannot reserve the same meal.
   *
   * @template T
   * @param {() => Promise<T>} task
   * @returns {Promise<T>}
   */
  serialize(task) {
    return this.store._serialize(this.collection, task);
  }
}

const defaultRescueRepository = new RescueRepository();
export const rescueRepository = defaultRescueRepository;
export default defaultRescueRepository;

// Repository: Stores rescue offers and their reservation lifecycle.
