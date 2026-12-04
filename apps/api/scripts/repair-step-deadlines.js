/**
 * apps/api/scripts/repair-step-deadlines.js
 *
 * Dry-run by default: scans ContentPiece.stagePlan and WorkItem steps to find
 * steps whose deadline differs from the row's planned deadline by a 1-day
 * time-zone shift, excluding any step or row that was intentionally edited
 * (checked via ActivityEvent / row history).
 *
 * Usage (from apps/api, MONGODB_URI naming the database):
 *   node scripts/repair-step-deadlines.js --db-name=<dbName>                  dry run (default): reads only
 *   node scripts/repair-step-deadlines.js --db-name=<dbName> --confirm        writes the fixes
 *   Options: --allow-remote   a remote database (Atlas etc.), with --db-name equal to the URI's database
 *            --allow-test-db  the test database (marketing_portal_test), for tests only
 *
 * Safety (same rules as the other repair scripts):
 *   - --db-name is always required and must equal the database in MONGODB_URI, even for a dry run;
 *   - local databases only (localhost / 127.0.0.1 / ::1) unless --allow-remote;
 *   - refuses the test database unless --allow-test-db;
 *   - dry run unless --confirm. Secrets are never printed.
 */
import 'dotenv/config';
import { pathToFileURL } from 'url';
import mongoose from 'mongoose';
import {
  dateToIstDateKey,
  istDateKeyToDate,
  daysBetweenKeys,
} from '@mmp/shared';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { WorkItem } from '../src/modules/workItems/model.js';
import { ActivityEvent } from '../src/modules/activity/model.js';

export function hostsOf(uri) {
  const m = /^mongodb(?:\+srv)?:\/\/(?:[^@/]*@)?([^/?]+)/i.exec(String(uri || ''));
  if (!m) return [];
  return m[1]
    .split(',')
    .map((h) => (h.startsWith('[') ? h.slice(1, h.indexOf(']')) : h.replace(/:\d+$/, '')).toLowerCase());
}

export const dbNameOf = (uri) =>
  decodeURIComponent((/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]*)/i.exec(String(uri || '')) || [])[1] || '');

export const REFUSED_DATABASES = ['marketing_portal_test'];

export const isLocalUri = (uri) =>
  !/^mongodb\+srv:/i.test(String(uri || '')) && hostsOf(uri).length > 0 && hostsOf(uri).every((h) => ['localhost', '127.0.0.1', '::1'].includes(h));

export function parseArgs(argv = process.argv.slice(2)) {
  const flags = { confirm: false, dbName: null, allowRemote: false, allowTestDb: false };
  for (const arg of argv) {
    if (arg === '--confirm') flags.confirm = true;
    else if (arg === '--allow-remote') flags.allowRemote = true;
    else if (arg === '--allow-test-db') flags.allowTestDb = true;
    else if (arg.startsWith('--db-name=')) flags.dbName = arg.slice('--db-name='.length).trim();
    else throw new Error(`Unknown option: ${arg}`);
  }
  return flags;
}

export function checkTarget({ uri, flags }) {
  if (!/^mongodb(\+srv)?:\/\//i.test(String(uri || ''))) {
    throw new Error('Refusing: MONGODB_URI is not a valid MongoDB URI.');
  }
  const dbName = dbNameOf(uri);
  if (!dbName) {
    throw new Error('Refusing: MONGODB_URI does not specify a database name.');
  }
  if (!flags.dbName) {
    throw new Error(`Refusing: --db-name must be passed explicitly (expected "${dbName}").`);
  }
  if (flags.dbName !== dbName) {
    throw new Error(`Refusing: --db-name="${flags.dbName}" does not match URI database "${dbName}".`);
  }
  if (REFUSED_DATABASES.includes(dbName) && !flags.allowTestDb) {
    throw new Error(`Refusing: "${dbName}" is the test database. Add --allow-test-db only when testing.`);
  }
  const remote = !isLocalUri(uri);
  const host = hostsOf(uri).join(',');
  if (remote && !flags.allowRemote) {
    throw new Error(`Refusing: "${host}" is a remote database. Add --allow-remote --db-name=${dbName} if this is the one to repair.`);
  }
  return { dbName, host, remote };
}

const INTENTIONAL_PIECE_ACTIONS = [
  'content_piece.rescheduled',
  'row.edited_after_approval',
  'row.edit_approved',
];

