// Test-only reference: getCalendarWorkItems as it was before Phase PERF (full step documents).
// The trimmed version must give the same values for every field the calendar page reads.
import { WorkItem } from '../../src/modules/workItems/model.js';
import { ContentPiece } from '../../src/modules/calendar/contentPiece.model.js';
import { CalendarPlan } from '../../src/modules/calendar/plan.model.js';
import { markAwaitingReview } from '../../src/modules/workItems/reviewState.js';
import { isOwnScope } from '../../src/lib/roleAccess.js';
import { isPostableWorkType, isPastDueDay } from '@mmp/shared';

function isPastDeadline(deadline, status) {
  if (!deadline || status === 'Approved' || status === 'Published') return false;
  return new Date(deadline) < new Date();
}

async function individualPlanIds(planIds) {
  if (planIds.length === 0) return new Set();
  const plans = await CalendarPlan.find({ _id: { $in: planIds }, kind: 'individual' }).select('_id').lean();
  return new Set(plans.map((plan) => String(plan._id)));
}

export async function legacyGetCalendarWorkItems(filters = {}, user) {
  const query = {};

  if (user && isOwnScope(user)) {
    const userId = (user._id || user.id || user.userId)?.toString();
    query.ownerId = userId;
  } else if (filters.ownerId && filters.ownerId !== 'all') {
    query.ownerId = filters.ownerId;
  }

  if (filters.calendar && filters.calendar !== 'all') {
    query.calendar = filters.calendar;
  }

  if (filters.departmentId && filters.departmentId !== 'all') {
    query.departmentId = filters.departmentId;
  }

  if (filters.status && filters.status !== 'all') {
    query.status = filters.status;
  }

  const startParam = filters.start || filters.startDate;
  const endParam = filters.end || filters.endDate;

  if (startParam && endParam) {
    query.deadline = {
      $gte: new Date(startParam),
      $lte: new Date(endParam),
    };
  }

  const workItems = await WorkItem.find(query)
    .populate('departmentId', 'name code')
    .populate('ownerId', 'name email role jobRole avatarUrl')
    .sort({ deadline: 1 })
    .lean();
  await markAwaitingReview(workItems);

  // Individual work: from an individual plan, or not part of any plan.
  const stepPieces = await ContentPiece.find({ _id: { $in: workItems.map((w) => w.contentPieceId).filter(Boolean) } })
    .select('planId')
    .lean();
  const individualSteps = await individualPlanIds(stepPieces.map((piece) => piece.planId));
  const planOfPiece = new Map(stepPieces.map((piece) => [String(piece._id), String(piece.planId)]));
  for (const item of workItems) {
    // The Overdue rule (IST due day, unlocked); a step waiting on a reviewer is never overdue.
    item.isOverdue =
      !item.awaitingReview && item.status !== 'Pending' && !item.isLocked && !item.isSkipped &&
      item.status !== 'Approved' && item.status !== 'Published' && isPastDueDay(item.deadline, new Date());
    item.isIndividual = !item.contentPieceId || individualSteps.has(planOfPiece.get(String(item.contentPieceId)));
  }

  // If not scoped to worker personal view, also include publish date events from ContentPiece
  if (!isOwnScope(user) && startParam && endParam) {
    const pieceQuery = {
      postingDate: {
        $gte: new Date(startParam),
        $lte: new Date(endParam),
      },
    };
    if (filters.calendar && filters.calendar !== 'all') {
      pieceQuery.calendar = filters.calendar;
    }

    const pieces = await ContentPiece.find(pieceQuery)
      .populate('postingOwnerId', 'name email role')
      .lean();

    const individualPieces = await individualPlanIds(pieces.map((p) => p.planId));
    // A publish date shows the state of the piece's final step, so its colour matches that step.
    const finalSteps = await WorkItem.find({ contentPieceId: { $in: pieces.map((p) => p._id) } })
      .select('contentPieceId stageOrder status isLocked')
      .sort({ stageOrder: 1 })
      .lean();
    const finalStepOfPiece = new Map(finalSteps.map((step) => [String(step.contentPieceId), step]));

    const publishItems = pieces.map((p) => {
      const isPostable = isPostableWorkType(p.contentType);
      const prefix = isPostable ? 'Publish' : 'Needed by';
      const ownerName = p.postingOwnerId?.name ? ` (${p.postingOwnerId.name})` : '';
      const finalStep = finalStepOfPiece.get(String(p._id));
      // No steps yet: the post is planned, whatever its row's review state. An approved plan row is
      // not finished work (showing it as Approved read as "the workflow is done").
      const status = finalStep ? finalStep.status : 'Planned';
      return {
        _id: `pub_${p._id.toString()}`,
        title: `${prefix}: ${p.topic}${ownerName}`,
        displayTitle: `${prefix}: ${p.topic}${ownerName}`,
        topic: p.topic,
        workType: p.contentType,
        status,
        isLocked: Boolean(finalStep?.isLocked),
        isOverdue: finalStep ? isPastDeadline(p.postingDate, status) : false,
        isIndividual: individualPieces.has(String(p.planId)),
        workItemId: finalStep?._id || null,
        deadline: p.postingDate,
        calendar: p.calendar || 'sm',
        isPublishDate: true,
        isPublishEvent: true,
        // Approved in the plan but its work steps were never created (the workflow did not start).
        stepsMissing: !finalStep && p.rowStatus === 'approved',
        ownerId: p.postingOwnerId || null,
      };
    });

    return [...workItems, ...publishItems].sort((a, b) => new Date(a.deadline) - new Date(b.deadline));
  }

  return workItems;
}
