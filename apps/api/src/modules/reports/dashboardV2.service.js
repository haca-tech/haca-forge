import mongoose from 'mongoose';
import {
  CALENDAR_KEYS,
  NOW_BOARD_STAGES,
  PAUSE_REASON_LABELS,
  PLANNED_ROW_STATUSES,
  ROLE_LABELS,
  addDaysKey,
  completedBetween,
  dateKeyOf,
  formatShortDate,
  getCalendarDefinition,
  groupStepsByRow,
  istDayDiff,
  keyToStoredDate,
  liveSteps,
  monthPeriod,
  nowCounts,
  nowOpenSteps,
  periodRange,
  planMonthKey,
  plannedWorkStatus,
  rootCause,
  stuckAt,
  stuckAtText,
  summarize,
  todayKey,
  WORK_ITEM_STATUSES,
} from '@mmp/shared';
import { ContentPiece } from '../calendar/contentPiece.model.js';
import { CalendarPlan } from '../calendar/plan.model.js';
import { WorkItem } from '../workItems/model.js';
import { PauseRequest } from '../workItems/pauseRequest.model.js';
import { Submission, SubmissionComment, Rating } from '../submissions/model.js';
import { ActivityEvent } from '../activity/model.js';
import { AccessRequest } from '../access/model.js';
import { Person } from '../people/model.js';
import { loadEngineInput } from './v2.service.js';
import { calendarQuery, carriedOverStepIds, currentMonthKey, parseMonth, piecesInMonth, plannedRowCount } from './monthScope.js';
import { planApproverCalendars } from '../reviewHub/service.js';
import { WORKLOAD_ROLES, workloadByPerson } from '../workload/service.js';
import * as access from '../../lib/accessResolver.js';
import { hasPermission, isReadOnly, isSuperuser } from '../../lib/roleAccess.js';

/**
 * Dashboard v2 (D1): a live "right now" view on the reports engine's definitions
 * (@mmp/shared reports.ts), so its numbers match Reports. Phase DM: one calendar month at a time
 * (?month=, default the current IST month; monthScope.js): every approved row of that month with
 * an open step, a step finished since yesterday (IST) or a publish date in the next days. Skipped
 * steps are ignored; all dates are IST days; names only (never contact details); nothing is
 * totalled or ranked per person. The old dashboard API was removed in D4.
 *
 * Queries: one per collection for the view (WorkItem twice: the ids of works in play, then the
 * engine loader's steps of those works), never one per row or step.
 */

const DAY = 86400000;
const FINISHED = ['Approved', 'Published'];
const OPEN_STATUSES = WORK_ITEM_STATUSES.filter((st) => !FINISHED.includes(st));
const PIECE_FIELDS = 'topic contentType calendar postingDate rowStatus hasPostStage publishedAt planId';
export const ATTENTION_MAX = 20;
export const BOARD_MAX = 15;
export const COMING_UP_DAYS = 3;
export const COMING_UP_MAX = 20;
export const LIST_MAX = 200;
export const TODO_MAX = 20;
export const FEEDBACK_MAX = 5;
export const LIST_KEYS = ['due_today', 'overdue_now', 'waiting_approval', 'blocked_or_paused', 'posting_today'];

const idOf = (v) => String(v?._id || v || '');
const userIdOf = (u) => idOf(u?._id || u?.id || u?.userId);
const badRequest = (field, message) => Object.assign(new Error(message), { statusCode: 400, code: 'INVALID_PARAMS', details: { field } });
const daysSince = (now, at) => (at ? Math.max(0, istDayDiff(now, at) ?? 0) : 0);
const short = (text, max = 140) => {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
};

/** calendar=all (default) or a calendar key; anything else 400. */
export function parseCalendar(query = {}) {
  const calendar = query.calendar === undefined || query.calendar === '' ? 'all' : String(query.calendar);
  if (calendar !== 'all' && !CALENDAR_KEYS.includes(calendar)) throw badRequest('calendar', `calendar must be all or one of ${CALENDAR_KEYS.join(', ')}.`);
  return calendar;
}

const inCalendar = (calendar, value) => calendar === 'all' || (value || 'sm') === calendar;
const calendarName = (key) => getCalendarDefinition(key || 'sm')?.name || key || 'sm';

// ─────────────────────────────────────────────────────────────────────────────
// Loading
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The approved rows in play now and their engine input: rows with an open live step, a step
 * changed since yesterday (IST; finished steps are stamped when approved or posted), or a publish
 * date from today to today + COMING_UP_DAYS. Phase DM: with a month, only that month's rows
 * (monthScope.js: the plan's month, else the posting date's).
 */
