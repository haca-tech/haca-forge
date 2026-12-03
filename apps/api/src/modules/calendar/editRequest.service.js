/**
 * Edit requests on approved plan rows (and plan moves).
 *
 * Rule: only the SM Manager edits plan rows (editsPlans). Once a row is approved, any change to it
 * (fields, workflow, owners, deadlines, skipping a step, deleting the post, moving its plan to
 * another calendar) is a request with a reason. Nothing on the row or its steps changes until the
 * calendar's approver approves it; then it is applied with the existing code (reassign notices,
 * deadline changes, replacing the steps). The approver can instead request changes (with a
 * comment); the SM Manager replaces (resubmits) or withdraws the request.
 *
 * Started work is locked for everyone: a started step's owner, deadline and the row's workflow
 * never change through a request (checked when it is sent and again when it is approved).
 */
import mongoose from 'mongoose';
import { EDIT_REQUEST_REASON_MIN, isStepStarted, planMonthKey } from '@mmp/shared';
import { ContentPiece } from './contentPiece.model.js';
import { CalendarPlan } from './plan.model.js';
import { WorkItem } from '../workItems/model.js';
import { createNotification } from '../notifications/service.js';
import { logActivity } from '../activity/service.js';
import { logRowHistory } from './rowHistory.js';
import { assertDecidesOn, calendarOf } from '../workItems/deciders.js';
import * as access from '../../lib/accessResolver.js';
import { editsPlans } from '../../lib/roleAccess.js';

const OPEN = ['pending', 'changes_requested'];

function fail(statusCode, code, message, details) {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  if (details) error.details = details;
  return error;
}

const idOf = (user) => String(user?._id || user?.id || user?.userId || '');

/** 403 unless the SM Manager (approvers and Admin approve or request changes; they never edit). */
export function assertPlanEditor(user, message = 'Only the SM Manager changes approved posts, by an edit request the approver decides.') {
  if (!editsPlans(user)) throw fail(403, 'FORBIDDEN_ROLE', message);
}

/** A request's reason: required, at least EDIT_REQUEST_REASON_MIN characters (400 REASON_REQUIRED). */
export function requireReason(reason) {
  const text = String(reason ?? '').trim();
  if (text.length < EDIT_REQUEST_REASON_MIN) {
    throw fail(400, 'REASON_REQUIRED', `This post is approved, so the change goes to the approver. Give a reason of at least ${EDIT_REQUEST_REASON_MIN} characters.`);
  }
  return text;
}

/** The request version the approver saw: required (400 REQUEST_VERSION_REQUIRED). */
function requireVersion(requestVersion) {
  const v = Number(requestVersion);
  if (!Number.isInteger(v) || v < 1) throw fail(400, 'REQUEST_VERSION_REQUIRED', 'Send the request version you reviewed (requestVersion).');
  return v;
}

const changedError = () =>
  fail(409, 'EDIT_REQUEST_CHANGED', 'This request was updated after you opened it. Review it again.');

/** A request was stored instead of applying the change: the shape every route returns. */
export const requested = (request, extra = {}) => ({ editRequested: true, request, ...extra });

function requireComment(comment) {
  const text = String(comment ?? '').trim();
  if (!text) throw fail(400, 'COMMENT_REQUIRED', 'Say what should change in this request.');
  return text;
}

/** The open request as the grid shows it, or null. */
export function pendingEditForGrid(pe) {
  if (!pe || !pe.status) return null;
  const by = pe.requestedById;
  return {
    status: pe.status,
    kind: pe.kind || 'edit',
    reason: pe.reason || '',
    changes: Array.isArray(pe.changes) ? pe.changes : [],
    requestedAt: pe.requestedAt || null,
    requestedById: by ? String(by._id || by) : null,
    requestedByName: by && typeof by === 'object' && by.name ? by.name : '',
    comment: pe.comment || null,
    commentAt: pe.commentAt || null,
    version: pe.version || 1,
  };
}

