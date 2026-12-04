import mongoose from 'mongoose';
import { afterOwnerChange } from '../workItems/pause.service.js';
import { markAwaitingReview } from '../workItems/reviewState.js';
import { evaluateSteps } from '../workItems/timeLabels.js';
import { addDaysKey, daysBetweenKeys, dateToIstDateKey, istDateKeyToDate, dateKeyOf, formatDayKey, hasTimeLabel, stepIsAtRisk, projectDelivery, projectTimeLabel, workflowLabel, isMonthKey, monthPeriod, istDateKey, isApprover, isWorker, PAUSE_REASON_LABELS } from '@mmp/shared';

import { ContentPiece } from './contentPiece.model.js';
import { WorkItem } from '../workItems/model.js';
import { Person } from '../people/model.js';
import { AssignmentOverride } from '../assignment/model.js';
import { logActivity } from '../activity/service.js';
import { createNotification } from '../notifications/service.js';
import { resolveScope } from '../../lib/scope.js';
import { recommendAssignee } from '../assignment/service.js';
import { normalizeRole, calculateIndividualWorkMeasures, formatDuration } from '@mmp/shared';
import { hasPermission, isOwnScope, stepTakingRoles } from '../../lib/roleAccess.js';
import { assertCanOwnStep, eligibleOwners } from '../workItems/ownerRule.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * List Content Pieces (Content Tracker) with stages and metrics
 */
