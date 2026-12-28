import mongoose from 'mongoose';
import { afterOwnerChange, pauseInfoFor } from './pause.service.js';
import { WorkItem } from './model.js';
import { Person } from '../people/model.js';
import { Department } from '../departments/model.js';
import { resolveScope } from '../../lib/scope.js';
import { logActivity, listRecentActivities } from '../activity/service.js';
import { ActivityEvent } from '../activity/model.js';
import { Submission } from '../submissions/model.js';
import { normalizeWorkType, normalizeRole, WORK_TYPE_DEPARTMENT_MAP, getAvailableActions, APPROVER_ROLES, isWorker, todayKey, addDaysKey, dateKeyOf, dateToIstDateKey, istDateKeyToDate, istDayStart } from '@mmp/shared';
import { assertCanOwnStep } from './ownerRule.js';
import { carriedOverStepIds, parseMonth } from '../reports/monthScope.js';

export async function createWorkItem(data, user) {
  // 1. Resolve Department ID (auto-infer from workType if omitted)
  let resolvedDepartmentId =
    data.departmentId && mongoose.Types.ObjectId.isValid(data.departmentId)
      ? data.departmentId
      : null;
  const normalizedType = normalizeWorkType(data.workType) || data.workType;
  if (!resolvedDepartmentId) {
    const deptCode = WORK_TYPE_DEPARTMENT_MAP[normalizedType];
    if (deptCode) {
      const deptDoc =
        (await Department.findOne({ code: deptCode, isActive: true })) ||
        (await Department.findOne({ code: deptCode }));
      if (deptDoc) {
        resolvedDepartmentId = deptDoc._id;
      }
    }
  }
  if (!resolvedDepartmentId) {
    const fallbackDept = await Department.findOne({ isActive: true });
    if (fallbackDept) {
      resolvedDepartmentId = fallbackDept._id;
    }
  }

  // 4. Resolve Owner ID
  let resolvedOwnerId =
    data.ownerId && mongoose.Types.ObjectId.isValid(data.ownerId)
      ? data.ownerId
      : null;
  if (!resolvedOwnerId && data.ownerId === undefined && (user?._id || user?.userId)) {
    const candidateId = user._id || user.userId;
    if (mongoose.Types.ObjectId.isValid(candidateId)) {
      resolvedOwnerId = candidateId;
    }
  }

  const desc =
    data.description !== undefined
      ? data.description
      : typeof data.brief === 'string'
      ? data.brief
      : data.brief?.description || '';
  const contentLink = data.contentLink || data.brief?.contentLink || '';
  const assetsLink = data.assetsLink || data.brief?.assetsLink || '';

  const workItem = await WorkItem.create({
    title: data.title.trim(),
    workType: normalizedType,
    departmentId: resolvedDepartmentId,
    ownerId: resolvedOwnerId,
    assignedAt: resolvedOwnerId ? new Date() : null,
    deadline: data.deadline,
    estimatedEffortHrs: data.estimatedEffortHrs || 4,
    status: data.status || 'Not Started',
    priority: data.priority || 'Normal',
    description: desc,
    deliverableUrl: data.deliverableUrl || '',
    publishedUrl: data.publishedUrl || '',
    blockerReason: data.status === 'Blocked' ? data.blockerReason : null,
    blockerNote: data.status === 'Blocked' ? data.blockerNote : '',
    // Content Flow stage fields (Phase 3 delta)
    contentPieceId: data.contentPieceId || null,
    stageKey: data.stageKey || null,
    stageOrder: data.stageOrder !== undefined ? data.stageOrder : null,
    reviewRequired: Boolean(data.reviewRequired),
    unlockedAt: data.unlockedAt || null,
    isSkipped: Boolean(data.isSkipped),
    contentLink,
    assetsLink,
    brief: {
      description: desc,
      contentLink,
      assetsLink,
    },
  });

  await logActivity({
    entityType: 'work_item',
    entityId: workItem._id,
    actor: user,
    action: 'work_item.created',
    toStatus: workItem.status,
    metadata: {
      title: workItem.title,
      workType: workItem.workType,
      ownerId: workItem.ownerId,
      deadline: workItem.deadline,
    },
  });

  return WorkItem.findById(workItem._id)
    .populate('departmentId', 'name code')
    .populate('ownerId', 'name email role jobRole');
}

