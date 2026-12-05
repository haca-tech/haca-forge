import mongoose from 'mongoose';
import {
  CALENDAR_KEYS,
  PLANNED_ROW_STATUSES,
  addDaysKey,
  isDayKey,
  isReportPeriodType,
  keyToStoredDate,
  periodRange,
  summarize,
  todayKey,
  workTimeline,
} from '@mmp/shared';
import { ContentPiece } from '../calendar/contentPiece.model.js';
import { CalendarPlan } from '../calendar/plan.model.js';
import { WorkItem } from '../workItems/model.js';
import { Submission } from '../submissions/model.js';
import { Person } from '../people/model.js';
import { markAwaitingReview } from '../workItems/reviewState.js';
import { evaluateSteps } from '../workItems/timeLabels.js';
import { reviewersFor } from '../../lib/accessResolver.js';

/**
 * Reports engine API (R1). Loads the records for a period, fills in what the shared engine needs
 * (first submission and blockers from evaluateSteps, waiting-for-approval from markAwaitingReview,
 * latest version and approver from Submission, who can decide from the access resolver) and calls
 * the shared definitions (@mmp/shared reports.ts). One query per collection for the period, never
 * one per row or step. The old reports (live.service.js, profileKpis.js, dashboard.service.js) are
 * not touched.
 */

const DAY = 86400000;
export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 200;

const idOf = (v) => String(v?._id || v || '');
const badRequest = (field, message) => Object.assign(new Error(message), { statusCode: 400, code: 'INVALID_PARAMS', details: { field } });
const notFound = () => Object.assign(new Error('Not found'), { statusCode: 404, code: 'NOT_FOUND' });

const positiveInt = (raw, field, fallback, max = Infinity) => {
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > max) throw badRequest(field, `${field} must be a whole number from 1${max !== Infinity ? ` to ${max}` : ''}.`);
  return n;
};

/** The query, checked: period week|month|year, date YYYY-MM-DD (default today, IST), calendar, person, page, limit. */
export function parseV2Query(query = {}, now = new Date()) {
  const period = query.period === undefined || query.period === '' ? 'month' : query.period;
  if (!isReportPeriodType(period)) throw badRequest('period', 'period must be week, month or year.');
  const date = query.date === undefined || query.date === '' ? todayKey(now) : query.date;
  if (!isDayKey(date)) throw badRequest('date', 'date must be a real day written YYYY-MM-DD.');
  const calendar = query.calendar === undefined || query.calendar === '' ? 'all' : query.calendar;
  if (calendar !== 'all' && !CALENDAR_KEYS.includes(calendar)) throw badRequest('calendar', `calendar must be all or one of ${CALENDAR_KEYS.join(', ')}.`);
  const person = query.person === undefined || query.person === '' ? 'all' : String(query.person);
  if (person !== 'all' && !mongoose.isValidObjectId(person)) throw badRequest('person', 'person must be all or a person id.');
  const page = positiveInt(query.page, 'page', 1);
  const limit = positiveInt(query.limit, 'limit', DEFAULT_LIMIT, MAX_LIMIT);
  return { period, date, calendar, person, page, limit };
}

const STEP_FIELDS =
  'title stageKey stageOrder status isLocked isSkipped reviewRequired dueDate deadline createdAt unlockedAt startedAt submittedAt resubmittedAt approvedAt postedAt revisions rounds intervals ownerId contentPieceId calendar blockerReason pauseState +delayReasons';
const PIECE_FIELDS = 'topic contentType calendar postingDate rowStatus hasPostStage publishedAt planId';

const openInterval = (step, kinds) => (step.intervals || []).filter((iv) => iv && kinds.includes(iv.kind) && !iv.endedAt).at(-1) || null;

/**
 * Pieces → the engine's rows, steps (with history, versions, blockers, approvers) and plans.
 * `access.mode === 'self'`: delay reasons only on the viewer's own steps.
 */
