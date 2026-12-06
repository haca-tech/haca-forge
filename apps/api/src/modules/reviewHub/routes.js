import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { requireAnyPermission } from '../../middleware/requirePermission.js';
import { stepTimeline } from './service.js';
import { reviewHubV2, reviewHubV2Counts } from './v2.service.js';

/** Review Hub (read-only): the v2 lists and counts, and one step's review timeline. */
const router = Router();
router.use(authenticate);
// Review text throughout: workers (feedback.respond, their own steps) and roles that read it.
router.use(requireAnyPermission('feedback.respond', 'feedback.view_all', 'review.read_all'));

// H1: one item shape for every hub item, lists and counts built by the same code. H4 removed the
// old list (GET /) and plan-request list (GET /requests); the menu badge reads /v2/counts.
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

// One step's review timeline (the hub's ▸ timeline and Review Studio's owner view).
router.get('/steps/:workItemId/timeline', async (req, res, next) => {
  try {
    res.json({ data: await stepTimeline(req.params.workItemId, req.user) });
  } catch (err) {
    next(err);
  }
});

export default router;