export async function listWorkItems(filters = {}, user) {
  const scope = await resolveScope(user, filters);
  const query = {};

  // Person Scoping (for Team Member)
  if (isOwnScope(user) && filters.scopedToSelf !== false && !filters.allWork) {
    const userId = (user._id || user.id || user.userId)?.toString();
    query.ownerId = userId;
  } else if (filters.ownerId && filters.ownerId !== 'all') {
    query.ownerId = filters.ownerId;
  }

  if (filters.departmentId && filters.departmentId !== 'all') {
    query.departmentId = filters.departmentId;
  }

  if (filters.status && filters.status !== 'all') {
    query.status = filters.status;
  }

  if (filters.calendar && filters.calendar !== 'all') {
    query.calendar = filters.calendar;
  }

  if (user && isOwnScope(user)) {
    query.ownerId = (user._id || user.id || user.userId)?.toString();
  }

  if (filters.workType && filters.workType !== 'all') {
    query.workType = filters.workType;
  }

  if (filters.priority && filters.priority !== 'all') {
    query.priority = filters.priority;
  }

  // Content Flow filters
  if (filters.contentPieceId) {
    query.contentPieceId = filters.contentPieceId;
  }
  if (filters.stageKey && filters.stageKey !== 'all') {
    query.stageKey = filters.stageKey;
  }

  // Overdue (Phase 7: the shared label, so locked steps are never overdue). The query
  // narrows to past-deadline unfinished steps; the label decides.
  const wantOverdue = filters.isOverdue === 'true' || filters.isOverdue === true || filters.timeLabel === 'overdue';
  if (filters.search) {
    const regex = new RegExp(filters.search, 'i');
    query.$or = [{ title: regex }, { description: regex }];
  }
  // Phase DM: ?carriedOver=YYYY-MM lists exactly the dashboard's carried-over steps for that month
  // (open, not skipped, approved rows of earlier months; same query, which applies the calendar).
  if (filters.carriedOver !== undefined && filters.carriedOver !== '') {
    const month = parseMonth({ month: filters.carriedOver });
    const ids = await carriedOverStepIds(month, { calendar: filters.calendar || 'all' });
    delete query.calendar;
    query._id = { $in: ids };
  }

  // Phase PERF: page/limit asks for one page plus totals; without them the list is as before.
  if (filters.page !== undefined || filters.limit !== undefined) return listWorkItemsPage(query, filters, wantOverdue);

  if (wantOverdue) {
    // Due before today's IST day starts (the shared label then decides).
    query.deadline = { $lt: istDayStart(todayKey()) };
    query.status = { $nin: ['Approved', 'Published'] };
  }
  if (filters.timeLabel === 'done_late') query.status = { $in: ['Approved', 'Published'] };

  const docs = await WorkItem.find(query)
    .populate('departmentId', 'name code')
    .populate('ownerId', 'name email role jobRole')
    .sort({ deadline: 1, createdAt: -1 });
  // Urgent first, then by due date (Phase 7 close-out).
  docs.sort(compareUrgentThenDue);

  // Phase 7: each item carries its computed time labels; Overdue, Done late and Blocked
  // filters use them.
  const items = docs.map((doc) => doc.toJSON());
  await markAwaitingReview(items);
  await attachTimeLabels(items);
  const labelFilter = wantOverdue ? 'overdue' : ['done_late', 'blocked'].includes(filters.timeLabel) ? filters.timeLabel : null;
  return labelFilter ? items.filter((it) => hasTimeLabel(it.timeLabels, labelFilter)) : items;
}

/** The fields the tracker shows (Phase PERF paged list), plus isOverdue, timeLabels and awaitingReview. */
export const WORK_LIST_PAGE_FIELDS = [
  '_id', 'title', 'workType', 'deadline', 'estimatedEffortHrs', 'status', 'priority', 'revisions', 'stageKey',
  'stageOrder', 'reviewRequired', 'contentLink', 'assetsLink', 'brief', 'departmentId', 'ownerId', 'calendar',
];
export const WORK_LIST_DEFAULT_LIMIT = 50;
export const WORK_LIST_MAX_LIMIT = 200;
const FINISHED = ['Approved', 'Published'];

/**
 * One page of the tracker, and the counts of every filter (All, Overdue, Done late, Blocked) over
 * all matching steps. Each filter keeps the rules of the full list: Overdue and Done late set their
 * own statuses (the status filter does not apply to them), as the unpaged query does.
 */