export async function loadNow(calendar, now, month = null) {
  const today = todayKey(now);
  const since = new Date(keyToStoredDate(addDaysKey(today, -1)).getTime() - DAY);
  const pieceIds = await WorkItem.distinct('contentPieceId', {
    isSkipped: { $ne: true },
    // Phase PERF: open as $in (indexed) instead of $nin; the second branch keeps any status
    // outside the list (old data, none expected) counted as open, exactly as $nin did.
    $or: [{ status: { $in: OPEN_STATUSES } }, { status: { $nin: WORK_ITEM_STATUSES } }, { updatedAt: { $gte: since } }],
  });
  const and = [
    { rowStatus: 'approved' },
    {
      $or: [
        { _id: { $in: pieceIds.filter(Boolean) } },
        { postingDate: { $gte: new Date(keyToStoredDate(today).getTime() - DAY), $lt: new Date(keyToStoredDate(addDaysKey(today, COMING_UP_DAYS + 1)).getTime() + DAY) } },
      ],
    },
  ];
  const cal = calendarQuery(calendar);
  if (cal) and.push(cal);
  const pieces = await ContentPiece.find({ $and: and }).select(PIECE_FIELDS).lean();
  return loadFromPieces(month ? await piecesInMonth(pieces, month, now) : pieces, now);
}

/** The engine input for these pieces (tests call it with a scenario's own pieces). */
export async function loadFromPieces(pieces, now = new Date()) {
  const input = await loadEngineInput(pieces, { now, access: { mode: 'full' } });
  const titles = new Map((input.rawSteps || []).map((s) => [idOf(s), s.title || '']));
  return { ...input, stepsByRow: groupStepsByRow(input.steps), rowById: new Map(input.rows.map((r) => [r.id, r])), titles };
}

/** Why a step is on a list: where its work is stuck when that is this step, else the work's root cause. */
function reasonOf(ctx, rowId, stepId, now) {
  const steps = ctx.stepsByRow.get(rowId) || [];
  const st = stuckAt(steps, now);
  if (st && st.stepId === stepId) return stuckAtText(st);
  const row = ctx.rowById.get(rowId);
  const plan = row?.planId ? ctx.plans.get(row.planId) || null : null;
  return rootCause(steps, plan, now).root?.text || '';
}

const stepItem = (x) => ({
  workId: x.row.id,
  stepId: x.step.id,
  stage: x.step.stageKey,
  topic: x.row.topic || '',
  calendar: x.row.calendar || 'sm',
  ownerName: x.step.ownerName || null,
  due: x.due,
  state: x.state,
  overdueDays: x.overdueDays,
  started: dateKeyOf(x.step.startedAt),
  locked: Boolean(x.step.isLocked),
});

const byUrgency = (a, b) =>
  b.overdueDays - a.overdueDays ||
  String(a.due || '9999').localeCompare(String(b.due || '9999')) ||
  String(a.topic).localeCompare(String(b.topic)) ||
  String(a.stepId).localeCompare(String(b.stepId));

const capped = (list, max) => ({ items: list.slice(0, max), total: list.length });

// ─────────────────────────────────────────────────────────────────────────────
// The parts
// ─────────────────────────────────────────────────────────────────────────────

/** The steps (or works, for posting_today) behind each right-now figure. */
function listOf(key, ctx, open, now) {
  const today = todayKey(now);
  if (key === 'posting_today') {
    return ctx.rows
      .filter((r) => dateKeyOf(r.postingDate) === today)
      .map((r) => {
        const st = stuckAt(ctx.stepsByRow.get(r.id) || [], now);
        return { workId: r.id, topic: r.topic || '', calendar: r.calendar || 'sm', publishDate: today, completed: isCompletedEarlier(r, ctx), stuckAt: st ? stuckAtText(st) : null };
      })
      .sort((a, b) => Number(a.completed) - Number(b.completed) || a.topic.localeCompare(b.topic) || a.workId.localeCompare(b.workId));
  }
  const pick = {
    due_today: (x) => !x.step.isLocked && x.due === today,
    overdue_now: (x) => x.overdueDays > 0,
    waiting_approval: (x) => x.state === 'waiting_approval',
    blocked_or_paused: (x) => x.state === 'blocked' || x.state === 'paused',
  }[key];
  const list = open.filter(pick).map((x) => ({ ...stepItem(x), waitDays: x.waitDays, reason: reasonOf(ctx, x.row.id, x.step.id, now) }));
  if (key === 'waiting_approval') return list.sort((a, b) => (b.waitDays ?? 0) - (a.waitDays ?? 0) || byUrgency(a, b));
  return list.sort(byUrgency);
}

/** Completed before today (posted early): the engine's completion, any date. */
function isCompletedEarlier(row, ctx) {
  return completedBetween([row], ctx.stepsByRow.get(row.id) || [], '0000-01-01', '9999-12-31').length > 0;
}