function gridLink(plan) {
  const month = plan?.periodStart ? planMonthKey(plan.periodStart) : '';
  return `/calendar/plan-grid?calendar=${plan?.calendar || 'sm'}${month ? `&month=${month}` : ''}&plan=${plan?._id}`;
}

async function approversOf(calendar) {
  return (await access.planApproversFor({ calendar: calendar || 'sm' })).people;
}

/** Merge change lists by key; the newer entry wins. */
function mergeChanges(prev = [], next = []) {
  const keys = new Set(next.map((c) => c.key));
  return [...prev.filter((c) => !keys.has(c.key)), ...next];
}

/**
 * Store (or replace) the request on an approved row and tell the approvers.
 * `cells` undefined keeps the open request's cells (a step action added to it); `ops` are merged
 * by step. Refused while an approver is applying it.
 */
export async function storeRowEditRequest(row, { kind = 'edit', cells, ops = [], changes = [], reason, source = 'grid' }, user) {
  const text = requireReason(reason);
  const fresh = await ContentPiece.findById(row._id).lean();
  if (!fresh) throw fail(404, 'NOT_FOUND', 'Content piece row not found in this plan');
  if (fresh.rowStatus !== 'approved') throw fail(409, 'ROW_NOT_APPROVED', 'Only approved posts take edit requests.');
  const prev = fresh.pendingEdit && fresh.pendingEdit.status ? fresh.pendingEdit : null;
  if (prev?.status === 'applying') throw fail(409, 'EDIT_REQUEST_BUSY', 'An approver is applying the edit request on this post. Try again in a moment.');
  const keepPrev = prev && prev.kind === 'edit' && kind === 'edit';

  let nextCells = {};
  let nextOps = [];
  let nextChanges = changes;
  if (kind === 'edit') {
    nextCells = cells !== undefined ? cells : keepPrev ? prev.cells || {} : {};
    const prevOps = keepPrev ? prev.ops || [] : [];
    const opKey = (o) => `${o.kind}.${o.stageKey || ''}`;
    nextOps = [...prevOps.filter((o) => !ops.some((n) => opKey(n) === opKey(o))), ...ops];
    // Cell changes are worked out again from the merged cells; step-action changes are kept.
    const prevChanges = keepPrev ? (prev.changes || []).filter((c) => (cells !== undefined ? String(c.key).startsWith('skip.') : true)) : [];
    nextChanges = mergeChanges(prevChanges, changes);
  }

  const { rowFingerprint } = await import('./planGrid.service.js');
  // A new version on every store (merge, resubmit or a new request): never reused on this row.
  const version = Math.max(fresh.editRequestSeq || 0, prev?.version || 0) + 1;
  const pendingEdit = {
    version,
    status: 'pending',
    kind,
    cells: nextCells,
    ops: nextOps,
    changes: nextChanges,
    reason: text,
    source,
    requestedById: idOf(user) || null,
    requestedAt: new Date(),
    baseline: await rowFingerprint(fresh._id),
    comment: null,
    commentById: null,
    commentAt: null,
    claimedById: null,
  };
  const res = await ContentPiece.updateOne(
    { _id: fresh._id, $or: [{ pendingEdit: null }, { 'pendingEdit.status': { $ne: 'applying' } }] },
    { $set: { pendingEdit, editRequestSeq: version } }
  );
  if (!res.matchedCount) throw fail(409, 'EDIT_REQUEST_BUSY', 'An approver is applying the edit request on this post. Try again in a moment.');

  const resubmitted = Boolean(prev && OPEN.includes(prev.status));
  await logRowHistory(fresh._id, user, resubmitted ? 'row.edit_resubmitted' : 'row.edit_requested', {
    planId: fresh.planId,
    topic: fresh.topic,
    kind,
    reason: text,
    changes: nextChanges,
  });

  const plan = await CalendarPlan.findById(fresh.planId).select('calendar periodStart title code').lean();
  const who = user.name || 'The SM Manager';
  const what = kind === 'delete' ? 'delete the approved post' : 'change the approved post';
  for (const p of await approversOf(fresh.calendar || plan?.calendar)) {
    if (String(p._id) === idOf(user)) continue;
    await createNotification({
      recipient: p._id,
      type: 'row_edit_requested',
      title: resubmitted ? 'Edit request sent again' : 'Edit request on an approved post',
      message: `${who} asked to ${what} "${fresh.topic}". Reason: ${text}`,
      link: gridLink(plan),
      metadata: { planId: fresh.planId, contentPieceId: fresh._id, kind },
    });
  }
  return pendingEditForGrid(pendingEdit);
}

