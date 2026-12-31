/**
 * apps/api/scripts/add-step-stage-index.js
 *
 * Creates the one-step-per-stage unique index on workitems (bug: duplicate workflow steps):
 *   { contentPieceId: 1, stageKey: 1 }, unique, only for steps that belong to a plan row.
 * Run it ONLY after the duplicate steps are repaired: the build fails while any row still has the
 * same stage twice, so the script first counts duplicates and refuses if there are any.
 *
 * Usage (from apps/api, MONGODB_URI naming the database):
 *   node scripts/add-step-stage-index.js --db-name=<dbName>             dry run (default): reads only
 *   node scripts/add-step-stage-index.js --db-name=<dbName> --confirm   creates the index
 *   Options: --allow-remote (a remote database, with --db-name equal to the URI's database)
 *            --allow-test-db (the test database, for tests only)
 * Safety: the same rules as scripts/repair-step-deadlines.js. Idempotent. Secrets are never printed.
 */
import 'dotenv/config';
import { pathToFileURL } from 'url';
import mongoose from 'mongoose';
import { parseArgs, checkTarget } from './repair-step-deadlines.js';
import { ONE_STEP_PER_STAGE_INDEX } from '../src/modules/workItems/model.js';

/** Rows that still have a stage more than once (the index cannot be built while any exist). */
export async function countDuplicateStages(collection) {
  const [res] = await collection
    .aggregate([
      { $match: ONE_STEP_PER_STAGE_INDEX.options.partialFilterExpression },
      { $group: { _id: { row: '$contentPieceId', stage: '$stageKey' }, n: { $sum: 1 } } },
      { $match: { n: { $gt: 1 } } },
      { $count: 'groups' },
    ])
    .toArray();
  return res?.groups || 0;
}

export async function addStepStageIndex({ confirm = false, log = console.log } = {}) {
  const collection = mongoose.connection.db.collection('workitems');
  const { key, options } = ONE_STEP_PER_STAGE_INDEX;
  const existing = (await collection.indexes()).find((ix) => ix.name === options.name);
  if (existing) {
    log(`Index ${options.name} already exists. Nothing to do.`);
    return { created: false, exists: true, duplicates: 0 };
  }
  const duplicates = await countDuplicateStages(collection);
  log(`Index: ${JSON.stringify(key)} ${JSON.stringify(options)}`);
  log(`Rows with a repeated stage: ${duplicates}.`);
  if (duplicates) {
    log('Refusing: repair the duplicate steps first (the build would fail).');
    return { created: false, exists: false, duplicates };
  }
  if (!confirm) {
    log('Dry run: nothing written. Add --confirm to create it.');
    return { created: false, exists: false, duplicates };
  }
  await collection.createIndex(key, options);
  log(`Created ${options.name}.`);
  return { created: true, exists: false, duplicates };
}

export async function run({ argv = process.argv.slice(2), uri = process.env.MONGODB_URI, log = console.log } = {}) {
  const flags = parseArgs(argv);
  const { dbName, host } = checkTarget({ uri, flags });
  log(flags.confirm ? `APPLY MODE (${dbName} on ${host})` : `DRY RUN (read-only; ${dbName} on ${host})`);
  mongoose.set('autoIndex', false);
  mongoose.set('autoCreate', false);
  const wasConnected = mongoose.connection.readyState === 1;
  if (!wasConnected) await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 15000 });
  try {
    return await addStepStageIndex({ confirm: flags.confirm, log });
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