export async function repairStepDeadlines({
  confirm = false,
  log = console.log,
  table = console.table,
} = {}) {
  const pieces = await ContentPiece.find({
    'stagePlan.0': { $exists: true },
  })
    .select('_id topic stagePlan')
    .lean();

  const pieceMap = new Map(pieces.map((p) => [String(p._id), p]));
  const pieceIds = pieces.map((p) => p._id);

  if (pieceIds.length === 0) {
    log('No content pieces with stagePlan found. 0 steps to repair.');
    return { scanned: 0, mismatched: 0, skippedEdited: 0, fixed: 0, rows: [] };
  }

  const steps = await WorkItem.find({
    contentPieceId: { $in: pieceIds },
  })
    .select('_id contentPieceId stageKey deadline dueDate')
    .lean();

  const stepIds = steps.map((s) => s._id);

  // Check ActivityEvent for intentional edits on steps or their parent content pieces
  const editEvents = await ActivityEvent.find({
    $or: [
      {
        entityType: 'work_item',
        entityId: { $in: [...stepIds, ...stepIds.map(String)] },
        action: 'work_item.deadline_changed',
      },
      {
        entityType: 'content_piece',
        entityId: { $in: [...pieceIds, ...pieceIds.map(String)] },
        action: { $in: INTENTIONAL_PIECE_ACTIONS },
      },
    ],
  })
    .select('entityType entityId action')
    .lean();

  const editedStepIds = new Set(
    editEvents.filter((e) => e.entityType === 'work_item').map((e) => String(e.entityId))
  );
  const editedPieceIds = new Set(
    editEvents.filter((e) => e.entityType === 'content_piece').map((e) => String(e.entityId))
  );

  const rows = [];
  let mismatched = 0;
  let skippedEdited = 0;
  let fixed = 0;

  for (const step of steps) {
    const piece = pieceMap.get(String(step.contentPieceId));
    if (!piece) continue;
    const planned = (piece.stagePlan || []).find((sp) => sp.stageKey === step.stageKey);
    if (!planned?.dueDate) continue;

    const plannedKey = dateToIstDateKey(planned.dueDate);
    const actualKey = dateToIstDateKey(step.deadline || step.dueDate);
    if (!plannedKey || !actualKey || plannedKey === actualKey) continue;

    const diffDays = daysBetweenKeys(plannedKey, actualKey);
    // Only fix steps shifted by +-1 day (time-zone shift)
    if (diffDays === null || Math.abs(diffDays) !== 1) continue;

    mismatched++;

    if (editedStepIds.has(String(step._id)) || editedPieceIds.has(String(piece._id))) {
      skippedEdited++;
      continue;
    }

    const targetDate = istDateKeyToDate(plannedKey);
    rows.push({
      stepId: String(step._id),
      topic: piece.topic,
      stageKey: step.stageKey,
      beforeDeadline: actualKey,
      afterDeadline: plannedKey,
      shiftDays: diffDays,
      status: confirm ? 'FIXED' : 'WOULD_FIX',
    });

    if (confirm) {
      await WorkItem.updateOne(
        { _id: step._id },
        { $set: { deadline: targetDate, dueDate: targetDate } }
      );
      fixed++;
    }
  }

  if (rows.length > 0) {
    table(rows);
  }
  log(
    `Summary: scanned=${steps.length}, tzMismatched=${mismatched}, skippedEdited=${skippedEdited}, ${
      confirm ? `fixed=${fixed}` : `wouldFix=${rows.length} (dry-run)`
    }`
  );

  return {
    scanned: steps.length,
    mismatched,
    skippedEdited,
    fixed: confirm ? fixed : 0,
    wouldFix: rows.length,
    rows,
  };
}

export async function run({
  argv = process.argv.slice(2),
  uri = process.env.MONGODB_URI,
  log = console.log,
  table = console.table,
} = {}) {
  const flags = parseArgs(argv);
  const { dbName, host } = checkTarget({ uri, flags });

  log(
    flags.confirm
      ? `REPAIR MODE (writing changes to ${dbName} on ${host})`
      : `DRY RUN (read-only; add --confirm to apply fixes to ${dbName} on ${host})`
  );

  mongoose.set('autoIndex', false);
  mongoose.set('autoCreate', false);
  const wasConnected = mongoose.connection.readyState === 1;
  if (!wasConnected) {
    await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 15000 });
  }
  try {
    return await repairStepDeadlines({ confirm: flags.confirm, log, table });
  } finally {
    if (!wasConnected) {
      await mongoose.disconnect();
    }
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  run().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}
