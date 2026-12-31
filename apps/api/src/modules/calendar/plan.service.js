import mongoose from 'mongoose';
import { logRowHistory } from './rowHistory.js';
import { buildChangeRequest, currentRowValues, normalizeSuggestions } from './rowChanges.js';
import { assertDecidesOn, calendarOf, decidersFor } from '../workItems/deciders.js';
import { CalendarPlan } from './plan.model.js';
import { parsePriorityInput, APPROVER_ROLES, READ_ONLY_VIEWER_ROLES, isApprover, isWorker,
  deciderRoleFor,
} from '@mmp/shared';
import { ContentPiece } from './contentPiece.model.js';
import { WorkItem } from '../workItems/model.js';
import { Person } from '../people/model.js';
import { Department } from '../departments/model.js';
import { logActivity } from '../activity/service.js';
import { createNotification } from '../notifications/service.js';
import { resolveScope } from '../../lib/scope.js';
import {
  CALENDARS,
  CALENDAR_KEYS,
  getCalendarDefinition,
  derivePlanStatus,
  getPipelineForContent,
  REVIEW_STAGES,
  DEFAULT_STAGE_HOURS,
  normalizeRole,
  normalizeWorkType,
  isPostableWorkType,
  WORK_TYPE_DEPARTMENT_MAP,
  isMonthKey,
  monthPeriod,
  planMonthKey,
  istDateKey,
  formatGridDate,
  periodKeysOf,
  dateKeyOf,
  formatDayKey,
  todayKey,
  autoDeadlineKeys,
  keyToStoredDate,
  rowPipeline,
  istDateKeyToDate,
  dateToIstDateKey,
  EMPTY_PLAN_EDIT_COUNTS,
  planEditCountsByRow,
  planEditRequests,
  planEditTotals,
  isStepStarted,
} from '@mmp/shared';
import { recommendAssignee } from '../assignment/service.js';
import { validatePlanAndRows, inGridOrder } from './validation.js';
import { ownerProblem } from '../workItems/ownerRule.js';
import { autofillRowPlan, buildAutofillContext } from './autofill.service.js';
import * as access from '../../lib/accessResolver.js';
import { hasPermission, isSuperuser, plannerRoles } from '../../lib/roleAccess.js';
import { assertPlanEditor, requireReason, storeRowEditRequest, requestPlanMove, requested } from './editRequest.service.js';
import { planOwnerLink, planReviewLink } from './reviewLink.js';

/** A form's step plan with every deadline as its IST day (00:00 UTC), whatever the sender's time zone. */
function plannedStepsAsIstDays(stagePlan) {
  if (!Array.isArray(stagePlan)) return [];
  return stagePlan.map((sp) => {
    const key = dateToIstDateKey(sp?.dueDate);
    return {
      ...sp,
      ...(key ? { dueDate: istDateKeyToDate(key), dueDateSource: sp?.dueDateSource || 'manual' } : {}),
      ...(sp?.ownerId ? { ownerSource: sp?.ownerSource || 'manual' } : {}),
    };
  });
}

const plainStep = (s) => (s && typeof s.toObject === 'function' ? s.toObject() : { ...s });

/**
 * Creation rules 6 and 8: empty owners and deadlines are filled before a row is checked (the same
 * suggestions as the grid's autofill). A value already set (by hand, from a file or saved) is never
 * replaced; steps the row does not have are dropped. Returns the step plan, or null when nothing
 * was missing.
 */
async function fillEmptySteps(row, calendar, contextRef) {
  const normType = normalizeWorkType(row.type || row.contentType || '');
  const postingKey = dateKeyOf(row.postingDate);
  if (!normType || !postingKey) return null;
  const flags = { needsScript: Boolean(row.needsScript), needsShoot: Boolean(row.needsShoot), needsContent: row.needsContent !== false, customStages: Array.isArray(row.customStages) && row.customStages.length ? [...row.customStages] : null };
  const info = rowPipeline(normType, flags);
  const current = new Map((row.stagePlan || []).map((s) => [s.stageKey, plainStep(s)]));
  const ownerOf = (k) => (k === 'Post' ? row.postingOwnerId || current.get(k)?.ownerId : current.get(k)?.ownerId);
  const missing = info.stages.filter((k) => !ownerOf(k) || !dateKeyOf(current.get(k)?.dueDate));
  if (!missing.length) return null;
  contextRef.ctx ||= await buildAutofillContext({ calendar });
  const af = await autofillRowPlan({ type: normType, postingDate: postingKey, ...flags, calendar, context: contextRef.ctx });
  const byStage = new Map(af.stages.map((s) => [s.stageKey, s]));
  return info.stages.map((k) => {
    const s = current.get(k) || { stageKey: k };
    const a = byStage.get(k);
    if (!ownerOf(k) && a?.ownerId) {
      s.ownerId = a.ownerId;
      s.ownerSource = 'suggested';
    }
    if (!dateKeyOf(s.dueDate) && a?.dueDate) {
      s.dueDate = a.dueDate;
      s.dueDateSource = 'auto';
    }
    return s;
  });
}

/**
 * Generate sequential unique plan code: PLAN-YYYY-MM-001
 */
export async function generatePlanCode(date = new Date()) {
  const d = new Date(date);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const prefix = `PLAN-${year}-${month}`;

  const latest = await CalendarPlan.findOne({ code: new RegExp(`^${prefix}`) })
    .sort({ code: -1 })
    .collation({ locale: 'en', numericOrdering: true })
    .lean();

  let nextSeq = 1;
  if (latest && latest.code) {
    const parts = latest.code.split('-');
    const lastNum = parseInt(parts[parts.length - 1], 10);
    if (!isNaN(lastNum)) {
      nextSeq = lastNum + 1;
    }
  }

  let code = `${prefix}-${String(nextSeq).padStart(3, '0')}`;
  while (await CalendarPlan.exists({ code })) {
    nextSeq++;
    code = `${prefix}-${String(nextSeq).padStart(3, '0')}`;
  }

  return code;
}

/**
 * Compute exhaustive row statistics and derived status for a plan
 */
export function computePlanRowStats(rows = [], plan = {}) {
  const derivedStatus = derivePlanStatus(rows, plan.submittedAt);
  const total = rows.length;
  const draft = rows.filter((r) => r.rowStatus === 'draft').length;
  const submitted = rows.filter((r) => r.rowStatus === 'submitted').length;
  const changes_requested = rows.filter((r) => r.rowStatus === 'changes_requested').length;
  const approved = rows.filter((r) => r.rowStatus === 'approved').length;
  const pendingEdit = rows.filter((r) => r.pendingEdit?.status === 'pending').length;

  return {
    status: derivedStatus,
    totalRows: total,
    rowCount: total,
    draftRowCount: draft,
    submittedRowCount: submitted,
    changesRequestedRowCount: changes_requested,
    approvedRowCount: approved,
    pendingEditRowCount: pendingEdit,
    draftRows: draft,
    submittedRows: submitted,
    changesRequestedRows: changes_requested,
    approvedRows: approved,
    pendingRows: total - approved,
    rowCounts: {
      total,
      draft,
      submitted,
      changes_requested,
      approved,
    },
  };
}

/**
 * Resolve the stored period for a plan.
 * - monthly + `month` ('YYYY-MM'): the whole month. The grid and the fixed wizard
 *   send this, so a stale period end can no longer produce "1/1/2027 - 12/31/2026".
 * - otherwise: dates as given (custom-range monthly plans stay allowed), but the end
 *   may not be before the start.
 */
export function resolvePlanPeriod({ kind = 'monthly', month, periodStart, periodEnd }) {
  if (kind === 'monthly' && month !== undefined && month !== null && month !== '') {
    if (!isMonthKey(month)) {
      const error = new Error('Month must be YYYY-MM.');
      error.statusCode = 400;
      error.code = 'INVALID_PERIOD';
      throw error;
    }
    return { ...monthPeriod(month), month };
  }
  const start = new Date(periodStart);
  const end = new Date(periodEnd);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    const error = new Error('Period start and end must be valid dates.');
    error.statusCode = 400;
    error.code = 'INVALID_PERIOD';
    throw error;
  }
  if (end < start) {
    const error = new Error('Period end cannot be before period start.');
    error.statusCode = 400;
    error.code = 'INVALID_PERIOD';
    throw error;
  }
  return { periodStart: start, periodEnd: end, month: kind === 'monthly' ? planMonthKey(start) : null };
}

/**
 * Generate human-friendly default plan title: <Month> <Year> (e.g. 'November 2026')
 */
export function getDefaultPlanTitle(periodStart, calendarKey = 'sm') {
  const date = new Date(periodStart || Date.now());
  const monthName = date.toLocaleString('en-US', { month: 'long', timeZone: 'UTC' });
  const year = date.getUTCFullYear();
  const calDef = getCalendarDefinition(calendarKey);
  const calName = calDef ? calDef.name : 'SM';
  return `${calName} ${monthName} ${year}`;
}

/**
 * Check for duplicate or overlapping monthly calendar plans
 */
export async function checkPlanPeriodConstraints({
  planId = null,
  kind = 'monthly',
  calendar = 'sm',
  periodStart,
  periodEnd,
}) {
  if (kind !== 'monthly' || !periodStart || !periodEnd) {
    return { warnings: [] };
  }

  const start = new Date(periodStart);
  const end = new Date(periodEnd);
  // IST days, read the way periods are stored (periodKeysOf); never the server clock's day.
  const { startKey: startDay, endKey: endDay } = periodKeysOf(start, end) || { startKey: '', endKey: '' };

  const query = {
    kind: 'monthly',
    calendar: calendar || 'sm',
  };
  if (planId) {
    query._id = { $ne: new mongoose.Types.ObjectId(planId) };
  }

  const existingPlans = await CalendarPlan.find(query).lean();
  const warnings = [];

  for (const existing of existingPlans) {
    if (existing.status === 'cancelled' || existing.status === 'Cancelled') {
      continue;
    }

    const exStart = new Date(existing.periodStart);
    const exEnd = new Date(existing.periodEnd);
    const { startKey: exStartDay, endKey: exEndDay } = periodKeysOf(exStart, exEnd) || { startKey: '', endKey: '' };

    // Exact duplicate period check -> block
    if (startDay === exStartDay && endDay === exEndDay) {
      const error = new Error(
        `An active monthly plan already exists for this exact period: ${existing.title} (${existing.code})`
      );
      error.statusCode = 400;
      error.code = 'EXACT_DUPLICATE_PERIOD';
      error.conflictingPlan = {
        _id: existing._id,
        code: existing.code,
        title: existing.title,
      };
      throw error;
    }

    // Overlapping period check: start < exEnd && end > exStart -> warn
    if (start < exEnd && end > exStart) {
      warnings.push({
        code: 'OVERLAPPING_PERIOD',
        message: `Plan period (${startDay} to ${endDay}) overlaps with ${existing.title} (${existing.code}, ${exStartDay} to ${exEndDay}).`,
        overlappingPlanId: existing._id.toString(),
        overlappingPlanCode: existing.code,
        overlappingPlanTitle: existing.title,
      });
    }
  }

  return { warnings };
}

/**
 * List all Calendar Plans with derived status and row counts
 */
