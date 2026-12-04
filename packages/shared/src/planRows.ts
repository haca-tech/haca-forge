/**
 * Plan rows: one rule set for the browser (live, as you type) and the API (authoritative, on save
 * and submit). Parsing grid cells, step deadlines, the owner rule, owner suggestions and row
 * validation all live here, with the same codes and messages everywhere (docs/CALENDAR_PREPARATION.md).
 *
 * Dates are IST calendar days written 'YYYY-MM-DD' and compared as strings. "Today" is the IST day,
 * in the browser and on the server, whatever the machine's own time zone.
 *
 * Nothing here runs at module load: it only calls into index.ts from inside functions, so the
 * index <-> planRows import cycle is safe in the bundle.
 */
import {
  CALENDARS,
  DELIVERABLE_TYPE_KEYS,
  PLAN_GRID_COLUMNS,
  ROW_WORKFLOW_LABELS,
  STAGE_DUE_OFFSETS,
  VALIDATION_ERROR_CODES,
  VALIDATION_WARNING_CODES,
  defaultWorkflowFor,
  getPipelineForContent,
  istDateKey,
  isMonthKey,
  isPostableWorkType,
  matchGridOwner,
  normalizeWorkType,
  parseGridDate,
  parseGridType,
  parsePriorityInput,
  parseWorkflow,
  pickOwner,
  sourceVideoLinkError,
  withPlannedStep,
  workflowFlags,
  workflowFromFlags,
  workflowOptionsFor,
  type OwnerCandidate,
  USUAL_STAGE_OFFSETS,
} from "./index";

// ─────────────────────────────────────────────────────────────────────────────
// IST calendar days
// ─────────────────────────────────────────────────────────────────────────────

const KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Today as an IST calendar day ('YYYY-MM-DD'), on any machine. */
export function todayKey(now: Date | string | number = new Date()): string {
  return istDateKey(now) as string;
}

/**
 * A date as an IST calendar day. A 'YYYY-MM-DD' string is that day as written; a Date or an ISO
 * time is the IST day it falls on (dates stored at UTC midnight and at IST midnight both read as
 * the intended day). Null for a missing or invalid value.
 */
export function dateKeyOf(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "string" && KEY_RE.test(value)) return value;
  if (!(value instanceof Date) && typeof value !== "string" && typeof value !== "number") return null;
  return istDateKey(value as Date | string | number);
}