export async function listContentPieces(filters = {}, user) {
  const scope = await resolveScope(user);
  const userRole = normalizeRole(user.role);
  const userId = (user?._id || user?.id || user?.userId)?.toString();

  const query = {};
  if (isOwnScope(user)) {
    // Workers see only content pieces where they own at least one stage
    const myStages = await WorkItem.find({ ownerId: userId, contentPieceId: { $ne: null } }).select('contentPieceId');
    const myPieceIds = myStages.map((s) => s.contentPieceId);
    query._id = { $in: myPieceIds };
  }

  if (filters.calendar && filters.calendar !== 'all') {
    query.calendar = filters.calendar;
  }
  if (filters.planId) {
    query.planId = filters.planId;
  }
  if (filters.type) {
    query.contentType = filters.type;
  }
  // Month = the IST calendar month of the publish date (same rule as the reports): query a day
  // wider than the month, then keep the exact IST month.
  const month = isMonthKey(filters.month) ? filters.month : null;
  if (month) {
    const { periodStart, periodEnd } = monthPeriod(month);
    query.postingDate = { $gte: new Date(periodStart.getTime() - DAY_MS), $lte: new Date(periodEnd.getTime() + DAY_MS) };
  }

  const pieces = (await ContentPiece.find(query)
    .populate('planId', 'code title kind')
    .sort({ postingDate: 1 })
    .lean()).filter((p) => !month || (istDateKey(p.postingDate) || '').slice(0, 7) === month);

  const pieceIds = pieces.map((p) => p._id);
  const allStages = await WorkItem.find({ contentPieceId: { $in: pieceIds } })
    .select('+delayReasons')
    .populate('ownerId', 'name email role jobRole workPreferences')
    .sort({ stageOrder: 1 })
    .lean();
  // 'Feedback' is saved for a submitted step and for one sent back: mark the ones waiting on a reviewer.
  await markAwaitingReview(allStages);

  const stagesByPiece = {};
  for (const st of allStages) {
    const pId = st.contentPieceId.toString();
    if (!stagesByPiece[pId]) stagesByPiece[pId] = [];
    stagesByPiece[pId].push(st);
  }

  const now = new Date();

  const results = pieces.map((piece) => {
    let stages = stagesByPiece[piece._id.toString()] || [];
    if (isOwnScope(user)) {
      stages = stages.filter((s) => (s.ownerId?._id || s.ownerId)?.toString() === userId);
    }

    // Reconcile and derive stage locks
    let precedingComplete = true;
    for (let i = 0; i < stages.length; i++) {
      const s = stages[i];
      if (i === 0) {
        if (s.isLocked) {
          s.isLocked = false;
          WorkItem.updateOne({ _id: s._id }, { $set: { isLocked: false } }).exec();
        }
      } else {
        if (precedingComplete && s.isLocked) {
          s.isLocked = false;
          s.unlockedAt = s.unlockedAt || now;
          WorkItem.updateOne({ _id: s._id }, { $set: { isLocked: false, unlockedAt: s.unlockedAt } }).exec();
        }
      }
      if (!s.isSkipped && s.status !== 'Approved' && s.status !== 'Published') {
        precedingComplete = false;
      }
    }

    // Derive active stage (first uncompleted stage)
    const allStagesDone = stages.length > 0 && stages.every((s) => s.status === 'Approved' || s.status === 'Published');
    const activeStage = allStagesDone ? null : (stages.find((s) => s.status !== 'Approved' && s.status !== 'Published') || stages[stages.length - 1]);

    let holder = 'Done';
    let maxLateByDays = 0;

    const enrichedStages = stages.map((s) => {
      const due = s.dueDate ? new Date(s.dueDate) : null;
      let lateBy = 0;
      if (due && due < now && s.status !== 'Approved' && s.status !== 'Published') {
        lateBy = Math.max(0, Math.floor((now.getTime() - due.getTime()) / (1000 * 3600 * 24)));
      }
      if (lateBy > maxLateByDays) maxLateByDays = lateBy;

      let ownerLag = 0;
      if (due && s.submittedAt) {
        const sub = new Date(s.submittedAt);
        if (sub > due) {
          ownerLag = Math.max(0, Math.floor((sub.getTime() - due.getTime()) / (1000 * 3600 * 24)));
        }
      }

      let approvalWait = 0;
      if (s.submittedAt) {
        const sub = new Date(s.submittedAt);
        const approved = s.approvedAt ? new Date(s.approvedAt) : (s.awaitingReview ? now : null);
        if (approved && approved > sub) {
          approvalWait = Math.max(0, Math.floor((approved.getTime() - sub.getTime()) / (1000 * 3600 * 24)));
        }
      }

      let stageHolder = 'Done';
      if (s.status === 'Blocked') {
        stageHolder = `Blocked since ${s.updatedAt ? dateKeyOf(s.updatedAt) : 'recent'}`;
      } else if (s.awaitingReview) {
        stageHolder = 'Creative Manager';
      } else if (!s.ownerId) {
        stageHolder = 'SM Manager';
      } else if (s.isLocked) {
        stageHolder = 'Locked';
      } else {
        stageHolder = s.ownerId?.name || 'Worker';
      }

      const measures = calculateIndividualWorkMeasures(s, now);

      return {
        ...s,
        lateByDays: lateBy,
        ownerLagDays: ownerLag,
        approvalWaitDays: approvalWait,
        holder: stageHolder,
        measures,
      };
    });

    if (activeStage) {
      if (activeStage.status === 'Blocked') {
        holder = `Blocked since ${activeStage.updatedAt ? dateKeyOf(activeStage.updatedAt) : 'recent'}`;
      } else if (activeStage.awaitingReview) {
        holder = 'Creative Manager';
      } else if (!activeStage.ownerId) {
        holder = 'SM Manager';
      } else if (activeStage.isLocked) {
        holder = 'Locked';
      } else {
        holder = activeStage.ownerId?.name || 'Worker';
      }
    }

    // Piece status: 'Late', 'At Risk', 'On Track'
    let pieceStatus = 'On Track';
    const hasLateStage = enrichedStages.some((s) => s.lateByDays > 0);
    const hasAtRiskStage = enrichedStages.some((s) => {
      if (s.status === 'Approved' || s.status === 'Published' || s.isLocked) return false;
      if (!s.dueDate) return false;
      const due = new Date(s.dueDate);
      const daysUntilDue = (due.getTime() - now.getTime()) / (1000 * 3600 * 24);
      return daysUntilDue >= 0 && daysUntilDue <= 2 && ['Not Started', 'Pending', 'Blocked'].includes(s.status);
    });

    if (hasLateStage) {
      pieceStatus = 'Late';
    } else if (hasAtRiskStage) {
      pieceStatus = 'At Risk';
    } else if (piece.publishedAt || (stages.length > 0 && stages.every((s) => s.status === 'Published' || s.status === 'Approved'))) {
      pieceStatus = 'Done';
    }

    // Needs owner: a step not done or skipped that has no owner. (The old rule also counted every
    // unstarted step because it read an `assigneeConfirmed` field that is never set.)
    const stepOpen = (s) => !s.isSkipped && s.status !== 'Approved' && s.status !== 'Published';
    const hasNeedsOwner = enrichedStages.some((s) => stepOpen(s) && !s.ownerId);
    // Waiting for approval: a step submitted and waiting for the Creative Manager, by its latest
    // version. A step that was sent back (changes requested) is not waiting.
    const hasWaitingApproval = enrichedStages.some((s) => s.awaitingReview);
    const hasBlocked = enrichedStages.some((s) => s.status === 'Blocked');
    const hasOverdue = maxLateByDays > 0;

    let pieceWorkTimeMs = 0;
    let pieceApprovalWaitMs = 0;
    let pieceWaitToStartMs = 0;
    let maxStageLateDays = 0;

    for (const s of enrichedStages) {
      if (s.measures?.workTimeMs) pieceWorkTimeMs += s.measures.workTimeMs;
      if (s.measures?.approvalWaitMs) pieceApprovalWaitMs += s.measures.approvalWaitMs;
      if (s.measures?.waitingToStartMs) pieceWaitToStartMs += s.measures.waitingToStartMs;
      if (s.measures?.lateByDays && s.measures.lateByDays > maxStageLateDays) {
        maxStageLateDays = s.measures.lateByDays;
      }
    }

    return {
      ...piece,
      workflowLabel: workflowLabel(piece.contentType, piece),
      pieceStatus,
      holder,
      lateByDays: maxLateByDays,
      waitingFormatted: pieceWaitToStartMs > 0 ? formatDuration(pieceWaitToStartMs) : '—',
      workTimeFormatted: pieceWorkTimeMs > 0 ? formatDuration(pieceWorkTimeMs) : '—',
      approvalWaitFormatted: pieceApprovalWaitMs > 0 ? formatDuration(pieceApprovalWaitMs) : '—',
      lateByFormatted: maxStageLateDays > 0 ? `${maxStageLateDays}d` : '—',
      stages: enrichedStages,
      hasNeedsOwner,
      hasWaitingApproval,
      hasBlocked,
      hasOverdue,
    };
  });

  // Phase 7: computed time labels per step, the project label, and label-based filters
  // (a locked step is never Overdue; dates compared in IST).
  const facts = await evaluateSteps(results.flatMap((p) => p.stages), { now, withElapsed: false });
  for (const p of results) {
    for (const s of p.stages) s.timeLabels = facts.get(String(s._id))?.labels || [];
    const delivery = projectDelivery(p, stagesByPiece[String(p._id)] || p.stages);
    p.projectLabel = projectTimeLabel(p, delivery, { now });
    p.hasOverdue = p.stages.some((s) => hasTimeLabel(s.timeLabels, 'overdue')) || p.projectLabel?.kind === 'overdue';
    p.hasDoneLate = p.stages.some((s) => hasTimeLabel(s.timeLabels, 'done_late')) || p.projectLabel?.kind === 'completed_late';
    p.hasBlocked = p.hasBlocked || p.stages.some((s) => hasTimeLabel(s.timeLabels, 'blocked'));
    // Due within 3 days (IST) on a step being worked on, and not already overdue (shared rule).
    p.hasAtRisk = !p.hasOverdue && p.stages.some((s) => stepIsAtRisk(s, now));
  }

  // Pause with lead approval: the reason behind a "Paused" / "Pause requested" step (chip tooltip).
  const pausing = results.flatMap((p) => p.stages).filter((s) => s.pauseState);
  if (pausing.length) {
    const { PauseRequest } = await import('../workItems/pauseRequest.model.js');
    const reqs = await PauseRequest.find({ workItemId: { $in: pausing.map((s) => s._id) }, status: { $in: ['pending', 'approved'] } })
      .sort({ requestedAt: -1 })
      .lean();
    for (const s of pausing) {
      const want = s.pauseState === 'paused' ? 'approved' : 'pending';
      const r = reqs.find((x) => String(x.workItemId) === String(s._id) && x.status === want);
      s.pauseReason = r ? `${PAUSE_REASON_LABELS[r.reason] || r.reason}: ${r.note}${r.pauseUntil ? ` (until ${r.pauseUntil})` : ''}` : '';
    }
  }
  // Help requests: the open count per step (chip tooltip). Counts only, no text.
  {
    const { openHelpCounts } = await import('../workItems/help.service.js');
    const counts = await openHelpCounts(results.flatMap((p) => p.stages).map((s) => s._id));
    for (const s of results.flatMap((p) => p.stages)) s.openHelpCount = counts.get(String(s._id)) || 0;
  }
  for (const p of results) {
    p.hasPaused = p.stages.some((s) => s.pauseState === 'paused');
    p.hasPauseRequested = p.stages.some((s) => s.pauseState === 'requested');
  }

  // Apply stage-level filters if requested
  return results.filter((p) => {
    if (filters.doneLate && !p.hasDoneLate) return false;
    if (filters.needsOwner && !p.hasNeedsOwner) return false;
    if (filters.waitingApproval && !p.hasWaitingApproval) return false;
    if (filters.blocked && !p.hasBlocked) return false;
    if (filters.overdue && !p.hasOverdue) return false;
    if (filters.departmentId) {
      const inDepartment = p.stages.some((s) => String(s.departmentId || '') === String(filters.departmentId));
      if (!inDepartment) return false;
    }
    if (filters.ownerId) {
      const hasOwner = p.stages.some(
        (s) => s.ownerId?._id?.toString() === filters.ownerId.toString()
      );
      if (!hasOwner) return false;
    }
    if (filters.stageStatus) {
      const hasStatus = p.stages.some((s) => s.status === filters.stageStatus);
      if (!hasStatus) return false;
    }
    return true;
  });
}