function boardOf(open) {
  const stages = NOW_BOARD_STAGES.map((stage) => {
    const list = open.filter((x) => !x.step.isLocked && x.step.stageKey === stage).map(stepItem).sort(byUrgency);
    return { stage, count: list.length, ...capped(list, BOARD_MAX) };
  });
  return { stages, total: stages.reduce((n, s) => n + s.count, 0) };
}

function comingUpOf(ctx, open, now) {
  const today = todayKey(now);
  const from = addDaysKey(today, 1);
  const to = addDaysKey(today, COMING_UP_DAYS);
  const steps = open
    .filter((x) => x.due && x.due >= from && x.due <= to)
    .map(stepItem)
    .sort((a, b) => a.due.localeCompare(b.due) || a.topic.localeCompare(b.topic) || a.stepId.localeCompare(b.stepId));
  const posts = ctx.rows
    .filter((r) => {
      const k = dateKeyOf(r.postingDate);
      return k && k >= from && k <= to;
    })
    .map((r) => ({ workId: r.id, topic: r.topic || '', calendar: r.calendar || 'sm', publishDate: dateKeyOf(r.postingDate), completed: isCompletedEarlier(r, ctx) }))
    .sort((a, b) => a.publishDate.localeCompare(b.publishDate) || a.topic.localeCompare(b.topic) || a.workId.localeCompare(b.workId));
  return { from, to, steps: capped(steps, COMING_UP_MAX), posts: capped(posts, COMING_UP_MAX) };
}

function justCompletedOf(ctx, now) {
  const today = todayKey(now);
  const yesterday = addDaysKey(today, -1);
  const list = completedBetween(ctx.rows, ctx.steps, yesterday, today)
    .map(({ row, at, onTime }) => ({ workId: row.id, topic: row.topic || '', calendar: row.calendar || 'sm', completedDate: at, day: at === today ? 'today' : 'yesterday', onTime, publishDate: dateKeyOf(row.postingDate) }))
    .sort((a, b) => b.completedDate.localeCompare(a.completedDate) || a.topic.localeCompare(b.topic) || a.workId.localeCompare(b.workId));
  return { today: list.filter((w) => w.day === 'today').length, yesterday: list.filter((w) => w.day === 'yesterday').length, items: list };
}

/** How many people are at or over their active-step limit (the Workload page's figures). A number only. */
async function atLimitCount(now) {
  const people = await Person.find({ status: 'active', role: { $in: WORKLOAD_ROLES } }).select('activeStepLimit').lean();
  const loads = await workloadByPerson(people, now);
  let n = 0;
  for (const w of loads.values()) if (w.dueThisWeek >= w.limit) n += 1;
  return n;
}

/**
 * Planned work (the dashboard's Planned work calendar): one item per planned work whose go-live day (its posting date,
 * IST) is in the month, with its status (plannedWorkStatus, @mmp/shared). The rows are the ones the
 * `planned` count uses (submitted, sent back or approved; drafts are not planned and deleted rows
 * are gone), on the calendar filter. Unlike `planned`, a row counts in the month it goes live, not
 * the month of its plan; carried-over steps of earlier months are not part of it. Read-only: two
 * queries (the rows, then their steps).
 */
