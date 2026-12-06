import mongoose from 'mongoose';
import {
  CALENDAR_KEYS,
  PAUSE_REASON_LABELS,
  addDaysKey,
  dateKeyOf,
  formatReworkOverdue,
  formatShortDate,
  getCalendarDefinition,
  istDateKey,
  istDayDiff,
  lateDays,
  normalizePriority,
  stepReviewState,
  stepStatusLabel,
  todayKey,
} from '@mmp/shared';
import { WorkItem } from '../workItems/model.js';
import { Submission } from '../submissions/model.js';
import { RevisionFlag } from '../feedback/model.js';
import { PauseRequest } from '../workItems/pauseRequest.model.js';
import { Person } from '../people/model.js';
import { CalendarPlan } from '../calendar/plan.model.js';
import { ContentPiece } from '../calendar/contentPiece.model.js';
import { calendarOf, calendarQueryFor } from '../workItems/deciders.js';
import * as access from '../../lib/accessResolver.js';
import { hasPermission, isOwnScope, isReadOnly, isSuperuser } from '../../lib/roleAccess.js';
import { planApproverCalendars } from './service.js';

/**
 * Review Hub v2 (H1, API only): ONE item shape for everything the hub shows, and the lists and
 * counts built by the same code, so a count always equals its list's total.
 *
 * Who sees what:
 * - approver (Creative Manager, Marketing Growth Manager): the calendars the resolver routes to
 *   them (review.decide for steps, pauses and flags; calendar.approve for plans and requests);
 *   admin: every calendar. Never their own work, plan or request.
 * - read-only heads: the approver tabs over every calendar, canAct false, total 0.
 * - SM Manager (planner): what was sent back to them, what waits on an approver, their own
 *   steps sent back, their history.
 * - worker (Executive): their own steps.
 * The Viewer has no Review Hub (the router answers 403, as for the old hub).
 *
 * Every text is plain words and every date an IST short date. Read only: nothing is written.
 */

export const HISTORY_DAYS = 30;
export const PAGE_SIZE = 20;
export const SHORT_TITLE_MAX = 90;

const APPROVER_TABS = ['work_reviews', 'calendar_approvals', 'pauses', 'flags', 'sent_back', 'history'];
const PLANNER_TABS = ['sent_back_to_me', 'waiting_for_approver', 'my_steps_sent_back', 'history'];
const WORKER_TABS = ['needs_my_action', 'waiting', 'history'];

const TAB_INFO = {
  work_reviews: { label: 'Work reviews', group: 'todo' },
  calendar_approvals: { label: 'Calendar approvals', group: 'todo' },
  pauses: { label: 'Pause requests', group: 'todo' },
  flags: { label: 'Flagged (round 4)', group: 'todo' },
  sent_back: { label: 'Sent back', group: 'follow' },
  history: { label: 'History (last 30 days)', group: 'follow' },
  sent_back_to_me: { label: 'Sent back to me', group: 'todo' },
  waiting_for_approver: { label: 'Waiting for the approver', group: 'follow' },
  my_steps_sent_back: { label: 'My steps sent back', group: 'todo' },
  needs_my_action: { label: 'Needs my action', group: 'todo' },
  waiting: { label: 'Waiting for approval', group: 'follow' },
};

/** The tabs whose items this person must act on: the menu total. */
const ACTION_TABS = {
  approver: ['work_reviews', 'calendar_approvals', 'pauses', 'flags'],
  admin: ['work_reviews', 'calendar_approvals', 'pauses', 'flags'],
  readonly: [],
  planner: ['sent_back_to_me', 'my_steps_sent_back'],
  worker: ['needs_my_action'],
};

const idOf = (v) => String(v?._id || v || '');
const userIdOf = (u) => idOf(u?._id || u?.userId || u?.id);
const dayWord = (n) => `${n} ${n === 1 ? 'day' : 'days'}`;
const calendarName = (key) => getCalendarDefinition(key || 'sm').name;
const kindName = (k) => (k === 'individual' ? 'individual' : 'monthly');

