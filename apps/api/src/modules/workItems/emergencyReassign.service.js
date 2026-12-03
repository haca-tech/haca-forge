/**
 * Admin emergency reassign of a started step (someone left mid-task).
 *
 * The started-work lock (editRequest.service.js) keeps a started step's owner for everyone; this
 * is the one way out: Admin only (user.manage), with a reason of at least 10 characters, for a
 * started, unfinished step that is not waiting on a reviewer. The new owner must pass the owner
 * rule for the step and its calendar.
 *
 * Effect: the owner changes and the step returns to Not Started with startedAt cleared, so the
 * new owner's time starts at their own Start (individual timing rule). The open round is closed
 * (round.endedAt) and every round, interval, submission and comment is kept as history. Pending
 * pause requests are cancelled and an approved pause ends; an active blocker stays.
 * Told: the old and new owner, the SM Managers and the calendar's plan approvers.
 */
import mongoose from 'mongoose';
import { EDIT_REQUEST_REASON_MIN } from '@mmp/shared';
import { WorkItem } from './model.js';
import { PauseRequest } from './pauseRequest.model.js';
import { Person } from '../people/model.js';
import { ContentPiece } from '../calendar/contentPiece.model.js';
import { latestVersionStatuses } from './reviewState.js';
import { ownerProblem } from './ownerRule.js';
import { afterOwnerChange } from './pause.service.js';
import { logActivity } from '../activity/service.js';
import { createNotification } from '../notifications/service.js';
import { logRowHistory } from '../calendar/rowHistory.js';
import * as access from '../../lib/accessResolver.js';
import { hasPermission, plannerRoles } from '../../lib/roleAccess.js';

function fail(statusCode, code, message) {
  return Object.assign(new Error(message), { statusCode, code });
}
const idOf = (v) => String(v?._id || v || '');

/** Statuses a started, unfinished step can be in. Feedback only once changes were requested. */
const ELIGIBLE = ['In Progress', 'Blocked', 'Feedback'];

/** Why this step cannot be emergency-reassigned now, or null. Exported for Work Detail. */
export async function emergencyReassignProblem(step) {
  if (['Approved', 'Published'].includes(step.status)) return fail(409, 'STEP_FINISHED', 'This step is finished, so its owner cannot change.');
  if (step.status === 'Pending') return fail(409, 'SUBMISSION_AWAITING_REVIEW', 'A version of this step is waiting for review. Decide it first.');
  if (step.status === 'Feedback') {
    const latest = (await latestVersionStatuses([step._id])).get(String(step._id));
    if (latest !== 'changes_requested') return fail(409, 'SUBMISSION_AWAITING_REVIEW', 'A version of this step is waiting for review. Decide it first.');
  }
  if (!ELIGIBLE.includes(step.status)) {
    return fail(409, 'STEP_NOT_STARTED', 'This step has not started. Change its owner from the plan (edit request) instead.');
  }
  return null;
}