export async function plannedWorkOf(month, { calendar = 'all' } = {}) {
  const { periodStart, periodEnd } = monthPeriod(month);
  const and = [
    { rowStatus: { $in: [...PLANNED_ROW_STATUSES] } },
    { postingDate: { $gte: new Date(periodStart.getTime() - DAY), $lte: new Date(periodEnd.getTime() + DAY) } },
  ];
  const cal = calendarQuery(calendar);
  if (cal) and.push(cal);
  const pieces = (await ContentPiece.find({ $and: and }).select('topic contentType postingDate').lean()).filter((p) => (dateKeyOf(p.postingDate) || '').slice(0, 7) === month);
  if (!pieces.length) return [];
  const steps = await WorkItem.find({ contentPieceId: { $in: pieces.map((p) => p._id) } })
    .select('contentPieceId stageKey stageOrder status isSkipped startedAt submittedAt')
    .lean();
  const byPiece = new Map();
  for (const s of steps) {
    const k = idOf(s.contentPieceId);
    if (!byPiece.has(k)) byPiece.set(k, []);
    byPiece.get(k).push(s);
  }
  return pieces
    .map((p) => ({ id: idOf(p), title: p.topic || '', type: p.contentType || '', goLiveDate: dateKeyOf(p.postingDate), status: plannedWorkStatus(byPiece.get(idOf(p)) || []) }))
    .sort((a, b) => a.goLiveDate.localeCompare(b.goLiveDate) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
}

// ─────────────────────────────────────────────────────────────────────────────
// Attention: this viewer's items only
// ─────────────────────────────────────────────────────────────────────────────

/** What this viewer's attention list covers. */
export function attentionScope(user) {
  const admin = isSuperuser(user);
  const readOnly = !admin && isReadOnly(user);
  const approver = !admin && !readOnly && hasPermission(user, 'review.decide');
  const planner = !admin && !readOnly && hasPermission(user, 'calendar.plan');
  return {
    readOnly,
    decisions: admin || approver || readOnly,
    operations: admin || planner || readOnly,
    ownRequests: admin || planner,
    accessRequests: admin && hasPermission(user, 'user.approve'),
    routed: admin || approver,
  };
}

const KIND_ORDER = ['review', 'plan_approval', 'edit_request', 'delete_request', 'move_request', 'pause_request', 'access_request', 'request_sent_back', 'unowned_step', 'overdue_step', 'post_due'];

async function attentionOf(user, ctx, open, calendar, now, max = ATTENTION_MAX, month = null) {
  const me = userIdOf(user);
  const scope = attentionScope(user);
  const today = todayKey(now);
  const tomorrow = addDaysKey(today, 1);
  const items = [];
  const seenSteps = new Set();
  const add = (item) => {
    if (item.stepId) {
      if (seenSteps.has(item.stepId)) return;
      seenSteps.add(item.stepId);
    }
    items.push({ workId: null, stepId: null, stage: null, topic: '', calendar: null, ownerName: null, days: 0, reason: '', link: '', at: null, ...item, readOnly: scope.readOnly });
  };
  const fromStep = (x, extra) => ({
    workId: x.row.id,
    stepId: x.step.id,
    stage: x.step.stageKey,
    topic: x.row.topic || '',
    calendar: x.row.calendar || 'sm',
    ownerName: x.step.ownerName || null,
    ...extra,
  });

  // Requests and plans: one ContentPiece and one CalendarPlan query for every kind.
  const needRequests = scope.decisions || scope.ownRequests;
  const requestRows = needRequests
    ? await ContentPiece.find({ $or: [{ rowStatus: { $in: ['submitted', 'changes_requested'] } }, { 'pendingEdit.status': { $in: ['pending', 'changes_requested'] } }] })
        .select('planId topic calendar rowStatus updatedAt pendingEdit.status pendingEdit.kind pendingEdit.reason pendingEdit.requestedById pendingEdit.requestedAt pendingEdit.comment pendingEdit.commentAt')
        .lean()
    : [];
  const plans = needRequests
    ? await CalendarPlan.find({ $or: [{ _id: { $in: [...new Set(requestRows.map((r) => idOf(r.planId)).filter(Boolean))] } }, { 'pendingMove.status': { $in: ['pending', 'changes_requested'] } }] })
        .select('code title calendar kind createdById submittedAt pendingMove periodStart')
        .lean()
    : [];
  const planById = new Map(plans.map((p) => [idOf(p), p]));
  // Phase DM: plan items and row requests by their plan's month; a request with no plan is never hidden.
  const planInMonth = (plan) => !month || !plan?.periodStart || planMonthKey(plan.periodStart) === month;
  const pauses = scope.decisions ? await PauseRequest.find({ status: 'pending' }).select('workItemId ownerId reason requestedAt').lean() : [];
  const accessRequests = scope.accessRequests ? await AccessRequest.find({ status: 'pending' }).select('name requestedRole createdAt').lean() : [];
  const nameIds = new Set();
  for (const r of requestRows) if (r.pendingEdit?.requestedById) nameIds.add(idOf(r.pendingEdit.requestedById));
  for (const p of plans) {
    if (p.pendingMove?.requestedById) nameIds.add(idOf(p.pendingMove.requestedById));
    if (p.createdById) nameIds.add(idOf(p.createdById));
  }
  const names = nameIds.size ? new Map((await Person.find({ _id: { $in: [...nameIds] } }).select('name').lean()).map((p) => [idOf(p), p.name || ''])) : new Map();

  if (scope.decisions) {
    // Routed by calendar through the resolver (fallback included); read-only roles see every calendar.
    const reviewCalendars = scope.routed ? await access.decisionCalendars(user) : [...CALENDAR_KEYS];
    const approveCalendars = scope.routed ? await planApproverCalendars(user) : [...CALENDAR_KEYS];

    for (const x of open) {
      if (x.state !== 'waiting_approval' || x.step.ownerId === me) continue;
      if (!reviewCalendars.includes(x.row.calendar || 'sm')) continue;
      add(fromStep(x, { kind: 'review', days: x.waitDays ?? 0, reason: reasonOf(ctx, x.row.id, x.step.id, now), link: `/feedback?tab=waiting&step=${x.step.id}` }));
    }

    const stepById = new Map(open.map((x) => [x.step.id, x]));
    for (const p of pauses) {
      const x = stepById.get(idOf(p.workItemId));
      if (!x || idOf(p.ownerId) === me || x.step.ownerId === me) continue;
      if (!reviewCalendars.includes(x.row.calendar || 'sm')) continue;
      add(fromStep(x, { kind: 'pause_request', days: daysSince(now, p.requestedAt), at: p.requestedAt, reason: `Pause requested: ${PAUSE_REASON_LABELS[p.reason] || p.reason}`, link: `/feedback?tab=pauses&step=${x.step.id}` }));
    }

    // Plans waiting for approval (submitted rows), one item per plan; never the approver's own plan.
    const submittedByPlan = new Map();
    for (const r of requestRows) {
      if (r.rowStatus !== 'submitted') continue;
      const key = idOf(r.planId);
      submittedByPlan.set(key, (submittedByPlan.get(key) || 0) + 1);
    }
    for (const [planId, count] of submittedByPlan) {
      const plan = planById.get(planId);
      const cal = plan?.calendar || 'sm';
      if (!plan || !planInMonth(plan) || !inCalendar(calendar, cal) || !approveCalendars.includes(cal) || idOf(plan.createdById) === me) continue;
      add({
        kind: 'plan_approval',
        planId,
        topic: plan.title || plan.code || '',
        calendar: cal,
        ownerName: names.get(idOf(plan.createdById)) || null,
        days: daysSince(now, plan.submittedAt),
        at: plan.submittedAt || null,
        reason: `${count} ${count === 1 ? 'row' : 'rows'} waiting for plan approval`,
        link: '/calendar?tab=plans',
      });
    }

    for (const r of requestRows) {
      const pe = r.pendingEdit;
      if (pe?.status !== 'pending' || idOf(pe.requestedById) === me) continue;
      const plan = planById.get(idOf(r.planId));
      const cal = plan?.calendar || r.calendar || 'sm';
      if (!planInMonth(plan) || !inCalendar(calendar, cal) || !approveCalendars.includes(cal)) continue;
      const kind = pe.kind === 'delete' ? 'delete_request' : 'edit_request';
      add({
        kind,
        workId: idOf(r),
        planId: idOf(r.planId),
        topic: r.topic || '',
        calendar: cal,
        ownerName: names.get(idOf(pe.requestedById)) || null,
        days: daysSince(now, pe.requestedAt),
        at: pe.requestedAt || null,
        reason: `${kind === 'delete_request' ? 'Delete' : 'Edit'} requested: ${short(pe.reason)}`,
        link: `/feedback?request=row-${idOf(r)}`,
      });
    }
    for (const plan of plans) {
      const pm = plan.pendingMove;
      const cal = plan.calendar || 'sm';
      if (pm?.status !== 'pending' || idOf(pm.requestedById) === me) continue;
      if (!planInMonth(plan) || !inCalendar(calendar, cal) || !approveCalendars.includes(cal)) continue;
      add({
        kind: 'move_request',
        planId: idOf(plan),
        topic: plan.title || plan.code || '',
        calendar: cal,
        ownerName: names.get(idOf(pm.requestedById)) || null,
        days: daysSince(now, pm.requestedAt),
        at: pm.requestedAt || null,
        reason: `Move to ${calendarName(pm.calendar)} requested: ${short(pm.reason)}`,
        link: `/feedback?request=move-${idOf(plan)}`,
      });
    }
  }

  for (const a of accessRequests) {
    add({ kind: 'access_request', ownerName: a.name || '', days: daysSince(now, a.createdAt), at: a.createdAt || null, reason: `Access requested as ${ROLE_LABELS[a.requestedRole] || a.requestedRole}`, link: '/admin/access-requests' });
  }

  if (scope.ownRequests) {
    for (const r of requestRows) {
      const pe = r.pendingEdit;
      if (pe?.status !== 'changes_requested' || idOf(pe.requestedById) !== me) continue;
      const plan = planById.get(idOf(r.planId));
      const cal = plan?.calendar || r.calendar || 'sm';
      if (!planInMonth(plan) || !inCalendar(calendar, cal)) continue;
      add({ kind: 'request_sent_back', workId: idOf(r), planId: idOf(r.planId), topic: r.topic || '', calendar: cal, days: daysSince(now, pe.commentAt), at: pe.commentAt || null, reason: `Changes requested on your ${pe.kind === 'delete' ? 'delete' : 'edit'} request${pe.comment ? `: ${short(pe.comment)}` : ''}`, link: `/feedback?request=row-${idOf(r)}` });
    }
    for (const plan of plans) {
      const pm = plan.pendingMove;
      const cal = plan.calendar || 'sm';
      if (pm?.status !== 'changes_requested' || idOf(pm.requestedById) !== me || !planInMonth(plan) || !inCalendar(calendar, cal)) continue;
      add({ kind: 'request_sent_back', planId: idOf(plan), topic: plan.title || plan.code || '', calendar: cal, days: daysSince(now, pm.commentAt), at: pm.commentAt || null, reason: `Changes requested on your move request${pm.comment ? `: ${short(pm.comment)}` : ''}`, link: `/feedback?request=move-${idOf(plan)}` });
    }
    // Plan rows sent back on the viewer's own plans, one item per plan.
    const sentBack = new Map();
    for (const r of requestRows) {
      if (r.rowStatus !== 'changes_requested') continue;
      const plan = planById.get(idOf(r.planId));
      if (!plan || idOf(plan.createdById) !== me || !planInMonth(plan) || !inCalendar(calendar, plan.calendar || 'sm')) continue;
      const cur = sentBack.get(idOf(plan)) || { plan, count: 0, at: null };
      cur.count += 1;
      if (r.updatedAt && (!cur.at || r.updatedAt < cur.at)) cur.at = r.updatedAt;
      sentBack.set(idOf(plan), cur);
    }
    for (const { plan, count, at } of sentBack.values()) {
      add({ kind: 'request_sent_back', planId: idOf(plan), topic: plan.title || plan.code || '', calendar: plan.calendar || 'sm', days: daysSince(now, at), at, reason: `Changes requested on ${count} ${count === 1 ? 'row' : 'rows'} of your plan`, link: '/calendar?tab=plans' });
    }
  }

  if (scope.operations) {
    for (const x of open) {
      if (!x.step.ownerId) add(fromStep(x, { kind: 'unowned_step', days: x.overdueDays, reason: `${x.step.stageKey} has no owner${x.due ? ` (due ${formatShortDate(keyToStoredDate(x.due), now)})` : ''}`, link: `/work/${x.step.id}` }));
    }
    for (const x of open) {
      if (x.overdueDays > 0) add(fromStep(x, { kind: 'overdue_step', days: x.overdueDays, reason: reasonOf(ctx, x.row.id, x.step.id, now), link: `/work/${x.step.id}` }));
    }
    for (const x of open) {
      if (x.step.stageKey === 'Post' && (x.due === today || x.due === tomorrow)) {
        add(fromStep(x, { kind: 'post_due', days: 0, reason: `Post due ${x.due === today ? 'today' : 'tomorrow'}${x.step.isLocked ? ', waiting on an earlier step' : ''}`, link: `/work/${x.step.id}` }));
      }
    }
  }

  const time = (v) => (v ? new Date(v).getTime() : Infinity);
  items.sort(
    (a, b) =>
      b.days - a.days ||
      time(a.at) - time(b.at) ||
      KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) ||
      String(a.topic).localeCompare(String(b.topic)) ||
      String(a.stepId || a.workId || a.planId || '').localeCompare(String(b.stepId || b.workId || b.planId || '')),
  );
  return { items: items.slice(0, max).map(({ at, ...rest }) => ({ ...rest, since: at ? new Date(at).toISOString() : null })), total: items.length, readOnly: scope.readOnly };
}

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/dashboard/v2 and /list
// ─────────────────────────────────────────────────────────────────────────────