export async function listPlans(filters = {}, user) {
  const scope = await resolveScope(user);
  const userRole = normalizeRole(user.role);

  if (!hasPermission(user, 'calendar.view')) {
    const error = new Error('Team members cannot access calendar plans.');
    error.statusCode = 403;
    error.code = 'FORBIDDEN_SCOPE';
    throw error;
  }

  const query = {};
  if (filters.kind) {
    query.kind = filters.kind;
  }
  if (filters.calendar && filters.calendar !== 'all') {
    query.calendar = filters.calendar;
  }
  if (filters.search) {
    query.$or = [
      { title: new RegExp(filters.search, 'i') },
      { code: new RegExp(filters.search, 'i') },
    ];
  }

  const plans = await CalendarPlan.find(query)
    .populate('createdById', 'name email role')
    .populate('approvedById', 'name email role')
    .sort({ periodStart: -1 })
    .lean();

  // Attach derived status & counts for each plan
  const planIds = plans.map((p) => p._id);
  const allRows = await ContentPiece.find({ planId: { $in: planIds } }).lean();

  const rowsByPlan = {};
  for (const row of allRows) {
    const pId = row.planId.toString();
    if (!rowsByPlan[pId]) rowsByPlan[pId] = [];
    rowsByPlan[pId].push(row);
  }

  // On-read repair for inconsistent plans (zero rows but has submittedAt / approvedAt)
  for (const plan of plans) {
    const rows = rowsByPlan[plan._id.toString()] || [];
    if (rows.length === 0 && (plan.submittedAt || plan.approvedAt)) {
      await CalendarPlan.updateOne(
        { _id: plan._id },
        { $set: { submittedAt: null, approvedAt: null, approvedById: null, rejectionConcern: '' } }
      );
      plan.submittedAt = null;
      plan.approvedAt = null;
      plan.approvedById = null;
    }
  }

  return plans.map((plan) => {
    const rows = rowsByPlan[plan._id.toString()] || [];
    const stats = computePlanRowStats(rows, plan);

    return {
      ...plan,
      ...stats,
    };
  });
}

/**
 * Get a single Calendar Plan with all its rows
 */
export async function getPlanById(id, user) {
  const userRole = normalizeRole(user.role);
  if (!hasPermission(user, 'calendar.view')) {
    const error = new Error('Team members cannot access calendar plans.');
    error.statusCode = 403;
    error.code = 'FORBIDDEN_SCOPE';
    throw error;
  }

  const plan = await CalendarPlan.findById(id)
    .populate('createdById', 'name email role')
    .populate('approvedById', 'name email role')
    .lean();

  if (!plan) {
    const error = new Error('Calendar plan not found');
    error.statusCode = 404;
    throw error;
  }

  const rows = await ContentPiece.find({ planId: plan._id })
    .populate('postingOwnerId', 'name email role workPreferences')
    .populate('stagePlan.ownerId', 'name email role workPreferences')
    .sort({ postingDate: 1 })
    .lean();

  // On-read repair for single plan
  if (rows.length === 0 && (plan.submittedAt || plan.approvedAt)) {
    await CalendarPlan.updateOne(
      { _id: plan._id },
      { $set: { submittedAt: null, approvedAt: null, approvedById: null, rejectionConcern: '' } }
    );
    plan.submittedAt = null;
    plan.approvedAt = null;
    plan.approvedById = null;
  }

  // On-read repair: an approved row whose steps were never generated (e.g. a review that failed
  // between approving and generating) gets them now.
  if (rows.some((r) => r.rowStatus === 'approved' && !r.stagesGenerated)) {
    await repairMissingStages({ planId: plan._id, actor: user });
  }

  const stats = computePlanRowStats(rows, plan);
  const work = await planWorkState(rows.map((r) => r._id));

  // Per row, the same two things the grid gives: which steps have started (locked for edits; the
  // row can't be deleted once any has) and its edit history counts. Display only.
  const started = await startedStagesByRow(rows.map((r) => r._id));
  const { loadPlanEditEvents } = await import('./planEditHistory.js');
  const requests = planEditRequests(await loadPlanEditEvents([plan._id]));
  const counts = planEditCountsByRow(requests);
  for (const r of rows) {
    r.startedStages = started.get(String(r._id)) || [];
    r.deletable = r.startedStages.length === 0;
    r.editCounts = counts.get(String(r._id)) || { ...EMPTY_PLAN_EDIT_COUNTS };
  }

  return {
    ...plan,
    ...stats,
    hasStartedWork: work.started > 0,
    editTotals: planEditTotals(requests),
    rows,
  };
}

/** Map(rowId -> the step keys that have started), by the same rule as the edit lock and delete. */
async function startedStagesByRow(pieceIds) {
  const out = new Map();
  if (!pieceIds.length) return out;
  const steps = await WorkItem.find({ contentPieceId: { $in: pieceIds } }).select('_id contentPieceId stageKey stageOrder status startedAt').sort({ stageOrder: 1 }).lean();
  if (!steps.length) return out;
  const { Submission } = await import('../submissions/model.js');
  const submitted = new Set((await Submission.distinct('workItemId', { workItemId: { $in: steps.map((s) => s._id) } })).map(String));
  for (const s of steps) {
    if (!(isStepStarted(s) || submitted.has(String(s._id)))) continue;
    const k = String(s.contentPieceId);
    if (!out.has(k)) out.set(k, []);
    out.get(k).push(s.stageKey);
  }
  return out;
}

/**
 * Create a new Calendar Plan with optional initial rows
 */
export async function createPlan(data, user) {
  const scope = await resolveScope(user);
  const userRole = normalizeRole(user.role);

  // Only the SM Manager plans (a plan carries rows); approvers and Admin approve or request changes.
  assertPlanEditor(user, 'Only the SM Manager creates calendar plans. Approvers approve them or request changes.');

  const calendar = data.calendar || 'sm';
  const period = resolvePlanPeriod({
    kind: data.kind || 'monthly',
    month: data.month,
    periodStart: data.periodStart,
    periodEnd: data.periodEnd,
  });
  const startDate = period.periodStart;
  const defaultTitle = getDefaultPlanTitle(startDate, calendar);
  const title = (data.title && data.title.trim()) || defaultTitle;

  const { warnings } = await checkPlanPeriodConstraints({
    kind: data.kind || 'monthly',
    calendar,
    periodStart: period.periodStart,
    periodEnd: period.periodEnd,
  });

  const code = data.code || (await generatePlanCode(period.periodStart));

  const plan = await CalendarPlan.create({
    code,
    title,
    calendar,
    kind: data.kind || 'monthly',
    periodStart: period.periodStart,
    periodEnd: period.periodEnd,
    createdById: user._id || user.userId,
    comment: data.comment || '',
    rejectionConcern: data.rejectionConcern || '',
    submissionWarnings: warnings,
  });

  const createdRows = [];
  if (Array.isArray(data.rows) && data.rows.length > 0) {
    for (const r of data.rows) {
      const rawType = r.type || r.contentType || 'Static Post';
      const normType = normalizeWorkType(rawType);
      const isReel = normType === 'Reel';
      const needsScript = r.needsScript !== undefined ? Boolean(r.needsScript) : isReel;
      const needsShoot = r.needsShoot !== undefined ? Boolean(r.needsShoot) : isReel;
      // Static / Carousel Post: false = Design only (the individual-work form's workflow choice).
      const needsContent = r.needsContent !== false;
      const customStages = normType === 'Other' && Array.isArray(r.customStages) && r.customStages.length ? r.customStages : undefined;
      const pipelineInfo = getPipelineForContent({
        contentType: normType,
        needsScript,
        needsShoot,
        needsContent,
        ...(customStages ? { customStages } : {}),
      });

      const stagePlan = plannedStepsAsIstDays(r.stagePlan);
      const postStageOwner = stagePlan.find((sp) => sp.stageKey === 'Post')?.ownerId || null;
      const postingOwnerId = r.postingOwnerId || postStageOwner || null;
      const postingKey = dateToIstDateKey(r.postingDate);
      const piece = await ContentPiece.create({
        planId: plan._id,
        postingDate: postingKey ? istDateKeyToDate(postingKey) : new Date(r.postingDate),
        postingTime: r.postingTime || '18:00',
        topic: r.topic,
        type: normType,
        contentType: normType,
        calendar: plan.calendar || 'sm',
        programOrEvent: r.programOrEvent || '',
        brief: r.brief || '',
        referenceLink: r.referenceLink || '',
        priority: priorityInput(r.priority),
        postingOwnerId,
        needsScript,
        needsShoot,
        needsContent,
        ...(customStages ? { customStages } : {}),
        sourceVideoLink: r.sourceVideoLink || '',
        stagePlan,
        contentLink: r.contentLink || '',
        remarks: r.remarks || '',
        rowStatus: 'draft',
        pipeline: pipelineInfo.pipeline,
        hasPostStage: pipelineInfo.hasPostStage,
        createdById: user._id || user.userId,
      });
      createdRows.push(piece);
    }
  }

  await logActivity({
    entityType: 'calendar_plan',
    entityId: plan._id,
    actor: user,
    action: 'calendar_plan.created',
    metadata: {
      code: plan.code,
      title: plan.title,
      rowsCount: createdRows.length,
    },
  });

  return getPlanById(plan._id, user);
}

/**
 * Update plan metadata (only while Draft or Changes requested)
 */
export async function updatePlan(id, updates, user) {
  const planObj = await getPlanById(id, user);
  if (planObj.status === 'Approved') {
    const error = new Error('Approved plans cannot have their top-level dates modified.');
    error.statusCode = 400;
    error.code = 'INVALID_PLAN_STATUS';
    throw error;
  }

  const allowedUpdates = {};
  if (updates.title !== undefined) allowedUpdates.title = updates.title.trim() || planObj.title;
  if (updates.comment !== undefined) allowedUpdates.comment = updates.comment;
  if (updates.periodStart) allowedUpdates.periodStart = new Date(updates.periodStart);
  if (updates.periodEnd) allowedUpdates.periodEnd = new Date(updates.periodEnd);
  if (updates.kind) allowedUpdates.kind = updates.kind;
  if (updates.calendar) {
    allowedUpdates.calendar = updates.calendar;
    await ContentPiece.updateMany({ planId: id }, { $set: { calendar: updates.calendar } });
    await WorkItem.updateMany({ calendarPlanId: id }, { $set: { calendar: updates.calendar } });
  }

  if (updates.periodStart || updates.periodEnd || updates.kind || updates.month) {
    const newKind = allowedUpdates.kind || planObj.kind;
    const period = resolvePlanPeriod({
      kind: newKind,
      month: updates.month,
      periodStart: allowedUpdates.periodStart || planObj.periodStart,
      periodEnd: allowedUpdates.periodEnd || planObj.periodEnd,
    });
    allowedUpdates.periodStart = period.periodStart;
    allowedUpdates.periodEnd = period.periodEnd;
    const newStart = period.periodStart;
    const newEnd = period.periodEnd;
    const { warnings } = await checkPlanPeriodConstraints({
      planId: id,
      kind: newKind,
      calendar: allowedUpdates.calendar || planObj.calendar || 'sm',
      periodStart: newStart,
      periodEnd: newEnd,
    });
    allowedUpdates.submissionWarnings = warnings;
  }

  const updated = await CalendarPlan.findByIdAndUpdate(id, allowedUpdates, { new: true });
  return getPlanById(updated._id, user);
}

/**
 * Add rows to an existing plan
 * New rows start as 'draft'
 */
