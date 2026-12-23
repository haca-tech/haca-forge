/**
 * apps/api/scripts/sync-team-chat.js
 *
 * Phase PERF: GET /api/chat/channels no longer writes Team Chat membership. Membership is kept in
 * step when a person is created, approved, reactivated, suspended or changes role. This one-off,
 * idempotent script brings an existing database in line: every active person who may chat is a
 * member, and members who are suspended or may not chat are removed.
 *
 * Usage (from apps/api, MONGODB_URI naming the database):
 *   node scripts/sync-team-chat.js --db-name=<dbName>              dry run (default): prints the plan, reads only
 *   node scripts/sync-team-chat.js --db-name=<dbName> --confirm    applies it
 *   Options: --allow-remote   a remote database (Atlas etc.), with --db-name equal to the URI's database
 *            --allow-test-db  the test database (marketing_portal_test), for tests only
 *
 * Safety: the same rules as scripts/repair-step-deadlines.js (explicit --db-name, local only unless
 * --allow-remote, never the test database unless --allow-test-db, dry run unless --confirm).
 * Prints counts and emails only; secrets are never printed.
 */
import 'dotenv/config';
import { pathToFileURL } from 'url';
import mongoose from 'mongoose';
import { parseArgs, checkTarget } from './repair-step-deadlines.js';
import { planTeamChatSync, ensureTeamChatChannel } from '../src/modules/chat/service.js';

export async function syncTeamChat({ confirm = false, log = console.log } = {}) {
  const plan = await planTeamChatSync();
  log(`Team Chat channel: ${plan.channelExists ? 'exists' : 'missing (will be created)'}`);
  log(`To add (${plan.add.length}): ${plan.add.map((u) => u.email).join(', ') || '-'}`);
  log(`To remove (${plan.remove.length}): ${plan.remove.map((u) => u.email).join(', ') || '-'}`);
  const nothingToDo = plan.channelExists && plan.add.length === 0 && plan.remove.length === 0;
  if (nothingToDo) {
    log('Nothing to change.');
    return { ...plan, applied: false };
  }
  if (!confirm) {
    log('Dry run: nothing written. Add --confirm to apply.');
    return { ...plan, applied: false };
  }
  await ensureTeamChatChannel();
  log('Applied.');
  return { ...plan, applied: true };
}

export async function run({ argv = process.argv.slice(2), uri = process.env.MONGODB_URI, log = console.log } = {}) {
  const flags = parseArgs(argv);
  const { dbName, host } = checkTarget({ uri, flags });
  log(flags.confirm ? `APPLY MODE (writing to ${dbName} on ${host})` : `DRY RUN (read-only; add --confirm to apply to ${dbName} on ${host})`);

  mongoose.set('autoIndex', false);
  mongoose.set('autoCreate', false);
  const wasConnected = mongoose.connection.readyState === 1;
  if (!wasConnected) await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 15000 });
  try {
    return await syncTeamChat({ confirm: flags.confirm, log });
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
