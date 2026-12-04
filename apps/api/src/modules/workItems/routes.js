import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { requirePermission, requireAnyPermission } from '../../middleware/requirePermission.js';
import { validate } from '../../middleware/validate.js';
import {
  workItemCreateSchema,
  workItemUpdateSchema,
  workItemTransitionSchema,
} from '@mmp/shared';
import * as workItemController from './controller.js';
import { workItemParam } from './access.js';

const router = Router();

router.use(authenticate);

// Every :id route on this router, including those added by submissions and media.
router.param('id', workItemParam);
router.param('stageItemId', workItemParam);

// Special Aggregated Endpoints (mounted before /:id)
router.get('/my-work', requirePermission('work.update.own'), workItemController.getMyWork);
router.get('/calendar', requireAnyPermission('work.request', 'work.update.own', 'work.view_all'), workItemController.getCalendarWorkItems);
router.get('/todo', requireAnyPermission('work.request', 'work.update.own', 'work.view_all'), workItemController.getTodoItems);
// Pause requests waiting for a decision (leads: their calendars; admin and read-only heads: all; others: their own).
router.get('/pause-requests', workItemController.listPauseRequests);

// Work Items CRUD & Queries
router.get('/', requireAnyPermission('work.request', 'work.update.own', 'work.view_all'), workItemController.listWorkItems);
// For the submit dialog: is a submission now late, the upstream delay, the last reason given.
router.get('/:id/delay-context', requireAnyPermission('work.request', 'work.update.own', 'work.view_all'), workItemController.getDelayContext);
router.get('/:id/activity', requireAnyPermission('work.request', 'work.update.own', 'work.view_all'), workItemController.getWorkItemActivities);
router.get('/:id', requireAnyPermission('work.request', 'work.update.own', 'work.view_all'), workItemController.getWorkItem);

router.post(
  '/',
  requirePermission('work.create'),
  validate(workItemCreateSchema),
  workItemController.createWorkItem
);

router.patch(
  '/:id',
  requirePermission('work.update.own'),
  workItemController.guardWorkItemPatch,
  validate(workItemUpdateSchema),
  workItemController.updateWorkItem
);

// Central State Machine Transition
router.post(
  '/:id/transition',
  requirePermission('work.update.own'),
  validate(workItemTransitionSchema),
  workItemController.transitionWorkItem
);

router.delete('/:id', requirePermission('work.create'), workItemController.deleteWorkItem);

// Pause with lead approval (rules in pause.service.js: owner requests and cancels; the step's lead decides;
// the owner, the lead or admin resumes).
router.post('/:id/pause-request', workItemController.requestPause);
router.post('/:id/pause-request/cancel', workItemController.cancelPauseRequest);
router.post('/:id/pause-request/decide', workItemController.decidePauseRequest);
router.post('/:id/resume', workItemController.resumeStep);

// Help requests (rules in help.service.js: the owner asks one person; the asker, the helper,
// leads, SM Managers and admin reply and resolve; read-only heads read; other workers get 404).
// They never pause or block the step and never change work time.
router.get('/:id/help-requests', workItemController.listHelpRequests);
router.post('/:id/help-requests', workItemController.createHelpRequest);
router.post('/:id/help-requests/:helpId/replies', workItemController.replyToHelpRequest);
router.post('/:id/help-requests/:helpId/resolve', workItemController.resolveHelpRequest);

export default router;