export async function addRowsToPlan(id, rows, user) {
  assertPlanEditor(user, 'Only the SM Manager edits plan rows. Approvers approve them or request changes.');
  const plan = await CalendarPlan.findById(id);
  if (!plan) {
    const error = new Error('Calendar plan not found');
    error.statusCode = 404;
    throw error;
  }

  const scope = await resolveScope(user);
  // The calendar's first active poster. None: the Post step waits unowned ("needs an owner").
  const defaultPoster = (await access.postersFor(plan)).defaultPoster;
  const defaultPosterId = defaultPoster?._id ? String(defaultPoster._id) : null;

  // Rules 6 and 8: empty owners and deadlines are filled first (a value given is kept).
  const fillCtx = {};
  rows = await Promise.all(
    rows.map(async (r) => {
      const rawType = r.type || r.contentType || 'Static Post';
      const lower = rawType.toLowerCase();
      const flags = lower === 'reel a' ? { needsScript: true, needsShoot: true } : lower === 'reel b' ? { needsScript: false, needsShoot: true } : lower === 'reel c' ? { needsScript: false, needsShoot: false } : {};
      const filled = await fillEmptySteps({ ...r, ...flags, type: rawType, stagePlan: plannedStepsAsIstDays(r.stagePlan) }, plan.calendar || 'sm', fillCtx);
      return filled ? { ...r, stagePlan: filled } : r;
    })
  );

  // Validate incoming rows (the plan's rows are compared for duplicates only; new rows follow them).
  const planRows = plan.kind === 'individual' ? [] : inGridOrder(await ContentPiece.find({ planId: plan._id }).select('postingDate createdAt topic contentType calendar').lean());
  const validation = await validatePlanAndRows({
    plan,
    rows: [...planRows.map((r) => ({ ...r, type: r.contentType, rowNumber: `ctx-${r.gridRow}`, contextOnly: true }))].concat(rows.map((r, i) => {
      const rawType = r.type || r.contentType || 'Static Post';
      const normType = normalizeWorkType(rawType);
      let needsScript = Boolean(r.needsScript);
      let needsShoot = Boolean(r.needsShoot);
      if (rawType.toLowerCase() === 'reel a') {
        needsScript = true;
        needsShoot = true;
      } else if (rawType.toLowerCase() === 'reel b') {
        needsScript = false;
        needsShoot = true;
      } else if (rawType.toLowerCase() === 'reel c') {
        needsScript = false;
        needsShoot = false;
      }
      const customStages = normType === 'Other' && Array.isArray(r.customStages) && r.customStages.length ? r.customStages : undefined;
      const pipelineInfo = getPipelineForContent({
        contentType: normType,
        needsScript,
        needsShoot,
        needsContent: r.needsContent !== false,
        customStages,
      });
      const derivedBrief =
        (r.brief && String(r.brief).trim()) ||
        (r.remarks && String(r.remarks).trim()) ||
        (r.contentLink && String(r.contentLink).trim()) ||
        (r.topic ? `Brief for ${r.topic}` : '');
      const postingOwnerId =
        r.postingOwnerId && mongoose.isValidObjectId(r.postingOwnerId)
          ? r.postingOwnerId
          : pipelineInfo.hasPostStage && defaultPosterId && mongoose.isValidObjectId(defaultPosterId)
            ? defaultPosterId
            : null;

      return {
        ...r,
        contentType: normType,
        needsScript,
        needsShoot,
        ...(customStages ? { customStages } : {}),
        brief: derivedBrief,
        postingOwnerId,
        gridRow: planRows.length + i + 1,
      };
    })),
    isSubmitting: false,
  });

  if (!validation.isValid) {
    const error = new Error(`Validation failed for rows: ${validation.errors.map((e) => e.message).join('; ')}`);
    error.statusCode = 400;
    error.code = 'PLAN_VALIDATION_FAILED';
    error.errors = validation.errors;
    error.warnings = validation.warnings;
    throw error;
  }

  const createdRows = [];

  for (const r of rows) {
    const rawType = r.type || r.contentType || 'Static Post';
    const normType = normalizeWorkType(rawType);
    let needsScript = Boolean(r.needsScript);
    let needsShoot = Boolean(r.needsShoot);

    if (rawType.toLowerCase() === 'reel a') {
      needsScript = true;
      needsShoot = true;
    } else if (rawType.toLowerCase() === 'reel b') {
      needsScript = false;
      needsShoot = true;
    } else if (rawType.toLowerCase() === 'reel c') {
      needsScript = false;
      needsShoot = false;
    }

    const customStages = normType === 'Other' && Array.isArray(r.customStages) && r.customStages.length ? r.customStages : undefined;
    const pipelineInfo = getPipelineForContent({
      contentType: normType,
      needsScript,
      needsShoot,
      needsContent: r.needsContent !== false,
      ...(customStages ? { customStages } : {}),
      needsContent: r.needsContent !== false,
      customStages,
    });

    const derivedBrief =
      (r.brief && String(r.brief).trim()) ||
      (r.remarks && String(r.remarks).trim()) ||
      (r.contentLink && String(r.contentLink).trim()) ||
      (r.topic ? `Brief for ${r.topic}` : '');

    const postingOwnerId =
      r.postingOwnerId && mongoose.isValidObjectId(r.postingOwnerId)
        ? r.postingOwnerId
        : pipelineInfo.hasPostStage && defaultPosterId && mongoose.isValidObjectId(defaultPosterId)
          ? defaultPosterId
          : null;

    const piece = await ContentPiece.create({
      planId: plan._id,
      postingDate: new Date(r.postingDate),
      postingTime: r.postingTime || '18:00',
      topic: r.topic,
      type: normType,
      contentType: normType,
      calendar: plan.calendar || 'sm',
      programOrEvent: r.programOrEvent || '',
      brief: derivedBrief,
      referenceLink: r.referenceLink || '',
      priority: priorityInput(r.priority),
      postingOwnerId,
      needsScript,
      needsShoot,
      needsContent: r.needsContent !== false,
      ...(customStages ? { customStages } : {}),
      sourceVideoLink: r.sourceVideoLink || '',
      stagePlan: plannedStepsAsIstDays(r.stagePlan),
      contentLink: r.contentLink || '',
      remarks: r.remarks || '',
      rowStatus: 'draft',
      pipeline: pipelineInfo.pipeline,
      hasPostStage: pipelineInfo.hasPostStage,
      createdById: user._id || user.userId,
    });
    createdRows.push(piece);
  }

  await logActivity({
    entityType: 'calendar_plan',
    entityId: plan._id,
    actor: user,
    action: 'calendar_plan.rows_added',
    metadata: {
      addedCount: createdRows.length,
    },
  });

  return getPlanById(plan._id, user);
}

/**
 * An approved row edited from the Plans tab: the same check as the grid (planGrid.service), sent
 * to the calendar's approver as an edit request with the given reason (`updates.reason`). Nothing
 * changes until it is approved. Only fields the form changed are sent (see rowUpdatesToGridCells).
 */
async function updateApprovedRow(planId, piece, updates, user) {
  const reason = requireReason(updates.reason);
  const plan = await CalendarPlan.findById(planId).select('calendar kind periodStart').lean();
  if (!plan) {
    const error = new Error('Calendar plan not found');
    error.statusCode = 404;
    throw error;
  }
  if (updates.calendar && updates.calendar !== (plan.calendar || 'sm')) {
    const error = new Error('Move the whole plan to change calendar');
    error.statusCode = 400;
    error.code = 'ROW_CALENDAR_CHANGE';
    throw error;
  }
  // Loaded when used: planGrid.service imports this module.
  const { saveGridRows, rowUpdatesToGridCells } = await import('./planGrid.service.js');
  const cells = rowUpdatesToGridCells(updates, piece.toObject ? piece.toObject() : piece);
  if (Object.keys(cells).length) {
    const res = await saveGridRows(
      { calendar: plan.calendar || 'sm', month: planMonthKey(plan.periodStart), planId: String(plan._id), source: 'plans_tab', reason, rows: [{ clientKey: 'row', rowId: String(piece._id), cells }] },
      user,
      { planKind: plan.kind === 'individual' ? 'individual' : 'monthly' }
    );
    const result = res.results[0];
    if (result?.status === 'edit_requested') {
      return { ...(await ContentPiece.findById(piece._id).lean()), ...requested(result.editRequest) };
    }
    if (!result || result.status !== 'unchanged') {
      const messages = Object.values(result?.cellErrors || {}).flat();
      const error = new Error(messages.join(' ') || 'This row could not be saved.');
      error.statusCode = result?.status === 'locked' ? 403 : 400;
      error.code = 'ROW_EDIT_INVALID';
      error.details = { cellErrors: result?.cellErrors || {} };
      throw error;
    }
  }
  return { ...(await ContentPiece.findById(piece._id).lean()), editRequested: false };
}

/**
 * Update a specific row. Draft, submitted or sent-back rows are saved as they are (planners only);
 * an approved row goes through updateApprovedRow.
 */
export async function updateRow(planId, rowId, updates, user) {
  const piece = await ContentPiece.findOne({ _id: rowId, planId });
  if (!piece) {
    const error = new Error('Content piece row not found in this plan');
    error.statusCode = 404;
    throw error;
  }

  // Only the SM Manager edits rows (draft, submitted, sent back or approved). Approvers and Admin
  // approve or request changes.
  assertPlanEditor(user, 'Only the SM Manager edits plan rows. Approvers approve them or request changes.');
  if (piece.rowStatus === 'approved') return updateApprovedRow(planId, piece, updates, user);
  if (piece.rowStatus === 'submitted') {
    const error = new Error('This row is submitted for approval; assigned owners and dates cannot be changed while awaiting review.');
    error.statusCode = 409;
    error.code = 'ROW_SUBMITTED_LOCKED';
    throw error;
  }

  // A row always has its plan's calendar: approval is routed by the plan's calendar, so a single
  // row cannot move to another one (it would be approved by the wrong calendar's approvers).
  if (updates.calendar !== undefined && updates.calendar !== null && updates.calendar !== '') {
    const rowPlan = await CalendarPlan.findById(planId).select('calendar').lean();
    if (updates.calendar !== ((rowPlan && rowPlan.calendar) || 'sm')) {
      const error = new Error('Move the whole plan to change calendar');
      error.statusCode = 400;
      error.code = 'ROW_CALENDAR_CHANGE';
      throw error;
    }
  }

  if (updates.topic) piece.topic = updates.topic;
  if (updates.postingDate) piece.postingDate = new Date(updates.postingDate);
  if (updates.postingTime !== undefined) piece.postingTime = updates.postingTime;
  if (updates.type) piece.type = updates.type;
  if (updates.calendar) piece.calendar = updates.calendar;
  if (updates.programOrEvent !== undefined) piece.programOrEvent = updates.programOrEvent;
  if (updates.brief !== undefined) piece.brief = updates.brief;
  if (updates.referenceLink !== undefined) piece.referenceLink = updates.referenceLink;
  // Normal or Urgent only; resending a row's stored older value leaves it unchanged.
  if (updates.priority !== undefined && updates.priority !== piece.priority) piece.priority = priorityInput(updates.priority);
  if (updates.postingOwnerId !== undefined) piece.postingOwnerId = updates.postingOwnerId;
  if (updates.sourceVideoLink !== undefined) piece.sourceVideoLink = updates.sourceVideoLink;
  if (updates.stagePlan !== undefined) piece.stagePlan = plannedStepsAsIstDays(updates.stagePlan);
  if (updates.contentLink !== undefined) piece.contentLink = updates.contentLink;
  if (updates.remarks !== undefined) piece.remarks = updates.remarks;

  const rawType = updates.type || updates.contentType || piece.type || piece.contentType;
  if (rawType || updates.needsScript !== undefined || updates.needsShoot !== undefined) {
    const normType = normalizeWorkType(rawType);
    piece.contentType = normType;
    if (updates.type) piece.type = updates.type;
    if (updates.needsScript !== undefined) piece.needsScript = Boolean(updates.needsScript);
    if (updates.needsShoot !== undefined) piece.needsShoot = Boolean(updates.needsShoot);
    if (updates.needsContent !== undefined) piece.needsContent = Boolean(updates.needsContent);
    if (normType === 'Other' && Array.isArray(updates.customStages) && updates.customStages.length) {
      piece.customStages = updates.customStages;
    } else if (normType !== 'Other') {
      piece.customStages = undefined;
    }

    const pipelineInfo = getPipelineForContent({
      contentType: normType,
      needsScript: piece.needsScript,
      needsShoot: piece.needsShoot,
      needsContent: piece.needsContent,
      customStages: piece.customStages,
    });
    piece.pipeline = pipelineInfo.pipeline;
    piece.hasPostStage = pipelineInfo.hasPostStage;
  }

  await piece.save();
  return { ...piece.toObject(), editRequested: false };
}

/**
 * Delete a specific row (only if not approved)
 */
