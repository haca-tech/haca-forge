import crypto from 'crypto';
import { checkDelayReason, recordDelayReason } from '../workItems/delayReason.js';
import { flagAfterChangesRequested } from '../feedback/service.js';
import { assertNotManuallyPaused, clearRequestOnSubmit, finishRequestOnSubmit } from '../workItems/pause.service.js';
import { calendarOf, canDecideOn, decidersFor, decisionCalendarFilter } from '../workItems/deciders.js';
import { hasPermission, isOwnScope, isSuperuser, seesAll } from '../../lib/roleAccess.js';
import mongoose from 'mongoose';
import { Submission, SubmissionComment, Rating, EditorLock } from './model.js';
import { WorkItem } from '../workItems/model.js';
import { ContentPiece } from '../calendar/contentPiece.model.js';
import { CalendarPlan } from '../calendar/plan.model.js';
import { Person } from '../people/model.js';
import { sanitizeDocumentPayload } from './sanitizer.js';
import { shootDetailsFor } from './shootDetails.js';
import { logActivity } from '../activity/service.js';
import { recordRoundSubmission } from '../workItems/rounds.js';
import { assertCanHoldEditorLock, canSeePrivateReview, isTeamMember, requireParticipant } from '../workItems/access.js';
import { visibleVersionsFilter } from '../workItems/viewerRules.js';
import { createNotification, getSocketIO } from '../notifications/service.js';
import { userRooms, withoutContact } from '../../lib/socketHub.js';
import * as access from '../../lib/accessResolver.js';
import { assertOutputUrl, assertOutputFiles } from '../uploads/outputUrls.js';
import {
  assertDecisionAllowed,
  assertValidRating,
  approveSubmission,
  claimSubmission,
  releaseSubmission,
  afterDecision,
  applyChangesRequested,
  clipReviewApplies,
  assertReworkStarted,
  isAwaitingDecision,
  assertRootCause,
} from './reviewDecision.js';
import {
  STAGE_PRIMARY_OUTPUT_KIND,
  STAGE_FALLBACK_OUTPUT_KIND,
  DRIVE_LINK_ERROR,
  isWebLink,
  normalizeRole,
  getWorkspaceMode,
  stepAllowsManyLinks,
  stepRequiresLink,
  APPROVER_ROLES,
  READ_ONLY_VIEWER_ROLES,
  isApprover,
  isReadOnlyViewer,
  isWorker,
  canSeeAllReviewText,
  canDecide,
} from '@mmp/shared';
import { istDayDiff } from '@mmp/shared';
import { compareTodo, reviewOrderFields } from '../reviewHub/order.js';

/**
 * Checks if user has access to a content piece (owner or team contributor)
 */
async function canAccessPieceOutputs(user, pieceId) {
  const role = normalizeRole(user.role);
  if (seesAll(role)) {
    return true;
  }
  const userId = (user._id || user.id || user.userId)?.toString();
  // Check if user is an owner of any stage in this piece
  const count = await WorkItem.countDocuments({
    contentPieceId: pieceId,
    ownerId: userId,
  });
  return count > 0;
}

/**
 * Validates whether a submission has non-empty output matching the stage's requirements
 */
function validateNonEmptySubmission(kind, stageKey, document, files, linkUrl) {
  const normalizedLink = (linkUrl || '').trim();

  if (kind === 'document' || stageKey === 'Content' || stageKey === 'Script') {
    // Document requires json or htmlSnapshot, or link fallback
    const hasDoc = Boolean(
      (document?.json && Object.keys(document.json).length > 0) ||
      (document?.htmlSnapshot && document.htmlSnapshot.trim().length > 0)
    );
    if (!hasDoc && !normalizedLink) {
      const err = new Error('Document submission is empty. Please provide document content or a valid external link.');
      err.statusCode = 400;
      err.code = 'EMPTY_SUBMISSION';
      throw err;
    }
    return;
  }

  if (kind === 'video' || stageKey === 'Shoot' || stageKey === 'Edit') {
    // Video requires at least 1 video file or link fallback
    const hasVideo = Array.isArray(files) && files.length > 0 && files.some(f => Boolean(f.url));
    if (!hasVideo && !normalizedLink) {
      const err = new Error('Video submission is empty. Please upload video footage/cut or provide a valid link.');
      err.statusCode = 400;
      err.code = 'EMPTY_SUBMISSION';
      throw err;
    }
    return;
  }

  if (kind === 'image' || kind === 'pdf' || stageKey === 'Design') {
    const hasFiles = Array.isArray(files) && files.length > 0 && files.some(f => Boolean(f.url));
    if (!hasFiles && !normalizedLink) {
      const err = new Error('Design submission is empty. Please upload image(s) or PDF deliverable.');
      err.statusCode = 400;
      err.code = 'EMPTY_SUBMISSION';
      throw err;
    }
    return;
  }

  if (kind === 'link' || stageKey === 'Post') {
    if (!normalizedLink) {
      const err = new Error('Link submission is empty. A valid live URL is required.');
      err.statusCode = 400;
      err.code = 'EMPTY_SUBMISSION';
      throw err;
    }
    return;
  }
}

// ==========================================
// 1. Draft Management (Autosave & Concurrency)
// ==========================================

export async function getDraft(workItemId, user) {
  const workItem = await WorkItem.findById(workItemId);
  if (!workItem) {
    const err = new Error('Work item not found');
    err.statusCode = 404;
    throw err;
  }

  const role = normalizeRole(user.role);
  const userId = (user._id || user.id || user.userId)?.toString();
  const ownerId = (workItem.ownerId?._id || workItem.ownerId)?.toString();

  // Scoping: Worker can only get draft of their own work item; reviewers can inspect
  if (isOwnScope(role) && ownerId !== userId) {
    const err = new Error('You can only view drafts for work items assigned to you');
    err.statusCode = 403;
    err.code = 'FORBIDDEN_OWNERSHIP';
    throw err;
  }

  let draft = await Submission.findOne({ workItemId, version: 0 });
  if (!draft) {
    const defaultKind = STAGE_PRIMARY_OUTPUT_KIND[workItem.stageKey] || 'document';
    draft = await Submission.create({
      workItemId: workItem._id,
      contentPieceId: workItem.contentPieceId || null,
      stageKey: workItem.stageKey,
      version: 0,
      kind: defaultKind,
      status: 'draft',
      versionToken: crypto.randomUUID(),
    });
  }

  return draft;
}