export function addDaysKey(key: string, days: number): string {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetweenKeys(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** The stored Date for a calendar day (UTC midnight, which reads back as the same IST day). */
export function keyToStoredDate(key: string): Date {
  return new Date(`${key}T00:00:00.000Z`);
}

// ─────────────────────────────────────────────────────────────────────────────
// Step deadlines: ONE IST calendar date
// ─────────────────────────────────────────────────────────────────────────────
// A deadline (and a posting date) is one IST calendar day, written 'YYYY-MM-DD'. It is stored as
// that day at 00:00 UTC and read back as the IST day the stored moment falls on, so it is the same
// day on any server or browser time zone (older values stored at IST midnight, 18:30 UTC the day
// before, read back as the same day too). Every write and read of a step date uses this pair.

/** 'YYYY-MM-DD' (an IST day) → the Date stored for it (00:00 UTC that day). */
export function istDateKeyToDate(key: string): Date {
  return keyToStoredDate(key);
}

/** A stored date, a Date or an ISO string → its IST day 'YYYY-MM-DD' (a key stays as written). */
export function dateToIstDateKey(value: unknown): string | null {
  return dateKeyOf(value);
}

/** The moment an IST day starts (00:00 IST = 18:30 UTC the day before). */
export function istDayStart(key: string): Date {
  return new Date(Date.parse(`${key}T00:00:00.000Z`) - 330 * 60_000);
}

/** Past its due day (IST): due before today. A step due today is never past due, at any hour. */
export function isPastDueDay(due: unknown, now: Date | string | number = new Date()): boolean {
  const key = dateKeyOf(due);
  return Boolean(key) && (key as string) < todayKey(now);
}

// ─────────────────────────────────────────────────────────────────────────────
// Late submissions (the same IST date rule everywhere)
// ─────────────────────────────────────────────────────────────────────────────

/** Submitted (or posted) after the deadline: today's IST date is after the deadline's IST date. */
export function isLateSubmission(deadline: unknown, now: Date | string | number = new Date()): boolean {
  return isPastDueDay(deadline, now);
}

/** Whole IST days after the deadline (0 when on time or no deadline). */
export function lateDays(deadline: unknown, now: Date | string | number = new Date()): number {
  const key = dateKeyOf(deadline);
  if (!key) return 0;
  return Math.max(0, daysBetweenKeys(key, todayKey(now)));
}

/** A step as upstreamDelay reads it. */
export interface DelayStep {
  stageKey?: string | null;
  deadline?: unknown;
  dueDate?: unknown;
  approvedAt?: unknown;
  ownerId?: { name?: string | null } | string | null;
  ownerName?: string | null;
}

/**
 * The previous step finished late: approved after its own deadline (IST days). Then the late
 * submission of `step` is shown as caused by it ({ stageKey, ownerName, daysLate }); else null.
 */
export function upstreamDelay(_step: DelayStep | null | undefined, previousStep: DelayStep | null | undefined): { stageKey: string; ownerName: string; daysLate: number } | null {
  if (!previousStep || !previousStep.approvedAt) return null;
  const dueKey = dateKeyOf(previousStep.deadline || previousStep.dueDate);
  const doneKey = dateKeyOf(previousStep.approvedAt);
  if (!dueKey || !doneKey || doneKey <= dueKey) return null;
  const owner = previousStep.ownerName || (previousStep.ownerId && typeof previousStep.ownerId === "object" ? previousStep.ownerId.name : "") || "";
  return { stageKey: String(previousStep.stageKey || ""), ownerName: owner, daysLate: daysBetweenKeys(dueKey, doneKey) };
}

/**
 * The step reached its owner after its own deadline: it became available (`availableAt`: its
 * unlock, or its creation for the first step) on a later IST date than the deadline. Then
 * { kind: 'arrived_late', daysLate } with daysLate = available date − deadline date; else null.
 * Used only when no previous-step delay applies (upstreamDelay comes first).
 */
export function arrivedLateDelay(deadline: unknown, availableAt: unknown): { kind: "arrived_late"; daysLate: number } | null {
  const dueKey = dateKeyOf(deadline);
  const availableKey = dateKeyOf(availableAt);
  if (!dueKey || !availableKey || availableKey <= dueKey) return null;
  return { kind: "arrived_late", daysLate: daysBetweenKeys(dueKey, availableKey) };
}

/** First and last day of a 'YYYY-MM' month. */
export function monthKeys(month: string): { startKey: string; endKey: string } | null {
  if (!isMonthKey(month)) return null;
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { startKey: `${month}-01`, endKey: `${month}-${String(last).padStart(2, "0")}` };
}

/**
 * A stored plan period as IST days. Periods are stored date-only: the start at 00:00Z (or, on older
 * plans, at IST midnight = 18:30Z the day before) and the end at 23:59:59.999Z of its last day,
 * which is already the next day in IST, so an end at that time is read as its UTC day.
 */
export function periodKeysOf(periodStart: unknown, periodEnd: unknown): { startKey: string; endKey: string } | null {
  const startKey = dateKeyOf(periodStart);
  if (!startKey || !periodEnd) return null;
  const end = new Date(periodEnd as string);
  if (isNaN(end.getTime())) return null;
  const endKey = end.getUTCHours() === 23 && end.getUTCMinutes() === 59 ? end.toISOString().slice(0, 10) : (dateKeyOf(end) as string);
  return { startKey, endKey };
}

/** '2026-12-04' -> '4 Dec 2026' (messages). */
export function formatDayKey(key: string): string {
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key || "");
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : key;
}

// ─────────────────────────────────────────────────────────────────────────────
// Steps and deadlines
// ─────────────────────────────────────────────────────────────────────────────

export interface RowFlags {
  needsScript?: boolean | null;
  needsShoot?: boolean | null;
  needsContent?: boolean | null;
  customStages?: string[] | null;
}

export type PipelineInfo = ReturnType<typeof getPipelineForContent>;

export function rowPipeline(type: string, flags: RowFlags = {}): PipelineInfo {
  return getPipelineForContent({
    contentType: type,
    needsScript: Boolean(flags.needsScript),
    needsShoot: Boolean(flags.needsShoot),
    needsContent: flags.needsContent !== false,
    customStages: flags.customStages,
  });
}

/** Production steps (every step but Post): the minimum lead time is one day per step. */
export function minLeadDays(stages: readonly string[]): number {
  return stages.filter((s) => s !== "Post").length;
}

function offsetKeyOf(info: PipelineInfo): string {
  return info.pipeline === "design" ? (info.hasPostStage ? "design_postable" : "design_non_postable") : info.pipeline;
}


/** Days before the posting date each step is usually due (STAGE_DUE_OFFSETS). */
export function stageOffsetsFor(info: PipelineInfo): Record<string, number> {
  const offsets = STAGE_DUE_OFFSETS[offsetKeyOf(info)] || {};
  // Steps a pipeline has no offset for (an "Other" deliverable's chosen steps) use their usual one
  // (read here, not copied at load: the shared bundle loads this file before index.ts).
  return Object.fromEntries(info.stages.map((s) => [s, offsets[s] ?? USUAL_STAGE_OFFSETS[s] ?? 0]));
}

/** The usual deadlines: counted back from the posting date (STAGE_DUE_OFFSETS). */
export function normalDeadlineKeys(postingKey: string, info: PipelineInfo): Record<string, string> {
  const offsets = stageOffsetsFor(info);
  return Object.fromEntries(info.stages.map((s) => [s, addDaysKey(postingKey, -(offsets[s] ?? 0))]));
}

/**
 * Automatic deadlines based purely on the 2-3 day offsets before the publish day (STAGE_DUE_OFFSETS):
 * - When there are < 2 days before the publish day (e.g. today or tomorrow), all workflow steps
 *   share the publish day (same day for all workflow).
 * - Otherwise, each step keeps its offset before the publish day, clamped to >= today.
 */
export function autoDeadlineKeys(postingKey: string, info: PipelineInfo, today: string): Record<string, string> {
  const normal = normalDeadlineKeys(postingKey, info);
  if (postingKey < today) return normal;
  if (daysBetweenKeys(today, postingKey) < 2) {
    return Object.fromEntries(info.stages.map((s) => [s, postingKey]));
  }
  const out: Record<string, string> = {};
  for (const s of info.stages) {
    const k = normal[s];
    out[s] = k < today ? today : k;
  }
  return out;
}

// ─────────────────────────────────────────────────────────────────────────────
// The owner rule (who may own a step on a calendar)
// ─────────────────────────────────────────────────────────────────────────────

/** A person as the owner rule reads them. */
export interface RulePerson {
  name: string;
  status?: string | null;
  jobRole?: string | null;
  role?: string | null;
  workPreferences?: string[] | null;
}

export interface OwnerRuleContext {
  /** Everyone an owner value may name, by id (inactive people too, for their message). */
  people: Record<string, RulePerson>;
  /** Per calendar: person id -> the steps they may own there (active; job role; Post for posters). */
  ownable: Record<string, Record<string, string[]>>;
}

const calendarName = (c: string) => (CALENDARS as Record<string, { name: string }>)[c]?.name || c;

/** Why this person cannot own this step on this calendar, or null when they can. Same words as the API's owner check. */
export function ownerProblemFor(personId: string | null | undefined, stageKey: string, calendar: string, ctx: OwnerRuleContext): string | null {
  if (!personId) return null;
  const person = ctx.people[String(personId)];
  if (!person) return "That person does not exist.";
  const name = person.name || "This person";
  if ((person.status || "active") !== "active") return `${name} is ${person.status || "not active"}, so they cannot own steps.`;
  if ((ctx.ownable[calendar]?.[String(personId)] || []).includes(stageKey)) return null;
  if (stageKey === "Post") return `${name} is not a poster on ${calendarName(calendar)}, so they cannot own its Post step.`;
  return `${name} cannot own ${stageKey} steps (job role: ${person.jobRole || "none"}).`;
}

/** Preferences only narrow: no preferences set means every step the job role allows. */
export function prefersStep(person: RulePerson | null | undefined, stageKey: string): boolean {
  const prefs = Array.isArray(person?.workPreferences) ? person!.workPreferences! : [];
  if (person?.role === "sm_manager" && stageKey === "Post") return true;
  return !prefs.length || prefs.includes(stageKey);
}

// ─────────────────────────────────────────────────────────────────────────────
// Owner suggestions (autofill): the same picks in the browser and on the API
// ─────────────────────────────────────────────────────────────────────────────

/** A person suggestions choose from: their open steps (workload) plus what the owner rule reads. */
export interface SuggestionCandidate extends OwnerCandidate {
  role?: string | null;
  workPreferences?: string[] | null;
}

export interface OwnerSuggestion {
  stageKey: string;
  ownerId: string | null;
  ownerName: string | null;
  reason: string;
  warning: string | null;
  overLimit: boolean;
}

/** Steps already planned on rows not yet approved: their owners count towards workload. */
export function plannedStepsOf(rows: Array<{ stagesGenerated?: boolean; stagePlan?: Array<{ ownerId?: unknown; dueDate?: unknown }> }>): Array<{ ownerId: string; dueKey: string | null }> {
  const out: Array<{ ownerId: string; dueKey: string | null }> = [];
  for (const r of rows || []) {
    if (r?.stagesGenerated) continue;
    for (const st of Array.isArray(r?.stagePlan) ? r.stagePlan : []) {
      const o = st?.ownerId as { _id?: unknown } | string | null | undefined;
      const id = o && typeof o === "object" ? String(o._id ?? "") : o ? String(o) : "";
      if (id) out.push({ ownerId: id, dueKey: dateKeyOf(st?.dueDate) });
    }
  }
  return out;
}

const dueIso = (key: string | null) => (key ? `${key}T12:00:00+05:30` : null);

/**
 * Suggest an owner for each step: among the people the owner rule allows (narrowed to those who
 * prefer the step, unless that leaves nobody), the one with the fewest due in the step's 7-day
 * window (pickOwner). Each pick counts before the next, so work spreads across the run.
 * `planned` are steps of other rows (same plan or upload) not yet created.
 */
export function suggestOwners(opts: {
  steps: Array<{ stageKey: string; dueKey: string | null }>;
  candidates: SuggestionCandidate[];
  /** person id -> steps they may own on this calendar */
  ownable: Record<string, string[]>;
  planned?: Array<{ ownerId: string; dueKey: string | null }>;
  now?: Date | string | number;
}): { suggestions: OwnerSuggestion[]; candidates: SuggestionCandidate[] } {
  let candidates = [...(opts.candidates || [])];
  for (const p of opts.planned || []) {
    candidates = candidates.map((c) => (c.id === p.ownerId ? withPlannedStep(c, dueIso(p.dueKey)) : c));
  }
  const now = opts.now ?? new Date();
  const suggestions: OwnerSuggestion[] = [];
  for (const { stageKey, dueKey } of opts.steps) {
    const eligible = candidates.filter((c) => (opts.ownable[c.id] || []).includes(stageKey));
    const preferred = eligible.filter((c) => prefersStep(c as RulePerson, stageKey));
    const pool = new Set((preferred.length ? preferred : eligible).map((c) => c.id));
    const pick = pickOwner(candidates, { targetDue: dueIso(dueKey), now, eligible: (c) => pool.has(c.id) });
    if (pick) {
      candidates = candidates.map((c) => (c.id === pick.candidate.id ? withPlannedStep(c, dueIso(dueKey)) : c));
      suggestions.push({ stageKey, ownerId: pick.candidate.id, ownerName: pick.candidate.name, reason: pick.reason, warning: pick.warning, overLimit: pick.overLimit });
    } else {
      suggestions.push({ stageKey, ownerId: null, ownerName: null, reason: "No eligible person for this step", warning: null, overLimit: false });
    }
  }
  return { suggestions, candidates };
}

// ─────────────────────────────────────────────────────────────────────────────
// Grid cells -> a row draft
// ─────────────────────────────────────────────────────────────────────────────

/** Owner column for each step (Content and Design are optional columns). */
export const OWNER_FIELD_BY_STAGE: Record<string, string> = {
  Script: "scriptOwner",
  Shoot: "shootOwner",
  Edit: "editOwner",
  Post: "postingOwner",
  Content: "contentOwner",
  Design: "designOwner",
};

export interface GridPerson {
  _id: string;
  name: string;
}

/** Close active names for an owner name that matched nobody: up to 3, best first. */
export function closeOwnerNames(raw: unknown, people: GridPerson[], limit = 3): GridPerson[] {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  const q = norm(String(raw ?? ""));
  if (!q) return [];
  const qTokens = q.split(" ");
  const lev = (a: string, b: string) => {
    const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      let prev = dp[0];
      dp[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const tmp = dp[j];
        dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
        prev = tmp;
      }
    }
    return dp[b.length];
  };
  const scored = (people || [])
    .map((p) => {
      const n = norm(p.name || "");
      const tokens = n.split(" ");
      // Every typed word starts a word of the name ("Riya K" -> "Riya Krishnan"): a strong match.
      const prefixAll = qTokens.every((t) => tokens.some((w) => w.startsWith(t)));
      const distance = lev(q, n);
      const tokenHit = qTokens.some((t) => t.length >= 3 && tokens.some((w) => w === t || lev(t, w) <= 1));
      // Words typed in full ("Riya") rank above words that only start one ("Riyaz").
      const exactWords = qTokens.filter((t) => tokens.includes(t)).length;
      const score = prefixAll ? -exactWords / 10 : tokenHit ? 1 + distance / 100 : distance <= Math.max(2, Math.floor(n.length / 4)) ? 2 + distance / 100 : Infinity;
      return { p, score, distance };
    })
    .filter((x) => Number.isFinite(x.score))
    .sort((a, b) => a.score - b.score || a.distance - b.distance || a.p.name.localeCompare(b.p.name));
  return scored.slice(0, limit).map((x) => x.p);
}