async function listWorkItemsPage(query, filters, wantOverdue) {
  const limit = Math.min(WORK_LIST_MAX_LIMIT, Math.max(1, Number.parseInt(filters.limit, 10) || WORK_LIST_DEFAULT_LIMIT));
  const page = Math.max(1, Number.parseInt(filters.page, 10) || 1);
  const statusFilter = typeof query.status === 'string' ? query.status : null;
  const { status: _status, ...base } = query;

  const rows = await WorkItem.find(base).sort({ deadline: 1, createdAt: -1 }).lean();
  rows.sort(compareUrgentThenDue);
  await attachTimeLabels(rows);

  const dayStart = istDayStart(todayKey());
  const statusOk = (r) => !statusFilter || r.status === statusFilter;
  const tests = {
    all: statusOk,
    overdue: (r) => r.deadline && new Date(r.deadline) < dayStart && !FINISHED.includes(r.status) && hasTimeLabel(r.timeLabels, 'overdue'),
    done_late: (r) => FINISHED.includes(r.status) && hasTimeLabel(r.timeLabels, 'done_late'),
    blocked: (r) => statusOk(r) && hasTimeLabel(r.timeLabels, 'blocked'),
  };
  const counts = Object.fromEntries(Object.entries(tests).map(([k, test]) => [k, rows.filter(test).length]));
  const selected = wantOverdue ? 'overdue' : ['done_late', 'blocked'].includes(filters.timeLabel) ? filters.timeLabel : 'all';
  const matching = rows.filter(tests[selected]);

  const pageRows = matching.slice((page - 1) * limit, page * limit);
  // Only the page is populated, with the same documents (and JSON) as the full list.
  await WorkItem.populate(pageRows, [
    { path: 'departmentId', select: 'name code' },
    { path: 'ownerId', select: 'name email role jobRole' },
  ]);
  await markAwaitingReview(pageRows);
  const data = pageRows.map((r) => {
    const out = {};
    for (const f of WORK_LIST_PAGE_FIELDS) if (r[f] !== undefined) out[f] = r[f];
    out.isOverdue = isPastDeadline(r.deadline, r.status);
    out.timeLabels = r.timeLabels;
    if (r.awaitingReview) out.awaitingReview = true;
    return out;
  });
  return { data, meta: { page, limit, total: matching.length, hasMore: page * limit < matching.length, counts } };
}

/**
 * Older steps were worked on before their timing fields were saved, but the
 * same moments exist in the activity log and in submissions. Fill only the
 * blanks, for this response. Saved records are not changed.
 */
async function withRecordedStepTimes(stages) {
  const plain = stages.map((s) => s.toObject());
  const missing = plain.filter((s) => {
    if (s.status === 'Not Started') return false;
    return !s.startedAt || !s.submittedAt || (['Approved', 'Published'].includes(s.status) && !s.approvedAt) || (s.status === 'Published' && !s.postedAt);
  });
  if (missing.length === 0) return plain;

  const ids = missing.map((s) => s._id);
  const [events, submissions] = await Promise.all([
    ActivityEvent.find({
      entityType: 'work_item',
      entityId: { $in: [...ids, ...ids.map(String)] },
      toStatus: { $in: ['In Progress', 'Approved', 'Published'] },
    })
      .select('entityId toStatus timestamp createdAt')
      .sort({ timestamp: 1 })
      .lean(),
    Submission.find({ workItemId: { $in: ids }, version: { $gt: 0 }, submittedAt: { $ne: null } })
      .select('workItemId status submittedAt reviewedAt')
      .sort({ submittedAt: 1 })
      .lean(),
  ]);

  for (const stage of missing) {
    const id = String(stage._id);
    const eventTimes = (toStatus) =>
      events.filter((e) => String(e.entityId) === id && e.toStatus === toStatus).map((e) => e.timestamp || e.createdAt);
    const subs = submissions.filter((sub) => String(sub.workItemId) === id);
    const done = ['Approved', 'Published'].includes(stage.status);

    stage.startedAt ||= eventTimes('In Progress')[0] || null;
    if (!stage.submittedAt && subs.length > 0) {
      stage.submittedAt = subs[0].submittedAt;
      if (subs.length > 1) stage.resubmittedAt ||= subs[subs.length - 1].submittedAt;
    }
    if (done) stage.approvedAt ||= eventTimes('Approved').at(-1) || subs.filter((sub) => sub.status === 'approved' && sub.reviewedAt).at(-1)?.reviewedAt || null;
    if (stage.status === 'Published') stage.postedAt ||= eventTimes('Published').at(-1) || null;
  }
  return plain;
}