/** A row's priority from input: Normal (default) or Urgent; anything else is a 400. */
function priorityInput(value) {
  const parsed = parsePriorityInput(value);
  if (parsed === null) {
    const error = new Error('Priority must be Normal or Urgent.');
    error.statusCode = 400;
    error.code = 'INVALID_PRIORITY';
    throw error;
  }
  return parsed || 'Normal';
}

export const ROW_STARTED_MESSAGE = "This post has started work and can't be deleted.";

/**
 * Who hears that approved posts were deleted: every head. The approvers (Creative Manager,
 * Marketing Growth Manager), the read-only heads (Marketing Head, Production Head) and Admin.
 */
export const DELETION_NOTICE_ROLES = [...APPROVER_ROLES, ...READ_ONLY_VIEWER_ROLES, 'admin'];

/**
 * Tell every active head (DELETION_NOTICE_ROLES) that approved posts were deleted. The person
 * deleting is not told. `posts`: [{ topic, postingDate }] of the approved rows removed.
 */
async function notifyHeadsOfDeletedPosts(plan, posts, actor, { requestedById = null } = {}) {
  if (!posts.length) return;
  const actorId = String(actor._id || actor.id || actor.userId || '');
  const heads = await Person.find({ role: { $in: DELETION_NOTICE_ROLES }, status: 'active' }).select('_id').lean();
  // An approved delete request is named as the requester's, approved by the approver.
  const requester = requestedById ? await Person.findById(requestedById).select('name').lean() : null;
  const who = requester ? `${requester.name || 'The SM Manager'} (approved by ${actor.name || 'the approver'})` : actor.name || 'An SM Manager';
  const list = posts.map((p) => `"${p.topic}" (${formatGridDate(istDateKey(p.postingDate) || '')})`).join(', ');
  const message = `${who} removed the approved post ${list} from ${plan.title}. No work had started on it.`;
  for (const head of heads) {
    if (String(head._id) === actorId) continue;
    await createNotification({
      recipient: head._id,
      type: 'approved_post_deleted',
      title: 'Approved post removed from the plan',
      message,
      link: `/calendar?tab=plans&planId=${plan._id}`,
      metadata: { planId: plan._id, planCode: plan.code, posts: posts.map((p) => ({ topic: p.topic, postingDate: istDateKey(p.postingDate) })) },
    });
  }
}

/**
 * Delete one row (SM Manager only). An unapproved row is simply removed. An approved row is a
 * delete request with a reason, decided by the calendar's approver (editRequest.service.js): only
 * while none of its steps has started, and not while an edit request on it is open. On approval
 * performRowDelete removes it: its unstarted steps go with it, their owners and every head are told.
 */
export async function deleteRow(planId, rowId, user, { reason } = {}) {
  assertPlanEditor(user, 'Only the SM Manager deletes plan rows.');
  const plan = await CalendarPlan.findById(planId);
  if (!plan) {
    const error = new Error('Calendar plan not found');
    error.statusCode = 404;
    throw error;
  }
  const piece = await ContentPiece.findOne({ _id: rowId, planId });
  if (!piece) {
    const error = new Error('Content piece row not found in this plan');
    error.statusCode = 404;
    throw error;
  }

  if (piece.rowStatus === 'approved') {
    const open = piece.pendingEdit && ['pending', 'changes_requested', 'applying'].includes(piece.pendingEdit.status) ? piece.pendingEdit : null;
    if (open && open.kind !== 'delete') {
      const error = new Error('An edit request on this post is waiting. Withdraw it before asking to delete the post.');
      error.statusCode = 409;
      error.code = 'EDIT_REQUEST_OPEN';
      throw error;
    }
    if ((await planWorkState([piece._id])).started > 0) {
      const error = new Error(ROW_STARTED_MESSAGE);
      error.statusCode = 409;
      error.code = 'ROW_HAS_STARTED_WORK';
      throw error;
    }
    const text = requireReason(reason);
    const pendingEdit = await storeRowEditRequest(
      piece.toObject(),
      { kind: 'delete', changes: [{ key: 'delete', label: 'Post', from: 'In the plan', to: 'Deleted' }], reason: text, source: 'delete' },
      user
    );
    return { ...(await getPlanById(planId, user)), ...requested(pendingEdit) };
  }
  return { ...(await performRowDelete(plan, piece, user)), editRequested: false };
}

/**
 * Remove a row and its unstarted steps (an unapproved row, or an approved row whose delete request
 * was approved). Refused once any of its steps has started.
 */
export async function performRowDelete(plan, piece, user, { requestedById = null } = {}) {
  const planId = plan._id;
  // Steps exist only once a row is approved; checked for every row so none is ever left behind.
  const work = await planWorkState([piece._id]);
  if (work.started > 0) {
    const error = new Error(ROW_STARTED_MESSAGE);
    error.statusCode = 409;
    error.code = 'ROW_HAS_STARTED_WORK';
    throw error;
  }
  const steps = work.ids.length
    ? await WorkItem.find({ _id: { $in: work.ids } }).select('_id ownerId stageKey').lean()
    : [];
  // Only steps still unstarted are matched, so a step that starts meanwhile is never removed.
  const removedSteps = work.ids.length
    ? (await WorkItem.deleteMany({ _id: { $in: work.ids }, ...UNSTARTED_STEP })).deletedCount
    : 0;
  await ContentPiece.findByIdAndDelete(piece._id);

  const dateLabel = formatGridDate(istDateKey(piece.postingDate) || '');
  await logActivity({
    entityType: 'calendar_plan',
    entityId: plan._id,
    actor: user,
    action: 'calendar_plan.row_deleted',
    metadata: {
      rowId: String(piece._id),
      topic: piece.topic,
      postingDate: istDateKey(piece.postingDate),
      rowStatus: piece.rowStatus,
      deletedWorkItemsCount: removedSteps,
    },
  });

  // An approved post going away: every head hears it (Creative Manager, Marketing Growth Manager,
  // Marketing Head, Admin), not only the people who had steps on it.
  if (piece.rowStatus === 'approved') await notifyHeadsOfDeletedPosts(plan, [piece], user, { requestedById });

  // One notice per owner of a removed step (not the person deleting, nor the one who asked for it).
  const actorId = String(user._id || user.id || user.userId || '');
  const stepsByOwner = new Map();
  for (const st of steps) {
    if (!st.ownerId || String(st.ownerId) === actorId || (requestedById && String(st.ownerId) === String(requestedById))) continue;
    const k = String(st.ownerId);
    if (!stepsByOwner.has(k)) stepsByOwner.set(k, []);
    stepsByOwner.get(k).push(st.stageKey);
  }
  for (const [ownerId, stageKeys] of stepsByOwner) {
    const stepWord = stageKeys.length === 1 ? 'step' : 'steps';
    await createNotification({
      recipient: ownerId,
      type: 'step_removed',
      title: 'Post removed from the plan',
      message: `"${piece.topic}" (${dateLabel}) was removed from ${plan.title}. Your ${stageKeys.join(', ')} ${stepWord} for it ${stageKeys.length === 1 ? 'is' : 'are'} no longer needed.`,
      link: '/my-work',
      metadata: { planId: plan._id, contentPieceId: piece._id, stageKeys },
    });
  }

  return getPlanById(planId, user);
}

/**
 * Submit or Resubmit a single deliverable row
 */
export async function submitRow(planId, rowId, user) {
  const plan = await CalendarPlan.findById(planId);
  if (!plan) {
    const error = new Error('Calendar plan not found');
    error.statusCode = 404;
    throw error;
  }
  const piece = await ContentPiece.findOne({ _id: rowId, planId });
  if (!piece) {
    const error = new Error('Content piece row not found in this plan');
    error.statusCode = 404;
    throw error;
  }
  if (piece.rowStatus === 'approved') {
    const error = new Error('Approved rows cannot be resubmitted.');
    error.statusCode = 400;
    error.code = 'ROW_ALREADY_APPROVED';
    throw error;
  }

  // Auto-heal brief if empty
  if (!piece.brief || !String(piece.brief).trim()) {
    piece.brief =
      (piece.remarks && String(piece.remarks).trim()) ||
      (piece.contentLink && String(piece.contentLink).trim()) ||
      (piece.topic ? `Brief for ${piece.topic}` : 'Deliverable brief');
  }

  // Resubmit: the same fill-ins and the same creation rules as a plan submit.
  const defaultPoster = (await access.postersFor(plan)).defaultPoster;
  healRowForSubmit(piece, plan, defaultPoster?._id ? String(defaultPoster._id) : null);
  const filled = await fillEmptySteps(piece, plan.calendar || 'sm', {});
  if (filled) {
    piece.stagePlan = filled;
    piece.markModified('stagePlan');
  }
  // The plan's other rows are compared for duplicates only, in grid order.
  const others = plan.kind === 'individual' ? [] : await ContentPiece.find({ planId: plan._id, _id: { $ne: piece._id } }).select('postingDate createdAt topic contentType calendar').lean();
  const validation = await validatePlanAndRows({
    plan: plan.toObject(),
    rows: inGridOrder([...others.map((r) => ({ ...r, type: r.contentType, contextOnly: true })), { ...piece.toObject(), rowNumber: String(piece._id) }]),
    isSubmitting: true,
  });
  if (!validation.isValid) {
    throw submissionBlocked('Cannot resubmit row', validation);
  }

  const wasSentBack = piece.rowStatus === 'changes_requested';
  piece.rowStatus = 'submitted';
  piece.submittedById = user._id || user.userId;
  piece.reviewComment = null;
  piece.changeRequest = null;
  await piece.save();
  if (wasSentBack) await logRowHistory(piece._id, user, 'row.resubmitted', { planId: plan._id, topic: piece.topic });

  plan.submittedAt = new Date();
  plan.rejectionConcern = '';
  await plan.save();

  // Notify the lead of the plan's calendar (Phase 13: Marketing Growth Manager for Ads, Creative Manager otherwise)
  const creativeHeads = await decidersFor(calendarOf(plan), { plans: true });
  for (const ch of creativeHeads) {
    await createNotification({
      recipient: ch._id,
      type: 'plan_submitted',
      title: 'Deliverable Row Resubmitted for Review',
      message: `"${piece.topic}" in ${plan.title} (${plan.code}) was resubmitted by ${user.name || 'SM Manager'}.`,
      // H3: review mode on this row.
      link: planReviewLink(plan, String(piece._id)),
      metadata: { planId: plan._id, code: plan.code, rowId: piece._id },
    });
  }

  await logActivity({
    entityType: 'calendar_plan',
    entityId: plan._id,
    actor: user,
    action: 'calendar_plan.row_submitted',
    metadata: { rowId: piece._id, topic: piece.topic },
  });

  return getPlanById(plan._id, user);
}

/**
 * Submit Calendar Plan
 * Moves draft and changes_requested rows to 'submitted'
 * Notifies all Creative Managers
 */
/**
 * The fill-ins a row gets before submit or resubmit: the type spelled as in the list, a brief,
 * the calendar, automatic deadlines spread again from today (deadlines set by hand or read from a
 * file are never moved) and the calendar's default poster. Returns true when the row changed.
 */
