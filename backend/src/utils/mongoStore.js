/**
 * @file mongoStore.js
 * @description MongoDB client wrapper with connection management, schema initialization, and query abstractions.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { MongoClient } from 'mongodb';

export const generateId = (prefix = 'id') => `${prefix}_${randomUUID()}`;
export const collections = ['users', 'customers', 'restaurants', 'menus', 'orders', 'delivery_partners', 'wallet_accounts', 'wallet_transactions', 'rescue_offers'];
const projection = { _id: 0 };

class MongoStore {
  context = new AsyncLocalStorage();

  async connect({ ensureIndexes = true } = {}) {
    if (!process.env.MONGODB_URI || !process.env.MONGODB_DB_NAME) {
      throw new Error('Set MONGODB_URI and MONGODB_DB_NAME in backend/.env');
    }
    this.client = new MongoClient(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15000 });
    await this.client.connect();
    this.db = this.client.db(process.env.MONGODB_DB_NAME);
    await this.db.command({ ping: 1 });
    if (!ensureIndexes) return;
    for (const name of collections) await this.db.collection(name).createIndex({ id: 1 }, { unique: true });
    for (const [name, field] of [['users', 'email'], ['restaurants', 'ownerId'], ['delivery_partners', 'userId']]) {
      await this.db.collection(name).createIndex({ [field]: 1 }, {
        unique: true, partialFilterExpression: { [field]: { $type: 'string' } },
      });
    }
    // One credit account per customer, and an idempotency key that can only
    // settle a ledger movement once for a given customer.
    await this.db.collection('wallet_accounts').createIndex({ userId: 1 }, { unique: true });
    await this.db.collection('wallet_transactions').createIndex({ userId: 1, idempotencyKey: 1 }, {
      unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } },
    });
  }

  close() { return this.client?.close(); }
  options() { return { session: this.context.getStore() }; }
  async _serializeMulti(names, task) {
    if (this.context.getStore()) return task();
    try {
      return await this.client.withSession(session => session.withTransaction(
        () => this.context.run(session, task),
        { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } },
      ));
    } catch (err) {
      if (err.code === 11000) throw Object.assign(new Error('Record already exists'), { statusCode: 409, code: 'CONFLICT' });
      throw err;
    }
  }
  _serialize(name, task) { return this._serializeMulti([name], task); }
  readCollection(name) {
    return this.db.collection(name).find({}, { ...this.options(), projection }).toArray();
  }
  findById(name, id) {
    return this.db.collection(name).findOne({ id }, { ...this.options(), projection });
  }
  async findAll(name, predicate) {
    const rows = await this.readCollection(name);
    return predicate ? rows.filter(predicate) : rows;
  }
  // Existing lifecycle services edit snapshots. Diff inside the same transaction:
  // an unrelated order is never replaced, and concurrent claims conflict and retry.
  async _writeAtomic(name, rows) {
    if (!this.context.getStore()) throw new Error('Snapshot updates require a transaction');
    const before = new Map((await this.readCollection(name)).map(row => [row.id, row]));
    const ops = [];
    for (const row of rows) {
      if (!before.has(row.id)) ops.push({ insertOne: { document: { ...row } } });
      else if (!isDeepStrictEqual(row, before.get(row.id))) ops.push({ replaceOne: { filter: { id: row.id }, replacement: row } });
      before.delete(row.id);
    }
    for (const id of before.keys()) ops.push({ deleteOne: { filter: { id } } });
    if (ops.length) await this.db.collection(name).bulkWrite(ops, this.options());
  }
  async create(name, data, prefix) {
    const now = new Date().toISOString();
    const row = { ...data, id: data.id || generateId(prefix), createdAt: data.createdAt || now, updatedAt: now };
    await this.db.collection(name).insertOne({ ...row }, this.options());
    return row;
  }
  update(name, id, data) {
    const { id: ignored, createdAt, ...updates } = data;
    return this.db.collection(name).findOneAndUpdate({ id }, { $set: { ...updates, updatedAt: new Date().toISOString() } },
      { ...this.options(), projection, returnDocument: 'after' });
  }
  async delete(name, id) {
    return (await this.db.collection(name).deleteOne({ id }, this.options())).deletedCount === 1;
  }
}
export default new MongoStore();
