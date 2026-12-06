import mongoose from 'mongoose';
import {
  CALENDAR_KEYS,
  DELAY_REASONS,
  DELAY_SUMMARY_CAUSED,
  DELAY_SUMMARY_NONE,
  DELAY_SUMMARY_WAITING,
  PLANNED_ROW_STATUSES,
  REPORT_EXPORT_MAX_WORKS,
  REPORT_STATUS_BUCKETS,
  delayGroupOf,
  groupStepsByRow,
  addDaysKey,
  isDayKey,
  isReportPeriodType,
  keyToStoredDate,
  liveSteps,
  periodRange,
  ratingAverage,
  rootCause,
  rowsInReport,
  summarize,
  todayKey,
  workTimeline,
  reworkDetails,
  reworkCoachingNote,
  isFirstPassStep,
  isReviewedStep,
} from '@mmp/shared';
import { ContentPiece } from '../calendar/contentPiece.model.js';
import { CalendarPlan } from '../calendar/plan.model.js';
import { WorkItem } from '../workItems/model.js';
import { Submission } from '../submissions/model.js';
import { Person } from '../people/model.js';
import { ActivityEvent } from '../activity/model.js';
import { markAwaitingReview } from '../workItems/reviewState.js';
import { evaluateSteps } from '../workItems/timeLabels.js';
import { reviewersFor } from '../../lib/accessResolver.js';
import { oneRatingPerStep } from '../submissions/ratingsPerStep.js';

/**
 * Reports engine API (R1). Loads the records for a period, fills in what the shared engine needs
 * (first submission and blockers from evaluateSteps, waiting-for-approval from markAwaitingReview,
 * latest version and approver from Submission, who can decide from the access resolver) and calls
 * the shared definitions (@mmp/shared reports.ts). One query per collection for the period, never
 * one per row or step. Dashboard v2 (dashboardV2.service.js) reads through loadEngineInput; the
 * profile KPIs (profileKpis.js) have their own queries.
 */

const DAY = 86400000;
export const DEFAULT_LIMIT = 50;
export const MAX_LIMIT = 200;
export const WORK_SORTS = ['publish', 'publish_desc', 'delay', 'reworks'];
/** The works table's rework filter: every work, or only works with a rework in the period. */
export const REWORK_FILTERS = ['all', 'has'];
export const DELAY_GROUPS = [...DELAY_REASONS, DELAY_SUMMARY_WAITING, DELAY_SUMMARY_CAUSED, DELAY_SUMMARY_NONE];
const MAX_SEARCH = 100;

const idOf = (v) => String(v?._id || v || '');
const badRequest = (field, message) => Object.assign(new Error(message), { statusCode: 400, code: 'INVALID_PARAMS', details: { field } });
const notFound = () => Object.assign(new Error('Not found'), { statusCode: 404, code: 'NOT_FOUND' });

const positiveInt = (raw, field, fallback, max = Infinity) => {
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > max) throw badRequest(field, `${field} must be a whole number from 1${max !== Infinity ? ` to ${max}` : ''}.`);
  return n;
};

