/**
 * Reports engine (R1): ONE set of report definitions for the Reports page, the calendar filter,
 * the individual/profile report and the PDF. Pure functions, no database: the API loads the
 * records, fills in history (first submission, blockers, awaiting review, approvers) and calls
 * these; the web can call the same functions on the same shapes.
 *
 * Dates are IST calendar days ('YYYY-MM-DD'), compared as strings, with the shared helpers
 * (dateKeyOf, istDayDiff, isPastDueDay, lateDays, upstreamDelay, arrivedLateDelay), so the result
 * is the same on any server or browser time zone.
 *
 * Guardrails: names appear on each work and step only. Nothing here groups, totals, ranks or
 * compares people. Display only.
 *
 * ── Definitions ────────────────────────────────────────────────────────────────────────────────
 * Period       week = Monday–Sunday (IST), month, or year. A work belongs to the period by its
 *              publish date (IST).
 * Planned      plan rows with rowStatus submitted, changes_requested or approved (drafts are not
 *              counted), publish date in the period.
 * Approved     planned rows with rowStatus approved.
 * Completed    postable (a Post step that is not skipped): the Post step is Published; completed
 *              date = postedAt (else the row's publishedAt). Non-postable (no live Post step):
 *              the final live step is Approved; completed date = its approvedAt.
 * On time      completed date ≤ publish date (IST). Late: completed after it. A completed work with
 *              no recorded date counts as on time (nothing shows it was late).
 * Pending      approved rows not completed, each in exactly one bucket, first match wins:
 *              overdue (an open, unlocked step past its due day that is not waiting on a
 *              reviewer) > waiting approval (a step submitted and waiting on a reviewer) > in
 *              progress (any step started or finished) > not started. Rows submitted but not
 *              approved: "awaiting plan approval".
 * Step late    handed in (first submission; posting for Post) after its due day: the same IST
 *              rule as delay reasons (isLateSubmission / lateDays).
 * Step overdue open (not finished), unlocked, past its due day (IST) and NOT waiting on a reviewer
 *              (its latest version submitted): that wait is the approver's (an approval wait),
 *              never the owner's. A locked step waits on an earlier one and is never overdue
 *              itself. A step sent back and still in rework past its due day IS overdue. The
 *              same rule as the Overdue label (stepTimeLabels).
 * Skipped      skipped steps are ignored everywhere.
 * Stuck        pending and (overdue, or waiting for approval more than STUCK_WAIT_DAYS days).
 * Trend        buckets by publish date: week → days, month → weeks (Mon–Sun, cut at the month's
 *              edges), year → months. Each bucket: planned, completed and on time of the works
 *              published in it, so the buckets add up to the summary.
 * Person       a work is included when the person owns a live step in it; step figures (overdue
 *              steps, late steps, delay reasons) count only that person's steps. Their own
 *              figures, never compared with anyone else.
 * Rework       1 rework = 1 "Request changes" decision on a step version (a Submission sent back,
 *              status changes_requested). Each step counts separately; skipped steps never count;
 *              clip reshoot flags (MediaItem reshoot_needed) are never counted (a Shoot step sent
 *              back is one decision, one rework). Counted in the period by the IST day of the
 *              decision, on any work of the calendar (not only the works published in the period);
 *              attributed to the step's owner at the moment of the decision (with the Person filter,
 *              only that person's). A work's "reworks" in the table: its reworks decided in the
 *              period; the summary adds the ones on works published outside the period
 *              (onOtherWorks), so totalReworks = Σ works' reworks + onOtherWorks.
 * First pass   a finished review step (not skipped, not Post) approved on its first submitted
 *              version: no version of it was ever sent back. Over the report's works (the person's
 *              own steps with the Person filter); the profile quality block uses the same figure.
 * Rework cause the cause chosen on the decision, in groups: worker side (Technical error, Brand
 *              guideline deviation), not worker side (Brief unclear, Creative direction unclear,
 *              Scope change, Approval delay), Other, and Not recorded (older decisions saved
 *              without a cause; never worker side). Display only: no ranking, no penalties, no
 *              effect on ratings, workload or anything else.
 */
import {
  CALENDAR_KEYS,
  CANONICAL_REVISION_ROOT_CAUSES,
  DELAY_REASONS,
  getCalendarDefinition,
  isFinishedStepStatus,
  istDayDiff,
} from "./index";
import {
  addDaysKey,
  arrivedLateDelay,
  dateKeyOf,
  daysBetweenKeys,
  isPastDueDay,
  lateDays,
  todayKey,
  upstreamDelay,
} from "./planRows";

type DateLike = string | Date | number | null | undefined;

// ─────────────────────────────────────────────────────────────────────────────
// Periods
// ─────────────────────────────────────────────────────────────────────────────

export const REPORT_PERIOD_TYPES = ["week", "month", "year"] as const;
export type ReportPeriodType = (typeof REPORT_PERIOD_TYPES)[number];
export const isReportPeriodType = (v: unknown): v is ReportPeriodType =>
  typeof v === "string" && (REPORT_PERIOD_TYPES as readonly string[]).includes(v);

export interface ReportBucket {
  /** A day ('YYYY-MM-DD') for week buckets and month-period weeks (their first day), 'YYYY-MM' for year buckets. */
  key: string;
  label: string;
  /** Inclusive IST days. */
  start: string;
  end: string;
}

export interface ReportPeriod {
  type: ReportPeriodType;
  /** Inclusive IST days. */
  start: string;
  end: string;
  label: string;
  /** A day in the previous / next period (its first day), for the prev / next buttons. */
  prevKey: string;
  nextKey: string;
  buckets: ReportBucket[];
}

