/**
 * @file wallet.service.js
 * @description Zaykaa Credits ledger. Balances are integer paise and every
 * movement is written as an immutable transaction, so a refund, a rescue bonus
 * and a checkout redemption can never silently overwrite each other.
 */
import { generateId } from '../../utils/mongoStore.js';
import defaultWalletRepository from './wallet.repository.js';
import { WALLET_REASONS } from '../../constants/rescue.js';

const MAX_TRANSACTION_AMOUNT = 100000000; // ₹10,00,000 per movement, in paise

function httpError(statusCode, code, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

function normalizeAmount(amount) {
  const value = Number(amount);
  if (!Number.isInteger(value) || value <= 0) {
    throw httpError(400, 'VALIDATION_ERROR', 'Credit amount must be a positive integer in paise');
  }
  if (value > MAX_TRANSACTION_AMOUNT) {
    throw httpError(400, 'VALIDATION_ERROR', 'Credit amount exceeds the allowed limit');
  }
  return value;
}

export class WalletService {
  /**
   * @param {import('./wallet.repository.js').WalletRepository} [repository]
   */
  constructor(repository = defaultWalletRepository) {
    this.repository = repository;
    this.store = repository.store;
  }

  /**
   * @param {string} userId
   * @returns {Promise<{ balance: number, transactions: Array<object> }>}
   */
  async getWallet(userId, { limit = 50 } = {}) {
    if (!userId) throw httpError(401, 'UNAUTHORIZED', 'Authentication is required');
    const [account, transactions] = await Promise.all([
      this.repository.findAccount(userId),
      this.repository.listTransactions(userId, limit),
    ]);
    return {
      balance: Number(account?.balance) || 0,
      transactions,
    };
  }

  /**
   * @param {string} userId
   * @returns {Promise<number>} balance in paise
   */
  async getBalance(userId) {
    const account = await this.repository.findAccount(userId);
    return Number(account?.balance) || 0;
  }

  /**
   * Adds credits and records the ledger entry.
   *
   * @param {{ userId: string, amount: number, reason: string, orderId?: string,
   *   rescueOfferId?: string, idempotencyKey?: string, note?: string }} input
   * @returns {Promise<{ balance: number, transaction: object, replayed: boolean }>}
   */
  credit(input) {
    return this._apply({ ...input, direction: 'credit' });
  }

  /**
   * Spends credits, refusing to overdraw the account.
   *
   * @param {{ userId: string, amount: number, reason: string, orderId?: string,
   *   idempotencyKey?: string, note?: string }} input
   * @returns {Promise<{ balance: number, transaction: object, replayed: boolean }>}
   */
  debit(input) {
    return this._apply({ ...input, direction: 'debit' });
  }

  /**
   * @private
   */
  async _apply({
    userId,
    amount,
    direction,
    reason,
    orderId,
    rescueOfferId,
    idempotencyKey,
    note,
  }) {
    if (!userId) throw httpError(401, 'UNAUTHORIZED', 'Authentication is required');
    const value = normalizeAmount(amount);
    if (!Object.values(WALLET_REASONS).includes(reason)) {
      throw httpError(400, 'VALIDATION_ERROR', `Unknown wallet reason '${reason}'`);
    }
    const key = typeof idempotencyKey === 'string' && idempotencyKey.trim()
      ? idempotencyKey.trim()
      : null;

    return this.store._serializeMulti(
      [this.repository.accounts, this.repository.transactions],
      async () => {
        const accounts = await this.store.readCollection(this.repository.accounts);
        const transactions = await this.store.readCollection(this.repository.transactions);

        if (key) {
          const existing = transactions.find(
            (txn) => txn.userId === userId && txn.idempotencyKey === key
          );
          if (existing) {
            const account = accounts.find((row) => row.userId === userId);
            return {
              balance: Number(account?.balance) || 0,
              transaction: JSON.parse(JSON.stringify(existing)),
              replayed: true,
            };
          }
        }

        const index = accounts.findIndex((row) => row.userId === userId);
        const balance = index === -1 ? 0 : Number(accounts[index].balance) || 0;
        if (direction === 'debit' && balance < value) {
          throw httpError(
            402,
            'INSUFFICIENT_CREDITS',
            `Only ${balance} paise of Zaykaa Credits are available for this order`
          );
        }

        const balanceAfter = direction === 'credit' ? balance + value : balance - value;
        const now = new Date().toISOString();
        const account = {
          ...(index === -1 ? { id: generateId('wal'), userId, createdAt: now } : accounts[index]),
          balance: balanceAfter,
          updatedAt: now,
        };
        if (index === -1) accounts.push(account);
        else accounts[index] = account;

        const transaction = {
          id: generateId('wtx'),
          userId,
          direction,
          amount: value,
          balanceAfter,
          reason,
          ...(orderId ? { orderId } : {}),
          ...(rescueOfferId ? { rescueOfferId } : {}),
          ...(key ? { idempotencyKey: key } : {}),
          ...(note ? { note: String(note).slice(0, 200) } : {}),
          createdAt: now,
        };
        transactions.push(transaction);

        await this.store._writeAtomic(this.repository.accounts, accounts);
        await this.store._writeAtomic(this.repository.transactions, transactions);

        return {
          balance: balanceAfter,
          transaction: JSON.parse(JSON.stringify(transaction)),
          replayed: false,
        };
      }
    );
  }
}

const defaultWalletService = new WalletService();
export const walletService = defaultWalletService;
export default defaultWalletService;

// Service: Credits balances for cancellation refunds, rescue bonuses and checkout.
