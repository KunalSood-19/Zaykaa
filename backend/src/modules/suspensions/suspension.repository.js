/**
 * @file suspension.repository.js
 * @description Persistence for account suspensions and their appeals.
 */
import defaultStore, { generateId } from '../../utils/mongoStore.js';

export class SuspensionRepository {
  /**
   * @param {typeof import('../../utils/mongoStore.js').default} [store]
   */
  constructor(store = defaultStore) {
    this.store = store;
    this.collection = 'suspensions';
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
   * @param {Function} [filterFn]
   * @returns {Promise<Array<object>>}
   */
  async findAll(filterFn) {
    return this.store.findAll(this.collection, filterFn);
  }

  /**
   * @param {string} subjectType
   * @param {string} subjectId
   * @returns {Promise<Array<object>>}
   */
  async findBySubject(subjectType, subjectId) {
    const rows = await this.store.findAll(
      this.collection,
      (row) =>
        row.subjectType === subjectType && String(row.subjectId) === String(subjectId)
    );
    return rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  /**
   * @param {string} subjectType
   * @param {string} subjectId
   * @returns {Promise<object|null>}
   */
  async findActiveBySubject(subjectType, subjectId) {
    const rows = await this.findBySubject(subjectType, subjectId);
    return rows.find((row) => row.status === 'active') || null;
  }

  /**
   * @param {string} userId
   * @returns {Promise<Array<object>>}
   */
  async findByUserId(userId) {
    const rows = await this.store.findAll(
      this.collection,
      (row) => String(row.userId) === String(userId)
    );
    return rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  /**
   * Creates a suspension while preventing a second active suspension for the
   * same subject.
   *
   * @param {object} data
   * @returns {Promise<object>}
   */
  async create(data) {
    return this.store._serialize(this.collection, async () => {
      const rows = await this.store.readCollection(this.collection);
      const active = rows.find(
        (row) =>
          row.status === 'active' &&
          row.subjectType === data.subjectType &&
          String(row.subjectId) === String(data.subjectId)
      );
      if (active) {
        const err = new Error('This account already has an active suspension');
        err.statusCode = 409;
        err.code = 'SUSPENSION_ALREADY_ACTIVE';
        throw err;
      }

      const now = new Date().toISOString();
      const record = {
        ...data,
        id: data.id || generateId('sus'),
        createdAt: data.createdAt || now,
        updatedAt: now,
      };
      rows.push(record);
      await this.store._writeAtomic(this.collection, rows);
      return JSON.parse(JSON.stringify(record));
    });
  }

  /**
   * @param {string} id
   * @param {object} updateData
   * @returns {Promise<object|null>}
   */
  async update(id, updateData) {
    if (!id) return null;
    return this.store.update(this.collection, id, updateData);
  }
}

const defaultSuspensionRepository = new SuspensionRepository();
export const suspensionRepository = defaultSuspensionRepository;
export default defaultSuspensionRepository;

// Repository: Prevents duplicate active suspensions and keeps appeal records.

// End of suspension.repository.js
