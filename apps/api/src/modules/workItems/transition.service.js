import { WorkItem } from './model.js';
import { checkDelayReason, recordDelayReason } from './delayReason.js';
import { assertNotManuallyPaused, clearRequestOnSubmit, finishRequestOnSubmit } from './pause.service.js';

/** Intervals a move back to In Progress may end. A reopen pause and an approved pause end only by their own logic. */
const UNBLOCK_KINDS = ['blocked', 'pending'];
import { assertDecidesOn, calendarOf, decidersFor } from './deciders.js';
import { logActivity } from '../activity/service.js';
import { BLOCKER_REASONS, LIVE_URL_ERROR, normalizeRole, getAvailableActions, getWorkspaceMode, isLivePostUrl, livePostUrlError, APPROVER_ROLES, isApprover, isReadOnlyViewer, isWorker } from '@mmp/shared';
import { workspacesLocked } from '../../lib/workspaceLock.js';
import { resolveScope } from '../../lib/scope.js';
import { Person } from '../people/model.js';
import { logger } from '../../lib/logger.js';
import { recordRoundSubmission } from './rounds.js';
import { assertChangedOutputUrl } from '../uploads/outputUrls.js';
import { isHandoverStep, notifyHandoverReady } from './handoff.js';
import { recordBlocker, resolveActiveBlockers } from '../blockers/lifecycle.js';
import { assertCanReopen, assertNotPaused, isPaused, pauseLaterSteps, resumePausedSteps } from './reopen.js';
import * as access from '../../lib/accessResolver.js';
import { hasPermission, isOwnScope, isReadOnly } from '../../lib/roleAccess.js';

export const ALLOWED_TRANSITIONS = {
  'Not Started': ['In Progress', 'Blocked'],
  'In Progress': ['Feedback', 'Pending', 'Blocked', 'Approved', 'Published'],
  'Feedback': ['In Progress', 'Pending', 'Approved', 'Blocked'],
  'Pending': ['Approved', 'Feedback', 'In Progress', 'Blocked', 'Published'],
  'Blocked': ['In Progress', 'Not Started'],
  'Approved': ['Published', 'Feedback', 'In Progress'],
  'Published': ['Feedback', 'In Progress'],
};

/**
 * @param options.reviewDecision Set only by the review decision code (submissions/reviewDecision.js),
 *   never from a request. It alone may apply a review decision to a step that requires review.
 * @param options.ownerSubmission Set only by submit-clips, never from a request. The owner has just
 *   sent a new version, so this move is the submission itself, not a withdrawal.
 *
 * Submitting a review step through this route (toStatus Pending or Feedback) is refused while
 * the workspaces are locked: the step is submitted with POST /api/work/:id/submit-link. When
 * unlocked, the version is created before the step is saved and removed if the save fails.
 */