/**
 * The query, checked: period week|month|year, date YYYY-MM-DD (default today, IST), calendar, person,
 * page, limit; and for the works table only (R2): status (a status bucket), delay (a delay-summary
 * group), q (topic search) and sort (publish | publish_desc | delay).
 */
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
  const status = query.status === undefined || query.status === '' ? 'all' : String(query.status);
  if (status !== 'all' && !REPORT_STATUS_BUCKETS.includes(status)) throw badRequest('status', `status must be all or one of ${REPORT_STATUS_BUCKETS.join(', ')}.`);
  const delay = query.delay === undefined || query.delay === '' ? 'all' : String(query.delay);
  if (delay !== 'all' && !DELAY_GROUPS.includes(delay)) throw badRequest('delay', 'delay must be all or one of the delay reason groups.');
  const search = query.q === undefined ? '' : String(query.q).trim();
  if (search.length > MAX_SEARCH) throw badRequest('q', `q must be at most ${MAX_SEARCH} characters.`);
  const sort = query.sort === undefined || query.sort === '' ? 'publish' : String(query.sort);
  if (!WORK_SORTS.includes(sort)) throw badRequest('sort', `sort must be one of ${WORK_SORTS.join(', ')}.`);
  const rework = query.rework === undefined || query.rework === '' ? 'all' : String(query.rework);
  if (!REWORK_FILTERS.includes(rework)) throw badRequest('rework', 'rework must be all or has.');
  return { period, date, calendar, person, page, limit, status, delay, q: search, sort, rework };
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
      ? Submission.find({ workItemId: { $in: stepIds }, version: { $gt: 0 } })
          .select('workItemId version status submittedAt submittedById reviewedAt reviewedById updatedAt changeRequest')
          .lean()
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
  // Rework: every version sent back ("Request changes"). The cause, note and owner at that moment
  // are saved on the version (changeRequest); decisions saved before that read them from their
  // activity event (one query for all of them), the owner from who handed the version in.
  const sentBack = versions.filter((v) => v.status === 'changes_requested');
  const older = sentBack.filter((v) => !v.changeRequest);
  const olderEvents = new Map(
    older.length
      ? (
          await ActivityEvent.find({ action: 'submission.revision_requested', entityId: { $in: older.map((v) => v._id) } })
            .select('entityId metadata')
            .lean()
        ).map((e) => [idOf(e.entityId), e.metadata || {}])
      : []
  );
  const ownerAtDecision = (v) => idOf(v.changeRequest?.ownerId) || idOf(v.submittedById) || null;
  const reviewerIds = [
    ...new Set(
      [...[...approving.values()].map((v) => idOf(v.reviewedById)), ...sentBack.flatMap((v) => [idOf(v.reviewedById), ownerAtDecision(v)])].filter((id) =>
        mongoose.isValidObjectId(id)
      )
    ),
  ];
  const reviewerNames = new Map(
    reviewerIds.length ? (await Person.find({ _id: { $in: reviewerIds } }).select('name').lean()).map((p) => [idOf(p), p.name || '']) : []
  );
  const roundsByStep = new Map();
  for (const v of sentBack) {
    const key = idOf(v.workItemId);
    const old = olderEvents.get(idOf(v)) || {};
    const ownerId = ownerAtDecision(v);
    if (!roundsByStep.has(key)) roundsByStep.set(key, []);
    roundsByStep.get(key).push({
      version: v.version,
      decidedAt: v.reviewedAt || v.updatedAt || null,
      reviewerName: v.reviewedById ? reviewerNames.get(idOf(v.reviewedById)) || null : null,
      rootCause: v.changeRequest ? v.changeRequest.rootCause || null : old.rootCause || null,
      comment: v.changeRequest ? v.changeRequest.comment || null : old.comment || null,
      ownerId,
      ownerName: ownerId ? reviewerNames.get(ownerId) || null : null,
    });
  }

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
      reworkRounds: roundsByStep.get(id) || [],
    };
  });

  const planMap = new Map(plans.map((p) => [idOf(p), { id: idOf(p), submittedAt: p.submittedAt, approvedAt: p.approvedAt }]));
  // The raw steps and their facts stay with the input for the person-only quality block (R4).
  return { rows, steps: engineSteps, plans: planMap, rawSteps: steps, facts };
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

/**
 * Works published outside the period with a rework decided in it (reworks count by the IST day of
 * the decision): their pieces join the input, so the rework figures see them; the works table,
 * cards and charts never do (they keep the works published in the period).
 */
async function piecesWithReworkIn(period, calendar, loadedIds) {
  const from = new Date(keyToStoredDate(period.start).getTime() - DAY);
  const to = new Date(keyToStoredDate(addDaysKey(period.end, 1)).getTime() + DAY);
  const decided = await Submission.find({
    status: 'changes_requested',
    $or: [{ reviewedAt: { $gte: from, $lt: to } }, { reviewedAt: null, updatedAt: { $gte: from, $lt: to } }],
  })
    .select('workItemId')
    .lean();
  if (!decided.length) return [];
  const pieceIds = (await WorkItem.find({ _id: { $in: [...new Set(decided.map((d) => idOf(d.workItemId)))] } }).select('contentPieceId').lean())
    .map((w) => idOf(w.contentPieceId))
    .filter((id) => mongoose.isValidObjectId(id) && !loadedIds.has(id));
  if (!pieceIds.length) return [];
  const query = { _id: { $in: [...new Set(pieceIds)] }, rowStatus: { $in: [...PLANNED_ROW_STATUSES] } };
  if (calendar !== 'all') {
    query.$or = calendar === 'sm' ? [{ calendar: 'sm' }, { calendar: null }, { calendar: { $exists: false } }] : [{ calendar }];
  }
  return ContentPiece.find(query).select(PIECE_FIELDS).lean();
}

/**
 * Rework rounds as a viewer may read them. The cause shows to report viewers; the reviewer's note
 * is review text: the round's owner and review.read_all only. Own-scope (self) viewers read cause
 * and note on their own rounds only.
 */
export function scrubRound(round, access) {
  const own = Boolean(access?.self) && round.ownerId === access.self;
  if (access?.mode === 'self' && !own) return { ...round, cause: null, causeGroup: null, causeGroupLabel: null, comment: null };
  if (!own && !access?.reviewText) return { ...round, comment: null };
  return round;
}