export async function saveDraft(workItemId, draftData, user) {
  const workItem = await WorkItem.findById(workItemId);
  if (!workItem) {
    const err = new Error('Work item not found');
    err.statusCode = 404;
    throw err;
  }

  const role = normalizeRole(user.role);
  const userId = (user._id || user.id || user.userId)?.toString();
  const ownerId = (workItem.ownerId?._id || workItem.ownerId)?.toString();

  // Guard: Only assigned owner or admin can save drafts
  if (!isSuperuser(role) && ownerId !== userId) {
    const err = new Error('Only the assigned owner can edit the draft for this stage');
    err.statusCode = 403;
    err.code = 'FORBIDDEN_OWNERSHIP';
    throw err;
  }

  // Guard: Workspace must be in edit mode
  const mode = getWorkspaceMode(user, workItem);
  if (mode !== 'edit') {
    const err = new Error('Workspace is not in edit mode');
    err.statusCode = 403;
    err.code = 'FORBIDDEN_ACTION';
    throw err;
  }

  // Sanitize document and enforce 1 MB size limit
  const sanitizedDoc = sanitizeDocumentPayload(draftData.document);
  // Saved output links: files uploaded here or Google Drive / Docs links only.
  if (draftData.files !== undefined) await assertOutputFiles(draftData.files);
  if (draftData.linkUrl !== undefined) await assertOutputUrl(draftData.linkUrl, 'linkUrl');

  let draft = await Submission.findOne({ workItemId, version: 0 });

  // Optimistic concurrency check using versionToken
  if (draft && draftData.versionToken && draft.versionToken !== draftData.versionToken) {
    const err = new Error('Draft was modified in another session. Please reload to avoid overwriting changes.');
    err.statusCode = 409;
    err.code = 'DRAFT_VERSION_CONFLICT';
    throw err;
  }

  const newToken = crypto.randomUUID();
  const defaultKind = STAGE_PRIMARY_OUTPUT_KIND[workItem.stageKey] || 'document';

  if (!draft) {
    draft = new Submission({
      workItemId: workItem._id,
      contentPieceId: workItem.contentPieceId || null,
      stageKey: workItem.stageKey,
      version: 0,
      kind: draftData.kind || defaultKind,
      document: sanitizedDoc || { json: null, htmlSnapshot: '' },
      files: draftData.files || [],
      linkUrl: draftData.linkUrl || '',
      notes: draftData.notes || '',
      status: 'draft',
      versionToken: newToken,
    });
  } else {
    if (draftData.kind) draft.kind = draftData.kind;
    if (sanitizedDoc !== undefined) draft.document = sanitizedDoc;
    if (draftData.files !== undefined) draft.files = draftData.files;
    if (draftData.linkUrl !== undefined) draft.linkUrl = draftData.linkUrl;
    if (draftData.notes !== undefined) draft.notes = draftData.notes;
    draft.versionToken = newToken;
  }

  await draft.save();
  return draft;
}

// ==========================================
// 2. Submit for Approval (Immutable Version vN)
// ==========================================

export async function submitForApproval(workItemId, submitData = {}, user) {
  const workItem = await WorkItem.findById(workItemId);
  if (!workItem) {
    const err = new Error('Work item not found');
    err.statusCode = 404;
    throw err;
  }

  const role = normalizeRole(user.role);
  const userId = (user._id || user.id || user.userId)?.toString();
  const ownerId = (workItem.ownerId?._id || workItem.ownerId)?.toString();

  if (!isSuperuser(role) && ownerId !== userId) {
    const err = new Error('Only the assigned owner can submit deliverables for this stage');
    err.statusCode = 403;
    err.code = 'FORBIDDEN_OWNERSHIP';
    throw err;
  }

  // Precondition: Worker cannot submit without having started
  if (workItem.status === 'Not Started' && !submitData.autoStart) {
    const err = new Error('You must start this work item before submitting deliverables');
    err.statusCode = 400;
    err.code = 'MUST_START_BEFORE_SUBMIT';
    throw err;
  }
  if (!workItem.startedAt) {
    workItem.startedAt = workItem.createdAt || new Date();
  }

  // Guard: Workspace must be in edit mode
  const mode = getWorkspaceMode(user, workItem);
  if (mode !== 'edit') {
    const err = new Error('Workspace is not in edit mode');
    err.statusCode = 403;
    err.code = 'FORBIDDEN_ACTION';
    throw err;
  }

  // Resolve submission data: use submitData merged with draft
  const draft = await Submission.findOne({ workItemId, version: 0 });

  const sanitizedDoc = sanitizeDocumentPayload(
    submitData.document !== undefined ? submitData.document : draft?.document
  );

  const kind = submitData.kind || draft?.kind || STAGE_PRIMARY_OUTPUT_KIND[workItem.stageKey] || 'document';
  const files = submitData.files !== undefined ? submitData.files : draft?.files || [];
  const linkUrl = submitData.linkUrl !== undefined ? submitData.linkUrl : draft?.linkUrl || '';
  const notes = submitData.notes !== undefined ? submitData.notes : draft?.notes || '';

  // Saved output links: files uploaded here or Google Drive / Docs links only.
  await assertOutputFiles(files);
  await assertOutputUrl(linkUrl, 'linkUrl');
  await assertOutputUrl(submitData.fileUrl, 'fileUrl');

  // Non-empty output check
  validateNonEmptySubmission(kind, workItem.stageKey, sanitizedDoc, files, linkUrl);

  const fileUrl = submitData.fileUrl || (files && files[0]?.url) || linkUrl || '';
  const shootDetails = shootDetailsFor(workItem, submitData);
  // Late (IST days): a delay reason is required before anything is saved.
  const delay = await checkDelayReason(workItem, submitData.delayReason);

  return saveSubmittedVersion({
    workItem,
    user,
    fields: { kind, document: sanitizedDoc || { json: null, htmlSnapshot: '' }, files, fileUrl, linkUrl, notes, ...shootDetails },
    delay,
  });
}

/**
 * The one place a version is created and its step moved to review. Both happen together:
 * the version is written first, and removed again if the step cannot be saved, so a step
 * never waits for review without a version and a failed submit changes nothing.
 * Events and notifications run after both are saved and cannot fail the submission.
 */
