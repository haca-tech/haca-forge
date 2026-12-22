/**
 * apps/api/scripts/sync-indexes.js
 *
 * Phase PERF: creates the indexes declared in the Mongoose schemas that the database does not
 * have yet (for example workitems.updatedAt and contentpieces.pendingEdit.status). Prints the plan
 * first. It only ever creates: an index in the database that the schema does not declare, or one
 * declared with different options, is reported and left alone (never dropped).
 *
 * Usage (from apps/api, MONGODB_URI naming the database):
 *   node scripts/sync-indexes.js --db-name=<dbName>              dry run (default): prints the plan, reads only
 *   node scripts/sync-indexes.js --db-name=<dbName> --confirm    creates the missing indexes
 *   Options: --allow-remote   a remote database (Atlas etc.), with --db-name equal to the URI's database
 *            --allow-test-db  the test database (marketing_portal_test), for tests only
 *
 * Safety: the same rules as scripts/repair-step-deadlines.js (explicit --db-name, local only unless
 * --allow-remote, never the test database unless --allow-test-db, dry run unless --confirm).
 * Idempotent: a second run finds nothing to create. Secrets are never printed.
 * Index builds on a large collection take time; on Atlas, run it outside busy hours.
 */
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import mongoose from 'mongoose';
import { parseArgs, checkTarget } from './repair-step-deadlines.js';

const MODULES_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/modules');

/** Every *model*.js under src/modules, so every schema is registered. */
export async function loadAllModels(dir = MODULES_DIR) {
  const files = [];
  const walk = (d) => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/model.*\.js$/i.test(entry.name)) files.push(full);
    }
  };
  walk(dir);
  for (const file of files.sort()) await import(pathToFileURL(file).href);
  return mongoose.modelNames().sort();
}

const keyText = (keys) => JSON.stringify(keys);
const sameKeys = (a, b) => keyText(a) === keyText(b);

/** Per model: the declared indexes the database lacks, and what is left alone. Reads only. */
export async function planIndexes() {
  const plan = [];
  for (const name of await loadAllModels()) {
    const model = mongoose.model(name);
    const { toCreate, toDrop } = await model.diffIndexes({ indexOptionsToCreate: true });
    const existing = await model.listIndexes().catch((err) => (err.codeName === 'NamespaceNotFound' ? [] : Promise.reject(err)));
    const create = [];
    const conflicts = [];
    for (const [keys, options] of toCreate) {
      // Same keys already there with other options: creating would fail; report it instead.
      if (existing.some((ix) => sameKeys(ix.key, keys))) conflicts.push({ keys, options });
      else create.push({ keys, options });
    }
    const undeclared = toDrop.filter((ixName) => !conflicts.some((c) => existing.find((ix) => ix.name === ixName && sameKeys(ix.key, c.keys))));
    plan.push({ model: name, collection: model.collection.collectionName, create, conflicts, undeclared });
  }
  return plan;
}

export async function syncIndexes({ confirm = false, log = console.log } = {}) {
  const plan = await planIndexes();
  let toCreate = 0;
  for (const p of plan) {
    for (const c of p.create) log(`CREATE  ${p.collection} ${keyText(c.keys)}${Object.keys(c.options || {}).length ? ` ${keyText(c.options)}` : ''}`);
    for (const c of p.conflicts) log(`SKIP    ${p.collection} ${keyText(c.keys)}: exists with other options (left alone)`);
    for (const ixName of p.undeclared) log(`KEEP    ${p.collection} ${ixName}: not declared in the schema (left alone)`);
    toCreate += p.create.length;
  }
  log(`${toCreate} index(es) to create.`);
  if (!toCreate || !confirm) {
    if (toCreate) log('Dry run: nothing written. Add --confirm to create them.');
    return { plan, created: 0 };
  }
  let created = 0;
  for (const p of plan) {
    for (const c of p.create) {
      await mongoose.model(p.model).collection.createIndex(c.keys, { ...(c.options || {}) });
      created += 1;
      log(`created ${p.collection} ${keyText(c.keys)}`);
    }
  }
  return { plan, created };
}

export async function run({ argv = process.argv.slice(2), uri = process.env.MONGODB_URI, log = console.log } = {}) {
  const flags = parseArgs(argv);
  const { dbName, host } = checkTarget({ uri, flags });
  log(flags.confirm ? `APPLY MODE (creating indexes in ${dbName} on ${host})` : `DRY RUN (read-only; add --confirm to create in ${dbName} on ${host})`);

  mongoose.set('autoIndex', false);
  mongoose.set('autoCreate', false);
  const wasConnected = mongoose.connection.readyState === 1;
  if (!wasConnected) await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 15000 });
  try {
    return await syncIndexes({ confirm: flags.confirm, log });
  } finally {
    if (!wasConnected) await mongoose.disconnect();
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  run().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}
