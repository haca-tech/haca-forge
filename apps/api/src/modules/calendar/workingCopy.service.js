import crypto from 'crypto';
import mongoose from 'mongoose';
import { CALENDAR_KEYS, isMonthKey } from '@mmp/shared';
import { ImportDraft } from './importDraft.model.js';
import { saveGridRows, fileToGridRows, GRID_MAX_ROWS } from './planGrid.service.js';
import { assertPlanEditor } from './editRequest.service.js';
import { hasPermission } from '../../lib/roleAccess.js';

/**
 * The planner's working copy (ImportDraft): rows not yet in the plan, saved as they are edited, so
 * nothing is lost on reload or navigation. The browser checks them live with the shared rules; the
 * API checks them again when they are saved into the plan (saveGridRows, the authoritative path).
 */

const MAX_BYTES = 2 * 1024 * 1024;
const ORIGINS = ['upload', 'paste', 'typed'];

function httpError(status, code, message, extra = {}) {
  return Object.assign(new Error(message), { statusCode: status, code, ...extra });
}

const userIdOf = (user) => String(user?._id || user?.userId || user?.id || '');

function assertScope(user, calendar, month) {
  if (!hasPermission(user, 'calendar.plan')) throw httpError(403, 'FORBIDDEN_ROLE', 'Only SM Manager and Admin can prepare plans.');
  if (!CALENDAR_KEYS.includes(calendar)) throw httpError(400, 'INVALID_CALENDAR', `Unknown calendar "${calendar}".`);
  if (!isMonthKey(month)) throw httpError(400, 'INVALID_MONTH', 'Month must be YYYY-MM.');
}

/** The working copy as the browser reads it. */
function view(doc) {
  if (!doc) return null;
  return {
    _id: String(doc._id),
    calendar: doc.calendar,
    month: doc.month,
    planId: doc.planId ? String(doc.planId) : null,
    fileName: doc.fileName || '',
    version: doc.version,
    updatedAt: doc.updatedAt,
    rows: (doc.rows || []).map((r) => ({ key: r.key, cells: r.cells || {}, origin: r.origin || 'typed' })),
  };
}

/** Rows as sent by the browser: keys, plain cell objects, a size limit. */
function cleanRows(rows) {
  if (!Array.isArray(rows)) throw httpError(400, 'INVALID_ROWS', 'rows must be a list.');
  if (rows.length > GRID_MAX_ROWS) throw httpError(400, 'TOO_MANY_ROWS', `A working copy holds at most ${GRID_MAX_ROWS} rows.`);
  if (Buffer.byteLength(JSON.stringify(rows)) > MAX_BYTES) throw httpError(413, 'TOO_LARGE', 'The working copy is too large to save.');
  const seen = new Set();
  return rows.map((r) => {
    const key = String(r?.key || '').slice(0, 80);
    if (!key || seen.has(key)) throw httpError(400, 'INVALID_ROWS', 'Each row needs its own key.');
    seen.add(key);
    const cells = r?.cells && typeof r.cells === 'object' && !Array.isArray(r.cells) ? r.cells : {};
    return { key, cells, origin: ORIGINS.includes(r?.origin) ? r.origin : 'typed' };
  });
}

const filterOf = (user, calendar, month) => ({ userId: userIdOf(user), calendar, month });

export async function getWorkingCopy({ calendar = 'sm', month } = {}, user) {
  assertScope(user, calendar, month);
  return view(await ImportDraft.findOne(filterOf(user, calendar, month)).lean());
}

/**
 * Replace the rows (every autosave sends the whole working copy). `baseVersion` is the version the
 * browser last saw: an older one means another tab saved meanwhile (409 with the current copy).
 * No rows left: the working copy is removed.
 */
