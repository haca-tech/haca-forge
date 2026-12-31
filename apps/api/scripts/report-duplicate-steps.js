#!/usr/bin/env node
/**
 * READ-ONLY report: plan rows whose work has the same step (stage) more than once.
 *
 * It only reads (find, aggregate, countDocuments). It never writes, creates indexes or collections.
 * By default it refuses to run unless the database user is read-only, so a mistake cannot write.
 *
 * Connection: the REPORT_MONGODB_URI environment variable only (never .env, never MONGODB_URI, never
 * an argument). The connection string is never printed.
 *
 *   node apps/api/scripts/report-duplicate-steps.js [--json <file>] [--row "<topic text>"] [--allow-write-user]
 *
 *   --json <file>       also write the full report as JSON (keep it outside the repo)
 *   --row "<text>"      the row whose approval history to show (default: "Data project presentation")
 *   --allow-write-user  run even if the database user can write (the script still only reads)
 *
 * The report itself is built by src/modules/maintenance/duplicateStepsReport.js (TEMPORARY), the
 * same function the admin route GET /api/admin/maintenance/duplicate-steps uses. The read-only user
 * check below stays in this script only.
 */
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import mongoose from 'mongoose';
import { buildDuplicateStepsReport, formatDuplicateStepsReport, DEFAULT_ROW_TEXT } from '../src/modules/maintenance/duplicateStepsReport.js';

const WRITE_ACTIONS = new Set(['insert', 'update', 'remove', 'createIndex', 'dropIndex', 'createCollection', 'dropCollection', 'dropDatabase', 'renameCollectionSameDB', 'collMod', 'convertToCapped', 'bypassDocumentValidation']);

export function parseReportArgs(args) {
  const opt = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  return { jsonOut: opt('--json'), rowText: opt('--row') || DEFAULT_ROW_TEXT, allowWriteUser: args.includes('--allow-write-user') };
}

async function assertReadOnly(db, uri, allowWriteUser) {
  const status = await db.command({ connectionStatus: 1, showPrivileges: true });
  const info = status.authInfo || {};
  if (!(info.authenticatedUsers || []).length) {
    const local = /^mongodb:\/\/(127\.0\.0\.1|localhost)[:/]/.test(uri);
    if (!local && !allowWriteUser) throw new Error('Could not confirm a read-only user (no authenticated user). Stopped before reading.');
    return 'local, no authentication';
  }
  const writes = new Set();
  for (const p of info.authenticatedUserPrivileges || []) for (const a of p.actions || []) if (WRITE_ACTIONS.has(a)) writes.add(a);
  if (writes.size && !allowWriteUser) {
    throw new Error(`This database user can write (${[...writes].slice(0, 4).join(', ')}…). Use a read-only user. Stopped before reading.`);
  }
  return writes.size ? 'user CAN write (allowed by flag; this script still only reads)' : 'read-only user';
}

/** Connect, check the user, build and print the report. Returns the report object. */
export async function runReport({ argv = process.argv.slice(2), uri = process.env.REPORT_MONGODB_URI, log = console.log } = {}) {
  const { jsonOut, rowText, allowWriteUser } = parseReportArgs(argv);
  if (!uri) throw Object.assign(new Error('Set REPORT_MONGODB_URI (a read-only database user). Nothing was read.'), { exitCode: 2 });
  const conn = await mongoose.createConnection(uri, { autoIndex: false, autoCreate: false, readPreference: 'secondaryPreferred', appName: 'report-duplicate-steps' }).asPromise();
  try {
    const db = conn.db;
    const access = await assertReadOnly(db, uri, allowWriteUser);
    log(`Database: ${db.databaseName} (${access}). Read only.\n`);
    const out = await buildDuplicateStepsReport(db, { rowText, access });
    for (const line of formatDuplicateStepsReport(out, { rowText })) log(line);
    if (jsonOut) {
      fs.writeFileSync(jsonOut, JSON.stringify(out, null, 2));
      log(`Full report written to ${jsonOut}`);
    }
    return out;
  } finally {
    await conn.close().catch(() => {});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runReport().catch((err) => {
    // Never echo the connection string (driver errors can include the host; not the password).
    console.error(`Stopped: ${String(err.message || err).replace(/mongodb(\+srv)?:\/\/[^\s]+/g, 'mongodb://<hidden>')}`);
    process.exitCode = err.exitCode || 1;
  });
}