/** The approved row and its plan, or 404. */
async function loadRow(planId, rowId) {
  if (!mongoose.isValidObjectId(String(rowId)) || !mongoose.isValidObjectId(String(planId))) throw fail(404, 'NOT_FOUND', 'Content piece row not found in this plan');
  const plan = await CalendarPlan.findById(planId);
  if (!plan) throw fail(404, 'NOT_FOUND', 'Calendar plan not found');
  const row = await ContentPiece.findOne({ _id: rowId, planId: plan._id }).lean();
  if (!row) throw fail(404, 'NOT_FOUND', 'Content piece row not found in this plan');
  return { plan, row };
}

/** Apply a claimed request's step actions (skip / restore). All checked before any is applied. */
async function applyOps(row, ops, user) {
  if (!ops.length) return;
  const { skipOrRestoreStage } = await import('./contentPiece.service.js');
  for (const op of ops) {
    if (op.kind !== 'skip_stage') throw fail(409, 'EDIT_REQUEST_INVALID', 'This request has an action that is no longer supported.');
    const step = await WorkItem.findOne({ contentPieceId: row._id, stageKey: op.stageKey }).lean();
    if (!step) throw fail(409, 'EDIT_REQUEST_INVALID', `The ${op.stageKey} step is no longer on this post.`);
    if (isStepStarted(step)) throw fail(409, 'STEP_STARTED', `The ${op.stageKey} step has started, so it can't be skipped or restored.`);
  }
  for (const op of ops) await skipOrRestoreStage(row._id, op.stageKey, Boolean(op.isSkipped), user);
}

/**
 * The approver's decision on a row's edit request.
 * approve: claimed atomically (one approval only), re-checked (stale baseline, started-work lock,
 * the shared validator) and applied with the existing code. Refused with the reason otherwise,
 * and the request stays pending.
 * request_changes: comment required; the SM Manager is told.
 */