export async function emergencyReassign(id, { newOwnerId, reason } = {}, user) {
  if (!hasPermission(user, 'user.manage')) throw fail(403, 'FORBIDDEN_ROLE', 'Only an Admin can make an emergency reassign.');
  const text = String(reason ?? '').trim();
  if (text.length < EDIT_REQUEST_REASON_MIN) {
    throw fail(400, 'REASON_REQUIRED', `Give a reason of at least ${EDIT_REQUEST_REASON_MIN} characters. It is kept in the history.`);
  }
  if (!mongoose.isValidObjectId(String(id))) throw fail(404, 'NOT_FOUND', 'Work item not found');
  const step = await WorkItem.findById(id);
  if (!step) throw fail(404, 'NOT_FOUND', 'Work item not found');
  const problem = await emergencyReassignProblem(step);
  if (problem) throw problem;

  if (!mongoose.isValidObjectId(String(newOwnerId))) throw fail(400, 'OWNER_NOT_ELIGIBLE', 'Choose the new owner.');
  const newOwner = await Person.findById(newOwnerId);
  if (!newOwner) throw fail(400, 'OWNER_NOT_ELIGIBLE', 'That person does not exist.');
  if (idOf(newOwner._id) === idOf(step.ownerId)) throw fail(400, 'OWNER_NOT_ELIGIBLE', `${newOwner.name || 'This person'} already owns this step.`);
  const notOwner = await ownerProblem(newOwner, step);
  if (notOwner) throw fail(400, 'OWNER_NOT_ELIGIBLE', notOwner);

  const now = new Date();
  const oldOwnerId = step.ownerId || null;
  const previousStatus = step.status;
  const wasPaused = step.pauseState === 'paused';

  // Close what was open for the old owner: the current round, and pause/pending intervals.
  // A blocked interval stays open (the blocker is still active).
  for (const iv of step.intervals || []) {
    if (!iv.endedAt && iv.kind !== 'blocked') iv.endedAt = now;
  }
  const round = step.rounds?.length ? step.rounds[step.rounds.length - 1] : null;
  if (round && !round.submittedAt && !round.decision && !round.endedAt) {
    round.endedAt = now;
    for (const iv of round.intervals || []) {
      if (!iv.endedAt && iv.kind !== 'blocked') iv.endedAt = now;
    }
  }
  step.ownerId = newOwner._id;
  step.ownerSource = 'manual';
  step.assignedAt = now;
  step.status = 'Not Started';
  step.startedAt = null;
  if (step.pauseState === 'paused') step.pauseState = null;
  await step.save();

  // An approved pause ends with the reassign; pending requests are cancelled (and their owner told).
  if (wasPaused) {
    await PauseRequest.updateMany({ workItemId: step._id, status: 'approved' }, { $set: { status: 'resumed', resumedById: idOf(user) || null, resumedAt: now } });
  }
  await afterOwnerChange([step._id], user);

  // The plan row shows the step's owner from its step plan.
  if (step.contentPieceId && step.stageKey) {
    await ContentPiece.updateOne({ _id: step.contentPieceId, 'stagePlan.stageKey': step.stageKey }, { $set: { 'stagePlan.$.ownerId': newOwner._id, 'stagePlan.$.ownerSource': 'manual' } });
    if (step.stageKey === 'Post') await ContentPiece.updateOne({ _id: step.contentPieceId }, { $set: { postingOwnerId: newOwner._id } });
  }

  const oldOwner = oldOwnerId ? await Person.findById(oldOwnerId).select('name').lean() : null;
  const metadata = {
    actingAs: 'admin',
    reason: text,
    stageKey: step.stageKey || null,
    previousStatus,
    oldOwnerId: oldOwnerId ? idOf(oldOwnerId) : null,
    newOwnerId: idOf(newOwner._id),
  };
  await logActivity({ entityType: 'work_item', entityId: step._id, actor: user, action: 'work_item.emergency_reassigned', metadata });
  if (step.contentPieceId) {
    await logRowHistory(step.contentPieceId, user, 'row.emergency_reassign', {
      ...metadata,
      message: `${step.stageKey || 'Step'}: ${oldOwner?.name || 'nobody'} → ${newOwner.name}`,
      topic: step.title,
    });
  }

  const actorId = idOf(user);
  const told = new Set([actorId]);
  const tell = async (recipient, payload) => {
    const rid = idOf(recipient);
    if (!rid || told.has(rid)) return;
    told.add(rid);
    await createNotification({ recipient: rid, link: `/work/${step._id}`, metadata: { workItemId: step._id, reason: text }, ...payload });
  };
  if (oldOwnerId) {
    await tell(oldOwnerId, {
      type: 'emergency_reassigned_away',
      title: 'Step reassigned by Admin',
      message: `"${step.title}" was moved to ${newOwner.name} by ${user.name || 'an Admin'}. Reason: ${text}. Your work so far stays in its history.`,
    });
  }
  await tell(newOwner._id, {
    type: 'stage_assigned',
    title: 'Step assigned to you',
    message: `${user.name || 'An Admin'} gave you "${step.title}" (it was with ${oldOwner?.name || 'someone else'}). Press Start when you begin; earlier work is in its history. Reason: ${text}`,
  });
  const sms = await Person.find({ role: { $in: plannerRoles() }, status: 'active' }).select('_id').lean();
  const approvers = (await access.planApproversFor({ calendar: step.calendar || 'sm' })).people;
  for (const p of [...sms, ...approvers]) {
    await tell(p._id, {
      type: 'emergency_reassigned',
      title: 'Emergency reassign',
      message: `${user.name || 'An Admin'} moved "${step.title}" from ${oldOwner?.name || 'nobody'} to ${newOwner.name}. Reason: ${text}`,
    });
  }

  return WorkItem.findById(step._id).populate('ownerId', 'name role jobRole').lean();
}