/**
 * Recommend owners for stages of a content piece (the shared owner rule). Nobody is left
 * out for load: an over-limit pick is still recommended, with its warning.
 */
export async function recommendOwnersForPiece(pieceId, user) {
  const piece = await ContentPiece.findById(pieceId);
  if (!piece) {
    const error = new Error('Content piece not found');
    error.statusCode = 404;
    throw error;
  }

  const stages = await WorkItem.find({ contentPieceId: piece._id })
    .populate('ownerId', 'name email role jobRole')
    .sort({ stageOrder: 1 });

  const recommendations = [];
  // Owner dropdowns offer only people who pass the one owner rule for each step.
  const stepTakers = await Person.find({ status: 'active', role: { $in: stepTakingRoles() } }).select('name role status jobRole calendarScope').sort({ name: 1, _id: 1 }).lean();

  for (const st of stages) {
    const rec = await recommendAssignee(
      {
        workType: piece.contentType,
        stageKey: st.stageKey,
        deadline: st.deadline || st.dueDate,
        workItemId: st._id,
      },
      user
    );

    const recommendedPerson = rec?.recommendedPerson || null;
    const rationale = rec?.rationale || 'Needs owner';

    recommendations.push({
      workItemId: st._id,
      stageKey: st.stageKey,
      stageOrder: st.stageOrder,
      currentOwner: st.ownerId,
      recommendedPerson,
      rationale,
      reason: rec?.reason || null,
      overLimitWarning: rec?.overLimitWarning || null,
      recommendedWorkload: recommendedPerson ? rec.recommendedMetrics : null,
      candidatePool: rec?.candidatePool || [],
      eligibleOwners: (await eligibleOwners(stepTakers, st)).map((p) => ({ _id: String(p._id), name: p.name })),
    });
  }

  return recommendations;
}