export async function saveSubmittedVersion({ workItem, user, fields, toStatus = 'Feedback', delay = null }) {
  const userId = (user._id || user.id || user.userId)?.toString();
  const latestSubmission = await Submission.findOne({ workItemId: workItem._id, version: { $gt: 0 } }).sort({ version: -1 });
  // Sent back and not started again: the rework round starts when the owner clicks Start rework.
  assertReworkStarted(workItem, latestSubmission);
  const nextVersion = (latestSubmission?.version || 0) + 1;
  const submissionDate = new Date();

  // Create immutable submission version
  const newSubmission = await Submission.create({
    ...fields,
    workItemId: workItem._id,
    contentPieceId: workItem.contentPieceId || null,
    stageKey: workItem.stageKey,
    version: nextVersion,
    submittedById: userId,
    submittedAt: submissionDate,
    status: 'submitted',
    versionToken: crypto.randomUUID(),
  });

  let withdrewPause = false;
  try {
    // 'Feedback' with a submitted latest version is "Waiting for approval".
    workItem.status = toStatus;
    if (!workItem.startedAt) workItem.startedAt = workItem.createdAt || submissionDate;
    if (!workItem.submittedAt) {
      workItem.submittedAt = submissionDate;
    } else {
      workItem.resubmittedAt = submissionDate;
    }
    recordRoundSubmission(workItem, submissionDate);
    if (fields.fileUrl || fields.linkUrl) {
      workItem.deliverableUrl = fields.fileUrl || fields.linkUrl;
    }
    // A pending pause request is withdrawn by submitting (cleared in this same step write).
    withdrewPause = clearRequestOnSubmit(workItem);
    await workItem.save();
  } catch (error) {
    await Submission.deleteOne({ _id: newSubmission._id });
    throw error;
  }
  if (withdrewPause) await afterDecision('the pause request withdrawal', () => finishRequestOnSubmit(workItem, user));
  // A late version keeps its delay reason (one entry per version).
  if (delay) await recordDelayReason(workItem._id, delay, user, { version: nextVersion, kind: 'submission' });

  await afterDecision('the submission event', () =>
    logActivity({
      entityType: 'submission',
      entityId: newSubmission._id,
      actor: user,
      action: 'submission.submitted',
      toStatus: 'submitted',
      metadata: {
        workItemId: workItem._id,
        stageKey: workItem.stageKey,
        version: nextVersion,
        kind: fields.kind,
      },
    })
  );

  // Notify the reviewers
  await afterDecision('the submission notification', async () => {
    // Phase 13: the lead of the step's calendar.
    const creativeHeads = await decidersFor(calendarOf(workItem));
    for (const ch of creativeHeads) {
      await createNotification({
        recipient: ch._id,
        type: 'submission_ready',
        title: 'Deliverable Review Requested',
        message: `${workItem.title} (${workItem.stageKey || 'Stage'} v${nextVersion}) submitted for review.`,
        link: `/feedback/review-studio?submissionId=${newSubmission._id}`,
        metadata: { workItemId: workItem._id, submissionId: newSubmission._id, version: nextVersion },
      });
    }
  });

  return newSubmission;
}

function submitError(statusCode, code, message, details) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  if (details) err.details = details;
  return err;
}

/**
 * Trimmed, no repeats, https web links only; one link unless the step takes several. Shoot, Edit
 * and Design may be submitted with no link (verified in person by the approver; stepRequiresLink).
 */
export function cleanSubmitLinks(links, stageKey) {
  const cleaned = [...new Set((Array.isArray(links) ? links : []).map((l) => String(l || '').trim()).filter(Boolean))];
  if (cleaned.length === 0) {
    if (stepRequiresLink(stageKey)) throw submitError(400, 'LINK_REQUIRED', 'Enter a link.');
    return cleaned;
  }
  if (cleaned.length > 1 && !stepAllowsManyLinks(stageKey)) {
    throw submitError(400, 'ONE_LINK_ONLY', `A ${stageKey || 'step'} is submitted with one link.`);
  }
  cleaned.forEach((url, i) => {
    if (!isWebLink(url)) {
      throw submitError(400, 'INVALID_OUTPUT_URL', `Link ${i + 1}: ${DRIVE_LINK_ERROR}`, { field: `links[${i}]` });
    }
  });
  return cleaned;
}

/** The fields of a link-only version. */
export function linkVersionFields(cleaned, note) {
  return {
    kind: 'link',
    document: { json: null, htmlSnapshot: '' },
    files: cleaned.map((url, i) => ({ url, name: cleaned.length > 1 ? `Link ${i + 1}` : '' })),
    // No link (Shoot, Edit, Design verified in person): empty, never undefined.
    fileUrl: cleaned[0] || '',
    linkUrl: cleaned[0] || '',
    notes: (note || '').trim(),
  };
}

/**
 * Submit a step with Google Drive links (the step owner only): one link, or one or more
 * for Design. Creates a normal version, so review, rating, revisions and handoff work as
 * for any other version. A saved workspace draft is left as it is and is not attached.
 */
export async function submitStepLinks(workItemId, { links, note, delayReason, okShotCodes, shootDoneAt }, user) {
  const workItem = await WorkItem.findById(workItemId);
  if (!workItem) throw submitError(404, 'NOT_FOUND', 'Work item not found');

  const userId = (user._id || user.id || user.userId)?.toString();
  const ownerId = (workItem.ownerId?._id || workItem.ownerId)?.toString();
  if (!userId || ownerId !== userId) {
    throw submitError(403, 'FORBIDDEN_OWNERSHIP', 'Only the assigned owner can submit this step');
  }
  if (workItem.stageKey === 'Post') {
    throw submitError(400, 'POST_STEP_NOT_SUBMITTED', 'A Post step is marked as posted with its live link.');
  }
  if (workItem.isSkipped) throw submitError(409, 'STEP_SKIPPED', 'This step was skipped.');
  if (workItem.isLocked) throw submitError(409, 'STEP_LOCKED', 'This step is locked until the previous step is approved.');
  assertNotManuallyPaused(workItem);

  if (workItem.status === 'Not Started') {
    throw submitError(400, 'MUST_START_BEFORE_SUBMIT', 'You must start this work item before submitting deliverables');
  }
  if (workItem.status === 'Blocked') {
    throw submitError(409, 'STEP_BLOCKED', 'This step is blocked. Resolve the blocker before submitting.');
  }
  if (workItem.status === 'Approved' || workItem.status === 'Published') {
    throw submitError(409, 'ALREADY_DECIDED', 'This step has already been approved.');
  }
  const latest = await Submission.findOne({ workItemId: workItem._id, version: { $gt: 0 } }).sort({ version: -1 });
  if (isAwaitingDecision(workItem, latest) || workItem.status === 'Pending') {
    throw submitError(409, 'SUBMISSION_AWAITING_REVIEW', 'This step is already waiting for approval.');
  }
  assertReworkStarted(workItem, latest);

  const cleaned = cleanSubmitLinks(links, workItem.stageKey);
  const shootDetails = shootDetailsFor(workItem, { okShotCodes, shootDoneAt });
  // Late (IST days): a delay reason is required before anything is saved.
  const delay = await checkDelayReason(workItem, delayReason);
  return saveSubmittedVersion({ workItem, user, fields: { ...linkVersionFields(cleaned, note), ...shootDetails }, delay });
}

// ==========================================
// 3. Versions Retrieval & Upstream Visibility
// ==========================================

