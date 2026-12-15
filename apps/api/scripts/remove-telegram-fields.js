/**
 * apps/api/scripts/remove-telegram-fields.js (TG-REMOVE)
 *
 * The Telegram bot feature was removed. This clears what it stored: the four telegram* fields on
 * every user, and their indexes. Local databases only.
 *
 *   node scripts/remove-telegram-fields.js             dry run (default): prints counts only
 *   node scripts/remove-telegram-fields.js --confirm   removes the fields and the indexes
 *
 * Never prints a field's value. Safe to run again: nothing left means nothing to do.
 */
import { pathToFileURL } from 'url';
import mongoose from 'mongoose';
import { hostOf, isLocalUri, dbNameOf } from './reset-and-seed.js';

export const TELEGRAM_FIELDS = ['telegramChatId', 'telegramLinkCode', 'telegramLinkExpiresAt', 'telegramPending'];

/** Throws on anything but one local host and a named database. Returns the database name. */
export function assertLocal({ uri, nodeEnv }) {
  if (nodeEnv === 'production') throw new Error('Refusing: NODE_ENV is production.');
  const hosts = String(uri || '').replace(/^mongodb:\/\/(?:[^@/]*@)?/i, '').split('/')[0];
  if (!isLocalUri(uri) || hosts.includes(',')) throw new Error(`Refusing: the database host "${hostOf(uri)}" is not a single local host.`);
  const name = dbNameOf(uri);
  if (!name) throw new Error('Refusing: MONGODB_URI has no database name.');
  return name;
}

export async function run({ argv = process.argv.slice(2), log = console.log } = {}) {
  const { env } = await import('../src/config/env.js');
  const dbName = assertLocal({ uri: env.MONGODB_URI, nodeEnv: env.NODE_ENV });
  const confirm = argv.includes('--confirm');

  await mongoose.connect(env.MONGODB_URI);
  try {
    const db = mongoose.connection.db;
    if (db.databaseName !== dbName) throw new Error(`Refusing: connected to "${db.databaseName}", expected "${dbName}".`);
    const exists = (await db.listCollections({ name: 'users' }).toArray()).length > 0;
    const users = db.collection('users');
    const withAny = { $or: TELEGRAM_FIELDS.map((f) => ({ [f]: { $exists: true } })) };

    const fields = {};
    for (const f of TELEGRAM_FIELDS) fields[f] = await users.countDocuments({ [f]: { $exists: true } });
    const affected = await users.countDocuments(withAny);
    const total = await users.countDocuments({});
    const indexes = exists
      ? (await users.indexes()).filter((i) => Object.keys(i.key).some((k) => TELEGRAM_FIELDS.includes(k))).map((i) => i.name)
      : [];

    log(`${confirm ? 'REMOVE' : 'DRY RUN (nothing is changed; add --confirm)'}: ${dbName}`);
    log(`Users: ${total}, with Telegram fields: ${affected}`);
    for (const f of TELEGRAM_FIELDS) log(`  ${f.padEnd(22)} ${fields[f]}`);
    log(`Indexes to drop: ${indexes.length ? indexes.join(', ') : 'none'}`);
    if (!confirm) return { mode: 'dry-run', total, affected, fields, indexes };

    const { modifiedCount } = await users.updateMany(withAny, { $unset: Object.fromEntries(TELEGRAM_FIELDS.map((f) => [f, ''])) });
    for (const name of indexes) await users.dropIndex(name);
    log(`Done: ${modifiedCount} users cleaned, ${indexes.length} indexes dropped.`);
    return { mode: 'confirmed', total, affected, fields, indexes, modified: modifiedCount };
  } finally {
    await mongoose.disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().then(() => process.exit(0)).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