/**
 * Assign stage owners across departments
 * Permission: assignment.override
 * Logs overrides and emits notifications
 */
export async function assignStages(assignmentList, user) {
  const userRole = normalizeRole(user.role);
  if (!hasPermission(user, 'assignment.override')) {
    const error = new Error('You do not have permission to assign stage owners.');
    error.statusCode = 403;
    error.code = 'FORBIDDEN_ASSIGNMENT';
    throw error;
  }

  // Steps of approved posts: the SM Manager only. Filling a step that has no owner applies at once;
  // changing an owner is an edit request (reason required) the calendar's approver decides.
  const { OWNER_FIELD_BY_STAGE } = await import('./planGrid.service.js');
  const { assertPlanEditor, requireReason, requestRowCellsEdit } = await import('./editRequest.service.js');
  const direct = [];
  const requests = [];
  for (const assign of assignmentList || []) {
    const wi = mongoose.isValidObjectId(String(assign.workItemId))
      ? await WorkItem.findById(assign.workItemId).select('contentPieceId ownerId stageKey').lean()
      : null;
    const piece = wi?.contentPieceId ? await ContentPiece.findById(wi.contentPieceId).select('rowStatus').lean() : null;
    if (piece?.rowStatus === 'approved') {
      assertPlanEditor(user);
      const target = String(assign.assigneeId || assign.personId || '');
      if (wi.ownerId && String(wi.ownerId) !== target) {
        requireReason(assign.reason ?? assign.overrideReason);
        requests.push({ assign, wi, target });
        continue;
      }
    }
    direct.push(assign);
  }

  // The one owner rule, checked for every assignment before any is saved (all or nothing, 400).
  const planned = [];
  for (const assign of direct) {
    const workItem = await WorkItem.findById(assign.workItemId);
    if (!workItem) continue;
    const assignee = await Person.findById(assign.assigneeId || assign.personId);
    await assertCanOwnStep(assignee, workItem);
    planned.push({ assign, workItem, assignee });
  }

  const sent = [];
  for (const { assign, wi, target } of requests) {
    const res = await requestRowCellsEdit(wi.contentPieceId, { [`${OWNER_FIELD_BY_STAGE[wi.stageKey]}Id`]: target }, assign.reason ?? assign.overrideReason, user, 'tracker');
    sent.push({ ...res.request, rowId: res.rowId, workItemId: String(wi._id) });
  }
  const results = [];

  for (const { assign, workItem, assignee } of planned) {
    const overrideReason = assign.overrideReason;
    const previousOwnerId = workItem.ownerId;

    workItem.ownerId = assignee._id;
    await workItem.save();
    if (String(previousOwnerId || '') !== String(assignee._id)) await afterOwnerChange([workItem._id], user);

    // Log override if reason provided
    if (overrideReason) {
      await AssignmentOverride.create({
        workItemId: workItem._id,
        recommendedPersonId: previousOwnerId || user._id,
        chosenPersonId: assignee._id,
        reason: overrideReason,
        overriddenById: user._id || user.userId,
      });
    }

    await logActivity({
      entityType: 'work_item',
      entityId: workItem._id,
      actor: user,
      action: 'work_item.assigned',
      metadata: {
        stageKey: workItem.stageKey,
        assigneeId: assignee._id,
        assigneeName: assignee.name,
        overrideReason: overrideReason || null,
      },
    });

    // Notify assignee if stage is unlocked
    if (!workItem.isLocked) {
      await createNotification({
        recipient: assignee._id,
        type: 'stage_assigned',
        title: 'New Stage Assigned',
        message: `You were assigned ${workItem.title}. Due date: ${workItem.dueDate ? formatDayKey(dateKeyOf(workItem.dueDate)) : 'not set'}.`,
        link: `/my-work?id=${workItem._id}`,
        metadata: { workItemId: workItem._id },
      });
    }

    results.push(workItem);
  }

  // Applied at once: `assigned`; sent to the approver: `requests` (editRequested when any).
  return { editRequested: sent.length > 0, request: sent[0] || null, requests: sent, assigned: results };
}