export async function getWorkItemById(id, user) {
  const workItem = await WorkItem.findById(id)
    .select('+delayReasons')
    .populate('departmentId', 'name code')
    .populate('ownerId', 'name email role jobRole avatarUrl');

  if (!workItem) {
    const error = new Error('Work item not found');
    error.statusCode = 404;
    throw error;
  }

  const result = workItem.toObject();
  if (result.contentPieceId) {
    const { reconcileContentPieceStageLocks } = await import('./transition.service.js');
    await reconcileContentPieceStageLocks(result.contentPieceId);

    const refreshed = await WorkItem.findById(id).select('isLocked unlockedAt');
    if (refreshed) {
      result.isLocked = refreshed.isLocked;
      result.unlockedAt = refreshed.unlockedAt;
    }

    const siblingStages = await WorkItem.find({ contentPieceId: result.contentPieceId })
      .select('stageKey stageOrder status isLocked isSkipped ownerId title deadline deliverableUrl publishedUrl revisions startedAt submittedAt resubmittedAt approvedAt postedAt')
      .populate('ownerId', 'name email role jobRole avatarUrl')
      .sort({ stageOrder: 1 });
    // Mark the steps waiting on a reviewer, so the workflow never shows "Changes requested" for them.
    result.pieceStages = await markAwaitingReview(await withRecordedStepTimes(siblingStages));
    // The latest approved outputs of the finished steps before this one (Phase 5).
    result.handoff = await buildHandoff(result, siblingStages);
    // The row's workflow label, and "From the plan" (brief, source video) for a step with no earlier step.
    const isFirstStep = !siblingStages.some((s) => (s.stageOrder || 0) < (result.stageOrder || 0));
    Object.assign(result, await buildFromPlan(result.contentPieceId, { isFirstStep }));
    // Whether this viewer may reopen this step now (Phase 6).
    result.canReopen = await canReopen(user, result, siblingStages);

    if (result.stageOrder > 1) {
      const prevStage = siblingStages.find((s) => s.stageOrder === result.stageOrder - 1);
      result.previousStage = prevStage ? {
        stageKey: prevStage.stageKey,
        deliverableUrl: prevStage.deliverableUrl,
        publishedUrl: prevStage.publishedUrl,
        status: prevStage.status,
        owner: prevStage.ownerId,
      } : null;
      if (prevStage?.ownerId) {
        result.suggestedDependencyOwner = prevStage.ownerId;
      }
    }

    // Attach shot list from Script stage for Shoot and Edit stages (WS2 Acceptance Criteria)
    if (result.stageKey === 'Shoot' || result.stageKey === 'Edit') {
      const scriptStage = siblingStages.find((s) => s.stageKey === 'Script');
      if (scriptStage) {
        try {
          const { Submission } = await import('../submissions/model.js');
          const scriptSub = await Submission.findOne({
            workItemId: scriptStage._id,
            version: { $gt: 0 },
          }).sort({ version: -1 });

          if (scriptSub?.document?.metadata?.shotList) {
            result.scriptShotList = scriptSub.document.metadata.shotList;
          }
          if (scriptSub?.document?.htmlSnapshot || scriptSub?.document?.plainText) {
            result.scriptContent = scriptSub.document.htmlSnapshot || scriptSub.document.plainText;
          }
        } catch {}
      }
    }

    // Attach approved clips from Shoot stage for Edit stage (WS3 requirement)
    if (result.stageKey === 'Edit') {
      const shootStage = siblingStages.find((s) => s.stageKey === 'Shoot');
      if (shootStage) {
        try {
          const { MediaItem } = await import('../media/model.js');
          const approvedClips = await MediaItem.find({
            stageItemId: shootStage._id,
            status: 'approved',
          })
            .select('title shotRef take tags notes url thumbnailUrl durationSeconds width height orientationOk sizeBytes')
            .sort({ order: 1, createdAt: 1 })
            .lean();
          result.approvedClips = approvedClips;
        } catch {}
      }
    }
  }

  // Attach Latest Submission & Draft Submission for clean UI state & review cockpit
  try {
    const { Submission } = await import('../submissions/model.js');
    const latestSub = await Submission.findOne({
      workItemId: id,
      version: { $gt: 0 },
    })
      .sort({ version: -1 })
      .populate('submittedById', 'name email role jobRole')
      .populate('reviewedById', 'name email role jobRole')
      .lean();
    if (latestSub) {
      result.latestSubmission = latestSub;
      // Sent back: the reviewer's message and notes (kept from executives and non-owners by the viewer rules).
      const note = await revisionNoteFor(result, latestSub);
      if (note) result.latestFeedback = note;
    }

    const draftSub = await Submission.findOne({
      workItemId: id,
      version: 0,
    }).lean();
    if (draftSub) {
      result.draftSubmission = draftSub;
    }
  } catch {}

  // Attach Rating if approved with rating
  try {
    const { Rating } = await import('../submissions/model.js');
    const rating = await Rating.findOne({ workItemId: id })
      .sort({ createdAt: -1 })
      .populate('raterId', 'name email role')
      .populate('editedLog.editedBy', 'name role')
      .lean();
    if (rating) {
      result.rating = rating;
    }
  } catch {}

  // Work Detail shows the step's approved output, not its latest submitted link (Phase 6).
  if (['Approved', 'Published'].includes(result.status)) {
    const approved = await approvedOutputOf(result);
    result.approvedOutput = approved ? { version: approved.version, items: outputItems(approved) } : null;
  } else {
    result.approvedOutput = null;
  }

  // Phase 7: computed time labels (Overdue, Done late, Late: earlier step, Blocked, ...).
  // The viewer rules keep them for the owner and leadership only.
  await attachTimeLabels([result]);
  // Pause with lead approval: state, request, numbers and what this viewer may do.
  result.pause = await pauseInfoFor(result, user);

  // A finished non-postable Design step is handed over: its approved files, with download,
  // for the SM manager, Marketing Head and admin.
  if (handlesDeliverables(user)) {
    const handover = await buildHandover(result);
    if (handover) result.handover = handover;
  }

  return result;
}