export async function listSubmissions(workItemId, user) {
  const workItem = await WorkItem.findById(workItemId);
  if (!workItem) {
    const err = new Error('Work item not found');
    err.statusCode = 404;
    throw err;
  }

  // Visibility check: Owner, reviewer, or contributor in same content piece
  if (workItem.contentPieceId) {
    const hasAccess = await canAccessPieceOutputs(user, workItem.contentPieceId);
    if (!hasAccess) {
      const err = new Error('You do not have permission to view submissions for this piece');
      err.statusCode = 403;
      throw err;
    }
  }

  const versionFilter = { workItemId, version: { $gt: 0 } };
  if (isTeamMember(user)) {
    const allowed = await visibleVersionsFilter(workItem, user);
    if (allowed) versionFilter._id = { $in: allowed };
  }

  return Submission.find(versionFilter)
    .sort({ version: -1 })
    .populate('submittedById', 'name email role jobRole')
    .populate('reviewedById', 'name email role');
}

/** The delay reason stored with a version (WorkItem.delayReasons, by version number), or null. */
function versionDelayReason(sub) {
  const list = Array.isArray(sub?.workItemId?.delayReasons) ? sub.workItemId.delayReasons : [];
  return list.filter((r) => r.kind !== 'post' && r.version === sub.version).pop() || null;
}

/**
 * Review Studio header (Phase RS): the name of the plan the piece belongs to and who made that plan.
 * Read-only, names only (no email or contact). Null when the piece or plan is missing.
 */
async function planNamesOf(piece) {
  const planId = piece && typeof piece === 'object' ? piece.planId : null;
  if (!planId || !mongoose.isValidObjectId(planId)) return { planName: null, plannedByName: null };
  const plan = await CalendarPlan.findById(planId).select('title createdById').populate('createdById', 'name').lean();
  return { planName: plan?.title || null, plannedByName: plan?.createdById?.name || null };
}

export async function getSubmissionById(submissionId, user) {
  const submission = await Submission.findById(submissionId)
    .populate('submittedById', 'name email role jobRole')
    .populate('reviewedById', 'name email role')
    .populate({
      path: 'workItemId',
      select: '+delayReasons',
      populate: [
        { path: 'ownerId', select: 'name email role jobRole' },
      ],
    })
    .populate('contentPieceId');

  if (!submission) {
    const err = new Error('Submission not found');
    err.statusCode = 404;
    throw err;
  }

  if (submission.contentPieceId) {
    const hasAccess = await canAccessPieceOutputs(user, submission.contentPieceId);
    if (!hasAccess) {
      const err = new Error('You do not have permission to view this submission');
      err.statusCode = 403;
      throw err;
    }
  }

  const workId = submission.workItemId?._id || submission.workItemId;

  // A participant on someone else's step sees only its approved output.
  if (isTeamMember(user) && submission.workItemId) {
    const allowed = await visibleVersionsFilter(submission.workItemId, user);
    if (allowed && !allowed.includes(String(submission._id))) {
      const err = new Error('You do not have permission to view this submission');
      err.statusCode = 403;
      err.code = 'FORBIDDEN_ACTION';
      throw err;
    }
  }

  // Revision notes stay with the step owner and leadership.
  if (submission.workItemId && !canSeePrivateReview(user, submission.workItemId)) {
    const subPrivate = submission.toObject ? submission.toObject() : { ...submission };
    subPrivate.comments = [];
    // Delay reasons: a worker sees only their own (read-only roles see them).
    if (isTeamMember(user) && subPrivate.workItemId && typeof subPrivate.workItemId === 'object') delete subPrivate.workItemId.delayReasons;
    else subPrivate.delayReason = versionDelayReason(subPrivate);
    Object.assign(subPrivate, await planNamesOf(submission.contentPieceId));
    return subPrivate;
  }

  const commentQuery = workId
    ? { $or: [{ submissionId: submission._id }, { workItemId: workId }] }
    : { submissionId: submission._id };

  const comments = await SubmissionComment.find(commentQuery)
    .sort({ createdAt: 1 })
    .populate('authorId', 'name email role jobRole')
    .populate('resolvedById', 'name email');

  const subObj = submission.toObject ? submission.toObject() : { ...submission };
  subObj.comments = comments;
  // Review Studio shows clip review only for a Shoot version that has clips.
  subObj.clipReview = await clipReviewApplies(submission.workItemId, submission);
  // The delay reason given with this version, if it was late (shown above the decision bar).
  subObj.delayReason = versionDelayReason(subObj);
  Object.assign(subObj, await planNamesOf(submission.contentPieceId));

  return subObj;
}

// ==========================================
// 4. Comments (Anchored & Scoped)
// ==========================================

export async function addComment(submissionId, commentData, user) {
  const submission = await Submission.findById(submissionId);
  if (!submission) {
    const err = new Error('Submission not found');
    err.statusCode = 404;
    throw err;
  }

  const workItem = await WorkItem.findById(submission.workItemId);
  const role = normalizeRole(user.role);
  const userId = (user._id || user.id || user.userId)?.toString();
  const ownerId = (workItem?.ownerId?._id || workItem?.ownerId)?.toString();

  // Comment Privacy Guard: strictly between step owner and reviewers (creative_lead/growth_lead, admin)
  const isReviewer = hasPermission(role, 'review.decide');
  const isStepOwner = ownerId === userId;

  if (!isReviewer && !isStepOwner) {
    const err = new Error('Comments on a stage submission are strictly private between the step owner and reviewers');
    err.statusCode = 403;
    err.code = 'FORBIDDEN_COMMENT_ACCESS';
    throw err;
  }

  // A reply belongs to a comment on the same step; replies to replies join the first comment's thread.
  let parent = null;
  if (commentData.parentId) {
    parent = mongoose.isValidObjectId(commentData.parentId) ? await SubmissionComment.findById(commentData.parentId) : null;
    if (!parent || String(parent.workItemId) !== String(submission.workItemId)) {
      const err = new Error('The comment you are replying to is not on this step.');
      err.statusCode = 400;
      err.code = 'INVALID_PARENT_COMMENT';
      throw err;
    }
    if (parent.parentId) parent = (await SubmissionComment.findById(parent.parentId)) || parent;
  }

  // The step owner reads everything and replies (text only). Pins and new threads are the reviewers'.
  if (isStepOwner && !isReviewer && (!parent || commentData.anchor)) {
    const err = new Error('You can reply to a comment. Pins and new comments come from the reviewers.');
    err.statusCode = 403;
    err.code = 'OWNER_REPLY_ONLY';
    throw err;
  }

  const comment = await SubmissionComment.create({
    submissionId: submission._id,
    workItemId: submission.workItemId,
    authorId: userId,
    anchor: parent ? null : commentData.anchor || null,
    text: commentData.text.trim(),
    parentId: parent ? parent._id : null,
  });

  // Log Activity
  await logActivity({
    entityType: 'submission_comment',
    entityId: comment._id,
    actor: user,
    action: parent ? 'submission.comment_replied' : 'submission.comment_added',
    metadata: {
      submissionId: submission._id,
      workItemId: submission.workItemId,
      anchorType: commentData.anchor?.type,
      parentId: parent ? parent._id : undefined,
    },
  });

  // Notifications, one per comment:
  // - a reviewer's comment or reply goes to the step owner;
  // - the owner's reply goes to the lead who wrote that comment, or to the calendar's deciding
  //   leads when that person no longer decides this calendar.
  const title = workItem?.title || 'your step';
  const reviewLink = `/work/${workItem?._id}/review`;
  if (isReviewer && ownerId && ownerId !== userId) {
    await createNotification({
      recipient: ownerId,
      type: 'submission_comment',
      title: parent ? 'New reply on your review' : 'New review comment',
      message: `${user.name || 'Your lead'} ${parent ? 'replied' : 'commented'} on ${title}: "${comment.text.slice(0, 80)}"`,
      link: reviewLink,
      metadata: { submissionId: submission._id, commentId: comment._id, workItemId: workItem?._id },
    });
  } else if (isStepOwner && parent) {
    const calendar = calendarOf(workItem);
    const parentAuthor = await Person.findById(parent.authorId).select('role status').lean();
    const recipients =
      parentAuthor && parentAuthor.status !== 'suspended' && String(parentAuthor._id) !== userId && (await canDecideOn(parentAuthor, calendar))
        ? [parentAuthor]
        : (await decidersFor(calendar)).filter((p) => String(p._id) !== userId);
    for (const r of recipients) {
      await createNotification({
        recipient: r._id,
        type: 'submission_comment',
        title: 'Owner replied in Review Studio',
        message: `${user.name || 'The owner'} replied on ${title}: "${comment.text.slice(0, 80)}"`,
        link: `/feedback/review-studio?submissionId=${submission._id}`,
        metadata: { submissionId: submission._id, commentId: comment._id, workItemId: workItem?._id },
      });
    }
  }

  const populated = withoutContact(await SubmissionComment.findById(comment._id).populate('authorId', 'name role jobRole'));

  const io = getSocketIO();
  if (io) {
    // The step owner, and the resolver's recipients: this calendar's reviewers and the admins.
    const rooms = userRooms([...(ownerId ? [ownerId] : []), ...(await access.recipientsFor('comment.posted', workItem || {}))]);
    if (rooms.length) io.to(rooms).emit('comment:new', populated);
  }

  return populated;
}

