/**
 * @file audit.repository.js
 * @description Append-only persistence for administrative actions.
 */
import defaultStore, { generateId } from '../../utils/mongoStore.js';

export class AuditRepository {
  /**
   * @param {typeof import('../../utils/mongoStore.js').default} [store]
   */
  constructor(store = defaultStore) {
    this.store = store;
    this.collection = 'audit_logs';
  }

  /**
   * Appends an audit record. There is deliberately no update or delete method.
   *
   * @param {object} entry
   * @returns {Promise<object>}
   */
  async append(entry) {
    const now = new Date().toISOString();
    const record = {
      ...entry,
      id: entry.id || generateId('aud'),
      createdAt: entry.createdAt || now,
    };
    return this.store.create(this.collection, record, 'aud');
  }

  /**
   * Finds audit records matching an optional predicate.
   *
   * @param {Function} [filterFn]
   * @returns {Promise<Array<object>>}
   */
  async findAll(filterFn) {
    return this.store.findAll(this.collection, filterFn);
  }

  /**
   * Finds every audit record for a target, newest first.
   *
   * @param {string} targetType
   * @param {string} targetId
   * @returns {Promise<Array<object>>}
   */
  async findByTarget(targetType, targetId) {
    const rows = await this.store.findAll(
      this.collection,
      (row) => row.targetType === targetType && String(row.targetId) === String(targetId)
    );
    return rows.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }
}

const defaultAuditRepository = new AuditRepository();
export const auditRepository = defaultAuditRepository;
export default defaultAuditRepository;

// Repository: Immutable administrative audit trail with target lookups.

// End of audit.repository.js

// Repository: Stores and retrieves immutable administrative audit trail entries.