/** The one field a step's owner sets through PATCH: the link saved after submitting a deliverable. */
const OWNER_PATCH_FIELDS = new Set(['deliverableUrl']);

function workItemNotFound() {
  const error = new Error('Work item not found');
  error.statusCode = 404;
  error.code = 'NOT_FOUND';
  return error;
}

function workItemPatchForbidden(message) {
  const error = new Error(message);
  error.statusCode = 403;
  error.code = 'FORBIDDEN_ACTION';
  return error;
}

/**
 * Who may PATCH a work item. Ownership always comes from the stored step, never the request.
 * - admin, sm_manager: every field.
 * - The step's owner, in any other role: deliverableUrl only, until the step is Approved or Published.
 * - executive (worker) who owns another step of the same content piece: 403.
 * - Any other executive (worker): 404, the same response as a missing item or an invalid id.
 * - creative_lead/growth_lead who does not own the step: 403.
 */
/** The live link is changed only through Edit live link (it keeps the piece and the Post step together). */
function useEditLiveLink() {
  const error = new Error('publishedUrl cannot be changed here. Use Edit live link.');
  error.statusCode = 400;
  error.code = 'USE_EDIT_LIVE_LINK';
  error.details = { field: 'publishedUrl' };
  return error;
}

/** Plan fields of a step: on an approved post they change only by an approved edit request. */
const PLAN_LOCKED_FIELDS = ['ownerId', 'deadline', 'dueDate', 'isSkipped', 'stageKey', 'stageOrder', 'contentPieceId'];

/**
 * A step of an approved plan post: its owner, deadline, skip and place in the post are not
 * patched here. The SM Manager sends an edit request from the plan (409 USE_PLAN_EDIT_REQUEST);
 * anyone else gets 403. Filling a step that has no owner yet is allowed for the SM Manager.
 */
async function assertPlanStepPatch(id, body, user) {
  const touched = Object.keys(body || {}).filter((k) => PLAN_LOCKED_FIELDS.includes(k));
  if (!touched.length || !mongoose.isValidObjectId(String(id))) return;
  const stored = await WorkItem.findById(id).select('contentPieceId ownerId isSkipped').lean();
  if (!stored?.contentPieceId) return;
  const piece = await ContentPiece.findById(stored.contentPieceId).select('rowStatus').lean();
  if (piece?.rowStatus !== 'approved') return;
  const changes = touched.filter((k) => {
    if (k === 'ownerId') return String(body.ownerId || '') !== String(stored.ownerId || '');
    if (k === 'isSkipped') return Boolean(body.isSkipped) !== Boolean(stored.isSkipped);
    return true;
  });
  if (!changes.length) return;
  const fillsOwner = changes.length === 1 && changes[0] === 'ownerId' && !stored.ownerId && body.ownerId;
  if (!editsPlans(user)) {
    const error = new Error("Steps of approved posts change only by the SM Manager's edit request, which the calendar's approver decides.");
    error.statusCode = 403;
    error.code = 'FORBIDDEN_ROLE';
    throw error;
  }
  if (fillsOwner) return;
  const error = new Error("This step's post is approved. Change its owner, deadline or steps from the plan row: the change goes to the approver.");
  error.statusCode = 409;
  error.code = 'USE_PLAN_EDIT_REQUEST';
  error.details = { fields: changes };
  throw error;
}

export async function assertCanPatchWorkItem(id, body, user) {
  const role = normalizeRole(user.role);
  if (hasPermission(user, 'work.manage_steps')) {
    // Access first (others keep their 403/404); then the live link goes through Edit live link.
    if (body && Object.prototype.hasOwnProperty.call(body, 'publishedUrl')) throw useEditLiveLink();
    await assertPlanStepPatch(id, body, user);
    return;
  }

  const isTeamMember = isOwnScope(user);
  if (isTeamMember && !mongoose.isValidObjectId(id)) throw workItemNotFound();

  const stored = await WorkItem.findById(id).select('ownerId contentPieceId status').lean();
  if (!stored) throw workItemNotFound();

  const userId = (user._id || user.id || user.userId)?.toString();
  const isOwner = Boolean(stored.ownerId && userId && stored.ownerId.toString() === userId);

  if (isTeamMember && !isOwner) {
    const onSamePiece =
      stored.contentPieceId && userId
        ? await WorkItem.exists({ contentPieceId: stored.contentPieceId, ownerId: userId })
        : null;
    if (!onSamePiece) throw workItemNotFound();
  }

  if (!isOwner) throw workItemPatchForbidden('Only an SM Manager or Admin can edit this work item');

  const fields = Object.keys(body || {});
  if (!fields.every((field) => OWNER_PATCH_FIELDS.has(field))) {
    throw workItemPatchForbidden('The step owner can only update the deliverable link');
  }
  // An empty body changes nothing, and the deliverable flow can send one when no link was given.
  if (fields.length > 0 && ['Approved', 'Published'].includes(stored.status)) {
    throw workItemPatchForbidden('The deliverable link cannot change after the step is approved');
  }
}