/** The view from loaded input (tests call it with a scenario's own pieces). */
export async function dashboardFrom(ctx, user, { calendar = 'all', now = new Date(), attentionMax = ATTENTION_MAX, month = null, carriedOver = null, planned = null, plannedWork = null } = {}) {
  const open = nowOpenSteps(ctx.rows, ctx.steps, now);
  const counts = nowCounts(ctx.rows, ctx.steps, now);
  return {
    generatedAt: now.toISOString(),
    today: todayKey(now),
    calendar,
    // Phase DM: the month shown (null: every month, for scenario tests), the current IST month,
    // the rows planned for the month (empty-month message) and the steps carried over into it.
    month,
    currentMonth: currentMonthKey(now),
    planned,
    carriedOver,
    // The Planned work calendar: the works going live in the month (null in scenario tests).
    plannedWork,
    rightNow: {
      dueToday: { count: counts.dueToday, list: 'due_today' },
      overdueNow: { count: counts.overdueNow, list: 'overdue_now' },
      waitingApproval: { ...counts.waitingApproval, list: 'waiting_approval' },
      blockedOrPaused: { count: counts.blockedOrPaused, list: 'blocked_or_paused' },
      postingToday: { ...counts.postingToday, list: 'posting_today' },
    },
    attention: await attentionOf(user, ctx, open, calendar, now, attentionMax, month),
    board: boardOf(open),
    comingUp: comingUpOf(ctx, open, now),
    justCompleted: justCompletedOf(ctx, now),
    atLimit: await atLimitCount(now),
  };
}