const DAY_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** A real calendar day written 'YYYY-MM-DD' (31 Feb is not). */
export function isDayKey(value: unknown): value is string {
  if (typeof value !== "string" || !DAY_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

const weekdayOf = (key: string) => (new Date(`${key}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday = 0
const lastDayOfMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m: 1..12
const pad = (n: number) => String(n).padStart(2, "0");
const dayLabel = (key: string) => `${Number(key.slice(8, 10))} ${MONTHS[Number(key.slice(5, 7)) - 1]}`;

/** ISO-8601 week number and its year (the week with the year's first Thursday is Week 1). */
export function isoWeekOf(key: string): { week: number; year: number } {
  const thursday = addDaysKey(key, 3 - weekdayOf(key));
  const year = Number(thursday.slice(0, 4));
  const week = Math.floor(daysBetweenKeys(`${year}-01-01`, thursday) / 7) + 1;
  return { week, year };
}

/** The Monday of the IST week a day falls in. */
export const weekStartKey = (key: string) => addDaysKey(key, -weekdayOf(key));

/**
 * The period of a type that contains the day `dateKey` (IST): its first and last day, a label,
 * a day in the previous and next period, and the trend buckets. Null for a bad type or day.
 */
export function periodRange(type: unknown, dateKey: unknown): ReportPeriod | null {
  if (!isReportPeriodType(type) || !isDayKey(dateKey)) return null;
  const y = Number(dateKey.slice(0, 4));
  const m = Number(dateKey.slice(5, 7));
  if (type === "week") {
    const start = weekStartKey(dateKey);
    const end = addDaysKey(start, 6);
    const { week, year } = isoWeekOf(start);
    const buckets = Array.from({ length: 7 }, (_, i) => {
      const key = addDaysKey(start, i);
      return { key, label: `${WEEKDAYS[i]} ${dayLabel(key)}`, start: key, end: key };
    });
    return {
      type,
      start,
      end,
      label: `Week ${week}, ${year} (${dayLabel(start)} to ${dayLabel(end)})`,
      prevKey: addDaysKey(start, -7),
      nextKey: addDaysKey(start, 7),
      buckets,
    };
  }
  if (type === "month") {
    const start = `${y}-${pad(m)}-01`;
    const end = `${y}-${pad(m)}-${pad(lastDayOfMonth(y, m))}`;
    const buckets: ReportBucket[] = [];
    let cur = start;
    while (cur <= end) {
      const sunday = addDaysKey(cur, 6 - weekdayOf(cur));
      const last = sunday < end ? sunday : end;
      buckets.push({ key: cur, label: cur === last ? dayLabel(cur) : `${dayLabel(cur)} to ${dayLabel(last)}`, start: cur, end: last });
      cur = addDaysKey(last, 1);
    }
    const prev = m === 1 ? `${y - 1}-12-01` : `${y}-${pad(m - 1)}-01`;
    const next = m === 12 ? `${y + 1}-01-01` : `${y}-${pad(m + 1)}-01`;
    return { type, start, end, label: `${MONTH_NAMES[m - 1]} ${y}`, prevKey: prev, nextKey: next, buckets };
  }
  const buckets = Array.from({ length: 12 }, (_, i) => ({
    key: `${y}-${pad(i + 1)}`,
    label: MONTHS[i],
    start: `${y}-${pad(i + 1)}-01`,
    end: `${y}-${pad(i + 1)}-${pad(lastDayOfMonth(y, i + 1))}`,
  }));
  return { type, start: `${y}-01-01`, end: `${y}-12-31`, label: String(y), prevKey: `${y - 1}-01-01`, nextKey: `${y + 1}-01-01`, buckets };
}

/** The bucket a day falls in, or null when outside the period. */
export function bucketOf(period: ReportPeriod, key: string | null): ReportBucket | null {
  if (!key || key < period.start || key > period.end) return null;
  return period.buckets.find((b) => key >= b.start && key <= b.end) || null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Inputs
// ─────────────────────────────────────────────────────────────────────────────

/** Plan row statuses that count as planned (drafts are not). */
export const PLANNED_ROW_STATUSES = ["submitted", "changes_requested", "approved"] as const;
/** Waiting on a reviewer longer than this many days makes a pending work stuck. */
export const STUCK_WAIT_DAYS = 2;

export interface ReportRowInput {
  id: string;
  topic?: string | null;
  contentType?: string | null;
  calendar?: string | null;
  postingDate: DateLike;
  rowStatus?: string | null;
  hasPostStage?: boolean | null;
  publishedAt?: DateLike;
  planId?: string | null;
}

export interface ReportPlanInput {
  id?: string | null;
  submittedAt?: DateLike;
  approvedAt?: DateLike;
}

export interface ReportStepInput {
  id: string;
  rowId: string;
  stageKey: string;
  stageOrder?: number | null;
  status: string;
  isSkipped?: boolean | null;
  isLocked?: boolean | null;
  ownerId?: string | null;
  ownerName?: string | null;
  deadline?: DateLike;
  dueDate?: DateLike;
  createdAt?: DateLike;
  unlockedAt?: DateLike;
  startedAt?: DateLike;
  /** First hand-in: the first version's submit time (stored, else from history); a Post step's posting. */
  firstSubmittedAt?: DateLike;
  /** The latest version's submit time (approval wait). */
  latestSubmittedAt?: DateLike;
  approvedAt?: DateLike;
  postedAt?: DateLike;
  /** Submitted and waiting on a reviewer (the latest version is still "submitted"). */
  awaitingReview?: boolean | null;
  pauseState?: string | null;
  pausedSince?: DateLike;
  pauseReason?: string | null;
  /** Active blocker since (a Blocker record, or an open blocked interval). */
  blockedSince?: DateLike;
  blockerReason?: string | null;
  /** The latest delay reason given on this step (only when the viewer may see it). */
  delayReason?: { category: string; note: string } | null;
  /** Who approved the approving version. */
  approvedByName?: string | null;
  /** While waiting: who can decide (review.decide on the step's calendar). */
  approverIds?: string[] | null;
  approverNames?: string[] | null;
  /** Rework: every "Request changes" decision on this step's versions (any order). */
  reworkRounds?: ReworkRoundInput[] | null;
}

/** One "Request changes" decision on a version of a step, as the API loads it. */
export interface ReworkRoundInput {
  version: number;
  decidedAt: DateLike;
  reviewerName?: string | null;
  /** The cause chosen on the decision; null on older decisions saved without one. */
  rootCause?: string | null;
  comment?: string | null;
  /** The step's owner at the moment of the decision. */
  ownerId?: string | null;
  ownerName?: string | null;
}

// ─────────────────────────────────────────────────────────────────────────────
// Step facts
// ─────────────────────────────────────────────────────────────────────────────

const orderOf = (s: ReportStepInput) => (typeof s.stageOrder === "number" ? s.stageOrder : 0);
/** The live (not skipped) steps of a work, in pipeline order. */
export const liveSteps = (steps: ReportStepInput[]) =>
  (steps || []).filter((s) => s && !s.isSkipped).sort((a, b) => orderOf(a) - orderOf(b));

const dueOf = (s: ReportStepInput) => s.deadline || s.dueDate || null;
const dueKeyOf = (s: ReportStepInput) => dateKeyOf(dueOf(s));
const isPost = (s: ReportStepInput) => s.stageKey === "Post";
const isDone = (s: ReportStepInput) => isFinishedStepStatus(s.status);
/** The day it was handed in: posting for Post, else the first submission. */
const handInKey = (s: ReportStepInput) => dateKeyOf(isPost(s) ? s.postedAt || s.firstSubmittedAt : s.firstSubmittedAt);
/** The day it was finished: posting for Post, else approval. */
const doneKeyOf = (s: ReportStepInput) => (isDone(s) ? dateKeyOf(isPost(s) ? s.postedAt || s.firstSubmittedAt : s.approvedAt) : null);
const isStarted = (s: ReportStepInput) =>
  isDone(s) || Boolean(s.startedAt) || Boolean(s.firstSubmittedAt) || ["In Progress", "Feedback", "Pending", "Blocked"].includes(s.status);

/** Handed in after its due day (IST): the delay-reason rule. Days late, 0 when on time or not handed in. */
export function stepLateDays(s: ReportStepInput): number {
  const at = handInKey(s);
  return at ? lateDays(dueOf(s), at) : 0;
}

/** Open (not finished), unlocked and past its due day (IST), whatever it is waiting on. */
function stepPastDueDays(s: ReportStepInput, now: DateLike = new Date()): number {
  if (!s || s.isSkipped || isDone(s) || s.isLocked) return 0;
  return isPastDueDay(dueOf(s), now as Date) ? lateDays(dueOf(s), now as Date) : 0;
}

/**
 * Days overdue, 0 when not overdue: open, unlocked, past its due day (IST) and not waiting on a
 * reviewer. A step waiting for approval is never overdue; the wait is the approver's.
 */
export function stepOverdueDays(s: ReportStepInput, now: DateLike = new Date()): number {
  if (!s || s.awaitingReview) return 0;
  return stepPastDueDays(s, now);
}

/**
 * The upstream delay of a step, exactly as the delay-reason feature works it out (upstreamOf):
 * the previous live step approved after its own due day, else the step reached its owner after its
 * due day (unlocked, or created when it is the first step).
 */
export function stepUpstream(step: ReportStepInput, previous: ReportStepInput | null) {
  const fromPrevious = upstreamDelay(step as never, (previous as never) || null);
  if (fromPrevious) return fromPrevious;
  const availableAt = step.unlockedAt || (!previous ? step.createdAt : null);
  return arrivedLateDelay(dueOf(step), availableAt);
}

// ─────────────────────────────────────────────────────────────────────────────
// Completion and status buckets
// ─────────────────────────────────────────────────────────────────────────────

export function completionOf(row: ReportRowInput, steps: ReportStepInput[]): { completed: boolean; at: string | null; via: "post" | "final_step" | null } {
  const live = liveSteps(steps);
  if (!live.length) return { completed: false, at: null, via: null };
  const post = live.find(isPost);
  if (post) {
    if (post.status !== "Published") return { completed: false, at: null, via: null };
    return { completed: true, at: dateKeyOf(post.postedAt) || dateKeyOf(row.publishedAt), via: "post" };
  }
  const final = live[live.length - 1];
  if (!isDone(final)) return { completed: false, at: null, via: null };
  return { completed: true, at: dateKeyOf(final.approvedAt), via: "final_step" };
}

export const REPORT_STATUS_BUCKETS = [
  "completed_on_time",
  "completed_late",
  "overdue",
  "waiting_approval",
  "in_progress",
  "not_started",
  "awaiting_plan_approval",
] as const;
export type ReportStatusBucket = (typeof REPORT_STATUS_BUCKETS)[number];
export const REPORT_STATUS_LABELS: Record<ReportStatusBucket, string> = {
  completed_on_time: "Completed on time",
  completed_late: "Completed late",
  overdue: "Overdue",
  waiting_approval: "Waiting for approval",
  in_progress: "In progress",
  not_started: "Not started",
  awaiting_plan_approval: "Awaiting plan approval",
};

export const isPlannedRow = (row: ReportRowInput) => (PLANNED_ROW_STATUSES as readonly string[]).includes(String(row?.rowStatus || ""));
export const isApprovedRow = (row: ReportRowInput) => row?.rowStatus === "approved";

/** Whole IST days the step has been waiting on its reviewer (null when not waiting). */
export function approvalWaitDays(s: ReportStepInput, now: DateLike = new Date()): number | null {
  if (!s.awaitingReview || isDone(s)) return null;
  const since = s.latestSubmittedAt || s.firstSubmittedAt;
  if (!since) return 0;
  return Math.max(0, istDayDiff(now as Date, since) ?? 0);
}

/** The one status bucket of a planned row. Null for a row that is not planned (draft). */
export function statusBucketOf(row: ReportRowInput, steps: ReportStepInput[], now: DateLike = new Date()): ReportStatusBucket | null {
  if (!isPlannedRow(row)) return null;
  if (!isApprovedRow(row)) return "awaiting_plan_approval";
  const done = completionOf(row, steps);
  const publishKey = dateKeyOf(row.postingDate);
  if (done.completed) return done.at && publishKey && done.at > publishKey ? "completed_late" : "completed_on_time";
  const live = liveSteps(steps);
  if (live.some((s) => stepOverdueDays(s, now) > 0)) return "overdue";
  if (live.some((s) => !isDone(s) && s.awaitingReview)) return "waiting_approval";
  if (live.some(isStarted)) return "in_progress";
  return "not_started";
}

// ─────────────────────────────────────────────────────────────────────────────
// Where a work is stuck
// ─────────────────────────────────────────────────────────────────────────────

export type StuckState =
  | "not_started_overdue"
  | "in_progress_overdue"
  | "waiting_approval"
  | "changes_requested"
  | "blocked"
  | "paused"
  | "locked";

export interface StuckAt {
  stepId: string;
  stageKey: string;
  ownerId: string | null;
  ownerName: string | null;
  state: StuckState;
  /** Days in that state: blocked or paused since, waiting since the latest submission, else days past due. */
  days: number;
  approverIds?: string[];
  approverNames?: string[];
  reason?: string | null;
}

/**
 * Where an unfinished work stands: its current step (the first unfinished live step that is
 * unlocked, else the first unfinished one) when it is blocked, paused, locked, waiting for
 * approval, sent back, or past its due day. Null when finished or simply on track.
 */
export function stuckAt(steps: ReportStepInput[], now: DateLike = new Date()): StuckAt | null {
  const open = liveSteps(steps).filter((s) => !isDone(s));
  if (!open.length) return null;
  const s = open.find((x) => !x.isLocked) || open[0];
  const base = { stepId: s.id, stageKey: s.stageKey, ownerId: s.ownerId || null, ownerName: s.ownerName || null };
  const due = dueOf(s);
  const overdue = isPastDueDay(due, now as Date) ? lateDays(due, now as Date) : 0;
  const since = (v: DateLike) => (v ? Math.max(0, istDayDiff(now as Date, v) ?? 0) : 0);
  if (s.blockedSince || s.status === "Blocked") return { ...base, state: "blocked", days: since(s.blockedSince), reason: s.blockerReason || null };
  if (s.pauseState === "paused") return { ...base, state: "paused", days: since(s.pausedSince), reason: s.pauseReason || null };
  if (s.isLocked) return { ...base, state: "locked", days: overdue };
  if (s.awaitingReview) {
    return {
      ...base,
      state: "waiting_approval",
      days: approvalWaitDays(s, now) ?? 0,
      approverIds: [...(s.approverIds || [])],
      approverNames: [...(s.approverNames || [])],
    };
  }
  if (s.status === "Feedback") return { ...base, state: "changes_requested", days: overdue };
  if (overdue > 0) {
    return { ...base, state: isStarted(s) ? "in_progress_overdue" : "not_started_overdue", days: overdue, reason: s.delayReason?.category || null };
  }
  return null;
}

/** Pending and (overdue, or waiting for approval more than STUCK_WAIT_DAYS days). */
export function isStuck(row: ReportRowInput, steps: ReportStepInput[], now: DateLike = new Date()): boolean {
  const bucket = statusBucketOf(row, steps, now);
  if (bucket === "overdue") return true;
  if (bucket !== "waiting_approval" && bucket !== "in_progress" && bucket !== "not_started") return false;
  return liveSteps(steps).some((s) => (approvalWaitDays(s, now) ?? 0) > STUCK_WAIT_DAYS);
}

// ─────────────────────────────────────────────────────────────────────────────
// Root cause
// ─────────────────────────────────────────────────────────────────────────────

export type RootCauseKind = "late_step" | "approval_wait" | "plan_approval" | "arrived_late";

export interface RootCause {
  kind: RootCauseKind;
  stepId: string | null;
  stageKey: string | null;
  ownerId: string | null;
  ownerName: string | null;
  /** IST days late (the step's finish, or today when still open, against its due day). */
  days: number;
  /** Still open (overdue now) rather than finished late. */
  open: boolean;
  delayReason: { category: string; note: string } | null;
  approverName: string | null;
  approverNames: string[];
  text: string;
}

const dayWord = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

export function rootCauseText(c: Omit<RootCause, "text">): string {
  const who = (name: string | null) => (name ? ` (${name})` : "");
  switch (c.kind) {
    case "plan_approval":
      return `Plan approved ${dayWord(c.days)} after the first step's deadline`;
    case "arrived_late":
      return `${c.stageKey} reached its owner ${dayWord(c.days)} after its deadline`;
    case "approval_wait":
      return c.open
        ? `${c.stageKey} waiting for approval, ${dayWord(c.days)} past its deadline${c.approverNames.length ? ` (${c.approverNames.join(", ")})` : ""}`
        : `${c.stageKey} approved ${dayWord(c.days)} late, waiting for approval${who(c.approverName)}`;
    default:
      return `${c.stageKey}${c.open ? ` ${dayWord(c.days)} overdue` : ` approved ${dayWord(c.days)} late`}${who(c.ownerName)}${c.delayReason ? `: ${c.delayReason.category}` : ""}`;
  }
}

const cause = (c: Omit<RootCause, "text">): RootCause => ({ ...c, text: rootCauseText(c) });

export interface RootCauseResult {
  /** The earliest cause in the chain, or null when nothing was late. */
  root: RootCause | null;
  /** For each late step whose lateness came from an earlier one: the cause it traces back to. */
  causedBy: Record<string, RootCause>;
  /** Each step's own origin cause (it was the first late link). */
  origins: Record<string, RootCause>;
  /** Each live step's upstream delay, as the delay-reason feature records it. */
  upstream: Record<string, ReturnType<typeof stepUpstream>>;
}

/**
 * The cause chain of one work (pipeline order, skipped steps ignored). A step is late when it was
 * handed in after its due day, is open past it, or was approved after it. Its lateness comes from
 * upstream when the previous step was approved late or the step reached its owner late (the
 * delay-reason rules); then it is `causedBy` the cause the previous step traces back to (late plan
 * approval for the first step). Otherwise it is an origin: a late step (owner, days, delay reason)
 * or, when handed in on time, an approval wait (approver, days).
 */
export function rootCause(steps: ReportStepInput[], _plan: ReportPlanInput | null = null, now: DateLike = new Date()): RootCauseResult {
  const live = liveSteps(steps);
  const causedBy: Record<string, RootCause> = {};
  const origins: Record<string, RootCause> = {};
  const upstream: Record<string, ReturnType<typeof stepUpstream>> = {};
  let root: RootCause | null = null;
  // The cause that made the previous step finish late (or still late), carried down the chain.
  let carry: RootCause | null = null;

  live.forEach((s, i) => {
    const prev = i > 0 ? live[i - 1] : null;
    const up = stepUpstream(s, prev);
    upstream[s.id] = up;
    const dueKey = dueKeyOf(s);
    const handIn = handInKey(s);
    const doneKey = doneKeyOf(s);
    // Past due whatever it waits on: a step waiting on a reviewer past its due day is still late
    // work, caused by the approval wait (below), though it is not overdue for its owner.
    const overdueNow = stepPastDueDays(s, now);
    const lateHandIn = Boolean(dueKey && handIn && handIn > dueKey);
    const finishedLate = Boolean(dueKey && doneKey && doneKey > dueKey);
    const waitingPastDue = Boolean(!isDone(s) && s.awaitingReview && !lateHandIn && overdueNow > 0);
    const late = lateHandIn || overdueNow > 0 || finishedLate;
    if (!late) {
      carry = null;
      return;
    }
    const days = doneKey && dueKey ? daysBetweenKeys(dueKey, doneKey) : overdueNow || (handIn && dueKey ? daysBetweenKeys(dueKey, handIn) : 0);

    let inherited: RootCause | null = null;
    if (up && "stageKey" in up && prev) {
      inherited = carry;
    } else if (up && "kind" in up && up.kind === "arrived_late") {
      inherited = !prev
        ? cause({ kind: "plan_approval", stepId: null, stageKey: null, ownerId: null, ownerName: null, days: up.daysLate, open: false, delayReason: null, approverName: null, approverNames: [] })
        : cause({ kind: "arrived_late", stepId: s.id, stageKey: s.stageKey, ownerId: s.ownerId || null, ownerName: s.ownerName || null, days: up.daysLate, open: false, delayReason: null, approverName: null, approverNames: [] });
    }
    if (inherited) {
      causedBy[s.id] = inherited;
      carry = inherited;
      if (!root) root = inherited;
      return;
    }
    const base = { stepId: s.id, stageKey: s.stageKey, ownerId: s.ownerId || null, ownerName: s.ownerName || null, days, open: !isDone(s) };
    const origin =
      (!lateHandIn && finishedLate && !isPost(s)) || waitingPastDue
        ? cause({ ...base, kind: "approval_wait", delayReason: null, approverName: s.approvedByName || null, approverNames: [...(s.approverNames || [])] })
        : cause({ ...base, kind: "late_step", delayReason: s.delayReason || null, approverName: null, approverNames: [] });
    origins[s.id] = origin;
    carry = origin;
    if (!root) root = origin;
  });
  return { root, causedBy, origins, upstream };
}

// ─────────────────────────────────────────────────────────────────────────────
// Summary
// ─────────────────────────────────────────────────────────────────────────────

export const DELAY_SUMMARY_WAITING = "Waiting for approval";
export const DELAY_SUMMARY_CAUSED = "Caused by earlier step";
export const DELAY_SUMMARY_NONE = "No reason given";

export interface ReportFiltersInput {
  period: ReportPeriod;
  /** A calendar key, or 'all'. */
  calendar?: string | null;
  /** A person id, or 'all'. */
  person?: string | null;
  now?: DateLike;
}

export interface ReportWork {
  id: string;
  topic: string;
  contentType: string;
  calendar: string;
  calendarName: string;
  publishDate: string | null;
  rowStatus: string;
  bucket: ReportStatusBucket;
  bucketLabel: string;
  completedDate: string | null;
  /** Completed late: days after the publish date. */
  daysLate: number;
  /** Pending: the most days any open step is past its due day. */
  daysOverdue: number;
  stuck: boolean;
  current: StuckAt | null;
  rootCause: string | null;
  /** Reworks decided in the period (the person's own with the Person filter); in a work's detail, all of them. */
  reworks: number;
}

export interface ReportCounts {
  planned: number;
  approved: number;
  awaitingPlanApproval: number;
  completed: number;
  onTime: number;
  late: number;
  pending: number;
}

export interface ReportSummary extends ReportCounts {
  pendingBreakdown: { overdue: number; waitingApproval: number; inProgress: number; notStarted: number };
  lateOverdueNow: { completedLate: number; overdueWorks: number; overdueSteps: number; stepsHandedInLate: number };
  stuck: number;
  rework: ReworkSummary;
}

export interface ReportResult {
  summary: ReportSummary;
  statusBreakdown: Array<{ bucket: ReportStatusBucket; label: string; count: number }>;
  byCalendar: Array<{ calendar: string; name: string } & ReportCounts>;
  trend: Array<{ key: string; label: string; start: string; end: string; planned: number; completed: number; onTime: number }>;
  delayReasons: { total: number; byCategory: Array<{ category: string; count: number }> };
  works: ReportWork[];
}

const emptyCounts = (): ReportCounts => ({ planned: 0, approved: 0, awaitingPlanApproval: 0, completed: 0, onTime: 0, late: 0, pending: 0 });
function addTo(c: ReportCounts, bucket: ReportStatusBucket) {
  c.planned += 1;
  if (bucket === "awaiting_plan_approval") {
    c.awaitingPlanApproval += 1;
    return;
  }
  c.approved += 1;
  if (bucket === "completed_on_time" || bucket === "completed_late") {
    c.completed += 1;
    if (bucket === "completed_on_time") c.onTime += 1;
    else c.late += 1;
  } else c.pending += 1;
}

const calendarOfRow = (row: ReportRowInput) => row.calendar || "sm";

/** The rows a report covers: planned, publish date in the period, the calendar, and (person) owning a live step. */
export function rowsInReport(rows: ReportRowInput[], stepsByRow: Map<string, ReportStepInput[]>, filters: ReportFiltersInput): ReportRowInput[] {
  const { period } = filters;
  const calendar = filters.calendar && filters.calendar !== "all" ? filters.calendar : null;
  const person = filters.person && filters.person !== "all" ? String(filters.person) : null;
  return (rows || []).filter((row) => {
    if (!isPlannedRow(row)) return false;
    const key = dateKeyOf(row.postingDate);
    if (!key || key < period.start || key > period.end) return false;
    if (calendar && calendarOfRow(row) !== calendar) return false;
    if (person && !liveSteps(stepsByRow.get(row.id) || []).some((s) => String(s.ownerId || "") === person)) return false;
    return true;
  });
}

export function groupStepsByRow(steps: ReportStepInput[]): Map<string, ReportStepInput[]> {
  const map = new Map<string, ReportStepInput[]>();
  for (const s of steps || []) {
    if (!s) continue;
    const key = String(s.rowId);
    if (!map.has(key)) map.set(key, []);
    (map.get(key) as ReportStepInput[]).push(s);
  }
  return map;
}

/** One work's line in the works table. */
export function workOf(row: ReportRowInput, steps: ReportStepInput[], plan: ReportPlanInput | null, now: DateLike = new Date()): ReportWork {
  const bucket = statusBucketOf(row, steps, now) as ReportStatusBucket;
  const done = completionOf(row, steps);
  const publishDate = dateKeyOf(row.postingDate);
  const live = liveSteps(steps);
  const pending = bucket !== "completed_on_time" && bucket !== "completed_late" && bucket !== "awaiting_plan_approval";
  const chain = rootCause(steps, plan, now);
  const calendar = calendarOfRow(row);
  return {
    id: row.id,
    topic: row.topic || "",
    contentType: row.contentType || "",
    calendar,
    calendarName: getCalendarDefinition(calendar)?.name || calendar,
    publishDate,
    rowStatus: String(row.rowStatus || ""),
    bucket,
    bucketLabel: REPORT_STATUS_LABELS[bucket],
    completedDate: done.at,
    daysLate: bucket === "completed_late" && done.at && publishDate ? daysBetweenKeys(publishDate, done.at) : 0,
    daysOverdue: pending ? Math.max(0, ...live.map((s) => stepOverdueDays(s, now))) : 0,
    stuck: pending && isStuck(row, steps, now),
    current: pending ? stuckAt(steps, now) : null,
    rootCause: chain.root ? chain.root.text : null,
    reworks: live.reduce((n, s) => n + (s.reworkRounds || []).length, 0),
  };
}

/** Which delay-summary group a late step falls in (null when the step is not late). */
export function delayGroupOf(s: ReportStepInput, chain: RootCauseResult, now: DateLike = new Date()): string | null {
  if (chain.causedBy[s.id]) return DELAY_SUMMARY_CAUSED;
  const origin = chain.origins[s.id];
  if (!origin) return null;
  if (origin.kind === "approval_wait") return DELAY_SUMMARY_WAITING;
  if (s.delayReason?.category) return s.delayReason.category;
  void now;
  return DELAY_SUMMARY_NONE;
}

/**
 * The whole report for a period: summary, status breakdown (the donut), by calendar, trend, delay
 * reasons and the works table (all works; the API pages it). Invariants: approved ≤ planned;
 * completed + pending = approved; on time + late = completed; the donut adds up to planned; by
 * calendar and the trend add up to the summary.
 */
export function summarize(
  rows: ReportRowInput[],
  steps: ReportStepInput[],
  filters: ReportFiltersInput,
  plans: Map<string, ReportPlanInput> | null = null
): ReportResult {
  const now = filters.now ?? new Date();
  const person = filters.person && filters.person !== "all" ? String(filters.person) : null;
  const stepsByRow = groupStepsByRow(steps);
  const included = rowsInReport(rows, stepsByRow, filters);

  const summary: ReportSummary = {
    ...emptyCounts(),
    pendingBreakdown: { overdue: 0, waitingApproval: 0, inProgress: 0, notStarted: 0 },
    lateOverdueNow: { completedLate: 0, overdueWorks: 0, overdueSteps: 0, stepsHandedInLate: 0 },
    stuck: 0,
    rework: reworkSummary(rows, steps, filters),
  };
  const reworksOfRow = reworksByRow(rows, steps, filters);
  const breakdown = new Map<ReportStatusBucket, number>(REPORT_STATUS_BUCKETS.map((b) => [b, 0]));
  const calendars = filters.calendar && filters.calendar !== "all" ? [filters.calendar] : [...CALENDAR_KEYS];
  const byCalendar = new Map<string, ReportCounts>(calendars.map((c) => [c, emptyCounts()]));
  const trend = filters.period.buckets.map((b) => ({ key: b.key, label: b.label, start: b.start, end: b.end, planned: 0, completed: 0, onTime: 0 }));
  const delayCounts = new Map<string, number>([...DELAY_REASONS, DELAY_SUMMARY_WAITING, DELAY_SUMMARY_CAUSED, DELAY_SUMMARY_NONE].map((k) => [k, 0]));
  const works: ReportWork[] = [];

  for (const row of included) {
    const rowSteps = stepsByRow.get(row.id) || [];
    const plan = row.planId && plans ? plans.get(String(row.planId)) || null : null;
    const work = { ...workOf(row, rowSteps, plan, now), reworks: reworksOfRow.get(row.id) || 0 };
    works.push(work);
    const bucket = work.bucket;
    addTo(summary, bucket);
    breakdown.set(bucket, (breakdown.get(bucket) || 0) + 1);
    const cal = byCalendar.get(work.calendar);
    if (cal) addTo(cal, bucket);
    const b = bucketOf(filters.period, work.publishDate);
    const t = b ? trend.find((x) => x.key === b.key) : null;
    if (t) {
      t.planned += 1;
      if (bucket === "completed_on_time" || bucket === "completed_late") t.completed += 1;
      if (bucket === "completed_on_time") t.onTime += 1;
    }
    if (bucket === "overdue") summary.pendingBreakdown.overdue += 1;
    else if (bucket === "waiting_approval") summary.pendingBreakdown.waitingApproval += 1;
    else if (bucket === "in_progress") summary.pendingBreakdown.inProgress += 1;
    else if (bucket === "not_started") summary.pendingBreakdown.notStarted += 1;
    if (work.stuck) summary.stuck += 1;

    // Step figures: every live step, or only the person's own.
    const chain = rootCause(rowSteps, plan, now);
    for (const s of liveSteps(rowSteps)) {
      if (person && String(s.ownerId || "") !== person) continue;
      if (stepOverdueDays(s, now) > 0) summary.lateOverdueNow.overdueSteps += 1;
      if (stepLateDays(s) > 0) summary.lateOverdueNow.stepsHandedInLate += 1;
      const group = delayGroupOf(s, chain, now);
      if (group) delayCounts.set(group, (delayCounts.get(group) || 0) + 1);
    }
  }
  summary.lateOverdueNow.completedLate = summary.late;
  summary.lateOverdueNow.overdueWorks = summary.pendingBreakdown.overdue;

  works.sort((a, b) => String(a.publishDate || "").localeCompare(String(b.publishDate || "")) || a.topic.localeCompare(b.topic) || a.id.localeCompare(b.id));
  const byCategory = [...delayCounts.entries()].map(([category, count]) => ({ category, count }));
  return {
    summary,
    statusBreakdown: REPORT_STATUS_BUCKETS.map((bucket) => ({ bucket, label: REPORT_STATUS_LABELS[bucket], count: breakdown.get(bucket) || 0 })),
    byCalendar: calendars.map((calendar) => ({ calendar, name: getCalendarDefinition(calendar)?.name || calendar, ...(byCalendar.get(calendar) as ReportCounts) })),
    trend,
    delayReasons: { total: byCategory.reduce((n, c) => n + c.count, 0), byCategory },
    works,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Rework (display only: no ranking, no penalties, no effect on anything else)
// ─────────────────────────────────────────────────────────────────────────────

export const REWORK_NOT_RECORDED = "Not recorded";
/**
 * Every cause a rework can show: the seven canonical causes (CANONICAL_REVISION_ROOT_CAUSES, in
 * that order; written out because this module loads before index.ts finishes), then "Not recorded".
 */
export const REWORK_CAUSES = [
  "Brief unclear",
  "Creative direction unclear",
  "Technical error",
  "Brand guideline deviation",
  "Scope change",
  "Approval delay",
  "Other",
  "Not recorded",
] as const;
export type ReworkCause = (typeof REWORK_CAUSES)[number];

export const REWORK_CAUSE_GROUPS = ["worker_side", "not_worker_side", "other", "not_recorded"] as const;
export type ReworkCauseGroup = (typeof REWORK_CAUSE_GROUPS)[number];
export const REWORK_CAUSE_GROUP_LABELS: Record<ReworkCauseGroup, string> = {
  worker_side: "Worker side",
  not_worker_side: "Not worker side",
  other: "Other",
  not_recorded: "Not recorded",
};
const REWORK_GROUP_OF: Record<ReworkCause, ReworkCauseGroup> = {
  "Technical error": "worker_side",
  "Brand guideline deviation": "worker_side",
  "Brief unclear": "not_worker_side",
  "Creative direction unclear": "not_worker_side",
  "Scope change": "not_worker_side",
  "Approval delay": "not_worker_side",
  Other: "other",
  [REWORK_NOT_RECORDED]: "not_recorded",
};
/** Older values that saved records may hold, read as their canonical cause. */
const LEGACY_REWORK_CAUSE: Record<string, ReworkCause> = {
  "Brief ambiguity": "Brief unclear",
  "Script change": "Scope change",
  "Visual defect": "Technical error",
  "Audio issue": "Technical error",
  "TL approval delay": "Approval delay",
};
/** The cause a rework shows: a canonical cause (older values mapped), else "Not recorded". */
export function reworkCauseOf(rootCause: unknown): ReworkCause {
  const v = typeof rootCause === "string" ? rootCause.trim() : "";
  if ((CANONICAL_REVISION_ROOT_CAUSES as readonly string[]).includes(v)) return v as ReworkCause;
  return LEGACY_REWORK_CAUSE[v] || REWORK_NOT_RECORDED;
}
export const reworkCauseGroupOf = (cause: unknown): ReworkCauseGroup => REWORK_GROUP_OF[reworkCauseOf(cause)];
export const isWorkerSideCause = (cause: unknown) => reworkCauseGroupOf(cause) === "worker_side";

export interface ReworkRound {
  /** IST day of the decision. */
  date: string | null;
  version: number;
  reviewerName: string | null;
  cause: ReworkCause;
  causeGroup: ReworkCauseGroup;
  causeGroupLabel: string;
  comment: string | null;
  ownerId: string | null;
  ownerName: string | null;
}

/** A step's reworks, oldest first. The owner at decision time, else the step's owner. */
export function stepReworkRounds(s: ReportStepInput): ReworkRound[] {
  return [...(s?.reworkRounds || [])]
    .filter(Boolean)
    .sort((a, b) => (Number(a.version) || 0) - (Number(b.version) || 0))
    .map((r) => {
      const cause = reworkCauseOf(r.rootCause);
      const group = REWORK_GROUP_OF[cause];
      return {
        date: dateKeyOf(r.decidedAt),
        version: Number(r.version) || 0,
        reviewerName: r.reviewerName || null,
        cause,
        causeGroup: group,
        causeGroupLabel: REWORK_CAUSE_GROUP_LABELS[group],
        comment: r.comment ? String(r.comment) : null,
        ownerId: r.ownerId ? String(r.ownerId) : s.ownerId ? String(s.ownerId) : null,
        ownerName: r.ownerId ? r.ownerName || null : s.ownerName || null,
      };
    });
}

export interface ReworkSummary {
  /** "Request changes" decisions in the period (the person's own with the Person filter). */
  totalReworks: number;
  /** Steps with at least one of those reworks. */
  stepsSentBack: number;
  /** Of totalReworks: the ones on works published outside the period (not in the works table). */
  onOtherWorks: number;
  /** Finished review steps on the report's works (the person's own): the first-pass base. */
  reviewedSteps: number;
  /** Of reviewedSteps: approved on their first submitted version. */
  firstPassSteps: number;
  firstPassRate: number | null;
  byCause: Array<{ cause: ReworkCause; group: ReworkCauseGroup; count: number }>;
  byCauseGroup: Array<{ group: ReworkCauseGroup; label: string; count: number }>;
}

/** A finished review step: counted for first pass (Post never is). */
export const isReviewedStep = (s: ReportStepInput) => Boolean(s) && !s.isSkipped && !isPost(s) && isDone(s);
/** Approved on its first submitted version: no version was ever sent back. */
export const isFirstPassStep = (s: ReportStepInput) => isReviewedStep(s) && (s.reworkRounds || []).length === 0;

/** The rows whose reworks count: planned rows of the calendar, whatever their publish date. */
function reworkRows(rows: ReportRowInput[], filters: ReportFiltersInput): ReportRowInput[] {
  const calendar = filters.calendar && filters.calendar !== "all" ? filters.calendar : null;
  return (rows || []).filter((row) => row && isPlannedRow(row) && (!calendar || calendarOfRow(row) === calendar));
}

/** The reworks counted in a report: decided in the period (IST), the person's own with the filter. */
export function reworksInPeriod(rows: ReportRowInput[], steps: ReportStepInput[], filters: ReportFiltersInput): Array<{ rowId: string; step: ReportStepInput; round: ReworkRound }> {
  const person = filters.person && filters.person !== "all" ? String(filters.person) : null;
  const stepsByRow = groupStepsByRow(steps);
  const out: Array<{ rowId: string; step: ReportStepInput; round: ReworkRound }> = [];
  for (const row of reworkRows(rows, filters)) {
    for (const s of liveSteps(stepsByRow.get(row.id) || [])) {
      for (const round of stepReworkRounds(s)) {
        if (!round.date || round.date < filters.period.start || round.date > filters.period.end) continue;
        if (person && round.ownerId !== person) continue;
        out.push({ rowId: row.id, step: s, round });
      }
    }
  }
  return out;
}

/** Reworks decided in the period, per work. */
export function reworksByRow(rows: ReportRowInput[], steps: ReportStepInput[], filters: ReportFiltersInput): Map<string, number> {
  const map = new Map<string, number>();
  for (const r of reworksInPeriod(rows, steps, filters)) map.set(r.rowId, (map.get(r.rowId) || 0) + 1);
  return map;
}

/** The steps counted for first pass: finished review steps on the report's works (the person's own). */
export function reviewedStepsInReport(rows: ReportRowInput[], steps: ReportStepInput[], filters: ReportFiltersInput): ReportStepInput[] {
  const person = filters.person && filters.person !== "all" ? String(filters.person) : null;
  const stepsByRow = groupStepsByRow(steps);
  const out: ReportStepInput[] = [];
  for (const row of rowsInReport(rows, stepsByRow, filters)) {
    for (const s of liveSteps(stepsByRow.get(row.id) || [])) {
      if (person && String(s.ownerId || "") !== person) continue;
      if (isReviewedStep(s)) out.push(s);
    }
  }
  return out;
}

/** The rework card: totals, causes and first pass. Invariants: Σ byCause = Σ byCauseGroup = totalReworks. */
export function reworkSummary(rows: ReportRowInput[], steps: ReportStepInput[], filters: ReportFiltersInput): ReworkSummary {
  const counted = reworksInPeriod(rows, steps, filters);
  const inTable = new Set(rowsInReport(rows, groupStepsByRow(steps), filters).map((r) => r.id));
  const byCause = new Map<ReworkCause, number>(REWORK_CAUSES.map((c) => [c, 0]));
  const byGroup = new Map<ReworkCauseGroup, number>(REWORK_CAUSE_GROUPS.map((g) => [g, 0]));
  for (const { round } of counted) {
    byCause.set(round.cause, (byCause.get(round.cause) || 0) + 1);
    byGroup.set(round.causeGroup, (byGroup.get(round.causeGroup) || 0) + 1);
  }
  const reviewed = reviewedStepsInReport(rows, steps, filters);
  const firstPass = reviewed.filter(isFirstPassStep).length;
  return {
    totalReworks: counted.length,
    stepsSentBack: new Set(counted.map((c) => c.step.id)).size,
    onOtherWorks: counted.filter((c) => !inTable.has(c.rowId)).length,
    reviewedSteps: reviewed.length,
    firstPassSteps: firstPass,
    firstPassRate: reviewed.length ? Math.round((firstPass / reviewed.length) * 100) : null,
    byCause: REWORK_CAUSES.map((cause) => ({ cause, group: REWORK_GROUP_OF[cause], count: byCause.get(cause) || 0 })),
    byCauseGroup: REWORK_CAUSE_GROUPS.map((group) => ({ group, label: REWORK_CAUSE_GROUP_LABELS[group], count: byGroup.get(group) || 0 })),
  };
}

export interface ReworkDetail extends ReworkRound {
  workId: string;
  topic: string;
  publishDate: string | null;
  stepId: string;
  stageKey: string;
}

/** One person's reworks in the period, newest first (the profile's "View details"). */
export function reworkDetails(rows: ReportRowInput[], steps: ReportStepInput[], filters: ReportFiltersInput): ReworkDetail[] {
  const rowById = new Map((rows || []).map((r) => [r.id, r]));
  return reworksInPeriod(rows, steps, filters)
    .map(({ rowId, step, round }) => ({
      ...round,
      workId: rowId,
      topic: rowById.get(rowId)?.topic || "",
      publishDate: dateKeyOf(rowById.get(rowId)?.postingDate),
      stepId: step.id,
      stageKey: step.stageKey,
    }))
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")) || a.topic.localeCompare(b.topic) || a.stepId.localeCompare(b.stepId) || b.version - a.version);
}

export const REWORK_COACHING_MIN_STEPS = 4;
export const REWORK_COACHING_FIRST_PASS_BELOW = 50;

export interface ReworkCoachingNote {
  text: string;
  /** N: reviewed steps with a worker-side rework by this person. */
  workerSideSteps: number;
  /** M: the person's reviewed steps. */
  reviewedSteps: number;
  byCause: Array<{ cause: ReworkCause; count: number }>;
}

/**
 * The needs-coaching note, for one person (never "all"): at least 4 reviewed steps, and fewer than
 * half of them passed without a worker-side rework (worker-side causes only; every other cause and
 * "Not recorded" never count). The API shows it to leaders only, never to the person; nothing is
 * stored or sent.
 */
export function reworkCoachingNote(rows: ReportRowInput[], steps: ReportStepInput[], filters: ReportFiltersInput): ReworkCoachingNote | null {
  const person = filters.person && filters.person !== "all" ? String(filters.person) : null;
  if (!person) return null;
  const reviewed = reviewedStepsInReport(rows, steps, filters);
  if (reviewed.length < REWORK_COACHING_MIN_STEPS) return null;
  const counts = new Map<ReworkCause, number>();
  let workerSideSteps = 0;
  for (const s of reviewed) {
    const own = stepReworkRounds(s).filter((r) => r.ownerId === person && r.causeGroup === "worker_side");
    if (own.length) workerSideSteps += 1;
    for (const r of own) counts.set(r.cause, (counts.get(r.cause) || 0) + 1);
  }
  const passRate = ((reviewed.length - workerSideSteps) / reviewed.length) * 100;
  if (!(passRate < REWORK_COACHING_FIRST_PASS_BELOW)) return null;
  const byCause = REWORK_CAUSES.filter((c) => (counts.get(c) || 0) > 0).map((cause) => ({ cause, count: counts.get(cause) || 0 }));
  const parts = byCause.map((c) => `${c.cause} ×${c.count}`).join(", ");
  return {
    text: `Worth a coaching conversation: ${workerSideSteps} of ${reviewed.length} steps needed rework for worker-side reasons (${parts}).`,
    workerSideSteps,
    reviewedSteps: reviewed.length,
    byCause,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Work detail
// ─────────────────────────────────────────────────────────────────────────────

export interface ReportTimelineStep {
  id: string;
  stageKey: string;
  stageOrder: number;
  status: string;
  isSkipped: boolean;
  isLocked: boolean;
  ownerId: string | null;
  ownerName: string | null;
  due: string | null;
  unlocked: string | null;
  started: string | null;
  submitted: string | null;
  latestSubmitted: string | null;
  approved: string | null;
  posted: string | null;
  /** Days handed in after its due day (the delay-reason rule). */
  daysLate: number;
  /** Open and past its due day now. */
  daysOverdue: number;
  approvalWait: { days: number; approverName: string | null; approverNames: string[]; waiting: boolean } | null;
  delayReason: { category: string; note: string } | null;
  upstream: ReturnType<typeof stepUpstream>;
  causedBy: string | null;
  blocker: { reason: string | null; since: string | null } | null;
  pause: { reason: string | null; since: string | null } | null;
  /** Rework: each "Request changes" decision on this step, oldest first (skipped steps: none). */
  reworks: number;
  reworkRounds: ReworkRound[];
}

export interface ReportWorkDetail {
  work: ReportWork | null;
  steps: ReportTimelineStep[];
  stuckAt: StuckAt | null;
  rootCause: RootCause | null;
  /** Every rework on the work's live steps, whenever decided. */
  totalReworks: number;
}

/** The full step timeline of one work (skipped steps listed, never counted). */
export function workTimeline(row: ReportRowInput, steps: ReportStepInput[], plan: ReportPlanInput | null = null, now: DateLike = new Date()): ReportWorkDetail {
  const chain = rootCause(steps, plan, now);
  const ordered = [...(steps || [])].filter(Boolean).sort((a, b) => orderOf(a) - orderOf(b));
  const list = ordered.map((s): ReportTimelineStep => {
    const waiting = !isDone(s) && Boolean(s.awaitingReview);
    const decidedWait =
      isDone(s) && !isPost(s) && s.approvedAt && (s.latestSubmittedAt || s.firstSubmittedAt)
        ? Math.max(0, istDayDiff(s.approvedAt, (s.latestSubmittedAt || s.firstSubmittedAt) as DateLike) ?? 0)
        : null;
    return {
      id: s.id,
      stageKey: s.stageKey,
      stageOrder: orderOf(s),
      status: s.status,
      isSkipped: Boolean(s.isSkipped),
      isLocked: Boolean(s.isLocked),
      ownerId: s.ownerId || null,
      ownerName: s.ownerName || null,
      due: dueKeyOf(s),
      unlocked: dateKeyOf(s.unlockedAt),
      started: dateKeyOf(s.startedAt),
      submitted: dateKeyOf(s.firstSubmittedAt),
      latestSubmitted: dateKeyOf(s.latestSubmittedAt),
      approved: isPost(s) ? null : dateKeyOf(s.approvedAt),
      posted: isPost(s) ? dateKeyOf(s.postedAt) : null,
      daysLate: s.isSkipped ? 0 : stepLateDays(s),
      daysOverdue: stepOverdueDays(s, now),
      approvalWait: waiting
        ? { days: approvalWaitDays(s, now) ?? 0, approverName: null, approverNames: [...(s.approverNames || [])], waiting: true }
        : decidedWait !== null
          ? { days: decidedWait, approverName: s.approvedByName || null, approverNames: [], waiting: false }
          : null,
      delayReason: s.delayReason || null,
      upstream: s.isSkipped ? null : chain.upstream[s.id] ?? null,
      causedBy: chain.causedBy[s.id] ? `Caused by ${chain.causedBy[s.id].text}` : null,
      blocker: s.blockedSince || s.status === "Blocked" ? { reason: s.blockerReason || null, since: dateKeyOf(s.blockedSince) } : null,
      pause: s.pauseState === "paused" ? { reason: s.pauseReason || null, since: dateKeyOf(s.pausedSince) } : null,
      reworks: s.isSkipped ? 0 : (s.reworkRounds || []).length,
      reworkRounds: s.isSkipped ? [] : stepReworkRounds(s),
    };
  });
  return {
    work: isPlannedRow(row) ? workOf(row, steps, plan, now) : null,
    steps: list,
    stuckAt: stuckAt(steps, now),
    rootCause: chain.root,
    totalReworks: list.reduce((n, st) => n + st.reworks, 0),
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Right now (Dashboard v2, D1)
// ─────────────────────────────────────────────────────────────────────────────
// The live view on the same definitions as the reports: no period, every rule the engine's own
// (step overdue, completion, waiting for approval, skipped steps ignored, IST days). Approved plan
// rows only (the rows that have steps); an approved row is never "done" by itself.

/** The board's stages, in this order. */
export const NOW_BOARD_STAGES = ["Script", "Shoot", "Content", "Design", "Edit", "Post"] as const;

export type StepNowState =
  | "done"
  | "blocked"
  | "paused"
  | "locked"
  | "waiting_approval"
  | "changes_requested"
  | "in_progress"
  | "not_started";

/** A step's due day (IST, 'YYYY-MM-DD'), or null. */
export const stepDueKey = (s: ReportStepInput): string | null => dueKeyOf(s);

/** Live (not skipped) and not finished. */
export const isOpenStep = (s: ReportStepInput): boolean => Boolean(s) && !s.isSkipped && !isDone(s);

/** Where one step stands now, in the same order of precedence as stuckAt. */
export function stepNowState(s: ReportStepInput): StepNowState {
  if (isDone(s)) return "done";
  if (s.blockedSince || s.status === "Blocked") return "blocked";
  if (s.pauseState === "paused") return "paused";
  if (s.isLocked) return "locked";
  if (s.awaitingReview) return "waiting_approval";
  if (s.status === "Feedback") return "changes_requested";
  if (isStarted(s)) return "in_progress";
  return "not_started";
}

/** A short line for where a work is stuck (stuckAt), for lists. */
export function stuckAtText(st: StuckAt): string {
  const overdue = (n: number) => (n > 0 ? `, ${dayWord(n)} overdue` : "");
  switch (st.state) {
    case "blocked":
      return `${st.stageKey} blocked ${dayWord(st.days)}${st.reason ? `: ${st.reason}` : ""}`;
    case "paused":
      return `${st.stageKey} paused ${dayWord(st.days)}`;
    case "locked":
      return `${st.stageKey} waiting on an earlier step${overdue(st.days)}`;
    case "waiting_approval":
      return `${st.stageKey} waiting for approval ${dayWord(st.days)}${st.approverNames?.length ? ` (${st.approverNames.join(", ")})` : ""}`;
    case "changes_requested":
      return `${st.stageKey}: changes requested${overdue(st.days)}`;
    case "in_progress_overdue":
      return `${st.stageKey} ${dayWord(st.days)} overdue (in progress)${st.reason ? `: ${st.reason}` : ""}`;
    default:
      return `${st.stageKey} ${dayWord(st.days)} overdue (not started)${st.reason ? `: ${st.reason}` : ""}`;
  }
}

/** One open step of an approved row, with its facts now. */
export interface NowStep {
  row: ReportRowInput;
  step: ReportStepInput;
  state: StepNowState;
  due: string | null;
  /** Days past its due day (the engine's step-overdue rule; 0 when not overdue). */
  overdueDays: number;
  /** Days waiting on a reviewer (null when not waiting). */
  waitDays: number | null;
}

/** Every open (live, unfinished) step of the approved rows, locked ones included. */
export function nowOpenSteps(rows: ReportRowInput[], steps: ReportStepInput[], now: DateLike = new Date()): NowStep[] {
  const byRow = groupStepsByRow(steps);
  const out: NowStep[] = [];
  for (const row of rows || []) {
    if (!isApprovedRow(row)) continue;
    for (const s of liveSteps(byRow.get(row.id) || [])) {
      if (isDone(s)) continue;
      out.push({ row, step: s, state: stepNowState(s), due: dueKeyOf(s), overdueDays: stepOverdueDays(s, now), waitDays: approvalWaitDays(s, now) });
    }
  }
  return out;
}

export interface NowCounts {
  /** Open, unlocked steps due today (IST). */
  dueToday: number;
  /** Open steps past their due day: the engine's overdue steps. */
  overdueNow: number;
  waitingApproval: { count: number; oldestDays: number | null };
  /** Open steps blocked or paused. */
  blockedOrPaused: number;
  /** Approved rows publishing today (IST); completed: by the engine's Completed rule. */
  postingToday: { count: number; completed: number };
}

/** The "right now" counts over approved rows. */
export function nowCounts(rows: ReportRowInput[], steps: ReportStepInput[], now: DateLike = new Date()): NowCounts {
  const today = todayKey(now as Date);
  const open = nowOpenSteps(rows, steps, now);
  const waiting = open.filter((x) => x.state === "waiting_approval");
  const byRow = groupStepsByRow(steps);
  const posting = (rows || []).filter((r) => isApprovedRow(r) && dateKeyOf(r.postingDate) === today);
  return {
    dueToday: open.filter((x) => !x.step.isLocked && x.due === today).length,
    overdueNow: open.filter((x) => x.overdueDays > 0).length,
    waitingApproval: { count: waiting.length, oldestDays: waiting.length ? Math.max(...waiting.map((x) => x.waitDays ?? 0)) : null },
    blockedOrPaused: open.filter((x) => x.state === "blocked" || x.state === "paused").length,
    postingToday: { count: posting.length, completed: posting.filter((r) => completionOf(r, byRow.get(r.id) || []).completed).length },
  };
}

/** Approved rows completed (the engine's Completed rule) on an IST day from `fromKey` to `toKey`. */
export function completedBetween(
  rows: ReportRowInput[],
  steps: ReportStepInput[],
  fromKey: string,
  toKey: string,
): Array<{ row: ReportRowInput; at: string; onTime: boolean }> {
  const byRow = groupStepsByRow(steps);
  const out: Array<{ row: ReportRowInput; at: string; onTime: boolean }> = [];
  for (const row of rows || []) {
    if (!isApprovedRow(row)) continue;
    const done = completionOf(row, byRow.get(row.id) || []);
    if (!done.completed || !done.at || done.at < fromKey || done.at > toKey) continue;
    const publish = dateKeyOf(row.postingDate);
    out.push({ row, at: done.at, onTime: !publish || done.at <= publish });
  }
  return out;
}

/** Today (IST) for callers that want the report's "now" day. */
export const reportTodayKey = (now: DateLike = new Date()) => todayKey(now as Date);

// ─────────────────────────────────────────────────────────────────────────────
// Export (R5)
// ─────────────────────────────────────────────────────────────────────────────

/** The most works one export (PDF or CSV) may hold; above it the filters must be narrowed. */
export const REPORT_EXPORT_MAX_WORKS = 5000;

/** Keeps letters (any script), digits, spaces, dots, underscores and hyphens; collapses spaces. */
export function reportFileNamePart(value: string): string {
  return String(value ?? "")
    .replace(/[^\p{L}\p{M}\p{N} ._-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The export file name: HACA-Report-<period label>-<calendar>-<person>.<ext>, e.g.
 * "HACA-Report-Week 49 2026 30 Nov to 6 Dec-SM Calendar-Everyone.csv".
 */
export function reportExportFileName(
  parts: { periodLabel: string; calendarName: string; personName?: string | null },
  ext: "csv" | "pdf" = "csv",
): string {
  const segs = [parts.periodLabel, parts.calendarName, parts.personName || "Everyone"].map((p) => reportFileNamePart(p) || "Report");
  return `HACA-Report-${segs.join("-")}.${ext}`;
}