export async function decideRowEdit(planId, rowId, { action, comment, requestVersion } = {}, user) {
  const { plan, row } = await loadRow(planId, rowId);
  const pe = row.pendingEdit;
  const seen = requireVersion(requestVersion);
  if (pe && (pe.version || 1) !== seen) throw changedError();
  if (!pe || pe.status !== 'pending') throw fail(409, 'EDIT_REQUEST_NOT_PENDING', 'No edit request is waiting on this post.');
  await assertDecidesOn(user, calendarOf(plan), {
    permission: 'calendar.approve',
    roleCode: 'FORBIDDEN_APPROVAL',
    roleMessage: 'Only this calendar\'s approver decides edit requests.',
    ownerId: pe.requestedById,
  });
  if (!['approve', 'request_changes'].includes(action)) throw fail(400, 'INVALID_ACTION', 'Approve the request or request changes.');
  const me = idOf(user);
  // Claimed on the version the approver saw: a resubmit in between makes this 409 EDIT_REQUEST_CHANGED.
  const match = { _id: row._id, 'pendingEdit.status': 'pending', 'pendingEdit.version': seen };
  const lost = async () => {
    const now = await ContentPiece.findById(row._id).select('pendingEdit').lean();
    return now?.pendingEdit && (now.pendingEdit.version || 1) !== seen
      ? changedError()
      : fail(409, 'EDIT_REQUEST_NOT_PENDING', 'This request was already decided or changed. Reload to see it.');
  };

  if (action === 'request_changes') {
    const text = requireComment(comment);
    const done = await ContentPiece.findOneAndUpdate(
      match,
      { $set: { 'pendingEdit.status': 'changes_requested', 'pendingEdit.comment': text, 'pendingEdit.commentById': me, 'pendingEdit.commentAt': new Date() } },
      { new: true }
    ).lean();
    if (!done) throw await lost();
    await logRowHistory(row._id, user, 'row.edit_changes_requested', { planId: plan._id, topic: row.topic, message: text, kind: pe.kind });
    if (pe.requestedById && String(pe.requestedById) !== me) {
      await createNotification({
        recipient: pe.requestedById,
        type: 'row_edit_changes_requested',
        title: 'Changes requested on your edit request',
        message: `${user.name || 'The approver'} asked for changes to your ${pe.kind === 'delete' ? 'delete' : 'edit'} request on "${row.topic}": ${text}`,
        link: gridLink(plan),
        metadata: { planId: plan._id, contentPieceId: row._id },
      });
    }
    return { status: 'changes_requested', row: await ContentPiece.findById(row._id).lean() };
  }

  // Approve: claim first, so two approvals never both apply.
  const claimed = await ContentPiece.findOneAndUpdate(match, { $set: { 'pendingEdit.status': 'applying', 'pendingEdit.claimedById': me } }, { new: true }).lean();
  if (!claimed) throw await lost();
  const release = () => ContentPiece.updateOne({ _id: row._id, 'pendingEdit.status': 'applying' }, { $set: { 'pendingEdit.status': 'pending', 'pendingEdit.claimedById': null } });

  let warnings = [];
  try {
    const { rowFingerprint, saveGridRows } = await import('./planGrid.service.js');
    if ((await rowFingerprint(row._id)) !== pe.baseline) {
      throw fail(409, 'EDIT_REQUEST_STALE', 'This post changed after the request was sent. Request changes so the SM Manager sends it again from the post as it is now.');
    }
    if (pe.kind === 'delete') {
      const { performRowDelete } = await import('./plan.service.js');
      await performRowDelete(plan, row, user, { requestedById: pe.requestedById });
    } else {
      // Step actions are checked before the row is changed.
      for (const op of pe.ops || []) {
        const step = await WorkItem.findOne({ contentPieceId: row._id, stageKey: op.stageKey }).select('status startedAt').lean();
        if (step && isStepStarted(step)) throw fail(409, 'STEP_STARTED', `The ${op.stageKey} step has started, so it can't be skipped or restored.`);
      }
      if (pe.cells && Object.keys(pe.cells).length) {
        const res = await saveGridRows(
          {
            calendar: plan.calendar || 'sm',
            month: planMonthKey(plan.periodStart),
            planId: String(plan._id),
            rows: [{ clientKey: 'edit-request', rowId: String(row._id), cells: pe.cells }],
          },
          user,
          { planKind: plan.kind === 'individual' ? 'individual' : 'monthly', applyEditRequest: String(row._id) }
        );
        const result = res.results[0];
        if (!result || result.status !== 'saved') {
          const messages = Object.values(result?.cellErrors || {}).flat();
          throw fail(409, 'EDIT_REQUEST_INVALID', `This request can't be applied now: ${messages.join(' ') || 'the post no longer passes the plan rules.'}`, {
            cellErrors: result?.cellErrors || {},
          });
        }
        warnings = result.warnings || [];
      }
      await applyOps(row, pe.ops || [], user);
      await ContentPiece.updateOne({ _id: row._id }, { $set: { pendingEdit: null } });
    }
  } catch (err) {
    await release();
    throw err;
  }

  await logRowHistory(row._id, user, 'row.edit_approved', { planId: plan._id, topic: row.topic, kind: pe.kind, reason: pe.reason, changes: pe.changes || [] });
  if (pe.requestedById && String(pe.requestedById) !== me) {
    await createNotification({
      recipient: pe.requestedById,
      type: 'row_edit_approved',
      title: pe.kind === 'delete' ? 'Delete request approved' : 'Edit request approved',
      message: `${user.name || 'The approver'} approved your ${pe.kind === 'delete' ? 'request to delete' : 'edit request on'} "${row.topic}".${pe.kind === 'delete' ? '' : ' The steps were updated.'}`,
      link: gridLink(plan),
      metadata: { planId: plan._id, contentPieceId: row._id },
    });
  }
  return { status: 'approved', deleted: pe.kind === 'delete', warnings, row: pe.kind === 'delete' ? null : await ContentPiece.findById(row._id).lean() };
}

