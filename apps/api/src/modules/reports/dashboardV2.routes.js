import express from 'express';
import { authenticate } from '../../middleware/auth.js';
import { dashboardLeadership, dashboardSelf } from './dashboardV2.access.js';
import { dashboardList, dashboardMe, dashboardV2 } from './dashboardV2.service.js';

/**
 * Dashboard v2 (D1), API only: the live "right now" view on the reports engine's definitions.
 * Mounted at /api/dashboard/v2 before the old /api/dashboard (which stays as it is until D4).
 * - GET /           leadership (analytics.team or report.view); anyone else 404 (the Executive).
 * - GET /list?key=  the full list behind one right-now figure; same access.
 * - GET /me         any role that takes steps (and admin, who can own steps); only the caller's data.
 */
const router = express.Router();

router.use(authenticate);

router.get('/', dashboardLeadership, async (req, res, next) => {
  try {
    res.json({ success: true, data: await dashboardV2(req.query, req.user) });
  } catch (err) {
    next(err);
  }
});

router.get('/list', dashboardLeadership, async (req, res, next) => {
  try {
    res.json({ success: true, data: await dashboardList(req.query) });
  } catch (err) {
    next(err);
  }
});

router.get('/me', dashboardSelf, async (req, res, next) => {
  try {
    res.json({ success: true, data: await dashboardMe(req.query, req.user) });
  } catch (err) {
    next(err);
  }
});

export default router;
