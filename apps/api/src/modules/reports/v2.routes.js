import express from 'express';
import { authenticate } from '../../middleware/auth.js';
import { reportAccess } from './v2.access.js';
import { exportV2, reportV2, workDetailV2 } from './v2.service.js';
import { attachmentHeader, reportCsv, reportFileName } from './v2.csv.js';

/**
 * Reports engine (R1): one set of definitions (@mmp/shared reports.ts) for every report. New
 * routes beside the old /api/reports/*, which stay as they are until R6.
 */
const router = express.Router();

router.use(authenticate);

// Summary, breakdown, by calendar, trend, delay reasons and the works table (paged).
router.get('/', reportAccess, async (req, res, next) => {
  try {
    res.json({ success: true, data: await reportV2(req.query, req.reportAccess) });
  } catch (err) {
    next(err);
  }
});

// Export (R5): the same report with every work and, for each late or overdue work, its timeline.
// format=json (the print views) or csv (one row per work). Same access as the report.
router.get('/export', reportAccess, async (req, res, next) => {
  try {
    const format = req.query.format === undefined || req.query.format === '' ? 'json' : String(req.query.format);
    if (format !== 'json' && format !== 'csv') {
      return res.status(400).json({ error: { code: 'INVALID_PARAMS', message: 'format must be json or csv.', details: { field: 'format' } } });
    }
    const { causes, ...data } = await exportV2(req.query, req.reportAccess);
    if (format === 'json') return res.json({ success: true, data });
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', attachmentHeader(reportFileName(data)));
    res.setHeader('Cache-Control', 'no-store');
    return res.send(reportCsv({ ...data, causes }));
  } catch (err) {
    next(err);
  }
});

// One work's full step timeline: owner, dates, approval wait, delay reason, cause, where it is stuck.
router.get('/works/:id', reportAccess, async (req, res, next) => {
  try {
    res.json({ success: true, data: await workDetailV2(req.params.id, req.reportAccess) });
  } catch (err) {
    next(err);
  }
});

export default router;