export async function dashboardV2(query, user, { now = new Date() } = {}) {
  const calendar = parseCalendar(query);
  const month = parseMonth(query, now);
  const ctx = await loadNow(calendar, now, month);
  // Carried over: only into the current month (earlier months' open steps, not skipped, approved rows).
  const carriedOver = month === currentMonthKey(now) ? { count: (await carriedOverStepIds(month, { calendar })).length } : null;
  const planned = await plannedRowCount(month, { calendar });
  const plannedWork = await plannedWorkOf(month, { calendar });
  return dashboardFrom(ctx, user, { calendar, now, month, carriedOver, planned, plannedWork });
}

/** GET /api/dashboard/v2/list?key=&month=: the full list behind one right-now figure (at most LIST_MAX). */
export async function dashboardList(query, { now = new Date(), ctx: given = null } = {}) {
  const calendar = parseCalendar(query);
  const key = String(query.key || '');
  if (!LIST_KEYS.includes(key)) throw badRequest('key', `key must be one of ${LIST_KEYS.join(', ')}.`);
  const month = given ? null : parseMonth(query, now);
  const ctx = given || (await loadNow(calendar, now, month));
  const list = listOf(key, ctx, nowOpenSteps(ctx.rows, ctx.steps, now), now);
  return { key, calendar, month, ...capped(list, LIST_MAX) };
}

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/dashboard/v2/me: the caller's own day
// ─────────────────────────────────────────────────────────────────────────────