export async function updateWorkItem(id, data, user) {
  const workItem = await WorkItem.findById(id);
  if (!workItem) {
    const error = new Error('Work item not found');
    error.statusCode = 404;
    throw error;
  }

  // Nothing to change: succeed without saving or logging an update.
  if (Object.keys(data).length === 0) {
    return workItem.populate([
      { path: 'departmentId', select: 'name code' },
      { path: 'ownerId', select: 'name email role jobRole' },
    ]);
  }

  if (data.title) workItem.title = data.title.trim();
  if (data.workType) workItem.workType = normalizeWorkType(data.workType) || data.workType;
  if (data.departmentId) workItem.departmentId = data.departmentId;
  let ownerChanged = false;
  if (data.ownerId !== undefined) {
    if (data.ownerId?.toString() !== workItem.ownerId?.toString()) {
      // The one owner rule (clearing the owner is always allowed).
      if (data.ownerId) {
        const { Person } = await import('../people/model.js');
        const candidate = mongoose.isValidObjectId(String(data.ownerId)) ? await Person.findById(data.ownerId) : null;
        await assertCanOwnStep(candidate, workItem);
      }
      workItem.ownerId = data.ownerId;
      workItem.assignedAt = data.ownerId ? new Date() : null;
      ownerChanged = true;
    }
  }
  if (data.deadline) {
    // One IST calendar day (the model keeps dueDate equal to it).
    const key = dateToIstDateKey(data.deadline);
    workItem.deadline = key ? istDateKeyToDate(key) : data.deadline;
    workItem.dueDate = workItem.deadline;
    workItem.dueDateSource = 'manual';
  }
  if (data.estimatedEffortHrs !== undefined) workItem.estimatedEffortHrs = data.estimatedEffortHrs;
  if (data.priority) workItem.priority = data.priority;
  if (data.description !== undefined) {
    workItem.description = data.description;
    if (workItem.brief) workItem.brief.description = data.description;
  }
  if (data.deliverableUrl !== undefined) {
    // A new deliverable link must be an upload or a Drive link; an existing value may be re-sent.
    await assertChangedOutputUrl(data.deliverableUrl, workItem.deliverableUrl, 'deliverableUrl');
    workItem.deliverableUrl = data.deliverableUrl;
  }
  // The live link is set by posting (transition) and changed by Edit live link only.
  if (data.publishedUrl !== undefined) throw useEditLiveLink();

  // Content Flow stage fields (Phase 3 delta)
  if (data.contentPieceId !== undefined) workItem.contentPieceId = data.contentPieceId;
  if (data.stageKey !== undefined) workItem.stageKey = data.stageKey;
  if (data.stageOrder !== undefined) workItem.stageOrder = data.stageOrder;
  if (data.reviewRequired !== undefined) workItem.reviewRequired = data.reviewRequired;
  if (data.unlockedAt !== undefined) workItem.unlockedAt = data.unlockedAt;
  if (data.isSkipped !== undefined) workItem.isSkipped = data.isSkipped;

  // Deliverable link and brief updates
  if (data.contentLink !== undefined) {
    workItem.contentLink = data.contentLink;
    if (workItem.brief) workItem.brief.contentLink = data.contentLink;
  }
  if (data.assetsLink !== undefined) {
    workItem.assetsLink = data.assetsLink;
    if (workItem.brief) workItem.brief.assetsLink = data.assetsLink;
  }
  if (data.brief !== undefined) {
    if (typeof data.brief === 'string') {
      workItem.description = data.brief;
      if (workItem.brief) workItem.brief.description = data.brief;
    } else if (data.brief && typeof data.brief === 'object') {
      if (!workItem.brief) {
        workItem.brief = { description: '', contentLink: '', assetsLink: '' };
      }
      if (data.brief.description !== undefined) {
        workItem.description = data.brief.description;
        workItem.brief.description = data.brief.description;
      }
      if (data.brief.contentLink !== undefined) {
        workItem.contentLink = data.brief.contentLink;
        workItem.brief.contentLink = data.brief.contentLink;
      }
      if (data.brief.assetsLink !== undefined) {
        workItem.assetsLink = data.brief.assetsLink;
        workItem.brief.assetsLink = data.brief.assetsLink;
      }
    }
  }

  await workItem.save();
  // Reassigned: the old owner's pending pause request is cancelled (a paused step stays paused).
  if (ownerChanged) await afterOwnerChange([workItem._id], user);

  if (workItem.contentPieceId && (data.isSkipped !== undefined || data.isLocked !== undefined)) {
    const { reconcileContentPieceStageLocks } = await import('./transition.service.js');
    await reconcileContentPieceStageLocks(workItem.contentPieceId);
  }

  await logActivity({
    entityType: 'work_item',
    entityId: workItem._id,
    actor: user,
    action: 'work_item.updated',
    metadata: {
      title: workItem.title,
      ownerId: workItem.ownerId,
      deadline: workItem.deadline,
    },
  });

  return WorkItem.findById(workItem._id)
    .populate('departmentId', 'name code')
    .populate('ownerId', 'name email role jobRole');
}