/** The SM Manager withdraws an open request (pending or sent back). */
export async function withdrawRowEdit(planId, rowId, user) {
  assertPlanEditor(user, 'Only the SM Manager withdraws edit requests.');
  const { plan, row } = await loadRow(planId, rowId);
  const pe = row.pendingEdit;
  if (!pe || !OPEN.includes(pe.status)) throw fail(409, 'EDIT_REQUEST_NOT_PENDING', 'No open edit request on this post.');
  const done = await ContentPiece.findOneAndUpdate(
    { _id: row._id, 'pendingEdit.status': { $in: OPEN }, 'pendingEdit.requestedAt': pe.requestedAt },
    { $set: { pendingEdit: null } },
    { new: true }
  ).lean();
  if (!done) throw fail(409, 'EDIT_REQUEST_NOT_PENDING', 'This request was already decided or changed. Reload to see it.');
  await logRowHistory(row._id, user, 'row.edit_withdrawn', { planId: plan._id, topic: row.topic, kind: pe.kind });
  return { status: 'withdrawn', row: done };
}

/**
 * The SM Manager's change to an approved row from another screen (Tracker reschedule, deadline or
 * reassign; Team reassign), as grid cells: checked by the grid rules and stored as a request.
 */
export async function requestRowCellsEdit(pieceId, cells, reason, user, source) {
  assertPlanEditor(user);
  const text = requireReason(reason);
  const piece = await ContentPiece.findById(pieceId).lean();
  if (!piece) throw fail(404, 'NOT_FOUND', 'Content piece not found');
  const plan = await CalendarPlan.findById(piece.planId).lean();
  if (!plan) throw fail(404, 'NOT_FOUND', 'Calendar plan not found');
  const { saveGridRows } = await import('./planGrid.service.js');
  const res = await saveGridRows(
    {
      calendar: plan.calendar || 'sm',
      month: planMonthKey(plan.periodStart),
      planId: String(plan._id),
      source,
      reason: text,
      rows: [{ clientKey: 'request', rowId: String(piece._id), cells }],
    },
    user,
    { planKind: plan.kind === 'individual' ? 'individual' : 'monthly' }
  );
  const result = res.results[0];
  if (result?.status === 'unchanged') throw fail(409, 'NOTHING_TO_CHANGE', 'That is already how the post is planned.');
  if (!result || result.status !== 'edit_requested') {
    const messages = Object.values(result?.cellErrors || {}).flat();
    throw fail(result?.status === 'locked' ? 409 : 400, 'EDIT_REQUEST_INVALID', messages.join(' ') || 'This change could not be sent for approval.', {
      cellErrors: result?.cellErrors || {},
    });
  }
  return requested(result.editRequest, { rowId: String(piece._id) });
}

/** The SM Manager asks to skip or restore a step that has not started on an approved row. */
export async function requestStepSkip(pieceId, stageKey, isSkipped, reason, user) {
  assertPlanEditor(user);
  const text = requireReason(reason);
  const piece = await ContentPiece.findById(pieceId).lean();
  if (!piece) throw fail(404, 'NOT_FOUND', 'Content piece not found');
  const step = await WorkItem.findOne({ contentPieceId: piece._id, stageKey }).lean();
  if (!step) throw fail(404, 'NOT_FOUND', `Stage "${stageKey}" not found for this content piece`);
  if (isStepStarted(step)) throw fail(409, 'STEP_STARTED', `The ${stageKey} step has started, so it can't be skipped or restored.`);
  if (Boolean(step.isSkipped) === Boolean(isSkipped)) throw fail(409, 'NOTHING_TO_CHANGE', `The ${stageKey} step is already ${isSkipped ? 'skipped' : 'in use'}.`);
  const pendingEdit = await storeRowEditRequest(
    piece,
    {
      kind: 'edit',
      cells: undefined,
      ops: [{ kind: 'skip_stage', stageKey, isSkipped: Boolean(isSkipped) }],
      changes: [{ key: `skip.${stageKey}`, label: `${stageKey} step`, from: step.isSkipped ? 'Skipped' : 'Needed', to: isSkipped ? 'Skipped' : 'Needed' }],
      reason: text,
      source: 'tracker',
    },
    user
  );
  return requested(pendingEdit, { rowId: String(piece._id) });
}