const ACTIONS = { not_started: 'start', changes_requested: 'start_rework', in_progress: 'submit' };

/** The caller's own steps, works, recent decisions and week. Nothing about anyone else but the name of the step before a locked one. */
export async function dashboardMe(query, user, { now = new Date() } = {}) {
  const calendar = parseCalendar(query);
  const me = userIdOf(user);
  const meId = new mongoose.Types.ObjectId(me);
  const today = todayKey(now);
  const week = periodRange('week', today);

  const own = await WorkItem.find({ ownerId: meId, isSkipped: { $ne: true } }).select('_id contentPieceId status calendar title stageKey').lean();
  const ownCal = own.filter((s) => inCalendar(calendar, s.calendar));
  const openPieceIds = ownCal.filter((s) => !FINISHED.includes(s.status)).map((s) => s.contentPieceId).filter(Boolean);
  const allPieceIds = [...new Set(ownCal.map((s) => idOf(s.contentPieceId)).filter(Boolean))];

  const decisions = ownCal.length
    ? await Submission.find({ workItemId: { $in: ownCal.map((s) => s._id) }, version: { $gt: 0 }, status: { $in: ['approved', 'changes_requested'] }, reviewedAt: { $ne: null } })
        .sort({ reviewedAt: -1, version: -1 })
        .limit(FEEDBACK_MAX)
        .select('workItemId contentPieceId version status reviewedAt reviewedById')
        .lean()
    : [];
  const feedbackPieceIds = decisions.map((d) => d.contentPieceId).filter(Boolean);

  const and = [
    { _id: { $in: allPieceIds } },
    { rowStatus: { $in: [...PLANNED_ROW_STATUSES] } },
    {
      $or: [
        { _id: { $in: openPieceIds } },
        { _id: { $in: feedbackPieceIds } },
        { postingDate: { $gte: new Date(keyToStoredDate(week.start).getTime() - DAY), $lt: new Date(keyToStoredDate(addDaysKey(week.end, 1)).getTime() + DAY) } },
      ],
    },
  ];
  const cal = calendarQuery(calendar);
  if (cal) and.push(cal);
  const pieces = allPieceIds.length ? await ContentPiece.find({ $and: and }).select(PIECE_FIELDS).lean() : [];
  const input = await loadEngineInput(pieces, { now, access: { mode: 'self', self: me } });
  const stepsByRow = groupStepsByRow(input.steps);
  const rowById = new Map(input.rows.map((r) => [r.id, r]));

  const mine = nowOpenSteps(input.rows, input.steps, now).filter((x) => x.step.ownerId === me);
  const item = (x) => ({ stepId: x.step.id, workId: x.row.id, stage: x.step.stageKey, topic: x.row.topic || '', calendar: x.row.calendar || 'sm', due: x.due, overdueDays: x.overdueDays, state: x.state, link: `/work/${x.step.id}` });

  const working = mine.filter((x) => x.state === 'in_progress').sort(byUrgencyOf);
  const current = working[0] || null;

  const actionable = mine.filter((x) => ACTIONS[x.state]);
  const rank = (x) => (x.overdueDays > 0 ? 0 : x.state === 'changes_requested' ? 1 : 2);
  actionable.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (rank(a) === 0 ? b.overdueDays - a.overdueDays : 0) ||
      String(a.due || '9999').localeCompare(String(b.due || '9999')) ||
      String(a.row.topic || '').localeCompare(String(b.row.topic || '')) ||
      a.step.id.localeCompare(b.step.id),
  );

  const comingToMe = mine
    .filter((x) => x.state === 'locked' || x.step.isLocked)
    .map((x) => {
      const live = liveSteps(stepsByRow.get(x.row.id) || []);
      const i = live.findIndex((s) => s.id === x.step.id);
      const earlier = i > 0 ? live[i - 1] : null;
      return {
        ...item(x),
        waitingOn: earlier
          ? { stepId: earlier.id, stage: earlier.stageKey, ownerName: earlier.ownerName || null, due: dateKeyOf(earlier.deadline || earlier.dueDate), done: earlier.status === 'Approved' || earlier.status === 'Published' }
          : null,
      };
    })
    .sort((a, b) => String(a.due || '9999').localeCompare(String(b.due || '9999')) || a.topic.localeCompare(b.topic) || a.stepId.localeCompare(b.stepId));

  const summary = summarize(input.rows, input.steps, { period: week, calendar, person: me, now }, input.plans).summary;

  return {
    generatedAt: now.toISOString(),
    today,
    calendar,
    rightNow: current
      ? { ...item(current), startedAt: current.step.startedAt ? new Date(current.step.startedAt).toISOString() : null, started: dateKeyOf(current.step.startedAt), alsoInProgress: working.length - 1 }
      : null,
    myDay: {
      dueToday: mine.filter((x) => !x.step.isLocked && x.due === today).length,
      overdue: mine.filter((x) => x.overdueDays > 0).length,
      changesRequested: mine.filter((x) => x.state === 'changes_requested').length,
      waitingApproval: mine.filter((x) => x.state === 'waiting_approval').length,
    },
    toDoNext: capped(actionable.map((x) => ({ ...item(x), action: ACTIONS[x.state] })), TODO_MAX),
    comingToMe: capped(comingToMe, TODO_MAX),
    recentFeedback: await recentFeedbackOf(decisions, own, rowById),
    myWeek: { period: { start: week.start, end: week.end, label: week.label }, completed: summary.completed, onTime: summary.onTime, late: summary.late, pending: summary.pending },
  };
}