export async function loadEngineInput(pieces, { now = new Date(), access = { mode: 'full' } } = {}) {
  const pieceIds = pieces.map((p) => p._id);
  const steps = pieceIds.length
    ? await WorkItem.find({ contentPieceId: { $in: pieceIds } }).select(STEP_FIELDS).populate('ownerId', 'name').lean()
    : [];
  const stepIds = steps.map((s) => s._id);
  const planIds = [...new Set(pieces.map((p) => idOf(p.planId)).filter((id) => mongoose.isValidObjectId(id)))];
  const [, facts, versions, plans] = await Promise.all([
    markAwaitingReview(steps),
    evaluateSteps(steps, { now, withElapsed: false }),
    stepIds.length
      ? Submission.find({ workItemId: { $in: stepIds }, version: { $gt: 0 } }).select('workItemId version status submittedAt reviewedAt reviewedById').lean()
      : [],
    planIds.length ? CalendarPlan.find({ _id: { $in: planIds } }).select('submittedAt approvedAt').lean() : [],
  ]);

  // Latest version per step, and the version that was approved (its reviewer).
  const latest = new Map();
  const approving = new Map();
  for (const v of versions) {
    const key = idOf(v.workItemId);
    if (!latest.has(key) || v.version > latest.get(key).version) latest.set(key, v);
    if (v.status === 'approved' && (!approving.has(key) || v.version > approving.get(key).version)) approving.set(key, v);
  }
  const reviewerIds = [...new Set([...approving.values()].map((v) => idOf(v.reviewedById)).filter((id) => mongoose.isValidObjectId(id)))];
  const reviewerNames = new Map(
    reviewerIds.length ? (await Person.find({ _id: { $in: reviewerIds } }).select('name').lean()).map((p) => [idOf(p), p.name || '']) : []
  );

  // Who can decide a step waiting for approval: the reviewers of its calendar (one lookup per calendar).
  const pieceById = new Map(pieces.map((p) => [idOf(p), p]));
  const calendarOfStep = (s) => s.calendar || pieceById.get(idOf(s.contentPieceId))?.calendar || 'sm';
  const waitingCalendars = [...new Set(steps.filter((s) => s.awaitingReview).map(calendarOfStep))];
  const approversByCalendar = new Map();
  for (const calendar of waitingCalendars) {
    const { people } = await reviewersFor({ calendar });
    approversByCalendar.set(calendar, (people || []).map((p) => ({ id: idOf(p), name: p.name || '' })));
  }

  const rows = pieces.map((p) => ({
    id: idOf(p),
    topic: p.topic,
    contentType: p.contentType,
    calendar: p.calendar || 'sm',
    postingDate: p.postingDate,
    rowStatus: p.rowStatus,
    hasPostStage: p.hasPostStage,
    publishedAt: p.publishedAt,
    planId: p.planId ? idOf(p.planId) : null,
  }));

  const engineSteps = steps.map((s) => {
    const id = idOf(s);
    const f = facts.get(id) || {};
    const h = f.history || {};
    const ownerId = s.ownerId ? idOf(s.ownerId) : null;
    const reasons = Array.isArray(s.delayReasons) ? s.delayReasons : [];
    const lastReason = reasons.length ? reasons[reasons.length - 1] : null;
    const mayReadReason = access.mode !== 'self' || (ownerId && ownerId === access.self);
    const pause = s.pauseState === 'paused' ? openInterval(s, ['manual_pause', 'paused']) : null;
    const approver = approving.get(id);
    const waiting = s.awaitingReview ? (approversByCalendar.get(calendarOfStep(s)) || []).filter((p) => p.id !== ownerId) : [];
    return {
      id,
      rowId: idOf(s.contentPieceId),
      stageKey: s.stageKey,
      stageOrder: s.stageOrder,
      status: s.status,
      isSkipped: Boolean(s.isSkipped),
      isLocked: Boolean(s.isLocked),
      ownerId,
      ownerName: s.ownerId?.name || null,
      deadline: s.deadline,
      dueDate: s.dueDate,
      createdAt: s.createdAt,
      unlockedAt: s.unlockedAt,
      startedAt: s.startedAt || h.startedAt || null,
      firstSubmittedAt: f.firstSubmitted || null,
      latestSubmittedAt: latest.get(id)?.submittedAt || s.resubmittedAt || s.submittedAt || null,
      approvedAt: s.approvedAt || h.approvedAt || null,
      postedAt: s.postedAt || h.postedAt || null,
      awaitingReview: Boolean(s.awaitingReview),
      pauseState: s.pauseState || null,
      pausedSince: pause?.startedAt || null,
      pauseReason: pause ? pause.reason || pause.note || null : null,
      blockedSince: f.blocker?.since || null,
      blockerReason: f.blocker ? f.blocker.reason || null : null,
      delayReason: mayReadReason && lastReason ? { category: lastReason.category, note: lastReason.note } : null,
      approvedByName: approver ? reviewerNames.get(idOf(approver.reviewedById)) || null : null,
      approverIds: waiting.map((p) => p.id),
      approverNames: waiting.map((p) => p.name),
    };
  });

  const planMap = new Map(plans.map((p) => [idOf(p), { id: idOf(p), submittedAt: p.submittedAt, approvedAt: p.approvedAt }]));
  return { rows, steps: engineSteps, plans: planMap };
}