export async function listComments(submissionId, user) {
  const submission = await Submission.findById(submissionId);
  if (!submission) {
    const err = new Error('Submission not found');
    err.statusCode = 404;
    throw err;
  }

  const workItem = await WorkItem.findById(submission.workItemId);
  const role = normalizeRole(user.role);
  const userId = (user._id || user.id || user.userId)?.toString();
  const ownerId = (workItem?.ownerId?._id || workItem?.ownerId)?.toString();

  // Privacy Guard
  // Reading comments: every role but a worker (Phase 12b: the read-only heads too), and the step owner.
  const isReviewer = hasPermission(role, 'review.read_all');
  const isStepOwner = ownerId === userId;
  if (!isReviewer && !isStepOwner) {
    const err = new Error('Comments are private to the assigned worker and reviewers');
    err.statusCode = 403;
    err.code = 'FORBIDDEN_COMMENT_ACCESS';
    throw err;
  }

  const query = submission.workItemId
    ? { $or: [{ submissionId }, { workItemId: submission.workItemId }] }
    : { submissionId };

  return SubmissionComment.find(query)
    .sort({ createdAt: 1 })
    .populate('authorId', 'name email role jobRole')
    .populate('resolvedById', 'name email');
}

export async function resolveComment(commentId, user) {
  const comment = await SubmissionComment.findById(commentId);
  if (!comment) {
    const err = new Error('Comment not found');
    err.statusCode = 404;
    throw err;
  }

  const workItem = await WorkItem.findById(comment.workItemId);
  const role = normalizeRole(user.role);
  const userId = (user._id || user.id || user.userId)?.toString();
  const ownerId = (workItem?.ownerId?._id || workItem?.ownerId)?.toString();

  // Resolving is the reviewers' call; the step owner reads and replies.
  const isReviewer = hasPermission(role, 'review.decide');
  if (!isReviewer) {
    const err = new Error(ownerId === userId ? 'Only a reviewer can resolve a comment. You can reply to it.' : 'Only a reviewer can resolve comments');
    err.statusCode = 403;
    err.code = ownerId === userId ? 'OWNER_REPLY_ONLY' : 'FORBIDDEN_ACTION';
    throw err;
  }

  comment.resolved = true;
  comment.resolvedById = userId;
  comment.resolvedAt = new Date();
  await comment.save();

  await logActivity({
    entityType: 'submission_comment',
    entityId: comment._id,
    actor: user,
    action: 'submission.comment_resolved',
    metadata: { submissionId: comment.submissionId },
  });

  return comment;
}

// ==========================================
// 5. Review Actions: Approve with Rating
// ==========================================

export async function approveWithRating(submissionId, { score, feedback = '', tags = [], alsoShareToTeamChat = false }, user) {
  const submission = await Submission.findById(submissionId);
  if (!submission) {
    const err = new Error('Submission not found');
    err.statusCode = 404;
    throw err;
  }

  const workItem = await WorkItem.findById(submission.workItemId);
  if (!workItem) {
    const err = new Error('Work item not found');
    err.statusCode = 404;
    throw err;
  }

  // Everything is checked before the first write.
  await assertDecisionAllowed({ user, workItem, submissionId: submission._id, decision: 'approve' });
  assertValidRating(score);

  const { submission: approved, rating } = await approveSubmission({ submission, workItem, score, feedback, tags, user });

  // 6. Optional auto-share to Team Chat
  let sharedMessage = null;
  if (alsoShareToTeamChat) {
    try {
      const { Channel } = await import('../chat/channel.model.js');
      const { shareAssetToChat } = await import('../chat/service.js');
      const teamChannel = await Channel.findOne({ type: 'team' });
      if (teamChannel) {
        const shareResult = await shareAssetToChat(user, {
          channelId: teamChannel._id.toString(),
          assetId: submission._id.toString(),
          assetType: submission.assetType || 'finalCut',
          contentPieceId: workItem.contentPieceId ? workItem.contentPieceId.toString() : null,
          stageKey: workItem.stageKey,
          note: `Approved ${workItem.stageKey || 'deliverable'} shared to Team Chat`,
        });
        sharedMessage = shareResult.message || shareResult;
      }
    } catch (shareErr) {
      logger.warn('Failed to auto-share approved submission to Team Chat:', shareErr);
    }
  }

  return { submission: approved, rating, sharedMessage };
}

// ==========================================
// 6. Review Actions: Request Revision
// ==========================================

