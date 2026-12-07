/**
 * Steps & Deadlines for one plan row, in the Add Row form (PlansTab) and the plan grid's row panel.
 * The rules are the shared ones (@mmp/shared): the step list and offsets (rowPipeline,
 * stageOffsetsFor), automatic deadlines that never fall before today (autoDeadlineKeys, IST) and
 * validation (validatePlanRows), the same functions the API runs on save.
 */
import { isPostableWorkType, normalizeWorkType, rowPipeline, stageOffsetsFor, autoDeadlineKeys, todayKey, validatePlanRows } from '@mmp/shared';

export type StepKey = 'Content' | 'Script' | 'Design' | 'Shoot' | 'Edit' | 'Post';

export interface StepLineState {
  stageKey: StepKey;
  ownerId: string | null;
  ownerName?: string;
  ownerSource: 'suggested' | 'manual';
  ownerReason?: string;
  dueDate: string; // YYYY-MM-DD
  dueDateSource: 'auto' | 'manual';
  offsetDays: number;
}

export interface StepMember {
  _id: string;
  name: string;
  workPreferences?: string[];
}

export interface AutofillStage {
  stageKey: string;
  ownerId: string | null;
  ownerName: string | null;
  dueDate: string;
  reason: string;
}

/**
 * Deadline = posting date minus `offsetDays`, as a calendar date.
 * Done in UTC: the old version subtracted in local time and read the result back in UTC,
 * which in IST gave a date one day early.
 */
export function calculateDueDateString(baseDateStr: string, offsetDays: number): string {
  if (!baseDateStr) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(baseDateStr);
  if (!m) return '';
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (isNaN(d.getTime())) return '';
  d.setUTCDate(d.getUTCDate() - offsetDays);
  return d.toISOString().slice(0, 10);
}

/** The steps a row has and their usual offsets from the posting date (STAGE_DUE_OFFSETS). */
export function getExpectedStepDefs(type: string, needsScript: boolean, needsShoot: boolean, needsContent = true, customStages?: string[] | null): { stageKey: StepKey; offset: number }[] {
  const info = rowPipeline(normalizeWorkType(type || 'Reel'), { needsScript, needsShoot, needsContent, customStages });
  const offsets = stageOffsetsFor(info);
  return (info.stages as StepKey[]).map((stageKey) => ({ stageKey, offset: offsets[stageKey] ?? 0 }));
}

/** Automatic deadlines for these flags and posting date: never before today (IST). */
function autoDueKeys(type: string, needsScript: boolean, needsShoot: boolean, needsContent: boolean, postDate: string, customStages?: string[] | null): Record<string, string> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(postDate || '')) return {};
  return autoDeadlineKeys(postDate, rowPipeline(normalizeWorkType(type || 'Reel'), { needsScript, needsShoot, needsContent, customStages }), todayKey());
}

/** Initial steps before the server's suggestions arrive (first person with the work preference). */
export function buildDefaultSteps(type: string, needsScript: boolean, needsShoot: boolean, postDate: string, members: StepMember[], needsContent = true, customStages?: string[] | null): StepLineState[] {
  const due = autoDueKeys(type, needsScript, needsShoot, needsContent, postDate, customStages);
  return getExpectedStepDefs(type, needsScript, needsShoot, needsContent, customStages).map((d) => {
    const best = members.find((m) => m.workPreferences?.includes(d.stageKey));
    return {
      stageKey: d.stageKey,
      ownerId: best?._id || null,
      ownerName: best?.name || '',
      ownerSource: 'suggested',
      ownerReason: best ? 'Matching work preference' : 'No available person with this role',
      dueDate: due[d.stageKey] || calculateDueDateString(postDate, d.offset),
      dueDateSource: 'auto',
      offsetDays: d.offset,
    };
  });
}

