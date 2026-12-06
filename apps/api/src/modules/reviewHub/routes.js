import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { requireAnyPermission } from '../../middleware/requirePermission.js';
import { planRequests, reviewInbox, stepTimeline } from './service.js';
import { reviewHubV2, reviewHubV2Counts } from './v2.service.js';

/** Review Hub (read-only): the inbox with tab counts, and one step's review timeline. */
const router = Router();
router.use(authenticate);
// Review text throughout: workers (feedback.respond, their own steps) and roles that read it.
router.use(requireAnyPermission('feedback.respond', 'feedback.view_all', 'review.read_all'));

router.get('/', async (req, res, next) => {
  try {
    res.json({ data: await reviewInbox(req.user, { tab: req.query.tab, q: req.query.q, calendar: req.query.calendar }) });
  } catch (err) {
    next(err);
  }
});

// H1: one item shape for every hub item, lists and counts built by the same code. The old routes
// above and below stay until H4.
router.get('/v2', async (req, res, next) => {
  try {
    res.json({ data: await reviewHubV2(req.user, req.query) });
  } catch (err) {
    next(err);
  }
});

router.get('/v2/counts', async (req, res, next) => {
  try {
    res.json({ data: await reviewHubV2Counts(req.user, req.query) });
  } catch (err) {
    next(err);
  }
});

// Pending edit, delete and move requests on plans (decided through the calendar-plans routes).
router.get('/requests', async (req, res, next) => {
  try {
    res.json({ data: await planRequests(req.user) });
  } catch (err) {
    next(err);
  }
});

router.get('/steps/:workItemId/timeline', async (req, res, next) => {
  try {
    res.json({ data: await stepTimeline(req.params.workItemId, req.user) });
  } catch (err) {
    next(err);
  }
});

export default router;