export async function requestRevision(submissionId, { comment, rootCause }, user) {
  const submission = await Submission.findById(submissionId);
  if (!submission) {
    const err = new Error('Submission not found');
    err.statusCode = 404;
    throw err;
  }

  const workItem = await WorkItem.findById(submission.workItemId);
  if (!workItem) {
    const err = new Error('Work item not found');
    err.statusCode = 404;
    throw err;
  }

  // Everything is checked before the first write.
  await assertDecisionAllowed({ user, workItem, submissionId: submission._id, decision: 'revision' });

  const userId = (user._id || user.id || user.userId)?.toString();
  const ownerId = (workItem.ownerId?._id || workItem.ownerId)?.toString();

  // Revision comment guard: Requires comment or note
  const trimmedComment = (comment || '').trim();
  const hasExistingComments = await SubmissionComment.countDocuments({ submissionId: submission._id });
  if (!trimmedComment && hasExistingComments === 0) {
    const err = new Error('Requesting revision requires at least one comment or an overall revision note');
    err.statusCode = 400;
    err.code = 'REVISION_FEEDBACK_REQUIRED';
    throw err;
  }
  // Rework tracking: every "Request changes" names its cause (400 ROOT_CAUSE_REQUIRED).
  assertRootCause(rootCause);

  const now = new Date();

  // 1. Claim the submission: only one decision can win. Its cause is saved on it in the same update.
  const decided = await claimSubmission(submission, 'changes_requested', user, {
    changeRequest: { rootCause, comment: trimmedComment, ownerId: ownerId || null },
  });

  let commentRecord = null;
  try {
    // A comment record for the revision note, so it appears in the editor's live chat discussion
    if (trimmedComment) {
      commentRecord = await SubmissionComment.create({
        submissionId: submission._id,
        workItemId: workItem._id,
        authorId: userId,
        anchor: null,
        text: trimmedComment,
        parentId: null,
        kind: 'revision_request',
      });
    }

    // 2. The step waits in "Changes requested": no round runs until the owner starts the rework.
    applyChangesRequested(workItem, now);
    await workItem.save();
    // Round 4 in this cycle flags the step (never fails the decision).
    await flagAfterChangesRequested(workItem, user);
  } catch (error) {
    if (commentRecord) await SubmissionComment.deleteOne({ _id: commentRecord._id });
    await releaseSubmission(submission);
    throw error;
  }

  // The decision is saved. What follows must not fail it.
  if (commentRecord) {
    await afterDecision('the live comment', async () => {
      const populatedComment = withoutContact(
        await SubmissionComment.findById(commentRecord._id).populate('authorId', 'name role jobRole')
      );
      const io = getSocketIO();
      if (io) {
        const rooms = userRooms([...(ownerId ? [ownerId] : []), ...(await access.recipientsFor('comment.posted', workItem || {}))]);
        if (rooms.length) io.to(rooms).emit('comment:new', populatedComment);
      }
    });
  }

  // 3. Prefill next draft from this reviewed version so the worker can iterate directly
  let draft = null;
  await afterDecision('the next draft', async () => {
    draft = await Submission.findOne({ workItemId: workItem._id, version: 0 });
    const newToken = crypto.randomUUID();

    if (!draft) {
      draft = new Submission({
        workItemId: workItem._id,
        contentPieceId: workItem.contentPieceId || null,
        stageKey: workItem.stageKey,
        version: 0,
        kind: submission.kind,
        document: submission.document,
        files: submission.files,
        linkUrl: submission.linkUrl,
        notes: submission.notes,
        status: 'draft',
        versionToken: newToken,
      });
    } else {
      draft.kind = submission.kind;
      draft.document = submission.document;
      draft.files = submission.files;
      draft.linkUrl = submission.linkUrl;
      draft.notes = submission.notes;
      draft.versionToken = newToken;
    }
    await draft.save();
  });

  // 4. Log Activity
  await afterDecision('the revision event', () =>
    logActivity({
      entityType: 'submission',
      entityId: submission._id,
      actor: user,
      action: 'submission.revision_requested',
      toStatus: 'changes_requested',
      metadata: {
        workItemId: workItem._id,
        version: submission.version,
        revisions: workItem.revisions,
        comment: trimmedComment,
        rootCause,
      },
    })
  );

  // 5. Notify Worker
  if (ownerId) {
    await afterDecision('the revision notification', () =>
      createNotification({
        recipient: ownerId,
        type: 'revision_requested',
        title: 'Revision Requested on Stage Deliverable',
        message: `Creative Manager requested a revision on ${workItem.title}. Note: ${trimmedComment || 'Please review comments and resubmit.'}`,
        link: `/work/${workItem._id}`,
        metadata: { workItemId: workItem._id, submissionId: submission._id, comment: trimmedComment },
      })
    );
  }

  return { submission: decided, draft, revisions: workItem.revisions };
}

// ==========================================
// 7. Ratings: Mark Seen & Edit Rating
// ==========================================

export async function markRatingSeen(ratingId, user) {
  const rating = await Rating.findById(ratingId);
  if (!rating) {
    const err = new Error('Rating not found');
    err.statusCode = 404;
    throw err;
  }

  const userId = (user._id || user.id || user.userId)?.toString();
  if (rating.workerId.toString() !== userId) {
    const err = new Error('You can only mark your own rating as seen');
    err.statusCode = 403;
    throw err;
  }

  rating.seenAt = new Date();
  await rating.save();
  return rating;
}

export async function editRating(ratingId, editData, user) {
  const rating = await Rating.findById(ratingId);
  if (!rating) {
    const err = new Error('Rating not found');
    err.statusCode = 404;
    throw err;
  }

  const role = normalizeRole(user.role);
  const userId = (user._id || user.id || user.userId)?.toString();

  // Guard: Rater or Admin only
  if (!isSuperuser(role) && rating.raterId.toString() !== userId) {
    const err = new Error('Only the original rater or an Admin can edit this rating');
    err.statusCode = 403;
    err.code = 'FORBIDDEN_ACTION';
    throw err;
  }
  // Fixed rule: nobody rates their own work, the admin included.
  if (String(rating.workerId) === userId) {
    const err = new Error('You cannot edit a rating on your own work.');
    err.statusCode = 403;
    err.code = 'SELF_DECISION';
    throw err;
  }
  // A rating is a review decision: only someone who reviews on the step's calendar now may change it.
  const ratedStep = rating.workItemId ? await WorkItem.findById(rating.workItemId).select('calendar ownerId').lean() : null;
  if (!(await canDecideOn(user, calendarOf(ratedStep), { ownerId: ratedStep?.ownerId || rating.workerId }))) {
    const err = new Error('Only a reviewer of this calendar can edit this rating.');
    err.statusCode = 403;
    err.code = 'WRONG_CALENDAR';
    throw err;
  }

  if (!editData.reason || !editData.reason.trim()) {
    const err = new Error('Reason for editing rating is required');
    err.statusCode = 400;
    err.code = 'REASON_REQUIRED';
    throw err;
  }

  // Push to editedLog
  rating.editedLog.push({
    editedBy: userId,
    editedAt: new Date(),
    oldScore: rating.score,
    newScore: editData.score !== undefined ? editData.score : rating.score,
    oldFeedback: rating.feedback,
    newFeedback: editData.feedback !== undefined ? editData.feedback : rating.feedback,
    oldTags: rating.tags,
    newTags: editData.tags !== undefined ? editData.tags : rating.tags,
    reason: editData.reason.trim(),
  });

  if (editData.score !== undefined) rating.score = editData.score;
  if (editData.feedback !== undefined) rating.feedback = editData.feedback.trim();
  if (editData.tags !== undefined) rating.tags = editData.tags;

  await rating.save();

  await logActivity({
    entityType: 'rating',
    entityId: rating._id,
    actor: user,
    action: 'rating.edited',
    metadata: {
      ratingId: rating._id,
      reason: editData.reason.trim(),
      newScore: rating.score,
    },
  });

  return rating;
}

