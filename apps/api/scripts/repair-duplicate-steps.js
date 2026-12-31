/**
 * TEMPORARY (duplicate workflow steps repair, see docs/PROGRESS.md). Remove after the repair.
 *
 * Command-line form of the admin Settings repair (same code: src/modules/maintenance/duplicateStepsRepair.js).
 * Removes the duplicate workflow steps of the plan rows you name (at most 25 at a time). Which copy is
 * kept, what changes on the kept steps and what is never touched: see that module.
 *
 * Usage (from apps/api; the connection string ONLY in REPAIR_MONGODB_URI, never printed):
 *   node scripts/repair-duplicate-steps.js --db-name=<db> --rows=<rowId,rowId,...>             preview (reads only)
 *   node scripts/repair-duplicate-steps.js --db-name=<db> --rows=<ids> --confirm [--backup=<file>]
 *   node scripts/repair-duplicate-steps.js --db-name=<db> --restore=<backup file>               preview of the undo
 *   node scripts/repair-duplicate-steps.js --db-name=<db> --restore=<backup file> --confirm     undo
 *   Options: --expected=<file> (compare with the file made from the report), --allow-remote, --allow-test-db.
 *
 * The database name must be given and match the connection string; it is printed first. The backup
 * file (written before the first change, and after every change) must be outside the repository.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import { previewRows, repairRows, restoreBackup, checkRowIds } from '../src/modules/maintenance/duplicateStepsRepair.js';

const { EJSON } = mongoose.mongo.BSON;
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const REFUSED_DATABASES = ['marketing_portal_test'];

export function parseRepairArgs(argv) {
  const f = { confirm: false, allowRemote: false, allowTestDb: false, dbName: null, rows: null, backup: null, restore: null, expected: null };
  for (const a of argv) {
    if (a === '--confirm') f.confirm = true;
    else if (a === '--allow-remote') f.allowRemote = true;
    else if (a === '--allow-test-db') f.allowTestDb = true;
    else if (a.startsWith('--db-name=')) f.dbName = a.slice(10).trim();
    else if (a.startsWith('--rows=')) f.rows = a.slice(7).split(',').map((s) => s.trim()).filter(Boolean);
    else if (a.startsWith('--backup=')) f.backup = a.slice(9).trim();
    else if (a.startsWith('--restore=')) f.restore = a.slice(10).trim();
    else if (a.startsWith('--expected=')) f.expected = a.slice(11).trim();
    else throw new Error(`Unknown option: ${a}`);
  }
  if (!f.restore && !(f.rows && f.rows.length)) throw new Error('Name the rows to repair: --rows=<rowId,rowId,...>');
  if (f.restore && f.rows) throw new Error('Use --rows or --restore, not both.');
  if (f.rows) f.rows = checkRowIds(f.rows);
  return f;
}

const dbNameOf = (uri) => (String(uri).match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?/]+)/) || [])[1] || null;
const isLocalUri = (uri) => {
  const hosts = (String(uri).match(/^mongodb(?:\+srv)?:\/\/(?:[^@/]*@)?([^/?]+)/) || [])[1] || '';
  return hosts.split(',').every((h) => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(h));
};

export function checkRepairTarget(uri, f) {
  if (!/^mongodb(\+srv)?:\/\//i.test(String(uri || ''))) throw new Error('Refusing: set REPAIR_MONGODB_URI to a MongoDB connection string.');
  const dbName = dbNameOf(uri);
  if (!dbName) throw new Error('Refusing: the connection string names no database.');
  if (!f.dbName) throw new Error(`Refusing: pass --db-name=${dbName} explicitly.`);
  if (f.dbName !== dbName) throw new Error(`Refusing: --db-name="${f.dbName}" does not match the connection string's database "${dbName}".`);
  if (REFUSED_DATABASES.includes(dbName) && !f.allowTestDb) throw new Error(`Refusing: "${dbName}" is the test database (add --allow-test-db only in tests).`);
  if (!isLocalUri(uri) && !f.allowRemote) throw new Error(`Refusing: a remote database. Add --allow-remote --db-name=${dbName} if this is the one to repair.`);
  return dbName;
}

/** The backup must be written outside the repository. */
export function backupPathFor(f, dbName) {
  const p = path.resolve(f.backup || path.join(os.homedir(), `repair-duplicate-steps-${dbName}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`));
  const rel = path.relative(REPO_ROOT, p);
  if (!rel.startsWith('..') && !path.isAbsolute(rel)) throw new Error('Refusing: the backup file must be outside the repository.');
  return p;
}