// ── Moving a plan with approved rows to another calendar ─────────────────────────────────────

export function pendingMoveForView(pm) {
  if (!pm || !pm.status) return null;
  return {
    status: pm.status,
    calendar: pm.calendar,
    reason: pm.reason || '',
    requestedAt: pm.requestedAt || null,
    requestedById: pm.requestedById ? String(pm.requestedById._id || pm.requestedById) : null,
    comment: pm.comment || null,
    commentAt: pm.commentAt || null,
    version: pm.version || 1,
  };
}

/** The SM Manager asks to move a plan that has approved rows; its current calendar's approver decides. */
export async function requestPlanMove(plan, newCalendar, reason, user) {
  assertPlanEditor(user);
  const text = requireReason(reason);
  if (plan.pendingMove?.status === 'applying') throw fail(409, 'EDIT_REQUEST_BUSY', 'An approver is applying the move request on this plan.');
  const prev = plan.pendingMove && OPEN.includes(plan.pendingMove.status) ? plan.pendingMove : null;
  const version = Math.max(plan.moveRequestSeq || 0, plan.pendingMove?.version || 0) + 1;
  const pendingMove = { status: 'pending', calendar: newCalendar, reason: text, requestedById: idOf(user) || null, requestedAt: new Date(), comment: null, commentById: null, commentAt: null, version };
  await CalendarPlan.updateOne({ _id: plan._id }, { $set: { pendingMove, moveRequestSeq: version } });
  await logActivity({
    entityType: 'calendar_plan',
    entityId: plan._id,
    actor: user,
    action: prev ? 'plan.move_resubmitted' : 'plan.move_requested',
    metadata: { fromCalendar: plan.calendar || 'sm', toCalendar: newCalendar, reason: text },
  });
  // The source calendar's approvers decide; the target calendar's approvers are told (info only).
  const deciders = await approversOf(plan.calendar);
  for (const p of deciders) {
    if (String(p._id) === idOf(user)) continue;
    await createNotification({
      recipient: p._id,
      type: 'row_edit_requested',
      title: 'Request to move an approved plan',
      message: `${user.name || 'The SM Manager'} asked to move "${plan.title}" (${plan.code}) to another calendar (${newCalendar}). Reason: ${text}`,
      link: `/calendar?tab=plans&planId=${plan._id}`,
      metadata: { planId: plan._id, kind: 'move', toCalendar: newCalendar },
    });
  }
  const deciderIds = new Set(deciders.map((p) => String(p._id)));
  for (const p of await approversOf(newCalendar)) {
    if (deciderIds.has(String(p._id)) || String(p._id) === idOf(user)) continue;
    await createNotification({
      recipient: p._id,
      type: 'plan_move_requested',
      title: 'A plan may move to your calendar',
      message: `${user.name || 'The SM Manager'} asked to move "${plan.title}" (${plan.code}) from ${plan.calendar || 'sm'} to ${newCalendar}. Its current approver decides; you are told for information. Reason: ${text}`,
      link: `/calendar?tab=plans&planId=${plan._id}`,
      metadata: { planId: plan._id, kind: 'move', fromCalendar: plan.calendar || 'sm', toCalendar: newCalendar },
    });
  }
  return pendingMoveForView(pendingMove);
}