// ==========================================
// 8. Review Queue
// ==========================================

export async function getReviewQueue(user) {
  const role = normalizeRole(user.role);
  if (!seesAll(role)) {
    const err = new Error('Only reviewers and leadership can view the review queue');
    err.statusCode = 403;
    throw err;
  }

  // Read-only. A version is listed only while it is the latest real version on a step
  // awaiting review. Older versions and finished steps stay in the database, unlisted.
  const submitted = await Submission.find({ status: 'submitted', version: { $gt: 0 } })
    .sort({ submittedAt: 1 }) // read order; the list is sorted below with the hub's order
    .populate('submittedById', 'name email role jobRole')
    .populate({
      path: 'workItemId',
      select: 'title stageKey status priority deadline dueDate ownerId blockerReason blockerNote decisionAt approvedAt changesRequestedAt calendar',
      populate: [
        { path: 'ownerId', select: 'name email role jobRole' },
      ],
    })
    .populate({
      path: 'contentPieceId',
      select: 'title workType targetDate liveUrl',
    });

  const latestVersions = await Submission.aggregate([
    { $match: { workItemId: { $in: submitted.map((s) => s.workItemId?._id).filter(Boolean) }, version: { $gt: 0 } } },
    { $group: { _id: '$workItemId', version: { $max: '$version' } } },
  ]);
  const latestVersionOf = new Map(latestVersions.map((row) => [String(row._id), row.version]));

  // Phase 13: a lead sees the versions of their own calendars; admin, the SM manager and the
  // read-only heads see every calendar.
  const myCalendars = await decisionCalendarFilter(user);
  const submissions = submitted.filter(
    (sub) =>
      sub.workItemId &&
      latestVersionOf.get(String(sub.workItemId._id)) === sub.version &&
      isAwaitingDecision(sub.workItemId, sub) &&
      (!myCalendars || myCalendars.includes(calendarOf(sub.workItemId)))
  );

  const now = Date.now();

  // H4: the Review Hub's Work reviews order (overdue or Urgent first, then longest waiting, then
  // due soonest), from the one shared sort.
  const orderOf = new Map(submissions.map((sub) => [sub, reviewOrderFields(sub.workItemId, sub.submittedAt, new Date(now))]));
  submissions.sort((a, b) => compareTodo(orderOf.get(a), orderOf.get(b)));

  return submissions.map((sub) => {
    // Whole IST calendar days since the version was sent (submitted today: 0).
    const waitingDays = sub.submittedAt ? Math.max(0, istDayDiff(new Date(now), sub.submittedAt) ?? 0) : 0;

    const workItemObj = sub.workItemId && typeof sub.workItemId === 'object' ? sub.workItemId : null;
    const workItemIdStr = workItemObj?._id ? workItemObj._id.toString() : (sub.workItemId?.toString() || '');
    const pieceObj = sub.contentPieceId && typeof sub.contentPieceId === 'object' ? sub.contentPieceId : null;

    return {
      _id: sub._id,
      id: sub._id.toString(),
      submissionId: sub._id.toString(),
      workItemId: {
        _id: workItemIdStr,
        id: workItemIdStr,
        title: workItemObj?.title || '',
        stageKey: sub.stageKey || workItemObj?.stageKey,
        step: sub.stageKey || workItemObj?.stageKey,
        calendar: calendarOf(workItemObj),
        ownerId: workItemObj?.ownerId
          ? {
              _id: (workItemObj.ownerId._id || workItemObj.ownerId.id || workItemObj.ownerId)?.toString(),
              id: (workItemObj.ownerId._id || workItemObj.ownerId.id || workItemObj.ownerId)?.toString(),
              name: workItemObj.ownerId.name,
              role: workItemObj.ownerId.role,
            }
          : null,
      },
      workItem: workItemObj || sub.workItemId,
      contentPieceId: pieceObj
        ? {
            _id: pieceObj._id?.toString(),
            id: pieceObj._id?.toString(),
            title: pieceObj.title,
          }
        : null,
      contentPiece: pieceObj || sub.contentPieceId,
      stageKey: sub.stageKey,
      version: sub.version,
      versionNumber: sub.version,
      kind: sub.kind,
      submittedBy: sub.submittedById,
      submittedAt: sub.submittedAt,
      waitingDays,
      status: sub.status,
      filesCount: sub.files?.length || 0,
      hasDocument: Boolean(sub.document?.json || sub.document?.htmlSnapshot),
      linkUrl: sub.linkUrl,
      fileUrl: sub.files?.[0]?.url || sub.linkUrl,
      contentUrl: sub.linkUrl,
      notes: sub.notes,
    };
  });
}

// ==========================================
// 9. Ratings Summary Per Person (Privacy Protected)
// ==========================================