function healRowForSubmit(row, plan, defaultPosterId) {
  let changed = false;
  const rawType = (row.type || row.contentType || '').trim();
  const norm = normalizeWorkType(rawType);

  if (norm && norm !== row.type) {
    row.type = norm;
    changed = true;
  }
  if (norm && norm !== row.contentType) {
    row.contentType = norm;
    changed = true;
  }

  if (rawType.toLowerCase() === 'reel a') {
    row.needsScript = true;
    row.needsShoot = true;
    changed = true;
  } else if (rawType.toLowerCase() === 'reel b') {
    row.needsScript = false;
    row.needsShoot = true;
    changed = true;
  } else if (rawType.toLowerCase() === 'reel c') {
    row.needsScript = false;
    row.needsShoot = false;
    changed = true;
  }
  // An Edit only reel stays Edit only, with or without a source video link (no longer required).

  if (!row.brief || !String(row.brief).trim()) {
    row.brief =
      (row.remarks && String(row.remarks).trim()) ||
      (row.contentLink && String(row.contentLink).trim()) ||
      (row.topic ? `Brief for ${row.topic}` : 'Deliverable brief');
    changed = true;
  }

  if (!row.calendar) {
    row.calendar = plan.calendar || 'sm';
    changed = true;
  }
  // Automatic deadlines that have passed since the row was saved are spread again from today
  // (never before today); deadlines set by hand are never moved. Individual plans keep their
  // planned dates as saved.
  const postingKey = dateKeyOf(row.postingDate);
  if (plan.kind !== 'individual' && postingKey && row.rowStatus !== 'approved' && !row.stagesGenerated && Array.isArray(row.stagePlan) && row.stagePlan.length) {
    const auto = autoDeadlineKeys(postingKey, rowPipeline(norm || rawType, row), todayKey());
    for (const st of row.stagePlan) {
      if (st.dueDateSource === 'manual' || !auto[st.stageKey]) continue;
      if (dateKeyOf(st.dueDate) !== auto[st.stageKey]) {
        st.dueDate = keyToStoredDate(auto[st.stageKey]);
        changed = true;
      }
    }
    if (changed) row.markModified('stagePlan');
  }

  const effectiveType = norm || rawType;
  if (
    plan.kind !== 'individual' &&
    isPostableWorkType(effectiveType) &&
    !row.postingOwnerId &&
    defaultPosterId &&
    mongoose.isValidObjectId(defaultPosterId)
  ) {
    row.postingOwnerId = defaultPosterId;
    changed = true;
  }

  return changed;
}

/**
 * A submit or resubmit stopped by the creation rules: one message, and every problem with its row
 * (rowId) and the grid cell it belongs to, so the grid can list them and go to each cell.
 */
function submissionBlocked(prefix, validation) {
  const error = new Error(`${prefix}: ${validation.errors.map((e) => e.message).join('; ')}`);
  error.statusCode = 400;
  error.code = 'PLAN_SUBMISSION_BLOCKED';
  error.validationErrors = validation.errors.map((e) => ({ ...e, rowId: /^[a-f0-9]{24}$/i.test(String(e.rowNumber)) ? String(e.rowNumber) : null, cell: cellFieldOfIssue(e.field) }));
  error.validationWarnings = validation.warnings;
  error.details = { problems: error.validationErrors.map(({ rowId, topic, field, cell, message }) => ({ rowId, topic, field, cell, message })) };
  return error;
}

const OWNER_FIELD_BY_STAGE = { Script: 'scriptOwner', Content: 'contentOwner', Shoot: 'shootOwner', Edit: 'editOwner', Design: 'designOwner', Post: 'postingOwner' };

/** The grid cell a validation field shows on (owner and deadline fields go to their step's cell). */
function cellFieldOfIssue(field) {
  if (!field) return 'row';
  if (field === 'postingOwnerId') return 'postingOwner';
  const m = /^stages\.([A-Za-z]+)\.(ownerId|dueDate)$/.exec(field);
  if (m) return m[2] === 'ownerId' ? OWNER_FIELD_BY_STAGE[m[1]] || 'row' : `deadline.${m[1]}`;
  return field;
}

export async function submitPlan(id, user) {
  const plan = await CalendarPlan.findById(id);
  if (!plan) {
    const error = new Error('Calendar plan not found');
    error.statusCode = 404;
    throw error;
  }

  // Auto-heal incomplete draft rows before validation
  // The calendar's first active poster. None: the Post step waits unowned ("needs an owner").
  const defaultPoster = (await access.postersFor(plan)).defaultPoster;
  const defaultPosterId = defaultPoster?._id ? String(defaultPoster._id) : null;

  const existingRows = await ContentPiece.find({ planId: plan._id });
  const fillCtx = {};
  for (const row of existingRows) {
    let changed = healRowForSubmit(row, plan, defaultPosterId);
    if (['draft', 'changes_requested'].includes(row.rowStatus) && !row.stagesGenerated) {
      const filled = await fillEmptySteps(row, plan.calendar || 'sm', fillCtx);
      if (filled) {
        row.stagePlan = filled;
        row.markModified('stagePlan');
        changed = true;
      }
    }
    if (changed) await row.save();
  }

  const rows = await ContentPiece.find({ planId: plan._id }).lean();
  if (!rows || rows.length === 0) {
    const error = new Error('Add at least one row');
    error.statusCode = 400;
    error.code = 'PLAN_EMPTY_ROWS';
    throw error;
  }
  // Only the rows this submit sends (drafts and rows sent back) are checked: rows already waiting
  // or approved are not checked again against today. An individual plan is checked whole (one row).
  const sending = plan.kind === 'individual' ? rows : rows.filter((r) => ['draft', 'changes_requested'].includes(r.rowStatus));
  const sendingIds = new Set(sending.map((r) => String(r._id)));
  const validation = sending.length
    ? await validatePlanAndRows({
        plan,
        // rowNumber = the row's id, so each problem leads back to its row and cell. In grid order:
        // the other rows (waiting, approved) are compared for duplicates only.
        rows: (plan.kind === 'individual' ? sending : inGridOrder(rows)).map((r) => ({ ...r, rowNumber: String(r._id), contextOnly: !sendingIds.has(String(r._id)) })),
        isSubmitting: true,
      })
    : { isValid: true, errors: [], warnings: [] };

  if (!validation.isValid) {
    throw submissionBlocked('Cannot submit plan', validation);
  }

  plan.submissionWarnings = validation.warnings || [];

  // Rows sent back and now resubmitted with the plan: each one is logged in its history.
  const resubmitting = await ContentPiece.find({ planId: plan._id, rowStatus: 'changes_requested' }).select('_id topic').lean();
  const updatedRows = await ContentPiece.updateMany(
    { planId: plan._id, rowStatus: { $in: ['draft', 'changes_requested'] } },
    { $set: { rowStatus: 'submitted', reviewComment: null, changeRequest: null, submittedById: user._id || user.userId } }
  );
  for (const row of resubmitting) {
    await logRowHistory(row._id, user, 'row.resubmitted', { planId: plan._id, topic: row.topic, withPlan: true });
  }

  plan.submittedAt = new Date();
  plan.rejectionConcern = '';
  await plan.save();

  // One combined notification to the lead of the plan's calendar (Phase 13), opening review mode
  // on the plan's first waiting row (H3).
  const firstWaiting = await ContentPiece.findOne({ planId: plan._id, rowStatus: 'submitted' }).sort({ postingDate: 1, createdAt: 1 }).select('_id').lean();
  const creativeHeads = await decidersFor(calendarOf(plan), { plans: true });
  for (const ch of creativeHeads) {
    await createNotification({
      recipient: ch._id,
      type: 'plan_submitted',
      title: 'Calendar Plan Submitted for Review',
      message: `${plan.title} (${plan.code}) submitted by ${user.name || 'SM Manager'}.`,
      link: planReviewLink(plan, firstWaiting ? String(firstWaiting._id) : undefined),
      metadata: { planId: plan._id, code: plan.code },
    });
  }

  await logActivity({
    entityType: 'calendar_plan',
    entityId: plan._id,
    actor: user,
    action: 'calendar_plan.submitted',
    metadata: {
      code: plan.code,
      title: plan.title,
      submittedRowsCount: updatedRows.modifiedCount,
    },
  });

  return getPlanById(plan._id, user);
}

/**
 * Resolve fallback department for a stage or workType
 */
async function getDepartmentForStage(stageKey, workType) {
  let deptCode = 'design';
  if (stageKey === 'Content' || stageKey === 'Script') deptCode = 'seo_content';
  else if (stageKey === 'Shoot' || stageKey === 'Edit') deptCode = 'video_production';
  else if (stageKey === 'Post') deptCode = 'social_media';
  else if (WORK_TYPE_DEPARTMENT_MAP[workType]) deptCode = WORK_TYPE_DEPARTMENT_MAP[workType];

  let dept = await Department.findOne({ code: deptCode });
  if (!dept) {
    dept = await Department.findOne();
  }
  return dept?._id;
}

/** Steps could not be created for a row; nothing of it was kept. */
export class StepsNotCreatedError extends Error {
  constructor(topic, reason) {
    super(`The work steps for "${topic}" could not be created: ${reason}`);
    this.code = 'STEPS_NOT_CREATED';
    this.statusCode = 500;
    this.topic = topic;
    this.reason = reason;
  }
}

/**
 * Everything a row's steps need, worked out without writing anything: one WorkItem document per
 * stage and the notification for the first step's owner. Throws StepsNotCreatedError when a
 * step cannot be created (for example no department exists to put it in).
 */
export async function prepareStagesForRow(piece) {
  const pipelineInfo = getPipelineForContent({
    contentType: piece.contentType,
    needsScript: piece.needsScript,
    needsShoot: piece.needsShoot,
    needsContent: piece.needsContent,
    customStages: piece.customStages,
  });
  const stages = pipelineInfo.stages;
  if (!stages || !stages.length) throw new StepsNotCreatedError(piece.topic, 'its content type has no workflow steps.');

  // The row's own calendar; older rows without one take their plan's (the generator used to read
  // an undefined `plan` here).
  let calendar = piece.calendar;
  if (!calendar && piece.planId) {
    calendar = (await CalendarPlan.findById(piece.planId).select('calendar').lean())?.calendar;
  }
  calendar = calendar || 'sm';

  const defaultDeptId = await getDepartmentForStage('Design', piece.contentType);
  const now = new Date();
  const stagePlanMap = new Map();
  if (Array.isArray(piece.stagePlan)) {
    for (const sp of piece.stagePlan) {
      if (sp && sp.stageKey) stagePlanMap.set(sp.stageKey, sp);
    }
  }

  // Steps with no planned deadline get the planner's automatic deadlines (the same function the
  // grid uses: usual offsets, never before today IST, every step on the publish day when fewer
  // than 2 days are left).
  const postingKey = dateToIstDateKey(piece.postingDate);
  const autoKeys = postingKey ? autoDeadlineKeys(postingKey, pipelineInfo, todayKey(now)) : {};

  const docs = [];
  let notification = null;
  for (let idx = 0; idx < stages.length; idx++) {
    const stageKey = stages[idx];
    const stageOrder = idx + 1;
    const isFirstStage = stageOrder === 1;
    const plannedStage = stagePlanMap.get(stageKey);

    // The row's planned deadline exactly as saved (manual or automatic; never recalculated here,
    // even when it is now in the past). Only a step with no planned deadline uses autoKeys.
    const plannedKey = dateToIstDateKey(plannedStage?.dueDate);
    const dueKey = plannedKey || autoKeys[stageKey] || null;
    const dueDate = dueKey ? istDateKeyToDate(dueKey) : null;
    if (!dueDate || Number.isNaN(new Date(dueDate).getTime())) {
      throw new StepsNotCreatedError(piece.topic, `the ${stageKey} step has no valid deadline.`);
    }

    // The one owner rule: a planned owner who can no longer own this step (suspended, or no longer
    // a poster on this calendar) is dropped; the step waits unowned and "needs an owner" is sent.
    let assignedOwnerId = plannedStage?.ownerId || (stageKey === 'Post' ? piece.postingOwnerId : null) || null;
    if (assignedOwnerId) {
      const planned = await Person.findById(assignedOwnerId).select('name role status jobRole calendarScope').lean();
      if (await ownerProblem(planned, { stageKey, calendar })) assignedOwnerId = null;
    }
    const departmentId = (await getDepartmentForStage(stageKey, piece.contentType)) || defaultDeptId;
    if (!departmentId) {
      throw new StepsNotCreatedError(piece.topic, `no department is set up for the ${stageKey} step. An admin needs to add the departments first.`);
    }

    docs.push({
      title: `${piece.topic} - ${stageKey}`,
      workType: piece.contentType,
      departmentId,
      ownerId: assignedOwnerId,
      deadline: dueDate,
      dueDate,
      estimatedEffortHrs: DEFAULT_STAGE_HOURS[stageKey] || 4,
      status: 'Not Started',
      priority: piece.priority || 'Normal',
      calendarPlanId: piece.planId,
      calendar,
      contentPieceId: piece._id,
      stageKey,
      stageOrder,
      reviewRequired: REVIEW_STAGES.includes(stageKey),
      isLocked: !isFirstStage,
      unlockedAt: isFirstStage ? now : null,
      isSkipped: false,
      deliverableUrl: piece.contentLink || '',
      assignedAt: assignedOwnerId ? now : null,
      ownerSource: plannedStage?.ownerSource || 'suggested',
      dueDateSource: plannedStage?.dueDateSource || 'auto',
    });
    if (isFirstStage && assignedOwnerId) {
      notification = {
        recipient: assignedOwnerId,
        type: 'stage_unlocked',
        title: 'Work Ready to Start',
        message: `Your stage ${stageKey} for "${piece.topic}" is unlocked and ready to start. Due date: ${formatDayKey(dateKeyOf(dueDate))}.`,
        stageIndex: docs.length - 1,
      };
    }
  }
  // Validate every step before any is written.
  for (const doc of docs) {
    const err = new WorkItem(doc).validateSync();
    if (err) throw new StepsNotCreatedError(piece.topic, Object.values(err.errors || {}).map((e) => e.message).join('; ') || err.message);
  }
  return { docs, notification };
}