export async function transitionWorkItem(id, transitionData, user, options = {}) {
  const { toStatus, blockerReason, blockerNote, deliverableUrl, publishedUrl, comment, delayReason } =
    transitionData;

  const workItem = await WorkItem.findById(id);
  if (!workItem) {
    const error = new Error('Work item not found');
    error.statusCode = 404;
    throw error;
  }

  const fromStatus = workItem.status;

  // 1. Who may touch this item comes first, so the answers below never reach anyone else.
  const userId = (user._id || user.id || user.userId)?.toString();
  const ownerIdStr = (workItem.ownerId?._id || workItem.ownerId)?.toString();
  const userRole = normalizeRole(user.role);

  if (isReadOnly(user)) {
    const error = new Error('Executives cannot perform status transitions');
    error.statusCode = 403;
    error.code = 'FORBIDDEN_ACTION';
    throw error;
  }

  if (isOwnScope(user) && ownerIdStr !== userId) {
    const error = new Error('You can only update status for work items assigned to you');
    error.statusCode = 403;
    error.code = 'FORBIDDEN_OWNERSHIP';
    throw error;
  }

  // Same status: nothing to do
  if (fromStatus === toStatus) {
    return workItem;
  }

  // 2. Validate allowed state transition
  const validTargets = ALLOWED_TRANSITIONS[fromStatus] || [];
  if (!validTargets.includes(toStatus)) {
    const error = new Error(
      `Invalid transition from "${fromStatus}" to "${toStatus}". Allowed transitions: ${validTargets.join(', ')}`
    );
    error.statusCode = 400;
    error.code = 'INVALID_TRANSITION';
    throw error;
  }

  // A step paused with the lead's approval does nothing until it is resumed.
  assertNotManuallyPaused(workItem);

  // 3. Central Role & Ownership Authorization Guard
  const { actions, isOwner } = getAvailableActions(user, workItem);

  let requiredAction = null;
  if (fromStatus === 'Not Started' && toStatus === 'In Progress') {
    requiredAction = 'start';
  } else if (toStatus === 'Pending') {
    requiredAction = 'submit_for_approval';
  } else if (toStatus === 'Published') {
    requiredAction = 'mark_as_posted';
  } else if (toStatus === 'Blocked') {
    requiredAction = 'mark_blocked';
  } else if (fromStatus === 'Pending' && toStatus === 'Approved') {
    requiredAction = 'approve';
  } else if (fromStatus === 'Pending' && toStatus === 'Feedback') {
    requiredAction = 'request_revision';
  } else if (fromStatus === 'Blocked' && toStatus === 'In Progress') {
    requiredAction = 'resolve_blocker';
  } else if (fromStatus === 'Feedback' && toStatus === 'In Progress') {
    requiredAction = 'start';
  }

  // Self-approval guard
  if (toStatus === 'Approved') {
    if (ownerIdStr === userId) {
      const error = new Error('The owner can never approve their own stage');
      error.statusCode = 403;
      error.code = 'FORBIDDEN_SELF_APPROVAL';
      throw error;
    }
    await assertDecidesOn(user, calendarOf(workItem), {
      roleCode: 'FORBIDDEN_APPROVAL',
      roleMessage: 'Review stages can be approved only by Creative Manager and Admin. SM Manager and the owner cannot approve.',
    });
  }

  const isFinishedStep = fromStatus === 'Approved' || fromStatus === 'Published';
  const isReopen = isFinishedStep && (toStatus === 'Feedback' || toStatus === 'In Progress');
  const isReviewerRevision = fromStatus === 'Pending' && toStatus === 'Feedback';

  // Reopening a finished step: creative_lead/growth_lead and admin only, and never your own work.
  if (isReopen && (!hasPermission(user, 'review.decide') || ownerIdStr === userId)) {
    const error = new Error('Only a Creative Manager or Admin who does not own this step can reopen it');
    error.statusCode = 403;
    error.code = 'FORBIDDEN_REOPEN';
    throw error;
  }
  if (isReopen) await assertDecidesOn(user, calendarOf(workItem), { roleCode: 'FORBIDDEN_REOPEN' });
  // Only a finished review step, and never once the deliverable is posted or handed over.
  if (isReopen) await assertCanReopen(workItem);
  // A paused step is not decided until every earlier step it waits on is approved again.
  if (isPaused(workItem) && (options.reviewDecision || toStatus === 'Approved' || toStatus === 'Published' || isReviewerRevision)) {
    assertNotPaused(workItem);
  }

  // Requesting a revision follows the same reviewer rule as every other decision path.
  if (isReviewerRevision && !options.reviewDecision) {
    await assertDecidesOn(user, calendarOf(workItem), {
      roleCode: 'FORBIDDEN_ACTION',
      roleMessage: 'Only Creative Manager or Admin can request revisions',
    });
    if (ownerIdStr === userId) {
      const error = new Error('You cannot review your own work');
      error.statusCode = 403;
      error.code = 'FORBIDDEN_SELF_APPROVAL';
      throw error;
    }
  }

  // An owner cannot take a step out of review while its latest version waits on a reviewer.
  if (isOwner && !options.reviewDecision && !options.ownerSubmission) {
    const { assertOwnerCanLeaveReview } = await import('../submissions/reviewDecision.js');
    await assertOwnerCanLeaveReview(workItem);
  }

  const isOwnerSubmission =
    (toStatus === 'Pending' || toStatus === 'Feedback') && !isReopen && !isReviewerRevision;
  const needsVersion = isOwnerSubmission && Boolean(workItem.contentPieceId || workItem.reviewRequired);
  // "Start rework" is the owner's Feedback -> In Progress on a step that was sent back. While
  // the latest version still waits on a reviewer, assertOwnerCanLeaveReview above refuses it.
  let latestVersion = null;
  if (needsVersion) {
    const { latestRealSubmission } = await import('../submissions/reviewDecision.js');
    latestVersion = await latestRealSubmission(workItem._id);
  }

  // A step that requires review is decided through the review flow, which needs a rating.
  if (workItem.reviewRequired && !options.reviewDecision) {
    let bypassesReview = toStatus === 'Approved' || isReviewerRevision;
    if (fromStatus === 'Feedback' && toStatus === 'In Progress' && !isOwner) {
      const { Submission } = await import('../submissions/model.js');
      const latest = await Submission.findOne({ workItemId: workItem._id, version: { $gt: 0 } }).sort({ version: -1 });
      bypassesReview = latest?.status === 'submitted';
    }
    if (bypassesReview) {
      const error = new Error('This step requires review. Use the review flow to approve it or request changes.');
      error.statusCode = 409;
      error.code = 'USE_REVIEW_FLOW';
      throw error;
    }
  }

  // Worker actions guard: A user never gets worker actions on a task they do not own
  // Note: On legacy standalone work items (no stageKey), sm_manager can publish and head can request rework.
  let isWorkerAction = ['start', 'submit_for_approval', 'mark_as_posted', 'mark_blocked'].includes(requiredAction);
  if (fromStatus === 'Feedback' && toStatus === 'In Progress' && hasPermission(user, 'review.decide') && !isOwner) {
    // A reviewer moving a step back is a decision: their calendar only.
    await assertDecidesOn(user, calendarOf(workItem), { roleCode: 'FORBIDDEN_ACTION' });
    isWorkerAction = false;
  }
  if (toStatus === 'Published' && !workItem.stageKey && (await access.can(user, 'publish.post', { calendar: calendarOf(workItem) }))) {
    isWorkerAction = false;
  }
  // The SM manager and admin may also mark a Post step posted, writing its caption (Phase 5d).
  if (toStatus === 'Published' && workItem.stageKey === 'Post' && (await access.can(user, 'publish.post', { calendar: calendarOf(workItem) }))) {
    isWorkerAction = false;
  }

  if (isWorkerAction && !isOwner) {
    const error = new Error(
      `Action not permitted for your role: ${requiredAction || toStatus}. You must hold the appropriate role or stage ownership.`
    );
    error.statusCode = 403;
    error.code = 'FORBIDDEN_ACTION';
    throw error;
  }

  // Workspace mode guard: submit_for_approval requires edit mode
  if (requiredAction === 'submit_for_approval' && isOwner) {
    const mode = getWorkspaceMode(user, workItem);
    if (mode !== 'edit') {
      const error = new Error('Action not permitted: Workspace is not in edit mode.');
      error.statusCode = 403;
      error.code = 'FORBIDDEN_ACTION';
      throw error;
    }
  }

  // Who may submit is settled above. How a review step is submitted:
  if (needsVersion && !options.ownerSubmission) {
    if (workspacesLocked()) {
      const error = new Error('Submit this step with a link.');
      error.statusCode = 409;
      error.code = 'USE_SUBMIT_LINK';
      throw error;
    }
    // Sent back and not started again: resubmit only after Start rework.
    const { assertReworkStarted } = await import('../submissions/reviewDecision.js');
    assertReworkStarted(workItem, latestVersion);
  }

  // Precondition: Worker cannot submit without having started
  if (toStatus === 'Pending' || toStatus === 'Feedback') {
    if (fromStatus === 'Not Started') {
      const error = new Error('You must start this work item before submitting deliverables');
      error.statusCode = 400;
      error.code = 'MUST_START_BEFORE_SUBMIT';
      throw error;
    }
    if (!workItem.startedAt) {
      workItem.startedAt = workItem.createdAt || new Date();
    }
  }

  // Blocker resolution guard: Owner, SM Manager, or Admin only
  if (fromStatus === 'Blocked' && toStatus === 'In Progress') {
    if (!isOwner && !hasPermission(user, 'blocker.resolve.any')) {
      const error = new Error(
        'Action not permitted for your role: resolve_blocker. You must hold the appropriate role or stage ownership.'
      );
      error.statusCode = 403;
      error.code = 'FORBIDDEN_ACTION';
      throw error;
    }
  }

  const now = new Date();

  // 5. Blocker Reason Guard & Interval Tracking: mandatory when toStatus is Blocked
  if (toStatus === 'Blocked') {
    if (!blockerReason || !BLOCKER_REASONS.includes(blockerReason)) {
      const error = new Error(
        'A valid blockerReason is strictly required when transitioning a work item to Blocked'
      );
      error.statusCode = 400;
      error.code = 'BLOCKER_REASON_REQUIRED';
      throw error;
    }
    workItem.blockerReason = blockerReason;
    workItem.blockerNote = blockerNote || '';

    if (!workItem.intervals) workItem.intervals = [];
    const blockedInterval = {
      kind: 'blocked',
      startedAt: now,
      endedAt: null,
      reason: blockerReason || null,
      note: blockerNote || '',
    };
    workItem.intervals.push(blockedInterval);

    if (workItem.rounds && workItem.rounds.length > 0) {
      const curRound = workItem.rounds[workItem.rounds.length - 1];
      if (!curRound.intervals) curRound.intervals = [];
      curRound.intervals.push(blockedInterval);
    }
  } else if (fromStatus === 'Blocked') {
    // Clear blocker reason once unblocked and close the open blocked/waiting intervals only:
    // a reopen pause or an approved pause has its own end.
    workItem.blockerReason = null;
    workItem.blockerNote = '';
    if (Array.isArray(workItem.intervals)) {
      for (const iv of workItem.intervals) {
        if (!iv.endedAt && UNBLOCK_KINDS.includes(iv.kind)) iv.endedAt = now;
      }
    }
    if (workItem.rounds && workItem.rounds.length > 0) {
      const curRound = workItem.rounds[workItem.rounds.length - 1];
      if (Array.isArray(curRound?.intervals)) {
        for (const iv of curRound.intervals) {
          if (!iv.endedAt && UNBLOCK_KINDS.includes(iv.kind)) iv.endedAt = now;
        }
      }
    }
  }

  // A decision belongs to the round that was reviewed, not the new round started below.
  const roundBeingDecided = workItem.rounds?.length ? workItem.rounds[workItem.rounds.length - 1] : null;

  // 6. Starting work and round tracking
  if (toStatus === 'In Progress') {
    if (!workItem.startedAt) {
      workItem.startedAt = now;
    }
    // Close any lingering blocked/waiting interval (not a reopen pause or an approved pause)
    if (Array.isArray(workItem.intervals)) {
      for (const iv of workItem.intervals) {
        if (!iv.endedAt && UNBLOCK_KINDS.includes(iv.kind)) iv.endedAt = now;
      }
    }
    if (!workItem.rounds || workItem.rounds.length === 0) {
      workItem.rounds = [
        {
          roundNumber: 1,
          startedAt: workItem.startedAt || now,
          intervals: [],
        },
      ];
    } else {
      const curRound = workItem.rounds[workItem.rounds.length - 1];
      if (curRound && (curRound.decision || curRound.submittedAt)) {
        workItem.rounds.push({
          roundNumber: workItem.rounds.length + 1,
          startedAt: now,
          intervals: [],
        });
      } else if (curRound && Array.isArray(curRound.intervals)) {
        for (const iv of curRound.intervals) {
          if (!iv.endedAt && UNBLOCK_KINDS.includes(iv.kind)) iv.endedAt = now;
        }
      }
    }
  }

  // A new deliverable link is checked before anything below writes or notifies.
  if (deliverableUrl) await assertChangedOutputUrl(deliverableUrl, workItem.deliverableUrl, 'deliverableUrl');

  // Posting a Post step: the live post link only (https, any host). No caption or hashtags
  // are asked for or saved; captions saved earlier are left as they are.
  const isPosting = toStatus === 'Published' && workItem.stageKey === 'Post';
  const newPublishedUrl = typeof publishedUrl === 'string' ? publishedUrl.trim() : '';
  if (newPublishedUrl && newPublishedUrl !== (workItem.publishedUrl || '').trim() && !isLivePostUrl(newPublishedUrl)) {
    const error = new Error(`publishedUrl: ${livePostUrlError(newPublishedUrl) || LIVE_URL_ERROR}`);
    error.statusCode = 400;
    error.code = 'INVALID_LIVE_URL';
    error.details = { field: 'publishedUrl' };
    throw error;
  }
  // Posting needs a post link: https, and not a site homepage (Published page).
  if (isPosting && !isLivePostUrl(newPublishedUrl || workItem.publishedUrl)) {
    const error = new Error(livePostUrlError(newPublishedUrl || workItem.publishedUrl) || LIVE_URL_ERROR);
    error.statusCode = 400;
    error.code = newPublishedUrl || workItem.publishedUrl ? 'INVALID_LIVE_URL' : 'LIVE_URL_REQUIRED';
    error.details = { field: 'publishedUrl' };
    throw error;
  }

  // Posting after the Post step's deadline (IST days): a delay reason first, before anything is saved.
  const postDelay = isPosting && !options.reviewDecision ? await checkDelayReason(workItem, delayReason, now) : null;
  // A submission made through this route (not submit-link, /submit or submit-clips, which check
  // their own): late needs a reason too.
  const submitDelay = isOwnerSubmission && !options.reviewDecision && !options.ownerSubmission ? await checkDelayReason(workItem, delayReason, now) : null;

  // Publishing also updates the content piece (step 8, after this step is saved). Validate that
  // update first, so an invalid piece is a 400 with nothing changed, not a 500 with the step
  // already marked Published (Phase 6).
  if (toStatus === 'Published' && workItem.contentPieceId) {
    const { ContentPiece } = await import('../calendar/contentPiece.model.js');
    const piece = await ContentPiece.findById(workItem.contentPieceId);
    if (piece) {
      piece.publishedAt = now;
      piece.liveUrl = (typeof publishedUrl === 'string' && publishedUrl.trim()) || workItem.publishedUrl || piece.liveUrl;
      try {
        await piece.validate();
      } catch (validationError) {
        const fields = Object.keys(validationError?.errors || {});
        const error = new Error(
          `This content piece has invalid details${fields.length ? ` (${fields.join(', ')})` : ''}. Fix them before marking it as posted.`
        );
        error.statusCode = 400;
        error.code = 'CONTENT_PIECE_INVALID';
        error.details = { fields };
        throw error;
      }
    }
  }

  // 7. Revision Counter: one revision per reviewer decision, and the owner is told once.
  let countedRevision = false;
  // The owner's own move back to In Progress (Start rework) is not a revision: the decision
  // that sent the step back already counted it and already notified them.
  if (
    ((fromStatus === 'Feedback' || fromStatus === 'Pending') && toStatus === 'In Progress' && !isOwner) ||
    (fromStatus === 'Pending' && toStatus === 'Feedback')
  ) {
    workItem.revisions = (workItem.revisions || 0) + 1;
    countedRevision = true;
    workItem.changesRequestedAt = now;
    workItem.decisionAt = now;
    if (roundBeingDecided) {
      if (!roundBeingDecided.decisionAt) roundBeingDecided.decisionAt = now;
      if (!roundBeingDecided.decision) roundBeingDecided.decision = 'changes_requested';
    }
    if (workItem.ownerId) {
      const { createNotification } = await import('../notifications/service.js');
      await createNotification({
        recipient: workItem.ownerId?._id || workItem.ownerId,
        type: 'revision_requested',
        title: 'Revision Requested on Stage Deliverable',
        message: `Creative Manager requested a revision on ${workItem.title}. Note: ${comment || 'Please update and resubmit.'}`,
        link: `/my-work?id=${workItem._id}`,
        metadata: { workItemId: workItem._id, comment },
      });
    }
  }

  // 8. Deliverable / Published URLs update if provided
  if (deliverableUrl) {
    workItem.deliverableUrl = deliverableUrl.trim();
  }
  if (publishedUrl) {
    workItem.publishedUrl = publishedUrl.trim();
  }

  // 9. Submissions, Approvals and Publishing
  // A reviewer's decision or a reopen is not a submission, so it records no submit time.
  const isNewSubmission = isOwnerSubmission;
  if (isReopen && toStatus === 'Feedback') {
    // The reopened work is a new round; the next submit must not overwrite the decided one.
    if (!workItem.rounds) workItem.rounds = [];
    workItem.rounds.push({ roundNumber: workItem.rounds.length + 1, startedAt: now, intervals: [] });
  }
  if (isNewSubmission) {
    if (!workItem.submittedAt) {
      workItem.submittedAt = now;
    } else {
      workItem.resubmittedAt = now;
    }
    recordRoundSubmission(workItem, now);
  }

  if (toStatus === 'Approved') {
    workItem.approvedAt = now;
    workItem.decisionAt = now;
    if (Array.isArray(workItem.intervals)) {
      for (const iv of workItem.intervals) {
        if (!iv.endedAt) iv.endedAt = now;
      }
    }
    if (workItem.rounds && workItem.rounds.length > 0) {
      const curRound = workItem.rounds[workItem.rounds.length - 1];
      curRound.decisionAt = now;
      curRound.decision = 'approved';
      if (Array.isArray(curRound?.intervals)) {
        for (const iv of curRound.intervals) {
          if (!iv.endedAt) iv.endedAt = now;
        }
      }
    }
  }

  if (toStatus === 'Published') {
    workItem.postedAt = now;
    if (!workItem.approvedAt) workItem.approvedAt = now;
    if (Array.isArray(workItem.intervals)) {
      for (const iv of workItem.intervals) {
        if (!iv.endedAt) iv.endedAt = now;
      }
    }
    if (workItem.rounds && workItem.rounds.length > 0) {
      const curRound = workItem.rounds[workItem.rounds.length - 1];
      if (!curRound.decisionAt) curRound.decisionAt = now;
      if (!curRound.decision) curRound.decision = 'approved';
    }
  }

  // A worker's submission must end up with a real version for the reviewer to decide. It is
  // created before the step is saved, and removed again if the save fails, so the step never
  // waits for review without a version.
  let createdVersion = null;
  if (needsVersion) {
    const { Submission } = await import('../submissions/model.js');
    const { shootDetailsFor } = await import('../submissions/shootDetails.js');
    // A reopened step never reuses a version from before its last decision.
    const lastDecision = Math.max(...[workItem.decisionAt, workItem.approvedAt, workItem.changesRequestedAt].filter(Boolean).map((d) => new Date(d).getTime()), 0);
    const stillAwaiting =
      latestVersion?.status === 'submitted' && (!latestVersion.submittedAt || new Date(latestVersion.submittedAt).getTime() > lastDecision);
    if (!stillAwaiting) {
      const kind =
        workItem.stageKey === 'Shoot' || workItem.stageKey === 'Edit' ? 'video' : 'document';
      const url = deliverableUrl || workItem.deliverableUrl || '';
      createdVersion = await Submission.create({
        workItemId: workItem._id,
        contentPieceId: workItem.contentPieceId || null,
        stageKey: workItem.stageKey,
        version: (latestVersion?.version || 0) + 1,
        kind,
        linkUrl: url,
        notes: comment || '',
        ...shootDetailsFor(workItem),
        files: url ? [{ name: 'deliverable', url }] : [],
        submittedById: userId,
        submittedAt: new Date(),
        status: 'submitted',
        versionToken: (await import('crypto')).randomUUID(),
      });
    }
  }

  workItem.status = toStatus;
  // Submitting (or posting) withdraws a pending pause request, in this same step write.
  const withdrewPause = (isOwnerSubmission || toStatus === 'Published') && clearRequestOnSubmit(workItem);
  try {
    await workItem.save();
  } catch (error) {
    if (createdVersion) {
      const { Submission } = await import('../submissions/model.js');
      await Submission.deleteOne({ _id: createdVersion._id });
    }
    throw error;
  }
  // A late post keeps its delay reason (one entry per post).
  if (postDelay) await recordDelayReason(workItem._id, postDelay, user, { version: null, kind: 'post' });
  if (submitDelay) await recordDelayReason(workItem._id, submitDelay, user, { version: createdVersion?.version ?? null, kind: 'submission' });

  // A change request decided here (Work Detail fallback): round 4 in this cycle flags the step.
  if (countedRevision) {
    const { flagAfterChangesRequested } = await import('../feedback/service.js');
    await flagAfterChangesRequested(workItem, user);
  }

  if (withdrewPause) {
    try {
      await finishRequestOnSubmit(workItem, user);
    } catch (err) {
      // The step is already saved without its request; the owner can still cancel the record.
    }
  }

  // Blocking always leaves a blocker record (remembering the status before), and leaving
  // Blocked closes it, whichever screen did it.
  if (toStatus === 'Blocked') {
    await recordBlocker(workItem, {
      reason: blockerReason,
      notes: blockerNote || '',
      blockedById: user._id || userId,
      statusBefore: fromStatus,
    });
  } else if (fromStatus === 'Blocked') {
    await resolveActiveBlockers(workItem._id, user._id || userId, comment || 'Resolved by status change');
  }

  // Reopened: unfinished later steps pause until this step is approved again.
  if (isReopen) await pauseLaterSteps(workItem);

  // The status is saved. For a review decision, nothing after this point can fail it:
  // the decision stands, and a failure here is logged. A missed unlock is repaired by
  // reconcileContentPieceStageLocks the next time the step is opened.
  const afterStatusSaved = async () => {
  // 8. Scope Reset R3: Content Flow Hand-offs & Stage Unlocking
  if (workItem.contentPieceId) {
    const { ContentPiece } = await import('../calendar/contentPiece.model.js');
    const { createNotification } = await import('../notifications/service.js');

    // If stage approved / completed, unlock next unskipped stage
    if (toStatus === 'Approved' || toStatus === 'Published') {
      // Approved again: the steps it paused resume (if nothing else still holds them).
      if (toStatus === 'Approved') await resumePausedSteps(workItem);
      await unlockNextStage(workItem);
    }

    // If stage published, update parent ContentPiece & turnaround days
    if (toStatus === 'Published') {
      const piece = await ContentPiece.findById(workItem.contentPieceId);
      if (piece) {
        const now = new Date();
        piece.publishedAt = now;
        piece.liveUrl = workItem.publishedUrl || piece.liveUrl;

        const firstStage = await WorkItem.findOne({
          contentPieceId: piece._id,
        }).sort({ stageOrder: 1 });

        const startTimestamp = firstStage?.createdAt || piece.createdAt || now;
        const diffMs = now.getTime() - new Date(startTimestamp).getTime();
        const turnaroundDays = Math.max(0, Math.round(diffMs / (1000 * 3600 * 24)));

        piece.turnaroundDays = turnaroundDays;
        await piece.save();
      }
    }

    // If review requested (moved to Feedback or Pending), notify Creative Managers
    if (isNewSubmission) {
      // Phase 13: the lead of the step's calendar.
      const creativeHeads = await decidersFor(calendarOf(workItem));
      for (const ch of creativeHeads) {
        await createNotification({
          recipient: ch._id,
          type: 'approval_requested',
          title: 'Deliverable Review Requested',
          message: `${workItem.title} (${workItem.stageKey || 'Stage'}) submitted by ${user.name || 'Worker'} for approval.`,
          link: `/feedback/review-studio?workItemId=${workItem._id}`,
          metadata: { workItemId: workItem._id, contentPieceId: workItem.contentPieceId },
        });
      }
    }
  }

  // The approval is saved: an approved non-postable Design step is ready to hand over.
  // A failed notification never undoes the approval.
  if (toStatus === 'Approved' && isHandoverStep(workItem)) {
    try {
      await notifyHandoverReady(workItem);
    } catch (err) {
      logger.warn({ err: err.message, workItemId: String(workItem._id) }, 'Failed to send handover notification');
    }
  }

  // 9. Emit immutable ActivityEvent
  await logActivity({
    entityType: 'work_item',
    entityId: workItem._id,
    actor: user,
    action: 'work_item.status_changed',
    fromStatus,
    toStatus,
    metadata: {
      title: workItem.title,
      blockerReason: workItem.blockerReason,
      blockerNote: workItem.blockerNote,
      deliverableUrl: workItem.deliverableUrl,
      publishedUrl: workItem.publishedUrl,
      revisions: workItem.revisions,
      comment,
    },
  });
  };

  if (options.reviewDecision) {
    try {
      await afterStatusSaved();
    } catch (error) {
      logger.error({ err: error?.message, workItemId: String(workItem._id) }, 'Review decision saved, but a follow-up step failed');
    }
  } else {
    await afterStatusSaved();
  }

  return WorkItem.findById(workItem._id)
    .populate('departmentId', 'name code')
    .populate('ownerId', 'name email role jobRole');
}

