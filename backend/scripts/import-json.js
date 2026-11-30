import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import store, { collections } from '../src/utils/mongoStore.js';

const folder = process.argv[2];
if (!folder) throw new Error('Usage: node scripts/import-json.js <source directory>');
const source = {};
for (const name of collections) {
  const rows = JSON.parse(await readFile(path.join(folder, name + '.json'), 'utf8'));
  if (!Array.isArray(rows) || rows.some(row => !row.id || '_id' in row) ||
      new Set(rows.map(row => row.id)).size !== rows.length) throw new Error(`Invalid source: ${name}`);
  source[name] = rows;
}
const sorted = rows => rows.slice().sort((a,b) => a.id.localeCompare(b.id));
try {
  await store.connect();
  await store._serializeMulti(collections, async () => {
    for (const name of collections) {
      if (await store.db.collection(name).findOne({}, store.options())) throw new Error(`Target is not empty: ${name}`);
      if (source[name].length) await store.db.collection(name).insertMany(source[name].map(row => ({ ...row })),store.options());
    }
  });
  for (const name of collections) {
    if (!isDeepStrictEqual(sorted(source[name]), sorted(await store.readCollection(name)))) throw new Error(`Verification failed: ${name}`);
    console.log(`${name}: ${source[name].length} records match exactly`);
  }
} finally { await store.close(); }
