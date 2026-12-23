// Test-only reference: getMyWork exactly as it was before Phase PERF (one lock count and one
// previous-step lookup per step). The batched version must return the same JSON.
import { WorkItem } from '../../src/modules/workItems/model.js';
import { Submission } from '../../src/modules/submissions/model.js';
import { ActivityEvent } from '../../src/modules/activity/model.js';
import { pauseInfoFor } from '../../src/modules/workItems/pause.service.js';
import { attachTimeLabels } from '../../src/modules/workItems/timeLabels.js';
import { revisionNoteFor } from '../../src/modules/workItems/reviewState.js';
import { todayKey, addDaysKey, dateKeyOf, compareUrgentThenDue, stepReviewState } from '@mmp/shared';

export async function legacyGetMyWork(user) {
  const userId = (user._id || user.id || user.userId)?.toString();
  if (!userId) {
    return { overdue: [], today: [], thisWeek: [], upcoming: [], completed: [], stats: {} };
  }

  // IST calendar days (the business time zone), whatever the server clock's zone.
  const todayIst = todayKey();
  const weekEndIst = addDaysKey(todayIst, 7);

  const rawItems = await WorkItem.find({ ownerId: userId, isSkipped: { $ne: true } })
    .populate('departmentId', 'name code')
    .populate('contentPieceId', 'topic contentType postingDate liveUrl brief referenceLink programOrEvent priority')
    .sort({ deadline: 1 });

  const overdue = [];
  const today = [];
  const thisWeek = [];
  const upcoming = [];
  const completed = [];

  const latestVersions = await Submission.aggregate([
    { $match: { workItemId: { $in: rawItems.map((i) => i._id) }, version: { $gt: 0 } } },
    { $sort: { version: -1 } },
    { $group: { _id: '$workItemId', status: { $first: '$status' } } },
  ]);
  const latestStatusOf = new Map(latestVersions.map((row) => [String(row._id), row.status]));

  for (const rawItem of rawItems) {
    const item = rawItem.toObject();
    item.latestSubmissionStatus = latestStatusOf.get(String(item._id)) || null;
    if (item.contentPieceId && item.isLocked) {
      const pieceId = item.contentPieceId._id || item.contentPieceId;
      if (item.stageOrder <= 1) {
        item.isLocked = false;
        WorkItem.updateOne({ _id: item._id }, { $set: { isLocked: false } }).exec();
      } else {
        const precedingUnfinished = await WorkItem.countDocuments({
          contentPieceId: pieceId,
          stageOrder: { $lt: item.stageOrder },
          isSkipped: false,
          status: { $nin: ['Approved', 'Published'] },
        });
        if (precedingUnfinished === 0) {
          item.isLocked = false;
          item.unlockedAt = item.unlockedAt || new Date();
          WorkItem.updateOne({ _id: item._id }, { $set: { isLocked: false, unlockedAt: item.unlockedAt } }).exec();
        }
      }
    }
    if (item.contentPieceId && item.stageOrder > 1) {
      const prevStage = await WorkItem.findOne({
        contentPieceId: item.contentPieceId._id || item.contentPieceId,
        stageOrder: item.stageOrder - 1,
      })
        .select('stageKey deliverableUrl publishedUrl status title ownerId')
        .populate('ownerId', 'name email role jobRole');

      item.previousStage = prevStage ? {
        stageKey: prevStage.stageKey,
        deliverableUrl: prevStage.deliverableUrl,
        publishedUrl: prevStage.publishedUrl,
        status: prevStage.status,
        owner: prevStage.ownerId,
      } : null;
      if (prevStage?.ownerId) {
        item.suggestedDependencyOwner = prevStage.ownerId;
      }
    }

    // Sent back (waiting for Start rework, or rework in progress): the reviewer's message.
    if (item.latestSubmissionStatus === 'changes_requested' && (item.status === 'Feedback' || item.status === 'In Progress')) {
      const sentBack = await Submission.findOne({ workItemId: item._id, version: { $gt: 0 } }).sort({ version: -1 }).lean();
      const note = await revisionNoteFor(item, sentBack);
      if (note) item.latestFeedback = { ...note, reviewer: note.reviewer || 'Creative Manager' };
    } else if (item.status === 'Feedback' && !item.latestSubmissionStatus) {
      // A step sent back before versions existed: the status event that sent it back, else the
      // old Feedback-page entry.
      const statusEvent = await ActivityEvent.findOne({
        entityId: { $in: [item._id, String(item._id)] },
        action: 'work_item.status_changed',
        toStatus: 'Feedback',
        'metadata.comment': { $nin: [null, ''] },
      })
        .sort({ timestamp: -1 })
        .populate('actorId', 'name')
        .lean();
      if (statusEvent) {
        item.latestFeedback = { text: statusEvent.metadata.comment, reviewer: statusEvent.actorId?.name || 'Creative Manager', createdAt: statusEvent.timestamp };
      }
      if (!item.latestFeedback) try {
        const { FeedbackEntry } = await import('../../src/modules/feedback/model.js');
        const latestEntry = await FeedbackEntry.findOne({ workItemId: item._id, isResponse: false })
          .populate('fromPersonId', 'name role jobRole')
          .sort({ createdAt: -1 });
        if (latestEntry) {
          item.latestFeedback = {
            text: latestEntry.text,
            reviewer: latestEntry.fromPersonId?.name || 'Creative Manager',
            createdAt: latestEntry.createdAt,
          };
        }
      } catch {
        // gracefully handle missing feedback entry
      }
    }

    const isCompleted = item.status === 'Approved' || item.status === 'Published' || item.status === 'Done';
    // Pause with lead approval (Request pause, Pause requested, Paused banners).
    if (!isCompleted && (item.pauseState || item.status === 'In Progress')) item.pause = await pauseInfoFor(item, user);
    if (isCompleted) {
      completed.push(item);
      continue;
    }

    // Locked stages belong under Upcoming (rendered greyed out in UI)
    if (item.isLocked) {
      upcoming.push(item);
      continue;
    }

    const dueKey = dateKeyOf(item.deadline || item.dueDate);
    // Waiting on a reviewer: nothing for the owner to do and never overdue (the wait is the
    // approver's); past its due day it sits with Upcoming, not under Overdue.
    const waitingOnReviewer = stepReviewState(item.status, item.latestSubmissionStatus, item.revisions || 0) === 'awaiting_review';
    if (!dueKey) {
      upcoming.push(item);
    } else if (dueKey < todayIst && waitingOnReviewer) {
      upcoming.push(item);
    } else if (dueKey < todayIst) {
      overdue.push(item);
    } else if (dueKey === todayIst) {
      today.push(item);
    } else if (dueKey <= weekEndIst) {
      thisWeek.push(item);
    } else {
      upcoming.push(item);
    }
  }

  const activeCount = overdue.length + today.length + thisWeek.length + upcoming.length;
  const activeItems = [...overdue, ...today, ...thisWeek, ...upcoming];
  const stageAssignmentsCount = activeItems.filter((i) => !!i.stageKey).length;
  const submissionsCount = activeItems.filter((i) => i.status === 'Pending' || i.status === 'Feedback').length;
  const deliverablesCount = activeItems.filter((i) => !!i.deliverableUrl || i.status === 'In Progress').length;

  const totalRevisions = rawItems.reduce((acc, it) => acc + (it.revisions || 0), 0);
  const avgRevisions = rawItems.length > 0 ? Number((totalRevisions / rawItems.length).toFixed(1)) : 0;

  await attachTimeLabels([...overdue, ...today, ...thisWeek, ...upcoming, ...completed.slice(0, 15)]);
  // Urgent first, then by due date, within each group (Phase 7 close-out).
  for (const group of [overdue, today, thisWeek, upcoming]) group.sort(compareUrgentThenDue);

  return {
    overdue,
    today,
    thisWeek,
    upcoming,
    completed: completed.slice(0, 15),
    stats: {
      activeCount,
      overdueCount: overdue.length,
      todayCount: today.length,
      completedCount: completed.length,
      stageAssignmentsCount,
      submissionsCount,
      deliverablesCount,
      avgRevisions,
    },
  };
}