/** Posting date changed: automatic deadlines follow it (2-3 days before publish, or same day if < 2 days), manual ones stay, Publish = posting date. */
export function applyPostingDateChange(steps: StepLineState[], newDate: string): StepLineState[] {
  if (!newDate) return steps;
  const today = todayKey();
  const span = Math.round((Date.parse(`${newDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  const sameDay = newDate >= today && span < 2;
  return steps.map((s) => {
    if (s.stageKey === 'Post') return { ...s, dueDate: newDate };
    if (s.dueDateSource === 'manual') return s;
    if (sameDay) return { ...s, dueDate: newDate };
    const normal = calculateDueDateString(newDate, s.offsetDays);
    return { ...s, dueDate: newDate >= today && normal < today ? today : normal };
  });
}

/** Type or reel steps changed: keep what the user set for steps that remain, add new steps with defaults. */
export function applyTypeChange(prev: StepLineState[], type: string, needsScript: boolean, needsShoot: boolean, postDate: string, members: StepMember[], needsContent = true, customStages?: string[] | null): StepLineState[] {
  const prevMap = new Map(prev.map((s) => [s.stageKey, s]));
  const due = autoDueKeys(type, needsScript, needsShoot, needsContent, postDate, customStages);
  return getExpectedStepDefs(type, needsScript, needsShoot, needsContent, customStages).map((d) => {
    const existing = prevMap.get(d.stageKey);
    if (existing) {
      return {
        ...existing,
        offsetDays: d.offset,
        dueDate: d.stageKey === 'Post' ? postDate : existing.dueDateSource === 'manual' ? existing.dueDate : due[d.stageKey] || calculateDueDateString(postDate, d.offset),
      };
    }
    return buildDefaultSteps(type, needsScript, needsShoot, postDate, members, needsContent, customStages).find((s) => s.stageKey === d.stageKey)!;
  });
}

/** Apply the server's suggestions (POST /api/calendar-plans/autofill) to steps the user has not set. */
export function applyAutofill(steps: StepLineState[], stages: AutofillStage[]): StepLineState[] {
  return steps.map((step) => {
    const a = stages.find((s) => s.stageKey === step.stageKey);
    if (!a) return step;
    const updated = { ...step };
    if (step.ownerSource !== 'manual') {
      updated.ownerId = a.ownerId;
      updated.ownerName = a.ownerName || '';
      updated.ownerReason = a.reason;
      updated.ownerSource = 'suggested';
    }
    if (step.dueDateSource !== 'manual' && a.dueDate) {
      updated.dueDate = a.dueDate.substring(0, 10);
      updated.dueDateSource = 'auto';
    }
    return updated;
  });
}

export function setStepDueDate(steps: StepLineState[], stageKey: string, newDate: string): StepLineState[] {
  return steps.map((s) => (s.stageKey === stageKey ? { ...s, dueDate: newDate, dueDateSource: 'manual' } : s));
}

export function setStepOwner(steps: StepLineState[], stageKey: string, ownerId: string, members: StepMember[]): StepLineState[] {
  return steps.map((s) => {
    if (s.stageKey !== stageKey) return s;
    const m = members.find((mem) => mem._id === ownerId);
    return { ...s, ownerId: ownerId || null, ownerName: m?.name || '', ownerSource: 'manual', ownerReason: '' };
  });
}

/**
 * The Add Row form and row panel checks: the shared validator (@mmp/shared validatePlanRows), with
 * today in IST. Deadline errors by step, the source link, and tight-schedule / tight-buffer warnings.
 * Owners are checked against the owner rule by the API on save (the dropdowns only offer people the
 * rule allows); work preferences never make a chosen owner invalid.
 */
export function validateRowSteps({
  steps,
  postingDate,
  type,
  needsShoot,
  sourceVideoLink,
}: {
  steps: StepLineState[];
  postingDate: string;
  type: string;
  needsShoot: boolean;
  sourceVideoLink: string;
  members?: StepMember[];
}): { errors: Record<string, string>; warnings: Record<string, string> } {
  const errors: Record<string, string> = {};
  const warnings: Record<string, string> = {};
  for (const s of steps) if (!s.dueDate) errors[s.stageKey] = 'Deadline is required';
  const normType = normalizeWorkType(type || '');
  const row = {
    rowNumber: 1,
    topic: 'row',
    type: normType,
    postingDate,
    needsScript: steps.some((s) => s.stageKey === 'Script'),
    needsShoot,
    needsContent: steps.some((s) => s.stageKey === 'Content') || !steps.some((s) => s.stageKey === 'Design'),
    ...(normType === 'Other' ? { customStages: steps.map((s) => s.stageKey) } : {}),
    sourceVideoLink,
    // Owners are left to the API owner rule here; a placeholder poster keeps the posting-owner rule quiet.
    postingOwnerId: isPostableWorkType(normType) || steps.some((s) => s.stageKey === 'Post') ? 'form' : null,
    stagePlan: steps.filter((s) => s.dueDate).map((s) => ({ stageKey: s.stageKey, dueDate: s.dueDate, dueDateSource: s.dueDateSource })),
  };
  const ctx = { today: todayKey(), people: { form: { name: 'form' } }, ownable: { sm: { form: ['Post'] } }, calendar: 'sm' };
  const result = validatePlanRows([row], ctx);
  for (const e of result.errors) {
    const m = /^stages\.([A-Za-z]+)\.dueDate$/.exec(e.field);
    if (m) errors[m[1]] ||= e.message;
    else if (e.field === 'sourceVideoLink') errors.sourceVideoLink = e.message;
    else if (e.field === 'postingDate') errors.postingDate = e.message;
  }
  const lastCreation = [...steps].reverse().find((s) => s.stageKey !== 'Post');
  for (const w of result.warnings) {
    if (w.code === 'TIGHT_CREATION_BUFFER' && lastCreation) warnings[lastCreation.stageKey] = w.message;
    else if (w.code === 'TIGHT_SCHEDULE') warnings.postingDate = w.message;
  }
  return { errors, warnings };
}

/**
 * An approved row's edit form: the date rules are for what this edit changes. A step that has
 * started is locked (its owner and deadline stay), and a deadline or posting date the person did
 * not touch is history (a deadline that has passed, a post already published), so neither stops
 * the edit request from being sent. The API checks the request the same way (unchanged fields
 * are skipped; started steps are refused).
 */
export function approvedEditErrors(
  errors: Record<string, string>,
  {
    steps,
    initialSteps,
    postingDate,
    initialPostingDate,
    startedStages = [],
  }: { steps: StepLineState[]; initialSteps: StepLineState[]; postingDate: string; initialPostingDate: string; startedStages?: string[] }
): Record<string, string> {
  const dateMoved = postingDate !== initialPostingDate;
  const before = new Map(initialSteps.map((s) => [s.stageKey as string, s]));
  const now = new Map(steps.map((s) => [s.stageKey as string, s]));
  const out: Record<string, string> = {};
  for (const [key, message] of Object.entries(errors)) {
    if (key === 'postingDate') {
      if (dateMoved) out[key] = message;
      continue;
    }
    const step = now.get(key);
    if (!step) {
      out[key] = message;
      continue;
    }
    if (startedStages.includes(key)) continue;
    const old = before.get(key);
    if (old && old.dueDate === step.dueDate && step.dueDate && !dateMoved) continue;
    out[key] = message;
  }
  return out;
}