function byUrgencyOf(a, b) {
  return b.overdueDays - a.overdueDays || String(a.due || '9999').localeCompare(String(b.due || '9999')) || a.step.id.localeCompare(b.step.id);
}

/**
 * The last decisions on the caller's own steps: approved (with the rating, its tags and feedback,
 * as the owner already sees them on the step) or changes requested (with the reviewer's message).
 * No average.
 */
async function recentFeedbackOf(decisions, own, rowById) {
  if (!decisions.length) return [];
  const ids = decisions.map((d) => d._id);
  const [ratings, events, comments, reviewers] = await Promise.all([
    Rating.find({ submissionId: { $in: ids } }).select('submissionId score tags feedback').lean(),
    ActivityEvent.find({ entityId: { $in: [...ids, ...ids.map(String)] }, action: 'submission.revision_requested' }).select('entityId metadata').lean(),
    SubmissionComment.find({ submissionId: { $in: ids }, kind: 'revision_request' }).select('submissionId text createdAt').lean(),
    Person.find({ _id: { $in: decisions.map((d) => d.reviewedById).filter(Boolean) } }).select('name').lean(),
  ]);
  const stepOf = new Map(own.map((s) => [idOf(s), s]));
  const reviewerName = new Map(reviewers.map((p) => [idOf(p), p.name || '']));
  return decisions.map((d) => {
    const step = stepOf.get(idOf(d.workItemId)) || {};
    const row = rowById.get(idOf(d.contentPieceId || step.contentPieceId));
    const r = ratings.find((x) => idOf(x.submissionId) === idOf(d));
    const comment =
      d.status === 'changes_requested'
        ? events.find((e) => idOf(e.entityId) === idOf(d))?.metadata?.comment || comments.find((c) => idOf(c.submissionId) === idOf(d))?.text || null
        : null;
    return {
      stepId: idOf(d.workItemId),
      workId: idOf(d.contentPieceId || step.contentPieceId) || null,
      stage: step.stageKey || null,
      topic: row?.topic || step.title || '',
      version: d.version,
      decision: d.status === 'approved' ? 'approved' : 'changes_requested',
      at: d.reviewedAt ? new Date(d.reviewedAt).toISOString() : null,
      date: dateKeyOf(d.reviewedAt),
      by: reviewerName.get(idOf(d.reviewedById)) || null,
      rating: d.status === 'approved' && r ? { score: r.score, tags: [...(r.tags || [])], feedback: r.feedback || '' } : null,
      comment,
      link: `/work/${idOf(d.workItemId)}`,
    };
  });
}