export async function decidePlanMove(planId, { action, comment, requestVersion } = {}, user) {
  if (!mongoose.isValidObjectId(String(planId))) throw fail(404, 'NOT_FOUND', 'Calendar plan not found');
  const plan = await CalendarPlan.findById(planId);
  if (!plan) throw fail(404, 'NOT_FOUND', 'Calendar plan not found');
  const pm = plan.pendingMove;
  const seen = requireVersion(requestVersion);
  if (pm && (pm.version || 1) !== seen) throw changedError();
  if (!pm || pm.status !== 'pending') throw fail(409, 'EDIT_REQUEST_NOT_PENDING', 'No move request is waiting on this plan.');
  await assertDecidesOn(user, calendarOf(plan), {
    permission: 'calendar.approve',
    roleCode: 'FORBIDDEN_APPROVAL',
    roleMessage: 'Only this calendar\'s approver decides move requests.',
    ownerId: pm.requestedById,
  });
  if (!['approve', 'request_changes'].includes(action)) throw fail(400, 'INVALID_ACTION', 'Approve the request or request changes.');
  // The source (current) calendar's approver decides, on the version they saw.
  const match = { _id: plan._id, 'pendingMove.status': 'pending', 'pendingMove.version': seen };
  const me = idOf(user);
  const lost = async () => {
    const now = await CalendarPlan.findById(plan._id).select('pendingMove').lean();
    return now?.pendingMove && (now.pendingMove.version || 1) !== seen
      ? changedError()
      : fail(409, 'EDIT_REQUEST_NOT_PENDING', 'This request was already decided or changed. Reload to see it.');
  };
  if (action === 'request_changes') {
    const text = requireComment(comment);
    const done = await CalendarPlan.findOneAndUpdate(match, { $set: { 'pendingMove.status': 'changes_requested', 'pendingMove.comment': text, 'pendingMove.commentById': me, 'pendingMove.commentAt': new Date() } }, { new: true });
    if (!done) throw await lost();
    await logActivity({ entityType: 'calendar_plan', entityId: plan._id, actor: user, action: 'plan.move_changes_requested', metadata: { comment: text } });
    if (pm.requestedById && String(pm.requestedById) !== me) {
      await createNotification({
        recipient: pm.requestedById,
        type: 'row_edit_changes_requested',
        title: 'Changes requested on your move request',
        message: `${user.name || 'The approver'} asked for changes to moving "${plan.title}": ${text}`,
        link: `/calendar?tab=plans&planId=${plan._id}`,
        metadata: { planId: plan._id, kind: 'move' },
      });
    }
    return { status: 'changes_requested' };
  }
  const claimed = await CalendarPlan.findOneAndUpdate(match, { $set: { 'pendingMove.status': 'applying' } }, { new: true });
  if (!claimed) throw await lost();
  try {
    const { performPlanMove } = await import('./plan.service.js');
    await performPlanMove(claimed, pm.calendar, user);
    await CalendarPlan.updateOne({ _id: plan._id }, { $set: { pendingMove: null } });
  } catch (err) {
    await CalendarPlan.updateOne({ _id: plan._id, 'pendingMove.status': 'applying' }, { $set: { 'pendingMove.status': 'pending' } });
    throw err;
  }
  if (pm.requestedById && String(pm.requestedById) !== me) {
    await createNotification({
      recipient: pm.requestedById,
      type: 'row_edit_approved',
      title: 'Move request approved',
      message: `${user.name || 'The approver'} approved moving "${plan.title}" to ${pm.calendar}.`,
      link: `/calendar?tab=plans&planId=${plan._id}`,
      metadata: { planId: plan._id, kind: 'move' },
    });
  }
  return { status: 'approved' };
}

export async function withdrawPlanMove(planId, user) {
  assertPlanEditor(user, 'Only the SM Manager withdraws move requests.');
  if (!mongoose.isValidObjectId(String(planId))) throw fail(404, 'NOT_FOUND', 'Calendar plan not found');
  const done = await CalendarPlan.findOneAndUpdate({ _id: planId, 'pendingMove.status': { $in: OPEN } }, { $set: { pendingMove: null } }, { new: true });
  if (!done) throw fail(409, 'EDIT_REQUEST_NOT_PENDING', 'No open move request on this plan.');
  await logActivity({ entityType: 'calendar_plan', entityId: done._id, actor: user, action: 'plan.move_withdrawn', metadata: {} });
  return { status: 'withdrawn' };
}

