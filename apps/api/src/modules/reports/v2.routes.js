import express from 'express';
import { authenticate } from '../../middleware/auth.js';
import { reportAccess } from './v2.access.js';
import { reportV2, workDetailV2 } from './v2.service.js';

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

// One work's full step timeline: owner, dates, approval wait, delay reason, cause, where it is stuck.
router.get('/works/:id', reportAccess, async (req, res, next) => {
  try {
    res.json({ success: true, data: await workDetailV2(req.params.id, req.reportAccess) });
  } catch (err) {
    next(err);
  }
});

export default router;