export async function unlockNextStage(workItem) {
  if (!workItem || !workItem.contentPieceId) return null;

  const nextStage = await WorkItem.findOne({
    contentPieceId: workItem.contentPieceId,
    stageOrder: { $gt: workItem.stageOrder },
    isSkipped: false,
  }).sort({ stageOrder: 1 });

  if (nextStage && nextStage.isLocked) {
    nextStage.isLocked = false;
    nextStage.unlockedAt = new Date();
    await nextStage.save();

    const { createNotification } = await import('../notifications/service.js');
    const { Person } = await import('../people/model.js');

    if (nextStage.ownerId) {
      await createNotification({
        recipient: nextStage.ownerId,
        type: 'stage_unlocked',
        title: 'Stage Unlocked',
        message: `Stage ${nextStage.stageKey} for "${workItem.title}" is now unlocked.`,
        link: `/my-work?id=${nextStage._id}`,
      });
    } else {
      const smManagers = await access.recipientsFor('step.needs_owner', nextStage);
      for (const sm of smManagers) {
        await createNotification({
          recipient: sm._id,
          type: 'needs_owner',
          title: 'Stage Unlocked - Needs Owner',
          message: `Stage ${nextStage.stageKey} for "${workItem.title}" is unlocked and needs an owner.`,
          link: `/calendar?tab=tracker`,
        });
      }
    }
    return nextStage;
  }
  return null;
}

export async function reconcileContentPieceStageLocks(contentPieceId) {
  if (!contentPieceId) return;
  const stages = await WorkItem.find({ contentPieceId }).sort({ stageOrder: 1 });
  let precedingComplete = true;

  for (let i = 0; i < stages.length; i++) {
    const stage = stages[i];
    if (i === 0) {
      if (stage.isLocked) {
        stage.isLocked = false;
        await stage.save();
      }
    } else {
      if (precedingComplete) {
        if (stage.isLocked) {
          stage.isLocked = false;
          stage.unlockedAt = stage.unlockedAt || new Date();
          await stage.save();
        }
      }
    }

    if (!stage.isSkipped) {
      if (stage.status !== 'Approved' && stage.status !== 'Published') {
        precedingComplete = false;
      }
    }
  }
}