export function shortTitle(title, max = SHORT_TITLE_MAX) {
  const t = String(title || '').replace(/\s+/g, ' ').trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

function badParams(field, message) {
  return Object.assign(new Error(message), { statusCode: 400, code: 'INVALID_PARAMS', details: { field } });
}

/** Which hub this person gets. */
export function hubMode(user) {
  if (isOwnScope(user)) return 'worker';
  if (isSuperuser(user)) return 'admin';
  if (isReadOnly(user)) return 'readonly';
  if (hasPermission(user, 'review.decide')) return 'approver';
  return 'planner';
}

export function tabsFor(mode) {
  if (mode === 'worker') return WORKER_TABS;
  if (mode === 'planner') return PLANNER_TABS;
  return APPROVER_TABS;
}

/** Parses ?tab=&calendar=&q=&page= (an unknown tab gives the first tab). */
export function parseHubQuery(query = {}, mode = 'approver') {
  const tabs = tabsFor(mode);
  const tab = tabs.includes(query.tab) ? query.tab : tabs[0];
  const rawCal = String(query.calendar || '').trim();
  if (rawCal && rawCal !== 'all' && !CALENDAR_KEYS.includes(rawCal)) throw badParams('calendar', 'Choose a calendar from the list.');
  const calendar = rawCal && rawCal !== 'all' ? rawCal : '';
  const q = String(query.q || '').trim().slice(0, 100);
  const rawPage = query.page === undefined || query.page === '' ? 1 : Number(query.page);
  if (!Number.isInteger(rawPage) || rawPage < 1 || rawPage > 10000) throw badParams('page', 'Page must be a whole number from 1.');
  return { tab, calendar, q, page: rawPage };
}

// ─────────────────────────────────────────────────────────────────────────────
// Items
// ─────────────────────────────────────────────────────────────────────────────

const BLANK = {
  // The step behind a step-based item (work_review, sent_back, history, pause, flag); null otherwise.
  stepId: null,
  // The step's latest version number and when it was sent (null when it has none).
  version: null,
  submittedAt: null,
  // Plan-row items (plan_rows, my_request of type plan_rows): how many rows.
  rowCount: null,
  title: '',
  shortTitle: '',
  calendar: 'sm',
  calendarName: '',
  step: null,
  type: null,
  owner: null,
  requester: null,
  reason: '',
  comment: null,
  dueDate: null,
  dueLabel: '',
  priority: 'Normal',
  statusLabel: '',
  submittedState: null,
  submittedLabel: '',
  daysLate: 0,
  waitingDays: 0,
  waitingLabel: '',
  overdue: false,
  overdueDays: 0,
  overdueLabel: '',
  subState: null,
  subStateLabel: '',
  requestType: null,
  plan: null,
  canAct: false,
  link: null,
  at: null,
};

function item(fields, now) {
  const out = { ...BLANK, ...fields };
  out.shortTitle = shortTitle(out.title);
  out.calendarName = calendarName(out.calendar);
  out.dueLabel = out.dueDate ? formatShortDate(`${out.dueDate}T12:00:00+05:30`, now) : '';
  out.priority = normalizePriority(out.priority);
  out.at = out.at ? new Date(out.at).toISOString() : null;
  out.submittedAt = out.submittedAt ? new Date(out.submittedAt).toISOString() : null;
  return out;
}

const daysSince = (now, at) => (at ? Math.max(0, istDayDiff(now, at) ?? 0) : 0);

/** "Waiting 3 days for review" / "Waiting since today". */
const waitingText = (days, what) => (days > 0 ? `Waiting ${dayWord(days)} for ${what}` : `Waiting since today for ${what}`);

/** The worker's side of a waiting step: the latest version against the due day (delay-reason rule). */
function submittedFacts(due, submittedAt) {
  if (!submittedAt) return { submittedState: null, submittedLabel: '', daysLate: 0 };
  const late = due ? lateDays(due, submittedAt) : 0;
  return late > 0
    ? { submittedState: 'late', submittedLabel: `Submitted ${dayWord(late)} late`, daysLate: late }
    : { submittedState: 'on_time', submittedLabel: 'Submitted on time', daysLate: 0 };
}

/** Rework past its due day: overdue for the owner. */
function reworkOverdue(due, now) {
  const key = dateKeyOf(due);
  if (!key) return { overdue: false, overdueDays: 0, overdueLabel: '' };
  const days = Math.max(0, istDayDiff(now, `${key}T12:00:00+05:30`) ?? 0);
  return days > 0 ? { overdue: true, overdueDays: days, overdueLabel: formatReworkOverdue(days) } : { overdue: false, overdueDays: 0, overdueLabel: '' };
}

function stepFields(step, latest, now) {
  const due = step.deadline || step.dueDate || null;
  return {
    id: idOf(step),
    stepId: idOf(step),
    version: latest?.version || null,
    submittedAt: latest?.submittedAt || null,
    title: step.title || '',
    calendar: calendarOf(step),
    step: step.stageKey || null,
    type: step.workType || null,
    owner: step.ownerId?.name || null,
    dueDate: dateKeyOf(due),
    priority: step.priority,
    statusLabel: stepStatusLabel({ status: step.status, latestSubmissionStatus: latest?.status, revisions: step.revisions, isLocked: step.isLocked, isSkipped: step.isSkipped }),
    _due: due,
    _now: now,
  };
}

function workReviewItem(step, latest, now, canAct) {
  const base = stepFields(step, latest, now);
  const waitingDays = daysSince(now, latest.submittedAt);
  const sub = submittedFacts(base._due, latest.submittedAt);
  return item({
    ...base,
    kind: 'work_review',
    ...sub,
    waitingDays,
    waitingLabel: waitingText(waitingDays, 'review'),
    reason: `Version ${latest.version} ${sub.submittedLabel.toLowerCase()}. ${waitingText(waitingDays, 'review')}.`,
    canAct,
    link: `/feedback/review-studio?submissionId=${latest.id}`,
    at: latest.submittedAt,
  }, now);
}

function sentBackItem(step, latest, now, { canAct, link }) {
  const base = stepFields(step, latest, now);
  const state = stepReviewState(step.status, latest?.status, step.revisions || 0);
  const subState = state === 'rework_in_progress' ? 'rework' : 'not_started';
  const sentAt = latest?.reviewedAt || null;
  const waitingDays = daysSince(now, sentAt);
  const od = reworkOverdue(base._due, now);
  const subStateLabel = subState === 'rework' ? 'Rework in progress' : 'Changes requested – not started';
  return item({
    ...base,
    kind: 'sent_back',
    subState,
    subStateLabel,
    ...od,
    waitingDays,
    waitingLabel: sentAt ? (waitingDays > 0 ? `Sent back ${dayWord(waitingDays)} ago` : 'Sent back today') : '',
    reason: [subStateLabel, od.overdueLabel].filter(Boolean).join('. '),
    canAct,
    link,
    at: sentAt,
  }, now);
}

function historyItem(step, latest, now) {
  const base = stepFields(step, latest, now);
  const decidedAt = step.approvedAt || latest?.reviewedAt || step.postedAt || null;
  return item({
    ...base,
    kind: 'history',
    reason: decidedAt ? `${step.status === 'Published' ? 'Posted or approved' : 'Approved'} ${formatShortDate(decidedAt, now)}` : 'Approved',
    link: `/work/${idOf(step)}`,
    at: decidedAt,
  }, now);
}

/** Overdue or Urgent first, then longest waiting, then due soonest; oldest first after that. */
export function compareTodo(a, b) {
  const hot = (x) => (x.overdue || x.priority === 'Urgent' ? 0 : 1);
  const due = (x) => x.dueDate || '9999-12-31';
  const time = (x) => (x.at ? new Date(x.at).getTime() : Infinity);
  return hot(a) - hot(b) || b.waitingDays - a.waitingDays || due(a).localeCompare(due(b)) || time(a) - time(b) || String(a.id).localeCompare(String(b.id));
}

/** Plan groups ordered by their most urgent item; inside a group, the same rule. */
export function orderByPlanGroups(items) {
  const groups = new Map();
  for (const it of items) {
    const key = it.plan?.id || it.id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(it);
  }
  const sorted = [...groups.values()].map((g) => g.sort(compareTodo));
  sorted.sort((a, b) => compareTodo(a[0], b[0]));
  return sorted.flat();
}

const newestFirst = (a, b) => (b.at ? new Date(b.at).getTime() : 0) - (a.at ? new Date(a.at).getTime() : 0) || String(a.id).localeCompare(String(b.id));

// ─────────────────────────────────────────────────────────────────────────────
// Loading
// ─────────────────────────────────────────────────────────────────────────────

async function latestVersions(stepIds) {
  if (!stepIds.length) return new Map();
  const rows = await Submission.aggregate([
    { $match: { workItemId: { $in: stepIds }, version: { $gt: 0 } } },
    { $sort: { version: -1 } },
    { $group: { _id: '$workItemId', id: { $first: '$_id' }, version: { $first: '$version' }, status: { $first: '$status' }, submittedAt: { $first: '$submittedAt' }, reviewedAt: { $first: '$reviewedAt' } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), { ...r, id: String(r.id) }]));
}

const STEP_FIELDS = 'title stageKey workType calendar ownerId status priority revisions deadline dueDate isLocked isSkipped approvedAt postedAt contentPieceId';

/** Monthly plan: the plan grid in review mode; individual: the Plans tab plan view. */
export function planLink(plan, review) {
  const cal = plan.calendar || 'sm';
  if (plan.kind === 'individual') return `/calendar?tab=plans&planId=${idOf(plan)}&review=${review}`;
  const month = (istDateKey(plan.periodStart) || '').slice(0, 7);
  return `/calendar/plan-grid?calendar=${cal}&month=${month}&plan=${idOf(plan)}&review=${review}`;
}

const planRef = (plan) => ({ id: idOf(plan), code: plan.code || '', title: plan.title || '', kind: kindName(plan.kind) });

/**
 * Everything the hub shows this person, per tab, before search and paging. One query per
 * collection; the same lists feed the counts.
 */
export async function buildHub(user, { calendar = '', now = new Date() } = {}) {
  const mode = hubMode(user);
  const me = userIdOf(user);
  const meId = mongoose.isValidObjectId(me) ? new mongoose.Types.ObjectId(me) : null;
  const tabs = tabsFor(mode);
  const lists = Object.fromEntries(tabs.map((t) => [t, []]));
  const inCal = (cal) => !calendar || (cal || 'sm') === calendar;
  const historyFrom = addDaysKey(todayKey(now), -HISTORY_DAYS);

  // Calendars this person decides on (approver: resolver routing; admin, read-only: all).
  const routed = mode === 'approver';
  const reviewCals = mode === 'approver' ? await access.decisionCalendars(user) : mode === 'admin' || mode === 'readonly' ? [...CALENDAR_KEYS] : [];
  const approveCals = mode === 'approver' ? await planApproverCalendars(user) : mode === 'admin' || mode === 'readonly' ? [...CALENDAR_KEYS] : [];
  const acts = mode === 'approver' || mode === 'admin';

  // ── Steps ────────────────────────────────────────────────────────────────
  const stepQuery = { isSkipped: { $ne: true } };
  const and = [];
  if (mode === 'worker' || mode === 'planner') stepQuery.ownerId = meId;
  else {
    if (meId) and.push({ ownerId: { $ne: meId } });
    if (routed) and.push(calendarQueryFor(reviewCals));
  }
  if (calendar) and.push(calendarQueryFor([calendar]));
  and.push({
    $or: [
      { status: { $in: ['Feedback', 'Pending', 'In Progress'] } },
      { status: { $in: ['Approved', 'Published'] }, $or: [{ approvedAt: { $gte: new Date(`${addDaysKey(historyFrom, -1)}T00:00:00Z`) } }, { approvedAt: null }, { postedAt: { $gte: new Date(`${addDaysKey(historyFrom, -1)}T00:00:00Z`) } }] },
    ],
  });
  stepQuery.$and = and;
  const steps = await WorkItem.find(stepQuery).select(STEP_FIELDS).populate('ownerId', 'name').lean();
  const latest = await latestVersions(steps.map((s) => s._id));

  for (const step of steps) {
    const l = latest.get(idOf(step));
    const state = stepReviewState(step.status, l?.status, step.revisions || 0);
    const finished = step.status === 'Approved' || step.status === 'Published';
    if (finished) {
      if (!l) continue; // never reviewed (a Post step posted directly)
      const decided = istDateKey(step.approvedAt || l.reviewedAt || step.postedAt);
      if (decided && decided >= historyFrom && lists.history) lists.history.push(historyItem(step, l, now));
      continue;
    }
    if (state === 'awaiting_review' && l?.status === 'submitted') {
      if (lists.work_reviews) lists.work_reviews.push(workReviewItem(step, l, now, acts));
      if (lists.waiting) lists.waiting.push(workReviewItem(step, l, now, false));
      continue;
    }
    if (state === 'changes_requested' || state === 'rework_in_progress') {
      if (lists.sent_back) lists.sent_back.push(sentBackItem(step, l, now, { canAct: false, link: `/work/${idOf(step)}` }));
      if (lists.needs_my_action) lists.needs_my_action.push(sentBackItem(step, l, now, { canAct: true, link: `/work/${idOf(step)}` }));
      if (lists.my_steps_sent_back) lists.my_steps_sent_back.push(sentBackItem(step, l, now, { canAct: true, link: `/work/${idOf(step)}` }));
    }
  }

  // ── Pauses and flags (approver tabs) ─────────────────────────────────────
  if (lists.pauses || lists.flags) {
    const [pauses, flags] = await Promise.all([
      PauseRequest.find({ status: 'pending' }).populate('workItemId', STEP_FIELDS).populate('ownerId', 'name').lean(),
      RevisionFlag.find({ isFlagged: true, rootCause: null }).populate({ path: 'workItemId', select: STEP_FIELDS, populate: { path: 'ownerId', select: 'name' } }).lean(),
    ]);
    // The latest version of the steps behind pauses and flags (one query).
    const extraIds = [...pauses.map((p) => p.workItemId?._id), ...flags.map((f) => f.workItemId?._id)].filter((id) => id && !latest.has(idOf(id)));
    for (const [k, v] of await latestVersions(extraIds)) latest.set(k, v);
    for (const p of pauses) {
      const step = p.workItemId;
      if (!step || step.isSkipped) continue;
      const cal = calendarOf(step);
      if (!reviewCals.includes(cal) || !inCal(cal)) continue;
      if (idOf(p.ownerId) === me || idOf(step.ownerId) === me) continue;
      const waitingDays = daysSince(now, p.requestedAt);
      lists.pauses.push(item({
        ...stepFields({ ...step, ownerId: p.ownerId }, latest.get(idOf(step)), now),
        kind: 'pause',
        id: idOf(p),
        reason: `Pause requested: ${PAUSE_REASON_LABELS[p.reason] || 'Other'}${p.pauseUntil ? ` (until ${formatShortDate(`${dateKeyOf(p.pauseUntil) || p.pauseUntil}T12:00:00+05:30`, now)})` : ''}`,
        waitingDays,
        waitingLabel: waitingText(waitingDays, 'a decision'),
        canAct: acts,
        link: null,
        at: p.requestedAt,
      }, now));
    }
    for (const f of flags) {
      const step = f.workItemId;
      if (!step || step.isSkipped) continue;
      const cal = calendarOf(step);
      if (!reviewCals.includes(cal) || !inCal(cal) || idOf(step.ownerId) === me) continue;
      const waitingDays = daysSince(now, f.flaggedAt);
      lists.flags.push(item({
        ...stepFields(step, latest.get(idOf(step)), now),
        kind: 'flag',
        id: idOf(f),
        reason: `Reached round 4 (${f.revisionsCount || 0} change requests). Classify the root cause.`,
        waitingDays,
        waitingLabel: waitingText(waitingDays, 'a root cause'),
        canAct: acts && (await access.can(user, 'revision.classify', { calendar: cal, ownerId: idOf(step.ownerId) })),
        link: null,
        at: f.flaggedAt,
      }, now));
    }
  }

  // ── Plans and requests ───────────────────────────────────────────────────
  if (lists.calendar_approvals || lists.sent_back_to_me || lists.waiting_for_approver) {
    const rows = await ContentPiece.find({
      $or: [{ rowStatus: { $in: ['submitted', 'changes_requested'] } }, { 'pendingEdit.status': { $in: ['pending', 'changes_requested'] } }],
    })
      .select('planId topic contentType priority postingDate rowStatus reviewComment changeRequest updatedAt pendingEdit.status pendingEdit.kind pendingEdit.reason pendingEdit.requestedById pendingEdit.requestedAt pendingEdit.comment pendingEdit.commentAt pendingEdit.cells')
      .lean();
    const plans = await CalendarPlan.find({
      $or: [{ _id: { $in: [...new Set(rows.map((r) => idOf(r.planId)))] } }, { 'pendingMove.status': { $in: ['pending', 'changes_requested'] } }],
    })
      .select('code title calendar kind createdById submittedAt periodStart pendingMove')
      .lean();
    const planById = new Map(plans.map((p) => [idOf(p), p]));
    const movePlanIds = plans.filter((p) => p.pendingMove).map((p) => p._id);
    const moveDates = movePlanIds.length
      ? await ContentPiece.aggregate([{ $match: { planId: { $in: movePlanIds }, postingDate: { $ne: null } } }, { $group: { _id: '$planId', first: { $min: '$postingDate' } } }])
      : [];
    const firstDateOf = new Map(moveDates.map((r) => [String(r._id), r.first]));
    const nameIds = new Set();
    for (const r of rows) if (r.pendingEdit?.requestedById) nameIds.add(idOf(r.pendingEdit.requestedById));
    for (const p of plans) {
      if (p.createdById) nameIds.add(idOf(p.createdById));
      if (p.pendingMove?.requestedById) nameIds.add(idOf(p.pendingMove.requestedById));
    }
    const names = nameIds.size ? new Map((await Person.find({ _id: { $in: [...nameIds] } }).select('name').lean()).map((p) => [idOf(p), p.name || ''])) : new Map();
    const nameOf = (id) => (id && names.get(idOf(id))) || null;
    const earliest = (...values) => values.map((v) => dateKeyOf(v)).filter(Boolean).sort()[0] || null;

    if (lists.calendar_approvals) {
      const out = lists.calendar_approvals;
      const approves = (plan) => approveCals.includes(plan.calendar || 'sm') && inCal(plan.calendar);
      // Submitted rows: one item per plan.
      const byPlan = new Map();
      for (const r of rows) {
        if (r.rowStatus !== 'submitted') continue;
        const plan = planById.get(idOf(r.planId));
        if (!plan || !approves(plan) || idOf(plan.createdById) === me) continue;
        const cur = byPlan.get(idOf(plan)) || { plan, rows: [] };
        cur.rows.push(r);
        byPlan.set(idOf(plan), cur);
      }
      for (const { plan, rows: waiting } of byPlan.values()) {
        const since = plan.submittedAt || waiting.map((r) => r.updatedAt).filter(Boolean).sort((a, b) => a - b)[0] || null;
        const waitingDays = daysSince(now, since);
        const n = waiting.length;
        const firstRow = [...waiting].sort((a, b) => String(dateKeyOf(a.postingDate) || '9').localeCompare(String(dateKeyOf(b.postingDate) || '9')))[0];
        out.push(item({
          kind: 'plan_rows',
          id: `plan-${idOf(plan)}`,
          rowCount: n,
          title: plan.title || plan.code || 'Plan',
          calendar: plan.calendar || 'sm',
          requester: nameOf(plan.createdById),
          reason: `${n} ${n === 1 ? 'row' : 'rows'} waiting for plan approval`,
          dueDate: earliest(...waiting.map((r) => r.postingDate)),
          priority: waiting.some((r) => normalizePriority(r.priority) === 'Urgent') ? 'Urgent' : 'Normal',
          waitingDays,
          waitingLabel: waitingText(waitingDays, 'approval'),
          plan: planRef(plan),
          canAct: acts,
          link: planLink(plan, idOf(firstRow)),
          at: since,
        }, now));
      }
      // Edit and delete requests on approved rows.
      for (const r of rows) {
        const pe = r.pendingEdit;
        if (pe?.status !== 'pending' || idOf(pe.requestedById) === me) continue;
        const plan = planById.get(idOf(r.planId));
        if (!plan || !approves(plan)) continue;
        const del = pe.kind === 'delete';
        const waitingDays = daysSince(now, pe.requestedAt);
        out.push(item({
          kind: del ? 'row_delete' : 'row_edit',
          id: `row-${idOf(r)}`,
          title: r.topic || 'Untitled post',
          calendar: plan.calendar || 'sm',
          type: r.contentType || null,
          requester: nameOf(pe.requestedById),
          reason: `${del ? 'Delete' : 'Edit'} requested: ${pe.reason || ''}`.trim(),
          dueDate: earliest(r.postingDate, pe.cells?.postingDate),
          priority: r.priority,
          waitingDays,
          waitingLabel: waitingText(waitingDays, 'a decision'),
          requestType: del ? 'delete' : 'edit',
          plan: planRef(plan),
          canAct: acts,
          link: planLink(plan, idOf(r)),
          at: pe.requestedAt,
        }, now));
      }
      for (const plan of plans) {
        const pm = plan.pendingMove;
        if (pm?.status !== 'pending' || idOf(pm.requestedById) === me || !approves(plan)) continue;
        const waitingDays = daysSince(now, pm.requestedAt);
        out.push(item({
          kind: 'plan_move',
          id: `move-${idOf(plan)}`,
          title: plan.title || plan.code || 'Plan',
          calendar: plan.calendar || 'sm',
          requester: nameOf(pm.requestedById),
          reason: `Move to ${calendarName(pm.calendar)} requested: ${pm.reason || ''}`.trim(),
          dueDate: earliest(firstDateOf.get(idOf(plan))),
          waitingDays,
          waitingLabel: waitingText(waitingDays, 'a decision'),
          requestType: 'move',
          plan: planRef(plan),
          canAct: acts,
          link: planLink(plan, 'move'),
          at: pm.requestedAt,
        }, now));
      }
    }

    if (lists.sent_back_to_me) {
      // Rows sent back on my plans, and my requests sent back, with the approver's comment.
      for (const r of rows) {
        const plan = planById.get(idOf(r.planId));
        if (!plan || !inCal(plan.calendar)) continue;
        if (r.rowStatus === 'changes_requested' && idOf(plan.createdById) === me) {
          const comment = r.changeRequest?.message || r.reviewComment || null;
          const at = r.changeRequest?.requestedAt || r.updatedAt || null;
          const waitingDays = daysSince(now, at);
          lists.sent_back_to_me.push(item({
            kind: 'sent_back',
            id: `rowstatus-${idOf(r)}`,
            title: r.topic || 'Untitled post',
            calendar: plan.calendar || 'sm',
            type: r.contentType || null,
            reason: `Changes requested on this plan row${comment ? `: ${comment}` : ''}`,
            comment,
            dueDate: dateKeyOf(r.postingDate),
            priority: r.priority,
            waitingDays,
            waitingLabel: waitingDays > 0 ? `Sent back ${dayWord(waitingDays)} ago` : 'Sent back today',
            requestType: 'plan_row',
            plan: planRef(plan),
            canAct: true,
            link: planLink(plan, idOf(r)),
            at,
          }, now));
        }
        const pe = r.pendingEdit;
        if (pe?.status === 'changes_requested' && idOf(pe.requestedById) === me) {
          const del = pe.kind === 'delete';
          const waitingDays = daysSince(now, pe.commentAt);
          lists.sent_back_to_me.push(item({
            kind: 'sent_back',
            id: `row-${idOf(r)}`,
            title: r.topic || 'Untitled post',
            calendar: plan.calendar || 'sm',
            type: r.contentType || null,
            reason: `Changes requested on your ${del ? 'delete' : 'edit'} request${pe.comment ? `: ${pe.comment}` : ''}`,
            comment: pe.comment || null,
            dueDate: earliest(r.postingDate, pe.cells?.postingDate),
            priority: r.priority,
            waitingDays,
            waitingLabel: waitingDays > 0 ? `Sent back ${dayWord(waitingDays)} ago` : 'Sent back today',
            requestType: del ? 'delete' : 'edit',
            plan: planRef(plan),
            canAct: true,
            link: planLink(plan, idOf(r)),
            at: pe.commentAt,
          }, now));
        }
      }
      for (const plan of plans) {
        const pm = plan.pendingMove;
        if (pm?.status !== 'changes_requested' || idOf(pm.requestedById) !== me || !inCal(plan.calendar)) continue;
        const waitingDays = daysSince(now, pm.commentAt);
        lists.sent_back_to_me.push(item({
          kind: 'sent_back',
          id: `move-${idOf(plan)}`,
          title: plan.title || plan.code || 'Plan',
          calendar: plan.calendar || 'sm',
          reason: `Changes requested on your move request${pm.comment ? `: ${pm.comment}` : ''}`,
          comment: pm.comment || null,
          dueDate: earliest(firstDateOf.get(idOf(plan))),
          waitingDays,
          waitingLabel: waitingDays > 0 ? `Sent back ${dayWord(waitingDays)} ago` : 'Sent back today',
          requestType: 'move',
          plan: planRef(plan),
          canAct: true,
          link: planLink(plan, 'move'),
          at: pm.commentAt,
        }, now));
      }
    }

    if (lists.waiting_for_approver) {
      // My requests and my submitted plan rows still waiting on the approver.
      const byPlan = new Map();
      for (const r of rows) {
        const plan = planById.get(idOf(r.planId));
        if (!plan || !inCal(plan.calendar)) continue;
        if (r.rowStatus === 'submitted' && idOf(plan.createdById) === me) {
          const cur = byPlan.get(idOf(plan)) || { plan, rows: [] };
          cur.rows.push(r);
          byPlan.set(idOf(plan), cur);
        }
        const pe = r.pendingEdit;
        if (pe?.status === 'pending' && idOf(pe.requestedById) === me) {
          const del = pe.kind === 'delete';
          const waitingDays = daysSince(now, pe.requestedAt);
          lists.waiting_for_approver.push(item({
            kind: 'my_request',
            id: `row-${idOf(r)}`,
            title: r.topic || 'Untitled post',
            calendar: plan.calendar || 'sm',
            type: r.contentType || null,
            reason: `Your ${del ? 'delete' : 'edit'} request: ${pe.reason || ''}`.trim(),
            dueDate: earliest(r.postingDate, pe.cells?.postingDate),
            priority: r.priority,
            waitingDays,
            waitingLabel: waitingText(waitingDays, 'the approver'),
            requestType: del ? 'delete' : 'edit',
            plan: planRef(plan),
            link: planLink(plan, idOf(r)),
            at: pe.requestedAt,
          }, now));
        }
      }
      for (const { plan, rows: waiting } of byPlan.values()) {
        const since = plan.submittedAt || null;
        const waitingDays = daysSince(now, since);
        const n = waiting.length;
        lists.waiting_for_approver.push(item({
          kind: 'my_request',
          id: `plan-${idOf(plan)}`,
          rowCount: n,
          title: plan.title || plan.code || 'Plan',
          calendar: plan.calendar || 'sm',
          reason: `${n} ${n === 1 ? 'row' : 'rows'} submitted for plan approval`,
          dueDate: earliest(...waiting.map((r) => r.postingDate)),
          waitingDays,
          waitingLabel: waitingText(waitingDays, 'the approver'),
          requestType: 'plan_rows',
          plan: planRef(plan),
          link: planLink(plan, idOf(waiting[0])),
          at: since,
        }, now));
      }
      for (const plan of plans) {
        const pm = plan.pendingMove;
        if (pm?.status !== 'pending' || idOf(pm.requestedById) !== me || !inCal(plan.calendar)) continue;
        const waitingDays = daysSince(now, pm.requestedAt);
        lists.waiting_for_approver.push(item({
          kind: 'my_request',
          id: `move-${idOf(plan)}`,
          title: plan.title || plan.code || 'Plan',
          calendar: plan.calendar || 'sm',
          reason: `Your request to move this plan to ${calendarName(pm.calendar)}: ${pm.reason || ''}`.trim(),
          dueDate: earliest(firstDateOf.get(idOf(plan))),
          waitingDays,
          waitingLabel: waitingText(waitingDays, 'the approver'),
          requestType: 'move',
          plan: planRef(plan),
          link: planLink(plan, 'move'),
          at: pm.requestedAt,
        }, now));
      }
    }
  }

  // ── Order ────────────────────────────────────────────────────────────────
  for (const [key, list] of Object.entries(lists)) {
    if (key === 'history') list.sort(newestFirst);
    else if (key === 'calendar_approvals') lists[key] = orderByPlanGroups(list);
    else list.sort(compareTodo);
  }
  for (const list of Object.values(lists)) for (const it of list) { delete it._due; delete it._now; }
  return { mode, tabs, lists };
}

function matches(it, q) {
  if (!q) return true;
  const needle = q.toLowerCase();
  return [it.title, it.owner, it.requester, it.plan?.title, it.plan?.code].some((v) => String(v || '').toLowerCase().includes(needle));
}

function countsOf(mode, tabs, lists, q) {
  const counts = Object.fromEntries(tabs.map((t) => [t, lists[t].filter((it) => matches(it, q)).length]));
  const total = ACTION_TABS[mode].reduce((sum, t) => sum + (counts[t] || 0), 0);
  return { counts, total };
}

const tabView = (tabs, counts) => tabs.map((key) => ({ key, label: TAB_INFO[key].label, group: TAB_INFO[key].group, count: counts[key] }));

/** GET /api/review-hub/v2: one tab's items (History paged, 20 a page) with every tab's count. */
export async function reviewHubV2(user, query = {}, { now = new Date() } = {}) {
  const params = parseHubQuery(query, hubMode(user));
  const { mode, tabs, lists } = await buildHub(user, { calendar: params.calendar, now });
  const { counts, total } = countsOf(mode, tabs, lists, params.q);
  const all = lists[params.tab].filter((it) => matches(it, params.q));
  const paged = params.tab === 'history';
  const pages = paged ? Math.max(1, Math.ceil(all.length / PAGE_SIZE)) : 1;
  const page = paged ? Math.min(params.page, pages) : 1;
  const items = paged ? all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) : all;
  return {
    viewer: mode,
    readOnly: mode === 'readonly',
    tab: params.tab,
    filters: { calendar: params.calendar || 'all', q: params.q },
    tabs: tabView(tabs, counts),
    total,
    items,
    page,
    pageSize: paged ? PAGE_SIZE : all.length,
    pages,
    itemsTotal: all.length,
  };
}

/** GET /api/review-hub/v2/counts: every tab's count and the total this person must act on. */
export async function reviewHubV2Counts(user, query = {}, { now = new Date() } = {}) {
  const params = parseHubQuery(query, hubMode(user));
  const { mode, tabs, lists } = await buildHub(user, { calendar: params.calendar, now });
  const { counts, total } = countsOf(mode, tabs, lists, params.q);
  return { viewer: mode, readOnly: mode === 'readonly', filters: { calendar: params.calendar || 'all', q: params.q }, tabs: tabView(tabs, counts), counts, total };
}
