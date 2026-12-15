/**
 * @file wallet.repository.js
 * @description Data access for Zaykaa Credits: one balance account per customer
 * and an append-only transaction ledger.
 */
import defaultStore from '../../utils/mongoStore.js';

export class WalletRepository {
  /**
   * @param {typeof import('../../utils/mongoStore.js').default} [store]
   */
  constructor(store = defaultStore) {
    this.store = store;
    this.accounts = 'wallet_accounts';
    this.transactions = 'wallet_transactions';
  }

  /**
   * @param {string} userId
   * @returns {Promise<object|null>}
   */
  async findAccount(userId) {
    if (!userId) return null;
    const rows = await this.store.findAll(this.accounts, (row) => row.userId === userId);
    return rows[0] || null;
  }

  /**
   * @param {string} userId
   * @param {number} [limit]
   * @returns {Promise<Array<object>>} newest first
   */
  async listTransactions(userId, limit = 50) {
    if (!userId) return [];
    const rows = await this.store.findAll(
      this.transactions,
      (row) => row.userId === userId
    );
    rows.sort((a, b) => {
      const left = new Date(a.createdAt || 0).getTime();
      const right = new Date(b.createdAt || 0).getTime();
      return right - left;
    });
    return rows.slice(0, Math.max(1, Math.min(100, Number(limit) || 50)));
  }

  /**
   * @param {string} orderId
   * @returns {Promise<Array<object>>}
   */
  async findByOrderId(orderId) {
    if (!orderId) return [];
    return this.store.findAll(
      this.transactions,
      (row) => row.orderId === orderId
    );
  }
}

const defaultWalletRepository = new WalletRepository();
export const walletRepository = defaultWalletRepository;
export default defaultWalletRepository;

// Repository: Stores credit balances and the immutable ledger behind them.