/** Remove the steps generated for a row and mark it as having none (used to undo a failed approval). */
export async function removeGeneratedStages(pieceId) {
  await WorkItem.deleteMany({ contentPieceId: pieceId });
  await ContentPiece.updateOne({ _id: pieceId }, { $set: { stagesGenerated: false } });
}

// ---------------------------------------------------------------------------------------------
// One step creator per row at a time (bug: duplicate workflow steps, Jan 2027).
// Every path that writes a row's steps (approval, the repair when a plan opens, the repair script,
// a workflow change of an approved row) first claims the row with one atomic update of
// `stageRepairClaimedAt`. The claim's time is its token: it is renewed before every step write
// (so a slow but running creation keeps it) and released only by its holder. A claim left by a
// crash expires after `ttlMs`; the next repair takes the row over and adds only the missing steps.
// ---------------------------------------------------------------------------------------------
export const stageClaimSettings = { ttlMs: 5 * 60 * 1000, waitMs: 5000, pollMs: 100 };

/** Another call is creating this row's steps right now (or took the row over). Nothing is reported as done. */
export class StepsInProgressError extends Error {
  constructor(topic) {
    super(`The work steps for "${topic}" are still being created. Try again in a moment.`);
    this.code = 'STEPS_IN_PROGRESS';
    this.statusCode = 409;
    this.topic = topic;
  }
}

/** Claim a row's steps. Returns the claim ({ rowId, at }) or null while another call holds an unexpired one. */
export async function claimRowSteps(rowId) {
  const now = new Date();
  const res = await ContentPiece.updateOne(
    { _id: rowId, $or: [{ stageRepairClaimedAt: null }, { stageRepairClaimedAt: { $lt: new Date(now.getTime() - stageClaimSettings.ttlMs) } }] },
    { $set: { stageRepairClaimedAt: now } }
  );
  return res.matchedCount ? { rowId, at: now } : null;
}

/** Push the claim's expiry forward. False when the claim is no longer this call's (it expired and was taken). */
async function renewRowClaim(claim) {
  const now = new Date();
  const res = await ContentPiece.updateOne({ _id: claim.rowId, stageRepairClaimedAt: claim.at }, { $set: { stageRepairClaimedAt: now } });
  if (!res.matchedCount) return false;
  claim.at = now;
  return true;
}

/** Release the claim (only if it is still this call's). */
export async function releaseRowSteps(claim) {
  if (!claim) return;
  await ContentPiece.updateOne({ _id: claim.rowId, stageRepairClaimedAt: claim.at }, { $set: { stageRepairClaimedAt: null } }).catch(() => {});
}

export async function waitForRowClaim(rowId) {
  const until = Date.now() + stageClaimSettings.waitMs;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, stageClaimSettings.pollMs));
    const claim = await claimRowSteps(rowId);
    if (claim) return claim;
  }
  return null;
}

const isDuplicateStepError = (err) => err?.code === 11000;

/**
 * Create the steps a row is missing, under a claim this call holds. Re-reads the row and its steps
 * (never trusts a flag loaded earlier); a row marked done gets nothing; a row with some steps (a
 * crash part way) gets only the missing stages. Removes only the step ids it created itself.
 * Returns { created, notification (the first step's notice, only if this call created that step), row }.
 */
async function createMissingStages(rowId, claim) {
  const row = await ContentPiece.findById(rowId);
  if (!row || row.stagesGenerated) return { created: [], notification: null, row };
  const { docs, notification } = await prepareStagesForRow(row);
  const have = new Set((await WorkItem.find({ contentPieceId: rowId }).select('stageKey').lean()).map((w) => w.stageKey));
  const created = [];
  try {
    for (const doc of docs) {
      if (have.has(doc.stageKey)) continue;
      if (!(await renewRowClaim(claim))) throw new StepsInProgressError(row.topic);
      created.push(await WorkItem.create(doc));
    }
    // Done: only while the claim is still ours.
    const done = await ContentPiece.updateOne({ _id: rowId, stageRepairClaimedAt: claim.at }, { $set: { stagesGenerated: true } });
    if (!done.matchedCount) throw new StepsInProgressError(row.topic);
  } catch (err) {
    if (err instanceof StepsInProgressError) {
      // Another call took the row over (this claim expired): the steps written stay; it adds only the rest.
      throw err;
    }
    await WorkItem.deleteMany({ _id: { $in: created.map((w) => w._id) } }).catch(() => {});
    // The one-step-per-stage index refused a write: another call wrote that step. Nothing of ours is kept.
    if (isDuplicateStepError(err)) throw new StepsInProgressError(row.topic);
    if (err instanceof StepsNotCreatedError) throw err;
    throw new StepsNotCreatedError(row.topic, err.message || 'saving a step failed.');
  }
  const firstKey = notification ? docs[notification.stageIndex].stageKey : null;
  const firstCreated = firstKey ? created.find((w) => w.stageKey === firstKey) : null;
  return { created, notification: firstCreated ? { ...notification, workItem: firstCreated } : null, row };
}

/**
 * Auto-generate WorkItem stages for an approved row. Stage 1 is unlocked, stages 2+ are locked.
 * Safe to repeat: one call at a time per row (see the claim above); a call that finds the steps
 * already made creates nothing and returns []. All or nothing per call: if creating a step fails,
 * the steps this call created are removed and the error is thrown.
 * `piece`: the row or its id (it is always re-read after the claim).
 * `pendingNotifications`: when given, the first step's notification is added to it instead of
 * being sent (the caller sends it once the whole decision has succeeded).
 * `claim`: a claim the caller already holds; the caller releases it (otherwise this call claims and releases).
 * `wait`: while another call holds the row, wait up to `stageClaimSettings.waitMs` for it to finish;
 * if it has not, StepsInProgressError (never a success while steps are half written).
 * Returns the steps this call created.
 */
export async function generateStagesForApprovedRow(piece, user, { pendingNotifications = null, claim = null, wait = true } = {}) {
  const rowId = piece?._id || piece;
  const own = !claim;
  if (own) {
    claim = (await claimRowSteps(rowId)) || (wait ? await waitForRowClaim(rowId) : null);
    if (!claim) {
      // Still held after waiting: finished meanwhile → the existing steps stand (nothing created
      // here); otherwise say so plainly instead of reporting a half-written set as done.
      const latest = await ContentPiece.findById(rowId).select('topic stagesGenerated').lean();
      if (latest?.stagesGenerated) return [];
      throw new StepsInProgressError(latest?.topic || piece?.topic || 'this row');
    }
  }
  let result;
  try {
    result = await createMissingStages(rowId, claim);
  } finally {
    if (own) await releaseRowSteps(claim);
  }
  const { created: createdStages, notification } = result;
  piece = result.row || piece;

  // Notice and recommendations: only for steps this call created (a call that found the steps
  // already made creates nothing and tells nobody).
  if (notification) {
    const workItem = notification.workItem;
    const payload = {
      recipient: notification.recipient,
      type: notification.type,
      title: notification.title,
      message: notification.message,
      link: `/my-work?id=${workItem._id}`,
      metadata: { workItemId: workItem._id, contentPieceId: piece._id },
    };
    if (pendingNotifications) pendingNotifications.push(payload);
    else await createNotification(payload);
  }

  // For unassigned stages, attempt recommendation
  for (const stageItem of createdStages) {
    if (!stageItem.ownerId) {
      try {
        const rec = await recommendAssignee(
          {
            workType: piece.contentType,
            stageKey: stageItem.stageKey,
            deadline: stageItem.dueDate,
            workItemId: stageItem._id,
          },
          user
        );
        // Over-limit picks are still recommended (the warning shows where it is used).
        if (rec && rec.recommendedPerson) {
          stageItem.recommendedOwnerId = rec.recommendedPerson._id;
          await stageItem.save();
        }
      } catch {
        // Non-blocking recommendation computation
      }
    }
  }

  return createdStages;
}

/**
 * Creative Manager Review
 * Actions: approve_all | approve_selected | request_changes | reject
 */
/**
 * Approved rows whose steps were never completed: none at all, or only some because a creation
 * was interrupted (its claim was left behind). `planId` limits it to one plan. With `dryRun` it only lists them; otherwise each row is claimed
 * (the same claim as every other step creator, so a repair never races an approval or another
 * repair) and only its missing stages are created. A row another call is working on is skipped,
 * not waited for (the plan page that triggered the repair must open quickly).
 * Returns { found, repaired, failed, rows }.
 */
export async function repairMissingStages({ planId = null, actor = null, dryRun = false } = {}) {
  const query = { rowStatus: 'approved', stagesGenerated: { $ne: true } };
  if (planId) query.planId = planId;
  const candidates = await ContentPiece.find(query).select('_id topic planId calendar stageRepairClaimedAt').lean();
  // A row with some steps is repaired only when a creation was interrupted (its claim was left
  // behind, as a crash under the claim leaves it). Rows with steps and no claim (older data) are
  // left exactly as they are.
  const missing = [];
  for (const row of candidates) {
    if (row.stageRepairClaimedAt || !(await WorkItem.exists({ contentPieceId: row._id }))) missing.push(row);
  }
  const out = { found: missing.length, repaired: 0, failed: [], rows: missing.map((r) => ({ rowId: String(r._id), planId: String(r.planId), topic: r.topic, calendar: r.calendar || 'sm' })) };
  if (dryRun) return out;
  for (const row of missing) {
    const claim = await claimRowSteps(row._id);
    if (!claim) continue; // another call is creating this row's steps
    try {
      // Re-checked under the claim: still approved (an approval rolled back meanwhile is left alone).
      const latest = await ContentPiece.findById(row._id).select('rowStatus stagesGenerated').lean();
      if (latest?.rowStatus !== 'approved' || latest.stagesGenerated) continue;
      const created = await generateStagesForApprovedRow(row._id, actor, { claim });
      if (created.length) out.repaired += 1;
    } catch (err) {
      // Reported, not thrown: the plan page that triggered the repair still opens.
      if (!(err instanceof StepsInProgressError)) out.failed.push({ rowId: String(row._id), topic: row.topic, reason: err.reason || err.message });
    } finally {
      await releaseRowSteps(claim);
    }
  }
  return out;
}

/** Test hooks for reviewPlan (no-op in the app): `afterRead` runs between the reads and the writes. */
export const planReviewHooks = { afterRead: null };

