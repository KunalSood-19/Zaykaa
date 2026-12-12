/**
 * @file support.repository.js
 * @description Persistence for support conversations and their message history.
 */
import defaultStore, { generateId } from '../../utils/mongoStore.js';

export class SupportRepository {
  /**
   * @param {typeof import('../../utils/mongoStore.js').default} [store]
   */
  constructor(store = defaultStore) {
    this.store = store;
    this.collection = 'support_conversations';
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
   * @param {string} userId
   * @returns {Promise<Array<object>>}
   */
  async findByUserId(userId) {
    const rows = await this.store.findAll(
      this.collection,
      (row) => String(row.userId) === String(userId)
    );
    return rows.sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  }

  /**
   * @param {object} data
   * @returns {Promise<object>}
   */
  async create(data) {
    const now = new Date().toISOString();
    return this.store.create(
      this.collection,
      {
        ...data,
        id: data.id || generateId('sup'),
        createdAt: data.createdAt || now,
        updatedAt: now,
      },
      'sup'
    );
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

  /**
   * Appends one or more messages atomically so concurrent sends cannot drop a
   * message. Returns the updated conversation.
   *
   * @param {string} id
   * @param {Array<object>} messages
   * @param {object} [extra]
   * @returns {Promise<object|null>}
   */
  async appendMessages(id, messages, extra = {}) {
    return this.store._serialize(this.collection, async () => {
      const rows = await this.store.readCollection(this.collection);
      const index = rows.findIndex((row) => String(row.id) === String(id));
      if (index === -1) return null;

      const now = new Date().toISOString();
      rows[index] = {
        ...rows[index],
        ...extra,
        messages: [...(rows[index].messages || []), ...messages],
        updatedAt: now,
      };
      await this.store._writeAtomic(this.collection, rows);
      return JSON.parse(JSON.stringify(rows[index]));
    });
  }
}

const defaultSupportRepository = new SupportRepository();
export const supportRepository = defaultSupportRepository;
export default defaultSupportRepository;

// Repository: Atomic message appends with no delete path for support history.

// End of support.repository.js