export async function getRatingsSummary(personId, user) {
  const role = normalizeRole(user.role);
  const userId = (user._id || user.id || user.userId)?.toString();
  const targetIdStr = personId.toString();

  // Scoping Guard:
  // - A worker reads ONLY their own ratings
  // - creative_lead/growth_lead, sm_manager, admin, creative_head/production_head read anyone's
  // - NO comparative ranking or leaderboards
  // Fixed rule 5: another person's ratings do not exist for a worker (404, not 403).
  if (userId !== targetIdStr && !hasPermission(role, 'team.profile.view')) {
    const err = new Error('Not found');
    err.statusCode = 404;
    err.code = 'NOT_FOUND';
    throw err;
  }

  const allRatings = await Rating.find({ workerId: targetIdStr })
    .sort({ createdAt: -1 })
    .populate('raterId', 'name role')
    .populate('editedLog.editedBy', 'name role')
    .populate('workItemId', 'title stageKey');

  // Phase 8: one rating per step (the one on its latest approved submission).
  const { oneRatingPerStep } = await import('./ratingsPerStep.js');
  const chosen = await oneRatingPerStep([...new Set(allRatings.map((r) => String(r.workItemId?._id || r.workItemId)))]);
  const ratings = allRatings.filter((r) => String(chosen.get(String(r.workItemId?._id || r.workItemId))?._id) === String(r._id));

  const count = ratings.length;

  // Rule: The average is null until at least 3 ratings exist
  if (count < 3) {
    return {
      personId: targetIdStr,
      thresholdMet: false,
      message: 'Not enough ratings yet',
      count,
      averageAllTime: null,
      average30Days: null,
      average90Days: null,
      distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
      monthlyTrend: [],
      averagePerStepType: {},
      recentFeedback: [],
    };
  }

  const now = Date.now();
  const ms30d = 30 * 24 * 60 * 60 * 1000;
  const ms90d = 90 * 24 * 60 * 60 * 1000;

  // 1. All-time average
  const totalScore = ratings.reduce((sum, r) => sum + r.score, 0);
  const averageAllTime = Number((totalScore / count).toFixed(2));

  // 2. Rolling 30-Day and 90-Day Averages
  const ratings30d = ratings.filter(r => (now - new Date(r.createdAt).getTime()) <= ms30d);
  const average30Days = ratings30d.length > 0
    ? Number((ratings30d.reduce((sum, r) => sum + r.score, 0) / ratings30d.length).toFixed(2))
    : null;

  const ratings90d = ratings.filter(r => (now - new Date(r.createdAt).getTime()) <= ms90d);
  const average90Days = ratings90d.length > 0
    ? Number((ratings90d.reduce((sum, r) => sum + r.score, 0) / ratings90d.length).toFixed(2))
    : null;

  // 3. Distribution (1 to 5)
  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const r of ratings) {
    if (distribution[r.score] !== undefined) {
      distribution[r.score] += 1;
    }
  }

  // 4. Monthly Trend (last 6 calendar months)
  const monthlyGroups = {};
  for (const r of ratings) {
    const d = new Date(r.createdAt);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (!monthlyGroups[key]) monthlyGroups[key] = [];
    monthlyGroups[key].push(r.score);
  }

  const monthlyTrend = Object.keys(monthlyGroups)
    .sort()
    .slice(-6)
    .map(month => ({
      month,
      count: monthlyGroups[month].length,
      average: Number((monthlyGroups[month].reduce((a, b) => a + b, 0) / monthlyGroups[month].length).toFixed(2)),
    }));

  // 5. Average per Step Type
  const stepGroups = {};
  for (const r of ratings) {
    const step = r.stageKey || 'Other';
    if (!stepGroups[step]) stepGroups[step] = [];
    stepGroups[step].push(r.score);
  }

  // Phase 8: a step type's average is shown only from 3 rated steps.
  const averagePerStepType = {};
  for (const [step, scores] of Object.entries(stepGroups)) {
    if (scores.length < 3) continue;
    averagePerStepType[step] = Number((scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(2));
  }

  // 6. Recent Feedback (last 10 ratings with notes or tags)
  const recentFeedback = ratings
    .filter(r => (r.feedback && r.feedback.length > 0) || (r.tags && r.tags.length > 0))
    .slice(0, 10)
    .map(r => ({
      ratingId: r._id,
      score: r.score,
      feedback: r.feedback,
      tags: r.tags,
      stageKey: r.stageKey,
      deliverableTitle: r.workItemId?.title || '',
      workItemId: r.workItemId?._id || r.workItemId,
      date: r.createdAt,
      seenAt: r.seenAt,
      raterName: r.raterId?.name || 'Creative Manager',
      editedLog: r.editedLog || [],
    }));

  return {
    personId: targetIdStr,
    thresholdMet: true,
    count,
    averageAllTime,
    average30Days,
    average90Days,
    distribution,
    monthlyTrend,
    averagePerStepType,
    recentFeedback,
  };
}

// ==========================================
// 10. Single-Editor Session Lock
// ==========================================

export async function claimEditorLock(workItemId, user) {
  await assertCanHoldEditorLock(workItemId, user);
  const userId = (user._id || user.id || user.userId)?.toString();
  const userName = user.name || 'Another user';
  const cutoff = new Date(Date.now() - 60000); // 60s timeout

  const existing = await EditorLock.findOne({ workItemId });
  if (existing && existing.lastHeartbeat > cutoff && existing.userId.toString() !== userId) {
    return {
      locked: true,
      heldBy: existing.userName,
      isOwner: false,
    };
  }

  await EditorLock.findOneAndUpdate(
    { workItemId },
    { workItemId, userId, userName, lastHeartbeat: new Date() },
    { upsert: true, new: true }
  );

  return {
    locked: false,
    heldBy: userName,
    isOwner: true,
  };
}

export async function releaseEditorLock(workItemId, user) {
  await assertCanHoldEditorLock(workItemId, user);
  const userId = (user._id || user.id || user.userId)?.toString();
  await EditorLock.deleteOne({ workItemId, userId });
  return { released: true };
}

export async function getEditorLock(workItemId, user) {
  const userId = (user._id || user.id || user.userId)?.toString();
  const cutoff = new Date(Date.now() - 60000);
  const existing = await EditorLock.findOne({ workItemId });
  if (!existing || existing.lastHeartbeat <= cutoff) {
    return { locked: false, heldBy: null, isOwner: true };
  }
  const isOwner = existing.userId.toString() === userId;
  return {
    locked: !isOwner,
    heldBy: existing.userName,
    isOwner,
  };
}

// ==========================================
// 11. Work Item Comments
// ==========================================

export async function listWorkItemComments(workItemId, user) {
  const workItem = await WorkItem.findById(workItemId);
  if (!workItem) {
    const err = new Error('Work item not found');
    err.statusCode = 404;
    throw err;
  }
  const role = normalizeRole(user.role);
  const userId = (user._id || user.id || user.userId)?.toString();
  const ownerId = (workItem.ownerId?._id || workItem.ownerId)?.toString();

  const isReviewer = hasPermission(role, 'review.read_all');
  const isStepOwner = ownerId === userId;
  if (!isReviewer && !isStepOwner) {
    const err = new Error('Comments are private to the assigned worker and reviewers');
    err.statusCode = 403;
    err.code = 'FORBIDDEN_COMMENT_ACCESS';
    throw err;
  }

  return SubmissionComment.find({ workItemId })
    .sort({ createdAt: 1 })
    .populate('authorId', 'name email role jobRole')
    .populate('resolvedById', 'name email');
}

export async function addWorkItemComment(workItemId, commentData, user) {
  const workItem = await WorkItem.findById(workItemId);
  if (!workItem) {
    const err = new Error('Work item not found');
    err.statusCode = 404;
    throw err;
  }

  // Find latest submission or draft
  let submission = await Submission.findOne({ workItemId, version: { $gt: 0 } }).sort({ version: -1 });
  if (!submission) {
    submission = await Submission.findOne({ workItemId, version: 0 });
  }
  if (!submission) {
    // Ensure draft exists
    submission = await getDraft(workItemId, user);
  }

  return addComment(submission._id, commentData, user);
}