export async function reviewPlan(id, reviewData, user) {
  const userRole = normalizeRole(user.role);
  // Phase 12b: plan rows are reviewed by the leads (creative_lead, growth_lead), with admin as a backup.
  // Phase 13 splits the leads by calendar.
  if (!hasPermission(user, 'calendar.approve')) {
    const error = new Error('Plan rows can be reviewed only by a Creative Manager, a Marketing Growth Manager or an Admin.');
    error.statusCode = 403;
    error.code = 'FORBIDDEN_APPROVAL';
    throw error;
  }

  const plan = await CalendarPlan.findById(id);
  // Phase 13: the lead of the plan's calendar (Marketing Growth Manager for Ads) or admin.
  // Fixed rule: nobody approves or sends back their own plan (403 SELF_DECISION).
  if (plan) await assertDecidesOn(user, calendarOf(plan), { roleCode: 'FORBIDDEN_APPROVAL', permission: 'calendar.approve', ownerId: plan.createdById });
  if (!plan) {
    const error = new Error('Calendar plan not found');
    error.statusCode = 404;
    throw error;
  }

  let { action, approvedRowIds = [], selectedRowIds = [], changes = [], comments = {} } = reviewData;
  if (action === 'reject') {
    // Phase 13: retired. The whole-plan send-back is request_changes_all.
    const error = new Error('"reject" is retired. Use request_changes_all with a message.');
    error.statusCode = 400;
    error.code = 'ACTION_RETIRED';
    throw error;
  }
  if (!['approve_all', 'approve_selected', 'request_changes', 'request_changes_all'].includes(action)) {
    const error = new Error('Unknown review action.');
    error.statusCode = 400;
    error.code = 'INVALID_ACTION';
    throw error;
  }
  if ((!approvedRowIds || approvedRowIds.length === 0) && Array.isArray(selectedRowIds) && selectedRowIds.length > 0) {
    approvedRowIds = selectedRowIds;
  }
  if ((!changes || changes.length === 0) && comments && Object.keys(comments).length > 0) {
    changes = Object.entries(comments).map(([rowId, comment]) => ({ rowId, comment }));
  }
  const me = String(user._id || user.userId || user.id || '');
  const fail = (statusCode, code, message, details) => Object.assign(new Error(message), { statusCode, code, ...(details ? { details } : {}) });
  const DECIDED = ['approved', 'changes_requested'];

  /**
   * Fixed rule: nobody decides on rows they added or submitted (an approver who also plans may
   * add rows to someone else's plan; another approver decides those).
   */
  const assertNotOwnRows = (rows) => {
    const own = rows.filter((r) => String(r.createdById || '') === me || String(r.submittedById || '') === me);
    if (own.length) {
      throw fail(403, 'SELF_DECISION', `You added or submitted ${own.length === 1 ? `"${own[0].topic}"` : `${own.length} of these rows`}. Another approver decides ${own.length === 1 ? 'it' : 'them'}.`);
    }
  };

  // 1. Read and check every row (nothing is written until all checks pass).
  //    `targets`: rows to decide, each with the fields its decision sets. `lost`: rows already
  //    decided by someone else before this request read them.
  const targets = [];
  const lost = [];
  if (action === 'approve_all') {
    const rows = await ContentPiece.find({ planId: plan._id, rowStatus: 'submitted' });
    if (!rows.length) throw fail(409, 'NOTHING_WAITING', 'No row of this plan is waiting for review.');
    assertNotOwnRows(rows);
    for (const row of rows) targets.push({ row, kind: 'approved', set: { rowStatus: 'approved', reviewComment: null, changeRequest: null } });
  } else if (action === 'approve_selected') {
    if (!Array.isArray(approvedRowIds) || approvedRowIds.length === 0) {
      const error = new Error('approvedRowIds array is required for approve_selected action');
      error.statusCode = 400;
      throw error;
    }
    const rows = await ContentPiece.find({ _id: { $in: approvedRowIds }, planId: plan._id });
    if (!rows.length) throw fail(409, 'NOTHING_WAITING', 'None of these rows is waiting for review.');
    assertNotOwnRows(rows);
    const draft = rows.find((r) => r.rowStatus !== 'submitted' && !DECIDED.includes(r.rowStatus));
    if (draft) throw fail(409, 'ROW_NOT_SUBMITTED', `"${draft.topic}" is not waiting for review.`);
    for (const row of rows) {
      if (DECIDED.includes(row.rowStatus)) lost.push(row);
      else targets.push({ row, kind: 'approved', set: { rowStatus: 'approved', reviewComment: null, changeRequest: null } });
    }
  } else if (action === 'request_changes') {
    if (!Array.isArray(changes) || changes.length === 0) {
      const error = new Error('changes array with rowId and comment is required');
      error.statusCode = 400;
      throw error;
    }
    const picked = [];
    for (const ch of changes) {
      const message = String(ch.comment || ch.message || '').trim();
      if (!message) {
        const error = new Error('Write what should change.');
        error.statusCode = 400;
        error.code = 'MESSAGE_REQUIRED';
        throw error;
      }
      const row = await ContentPiece.findOne({ _id: ch.rowId, planId: plan._id });
      if (!row) continue;
      if (row.rowStatus !== 'submitted' && !DECIDED.includes(row.rowStatus)) {
        const error = new Error(`"${row.topic}" is not waiting for review, so changes cannot be requested on it.`);
        error.statusCode = 409;
        error.code = 'ROW_NOT_SUBMITTED';
        throw error;
      }
      picked.push({ row, message, suggestions: row.rowStatus === 'submitted' ? normalizeSuggestions(row.toObject(), plan, ch.suggestions) : null });
    }
    if (!picked.length) throw fail(409, 'NOTHING_WAITING', 'None of these rows is waiting for review.');
    assertNotOwnRows(picked.map((x) => x.row));
    for (const { row, message, suggestions } of picked) {
      if (DECIDED.includes(row.rowStatus)) lost.push(row);
      else targets.push({ row, kind: 'changes_requested', message, suggestions, before: suggestions ? currentRowValues(row) : null, set: { rowStatus: 'changes_requested', reviewComment: message, changeRequest: buildChangeRequest(message, suggestions, user) } });
    }
  } else if (action === 'request_changes_all') {
    // Every submitted row goes back with one message; approved (and draft) rows are untouched.
    const message = String(reviewData.message || '').trim();
    if (!message) {
      const error = new Error('Write what should change in this plan.');
      error.statusCode = 400;
      error.code = 'MESSAGE_REQUIRED';
      throw error;
    }
    const rows = await ContentPiece.find({ planId: plan._id, rowStatus: 'submitted' });
    if (!rows.length) throw fail(409, 'NOTHING_WAITING', 'No row of this plan is waiting for review.');
    assertNotOwnRows(rows);
    for (const row of rows) targets.push({ row, kind: 'changes_requested', message, withPlan: true, set: { rowStatus: 'changes_requested', reviewComment: message, changeRequest: buildChangeRequest(message, null, user) } });
  }

  // Steps are created for every approved row. Check they can be (departments, deadlines, a valid
  // step) before anything is written, so a setup problem approves nothing.
  for (const t of targets) {
    if (t.kind !== 'approved') continue;
    try {
      await prepareStagesForRow(t.row);
    } catch (err) {
      if (!(err instanceof StepsNotCreatedError)) throw err;
      throw fail(500, 'STEPS_NOT_CREATED', `Nothing was approved. ${err.message}`, { topic: err.topic, reason: err.reason });
    }
  }

  // Test hook (no-op in the app): lets a test pause a request between its read and its writes.
  if (planReviewHooks.afterRead) await planReviewHooks.afterRead({ planId: String(plan._id), action, rowIds: targets.map((t) => String(t.row._id)) });

  // 2. Claim every row (only while it is still waiting). The first decision on a row wins; rows
  //    another approver decided meanwhile are reported, never half-processed.
  const won = [];
  for (const t of targets) {
    const res = await ContentPiece.updateOne({ _id: t.row._id, rowStatus: 'submitted' }, { $set: t.set });
    if (res.matchedCount) won.push(t);
    else lost.push(t.row);
  }
  const alreadyDecided = lost.map((r) => ({ rowId: String(r._id), topic: r.topic }));
  if (!won.length) {
    throw fail(409, 'ROW_ALREADY_DECIDED', alreadyDecided.length === 1 ? `"${alreadyDecided[0].topic}" was already decided by someone else.` : 'These rows were already decided by someone else.', { alreadyDecided });
  }

  // 3. Steps for the approved rows this request won. All or nothing: if any row's steps cannot be
  //    created, every row of this request goes back to waiting for review and its steps are
  //    removed, so a failed approval never leaves "approved" rows without work.
  const approvedWon = won.filter((t) => t.kind === 'approved');
  const pendingNotifications = [];
  const generated = [];
  // Rows whose steps another call (the repair when a plan opens) was already creating: that call
  // finishes them; this decision neither duplicates nor undoes them.
  const elsewhere = new Set();
  try {
    for (const t of approvedWon) {
      let created;
      try {
        created = await generateStagesForApprovedRow(t.row._id, user, { pendingNotifications });
      } catch (err) {
        if (!(err instanceof StepsInProgressError)) throw err;
        elsewhere.add(String(t.row._id));
        continue;
      }
      // Only steps this request created are ever undone (a row that already had steps keeps them).
      if (created.length) generated.push({ t, ids: created.map((w) => w._id) });
    }
  } catch (err) {
    // Back to waiting first (so no repair picks the rows up), then only the step ids this request
    // created are removed.
    for (const t of approvedWon) {
      if (elsewhere.has(String(t.row._id))) continue;
      await ContentPiece.updateOne(
        { _id: t.row._id, rowStatus: 'approved' },
        { $set: { rowStatus: 'submitted', reviewComment: t.row.reviewComment ?? null, changeRequest: t.row.changeRequest ?? null } }
      );
    }
    for (const g of generated) {
      await WorkItem.deleteMany({ _id: { $in: g.ids } }).catch(() => {});
      await ContentPiece.updateOne({ _id: g.t.row._id }, { $set: { stagesGenerated: false } }).catch(() => {});
    }
    const reason = err instanceof StepsNotCreatedError ? err.message : `The work steps could not be created: ${err.message}`;
    throw fail(500, 'STEPS_NOT_CREATED', `Nothing was approved. ${reason} The rows are still waiting for review.`, {
      topic: err.topic || null,
      reason: err.reason || err.message,
    });
  }

  // 4. Follow-ups for the rows this request won, only.
  const rowsToApprove = [];
  const changesRequestedRows = [];
  for (const t of won) {
    const saved = await ContentPiece.findById(t.row._id);
    if (t.kind === 'approved') {
      rowsToApprove.push(saved);
      await logRowHistory(t.row._id, user, 'row.approved', { planId: plan._id, topic: t.row.topic });
    } else {
      changesRequestedRows.push(saved);
      await logRowHistory(t.row._id, user, 'row.changes_requested', t.withPlan
        ? { planId: plan._id, topic: t.row.topic, message: t.message, withPlan: true }
        : { planId: plan._id, topic: t.row.topic, message: t.message, suggestions: t.suggestions, before: t.before });
    }
  }

  // The first-step owners hear about their work only now that the whole decision has succeeded.
  for (const payload of pendingNotifications) await createNotification(payload);

  // The plan's approval timestamp: set when its last submitted row is decided and it has
  // approved rows.
  const stillWaiting = await ContentPiece.countDocuments({ planId: plan._id, rowStatus: 'submitted' });
  if (!stillWaiting && (rowsToApprove.length || (await ContentPiece.exists({ planId: plan._id, rowStatus: 'approved' })))) {
    plan.approvedById = user._id || user.userId;
    plan.approvedAt = new Date();
    await plan.save();
  }

  // Notify the SM Manager who created the plan (each change request is one notification).
  const sendsBack = action === 'request_changes' || action === 'request_changes_all';
  if (plan.createdById && (rowsToApprove.length > 0 || changesRequestedRows.length > 0)) {
    let notifTitle = 'Calendar Plan Approved';
    let notifMsg = `Your calendar plan ${plan.title} (${plan.code}) was approved.`;
    const by = user.name || 'The lead';

    if (action === 'request_changes_all') {
      notifTitle = 'Changes Requested on Calendar Plan';
      notifMsg = `${by} sent ${changesRequestedRows.length} row(s) of ${plan.title} back: ${String(reviewData.message).trim()}`;
    } else if (action === 'request_changes') {
      notifTitle = 'Changes Requested on Calendar Plan';
      notifMsg =
        changesRequestedRows.length === 1
          ? `${by} requested changes on "${changesRequestedRows[0].topic}" in ${plan.title}: ${changesRequestedRows[0].reviewComment}`
          : `${by} requested changes on ${changesRequestedRows.length} row(s) in ${plan.title}.`;
    } else if (action === 'approve_selected' || lost.length) {
      notifTitle = 'Calendar Plan Partially Approved';
      notifMsg = `${rowsToApprove.length} row(s) approved in ${plan.title}.`;
    }

    await createNotification({
      recipient: plan.createdById,
      type: sendsBack ? 'plan_changes_requested' : 'plan_approved',
      title: notifTitle,
      message: notifMsg,
      // H4: the SM Manager opens the sent-back row in the grid (monthly) or the plan (individual).
      link: planOwnerLink(plan, sendsBack && changesRequestedRows.length === 1 ? String(changesRequestedRows[0]._id) : undefined),
      metadata: { planId: plan._id, action, rowIds: (sendsBack ? changesRequestedRows : rowsToApprove).map((r) => r._id) },
    });
  }

  await logActivity({
    entityType: 'calendar_plan',
    entityId: plan._id,
    actor: user,
    action: `calendar_plan.${action}`,
    metadata: {
      code: plan.code,
      approvedCount: rowsToApprove.length,
      changesCount: changesRequestedRows.length,
      alreadyDecidedCount: lost.length,
    },
  });

  // What happened, for the screen: "2 approved, 1 already decided".
  const parts = [];
  if (rowsToApprove.length) parts.push(`${rowsToApprove.length} approved`);
  if (changesRequestedRows.length) parts.push(`${changesRequestedRows.length} sent back`);
  if (lost.length) parts.push(`${lost.length} already decided`);
  const result = await getPlanById(plan._id, user);
  return Object.assign(result, {
    decision: {
      approved: rowsToApprove.map((r) => String(r._id)),
      changesRequested: changesRequestedRows.map((r) => String(r._id)),
      alreadyDecided,
      summary: parts.join(', '),
    },
  });
}