/**
 * Reschedule content piece posting date
 * Option to shift unstarted stage due dates
 */
export async function rescheduleContentPiece(id, { postingDate, shiftUnstartedStages = true }, user) {
  const piece = await ContentPiece.findById(id);
  if (!piece) {
    const error = new Error('Content piece not found');
    error.statusCode = 404;
    throw error;
  }

  // In IST calendar days: the new posting day, and the shift in whole days.
  const oldDate = new Date(piece.postingDate);
  const newKey = dateToIstDateKey(postingDate);
  if (!newKey) {
    const error = new Error('Choose a valid publish date.');
    error.statusCode = 400;
    error.code = 'INVALID_DATE';
    throw error;
  }
  const newDate = istDateKeyToDate(newKey);
  const diffDays = daysBetweenKeys(dateToIstDateKey(oldDate), newKey);

  piece.postingDate = newDate;
  await piece.save();

  let shiftedStagesCount = 0;
  if (shiftUnstartedStages && diffDays !== 0) {
    const unstartedStages = await WorkItem.find({
      contentPieceId: piece._id,
      status: 'Not Started',
    });

    for (const st of unstartedStages) {
      const dueKey = dateToIstDateKey(st.deadline || st.dueDate);
      if (dueKey) {
        st.deadline = istDateKeyToDate(addDaysKey(dueKey, diffDays));
        st.dueDate = st.deadline;
        await st.save();
        shiftedStagesCount++;
      }
    }
  }

  await logActivity({
    entityType: 'content_piece',
    entityId: piece._id,
    actor: user,
    action: 'content_piece.rescheduled',
    metadata: {
      oldPostingDate: oldDate,
      newPostingDate: newDate,
      diffDays,
      shiftedStagesCount,
    },
  });

  return piece;
}

/**
 * Skip or restore a stage before it starts
 */
