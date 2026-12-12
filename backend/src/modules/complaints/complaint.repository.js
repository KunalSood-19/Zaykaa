/**
 * @file complaint.repository.js
 * @description Persistence for order-linked complaints and their resolution history.
 */
import defaultStore, { generateId } from '../../utils/mongoStore.js';

export class ComplaintRepository {
  /**
   * @param {typeof import('../../utils/mongoStore.js').default} [store]
   */
  constructor(store = defaultStore) {
    this.store = store;
    this.collection = 'complaints';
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
   * @param {string} complainantId
   * @returns {Promise<Array<object>>}
   */
  async findByComplainantId(complainantId) {
    return this.store.findAll(
      this.collection,
      (row) => String(row.complainantId) === String(complainantId)
    );
  }

  /**
   * @param {string} subjectType
   * @param {string} subjectId
   * @returns {Promise<Array<object>>}
   */
  async findBySubject(subjectType, subjectId) {
    return this.store.findAll(
      this.collection,
      (row) =>
        row.subjectType === subjectType && String(row.subjectId) === String(subjectId)
    );
  }

  /**
   * @param {string} orderId
   * @returns {Promise<Array<object>>}
   */
  async findByOrderId(orderId) {
    return this.store.findAll(
      this.collection,
      (row) => String(row.orderId) === String(orderId)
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
        id: data.id || generateId('cmp'),
        createdAt: data.createdAt || now,
        updatedAt: now,
      },
      'cmp'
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
}

const defaultComplaintRepository = new ComplaintRepository();
export const complaintRepository = defaultComplaintRepository;
export default defaultComplaintRepository;

// Repository: Stores verified complaints without offering deletion.

// End of complaint.repository.js
