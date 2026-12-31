/**
 * TEMPORARY maintenance routes (duplicate workflow steps repair, see docs/PROGRESS.md).
 * Remove this file, its mount in server.js, the Settings button and the allow-list entry after the
 * repair and the unique step index are done.
 *
 * GET /api/admin/maintenance/duplicate-steps[?row=<topic text>]
 *   Admin role only (403 for everyone else), rate limited, read only. The report is the same one
 *   scripts/report-duplicate-steps.js prints (shared function). The only write is the audit log
 *   entry (activity event 'maintenance.duplicate_steps_report').
 */
import express from 'express';
import mongoose from 'mongoose';
import rateLimit from 'express-rate-limit';
import { env } from '../../config/env.js';
import { authenticate } from '../../middleware/auth.js';
import { logActivity } from '../activity/service.js';
import { requireAdminRole } from './access.js';
import { buildDuplicateStepsReport, DEFAULT_ROW_TEXT } from './duplicateStepsReport.js';

export const REPORT_LIMIT = { windowMs: 10 * 60 * 1000, max: 5 };

/** The report's rate limiter (off in tests unless asked for, like the other limiters). */
export function reportLimiter({ enabled = env.NODE_ENV !== 'test' } = {}) {
  if (!enabled) return (_req, _res, next) => next();
  return rateLimit({
    ...REPORT_LIMIT,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: { code: 'RATE_LIMIT_EXCEEDED', message: 'Too many report downloads. Try again in a few minutes.' } },
  });
}

const router = express.Router();

router.get('/duplicate-steps', authenticate, requireAdminRole, reportLimiter(), async (req, res, next) => {
  try {
    const rowText = typeof req.query.row === 'string' && req.query.row.trim() ? req.query.row.trim().slice(0, 200) : DEFAULT_ROW_TEXT;
    const report = await buildDuplicateStepsReport(mongoose.connection.db, { rowText, access: 'app route (read only)' });
    await logActivity({
      entityType: 'maintenance',
      entityId: 'duplicate-steps',
      actor: req.user,
      action: 'maintenance.duplicate_steps_report',
      metadata: { rowsWithRepeatedSteps: report.duplicateStageRows.length, duplicateRowGroups: report.duplicateRows.length },
    });
    res.json({ data: report });
  } catch (err) {
    next(err);
  }
});

export default router;