export async function skipOrRestoreStage(pieceId, stageKey, isSkipped, user) {
  const stage = await WorkItem.findOne({ contentPieceId: pieceId, stageKey });
  if (!stage) {
    const error = new Error(`Stage "${stageKey}" not found for this content piece`);
    error.statusCode = 404;
    throw error;
  }

  if (stage.status !== 'Not Started') {
    const error = new Error('Only unstarted stages can be skipped or restored.');
    error.statusCode = 400;
    throw error;
  }

  stage.isSkipped = Boolean(isSkipped);
  await stage.save();

  // If stage was active and unlocked, unlock the next stage
  if (stage.isSkipped && !stage.isLocked) {
    const nextStage = await WorkItem.findOne({
      contentPieceId: pieceId,
      stageOrder: { $gt: stage.stageOrder },
      isSkipped: false,
    }).sort({ stageOrder: 1 });

    if (nextStage) {
      nextStage.isLocked = false;
      nextStage.unlockedAt = new Date();
      await nextStage.save();

      if (nextStage.ownerId) {
        await createNotification({
          recipient: nextStage.ownerId,
          type: 'stage_unlocked',
          title: 'Stage Unlocked',
          message: `Stage ${nextStage.stageKey} for "${stage.title}" is now unlocked.`,
          link: `/my-work?id=${nextStage._id}`,
        });
      }
    }
  }

  await logActivity({
    entityType: 'work_item',
    entityId: stage._id,
    actor: user,
    action: stage.isSkipped ? 'stage.skipped' : 'stage.restored',
    metadata: {
      stageKey,
      pieceId,
    },
  });

  return stage;
}

/**
 * Reassign an existing stage WorkItem
 */
export async function reassignStage(pieceId, { stageKey, newOwnerId, overrideReason }, user) {
  const piece = await ContentPiece.findById(pieceId);
  if (!piece) {
    const error = new Error('Content piece not found');
    error.statusCode = 404;
    throw error;
  }
  const stage = await WorkItem.findOne({ contentPieceId: piece._id, stageKey });
  if (!stage) {
    const error = new Error(`Stage "${stageKey}" not found for this piece`);
    error.statusCode = 404;
    throw error;
  }
  const oldOwnerId = stage.ownerId;
  const newOwner = await Person.findById(newOwnerId);
  if (!newOwner) {
    const error = new Error('New owner not found');
    error.statusCode = 404;
    throw error;
  }
  await assertCanOwnStep(newOwner, stage);
  stage.ownerId = newOwner._id;
  stage.ownerSource = 'manual';
  stage.assignedAt = new Date();
  await stage.save();
  if (String(oldOwnerId || '') !== String(newOwner._id)) await afterOwnerChange([stage._id], user);

  await logActivity({
    entityType: 'work_item',
    entityId: stage._id,
    actor: user,
    action: 'work_item.reassigned',
    metadata: {
      oldOwnerId,
      newOwnerId: newOwner._id,
      overrideReason: overrideReason || null,
      stageKey,
    },
  });

  await createNotification({
    recipient: newOwner._id,
    type: 'stage_assigned',
    title: 'Stage Assigned',
    message: `You were reassigned stage ${stageKey} for "${piece.topic}".`,
    link: `/my-work?id=${stage._id}`,
  });

  return stage;
}

/**
 * Update an existing stage deadline
 */
/** `notify: false` when the caller tells the owner itself (one notice per person per approved edit). */
export async function changeStageDeadline(pieceId, { stageKey, newDeadline }, user, { notify = true } = {}) {
  const piece = await ContentPiece.findById(pieceId);
  if (!piece) {
    const error = new Error('Content piece not found');
    error.statusCode = 404;
    throw error;
  }
  const stage = await WorkItem.findOne({ contentPieceId: piece._id, stageKey });
  if (!stage) {
    const error = new Error(`Stage "${stageKey}" not found for this piece`);
    error.statusCode = 404;
    throw error;
  }
  const oldDeadline = stage.deadline || stage.dueDate;
  const newKey = dateToIstDateKey(newDeadline);
  if (!newKey) {
    const error = new Error('Choose a valid deadline.');
    error.statusCode = 400;
    error.code = 'INVALID_DATE';
    throw error;
  }
  const d = istDateKeyToDate(newKey);
  stage.deadline = d;
  stage.dueDate = d;
  stage.dueDateSource = 'manual';
  await stage.save();

  await logActivity({
    entityType: 'work_item',
    entityId: stage._id,
    actor: user,
    action: 'work_item.deadline_changed',
    metadata: {
      oldDeadline,
      newDeadline: d,
      stageKey,
    },
  });

  if (stage.ownerId && notify) {
    await createNotification({
      recipient: stage.ownerId,
      type: 'stage_deadline_changed',
      title: 'Stage Deadline Changed',
      message: `Deadline for stage ${stageKey} ("${piece.topic}") changed to ${formatDayKey(dateKeyOf(d))}.`,
      link: `/my-work?id=${stage._id}`,
    });
  }

  return stage;
}