export async function putWorkingCopy({ calendar = 'sm', month, planId = null, rows, baseVersion, fileName } = {}, user) {
  assertScope(user, calendar, month);
  const clean = cleanRows(rows);
  const filter = filterOf(user, calendar, month);
  const current = await ImportDraft.findOne(filter).lean();
  if (current && baseVersion !== undefined && baseVersion !== null && Number(baseVersion) !== current.version) {
    throw httpError(409, 'VERSION_CONFLICT', 'This working copy was changed in another tab.', { details: { workingCopy: view(current) } });
  }
  if (!clean.length) {
    if (current) await ImportDraft.deleteOne({ _id: current._id });
    return null;
  }
  const set = { rows: clean, planId: planId && mongoose.isValidObjectId(planId) ? planId : current?.planId || null };
  if (fileName !== undefined) set.fileName = String(fileName || '').slice(0, 200);
  const doc = await ImportDraft.findOneAndUpdate(
    current ? { ...filter, version: current.version } : filter,
    { $set: set, $inc: { version: 1 } },
    { new: true, upsert: !current, setDefaultsOnInsert: true }
  ).lean();
  if (!doc) throw httpError(409, 'VERSION_CONFLICT', 'This working copy was changed in another tab.', { details: { workingCopy: view(await ImportDraft.findOne(filter).lean()) } });
  return view(doc);
}

/** An uploaded file's rows are added to the working copy (the file itself is not kept). */
export async function uploadToWorkingCopy({ buffer, mimetype = '', calendar = 'sm', month, planId = null, fileName = '' } = {}, user) {
  assertScope(user, calendar, month);
  const { parsed, rows } = await fileToGridRows(buffer, mimetype);
  const current = await ImportDraft.findOne(filterOf(user, calendar, month)).lean();
  const added = rows.map((r) => ({ key: `up-${crypto.randomUUID()}`, cells: r.cells, origin: 'upload' }));
  const workingCopy = await putWorkingCopy(
    { calendar, month, planId, rows: [...(current?.rows || []), ...added], baseVersion: current ? current.version : undefined, fileName },
    user
  );
  // Columns the plan does not use are named once, in a neutral note after the upload.
  return { workingCopy, added: added.length, upload: { layout: parsed.layout, rowCount: rows.length, unusedColumns: parsed.unusedColumns || [] } };
}

/**
 * Save the working copy's ready rows into the plan, from the copy stored here (never the file
 * again). The API checks every row with the shared rules; rows that pass become draft plan rows
 * and leave the working copy; rows with errors stay, with the API's messages.
 */
export async function saveReadyRows({ calendar = 'sm', month, planId = null, keys = null } = {}, user) {
  // Only the SM Manager saves rows into a plan (approvers and Admin: 403).
  assertPlanEditor(user, 'Only the SM Manager edits plan rows. Approvers approve them or request changes.');
  assertScope(user, calendar, month);
  const filter = filterOf(user, calendar, month);
  const current = await ImportDraft.findOne(filter).lean();
  if (!current || !current.rows.length) throw httpError(409, 'NOTHING_TO_SAVE', 'There is nothing in the working copy to save.');
  const wanted = Array.isArray(keys) && keys.length ? new Set(keys.map(String)) : null;
  const toSave = current.rows.filter((r) => !wanted || wanted.has(r.key));
  const result = await saveGridRows({ calendar, month, planId: planId || (current.planId ? String(current.planId) : undefined), rows: toSave.map((r) => ({ clientKey: r.key, cells: r.cells })) }, user);
  const savedKeys = new Set(result.results.filter((r) => r.status === 'saved').map((r) => r.clientKey));
  const left = current.rows.filter((r) => !savedKeys.has(r.key));
  let workingCopy = null;
  if (left.length) {
    const doc = await ImportDraft.findOneAndUpdate(
      { _id: current._id, version: current.version },
      { $set: { rows: left, planId: result.plan?._id || current.planId || null }, $inc: { version: 1 } },
      { new: true }
    ).lean();
    workingCopy = view(doc || (await ImportDraft.findById(current._id).lean()));
  } else {
    await ImportDraft.deleteOne({ _id: current._id });
  }
  return { result, workingCopy };
}

export async function discardWorkingCopy({ calendar = 'sm', month } = {}, user) {
  assertScope(user, calendar, month);
  const res = await ImportDraft.deleteOne(filterOf(user, calendar, month));
  return { discarded: res.deletedCount > 0 };
}
