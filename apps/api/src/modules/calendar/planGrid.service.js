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
} from '@mmp/shared';
import { markAwaitingReview } from '../workItems/reviewState.js';
import { CalendarPlan } from './plan.model.js';
import { ContentPiece } from './contentPiece.model.js';
import { WorkItem } from '../workItems/model.js';
import { Submission } from '../submissions/model.js';
import { Person } from '../people/model.js';
import { logActivity } from '../activity/service.js';
import { autofillRowPlan, buildAutofillContext } from './autofill.service.js';
import { validatePlanAndRows } from './validation.js';
import { buildRuleContext } from './ruleContext.js';
import { createPlan, getDefaultPlanTitle } from './plan.service.js';
import { parseBufferToGridInput } from './import.service.js';
import * as access from '../../lib/accessResolver.js';
import { hasPermission, ownerCandidateRoles } from '../../lib/roleAccess.js';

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
    const keepStored = sp?.dueDate && (sp.dueDateSource === 'manual' || piece.rowStatus === 'approved' || piece.stagesGenerated);
    stepDeadlines[s] = keepStored ? dateKeyOf(sp.dueDate) : autoKeys[s] || dateKeyOf(sp?.dueDate) || '';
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
    editable: piece.rowStatus !== 'approved',
    // Delete is allowed until any of the row's steps has started (the API checks again on delete).
    deletable: !workItems.some((w) => w.started),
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

async function loadGridRows(planId) {
  const pieces = await ContentPiece.find({ planId })
    .populate('postingOwnerId', 'name')
    .populate('stagePlan.ownerId', 'name')
    .sort({ postingDate: 1, createdAt: 1 })
    .lean();
  const workItems = await WorkItem.find({ contentPieceId: { $in: pieces.map((p) => p._id) } })
    .select('contentPieceId stageKey status revisions isSkipped isLocked approvedAt postedAt startedAt')
    .lean();
  await markAwaitingReview(workItems);
  // Same "started" rule as plan and row delete: left Not Started, has a start time, or has a submission.
  const submitted = workItems.length
    ? new Set((await Submission.distinct('workItemId', { workItemId: { $in: workItems.map((w) => w._id) } })).map(String))
    : new Set();
  const byPiece = new Map();
  for (const w of workItems) {
    w.started = w.status !== 'Not Started' || Boolean(w.startedAt) || submitted.has(String(w._id));
    const k = String(w.contentPieceId);
    if (!byPiece.has(k)) byPiece.set(k, []);
    byPiece.get(k).push(w);
  }
  return pieces.map((p) => toGridRow(p, byPiece.get(String(p._id)) || []));
}

async function gridPermissions(user, calendar = 'sm') {
  const role = normalizeRole(user.role);
  const canEdit = hasPermission(user, 'calendar.plan');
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
  const people = perms.canEdit ? await ownerChoices(calendar) : [];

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
    permissions: { canEdit: perms.canEdit, canReview: perms.canReview && !(selected && selected.createdById === String(user._id || user.userId)), readOnly: perms.readOnly },
    // Who approves this calendar's plans now (its configured plan approvers, or the fallback).
    planApprovers: (await access.planApproversFor({ calendar })).people.map((p) => p.preferredName || p.name).filter(Boolean),
    people,
    // What the browser needs to run the shared rules live (same as the API's checks on save):
    // today (IST), who may own each step here, and everyone's workload for the over-limit warning.
    ruleContext: perms.canEdit ? await buildRuleContext({ calendars: [calendar] }) : null,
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

/**
 * POST grid rows: create/update rows from cells or pasted text.
 * body: { calendar, month, planId?, rows?: [{ clientKey?, rowId?, cells }], tsv?, startColumn?, dryRun? }
 */
export async function saveGridRows(body = {}, user) {
  const perms = await gridPermissions(user);
  if (!perms.canEdit) {
    throw httpError(403, 'FORBIDDEN_ROLE', 'Only SM Manager and Admin can create or edit plans.');
  }
  const calendar = body.calendar || 'sm';
  const month = body.month;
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
  if (inputs.length > GRID_MAX_ROWS) throw httpError(400, 'TOO_MANY_ROWS', `Paste at most ${GRID_MAX_ROWS} rows at a time.`);

  // Target plan: given, the only one for the month, or none yet. Never pick between duplicates.
  const monthPlans = await findMonthPlans(calendar, month);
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
      if (existing.rowStatus === 'approved') {
        result.status = 'locked';
        result.cellErrors.row = ['Approved rows cannot be edited.'];
        continue;
      }
    }
    const { errors, hints, ignoredCells, resolved, draft } = parseGridRowInput(input.cells, existing, people, { month });
    if (Object.keys(hints).length) result.hints = hints;
    result.ignoredCells = ignoredCells;
    result.resolved = resolved;
    Object.assign(result.cellErrors, errors);
    if (!draft.pipelineInfo || !draft.postingDate) continue;

    // Autofill only what is blank (owners) using the existing autofill rules.
    // Auto owners are picked again only when the date, type or workflow changed (or a step has
    // none): editing the topic or a remark never reshuffles them.
    const needsSuggestion = needsOwnerSuggestion(draft, existing);
    // Workload is read once per request; earlier rows of this batch still count, in row order.
    if (needsSuggestion && !autofillContext) autofillContext = await buildAutofillContext({ calendar: plan?.calendar || calendar });
    const suggestion = needsSuggestion
      ? await autofillRowPlan({
          type: draft.type,
          postingDate: new Date(`${draft.postingDate}T00:00:00.000Z`),
          needsScript: draft.needsScript,
          needsShoot: draft.needsShoot,
          needsContent: draft.needsContent,
          currentPlanRows: [...existingRows, ...built.map((b) => b.doc)],
          context: autofillContext,
        })
      : null;
    const stagePlan = buildStagePlan(draft, existing, suggestion, today);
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
  const updatedIds = new Set(built.filter((b) => b.existing).map((b) => String(b.existing._id)));
  const context = existingRows.filter((r) => !updatedIds.has(String(r._id))).map((r, i) => ({ ...r, rowNumber: `ctx-${i}` }));
  const { periodStart, periodEnd } = monthPeriod(month);
  const validation = await validatePlanAndRows({
    plan: { kind: 'monthly', periodStart, periodEnd },
    rows: [...context, ...built.map((b, i) => ({ ...b.doc, rowNumber: `in-${i}` }))],
    isSubmitting: false,
    // A preview or several rows at once: the over-limit warning says it counts them.
    batch: Boolean(body.dryRun) || inputs.length > 1,
  });
  const batchWarnings = [];
  for (const e of validation.errors) {
    const m = /^in-(\d+)$/.exec(String(e.rowNumber));
    if (!m) continue;
    const r = built[Number(m[1])].result;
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
      if (b.existing) {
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

  return {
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
  const perms = await gridPermissions(user);
  if (!perms.canEdit) {
    throw httpError(403, 'FORBIDDEN_ROLE', 'Only SM Manager and Admin can create or edit plans.');
  }
  const { parsed, rows } = await fileToGridRows(buffer, mimetype);
  const result = await saveGridRows({ calendar, month, planId, dryRun, rows }, user);
  return { ...result, upload: { layout: parsed.layout, rowCount: rows.length } };
}

export const __test = { findMonthPlans, mapValidationField, ymdInAppTz };