/**
 * Delete a Draft calendar plan that has no approved rows
 */
/** A step that has not started: never moved on from Not Started, no start time, no submission. */
const UNSTARTED_STEP = { status: 'Not Started', startedAt: null };

/**
 * The steps generated for a plan's rows, and how many of them have started (Phase 6).
 * A step has started once it left Not Started, has a start time, or has any submission.
 */
export async function planWorkState(pieceIds) {
  if (!pieceIds.length) return { ids: [], started: 0 };
  const steps = await WorkItem.find({ contentPieceId: { $in: pieceIds } }).select('_id status startedAt').lean();
  const ids = steps.map((s) => s._id);
  let started = steps.filter((s) => s.status !== 'Not Started' || s.startedAt).length;
  if (!started && ids.length) {
    const { Submission } = await import('../submissions/model.js');
    started = await Submission.countDocuments({ workItemId: { $in: ids } });
  }
  return { ids, started };
}

export async function deletePlan(id, user) {
  assertPlanEditor(user, 'Only the SM Manager deletes calendar plans.');

  const plan = await CalendarPlan.findById(id);
  if (!plan) {
    const error = new Error('Calendar plan not found');
    error.statusCode = 404;
    throw error;
  }

  const rows = await ContentPiece.find({ planId: plan._id }).select('_id topic postingDate rowStatus').lean();
  const pieceIds = rows.map((r) => r._id);
  const work = await planWorkState(pieceIds);
  if (work.started > 0) {
    const error = new Error('This plan has work that has already started, so it cannot be deleted.');
    error.statusCode = 409;
    error.code = 'PLAN_HAS_STARTED_WORK';
    throw error;
  }
  // Approved posts leave the plan only by an approved delete request, one post at a time.
  const approvedCount = rows.filter((r) => r.rowStatus === 'approved').length;
  if (approvedCount > 0) {
    const error = new Error(`This plan has ${approvedCount} approved ${approvedCount === 1 ? 'post' : 'posts'}. Ask the approver to delete ${approvedCount === 1 ? 'it' : 'them'} first (Delete row sends a request), then delete the plan.`);
    error.statusCode = 409;
    error.code = 'PLAN_HAS_APPROVED_ROWS';
    throw error;
  }

  // Nothing has started: remove the plan's unstarted steps, then its rows, then the plan.
  // Only steps still unstarted are matched, so a step that starts meanwhile is never removed.
  const removedSteps = work.ids.length
    ? (await WorkItem.deleteMany({ _id: { $in: work.ids }, ...UNSTARTED_STEP })).deletedCount
    : 0;
  await ContentPiece.deleteMany({ planId: plan._id });
  await CalendarPlan.findByIdAndDelete(plan._id);

  await logActivity({
    entityType: 'calendar_plan',
    entityId: plan._id.toString(),
    actor: user,
    action: 'calendar_plan.deleted',
    metadata: {
      code: plan.code,
      title: plan.title,
      deletedRowsCount: rows.length,
      deletedWorkItemsCount: removedSteps,
    },
  });


  return { _id: plan._id, code: plan.code, title: plan.title };
}

/**
 * One-time repair utility for plans with inconsistent stored/derived states
 */
export async function repairInconsistentPlanStatuses() {
  const plans = await CalendarPlan.find({});
  const repairedPlans = [];

  for (const plan of plans) {
    const rows = await ContentPiece.find({ planId: plan._id }).lean();
    let modified = false;
    const changes = [];

    // Plans with 0 rows must never be submitted or approved
    if (rows.length === 0) {
      if (plan.submittedAt) {
        changes.push(`cleared submittedAt (${plan.submittedAt.toISOString ? plan.submittedAt.toISOString() : plan.submittedAt})`);
        plan.submittedAt = null;
        modified = true;
      }
      if (plan.approvedAt) {
        changes.push(`cleared approvedAt (${plan.approvedAt.toISOString ? plan.approvedAt.toISOString() : plan.approvedAt})`);
        plan.approvedAt = null;
        modified = true;
      }
      if (plan.approvedById) {
        changes.push(`cleared approvedById (${plan.approvedById})`);
        plan.approvedById = null;
        modified = true;
      }
      if (plan.rejectionConcern) {
        changes.push('cleared rejectionConcern');
        plan.rejectionConcern = '';
        modified = true;
      }
    } else {
      const derivedStatus = derivePlanStatus(rows, plan.submittedAt);
      if (derivedStatus === 'Draft' && (plan.submittedAt || plan.approvedAt)) {
        if (plan.submittedAt) {
          changes.push('cleared submittedAt');
          plan.submittedAt = null;
          modified = true;
        }
        if (plan.approvedAt) {
          changes.push('cleared approvedAt');
          plan.approvedAt = null;
          modified = true;
        }
        if (plan.approvedById) {
          changes.push('cleared approvedById');
          plan.approvedById = null;
          modified = true;
        }
      }
    }

    if (modified) {
      await plan.save();
      console.log(`[repairInconsistentPlanStatuses] Repaired plan ${plan.code} (${plan.title}): ${changes.join(', ')}`);
      repairedPlans.push({
        _id: plan._id,
        code: plan.code,
        title: plan.title,
        changes,
      });
    }
  }

  return { repairedCount: repairedPlans.length, repairedPlans };
}


/**
 * Move a calendar plan (and its content pieces & work items) to a different calendar.
 * If Draft or Changes requested: SM Manager, Admin, or creator can move.
 * If Approved: strictly SM Manager and Admin only (logged and notified).
 */
/**
 * Move a plan to another calendar (SM Manager only). A plan with approved rows moves only by a
 * request with a reason (`reason`), decided by its current calendar's approver; on approval
 * performPlanMove moves it. A plan with no approved rows moves at once.
 */
export async function movePlanCalendar(id, newCalendar, user, { reason } = {}) {
  assertPlanEditor(user, 'Only the SM Manager moves plans to another calendar.');
  const plan = await CalendarPlan.findById(id);
  if (!plan) {
    const error = new Error('Calendar plan not found');
    error.statusCode = 404;
    throw error;
  }

  if (!CALENDAR_KEYS.includes(newCalendar)) {
    const error = new Error(`Invalid calendar key: ${newCalendar}`);
    error.statusCode = 400;
    throw error;
  }

  if ((plan.calendar || 'sm') === newCalendar) return getPlanById(plan._id, user);
  if (await ContentPiece.exists({ planId: plan._id, rowStatus: 'approved' })) {
    const pendingMove = await requestPlanMove(plan, newCalendar, reason, user);
    return { ...(await getPlanById(plan._id, user)), ...requested(pendingMove) };
  }
  return { ...(await performPlanMove(plan, newCalendar, user)), editRequested: false };
}

/** Move the plan, its rows and steps to another calendar, and tell the approvers of both. */
export async function performPlanMove(plan, newCalendar, user) {
  const oldCalendar = plan.calendar || 'sm';
  if (oldCalendar === newCalendar) return getPlanById(plan._id, user);

  plan.calendar = newCalendar;
  await plan.save();

  // Update all child content pieces and work items
  await ContentPiece.updateMany({ planId: plan._id }, { $set: { calendar: newCalendar } });
  await WorkItem.updateMany({ calendarPlanId: plan._id }, { $set: { calendar: newCalendar } });
  // Pending pause requests follow the steps to the new calendar's lead, like reviews do.
  if (oldCalendar !== newCalendar) {
    const { afterCalendarMove } = await import('../workItems/pause.service.js');
    const ids = (await WorkItem.find({ calendarPlanId: plan._id, pauseState: 'requested' }).select('_id').lean()).map((w) => w._id);
    if (ids.length) await afterCalendarMove(ids);
  }

  // Log activity
  await logActivity({
    entityType: 'calendar_plan',
    entityId: plan._id,
    action: 'plan.calendar_moved',
    actor: user,
    metadata: {
      fromCalendar: oldCalendar,
      toCalendar: newCalendar,
      planTitle: plan.title,
      code: plan.code,
    },
  });

  // Create notification
  // Phase 13: pending decisions follow the plan to its new calendar's lead. Tell both leads
  // (old and new; the same person when both calendars have the same lead) and the SM manager.
  const approvers = [
    ...(await access.planApproversFor({ calendar: oldCalendar })).people,
    ...(await access.planApproversFor({ calendar: newCalendar })).people,
  ];
  const actorPlans = hasPermission(user, 'calendar.plan') && !isSuperuser(user);
  const planners = actorPlans ? [] : await Person.find({ role: { $in: plannerRoles() }, status: 'active' }).lean();
  const notifyUsers = [...new Map([...approvers, ...planners].map((p) => [String(p._id), p])).values()];
  for (const recipient of notifyUsers) {
    await createNotification({
      recipient: recipient._id,
      type: 'plan_calendar_moved',
      title: 'Plan moved to another calendar',
      message: `Plan "${plan.title}" (${plan.code}) was moved from ${getCalendarDefinition(oldCalendar).name} to ${getCalendarDefinition(newCalendar).name} by ${user.name || 'User'}.`,
      link: `/calendar?tab=plans&planId=${plan._id}`,
      metadata: { planId: plan._id, code: plan.code },
    });
  }

  return getPlanById(plan._id, user);
}