export async function deleteWorkItem(id, user) {
  const workItem = await WorkItem.findById(id);
  if (!workItem) {
    const error = new Error('Work item not found');
    error.statusCode = 404;
    throw error;
  }

  const { actions } = getAvailableActions(user, workItem);
  if (!actions.includes('delete')) {
    const isStarted = workItem.status !== 'Not Started';
    const error = new Error(
      isStarted
        ? 'Cannot delete a task that has already started'
        : 'Deleting a task is only permitted for SM Manager and Admin'
    );
    error.statusCode = 403;
    error.code = isStarted ? 'CANNOT_DELETE_STARTED_WORK' : 'FORBIDDEN_DELETE';
    throw error;
  }

  await WorkItem.findByIdAndDelete(id);

  await logActivity({
    entityType: 'work_item',
    entityId: id,
    actor: user,
    action: 'work_item.deleted',
    metadata: { title: workItem.title, stageKey: workItem.stageKey },
  });

  return { success: true, message: 'Work item deleted successfully' };
}

export async function getMyWork(user) {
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

  // Every step on the owner's pieces in one query (was one lock count and one previous-step
  // lookup per step). The checks below match the old Mongo filters exactly.
  const pieceIdOf = (item) => String(item.contentPieceId?._id || item.contentPieceId);
  const piecesNeeded = [...new Set(rawItems.filter((i) => i.contentPieceId && (i.isLocked || i.stageOrder > 1)).map(pieceIdOf))];
  const stepsByPiece = new Map();
  if (piecesNeeded.length) {
    const siblings = await WorkItem.find({ contentPieceId: { $in: piecesNeeded } })
      .select('contentPieceId stageOrder stageKey deliverableUrl publishedUrl status title ownerId isSkipped')
      .lean();
    for (const s of siblings) {
      const key = String(s.contentPieceId);
      if (!stepsByPiece.has(key)) stepsByPiece.set(key, []);
      stepsByPiece.get(key).push(s);
    }
  }
  // The step just before each step, and its owner (one Person query, the same fields populate gave).
  const prevOf = new Map();
  for (const item of rawItems) {
    if (!item.contentPieceId || !(item.stageOrder > 1)) continue;
    const prev = (stepsByPiece.get(pieceIdOf(item)) || []).find((s) => s.stageOrder === item.stageOrder - 1) || null;
    prevOf.set(String(item._id), prev);
  }
  const prevOwnerIds = [...new Set([...prevOf.values()].filter((p) => p?.ownerId).map((p) => String(p.ownerId)))];
  const prevOwners = prevOwnerIds.length
    ? new Map((await Person.find({ _id: { $in: prevOwnerIds } }).select('name email role jobRole')).map((p) => [String(p._id), p]))
    : new Map();
  const unlockWrites = [];

  for (const rawItem of rawItems) {
    const item = rawItem.toObject();
    item.latestSubmissionStatus = latestStatusOf.get(String(item._id)) || null;
    if (item.contentPieceId && item.isLocked) {
      if (item.stageOrder <= 1) {
        item.isLocked = false;
        unlockWrites.push({ updateOne: { filter: { _id: item._id }, update: { $set: { isLocked: false } } } });
      } else {
        const precedingUnfinished = (stepsByPiece.get(pieceIdOf(item)) || []).filter(
          (s) =>
            typeof s.stageOrder === 'number' &&
            s.stageOrder < item.stageOrder &&
            s.isSkipped === false &&
            !['Approved', 'Published'].includes(s.status)
        ).length;
        if (precedingUnfinished === 0) {
          item.isLocked = false;
          item.unlockedAt = item.unlockedAt || new Date();
          unlockWrites.push({ updateOne: { filter: { _id: item._id }, update: { $set: { isLocked: false, unlockedAt: item.unlockedAt } } } });
        }
      }
    }
    if (item.contentPieceId && item.stageOrder > 1) {
      const prevStage = prevOf.get(String(item._id));
      const prevOwner = prevStage?.ownerId ? prevOwners.get(String(prevStage.ownerId)) || null : null;

      item.previousStage = prevStage ? {
        stageKey: prevStage.stageKey,
        deliverableUrl: prevStage.deliverableUrl,
        publishedUrl: prevStage.publishedUrl,
        status: prevStage.status,
        owner: prevStage.ownerId ? prevOwner : prevStage.ownerId,
      } : null;
      if (prevOwner) {
        item.suggestedDependencyOwner = prevOwner;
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
        const { FeedbackEntry } = await import('../feedback/model.js');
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

  // The unlock writes, not awaited (as before), sent together.
  if (unlockWrites.length) WorkItem.bulkWrite(unlockWrites, { ordered: false }).catch(() => {});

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

import { ContentPiece } from '../calendar/contentPiece.model.js';
import { CalendarPlan } from '../calendar/plan.model.js';
import { isPostableWorkType } from '@mmp/shared';
import { assertChangedOutputUrl } from '../uploads/outputUrls.js';
import { buildFromPlan, buildHandoff, buildHandover, outputItems } from './handoff.js';
import { canReopen } from './reopen.js';
import { approvedOutputOf } from './access.js';
import { attachTimeLabels } from './timeLabels.js';
import { markAwaitingReview, revisionNoteFor } from './reviewState.js';
import { hasTimeLabel, compareUrgentThenDue, isPastDueDay, stepReviewState } from '@mmp/shared';
import { editsPlans, handlesDeliverables, hasPermission, isOwnScope } from '../../lib/roleAccess.js';

/** Same rule as the WorkItem isOverdue virtual, which .lean() results do not carry. */
function isPastDeadline(deadline, status) {
  if (!deadline || status === 'Approved' || status === 'Published') return false;
  return new Date(deadline) < new Date();
}

/** Plan ids of the given plans that are individual (one-off) work, not a monthly or project plan. */
async function individualPlanIds(planIds) {
  if (planIds.length === 0) return new Set();
  const plans = await CalendarPlan.find({ _id: { $in: planIds }, kind: 'individual' }).select('_id').lean();
  return new Set(plans.map((plan) => String(plan._id)));
}

/** The step fields the calendar page reads (CalendarPage.tsx); also isOverdue, isIndividual, awaitingReview. */
export const CALENDAR_STEP_FIELDS = [
  '_id', 'title', 'workType', 'deadline', 'estimatedEffortHrs', 'status', 'priority', 'revisions', 'isLocked',
  'calendar', 'stageKey', 'departmentId', 'ownerId',
];
/** Read by the rules in getCalendarWorkItems only, and not sent. */
const CALENDAR_RULE_FIELDS = ['contentPieceId', 'isSkipped'];

export async function getCalendarWorkItems(filters = {}, user) {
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

  // Phase PERF: only the fields the calendar shows (CALENDAR_STEP_FIELDS), plus what the
  // overdue, individual and waiting-for-approval rules below read (dropped after).
  const workItems = await WorkItem.find(query)
    .select([...CALENDAR_STEP_FIELDS, ...CALENDAR_RULE_FIELDS].join(' '))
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
    for (const f of CALENDAR_RULE_FIELDS) delete item[f];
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

export async function getTodoItems(user) {
  const scope = await resolveScope(user);
  const query = {};

  if (isOwnScope(user)) {
    const userId = (user._id || user.id || user.userId)?.toString();
    query.ownerId = userId;
  } else if (scope.allowedPersonIds) {
    query.ownerId = { $in: scope.allowedPersonIds };
  }

  query.status = { $nin: ['Approved', 'Published'] };

  const todayIst = todayKey();

  const items = await WorkItem.find(query)
    .populate('departmentId', 'name code')
    .populate('ownerId', 'name email role jobRole')
    .sort({ deadline: 1 });

  const overdue = [];
  const today = [];
  const upcoming = [];

  for (const item of items) {
    const dueKey = dateKeyOf(item.deadline);
    if (dueKey && dueKey < todayIst) {
      overdue.push(item);
    } else if (dueKey === todayIst) {
      today.push(item);
    } else {
      upcoming.push(item);
    }
  }

  return {
    overdue,
    today,
    upcoming,
    total: items.length,
  };
}

export async function getWorkItemActivities(id, user) {
  // Phase PERF: the viewer rules read only the step's id and owner, and the :id route guard has
  // already checked access (404/403), so the full Work Detail build is not repeated here.
  const item = await WorkItem.findById(id).select('_id ownerId').lean();
  if (!item) {
    const error = new Error('Work item not found');
    error.statusCode = 404;
    throw error;
  }
  const { sanitizeActivities } = await import('./viewerRules.js');
  const activities = await listRecentActivities({ entityType: 'work_item', entityId: item._id, limit: 50 });
  return sanitizeActivities(activities, user, item);
}
