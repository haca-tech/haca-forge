#!/usr/bin/env node
/**
 * apps/api/scripts/backfill-file-keys.js (docs/STORAGE.md)
 *
 * Fills the storage key fields on records saved before they existed, from the older fields:
 *   users         avatarStorageKey, avatarCdnUrl     from avatarUrl (or the older avatarStorageId)
 *   mediaitems    storageKey, cdnUrl                 from url (app files only; Drive links have none)
 *   chatmessages  attachments[].storageKey, .cdnUrl  from attachments[].storageUrl
 *   submissions   files[].storageKey, .cdnUrl        from files[].url (app files only)
 * The older fields are left as they are until a later cleanup. Files are not touched.
 *
 *   node scripts/backfill-file-keys.js                                  dry run (default): reads only
 *   node scripts/backfill-file-keys.js --confirm --db-name=<name>       writes
 *   Options: --allow-remote (remote database, with --db-name equal to the URI's database)
 *
 * cdnUrl = BUNNY_CDN_URL + "/" + key, a reference only (never used to serve a file). Without
 * BUNNY_CDN_URL the keys are still filled and cdnUrl is left empty; a later run fills it.
 * Safety (same rules as migrate-uploads-to-bunny.js):
 *   - local databases only (localhost / 127.0.0.1 / ::1), unless --allow-remote and --db-name
 *     equals the database in MONGODB_URI, even for a dry run;
 *   - --confirm needs --db-name equal to the URI's database;
 *   - refuses a URI without a database name, and marketing_portal_test;
 *   - a record whose key field is already set (and cdnUrl too, when it can be filled) is skipped,
 *     so a second run changes nothing.
 * Secrets are never printed.
 */
import path from 'path';
import { pathToFileURL } from 'url';
import { checkTarget } from './migrate-uploads-to-bunny-core.js';

export function parseArgs(argv = process.argv.slice(2)) {
  const flags = { confirm: false, allowRemote: false, dbName: null };
  for (const arg of argv) {
    if (arg === '--confirm') flags.confirm = true;
    else if (arg === '--allow-remote') flags.allowRemote = true;
    else if (arg.startsWith('--db-name=')) flags.dbName = arg.slice('--db-name='.length);
    else throw new Error(`Unknown option: ${arg}`);
  }
  return flags;
}

/**
 * The $set for one record, or null when nothing is missing. Pure, for tests.
 * `keyOf` turns a stored value into an app storage key (null for anything else).
 */
export function backfillFor(collection, doc, { keyOf, cdnBase }) {
  const cdn = (key) => (cdnBase ? `${cdnBase}/${key}` : null);
  const missing = (key, cdnValue) => !key || (cdnBase && !cdnValue);
  const set = {};
  if (collection === 'users') {
    const legacyId = typeof doc.avatarStorageId === 'string' && doc.avatarStorageId ? keyOf(doc.avatarStorageId.includes('/') ? doc.avatarStorageId : `uploads/${doc.avatarStorageId}`) : null;
    const key = keyOf(doc.avatarStorageKey) || keyOf(doc.avatarUrl) || legacyId;
    if (key && missing(doc.avatarStorageKey, doc.avatarCdnUrl)) {
      set.avatarStorageKey = key;
      if (cdnBase) set.avatarCdnUrl = cdn(key);
    }
  } else if (collection === 'mediaitems') {
    const key = keyOf(doc.storageKey) || keyOf(doc.url);
    if (key && missing(doc.storageKey, doc.cdnUrl)) {
      set.storageKey = key;
      if (cdnBase) set.cdnUrl = cdn(key);
    }
  } else {
    const [array, field] = collection === 'chatmessages' ? ['attachments', 'storageUrl'] : ['files', 'url'];
    (Array.isArray(doc[array]) ? doc[array] : []).forEach((item, i) => {
      const key = keyOf(item?.storageKey) || keyOf(item?.[field]);
      if (key && missing(item?.storageKey, item?.cdnUrl)) {
        set[`${array}.${i}.storageKey`] = key;
        if (cdnBase) set[`${array}.${i}.cdnUrl`] = cdn(key);
      }
    });
  }
  return Object.keys(set).length ? set : null;
}

/** Records that may need a key: an app-file-looking value in an older field. */
const CANDIDATES = {
  users: { $or: [{ avatarUrl: { $type: 'string', $ne: '' } }, { avatarStorageId: { $type: 'string', $ne: '' } }] },
  mediaitems: { url: { $type: 'string', $ne: '' } },
  chatmessages: { 'attachments.0': { $exists: true } },
  submissions: { 'files.0': { $exists: true } },
};

export async function run({ argv = process.argv.slice(2), log = console.log } = {}) {
  const flags = parseArgs(argv);
  const mongoose = (await import('mongoose')).default;
  const { env } = await import('../src/config/env.js');
  const { storageKeyOf } = await import('@mmp/shared');
  const uri = env.MONGODB_URI;
  const { dbName, host, remote } = checkTarget({ uri, flags });
  const cdnBase = String(env.BUNNY_CDN_URL || '').trim().replace(/\/+$/, '') || null;
  const keyOf = (v) => (typeof v === 'string' && v ? storageKeyOf(v) : null);

  log(`${flags.confirm ? 'BACKFILL' : `DRY RUN (nothing is written; add --confirm --db-name=${dbName}${remote ? ' --allow-remote' : ''})`}`);
  log(`  Database: ${dbName} on ${host}${remote ? ' (remote)' : ' (local)'}`);
  log(`  cdnUrl:   ${cdnBase ? 'filled from BUNNY_CDN_URL' : 'left empty (BUNNY_CDN_URL is not set)'}`);

  await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 15000 });
  try {
    const db = mongoose.connection.db;
    if (db.databaseName !== dbName) throw new Error(`Refusing: connected to "${db.databaseName}", expected "${dbName}".`);
    const updates = [];
    for (const [collection, filter] of Object.entries(CANDIDATES)) {
      const cursor = db.collection(collection).find(filter);
      for await (const doc of cursor) {
        const set = backfillFor(collection, doc, { keyOf, cdnBase });
        if (set) updates.push({ collection, _id: doc._id, set });
      }
    }
    const byCollection = {};
    for (const u of updates) byCollection[u.collection] = (byCollection[u.collection] || 0) + 1;
    log(`  Records to update: ${updates.length}${updates.length ? ` (${Object.entries(byCollection).map(([c, n]) => `${c} ${n}`).join(', ')})` : ''}`);
    for (const u of updates.slice(0, 10)) log(`    ${u.collection} ${u._id}: ${Object.keys(u.set).join(', ')}`);
    if (updates.length > 10) log(`    ... and ${updates.length - 10} more`);

    if (!flags.confirm) return { mode: 'dry-run', updates: updates.length };

    let written = 0;
    for (const u of updates) {
      const res = await db.collection(u.collection).updateOne({ _id: u._id }, { $set: u.set });
      written += res.modifiedCount;
    }
    log(`  Updated ${written} record(s). Older fields were left as they are.`);
    return { mode: 'confirm', updates: updates.length, written };
  } finally {
    await mongoose.disconnect();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  // exitCode, not process.exit(): on Windows, exiting while sockets are closing can crash Node.
  run()
    .then(() => {
      process.exitCode = 0;
    })
    .catch((err) => {
      console.error(err.message);
      process.exitCode = 1;
    });
}