/** The report for checked filters: everything but the works page; `works` is the whole table list. */
async function buildReport(q, access, now) {
  const period = periodRange(q.period, q.date);
  const inPeriod = await ContentPiece.find(periodPieceQuery(period, q.calendar)).select(PIECE_FIELDS).lean();
  const pieces = [...inPeriod, ...(await piecesWithReworkIn(period, q.calendar, new Set(inPeriod.map((p) => idOf(p)))))];
  const input = await loadEngineInput(pieces, { now, access });
  const result = summarize(input.rows, input.steps, { period, calendar: q.calendar, person: q.person, now }, input.plans);
  const personName = q.person !== 'all' ? (await Person.findById(q.person).select('name').lean())?.name || null : null;
  const works = tableWorks(result.works, input, { ...q, now });
  const base = {
    period,
    filters: { period: q.period, date: q.date, calendar: q.calendar, person: q.person, personName, status: q.status, delay: q.delay, q: q.q, sort: q.sort, rework: q.rework },
    people: peopleOf(input, period, q.calendar, access),
    summary: result.summary,
    statusBreakdown: result.statusBreakdown,
    byCalendar: result.byCalendar,
    trend: result.trend,
    delayReasons: result.delayReasons,
  };
  // One person only, never for everyone (no per-person comparisons).
  const extra = {};
  if (q.person !== 'all') {
    const filters = { period, calendar: q.calendar, person: q.person, now };
    extra.quality = await qualityOf(input, period, q.calendar, q.person);
    extra.reworkDetails = reworkDetails(input.rows, input.steps, filters).map((r) => scrubRound(r, access));
    // The needs-coaching note: leaders (team.profile.view) looking at someone else; never the
    // person themselves, never "all"; computed on the fly, never stored or sent anywhere.
    if (access?.mode === 'full' && access.coaching && q.person !== access.self) {
      extra.coaching = reworkCoachingNote(input.rows, input.steps, filters);
    }
  }
  return { base, extra, works, input, period };
}

/** GET /api/reports/v2 */
export async function reportV2(rawQuery, access, { now = new Date() } = {}) {
  const q = parseV2Query(rawQuery, now);
  const { base, extra, works } = await buildReport(q, access, now);
  const start = (q.page - 1) * q.limit;
  return { ...base, works: { items: works.slice(start, start + q.limit), total: works.length, page: q.page, limit: q.limit }, ...extra };
}

/** A late or overdue work: the ones the export explains step by step. */
export const needsExplaining = (w) => w.bucket === 'completed_late' || w.bucket === 'overdue';

/**
 * GET /api/reports/v2/export (R5): the same report and filters as GET /api/reports/v2 (page and
 * limit ignored) with every work of the table, and for each late or overdue work its step
 * timeline (the same as /works/:id). Above REPORT_EXPORT_MAX_WORKS works: 400, narrow the filters.
 */
export async function exportV2(rawQuery, access, { now = new Date(), maxWorks = REPORT_EXPORT_MAX_WORKS } = {}) {
  const { page: _page, limit: _limit, format: _format, ...rest } = rawQuery || {};
  const q = parseV2Query(rest, now);
  const { base, extra: withCoaching, works, input } = await buildReport(q, access, now);
  // The needs-coaching note is never in a file (CSV, PDF): it is shown on screen only.
  const { coaching: _coaching, ...extra } = withCoaching;
  if (works.length > maxWorks) {
    const err = new Error(`This report has ${works.length} works; an export holds at most ${maxWorks}. Narrow the filters (a shorter period, one calendar or a status) and try again.`);
    err.statusCode = 400;
    err.code = 'TOO_MANY_WORKS';
    err.details = { total: works.length, max: maxWorks };
    throw err;
  }
  const stepsByRow = groupStepsByRow(input.steps);
  const rowById = new Map(input.rows.map((r) => [r.id, r]));
  const timelineOf = (w) => {
    const row = rowById.get(w.id);
    const plan = row?.planId ? input.plans.get(row.planId) || null : null;
    const detail = workTimeline(row, stepsByRow.get(w.id) || [], plan, now);
    const steps = detail.steps.map((st) => ({ ...st, reworkRounds: st.reworkRounds.map((r) => scrubRound(r, access)) }));
    return { workId: w.id, steps, totalReworks: detail.totalReworks, stuckAt: detail.stuckAt, rootCause: detail.rootCause, plan: plan ? { submittedAt: plan.submittedAt || null, approvedAt: plan.approvedAt || null } : null };
  };
  // The root cause in full (category, note, who) for every work, for the CSV.
  const causes = new Map(
    works.map((w) => {
      const row = rowById.get(w.id);
      const plan = row?.planId ? input.plans.get(row.planId) || null : null;
      return [w.id, rootCause(stepsByRow.get(w.id) || [], plan, now).root];
    }),
  );
  return {
    ...base,
    works: { items: works, total: works.length },
    ...extra,
    details: works.filter(needsExplaining).map(timelineOf),
    causes,
    generatedAt: now.toISOString(),
  };
}

