/**
 * TEMPORARY maintenance routes (duplicate workflow steps repair, see docs/PROGRESS.md).
 * Remove this file, its mount in server.js, the Settings panel and the allow-list entries after the
 * repair and the unique step index are done.
 *
 * Every route: the admin role only (403 for everyone else), rate limited, recorded in the audit log.
 *   GET  /duplicate-steps[?row=<topic text>]       the read-only report (same as the report script)
 *   GET  /duplicate-steps/index-status              the one-step-per-stage database rule: active / not built / failed
 *   POST /duplicate-steps/preview                   { rowIds, expected? } reads only; compares with the report file
 *   POST /duplicate-steps/repair                    { rowIds, fingerprints } at most 25 rows; backup first
 *   GET  /duplicate-steps/backups/:id               the backup of a repair (JSON download)
 *   POST /duplicate-steps/backups/:id/restore       { confirm } undo a repair (dry run unless confirm)
 */
import express from 'express';
import mongoose from 'mongoose';
import rateLimit from 'express-rate-limit';
import { env } from '../../config/env.js';
import { authenticate } from '../../middleware/auth.js';
import { logActivity } from '../activity/service.js';
import { requireAdminRole } from './access.js';
import { buildDuplicateStepsReport, DEFAULT_ROW_TEXT } from './duplicateStepsReport.js';
import { stepStageIndexStatus } from '../workItems/stepStageIndex.js';
import { previewRows, repairRows, restoreBackup, databaseBackupStore, checkRowIds, BACKUP_COLLECTION } from './duplicateStepsRepair.js';

export const REPORT_LIMIT = { windowMs: 10 * 60 * 1000, max: 5 };
export const PREVIEW_LIMIT = { windowMs: 10 * 60 * 1000, max: 30 };
export const STATUS_LIMIT = { windowMs: 10 * 60 * 1000, max: 60 };
export const REPAIR_LIMIT = { windowMs: 10 * 60 * 1000, max: 10 };

/** A rate limiter (off in tests unless asked for, like the other limiters). */
export function reportLimiter({ enabled = env.NODE_ENV !== 'test', limit = REPORT_LIMIT } = {}) {
  if (!enabled) return (_req, _res, next) => next();
  return rateLimit({
    ...limit,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: { code: 'RATE_LIMIT_EXCEEDED', message: 'Too many maintenance requests. Try again in a few minutes.' } },
  });
}

const badRequest = (res, message) => res.status(400).json({ error: { code: 'VALIDATION_ERROR', message } });
const audit = (req, action, metadata) => logActivity({ entityType: 'maintenance', entityId: 'duplicate-steps', actor: req.user, action, metadata });
const db = () => mongoose.connection.db;
const backupIdOf = (id) => (mongoose.isValidObjectId(id) && String(new mongoose.Types.ObjectId(id)) === id ? new mongoose.Types.ObjectId(id) : null);

const router = express.Router();
const guard = [authenticate, requireAdminRole];

router.get('/duplicate-steps', ...guard, reportLimiter(), async (req, res, next) => {
  try {
    const rowText = typeof req.query.row === 'string' && req.query.row.trim() ? req.query.row.trim().slice(0, 200) : DEFAULT_ROW_TEXT;
    const report = await buildDuplicateStepsReport(db(), { rowText, access: 'app route (read only)' });
    await audit(req, 'maintenance.duplicate_steps_report', { rowsWithRepeatedSteps: report.duplicateStageRows.length, duplicateRowGroups: report.duplicateRows.length });
    res.json({ data: report });
  } catch (err) {
    next(err);
  }
});

router.get('/duplicate-steps/index-status', ...guard, reportLimiter({ limit: STATUS_LIMIT }), async (req, res, next) => {
  try {
    const status = await stepStageIndexStatus(db());
    await audit(req, 'maintenance.duplicate_steps_index_status', { status: status.status });
    res.json({ data: status });
  } catch (err) {
    next(err);
  }
});

router.post('/duplicate-steps/preview', ...guard, reportLimiter({ limit: PREVIEW_LIMIT }), async (req, res, next) => {
  try {
    const { rowIds, expected = null } = req.body || {};
    let ids;
    try {
      ids = checkRowIds(rowIds);
    } catch (e) {
      return badRequest(res, e.message);
    }
    if (expected && !Array.isArray(expected.items)) return badRequest(res, 'The report file has no rows (items).');
    const preview = await previewRows(db(), ids, { expected });
    await audit(req, 'maintenance.duplicate_steps_preview', { rows: ids.length, ...preview.summary });
    return res.json({ data: preview });
  } catch (err) {
    return next(err);
  }
});

router.post('/duplicate-steps/repair', ...guard, reportLimiter({ limit: REPAIR_LIMIT }), async (req, res, next) => {
  try {
    const { rowIds, fingerprints } = req.body || {};
    let ids;
    try {
      ids = checkRowIds(rowIds);
    } catch (e) {
      return badRequest(res, e.message);
    }
    if (!fingerprints || typeof fingerprints !== 'object') return badRequest(res, 'Preview the rows first.');
    const store = databaseBackupStore(db(), { actorId: req.user._id });
    const result = await repairRows(db(), ids, { fingerprints, store });
    await audit(req, 'maintenance.duplicate_steps_repair', { backupId: result.backupId, ...result.summary, rows: result.results.map((r) => ({ rowId: r.rowId, outcome: r.outcome, removed: r.removed || 0 })) });
    return res.json({ data: result });
  } catch (err) {
    return next(err);
  }
});

router.get('/duplicate-steps/backups/:id', ...guard, reportLimiter({ limit: PREVIEW_LIMIT }), async (req, res, next) => {
  try {
    const id = backupIdOf(req.params.id);
    const backup = id && (await db().collection(BACKUP_COLLECTION).findOne({ _id: id }));
    if (!backup) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'No such backup.' } });
    await audit(req, 'maintenance.duplicate_steps_backup_download', { backupId: String(id) });
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.send(mongoose.mongo.BSON.EJSON.stringify({ data: backup }, { relaxed: false }));
  } catch (err) {
    return next(err);
  }
});

router.post('/duplicate-steps/backups/:id/restore', ...guard, reportLimiter({ limit: REPAIR_LIMIT }), async (req, res, next) => {
  try {
    const id = backupIdOf(req.params.id);
    const backup = id && (await db().collection(BACKUP_COLLECTION).findOne({ _id: id }));
    if (!backup) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'No such backup.' } });
    const confirm = req.body?.confirm === true;
    const result = await restoreBackup(db(), backup, { confirm });
    if (confirm) await db().collection(BACKUP_COLLECTION).updateOne({ _id: id }, { $push: { restoredAt: new Date() } });
    await audit(req, 'maintenance.duplicate_steps_restore', { backupId: String(id), confirm, restored: result.restored, conflicts: result.conflicts.length });
    return res.json({ data: { backupId: String(id), ...result } });
  } catch (err) {
    return next(err);
  }
});

export default router;
