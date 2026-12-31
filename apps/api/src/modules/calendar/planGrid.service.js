/**
 * Excel-style plan grid (PG-1): one grid per calendar + month.
 *
 * - loadGrid: plans for that calendar/month (selector when there are several),
 *   rows mapped to the 18 Excel columns plus the app-only fields.
 * - saveGridRows: create/update rows from typed cells or pasted Excel text, with
 *   per-cell errors. The monthly draft plan is created on the first valid row only.
 *
 * Owners are matched by exact name; dates/types are parsed without guessing.
 * Step rules, autofill and deadline offsets are the existing ones.
 */
import {
  CALENDAR_KEYS,
  PLAN_GRID_COLUMNS,
  PLAN_GRID_DISPLAY_COLUMNS,
  DELIVERABLE_TYPE_KEYS,
  APP_TIME_ZONE,
  getPipelineForContent,
  calculateStageDueDate,
  derivePlanStatus,
  isMonthKey,
  monthKeyInAppTz,
  monthPeriod,
  planMonthKey,
  normalizeRole,
  parseClipboardTsv,
  pastedRowsToCells,
  parseGridDate,
  parseGridType,
  matchGridOwner,
  parsePriorityInput,
  parseWorkflow,
  workflowFlags,
  workflowFromFlags,
  workflowOptionsFor,
  defaultWorkflowFor,
  ROW_WORKFLOW_LABELS,
  WORKER_ROLE,
  isApprover,
  isWorker,
  effectiveStepsFor,
  canDecide,
  parseGridRow,
  buildRowStagePlan,
  needsOwnerSuggestion,
  autoDeadlineKeys,
  dateKeyOf,
  keyToStoredDate,
  todayKey,
  formatGridDate,
  formatDayKey,
  addDaysKey,
  isStepStarted,
  EDIT_REQUEST_REASON_MIN,
} from '@mmp/shared';
import { markAwaitingReview } from '../workItems/reviewState.js';
import { CalendarPlan } from './plan.model.js';
import { ContentPiece } from './contentPiece.model.js';
import { WorkItem } from '../workItems/model.js';
import { Submission } from '../submissions/model.js';
import { Person } from '../people/model.js';
import { logActivity } from '../activity/service.js';
import { autofillRowPlan, buildAutofillContext } from './autofill.service.js';
import { validatePlanAndRows, inGridOrder } from './validation.js';
import { buildRuleContext } from './ruleContext.js';
import { createPlan, getDefaultPlanTitle, removeGeneratedStages, generateStagesForApprovedRow, claimRowSteps, waitForRowClaim, releaseRowSteps, StepsInProgressError } from './plan.service.js';
import { reassignStage, changeStageDeadline } from './contentPiece.service.js';
import { createNotification } from '../notifications/service.js';
import { logRowHistory } from './rowHistory.js';
import { parseBufferToGridInput } from './import.service.js';
import * as access from '../../lib/accessResolver.js';
import { hasPermission, editsPlans, ownerCandidateRoles } from '../../lib/roleAccess.js';
import { storeRowEditRequest, pendingEditForGrid } from './editRequest.service.js';
import { editCountsByRow, rowEditCounts } from './planEditHistory.js';

export const GRID_MAX_ROWS = 500;

/** Owner column for each step. Content/Design have no Excel column (app-only fields). */
export const OWNER_FIELD_BY_STAGE = {
  Script: 'scriptOwner',
  Shoot: 'shootOwner',
  Edit: 'editOwner',
  Post: 'postingOwner',
  Content: 'contentOwner',
  Design: 'designOwner',
};
const STAGE_BY_OWNER_FIELD = Object.fromEntries(Object.entries(OWNER_FIELD_BY_STAGE).map(([s, f]) => [f, s]));

/** Workflow columns: filled by the system, never written from the grid. */
export const READ_ONLY_FIELDS = PLAN_GRID_COLUMNS.filter((c) => !c.editable).map((c) => c.key);


function httpError(status, code, message, extra = {}) {
  const error = new Error(message);
  error.statusCode = status;
  error.code = code;
  Object.assign(error, extra);
  return error;
}

