import mongoose from 'mongoose';
import { dateKeyOf, isStepStarted } from '@mmp/shared';
import * as contentPieceService from './contentPiece.service.js';
import { ContentPiece } from './contentPiece.model.js';
import { WorkItem } from '../workItems/model.js';
import { OWNER_FIELD_BY_STAGE } from './planGrid.service.js';
import { assertPlanEditor, requestRowCellsEdit, requestStepSkip } from './editRequest.service.js';

/**
 * Tracker writes on a post (reschedule, skip, reassign, deadline). Only the SM Manager; on an
 * approved post each one is an edit request with a reason (body.reason), checked by the plan
 * rules and applied only when the calendar's approver approves it (202 { editRequested: true }).
 * Returns the approved row, or null when the post is not approved (the direct change applies).
 */
async function approvedPostFor(req) {
  assertPlanEditor(req.user);
  if (!mongoose.isValidObjectId(String(req.params.id))) return null;
  const piece = await ContentPiece.findById(req.params.id).select('rowStatus').lean();
  return piece?.rowStatus === 'approved' ? piece : null;
}

/** The stage key from the path: a step key, or (older screens) the step's id. */
async function stageKeyOf(pieceId, value) {
  if (mongoose.isValidObjectId(String(value))) {
    const step = await WorkItem.findOne({ _id: value, contentPieceId: pieceId }).select('stageKey').lean();
    if (step?.stageKey) return step.stageKey;
  }
  return value;
}

export async function listPieces(req, res, next) {
  try {
    const pieces = await contentPieceService.listContentPieces(req.query, req.user);
    res.json({ data: pieces });
  } catch (err) {
    next(err);
  }
}

export async function recommendOwners(req, res, next) {
  try {
    const { pieceId, contentPieceId } = req.body;
    const targetId = pieceId || contentPieceId;
    if (!targetId) {
      return res.status(400).json({
        error: { code: 'ID_REQUIRED', message: 'pieceId or contentPieceId is required.' },
      });
    }
    const recommendations = await contentPieceService.recommendOwnersForPiece(
      targetId,
      req.user
    );
    res.json({ data: recommendations });
  } catch (err) {
    next(err);
  }
}

export async function assignStages(req, res, next) {
  try {
    const { assignments } = req.body;
    if (!Array.isArray(assignments) || assignments.length === 0) {
      return res.status(400).json({
        error: { code: 'INVALID_INPUT', message: 'Array of stage assignments is required.' },
      });
    }
    const results = await contentPieceService.assignStages(assignments, req.user);
    res.json({ success: true, data: results });
  } catch (err) {
    next(err);
  }
}

export async function reschedulePiece(req, res, next) {
  try {
    const { postingDate, shiftUnstartedStages } = req.body;
    if (!postingDate) {
      return res.status(400).json({
        error: { code: 'DATE_REQUIRED', message: 'postingDate is required.' },
      });
    }
    if (await approvedPostFor(req)) {
      const cells = { postingDate: dateKeyOf(postingDate) };
      // Keep the steps where they are (no shift): their current deadlines are sent as typed.
      if (shiftUnstartedStages === false) {
        const steps = await WorkItem.find({ contentPieceId: req.params.id }).select('stageKey status startedAt dueDate').lean();
        const pinned = Object.fromEntries(steps.filter((w) => !isStepStarted(w) && w.dueDate).map((w) => [w.stageKey, dateKeyOf(w.dueDate)]));
        if (Object.keys(pinned).length) cells.deadlines = pinned;
      }
      return res.status(202).json({ data: await requestRowCellsEdit(req.params.id, cells, req.body.reason, req.user, 'tracker') });
    }
    const piece = await contentPieceService.rescheduleContentPiece(
      req.params.id,
      { postingDate, shiftUnstartedStages },
      req.user
    );
    res.json({ data: { ...piece.toObject(), editRequested: false } });
  } catch (err) {
    next(err);
  }
}

export async function skipStage(req, res, next) {
  try {
    const { isSkipped } = req.body;
    const approved = await approvedPostFor(req);
    const stageKey = await stageKeyOf(req.params.id, req.params.stageKey);
    if (approved) {
      return res.status(202).json({ data: await requestStepSkip(req.params.id, stageKey, isSkipped !== false, req.body.reason, req.user) });
    }
    const stage = await contentPieceService.skipOrRestoreStage(
      req.params.id,
      stageKey,
      isSkipped !== false,
      req.user
    );
    res.json({ data: { ...stage.toObject(), editRequested: false } });
  } catch (err) {
    next(err);
  }
}

export async function reassignStage(req, res, next) {
  try {
    const { stageKey, newOwnerId, overrideReason } = req.body;
    if (await approvedPostFor(req)) {
      const field = OWNER_FIELD_BY_STAGE[stageKey];
      if (!field) return res.status(400).json({ error: { code: 'INVALID_STAGE', message: `Unknown step "${stageKey}".` } });
      const reason = req.body.reason ?? overrideReason;
      return res.status(202).json({ data: await requestRowCellsEdit(req.params.id, { [`${field}Id`]: newOwnerId }, reason, req.user, 'tracker') });
    }
    const stage = await contentPieceService.reassignStage(
      req.params.id,
      { stageKey, newOwnerId, overrideReason },
      req.user
    );
    res.json({ success: true, data: { ...stage.toObject(), editRequested: false } });
  } catch (err) {
    next(err);
  }
}

export async function changeDeadline(req, res, next) {
  try {
    const { stageKey, newDeadline } = req.body;
    if (await approvedPostFor(req)) {
      const due = dateKeyOf(newDeadline);
      if (!due) return res.status(400).json({ error: { code: 'INVALID_DATE', message: 'Choose a deadline date.' } });
      return res.status(202).json({ data: await requestRowCellsEdit(req.params.id, { deadlines: { [stageKey]: due } }, req.body.reason, req.user, 'tracker') });
    }
    const stage = await contentPieceService.changeStageDeadline(
      req.params.id,
      { stageKey, newDeadline },
      req.user
    );
    res.json({ success: true, data: { ...stage.toObject(), editRequested: false } });
  } catch (err) {
    next(err);
  }
}

export async function getPiece(req, res, next) {
  try {
    const { getContentPieceForViewer } = await import('./contentPiece.read.js');
    res.json(await getContentPieceForViewer(req.params.id, req.user));
  } catch (err) {
    next(err);
  }
}