/** The backup as a file, rewritten (atomically) after every change. */
export function fileBackupStore(file) {
  let backup = null;
  const write = () => {
    fs.writeFileSync(`${file}.tmp`, EJSON.stringify(backup, null, 2, { relaxed: false }));
    fs.renameSync(`${file}.tmp`, file);
  };
  return {
    async start(b) {
      backup = b;
      write();
      return file;
    },
    async change(c) {
      backup.changes.push(c);
      write();
    },
  };
}

function printPreview(preview, log) {
  for (const r of preview.rows) {
    log(`Row ${r.rowId}${r.topic ? `  "${r.topic}"` : ''}: ${r.outcome}${r.differentFromReport ? '  DIFFERENT FROM REPORT' : ''}`);
    for (const s of r.keep) log(`  KEEP   ${s.stepId} ${String(s.stage).padEnd(7)} ${s.status} (${s.work})`);
    for (const s of r.remove) log(`  REMOVE ${s.stepId} ${String(s.stage).padEnd(7)} ${s.reason}`);
    for (const c of r.conflicts || []) log(`  BOTH HAVE WORK ${c.stage}: ${c.copies.map((x) => `${x.stepId} (${x.work})`).join(' | ')}`);
    for (const d of r.report.differences) log(`  ! ${d}`);
    if (r.after?.length) log(`  After: ${r.after.map((s) => `${s.stage} ${['Approved', 'Published'].includes(s.status) ? s.status : s.isLocked ? 'locked' : s.status}`).join(', ')}; ${r.progress.done} of ${r.progress.total} done`);
  }
  const s = preview.summary;
  log(`Rows to repair: ${s.toRepair} (keep ${s.keep}, remove ${s.remove}); nothing to do: ${s.nothingToDo}; left for you: ${s.leftForYou}; different from report: ${s.differentFromReport}.`);
}

export async function run({ argv = process.argv.slice(2), uri = process.env.REPAIR_MONGODB_URI, log = console.log } = {}) {
  const f = parseRepairArgs(argv);
  const dbName = checkRepairTarget(uri, f);
  const conn = await mongoose.createConnection(uri, { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 15000, appName: 'repair-duplicate-steps' }).asPromise();
  try {
    const db = conn.db;
    log(`Database: ${db.databaseName}`);
    if (f.restore) {
      const backup = EJSON.parse(fs.readFileSync(path.resolve(f.restore), 'utf8'), { relaxed: false });
      const result = await restoreBackup(db, backup, { confirm: f.confirm });
      for (const r of result.rows) log(`Row ${r.rowId}${r.topic ? `  "${r.topic}"` : ''}: ${r.outcome}${r.reasons.length ? ` (${r.reasons.join(' ')})` : ''}`);
      for (const a of result.actions) log(`  ${a}`);
      log(`${f.confirm ? 'Restored' : 'Would restore (add --confirm)'} ${result.restored}; rows skipped because they changed since the repair: ${result.rows.filter((r) => r.outcome === 'skipped_changed').length}.`);
      return { restore: result };
    }
    const expected = f.expected ? JSON.parse(fs.readFileSync(path.resolve(f.expected), 'utf8')) : null;
    log(f.confirm ? 'REPAIR (writes; a backup is saved first)' : 'PREVIEW (reads only; add --confirm to repair)');
    const preview = await previewRows(db, f.rows, { expected });
    printPreview(preview, log);
    if (!f.confirm || !preview.summary.toRepair) return { preview };
    const file = backupPathFor(f, dbName);
    const fingerprints = Object.fromEntries(preview.rows.filter((r) => r.outcome === 'repair').map((r) => [r.rowId, r.fingerprint]));
    const result = await repairRows(db, f.rows, { fingerprints, store: fileBackupStore(file) });
    for (const r of result.results) log(`Row ${r.rowId}: ${r.outcome}${r.note ? ` (${r.note})` : ''}${r.progress ? `; ${r.progress.done} of ${r.progress.total} done` : ''}`);
    log(`Still pointing at a removed step: ${result.stillPointingAtRemoved.length}.`);
    if (result.backupId) log(`Backup: ${file}. Undo with --restore=<that file>.`);
    return { preview, result, backupFile: result.backupId ? file : null };
  } finally {
    await conn.close();
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  run().catch((err) => {
    console.error(`Stopped: ${String(err.message || err).replace(/mongodb(\+srv)?:\/\/[^\s]+/g, 'mongodb://<hidden>')}`);
    process.exit(1);
  });
}