export function ymdInAppTz(value) {
  if (!value) return '';
  const d = new Date(value);
  if (isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: APP_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

function assertCalendarAndMonth(calendar, month) {
  if (!CALENDAR_KEYS.includes(calendar)) {
    throw httpError(400, 'INVALID_CALENDAR', `Unknown calendar "${calendar}".`);
  }
  if (!isMonthKey(month)) {
    throw httpError(400, 'INVALID_MONTH', 'Month must be YYYY-MM.');
  }
}

/** Monthly plans of one calendar whose period starts in the given month. Legacy plans without a calendar count as SM. */
async function findMonthPlans(calendar, month, kind = 'monthly') {
  const { periodStart, periodEnd } = monthPeriod(month);
  const calendarQuery =
    calendar === 'sm'
      ? { $or: [{ calendar: 'sm' }, { calendar: null }, { calendar: '' }, { calendar: { $exists: false } }] }
      : { calendar };
  // A day of slack each side covers plans saved at local midnight.
  const plans = await CalendarPlan.find({
    kind,
    ...calendarQuery,
    periodStart: { $gte: new Date(periodStart.getTime() - 86400000), $lte: periodEnd },
  })
    .sort({ createdAt: 1 })
    .lean();
  return plans.filter(
    (p) => planMonthKey(p.periodStart) === month && p.status !== 'cancelled' && p.status !== 'Cancelled'
  );
}

async function summarizePlans(plans) {
  const ids = plans.map((p) => p._id);
  const rows = await ContentPiece.find({ planId: { $in: ids } }).select('planId rowStatus').lean();
  return plans.map((p) => {
    const own = rows.filter((r) => String(r.planId) === String(p._id));
    return {
      _id: String(p._id),
      code: p.code,
      title: p.title,
      status: derivePlanStatus(own, p.submittedAt),
      rowCount: own.length,
      periodStart: p.periodStart,
      periodEnd: p.periodEnd,
      // Stored data from the old wizard bug; reported, not rewritten.
      periodIssue: new Date(p.periodEnd) < new Date(p.periodStart) ? 'END_BEFORE_START' : null,
      createdAt: p.createdAt,
      createdById: p.createdById ? String(p.createdById) : null,
    };
  });
}

function stepStatus(stageKey, stages, piece, workItem) {
  if (!stages.includes(stageKey)) return 'N/A';
  // No work item yet: the row has not been approved, so the step has not started.
  if (!workItem) return '';
  if (workItem.isSkipped) return 'Skipped';
  if (workItem.isLocked && (!workItem.status || workItem.status === 'Not Started')) return 'Locked';
  // A submitted step waiting on the reviewer reads as Pending ("Waiting for approval").
  if (workItem.awaitingReview && workItem.status === 'Feedback') return 'Pending';
  return workItem.status || '';
}

function doneDate(workItem) {
  if (!workItem) return '';
  return ymdInAppTz(workItem.approvedAt || workItem.postedAt);
}

/** Map one stored row to the 18 Excel columns plus app-only fields. Names only, no contact details. */
export function toGridRow(piece, workItems = []) {
  const pipelineInfo = getPipelineForContent({
    contentType: piece.contentType,
    needsScript: piece.needsScript,
    needsShoot: piece.needsShoot,
    needsContent: piece.needsContent,
    customStages: piece.customStages,
  });
  const stages = pipelineInfo.stages;
  const wiByStage = new Map(workItems.map((w) => [w.stageKey, w]));
  const planByStage = new Map((piece.stagePlan || []).map((s) => [s.stageKey, s]));
  const ownerName = (stageKey) => {
    const sp = planByStage.get(stageKey);
    const o = sp?.ownerId;
    return o && typeof o === 'object' && o.name ? o.name : '';
  };
  const ownerId = (stageKey) => {
    const o = planByStage.get(stageKey)?.ownerId;
    return o ? String(o._id || o) : null;
  };
  const postingOwnerName =
    (piece.postingOwnerId && typeof piece.postingOwnerId === 'object' && piece.postingOwnerId.name) || ownerName('Post');

  // Approval = Creative Manager decision on the last creation step (Edit for reels, Design otherwise). VERIFY.
  const finalStage = [...stages].reverse().find((s) => s !== 'Post');
  const finalWi = finalStage ? wiByStage.get(finalStage) : null;
  // Same wording as the rest of the app (getStepStatusLabel): Pending = waiting, Feedback = changes requested.
  let approvalStatus = '';
  if (finalWi?.status === 'Approved' || finalWi?.status === 'Published') approvalStatus = 'Approved';
  else if (finalWi?.status === 'Pending' || finalWi?.awaitingReview) approvalStatus = 'Waiting for approval';
  else if (finalWi?.status === 'Feedback') approvalStatus = 'Changes requested';

  const stepDeadlines = {};
  const ownerSources = {};
  // Automatic deadlines of a row not yet approved are shown as they will be saved: never before
  // today (a stored one that has since passed is spread again on the next save or submit).
  const postingKey = dateKeyOf(piece.postingDate);
  const autoKeys = postingKey ? autoDeadlineKeys(postingKey, pipelineInfo, todayKey()) : {};
  for (const s of stages) {
    const sp = planByStage.get(s);
    // One date everywhere: the step's own deadline once it exists, else the planned deadline as
    // stored (what approval copies). Automatic ones are only worked out for a step with none.
    const w = wiByStage.get(s);
    const stored = dateKeyOf(w?.deadline || w?.dueDate) || dateKeyOf(sp?.dueDate);
    stepDeadlines[s] = stored || autoKeys[s] || '';
    ownerSources[s] = {
      owner: sp?.ownerSource || 'suggested',
      deadline: sp?.dueDateSource || 'auto',
      // Why autofill picked this owner, and any over-limit warning (only when there is one).
      ...(sp?.ownerReason ? { reason: sp.ownerReason } : {}),
      ...(sp?.ownerWarning ? { warning: sp.ownerWarning } : {}),
    };
  }

  return {
    rowId: String(piece._id),
    rowStatus: piece.rowStatus,
    // Approved rows stay editable by the SM Manager: the edit is sent to the approver as a request
    // (pendingEdit) and applied to the steps only when approved. Not while one is being applied.
    editable: piece.pendingEdit?.status !== 'applying',
    // The open edit request on an approved row, or null.
    pendingEdit: pendingEditForGrid(piece.pendingEdit),
    // Delete is allowed until any of the row's steps has started (the API checks again on delete).
    deletable: !workItems.some((w) => w.started),
    // Started work is locked for everyone: these steps keep their owner and deadline, and while
    // any is listed the type and workflow can't change (the API checks again on save).
    startedStages: workItems.filter((w) => w.started).map((w) => w.stageKey),
    // 18 Excel columns
    postingDate: ymdInAppTz(piece.postingDate),
    topic: piece.topic,
    type: piece.contentType,
    scriptStatus: stepStatus('Script', stages, piece, wiByStage.get('Script')),
    scriptDoneDate: doneDate(wiByStage.get('Script')),
    scriptOwner: stages.includes('Script') ? ownerName('Script') : '',
    shootStatus: stepStatus('Shoot', stages, piece, wiByStage.get('Shoot')),
    shootDoneDate: doneDate(wiByStage.get('Shoot')),
    shootOwner: stages.includes('Shoot') ? ownerName('Shoot') : '',
    editStatus: stepStatus('Edit', stages, piece, wiByStage.get('Edit')),
    editDoneDate: doneDate(wiByStage.get('Edit')),
    editOwner: stages.includes('Edit') ? ownerName('Edit') : '',
    approvalStatus,
    approvalDate: approvalStatus === 'Approved' ? ymdInAppTz(finalWi?.approvedAt) : '',
    publishedDate: ymdInAppTz(piece.publishedAt || wiByStage.get('Post')?.postedAt),
    postingOwner: pipelineInfo.hasPostStage ? postingOwnerName : '',
    turnaroundDays: piece.turnaroundDays ?? null,
    remarks: piece.remarks || '',
    // App fields that are not Excel columns
    brief: piece.brief || '',
    publishTime: piece.postingTime || '',
    contentLink: piece.contentLink || '',
    reviewFeedback: piece.reviewComment || '',
    // Phase 13: the lead's open change request (message and suggested values), or null.
    changeRequest: piece.changeRequest?.message
      ? {
          message: piece.changeRequest.message,
          suggestions: Object.fromEntries(
            Object.entries(piece.changeRequest.suggestions || {}).filter(([, v]) => v !== undefined && v !== null && v !== '')
          ),
          requestedAt: piece.changeRequest.requestedAt || null,
        }
      : null,
    stepDeadlines,
    ownerSources,
    // Who added and who submitted the row (nobody decides rows they added or submitted).
    createdById: piece.createdById ? String(piece.createdById) : null,
    submittedById: piece.submittedById ? String(piece.submittedById) : null,
    ownerIds: Object.fromEntries(stages.map((s) => [s, ownerId(s)])),
    contentOwner: stages.includes('Content') ? ownerName('Content') : '',
    designOwner: stages.includes('Design') ? ownerName('Design') : '',
    contentStatus: stepStatus('Content', stages, piece, wiByStage.get('Content')),
    contentDoneDate: doneDate(wiByStage.get('Content')),
    designStatus: stepStatus('Design', stages, piece, wiByStage.get('Design')),
    needsScript: Boolean(piece.needsScript),
    needsShoot: Boolean(piece.needsShoot),
    needsContent: piece.needsContent !== false,
    ...(Array.isArray(piece.customStages) && piece.customStages.length ? { customStages: piece.customStages } : {}),
    // Workflow read from the stored flags (null for types with a fixed step list).
    workflow: workflowFromFlags(piece.contentType, piece),
    programOrEvent: piece.programOrEvent || '',
    referenceLink: piece.referenceLink || '',
    priority: piece.priority || 'Normal',
    sourceVideoLink: piece.sourceVideoLink || '',
    pipeline: pipelineInfo.pipeline,
    stages,
  };
}

/**
 * H3 review mode: each step of a grid row with its owner, deadline and state (the same state the
 * grid's status columns show; '' when the row has no steps yet).
 */
function gridRowSteps(row, workItems = []) {
  const wiByStage = new Map(workItems.map((w) => [w.stageKey, w]));
  return row.stages.map((s) => ({
    stage: s,
    owner: row[OWNER_FIELD_BY_STAGE[s]] || '',
    deadline: row.stepDeadlines?.[s] || '',
    status: stepStatus(s, row.stages, null, wiByStage.get(s)),
  }));
}

/** The grid rows of one plan (monthly or individual). `withSteps` adds `steps` (review mode). */
export async function loadGridRows(planId, { withSteps = false } = {}) {
  const pieces = await ContentPiece.find({ planId })
    .populate('postingOwnerId', 'name')
    .populate('stagePlan.ownerId', 'name')
    .populate('pendingEdit.requestedById', 'name')
    .sort({ postingDate: 1, createdAt: 1 })
    .lean();
  const workItems = await WorkItem.find({ contentPieceId: { $in: pieces.map((p) => p._id) } })
    .select('contentPieceId stageKey status revisions isSkipped isLocked approvedAt postedAt startedAt deadline dueDate')
    .lean();
  await markAwaitingReview(workItems);
  // Same "started" rule as plan and row delete: left Not Started, has a start time, or has a submission.
  const submitted = workItems.length
    ? new Set((await Submission.distinct('workItemId', { workItemId: { $in: workItems.map((w) => w._id) } })).map(String))
    : new Set();
  const byPiece = new Map();
  for (const w of workItems) {
    w.started = isStepStarted(w) || submitted.has(String(w._id));
    const k = String(w.contentPieceId);
    if (!byPiece.has(k)) byPiece.set(k, []);
    byPiece.get(k).push(w);
  }
  // Edit history counts (display only): approved edits, sent back, withdrawn, waiting, deletes asked.
  const editCounts = await editCountsByRow([planId]);
  return pieces.map((p) => {
    const wis = byPiece.get(String(p._id)) || [];
    const row = toGridRow(p, wis);
    row.editCounts = rowEditCounts(editCounts, p._id);
    if (withSteps) row.steps = gridRowSteps(row, wis);
    return row;
  });
}

async function gridPermissions(user, calendar = 'sm') {
  const role = normalizeRole(user.role);
  // Only the SM Manager edits rows; approvers (and Admin) approve or request changes.
  const canEdit = editsPlans(user);
  // Phase 13: this calendar's plan approvers (default: its lead; Marketing Growth Manager for Ads) review rows; admin always.
  const canReview = await access.can(user, 'calendar.approve', { calendar });
  return { role, canEdit, canReview, readOnly: !canEdit && !canReview };
}

/** Owner choices: workers and SM Managers. Their workPreferences here are the steps they are
 *  eligible for (job role, narrowed by preferences; Post is SM Managers only). */
async function activeOwnerCandidates() {
  const people = await Person.find({ role: { $in: ownerCandidateRoles() }, status: 'active' })
    .select('name role jobRole workPreferences')
    .lean();
  return people.map((p) => ({ ...p, workPreferences: effectiveStepsFor(p) }));
}

/**
 * Who can own each step on this calendar. `workPreferences` here is the list of steps the person is
 * eligible for (job role, narrowed by preferences); Post only for this calendar's posters. Used by
 * the grid and by the Add row / individual work form, so both offer the same people.
 */
export async function ownerChoices(calendar = 'sm') {
  const posterIds = new Set((await access.postersFor({ calendar })).people.map((p) => String(p._id)));
  return (await activeOwnerCandidates()).map((p) => ({
    _id: String(p._id),
    name: p.name,
    role: p.role,
    workPreferences: (p.workPreferences || []).filter((st) => st !== 'Post' || posterIds.has(String(p._id))),
  }));
}

/** Rows of this calendar and month's individual work (kind 'individual'), oldest posting date first. */
async function individualRows(calendar, month) {
  const plans = await findMonthPlans(calendar, month, 'individual');
  const rows = [];
  for (const p of plans) {
    for (const r of await loadGridRows(p._id)) {
      rows.push({ ...r, planId: String(p._id), planKind: 'individual', planCode: p.code, editable: false });
    }
  }
  return rows.sort((a, b) => String(a.postingDate).localeCompare(String(b.postingDate)));
}

/**
 * GET grid: plans for calendar+month (selector), the chosen plan's rows, and
 * what the viewer may do. Never creates a plan.
 */
export async function loadGrid({ calendar = 'sm', month, planId } = {}, user) {
  const perms = await gridPermissions(user, calendar);
  if (!hasPermission(user, 'calendar.view')) {
    throw httpError(403, 'FORBIDDEN_SCOPE', 'Team members cannot access calendar plans.');
  }
  const monthKey = month || monthKeyInAppTz(new Date());
  assertCalendarAndMonth(calendar, monthKey);

  const plans = await summarizePlans(await findMonthPlans(calendar, monthKey));
  let selected = null;
  if (planId) {
    selected = plans.find((p) => p._id === String(planId)) || null;
    if (!selected) throw httpError(404, 'PLAN_NOT_IN_MONTH', 'That plan is not a monthly plan for this calendar and month.');
  } else if (plans.length === 1) {
    selected = plans[0];
  }

  const { periodStart, periodEnd } = monthPeriod(monthKey);
  // Approvers read owner names in the row details and in edit requests.
  const people = perms.canEdit || perms.canReview ? await ownerChoices(calendar) : [];

  return {
    calendar,
    month: monthKey,
    period: { periodStart, periodEnd },
    columns: PLAN_GRID_COLUMNS,
    displayColumns: PLAN_GRID_DISPLAY_COLUMNS,
    types: DELIVERABLE_TYPE_KEYS,
    plans,
    selectionRequired: !selected && plans.length > 1,
    plan: selected,
    // ownRow: the viewer added or submitted it, so the viewer may not approve or send it back (M4).
    // Each row names its plan: the month's individual work is listed after the monthly plan's rows
    // (it is its own small plan, so review/submit/delete go to that plan; its fields are edited in its own form).
    rows: [
      ...(selected ? (await loadGridRows(selected._id)).map((r) => ({ ...r, planId: selected._id, planKind: 'monthly', planCode: selected.code })) : []),
      ...(await individualRows(calendar, monthKey)),
    ].map((r) => ({ ...r, ownRow: [r.createdById, r.submittedById].includes(String(user._id || user.userId)) })),
    // Nobody reviews their own plan (fixed rule).
    // canEdit: the SM Manager (approved rows: by edit request). Approvers only review.
    permissions: { canEdit: perms.canEdit, canReview: perms.canReview && !(selected && selected.createdById === String(user._id || user.userId)), readOnly: perms.readOnly },
    // Who approves this calendar's plans now (its configured plan approvers, or the fallback).
    planApprovers: (await access.planApproversFor({ calendar })).people.map((p) => p.preferredName || p.name).filter(Boolean),
    people,
    // What the browser needs to run the shared rules live (same as the API's checks on save):
    // today (IST), who may own each step here, and everyone's workload for the over-limit warning.
    ruleContext: perms.canEdit || perms.canReview ? await buildRuleContext({ calendars: [calendar] }) : null,
  };
}

/**
 * Parse one input row (cells may be partial on update) into a draft row and cell errors.
 * The shared parser (@mmp/shared parseGridRow), the same one the browser runs live.
 */
export function parseGridRowInput(cells, existing, people, { month } = {}) {
  return parseGridRow(cells, existing, people, { month });
}

/**
 * The stagePlan to store: manual cells > kept manual values > suggestion; deadlines manual > kept
 * manual > automatic (never before today). The shared rule (@mmp/shared buildRowStagePlan).
 */
function buildStagePlan(draft, existing, suggestion, today) {
  return buildRowStagePlan(draft, existing, suggestion?.stages || null, today).map(({ dueKey, ...st }) => ({ ...st, dueDate: keyToStoredDate(dueKey) }));
}

function mapValidationField(field) {
  if (!field) return 'row';
  if (field === 'postingOwnerId') return 'postingOwner';
  const m = /^stages\.([A-Za-z]+)\.(ownerId|dueDate)$/.exec(field);
  if (m) return m[2] === 'ownerId' ? OWNER_FIELD_BY_STAGE[m[1]] || 'row' : `deadline.${m[1]}`;
  return field;
}

// ── Editing an approved row ─────────────────────────────────────────────────────────────────
// An approved row has steps. Its edit keeps them in step with the row: titles, priority and type
// follow; an owner or deadline change goes through the same reassign / deadline change as the
// Tracker (the people involved are told); a posting date move shifts the steps that have not
// started. Finished steps are history. The steps themselves change (type or workflow) only while
// none has started: then the old steps are replaced by the new workflow's.

const DONE_STEP = ['Approved', 'Published'];
const ROW_CONTENT_FIELDS = ['topic', 'postingDate', 'postingTime', 'contentType', 'brief', 'remarks', 'programOrEvent', 'referenceLink', 'priority', 'sourceVideoLink', 'contentLink'];
const FIELD_WORDS = { contentType: 'type', postingDate: 'publish date', postingTime: 'publish time', programOrEvent: 'program or event', referenceLink: 'reference link', sourceVideoLink: 'source video link', contentLink: 'content link' };

const addDaysToKey = (key, days) => addDaysKey(key, days);
const sameValue = (a, b) => {
  if (a instanceof Date || b instanceof Date) return dateKeyOf(a) === dateKeyOf(b);
  return String(a ?? '') === String(b ?? '');
};

/**
 * An approved row as the grid edits it: its steps' current owners and deadlines as kept (manual)
 * values, so an edit that does not touch them keeps them exactly.
 */
async function approvedRowBaseline(existing) {
  const steps = await WorkItem.find({ contentPieceId: existing._id })
    .select('_id stageKey stageOrder status startedAt ownerId deadline dueDate title priority')
    .sort({ stageOrder: 1 })
    .lean();
  const submitted = steps.length
    ? new Set((await Submission.distinct('workItemId', { workItemId: { $in: steps.map((w) => w._id) } })).map(String))
    : new Set();
  for (const w of steps) w.started = isStepStarted(w) || submitted.has(String(w._id));
  const byStage = new Map(steps.map((w) => [w.stageKey, w]));
  const planned = new Map((existing.stagePlan || []).map((sp) => [sp.stageKey, sp]));
  const stageKeys = steps.length ? steps.map((w) => w.stageKey) : (existing.stagePlan || []).map((sp) => sp.stageKey);
  const stagePlan = stageKeys.map((stageKey) => {
    const w = byStage.get(stageKey);
    const sp = planned.get(stageKey) || {};
    return {
      ...sp,
      stageKey,
      ownerId: w ? w.ownerId || null : sp.ownerId || null,
      dueDate: w ? w.deadline || w.dueDate : sp.dueDate,
      ownerSource: 'manual',
      dueDateSource: 'manual',
    };
  });
  return { existing: { ...existing, stagePlan }, steps, byStage, stageKeys };
}

/**
 * Check an edit of an approved row and finish its step plan. Returns null (with cell errors) when
 * the edit cannot be applied: the steps change while work has started, a started (or finished)
 * step's owner or deadline changes, or the post moves before a started step's deadline. A posting
 * date move shifts the steps that have not started, unless their deadlines were typed in this edit.
 * Run when the SM Manager sends the request and again when the approver approves it.
 */
function checkApprovedEdit(approved, draft, stagePlan, result, cells = {}) {
  const { existing, steps, byStage, stageKeys } = approved;
  const newStages = draft.pipelineInfo.stages;
  const regenerate = newStages.join('|') !== stageKeys.join('|');
  if (regenerate && steps.some((w) => w.started)) {
    const field = Object.prototype.hasOwnProperty.call(cells, 'workflow') ? 'workflow' : 'type';
    result.cellErrors[field] = ["Work has started on this post, so its type or workflow can't change. Keep the current steps."];
    return null;
  }

  const oldPostingKey = dateKeyOf(existing.postingDate);
  const shift =
    oldPostingKey && draft.postingDate && oldPostingKey !== draft.postingDate
      ? Math.round((Date.parse(`${draft.postingDate}T00:00:00Z`) - Date.parse(`${oldPostingKey}T00:00:00Z`)) / 86400000)
      : 0;
  const baseline = new Map(existing.stagePlan.map((sp) => [sp.stageKey, sp]));
  const unchangedFields = new Set();
  if (!shift) unchangedFields.add('postingDate');

  for (const st of stagePlan) {
    const w = byStage.get(st.stageKey);
    const old = baseline.get(st.stageKey);
    const typedDeadline = draft.deadlines && draft.deadlines[st.stageKey];
    if (!regenerate && shift && w && !w.started && !typedDeadline && old?.dueDate) {
      st.dueDate = keyToStoredDate(addDaysToKey(dateKeyOf(old.dueDate), shift));
    }
    // A step missing from the stored plan had no owner or deadline: leaving it empty is no change.
    const ownerSame = String(st.ownerId || '') === String(old?.ownerId || '');
    const dueSame = dateKeyOf(st.dueDate) === dateKeyOf(old?.dueDate);
    if (ownerSame) unchangedFields.add(`stages.${st.stageKey}.ownerId`);
    if (dueSame) unchangedFields.add(`stages.${st.stageKey}.dueDate`);
    if (st.stageKey === 'Post' && ownerSame) unchangedFields.add('postingOwnerId');
    if (w && w.started) {
      // Started work is locked for everyone: its owner and deadline stay as they are.
      const how = DONE_STEP.includes(w.status) ? 'is finished' : 'has started';
      if (!ownerSame) result.cellErrors[OWNER_FIELD_BY_STAGE[st.stageKey] || 'row'] = [`The ${st.stageKey} step ${how}, so its owner can't change.`];
      if (!dueSame) result.cellErrors[`deadline.${st.stageKey}`] = [`The ${st.stageKey} step ${how}, so its deadline can't change.`];
      if (dueSame && shift && draft.postingDate && dateKeyOf(st.dueDate) > draft.postingDate && !DONE_STEP.includes(w.status)) {
        // A started step keeps its deadline, so the post can't move before it.
        result.cellErrors.postingDate = [
          `The ${st.stageKey} step has started and is due ${formatGridDate(dateKeyOf(st.dueDate))}, so the publish date can't move before that.`,
        ];
      }
    }
  }
  if (Object.keys(result.cellErrors).length) return null;
  return { regenerate, unchangedFields, steps };
}

const CHANGE_LABELS = {
  topic: 'Topic',
  postingDate: 'Publish date',
  postingTime: 'Publish time',
  contentType: 'Type',
  brief: 'Brief',
  remarks: 'Remarks',
  programOrEvent: 'Program or event',
  referenceLink: 'Reference link',
  priority: 'Priority',
  sourceVideoLink: 'Source video link',
  contentLink: 'Content link',
};
const shownValue = (field, v) => {
  if (v instanceof Date || field === 'postingDate') return v ? formatGridDate(dateKeyOf(v)) : '';
  return String(v ?? '');
};

/**
 * What an edit request changes on an approved row, for the approver: [{ key, label, from, to }].
 * `existing` is the row as approvedRowBaseline reads it (owners and deadlines from its steps).
 */
export function describeApprovedChanges(existing, doc, edit, people = []) {
  const nameOf = (id) => (id ? people.find((p) => String(p._id) === String(id))?.name || 'someone' : 'nobody');
  const out = [];
  for (const f of ROW_CONTENT_FIELDS) {
    if (sameValue(doc[f], existing[f])) continue;
    out.push({ key: f, label: CHANGE_LABELS[f] || f, from: shownValue(f, existing[f]), to: shownValue(f, doc[f]) });
  }
  const wfBefore = workflowFromFlags(existing.contentType, existing);
  const wfAfter = workflowFromFlags(doc.contentType, doc);
  if ((wfBefore || wfAfter) && wfBefore !== wfAfter) {
    out.push({ key: 'workflow', label: 'Workflow', from: ROW_WORKFLOW_LABELS[wfBefore] || '', to: ROW_WORKFLOW_LABELS[wfAfter] || '' });
  }
  const before = new Map((existing.stagePlan || []).map((sp) => [sp.stageKey, sp]));
  const afterKeys = (doc.stagePlan || []).map((sp) => sp.stageKey);
  if (edit?.regenerate) {
    out.push({ key: 'steps', label: 'Steps', from: [...before.keys()].join(', '), to: afterKeys.join(', ') });
  }
  for (const sp of doc.stagePlan || []) {
    const old = before.get(sp.stageKey);
    if (String(sp.ownerId || '') !== String(old?.ownerId || '')) {
      out.push({ key: `owner.${sp.stageKey}`, label: `${sp.stageKey} owner`, from: old ? nameOf(old.ownerId) : '', to: nameOf(sp.ownerId) });
    }
    if (dateKeyOf(sp.dueDate) !== dateKeyOf(old?.dueDate)) {
      out.push({ key: `deadline.${sp.stageKey}`, label: `${sp.stageKey} deadline`, from: old?.dueDate ? formatGridDate(dateKeyOf(old.dueDate)) : '', to: sp.dueDate ? formatGridDate(dateKeyOf(sp.dueDate)) : '' });
    }
  }
  return out;
}

/**
 * The row and its steps as an edit request saw them: planning fields, step list, owners,
 * deadlines and skips (not step status: a step that starts is caught by the started-work lock).
 * Approval is refused (EDIT_REQUEST_STALE) when this changed since the request was sent.
 */
export async function rowFingerprint(rowId) {
  const piece = await ContentPiece.findById(rowId).lean();
  if (!piece) return '';
  const steps = await WorkItem.find({ contentPieceId: piece._id }).select('stageKey ownerId dueDate isSkipped').sort({ stageOrder: 1 }).lean();
  return JSON.stringify({
    row: ROW_CONTENT_FIELDS.map((f) => (piece[f] instanceof Date ? dateKeyOf(piece[f]) : piece[f] ?? '')),
    flags: [piece.needsScript, piece.needsShoot, piece.needsContent, piece.calendar, piece.customStages || []],
    steps: steps.map((w) => [w.stageKey, String(w.ownerId || ''), dateKeyOf(w.dueDate), Boolean(w.isSkipped)]),
  });
}

/** Apply a saved edit of an approved row to its steps, and tell the people working on it. */
async function applyApprovedEdit(existing, doc, edit, user, { claim: heldClaim = null } = {}) {
  const actorId = String(user._id || user.userId || '');
  const changed = ROW_CONTENT_FIELDS.filter((f) => !sameValue(doc[f], existing[f]));

  if (edit.regenerate) {
    // Nothing has started (checked before saving): the old steps go, the new workflow's are created.
    const owners = new Map();
    for (const w of edit.steps) {
      if (w.ownerId && String(w.ownerId) !== actorId) owners.set(String(w.ownerId), [...(owners.get(String(w.ownerId)) || []), w.stageKey]);
    }
    // One claim across the swap: a plan opened between removing the old steps and creating the
    // new ones must not add a set of its own (bug: duplicate workflow steps). The caller normally
    // holds it already (taken before the row was changed).
    const claim = heldClaim || (await claimRowSteps(existing._id)) || (await waitForRowClaim(existing._id));
    if (!claim) throw new StepsInProgressError(doc.topic);
    let createdStages;
    try {
      await removeGeneratedStages(existing._id);
      createdStages = await generateStagesForApprovedRow(existing._id, user, { claim });
    } finally {
      if (!heldClaim) await releaseRowSteps(claim);
    }
    // One notice per person: the owner of the first unlocked step already got stage_unlocked;
    // other owners on the new flow get one stage_assigned (all their steps); owners only on the
    // old flow get one step_removed.
    const firstUnlocked = createdStages.find((s) => !s.isLocked && s.ownerId);
    const firstUnlockedOwner = firstUnlocked ? String(firstUnlocked.ownerId) : null;
    const assigned = new Map();
    for (const stageItem of createdStages) {
      const id = stageItem.ownerId ? String(stageItem.ownerId) : '';
      if (!id || id === actorId) continue;
      assigned.set(id, [...(assigned.get(id) || []), stageItem]);
    }
    for (const [ownerId, stageKeys] of owners) {
      if (assigned.has(ownerId) || ownerId === firstUnlockedOwner) continue;
      await createNotification({
        recipient: ownerId,
        type: 'step_removed',
        title: 'Post steps changed',
        message: `"${doc.topic}" changed its type or workflow, so your ${stageKeys.join(', ')} ${stageKeys.length === 1 ? 'step was' : 'steps were'} replaced. Check My Work for your steps now.`,
        link: '/my-work',
        metadata: { contentPieceId: existing._id, stageKeys },
      });
    }
    for (const [ownerId, items] of assigned) {
      if (ownerId === firstUnlockedOwner) continue;
      const keys = items.map((s) => s.stageKey);
      await createNotification({
        recipient: ownerId,
        type: 'stage_assigned',
        title: 'Step assigned',
        message: `You are assigned ${keys.join(', ')} for "${doc.topic}" after the approved plan edit.`,
        link: `/my-work?id=${items[0]._id}`,
        metadata: { workItemId: items[0]._id, contentPieceId: existing._id, stageKey: keys[0], stageKeys: keys },
      });
    }
  } else {
    const planned = new Map((doc.stagePlan || []).map((sp) => [sp.stageKey, sp]));
    // One notice per person per edit. `told`: already notified by this edit (reassigned to or
    // away). `toTell`: everyone else on the post with what changed for them.
    const told = new Set([actorId]);
    const toTell = new Map();
    const tellOf = (ownerId, workItemId) => {
      if (!toTell.has(ownerId)) toTell.set(ownerId, { workItemId, deadlines: [] });
      return toTell.get(ownerId);
    };
    for (const w of edit.steps) {
      const done = DONE_STEP.includes(w.status);
      const set = {};
      const title = `${doc.topic} - ${w.stageKey}`;
      if (w.title !== title) set.title = title;
      if (!done && doc.priority && w.priority !== doc.priority) set.priority = doc.priority;
      if (!w.started && changed.includes('contentLink')) set.deliverableUrl = doc.contentLink || '';
      if (Object.keys(set).length) await WorkItem.updateOne({ _id: w._id }, { $set: set });
      if (done) continue;
      const sp = planned.get(w.stageKey);
      let newOwner = false;
      if (sp?.ownerId && String(sp.ownerId) !== String(w.ownerId || '')) {
        const stage = await reassignStage(existing._id, { stageKey: w.stageKey, newOwnerId: sp.ownerId, overrideReason: 'Changed in the approved plan row' }, user);
        newOwner = true;
        told.add(String(sp.ownerId));
        // The previous owner is told the step left them (the new owner is told by the reassign).
        const oldOwnerId = String(w.ownerId || '');
        if (oldOwnerId && !told.has(oldOwnerId)) {
          told.add(oldOwnerId);
          const to = await Person.findById(sp.ownerId).select('name').lean();
          await createNotification({
            recipient: oldOwnerId,
            type: 'stage_reassigned_away',
            title: 'Step reassigned',
            message: `Your ${w.stageKey} step for "${doc.topic}" was reassigned to ${to?.name || 'someone else'}.${w.started ? ' The work done so far stays with the step.' : ''}`,
            link: '/my-work',
            metadata: { workItemId: stage?._id || w._id, contentPieceId: existing._id, stageKey: w.stageKey },
          });
        }
      }
      let newDeadlineKey = null;
      if (sp?.dueDate && dateKeyOf(sp.dueDate) !== dateKeyOf(w.deadline || w.dueDate)) {
        // The owner is told below (one notice per person), not by the deadline change itself.
        await changeStageDeadline(existing._id, { stageKey: w.stageKey, newDeadline: sp.dueDate }, user, { notify: false });
        newDeadlineKey = dateKeyOf(sp.dueDate);
      }
      const ownerId = String(sp?.ownerId || w.ownerId || '');
      if (!ownerId || newOwner) continue;
      if (changed.length || newDeadlineKey) {
        const t = tellOf(ownerId, w._id);
        if (newDeadlineKey) t.deadlines.push({ stageKey: w.stageKey, key: newDeadlineKey, workItemId: w._id });
      }
    }
    for (const [ownerId, info] of toTell) {
      if (told.has(ownerId)) continue;
      const deadlineText = info.deadlines.map((d) => `${d.stageKey} ${formatGridDate(d.key)}`).join(', ');
      if (changed.length) {
        // Details changed (and maybe deadlines): one post_details_changed naming everything.
        await createNotification({
          recipient: ownerId,
          type: 'post_details_changed',
          title: 'Post details changed',
          message: `"${doc.topic}" was updated in the plan: ${changed.map((f) => FIELD_WORDS[f] || f).join(', ')}${deadlineText ? `; new deadline: ${deadlineText}` : ''}.`,
          link: `/my-work?id=${info.workItemId}`,
          metadata: { contentPieceId: existing._id, fields: changed, deadlines: info.deadlines.map((d) => ({ stageKey: d.stageKey, dueDate: d.key })) },
        });
      } else {
        // Only deadlines moved: one stage_deadline_changed (every step of theirs that moved).
        const first = info.deadlines[0];
        await createNotification({
          recipient: ownerId,
          type: 'stage_deadline_changed',
          title: 'Stage Deadline Changed',
          message: info.deadlines.length === 1
            ? `Deadline for stage ${first.stageKey} ("${doc.topic}") changed to ${formatDayKey(first.key)}.`
            : `Deadlines for "${doc.topic}" changed: ${deadlineText}.`,
          link: `/my-work?id=${first.workItemId}`,
          metadata: { workItemId: first.workItemId, contentPieceId: existing._id, deadlines: info.deadlines.map((d) => ({ stageKey: d.stageKey, dueDate: d.key })) },
        });
      }
    }
  }

  await logRowHistory(existing._id, user, 'row.edited_after_approval', {
    planId: existing.planId,
    topic: doc.topic,
    fields: changed,
    stepsReplaced: Boolean(edit.regenerate),
  });
}

/**
 * The Plans tab's row form (PATCH a row) as grid cells, for an approved row. The form starts from
 * the row's stored step plan, which can be older than its steps (a Tracker reassign does not touch
 * it), so only owners and deadlines the person changed in the form are sent: anything else keeps
 * the steps as they are. When the publish date moves, deadlines the form worked out itself (auto)
 * are left to the server, which shifts the steps not started.
 */
export function rowUpdatesToGridCells(updates = {}, piece = {}) {
  const cells = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(updates, k) && updates[k] !== undefined;
  const type = updates.type || updates.contentType || piece.type || piece.contentType;
  if (has('topic')) cells.topic = updates.topic;
  const postingKey = has('postingDate') ? dateKeyOf(updates.postingDate) : null;
  if (postingKey) cells.postingDate = postingKey;
  if (has('type') || has('contentType')) {
    cells.type = type;
    cells.typeExact = true;
  }
  if (has('postingTime')) cells.publishTime = updates.postingTime;
  for (const k of ['programOrEvent', 'brief', 'referenceLink', 'priority', 'sourceVideoLink', 'contentLink', 'remarks']) {
    if (has(k)) cells[k] = updates[k] ?? '';
  }
  if (has('needsScript') || has('needsShoot') || has('needsContent')) {
    const wf = workflowFromFlags(type, {
      needsScript: has('needsScript') ? Boolean(updates.needsScript) : piece.needsScript,
      needsShoot: has('needsShoot') ? Boolean(updates.needsShoot) : piece.needsShoot,
      needsContent: has('needsContent') ? Boolean(updates.needsContent) : piece.needsContent,
    });
    if (wf) cells.workflow = wf;
  }
  if (type === 'Other' && has('customStages') && Array.isArray(updates.customStages) && updates.customStages.length) {
    cells.customStages = updates.customStages;
  }

  const dateMoved = Boolean(postingKey && postingKey !== dateKeyOf(piece.postingDate));
  const stored = new Map((piece.stagePlan || []).map((sp) => [sp.stageKey, sp]));
  const deadlines = {};
  for (const sp of Array.isArray(updates.stagePlan) ? updates.stagePlan : []) {
    if (!sp || !sp.stageKey) continue;
    const old = stored.get(sp.stageKey) || {};
    const ownerId = sp.ownerId ? String(sp.ownerId._id || sp.ownerId) : '';
    const oldOwner = old.ownerId ? String(old.ownerId._id || old.ownerId) : '';
    const field = OWNER_FIELD_BY_STAGE[sp.stageKey];
    if (field && ownerId && ownerId !== oldOwner) cells[`${field}Id`] = ownerId;
    const due = dateKeyOf(sp.dueDate);
    if (!due || due === dateKeyOf(old.dueDate)) continue;
    if (dateMoved && sp.dueDateSource !== 'manual') continue;
    deadlines[sp.stageKey] = due;
  }
  if (Object.keys(deadlines).length) cells.deadlines = deadlines;
  return cells;
}

/**
 * POST grid rows: create/update rows from cells or pasted text.
 * body: { calendar, month, planId?, rows?: [{ clientKey?, rowId?, cells, reason? }], tsv?, startColumn?, dryRun?, reason? }
 *
 * Only the SM Manager saves rows (editsPlans). A change to an approved row is not saved: it is
 * checked with the same rules and stored as an edit request (pendingEdit, with a required reason)
 * for the calendar's approver; nothing on the row or its steps changes. `applyEditRequest` (a row
 * id) is internal: the approver approving that request, which applies it to the row and steps.
 */
export async function saveGridRows(body = {}, user, { planKind = 'monthly', applyEditRequest = null } = {}) {
  const calendar = body.calendar || 'sm';
  const month = body.month;
  if (!applyEditRequest && !editsPlans(user)) {
    throw httpError(403, 'FORBIDDEN_ROLE', 'Only the SM Manager edits plan rows. Approvers approve them or request changes.');
  }
  assertCalendarAndMonth(calendar, month);

  let inputs = [];
  let paste = null;
  if (typeof body.tsv === 'string') {
    const parsed = pastedRowsToCells(parseClipboardTsv(body.tsv), body.startColumn || 'postingDate');
    paste = { headerDetected: parsed.headerDetected, unknownHeaders: parsed.unknownHeaders, rowCount: parsed.cells.length };
    inputs = parsed.cells.map((cells, i) => ({ clientKey: `paste-${i + 1}`, cells }));
  } else if (Array.isArray(body.rows)) {
    inputs = body.rows.map((r, i) => ({ clientKey: r.clientKey || `row-${i + 1}`, rowId: r.rowId || null, cells: r.cells || {} }));
  }
  if (inputs.length === 0) throw httpError(400, 'NO_ROWS', 'Send rows or pasted text.');
  if (applyEditRequest && (inputs.length !== 1 || String(inputs[0].rowId) !== String(applyEditRequest))) {
    throw httpError(400, 'EDIT_REQUEST_INVALID', 'An edit request applies to its own row only.');
  }
  const perRowReason = new Map((Array.isArray(body.rows) ? body.rows : []).map((r, i) => [i, r?.reason]));
  inputs.forEach((input, i) => {
    input.reason = String(perRowReason.get(i) ?? body.reason ?? '').trim();
  });
  if (inputs.length > GRID_MAX_ROWS) throw httpError(400, 'TOO_MANY_ROWS', `Paste at most ${GRID_MAX_ROWS} rows at a time.`);

  // Target plan: given, the only one for the month, or none yet. Never pick between duplicates.
  // `planKind: 'individual'` is internal only (the Plans tab editing an approved individual row).
  const monthPlans = await findMonthPlans(calendar, month, planKind === 'individual' ? 'individual' : 'monthly');
  let plan = null;
  if (body.planId) {
    plan = monthPlans.find((p) => String(p._id) === String(body.planId));
    if (!plan) throw httpError(400, 'PLAN_NOT_IN_MONTH', 'That plan is not a monthly plan for this calendar and month.');
  } else if (monthPlans.length === 1) {
    plan = monthPlans[0];
  } else if (monthPlans.length > 1) {
    throw httpError(409, 'PLAN_SELECTION_REQUIRED', 'This month has more than one plan. Choose one first.', {
      details: {
        plans: (await summarizePlans(monthPlans)).map(({ _id, code, title, rowCount }) => ({ _id, code, title, rowCount })),
      },
    });
  }

  const people = (await activeOwnerCandidates()).map((p) => ({ _id: String(p._id), name: p.name }));
  const existingRows = plan ? await ContentPiece.find({ planId: plan._id }).lean() : [];
  const existingById = new Map(existingRows.map((r) => [String(r._id), r]));
  // A change to an approved row goes to the approver as a request: it needs a reason.
  if (!applyEditRequest && !body.dryRun) {
    const short = inputs.find((i) => existingById.get(String(i.rowId || ''))?.rowStatus === 'approved' && i.reason.length < EDIT_REQUEST_REASON_MIN);
    if (short) {
      throw httpError(400, 'REASON_REQUIRED', `This post is approved, so the change goes to the approver. Give a reason of at least ${EDIT_REQUEST_REASON_MIN} characters.`);
    }
  }
  const posterInfo = await access.postersFor({ calendar: plan?.calendar || calendar });
  const defaultPoster = posterInfo.defaultPoster;
  const posterIds = new Set(posterInfo.people.map((p) => String(p._id)));

  const results = [];
  const built = [];
  const today = todayKey();
  let autofillContext = null;
  for (const input of inputs) {
    // `input` echoes the cells so a preview (or an upload) can show and re-edit rows that were not saved.
    const result = { clientKey: input.clientKey, rowId: input.rowId, status: 'invalid', cellErrors: {}, warnings: [], ignoredCells: [], input: input.cells };
    results.push(result);
    let existing = null;
    if (input.rowId) {
      existing = existingById.get(String(input.rowId));
      if (!existing) {
        result.cellErrors.row = ['This row is not in the selected plan.'];
        continue;
      }
    }
    if (existing?.pendingEdit?.status === 'applying' && !applyEditRequest) {
      result.status = 'locked';
      result.cellErrors.row = ['An approver is applying the edit request on this post. Try again in a moment.'];
      continue;
    }
    // A new request on a row that has one replaces it: the open request's cells are kept unless
    // this edit changes them (a delete request is replaced by the edit).
    if (existing?.rowStatus === 'approved' && !applyEditRequest && existing.pendingEdit?.kind === 'edit' && existing.pendingEdit.cells) {
      const prev = existing.pendingEdit.cells || {};
      const merged = { ...prev, ...input.cells };
      if (prev.deadlines || input.cells.deadlines) merged.deadlines = { ...(prev.deadlines || {}), ...(input.cells.deadlines || {}) };
      input.cells = merged;
    }
    // An approved row starts from its real steps: their owners and deadlines are kept as they are
    // unless this edit changes them (automatic deadlines are never spread again).
    const approved = existing?.rowStatus === 'approved' ? await approvedRowBaseline(existing) : null;
    if (approved) existing = approved.existing;
    const { errors, hints, ignoredCells, resolved, draft } = parseGridRowInput(input.cells, existing, people, { month });
    if (Object.keys(hints).length) result.hints = hints;
    result.ignoredCells = ignoredCells;
    result.resolved = resolved;
    Object.assign(result.cellErrors, errors);
    if (!draft.pipelineInfo || !draft.postingDate) continue;

    // Autofill only what is blank (owners) using the existing autofill rules.
    // Auto owners are picked again only when the date, type or workflow changed (or a step has
    // none): editing the topic or a remark never reshuffles them.
    const needsSuggestion = !approved && needsOwnerSuggestion(draft, existing);
    // Workload is read once per request; earlier rows of this batch still count, in row order.
    if (needsSuggestion && !autofillContext) autofillContext = await buildAutofillContext({ calendar: plan?.calendar || calendar });
    const suggestion = needsSuggestion
      ? await autofillRowPlan({
          type: draft.type,
          postingDate: new Date(`${draft.postingDate}T00:00:00.000Z`),
          needsScript: draft.needsScript,
          needsShoot: draft.needsShoot,
          needsContent: draft.needsContent,
          customStages: draft.customStages,
          currentPlanRows: [...existingRows, ...built.map((b) => b.doc)],
          context: autofillContext,
        })
      : null;
    const stagePlan = buildStagePlan(draft, existing, suggestion, today);
    const approvedEdit = approved ? checkApprovedEdit(approved, draft, stagePlan, result, input.cells) : null;
    if (approved && !approvedEdit) continue;
    const postStage = stagePlan.find((s) => s.stageKey === 'Post');
    // Autofill picks Post owners from every SM Manager; only this calendar's posters may own it
    // (none active: the Post step waits unowned). A manual pick is kept as typed.
    if (postStage && postStage.ownerId && postStage.ownerSource !== 'manual' && !posterIds.has(String(postStage.ownerId))) {
      postStage.ownerId = defaultPoster ? String(defaultPoster._id) : null;
    }
    const postingOwnerId = draft.pipelineInfo.hasPostStage
      ? postStage?.ownerId || (existing?.postingOwnerId ? String(existing.postingOwnerId) : null) || (defaultPoster ? String(defaultPoster._id) : null)
      : null;

    const brief = draft.brief || (existing ? '' : `Brief for ${draft.topic}`);
    built.push({
      result,
      existing,
      approvedEdit,
      cells: input.cells,
      reason: input.reason,
      doc: {
        postingDate: new Date(`${draft.postingDate}T00:00:00.000Z`),
        postingTime: draft.publishTime,
        topic: draft.topic,
        type: draft.type,
        contentType: draft.type,
        calendar,
        programOrEvent: draft.programOrEvent,
        brief,
        referenceLink: draft.referenceLink,
        priority: draft.priority,
        postingOwnerId,
        needsScript: draft.needsScript,
        needsShoot: draft.needsShoot,
        needsContent: draft.needsContent,
        customStages: draft.type === 'Other' ? draft.customStages : undefined,
        sourceVideoLink: draft.sourceVideoLink,
        contentLink: draft.contentLink,
        remarks: draft.remarks,
        stagePlan,
        pipeline: draft.pipelineInfo.pipeline,
        hasPostStage: draft.pipelineInfo.hasPostStage,
      },
    });
  }

  // One validation pass with the existing rules. Untouched plan rows go first as context
  // so a pasted duplicate is flagged on the new row, not the saved one.
  // They are compared for duplicates only, each with the row number the grid shows; new rows follow.
  const updatedIds = new Set(built.filter((b) => b.existing).map((b) => String(b.existing._id)));
  const ordered = inGridOrder(existingRows);
  const gridRowById = new Map(ordered.map((r) => [String(r._id), r.gridRow]));
  const context = ordered.filter((r) => !updatedIds.has(String(r._id))).map((r, i) => ({ ...r, rowNumber: `ctx-${i}`, contextOnly: true }));
  const incoming = built.map((b, i) => ({
    ...b.doc,
    rowNumber: `in-${i}`,
    gridRow: b.existing ? gridRowById.get(String(b.existing._id)) : ordered.length + i + 1,
  }));
  const { periodStart, periodEnd } = monthPeriod(month);
  const validation = await validatePlanAndRows({
    plan: { kind: 'monthly', periodStart, periodEnd },
    rows: [...context, ...incoming].sort((a, b) => a.gridRow - b.gridRow),
    isSubmitting: false,
    // A preview or several rows at once: the over-limit warning says it counts them.
    batch: Boolean(body.dryRun) || inputs.length > 1,
  });
  const batchWarnings = [];
  for (const e of validation.errors) {
    const m = /^in-(\d+)$/.exec(String(e.rowNumber));
    if (!m) continue;
    const b = built[Number(m[1])];
    const r = b.result;
    // An approved row's unchanged dates and owners are history (a past deadline, a posted date).
    if (b.approvedEdit?.unchangedFields.has(e.field)) continue;
    // The duplicate rule is for creating rows: an approved row's edit request is not checked for it.
    if (b.approvedEdit && e.code === 'DUPLICATE_ROW') continue;
    {
      // The posting owner and the Post step owner share one cell: one message, not two.
      const list = (r.cellErrors[mapValidationField(e.field)] ||= []);
      if (!list.includes(e.message)) list.push(e.message);
    }
  }
  for (const w of validation.warnings) {
    const m = /^in-(\d+)$/.exec(String(w.rowNumber));
    if (m) built[Number(m[1])].result.warnings.push({ field: mapValidationField(w.field), code: w.code, message: w.message });
    else if (!String(w.rowNumber).startsWith('ctx-')) batchWarnings.push({ code: w.code, message: w.message });
  }

  const valid = built.filter((b) => Object.keys(b.result.cellErrors).length === 0);
  let planCreated = false;
  if (!body.dryRun && valid.length > 0) {
    if (!plan) {
      // First valid row creates the draft for this calendar + month.
      const created = await createPlan(
        { calendar, kind: 'monthly', month, periodStart, periodEnd, title: getDefaultPlanTitle(periodStart, calendar) },
        user
      );
      plan = await CalendarPlan.findById(created._id).lean();
      planCreated = true;
    }
    for (const b of valid) {
      if (b.existing && b.approvedEdit && !applyEditRequest) {
        // The SM Manager's change to an approved row: stored as a request, nothing applied yet.
        if (!describeApprovedChanges(b.existing, b.doc, b.approvedEdit, people).length) {
          b.result.status = 'unchanged';
          b.result.rowId = String(b.existing._id);
          delete b.result.input;
          continue;
        }
        b.result.editRequest = await storeRowEditRequest(
          b.existing,
          { kind: 'edit', cells: b.cells, changes: describeApprovedChanges(b.existing, b.doc, b.approvedEdit, people), reason: b.reason, source: body.source || 'grid' },
          user
        );
        b.result.rowId = String(b.existing._id);
        b.result.status = 'edit_requested';
        delete b.result.input;
        continue;
      } else if (b.existing && b.approvedEdit) {
        // A workflow change replaces the steps: the row's step claim is taken before anything is
        // changed. While another call is creating this row's steps, nothing is saved and the
        // decision is refused (409 STEPS_IN_PROGRESS, "try again in a moment"); the request stays.
        const claim = b.approvedEdit.regenerate ? (await claimRowSteps(b.existing._id)) || (await waitForRowClaim(b.existing._id)) : null;
        if (b.approvedEdit.regenerate && !claim) throw new StepsInProgressError(b.doc.topic || b.existing.topic);
        try {
          await ContentPiece.updateOne({ _id: b.existing._id }, { $set: b.doc });
          b.result.rowId = String(b.existing._id);
          try {
            await applyApprovedEdit(b.existing, b.doc, b.approvedEdit, user, { claim });
          } catch (err) {
            b.result.warnings.push({ field: 'row', code: 'STEPS_NOT_UPDATED', message: `Saved, but its steps were not all updated: ${err.reason || err.message}` });
          }
        } finally {
          await releaseRowSteps(claim);
        }
      } else if (b.existing) {
        await ContentPiece.updateOne({ _id: b.existing._id }, { $set: b.doc });
        b.result.rowId = String(b.existing._id);
      } else {
        const piece = await ContentPiece.create({
          ...b.doc,
          planId: plan._id,
          rowStatus: 'draft',
          createdById: user._id || user.userId,
        });
        b.result.rowId = String(piece._id);
      }
      b.result.status = 'saved';
      delete b.result.input;
    }
    await logActivity({
      entityType: 'calendar_plan',
      entityId: plan._id,
      actor: user,
      action: 'calendar_plan.grid_rows_saved',
      metadata: {
        created: valid.filter((b) => !b.existing).length,
        updated: valid.filter((b) => b.existing).length,
        invalid: results.length - valid.length,
        pasted: Boolean(paste),
      },
    });
  } else if (body.dryRun) {
    for (const b of valid) b.result.status = 'valid';
  }

  // Return saved rows in grid shape so the client can refresh cells.
  if (plan && valid.length > 0 && !body.dryRun) {
    const savedIds = new Set(valid.map((b) => b.result.rowId));
    const gridRows = await loadGridRows(plan._id);
    for (const g of gridRows) {
      if (!savedIds.has(g.rowId)) continue;
      const r = results.find((x) => x.rowId === g.rowId);
      if (r) r.row = g;
    }
  }

  const requests = results.filter((r) => r.status === 'edit_requested').map((r) => r.editRequest);
  return {
    // A change to an approved row was stored as a request (not applied): the first one, and all.
    editRequested: requests.length > 0,
    request: requests[0] || null,
    requests,
    calendar,
    month,
    dryRun: Boolean(body.dryRun),
    planCreated,
    plan: plan ? (await summarizePlans([plan]))[0] : null,
    paste,
    counts: {
      total: results.length,
      saved: results.filter((r) => r.status === 'saved').length,
      valid: results.filter((r) => r.status === 'valid').length,
      invalid: results.filter((r) => r.status === 'invalid').length,
      locked: results.filter((r) => r.status === 'locked').length,
      // Changes to approved rows sent to the approver as edit requests.
      requested: results.filter((r) => r.status === 'edit_requested').length,
    },
    results,
    warnings: batchWarnings,
  };
}

/**
 * A plan file (Excel or CSV) as grid rows: { clientKey, cells } per row. New 18-column files match
 * owners by exact name; older 23-column files keep working (owner emails are resolved here).
 */
export async function fileToGridRows(buffer, mimetype = '') {
  if (!buffer || !buffer.length) throw httpError(400, 'FILE_REQUIRED', 'Choose an Excel or CSV file.');
  const parsed = await parseBufferToGridInput(buffer, mimetype);
  if (parsed.rows.length === 0) throw httpError(400, 'NO_ROWS', 'The file has no plan rows under the header row.');

  const emailFields = parsed.rows.flatMap((r) => Object.keys(r.cells).filter((k) => k.endsWith('Email')));
  let byEmail = new Map();
  if (emailFields.length) {
    const active = await Person.find({ role: { $in: ownerCandidateRoles() }, status: 'active' }).select('email').lean();
    byEmail = new Map(active.filter((p) => p.email).map((p) => [p.email.toLowerCase(), String(p._id)]));
  }
  const rows = parsed.rows.map((r) => {
    const cells = { ...r.cells };
    for (const k of Object.keys(cells)) {
      if (!k.endsWith('Email')) continue;
      const field = k.slice(0, -'Email'.length);
      const id = byEmail.get(String(cells[k]).toLowerCase());
      if (id) cells[`${field}Id`] = id;
      else cells[field] = cells[k]; // reported as an unmatched owner on that cell
      delete cells[k];
    }
    return { clientKey: `file-row-${r.rowIndex}`, cells };
  });

  return { parsed, rows };
}

/**
 * Upload a plan file into the grid. New 18-column files match owners by exact name;
 * older 23-column files keep working (owner emails are resolved to people here).
 * Same results shape as saveGridRows; use dryRun first to show the preview.
 */
export async function uploadGridFile({ buffer, mimetype = '', calendar = 'sm', month, planId, dryRun = false }, user) {
  if (!editsPlans(user)) {
    throw httpError(403, 'FORBIDDEN_ROLE', 'Only the SM Manager edits plan rows. Approvers approve them or request changes.');
  }
  const { parsed, rows } = await fileToGridRows(buffer, mimetype);
  const result = await saveGridRows({ calendar, month, planId, dryRun, rows }, user);
  return { ...result, upload: { layout: parsed.layout, rowCount: rows.length, unusedColumns: parsed.unusedColumns || [] } };
}

export const __test = { findMonthPlans, mapValidationField, ymdInAppTz };