const str = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());
const has = (obj: object, k: string) => Object.prototype.hasOwnProperty.call(obj, k);

function parseBool(v: unknown): boolean | null {
  if (typeof v === "boolean") return v;
  const s = str(v).toLowerCase();
  if (["yes", "y", "true", "1"].includes(s)) return true;
  if (["no", "n", "false", "0", ""].includes(s)) return false;
  return null;
}

/** The stored row a grid edit applies to (only the fields the parser reads). */
export interface ExistingGridRow {
  postingDate?: unknown;
  topic?: string;
  contentType?: string;
  needsScript?: boolean;
  needsShoot?: boolean;
  needsContent?: boolean;
  customStages?: string[];
  postingTime?: string;
  priority?: string;
  remarks?: string;
  brief?: string;
  contentLink?: string;
  programOrEvent?: string;
  referenceLink?: string;
  sourceVideoLink?: string;
  stagePlan?: Array<{ stageKey: string; ownerId?: unknown; ownerSource?: string; dueDate?: unknown; dueDateSource?: string }>;
}

export interface GridRowDraft {
  postingDate: string;
  topic: string;
  type: string;
  needsScript: boolean;
  needsShoot: boolean;
  needsContent: boolean;
  customStages?: string[];
  pipelineInfo: PipelineInfo | null;
  owners: Record<string, { id?: string; name?: string; clear?: boolean }>;
  deadlines: Record<string, { value?: string; clear?: boolean }>;
  publishTime: string;
  priority: string;
  remarks: string;
  brief: string;
  contentLink: string;
  programOrEvent: string;
  referenceLink: string;
  sourceVideoLink: string;
}