/** Pieces of the period (a day wider on each side; the engine keeps exactly the IST days). */
function periodPieceQuery(period, calendar) {
  const query = {
    postingDate: { $gte: new Date(keyToStoredDate(period.start).getTime() - DAY), $lt: new Date(keyToStoredDate(addDaysKey(period.end, 1)).getTime() + DAY) },
    rowStatus: { $in: [...PLANNED_ROW_STATUSES] },
  };
  if (calendar !== 'all') {
    query.$or = calendar === 'sm' ? [{ calendar: 'sm' }, { calendar: null }, { calendar: { $exists: false } }] : [{ calendar }];
  }
  return query;
}

/** GET /api/reports/v2 */
export async function reportV2(rawQuery, access, { now = new Date() } = {}) {
  const q = parseV2Query(rawQuery, now);
  const period = periodRange(q.period, q.date);
  const pieces = await ContentPiece.find(periodPieceQuery(period, q.calendar)).select(PIECE_FIELDS).lean();
  const input = await loadEngineInput(pieces, { now, access });
  const result = summarize(input.rows, input.steps, { period, calendar: q.calendar, person: q.person, now }, input.plans);
  const personName = q.person !== 'all' ? (await Person.findById(q.person).select('name').lean())?.name || null : null;
  const start = (q.page - 1) * q.limit;
  return {
    period,
    filters: { period: q.period, date: q.date, calendar: q.calendar, person: q.person, personName },
    summary: result.summary,
    statusBreakdown: result.statusBreakdown,
    byCalendar: result.byCalendar,
    trend: result.trend,
    delayReasons: result.delayReasons,
    works: { items: result.works.slice(start, start + q.limit), total: result.works.length, page: q.page, limit: q.limit },
  };
}

/** GET /api/reports/v2/works/:contentPieceId */
export async function workDetailV2(id, access, { now = new Date() } = {}) {
  if (!mongoose.isValidObjectId(id)) throw notFound();
  const piece = await ContentPiece.findById(id).select(PIECE_FIELDS).lean();
  if (!piece) throw notFound();
  const input = await loadEngineInput([piece], { now, access });
  if (access.mode === 'self' && !input.steps.some((s) => !s.isSkipped && s.ownerId === access.self)) throw notFound();
  const row = input.rows[0];
  const plan = row.planId ? input.plans.get(row.planId) || null : null;
  const detail = workTimeline(row, input.steps, plan, now);
  return { ...detail, plan: plan ? { submittedAt: plan.submittedAt || null, approvedAt: plan.approvedAt || null } : null };
}
