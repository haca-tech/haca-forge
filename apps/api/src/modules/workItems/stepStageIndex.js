/**
 * The one-step-per-stage database rule (bug: duplicate workflow steps): the unique, partial index
 * ONE_STEP_PER_STAGE_INDEX on workitems, created by the app at startup in the background.
 *
 * - Before building, duplicate steps are counted; if any remain it is NOT built (a clear error is
 *   logged) and the app keeps running.
 * - If the build fails or the database refuses it, the reason is logged and the app keeps running.
 *   Startup never waits for it and never fails because of it.
 * - Safe on every restart and when two instances start together: an index with the same name and
 *   definition counts as done; a concurrent build that wins is detected after the fact.
 * - If an index with this name exists with a different definition, it is reported and NOTHING is
 *   changed. The existing non-unique index on the same keys is never touched.
 *
 * The status ("active", "not built", "failed" and the reason) is in the duplicate steps report.
 */
import mongoose from 'mongoose';
import { ONE_STEP_PER_STAGE_INDEX } from './model.js';
import { logger } from '../../lib/logger.js';

const { key: KEY, options: OPTIONS } = ONE_STEP_PER_STAGE_INDEX;
export const STEP_STAGE_INDEX_NAME = OPTIONS.name;

/** The last attempt in this process (the database itself says whether the index is there). */
let lastAttempt = null;
export function resetStepStageIndexAttempt() {
  lastAttempt = null;
}

const canon = (v) => JSON.stringify(v, Object.keys(v || {}).sort());
/** Same key (in order), unique, and the same partial filter. */
export function hasApprovedDefinition(ix) {
  if (!ix) return false;
  const sameKey = JSON.stringify(Object.entries(ix.key || {})) === JSON.stringify(Object.entries(KEY));
  return sameKey && ix.unique === true && canon(ix.partialFilterExpression) === canon(OPTIONS.partialFilterExpression);
}

const describeIndex = (ix) => `key ${JSON.stringify(ix.key)}, unique ${Boolean(ix.unique)}, filter ${JSON.stringify(ix.partialFilterExpression || null)}`;
const masked = (msg) => String(msg || 'unknown error').replace(/mongodb(\+srv)?:\/\/[^\s]+/g, 'mongodb://<hidden>').slice(0, 300);

/** Rows that still have a stage more than once (the index cannot be built while any exist). */
export async function countDuplicateStages(collection) {
  const [res] = await collection
    .aggregate([
      { $match: OPTIONS.partialFilterExpression },
      { $group: { _id: { row: '$contentPieceId', stage: '$stageKey' }, n: { $sum: 1 } } },
      { $match: { n: { $gt: 1 } } },
      { $count: 'groups' },
    ])
    .toArray();
  return res?.groups || 0;
}

async function existingIndex(collection) {
  try {
    return (await collection.indexes()).find((ix) => ix.name === STEP_STAGE_INDEX_NAME) || null;
  } catch (err) {
    if (err?.codeName === 'NamespaceNotFound' || err?.code === 26) return null; // no workitems collection yet
    throw err;
  }
}

/**
 * Create the index if it is safe to. Never throws: returns { status, reason } and logs.
 * status: 'active' | 'not built' | 'failed'.
 */
export async function ensureStepStageIndex({ db = mongoose.connection.db, log = logger } = {}) {
  const at = new Date();
  const done = (status, reason, level = 'info') => {
    lastAttempt = { status, reason, at };
    const line = `Database rule ${STEP_STAGE_INDEX_NAME}: ${status}${reason ? ` (${reason})` : ''}.`;
    if (level === 'error') log.error(line);
    else if (level === 'warn') log.warn(line);
    else log.info(line);
    return { status, reason };
  };
  try {
    const collection = db.collection('workitems');
    const existing = await existingIndex(collection);
    if (existing) {
      if (hasApprovedDefinition(existing)) return done('active', null);
      return done('failed', `an index named ${STEP_STAGE_INDEX_NAME} exists with a different definition (${describeIndex(existing)}); nothing was changed`, 'error');
    }
    const duplicates = await countDuplicateStages(collection);
    if (duplicates) {
      return done('not built', `${duplicates} row stage(s) still have more than one step; repair them first`, 'error');
    }
    try {
      await collection.createIndex(KEY, OPTIONS);
    } catch (err) {
      // Another instance may have built it at the same moment: what is there now decides.
      const now = await existingIndex(collection).catch(() => null);
      if (hasApprovedDefinition(now)) return done('active', null);
      const reason = err?.code === 11000 ? 'a duplicate step appeared while building; repair it first' : `the database refused the build: ${masked(err?.message)}`;
      return done('failed', reason, 'error');
    }
    const built = await existingIndex(collection);
    if (hasApprovedDefinition(built)) return done('active', null);
    return done('failed', 'the build reported success but the index is not there', 'error');
  } catch (err) {
    return done('failed', `could not check the index: ${masked(err?.message)}`, 'error');
  }
}

/** Start the build in the background (startup): returns at once, never rejects. */
export function startStepStageIndexBuild(opts) {
  const p = ensureStepStageIndex(opts).catch(() => {});
  return p;
}

/** The status for the report: what the database has now, else the last attempt in this process. */
export async function stepStageIndexStatus(db = mongoose.connection.db) {
  const definition = { key: KEY, ...OPTIONS };
  try {
    const collection = db.collection('workitems');
    const existing = await existingIndex(collection);
    if (existing && hasApprovedDefinition(existing)) return { name: STEP_STAGE_INDEX_NAME, status: 'active', reason: null, definition };
    if (existing) return { name: STEP_STAGE_INDEX_NAME, status: 'failed', reason: `an index named ${STEP_STAGE_INDEX_NAME} exists with a different definition (${describeIndex(existing)}); nothing was changed`, definition };
    if (lastAttempt && lastAttempt.status === 'failed') return { name: STEP_STAGE_INDEX_NAME, status: lastAttempt.status, reason: lastAttempt.reason, lastAttemptAt: lastAttempt.at, definition };
    const duplicates = await countDuplicateStages(collection);
    return { name: STEP_STAGE_INDEX_NAME, status: 'not built', reason: duplicates ? `${duplicates} row stage(s) still have more than one step` : 'not created yet; the app creates it when it starts', definition };
  } catch (err) {
    return { name: STEP_STAGE_INDEX_NAME, status: 'failed', reason: `could not read the index: ${masked(err?.message)}`, definition };
  }
}