export interface ParsedGridRow {
  errors: Record<string, string[]>;
  /** Close names for owner cells that matched nobody, by field (clickable in the grid). */
  hints: Record<string, GridPerson[]>;
  ignoredCells: string[];
  resolved: Record<string, { input: string; value: string; byMonth?: boolean }>;
  draft: GridRowDraft;
}

/**
 * Parse one input row (cells may be partial on update) into a draft and per-cell errors.
 * `people` are the active people an owner name may match (exact name, or the picked id).
 */
export function parseGridRow(cells: Record<string, any>, existing: ExistingGridRow | null, people: GridPerson[], { month }: { month?: string } = {}): ParsedGridRow {
  const errors: Record<string, string[]> = {};
  const hints: Record<string, GridPerson[]> = {};
  const addError = (field: string, msg: string) => {
    (errors[field] ||= []).push(msg);
  };
  const readOnly = PLAN_GRID_COLUMNS.filter((c) => !c.editable).map((c) => c.key as string);
  const ignoredCells = readOnly.filter((k) => has(cells, k) && str(cells[k]) !== "");
  const resolved: ParsedGridRow["resolved"] = {};
  const pick = (k: string, fallback: unknown) => (has(cells, k) ? cells[k] : fallback);

  let postingDate = existing ? dateKeyOf(existing.postingDate) || "" : "";
  if (has(cells, "postingDate") || !existing) {
    const r = parseGridDate(cells.postingDate, { month });
    if (r.ok) {
      postingDate = r.value;
      resolved.postingDate = { input: str(cells.postingDate), value: r.value, byMonth: Boolean(r.resolvedByMonth) };
    } else {
      postingDate = "";
      addError("postingDate", r.error);
    }
  }
  const topic = str(pick("topic", existing?.topic));
  if (topic.length < 2) addError("topic", "Topic is required.");
  let type = existing?.contentType || "";
  if (has(cells, "type") || !existing) {
    // typeExact: picked from the type list, so "Print Poster" and the other exact names stay as picked.
    const r = parseGridType(cells.type, { exact: Boolean(cells.typeExact) });
    if (r.ok && str(cells.type) !== r.value) resolved.type = { input: str(cells.type), value: r.value };
    if (r.ok) type = r.value;
    else {
      type = "";
      addError("type", r.error);
    }
  }
  // Workflow, stored as flags. New rows and blank cells get the type's default; a changed type
  // resets to its default unless a workflow is given. Older files may send Needs Script / Shoot.
  const isReel = type === "Reel";
  const typeChanged = Boolean(existing) && has(cells, "type") && type !== existing!.contentType;
  const defaultFlags = workflowFlags(defaultWorkflowFor(type) || "with_content");
  let needsScript = existing && !typeChanged ? Boolean(existing.needsScript) : defaultFlags.needsScript;
  let needsShoot = existing && !typeChanged ? Boolean(existing.needsShoot) : defaultFlags.needsShoot;
  let needsContent = existing && !typeChanged ? existing.needsContent !== false : true;
  if (has(cells, "workflow")) {
    const r = parseWorkflow(type, cells.workflow);
    if (!r.ok) addError("workflow", r.error);
    else if (type) {
      const f = workflowFlags(r.value || defaultWorkflowFor(type) || "with_content");
      needsScript = f.needsScript;
      needsShoot = f.needsShoot;
      needsContent = f.needsContent;
    }
  } else {
    if (has(cells, "needsScript")) {
      const b = parseBool(cells.needsScript);
      if (b === null) addError("needsScript", "Use Yes or No.");
      else needsScript = b;
    }
    if (has(cells, "needsShoot")) {
      const b = parseBool(cells.needsShoot);
      if (b === null) addError("needsShoot", "Use Yes or No.");
      else needsShoot = b;
    }
  }
  if (!isReel) {
    needsScript = false;
    needsShoot = false;
  }
  if (!workflowOptionsFor(type).includes("design_only")) needsContent = true;
  const VALID_CUSTOM_STAGES = ["Content", "Script", "Shoot", "Design", "Edit", "Post"];
  let customStages: string[] | undefined =
    type === "Other" && !typeChanged && Array.isArray(existing?.customStages) && existing.customStages.length
      ? existing.customStages.filter((s) => VALID_CUSTOM_STAGES.includes(s))
      : undefined;
  if (type === "Other" && has(cells, "customStages")) {
    const raw = Array.isArray(cells.customStages) ? cells.customStages : [];
    const cleaned = VALID_CUSTOM_STAGES.filter((s) => raw.includes(s));
    if (!cleaned.length) addError("customStages", "Select at least one workflow step.");
    else customStages = cleaned;
  }
  const pipelineInfo = type ? rowPipeline(type, { needsScript, needsShoot, needsContent, customStages }) : null;
  const stages = (pipelineInfo?.stages || []) as string[];
  const workflowLabelText = (ROW_WORKFLOW_LABELS as Record<string, string>)[workflowFromFlags(type, { needsScript, needsShoot, needsContent }) || ""] || "";

  // Owners (exact name, or the id picked from the list). Blank = suggested later. A name on a
  // step this row does not have is an error, not dropped.
  const owners: GridRowDraft["owners"] = {};
  for (const [ownStage, field] of Object.entries(OWNER_FIELD_BY_STAGE)) {
    const idKey = `${field}Id`;
    if (!has(cells, field) && !has(cells, idKey)) continue;
    // Script Owner is the "Script / Content" column: on a design row it sets the Content owner,
    // unless the older Content Owner column is also given (that one wins).
    let stageKey = ownStage;
    if (field === "scriptOwner" && pipelineInfo && !stages.includes("Script") && stages.includes("Content")) {
      if (has(cells, "contentOwner") || has(cells, "contentOwnerId")) continue;
      stageKey = "Content";
    }
    let r: { ok: boolean; empty?: boolean; id?: string; name?: string; error?: string; ambiguous?: boolean };
    if (has(cells, idKey) && str(cells[idKey]) !== "") {
      const p = people.find((x) => String(x._id) === str(cells[idKey]));
      r = p ? { ok: true, id: String(p._id), name: p.name } : { ok: false, error: "That person is not an active team member." };
    } else {
      r = matchGridOwner(has(cells, field) ? cells[field] : "", people) as typeof r;
    }
    if (!r.ok) {
      const close = r.ambiguous ? [] : closeOwnerNames(cells[field], people);
      if (close.length) hints[field] = close;
      addError(field, close.length ? `${r.error} Did you mean ${close.map((p) => p.name).join(", ")}?` : (r.error as string));
      continue;
    }
    if (r.empty) {
      owners[stageKey] = { clear: true };
      continue;
    }
    if (pipelineInfo && !stages.includes(stageKey)) {
      addError(field, workflowLabelText ? `${type} · ${workflowLabelText} has no ${stageKey} step. Change Workflow, or clear the name.` : `${type} has no ${stageKey} step.`);
      continue;
    }
    owners[stageKey] = { id: r.id, name: r.name };
  }
  // Step deadlines (app field): { Script: '2 Nov, 2026', ... }
  const deadlines: GridRowDraft["deadlines"] = {};
  if (has(cells, "deadlines") && cells.deadlines && typeof cells.deadlines === "object") {
    for (const [stageKey, raw] of Object.entries(cells.deadlines as Record<string, unknown>)) {
      if (str(raw) === "") {
        deadlines[stageKey] = { clear: true };
        continue;
      }
      if (pipelineInfo && !stages.includes(stageKey)) {
        addError(`deadline.${stageKey}`, `This row has no ${stageKey} step.`);
        continue;
      }
      const r = parseGridDate(raw, { month });
      if (r.ok) deadlines[stageKey] = { value: r.value };
      else addError(`deadline.${stageKey}`, r.error);
    }
  }
  const publishTime = str(pick("publishTime", existing?.postingTime || "18:00")) || "18:00";
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(publishTime)) addError("publishTime", "Use 24-hour time, e.g. 18:00.");
  // Normal or Urgent only. A row whose stored older value (Low, Medium, High) is not being changed keeps it.
  const rawPriority = str(pick("priority", existing?.priority || "Normal")) || "Normal";
  const parsedPriority = parsePriorityInput(rawPriority);
  const keepsOld = Boolean(existing) && rawPriority === existing!.priority;
  const priority = keepsOld ? rawPriority : parsedPriority || rawPriority;
  if (!keepsOld && !parsedPriority) addError("priority", "Priority must be Normal or Urgent.");
  return {
    errors,
    hints,
    ignoredCells,
    resolved,
    draft: {
      postingDate,
      topic,
      type,
      needsScript,
      needsShoot,
      needsContent,
      ...(customStages ? { customStages } : {}),
      pipelineInfo,
      owners,
      deadlines,
      publishTime,
      priority,
      remarks: str(pick("remarks", existing?.remarks)),
      brief: str(pick("brief", existing?.brief)),
      contentLink: str(pick("contentLink", existing?.contentLink)),
      programOrEvent: str(pick("programOrEvent", existing?.programOrEvent)),
      referenceLink: str(pick("referenceLink", existing?.referenceLink)),
      sourceVideoLink: str(pick("sourceVideoLink", existing?.sourceVideoLink)),
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// A row's step plan: owners and deadlines
// ─────────────────────────────────────────────────────────────────────────────

export interface PlannedStep {
  stageKey: string;
  ownerId: string | null;
  /** IST day 'YYYY-MM-DD'. */
  dueKey: string;
  ownerSource: "manual" | "suggested";
  dueDateSource: "manual" | "auto";
  ownerReason?: string;
  ownerWarning?: string;
  overrideReason?: string;
}

const ownerIdOf = (o: unknown): string | null => (o && typeof o === "object" ? String((o as { _id?: unknown })._id ?? "") || null : o ? String(o) : null);

/**
 * The steps' owners and deadlines: a cell value wins, then a value set by hand before (kept), then
 * the suggestion / the automatic deadline (never before today, autoDeadlineKeys).
 */
export function buildRowStagePlan(draft: GridRowDraft, existing: ExistingGridRow | null, suggestions: OwnerSuggestion[] | null, today: string): PlannedStep[] {
  const info = draft.pipelineInfo;
  if (!info || !draft.postingDate) return [];
  const prev = new Map((existing?.stagePlan || []).map((s) => [s.stageKey, s]));
  const sugg = new Map((suggestions || []).map((s) => [s.stageKey, s]));
  const auto = autoDeadlineKeys(draft.postingDate, info, today);
  return info.stages.map((stageKey) => {
    const cell = draft.owners[stageKey];
    const old = prev.get(stageKey);
    let ownerId: string | null = null;
    let ownerSource: PlannedStep["ownerSource"] = "suggested";
    let ownerReason: string | undefined;
    let ownerWarning: string | undefined;
    if (cell && !cell.clear) {
      ownerId = cell.id || null;
      ownerSource = "manual";
    } else if (!cell && old?.ownerSource === "manual" && ownerIdOf(old.ownerId)) {
      ownerId = ownerIdOf(old.ownerId);
      ownerSource = "manual";
    } else if (sugg.has(stageKey)) {
      ownerId = sugg.get(stageKey)!.ownerId;
      ownerReason = sugg.get(stageKey)!.reason || undefined;
      ownerWarning = sugg.get(stageKey)!.warning || undefined;
    } else if (!cell && old && ownerIdOf(old.ownerId)) {
      // No new suggestion asked for (nothing that decides it changed): keep the earlier pick.
      ownerId = ownerIdOf(old.ownerId);
      ownerSource = old.ownerSource === "manual" ? "manual" : "suggested";
    }
    const dl = draft.deadlines[stageKey];
    let dueKey: string;
    let dueDateSource: PlannedStep["dueDateSource"] = "auto";
    if (dl && !dl.clear && dl.value) {
      dueKey = dl.value;
      dueDateSource = "manual";
    } else if (!dl && old?.dueDateSource === "manual" && dateKeyOf(old.dueDate)) {
      dueKey = dateKeyOf(old.dueDate)!;
      dueDateSource = "manual";
    } else {
      dueKey = auto[stageKey];
    }
    return { stageKey, ownerId, dueKey, ownerSource, dueDateSource, ownerReason, ownerWarning, overrideReason: (old as { overrideReason?: string } | undefined)?.overrideReason || "" };
  });
}

/**
 * Do this edit's automatic owners need picking again? Only when something that decides them
 * changed: a new row, the posting date, the type or the workflow, or a step without an owner.
 * Editing the topic or a remark never reshuffles them.
 */
export function needsOwnerSuggestion(draft: GridRowDraft, existing: ExistingGridRow | null): boolean {
  const stages = (draft.pipelineInfo?.stages || []) as string[];
  const open = stages.filter((s) => {
    const c = draft.owners[s];
    const old = (existing?.stagePlan || []).find((x) => x.stageKey === s);
    return !(c && !c.clear) && !(!c && old?.ownerSource === "manual" && ownerIdOf(old.ownerId));
  });
  if (!open.length) return false;
  if (!existing) return true;
  const changed =
    dateKeyOf(existing.postingDate) !== draft.postingDate ||
    existing.contentType !== draft.type ||
    Boolean(existing.needsScript) !== draft.needsScript ||
    Boolean(existing.needsShoot) !== draft.needsShoot ||
    (existing.needsContent !== false) !== draft.needsContent ||
    (existing.customStages || []).join("|") !== (draft.customStages || []).join("|");
  if (changed) return true;
  return open.some((s) => {
    const old = (existing.stagePlan || []).find((x) => x.stageKey === s);
    return !old || !ownerIdOf(old.ownerId) || draft.owners[s]?.clear;
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Validation: one function for the browser and the API
// ─────────────────────────────────────────────────────────────────────────────

/** A row as the validator reads it. Dates may be 'YYYY-MM-DD', a Date or an ISO time. */
export interface ValidatableRow {
  rowNumber?: number | string;
  topic?: string;
  type?: string;
  contentType?: string;
  postingDate?: unknown;
  calendar?: string | null;
  needsScript?: boolean;
  needsShoot?: boolean;
  needsContent?: boolean;
  customStages?: string[] | null;
  sourceVideoLink?: string;
  postingOwnerId?: unknown;
  brief?: string;
  remarks?: string;
  contentLink?: string;
  stagesGenerated?: boolean;
  stagePlan?: Array<{ stageKey: string; ownerId?: unknown; dueDate?: unknown; dueKey?: string; dueDateSource?: string }>;
}

export interface RowIssue {
  rowNumber: number | string;
  topic: string;
  field: string;
  code: string;
  message: string;
}

export interface ValidationContext extends OwnerRuleContext {
  /** Today, IST ('YYYY-MM-DD'). */
  today: string;
  /** The plan's period, for the month warning. */
  period?: { startKey: string; endKey: string } | null;
  kind?: string;
  isSubmitting?: boolean;
  /** The plan's calendar (rows without one use it). */
  calendar?: string;
  /** Workload of the people owners may name, for the over-limit warning. */
  candidates?: OwnerCandidate[];
  /** Rows of an upload or working copy: the over-limit warning says so. */
  batch?: boolean;
  now?: Date | string | number;
}

/** The plan's whole-month period of a 'YYYY-MM'. */
export const periodOfMonth = (month: string) => monthKeys(month);

/**
 * Every rule of docs/CALENDAR_PREPARATION.md's validation reference, for a set of rows (duplicates
 * and workload are across rows). Errors block saving (and submitting); warnings do not.
 */
export function validatePlanRows(rows: ValidatableRow[], ctx: ValidationContext): { isValid: boolean; errors: RowIssue[]; warnings: RowIssue[] } {
  const errors: RowIssue[] = [];
  const warnings: RowIssue[] = [];
  const today = ctx.today;

  if (ctx.isSubmitting && rows.length === 0) {
    errors.push({ rowNumber: 0, topic: "", field: "rows", code: "PLAN_EMPTY_ROWS", message: "Add at least one row" });
  }
  if (ctx.isSubmitting && ctx.kind === "individual" && rows.length !== 1) {
    errors.push({ rowNumber: 0, topic: "", field: "rows", code: VALIDATION_ERROR_CODES.INDIVIDUAL_PLAN_ROW_LIMIT, message: `An individual plan must contain exactly one row (found ${rows.length}).` });
  }

  const signatures = new Map<string, number | string>();
  const plannedByPerson = new Map<string, Array<{ dueKey: string | null; rowNum: number | string; topic: string }>>();
  const posterOn = (calendar: string) => Object.values(ctx.ownable[calendar] || {}).some((steps) => steps.includes("Post"));

  rows.forEach((row, idx) => {
    const rowNum = row.rowNumber ?? idx + 1;
    const topic = String(row.topic || "").trim();
    const rawType = String(row.type || row.contentType || "").trim();
    const calendar = row.calendar || ctx.calendar || "sm";
    const err = (field: string, code: string, message: string, t = topic) => errors.push({ rowNumber: rowNum, topic: t, field, code, message });
    const warn = (field: string, code: string, message: string) => warnings.push({ rowNumber: rowNum, topic, field, code, message });

    const postingKey = dateKeyOf(row.postingDate);
    if (!postingKey) err("postingDate", VALIDATION_ERROR_CODES.MISSING_REQUIRED_FIELDS, "Posting Date (F) is required.");
    if (!topic) err("topic", VALIDATION_ERROR_CODES.MISSING_REQUIRED_FIELDS, "Topic is required.", "Untitled");
    if (!rawType) err("type", VALIDATION_ERROR_CODES.MISSING_REQUIRED_FIELDS, "Deliverable type is required.");

    const brief = String(row.brief || "").trim() || String(row.remarks || "").trim() || String(row.contentLink || "").trim() || (row.topic ? `Brief for ${row.topic}` : "");
    if (ctx.isSubmitting && !brief) err("brief", VALIDATION_ERROR_CODES.MISSING_REQUIRED_FIELDS, "Brief is required before submitting for review.");

    const normType = normalizeWorkType(rawType);
    const matched = (DELIVERABLE_TYPE_KEYS as readonly string[]).find((t) => t.toLowerCase() === normType.toLowerCase() || t.toLowerCase() === rawType.toLowerCase());
    if (rawType && !matched) err("type", VALIDATION_ERROR_CODES.UNKNOWN_TYPE, `Type "${rawType}" is not one of the 15 supported deliverable types.`);
    const type = matched || normType || rawType;

    // A posting date in the past is the row's one date error: its deadlines are not repeated.
    const postingPast = Boolean(postingKey && postingKey < today);
    if (postingPast) err("postingDate", VALIDATION_ERROR_CODES.PAST_DATE, `Posting date ${formatDayKey(postingKey!)} is in the past.`);

    if (postingKey && ctx.period && (postingKey < ctx.period.startKey || postingKey > ctx.period.endKey)) {
      warn("postingDate", VALIDATION_WARNING_CODES.MONTH_MISMATCH, `Posting date is outside the plan period (${ctx.period.startKey.slice(0, 7)}).`);
    }

    if (postingKey && topic && type) {
      const sig = `${postingKey}|${topic.toLowerCase()}|${type.toLowerCase()}`;
      if (signatures.has(sig)) err("topic", VALIDATION_ERROR_CODES.DUPLICATE_ROW, `Duplicate row with same posting date, topic, and type as Row ${signatures.get(sig)}.`);
      else signatures.set(sig, rowNum);
    }

    // Edit only reels need a source video (an app upload or a Google Drive / Docs link).
    if (type.toLowerCase() === "reel" && !row.needsShoot) {
      const linkError = sourceVideoLinkError("edit_only", row.sourceVideoLink);
      if (linkError) err("sourceVideoLink", VALIDATION_ERROR_CODES.MISSING_SOURCE_VIDEO, linkError);
    }

    const stagesForType = type && matched ? (rowPipeline(type, row).stages as string[]) : [];

    if (isPostableWorkType(type) || stagesForType.includes("Post")) {
      const postingOwnerId = ownerIdOf(row.postingOwnerId);
      if (!postingOwnerId && !posterOn(calendar)) {
        warn("postingOwnerId", VALIDATION_WARNING_CODES.NO_ACTIVE_POSTER, "Nobody can post on this calendar yet. The Post step will wait for an owner.");
      } else if (!postingOwnerId) {
        err("postingOwnerId", VALIDATION_ERROR_CODES.MISSING_POSTING_OWNER, `Posting owner is required for postable type "${type}".`);
      } else {
        const issue = ownerProblemFor(postingOwnerId, "Post", calendar, ctx);
        if (issue) err("postingOwnerId", VALIDATION_ERROR_CODES.INVALID_STAGE_OWNER, issue);
      }
    }

    // Tight schedule: posting sooner than one day per production step (still allowed).
    if (postingKey && !postingPast && stagesForType.length) {
      const need = minLeadDays(stagesForType);
      const have = daysBetweenKeys(today, postingKey);
      if (have < need) {
        const wf = (ROW_WORKFLOW_LABELS as Record<string, string>)[workflowFromFlags(type, row) || ""];
        warn(
          "postingDate",
          VALIDATION_WARNING_CODES.TIGHT_SCHEDULE,
          `Tight schedule: ${wf ? `${type} · ${wf}` : type} usually needs ${need} day${need === 1 ? "" : "s"}; this posts ${have === 0 ? "today" : `in ${have} day${have === 1 ? "" : "s"}`}.`
        );
      }
    }

    // Individual plans cannot be submitted without an owner assigned to every step.
    if (ctx.isSubmitting && ctx.kind === "individual" && stagesForType.length) {
      const stageMap = new Map((Array.isArray(row.stagePlan) ? row.stagePlan : []).map((s) => [s.stageKey, s]));
      for (const stKey of stagesForType) {
        if (stKey === "Post") {
          const postOwner = ownerIdOf(row.postingOwnerId) || ownerIdOf(stageMap.get("Post")?.ownerId);
          if (!postOwner && posterOn(calendar)) {
            err("stages.Post.ownerId", VALIDATION_ERROR_CODES.MISSING_POSTING_OWNER, "Post owner is required before submitting an individual plan.");
          }
          continue;
        }
        const stOwner = ownerIdOf(stageMap.get(stKey)?.ownerId);
        if (!stOwner) {
          err(`stages.${stKey}.ownerId`, VALIDATION_ERROR_CODES.MISSING_REQUIRED_FIELDS, `${stKey} owner is required before submitting an individual plan.`);
        }
      }
    }

    let prevKey: string | null = null;
    let lastCreationKey: string | null = null;
    for (const st of Array.isArray(row.stagePlan) ? row.stagePlan : []) {
      const key = st.dueKey || dateKeyOf(st.dueDate);
      const field = `stages.${st.stageKey}.dueDate`;
      if (key && !postingPast) {
        if (key < today) err(field, VALIDATION_ERROR_CODES.PAST_DATE, `${st.stageKey} deadline ${formatDayKey(key)} is in the past.`);
        if (postingKey && key > postingKey) err(field, VALIDATION_ERROR_CODES.DEADLINE_AFTER_POSTING, `${st.stageKey} deadline is scheduled after posting date F.`);
        if (prevKey && key < prevKey) err(field, VALIDATION_ERROR_CODES.OUT_OF_ORDER_DEADLINES, `${st.stageKey} deadline must be later than or equal to preceding stage deadline.`);
      }
      if (key) prevKey = key;
      if (st.stageKey !== "Post") lastCreationKey = key;

      const ownerId = ownerIdOf(st.ownerId);
      if (ownerId) {
        const person = ctx.people[ownerId];
        if (!person || (person.status || "active") !== "active") {
          err(`stages.${st.stageKey}.ownerId`, VALIDATION_ERROR_CODES.INVALID_STAGE_OWNER, `Assigned owner for ${st.stageKey} is not an active team member.`);
        } else {
          const issue = ownerProblemFor(ownerId, st.stageKey, calendar, ctx);
          if (issue) err(`stages.${st.stageKey}.ownerId`, VALIDATION_ERROR_CODES.INVALID_STAGE_OWNER, issue);
          if (!row.stagesGenerated) {
            const list = plannedByPerson.get(ownerId) || [];
            list.push({ dueKey: key, rowNum, topic });
            plannedByPerson.set(ownerId, list);
          }
        }
      }
    }

    if (postingKey && lastCreationKey && !postingPast) {
      const buffer = daysBetweenKeys(lastCreationKey, postingKey);
      if (buffer < 1) warn("stages", VALIDATION_WARNING_CODES.TIGHT_CREATION_BUFFER, `Tight buffer: final creation stage is due on or after F-1 (${buffer} days before posting).`);
    }
  });

  // Over the active-step limit: one warning per person and week, from the shared owner rule.
  if (plannedByPerson.size && ctx.candidates?.length) {
    const byId = new Map(ctx.candidates.map((c) => [String(c.id), c]));
    for (const [id, planned] of plannedByPerson) {
      let candidate = byId.get(id);
      if (!candidate) continue;
      const seen = new Set<string>();
      for (const p of [...planned].sort((a, b) => String(a.dueKey || "").localeCompare(String(b.dueKey || "")))) {
        const due = dueIso(p.dueKey);
        const pick = pickOwner([candidate], { targetDue: due, now: ctx.now });
        if (pick?.warning && !seen.has(pick.warning)) {
          seen.add(pick.warning);
          const message = ctx.batch ? pick.warning.replace(/\.$/, ", including rows in this upload.") : pick.warning;
          warnings.push({ rowNumber: p.rowNum, topic: p.topic, field: "stagePlan.ownerId", code: VALIDATION_WARNING_CODES.WORKLOAD_SATURATION, message });
        }
        candidate = withPlannedStep(candidate, due);
      }
    }
  }

  return { isValid: errors.length === 0, errors, warnings };
}

// ─────────────────────────────────────────────────────────────────────────────
// Quick fixes for past and close posting dates
// ─────────────────────────────────────────────────────────────────────────────

/** The earliest posting date that is not a tight schedule: today + one day per production step. */
export function earliestValidPostingKey(type: string, flags: RowFlags, today: string): string {
  return addDaysKey(today, minLeadDays(rowPipeline(type, flags).stages as string[]));
}

/**
 * Shorter workflows of the same type that make this posting date fit (no tight schedule), shortest
 * change first. Empty when none does, or the type has no workflow choice.
 */
export function shorterWorkflowsFor(type: string, flags: RowFlags, postingKey: string, today: string): string[] {
  const current = workflowFromFlags(type, flags);
  const options = workflowOptionsFor(type);
  if (!current || !options.length || !postingKey || postingKey < today) return [];
  const have = daysBetweenKeys(today, postingKey);
  const currentLen = minLeadDays(rowPipeline(type, flags).stages as string[]);
  return options
    .filter((w) => w !== current)
    .map((w) => ({ w, need: minLeadDays(rowPipeline(type, workflowFlags(w)).stages as string[]) }))
    .filter((x) => x.need < currentLen && x.need <= have)
    .sort((a, b) => b.need - a.need)
    .map((x) => x.w);
}
