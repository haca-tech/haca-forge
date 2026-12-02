import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { requirePermission, requireAnyPermission } from '../../middleware/requirePermission.js';
import * as contentPieceController from './contentPiece.controller.js';

const router = Router();

router.use(authenticate);

router.get(
  '/',
  requireAnyPermission('calendar.plan', 'calendar.approve', 'calendar.view'),
  contentPieceController.listPieces
);

// One piece with its steps' approved outputs; access is checked inside (Phase 3 rules).
router.get('/:id', contentPieceController.getPiece);

router.post(
  '/recommend-owners',
  requireAnyPermission('calendar.plan', 'assignment.override'),
  contentPieceController.recommendOwners
);

router.post(
  '/assign',
  requirePermission('assignment.override'),
  contentPieceController.assignStages
);

router.post(
  '/confirm-assignments',
  requirePermission('assignment.override'),
  contentPieceController.assignStages
);

router.patch(
  '/:id/reschedule',
  requirePermission('calendar.plan'),
  contentPieceController.reschedulePiece
);

router.patch(
  '/:id/stages/:stageKey/skip',
  requirePermission('calendar.plan'),
  contentPieceController.skipStage
);

// Tracker writes: SM Manager only (approvers and Admin get 403 in the controller). On an approved
// post each one is an edit request with a reason, decided by the calendar's approver.
router.patch(
  '/:id/reassign',
  requirePermission('calendar.plan'),
  contentPieceController.reassignStage
);

router.patch(
  '/:id/deadline',
  requirePermission('calendar.plan'),
  contentPieceController.changeDeadline
);

export default router;