/**
 * The person-only quality block (R4): over that person's live steps on the report's works.
 * Ratings: one per step (the rating on its latest approved version), the 3-rating minimum for
 * the average and (so a single score is never shown) for the distribution. First pass: finished
 * review steps (Post never counts) approved without changes requested; the same rules as the
 * profile's earlier figures.
 */
async function qualityOf(input, period, calendar, person) {
  const stepsByRow = groupStepsByRow(input.steps);
  const included = new Set(rowsInReport(input.rows, stepsByRow, { period, calendar, person }).map((r) => r.id));
  const own = (input.rawSteps || []).filter((s) => included.has(idOf(s.contentPieceId)) && !s.isSkipped && idOf(s.ownerId) === person);
  const ratings = await oneRatingPerStep(own.map((s) => s._id));
  const scores = [...ratings.values()].map((r) => r.score);
  const avg = ratingAverage(scores);
  const distribution = avg.average === null ? null : [1, 2, 3, 4, 5].map((score) => ({ score, count: scores.filter((n) => n === score).length }));
  // First pass: the rework engine's rule (reports.ts): approved on the first submitted version.
  const engineOwn = input.steps.filter((s) => included.has(s.rowId) && !s.isSkipped && s.ownerId === person);
  const candidates = engineOwn.filter(isReviewedStep);
  const firstPass = candidates.filter(isFirstPassStep).length;
  return {
    ratingsCount: avg.count,
    averageRating: avg.average,
    ratingDistribution: distribution,
    firstPassRate: candidates.length ? Math.round((firstPass / candidates.length) * 100) : null,
    firstPassCount: firstPass,
    firstPassBase: candidates.length,
  };
}

/**
 * The Person filter's choices (names only): owners of live steps on the period's works for the
 * calendar, whatever person is picked (own-scope access: only the viewer). Never contact details,
 * never figures per person.
 */
function peopleOf(input, period, calendar, access) {
  const stepsByRow = groupStepsByRow(input.steps);
  const names = new Map();
  for (const row of rowsInReport(input.rows, stepsByRow, { period, calendar, person: 'all' })) {
    for (const s of liveSteps(stepsByRow.get(row.id) || [])) {
      if (access?.mode === 'self' && s.ownerId !== access.self) continue;
      if (s.ownerId && !names.has(s.ownerId)) names.set(s.ownerId, s.ownerName || 'Unnamed');
    }
  }
  return [...names.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

const delayOf = (w) => Math.max(w.daysLate || 0, w.daysOverdue || 0);

/**
 * The works table (R2): the engine's works narrowed by status bucket, delay group (the same groups
 * as the delay chips, counted over the same steps: every live step, or only the person's own) and a
 * topic search, then sorted. The summary, donut, chips and charts are never narrowed by these.
 */
function tableWorks(works, input, { status, delay, q, sort, person, now, rework = 'all' }) {
  let list = works;
  if (status !== 'all') list = list.filter((w) => w.bucket === status);
  if (rework === 'has') list = list.filter((w) => w.reworks > 0);
  if (q) {
    const needle = q.toLowerCase();
    list = list.filter((w) => String(w.topic || '').toLowerCase().includes(needle));
  }
  if (delay !== 'all') {
    const stepsByRow = groupStepsByRow(input.steps);
    const rowById = new Map(input.rows.map((r) => [r.id, r]));
    list = list.filter((w) => {
      const steps = stepsByRow.get(w.id) || [];
      const row = rowById.get(w.id);
      const plan = row?.planId ? input.plans.get(row.planId) || null : null;
      const chain = rootCause(steps, plan, now);
      return liveSteps(steps).some((s) => (person === 'all' || String(s.ownerId || '') === person) && delayGroupOf(s, chain, now) === delay);
    });
  }
  if (sort === 'publish_desc') list = [...list].reverse();
  else if (sort === 'reworks') list = [...list].sort((a, b) => b.reworks - a.reworks || String(a.publishDate || '').localeCompare(String(b.publishDate || '')) || a.topic.localeCompare(b.topic));
  else if (sort === 'delay') list = [...list].sort((a, b) => delayOf(b) - delayOf(a) || String(a.publishDate || '').localeCompare(String(b.publishDate || '')) || a.topic.localeCompare(b.topic));
  return list;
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
  const steps = detail.steps.map((st) => ({ ...st, reworkRounds: st.reworkRounds.map((r) => scrubRound(r, access)) }));
  return { ...detail, steps, plan: plan ? { submittedAt: plan.submittedAt || null, approvedAt: plan.approvedAt || null } : null };
}
