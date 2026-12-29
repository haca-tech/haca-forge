/**
 * Live checks for rows not yet in the plan (the working copy), in the browser, with the same shared
 * rules the API runs when they are saved (@mmp/shared parseGridRow, suggestOwners,
 * buildRowStagePlan, validatePlanRows). The plan's saved rows are context for owner suggestions;
 * saved rows that can still be submitted are checked with checkSavedRows.
 */
import {
  parseGridRow,
  suggestOwners,
  buildRowStagePlan,
  autoDeadlineKeys,
  validatePlanRows,
  plannedStepsOf,
  periodOfMonth,
  PLAN_ROW_MESSAGES,
  isPostableWorkType,
  workflowFromFlags,
  type RowWorkflow,
  type SuggestionCandidate,
  type ValidatableRow,
} from '@mmp/shared';
import type { GridCellInput, GridPerson, GridRow, RuleContext } from './types';
import { OWNER_FIELD_BY_STAGE } from './columns';

export interface LivePreview {
  type: string;
  workflow: RowWorkflow | null;
  postingDate: string;
  stages: string[];
  ownerIds: Record<string, string | null>;
  ownerNames: Record<string, string>;
  ownerSource: Record<string, 'manual' | 'suggested'>;
  ownerReason: Record<string, string>;
  deadlines: Record<string, string>;
  deadlineSource: Record<string, 'manual' | 'auto'>;
}

export interface LiveResult {
  /**
   * Errors by grid field (postingDate, topic, type, workflow, editOwner, deadline.Edit,
   * sourceVideoLink). The only list: a row is red exactly when this has a message, and each
   * message shows on its cell.
   */
  errors: Record<string, string[]>;
  /** Always empty: creation has no warnings (kept for the callers' shape). */
  warnings: { field: string; code: string; message: string }[];
  /** Close names for owner cells that matched nobody. */
  hints: Record<string, { _id: string; name: string }[]>;
  preview: LivePreview | null;
  status: 'ready' | 'fix';
}

/** The API's mapping from a validation field to the grid cell that shows it. */
export function cellFieldOf(field: string): string {
  if (!field) return 'row';
  if (field === 'postingOwnerId') return 'postingOwner';
  const m = /^stages\.([A-Za-z]+)\.(ownerId|dueDate)$/.exec(field);
  if (m) return m[2] === 'ownerId' ? (OWNER_FIELD_BY_STAGE as Record<string, string>)[m[1]] || 'row' : `deadline.${m[1]}`;
  if (field === 'stagePlan.ownerId' || field === 'stages') return 'row';
  return field;
}

/** A saved grid row as the validator reads it (context for duplicates and workload). */
function savedAsValidatable(row: GridRow, i: number): ValidatableRow {
  return {
    rowNumber: `ctx-${i}`,
    topic: row.topic,
    type: row.type,
    postingDate: row.postingDate,
    needsScript: row.needsScript,
    needsShoot: row.needsShoot,
    needsContent: row.needsContent !== false,
    stagesGenerated: row.rowStatus === 'approved',
    stagePlan: (row.stages || []).map((s) => ({ stageKey: s, ownerId: row.ownerIds?.[s] || null, dueDate: row.stepDeadlines?.[s] || null, dueDateSource: row.ownerSources?.[s]?.deadline })),
  };
}

/**
 * Check every working-copy row at once (duplicates and workload are across rows).
 * `rows` in display order; returns a result per key.
 */
export function checkWorkingRows(opts: {
  rows: Array<{ key: string; cells: GridCellInput }>;
  saved: GridRow[];
  people: GridPerson[];
  ruleContext: RuleContext;
  month: string;
  calendar: string;
  /** The row number the grid shows for a line (saved rows by row id, unsaved ones by key). */
  gridRowOf?: (key: string) => number | undefined;
}): Record<string, LiveResult> {
  const { ruleContext: ctx, month, calendar } = opts;
  const ownable = ctx.ownable[calendar] || {};
  const candidates = (ctx.candidates || []) as SuggestionCandidate[];
  const firstPoster = Object.keys(ownable).find((id) => (ownable[id] || []).includes('Post')) || null;
  const savedRows = opts.saved.filter((r) => r.planKind !== 'individual');
  const planned = plannedStepsOf(savedRows.filter((r) => r.rowStatus !== 'approved').map((r) => savedAsValidatable(r, 0)) as never);

  const built: Array<{ key: string; parsed: ReturnType<typeof parseGridRow>; row: ValidatableRow | null; preview: LivePreview | null }> = [];
  for (const { key, cells } of opts.rows) {
    const parsed = parseGridRow(cells as Record<string, unknown>, null, opts.people, { month });
    const d = parsed.draft;
    if (!d.pipelineInfo || !d.postingDate) {
      built.push({ key, parsed, row: null, preview: null });
      continue;
    }
    const steps = d.pipelineInfo.stages as string[];
    // The API picks owners against the automatic deadlines (autofillRowPlan): the same here.
    const auto = autoDeadlineKeys(d.postingDate, d.pipelineInfo, ctx.today);
    const { suggestions: picks } = suggestOwners({
      steps: steps.map((stageKey) => ({ stageKey, dueKey: auto[stageKey] })),
      candidates,
      ownable,
      planned,
      now: `${ctx.today}T12:00:00+05:30`,
    });
    const plan = buildRowStagePlan(d, null, picks, ctx.today).map((s) =>
      // Post is only for this calendar's posters (the API does the same).
      s.stageKey === 'Post' && s.ownerSource !== 'manual' && s.ownerId && !(ownable[s.ownerId] || []).includes('Post') ? { ...s, ownerId: firstPoster } : s
    );
    for (const s of plan) if (s.ownerId) planned.push({ ownerId: s.ownerId, dueKey: s.dueKey });
    const post = plan.find((s) => s.stageKey === 'Post');
    const names = Object.fromEntries(opts.people.map((p) => [p._id, p.name]));
    built.push({
      key,
      parsed,
      row: {
        topic: d.topic,
        type: d.type,
        postingDate: d.postingDate,
        calendar,
        needsScript: d.needsScript,
        needsShoot: d.needsShoot,
        needsContent: d.needsContent,
        customStages: d.customStages,
        sourceVideoLink: d.sourceVideoLink,
        brief: d.brief || `Brief for ${d.topic}`,
        postingOwnerId: d.pipelineInfo.hasPostStage ? post?.ownerId || firstPoster : null,
        stagePlan: plan.map((s) => ({ stageKey: s.stageKey, ownerId: s.ownerId, dueKey: s.dueKey, dueDateSource: s.dueDateSource })),
      },
      preview: {
        type: d.type,
        workflow: workflowFromFlags(d.type, d),
        postingDate: d.postingDate,
        stages: steps,
        ownerIds: Object.fromEntries(plan.map((s) => [s.stageKey, s.ownerId])),
        ownerNames: Object.fromEntries(plan.map((s) => [s.stageKey, s.ownerId ? names[s.ownerId] || '' : ''])),
        ownerSource: Object.fromEntries(plan.map((s) => [s.stageKey, s.ownerSource])),
        ownerReason: Object.fromEntries(plan.map((s) => [s.stageKey, s.ownerReason || ''])),
        deadlines: Object.fromEntries(plan.map((s) => [s.stageKey, s.dueKey])),
        deadlineSource: Object.fromEntries(plan.map((s) => [s.stageKey, s.dueDateSource])),
      },
    });
  }

  // Saved rows are compared for duplicates only; every row carries its grid number, in grid order.
  const gridRow = (key: string, fallback: number) => opts.gridRowOf?.(key) ?? fallback;
  const context = savedRows.map((r, i) => ({ ...savedAsValidatable(r, i), gridRow: gridRow(r.rowId, i + 1), contextOnly: true }));
  const checked = built
    .map((b, i) => (b.row ? { ...b.row, rowNumber: `in-${i}`, gridRow: gridRow(b.key, savedRows.length + i + 1) } : null))
    .filter(Boolean) as ValidatableRow[];
  const ordered = [...context, ...checked].sort((a, b) => (a.gridRow ?? 0) - (b.gridRow ?? 0));
  const validation = validatePlanRows(ordered, {
    ...ctx,
    today: ctx.today,
    period: periodOfMonth(month),
    kind: 'monthly',
    calendar,
    batch: true,
    now: `${ctx.today}T12:00:00+05:30`,
  });

  const out: Record<string, LiveResult> = {};
  built.forEach((b, i) => {
    const errors: Record<string, string[]> = {};
    for (const [f, list] of Object.entries(b.parsed.errors)) errors[f] = [...list];
    // Without a type or posting date the steps are unknown; the posting date can still be past.
    const d = b.parsed.draft;
    if (!b.row && d.postingDate && d.postingDate < ctx.today) (errors.postingDate ||= []).push(PLAN_ROW_MESSAGES.postingPast);
    for (const e of validation.errors) {
      if (e.rowNumber !== `in-${i}`) continue;
      const f = cellFieldOf(e.field);
      const list = (errors[f] ||= []);
      if (!list.includes(e.message)) list.push(e.message);
    }
    for (const f of Object.keys(errors)) if (!errors[f].length) delete errors[f];
    out[b.key] = {
      errors,
      warnings: [],
      hints: b.parsed.hints,
      preview: b.preview,
      status: Object.keys(errors).length ? 'fix' : 'ready',
    };
  });
  return out;
}

/** Postable rows need a posting owner: true when the type has a Post step. */
export const hasPostStep = (type: string) => isPostableWorkType(type);

/** Saved rows that a submit or resubmit still sends: drafts and rows sent back. */
export const isCheckedSavedRow = (row: GridRow) => row.editable && (row.rowStatus === 'draft' || row.rowStatus === 'changes_requested');

/**
 * The creation rules on the plan's saved draft and sent-back rows, as submit will check them:
 * after the same fill-ins (automatic deadlines spread again from today, the calendar's poster on an
 * empty Post step). Errors by row id, then by grid field, like checkWorkingRows.
 */
export function checkSavedRows(opts: {
  rows: GridRow[];
  ruleContext: RuleContext;
  month: string;
  calendar: string;
  /** The row number the grid shows for a saved row (by row id). Default: its place in `rows`. */
  gridRowOf?: (rowId: string) => number | undefined;
}): Record<string, Record<string, string[]>> {
  const { ruleContext: ctx, calendar } = opts;
  const ownable = ctx.ownable[calendar] || {};
  const firstPoster = Object.keys(ownable).find((id) => (ownable[id] || []).includes('Post')) || null;
  if (!opts.rows.some(isCheckedSavedRow)) return {};
  // The plan's other rows (waiting, approved) are compared for duplicates only.
  const monthly = opts.rows.map((r, i) => ({ r, gridRow: opts.gridRowOf?.(r.rowId) ?? i + 1 })).filter(({ r }) => r.planKind !== 'individual' || isCheckedSavedRow(r));
  const context: ValidatableRow[] = monthly
    .filter(({ r }) => !isCheckedSavedRow(r))
    .map(({ r, gridRow }) => ({ ...savedAsValidatable(r, gridRow), rowNumber: `ctx-${r.rowId}`, gridRow, contextOnly: true }));
  const gridRowById = new Map(monthly.map(({ r, gridRow }) => [r.rowId, gridRow]));
  const rows = opts.rows.filter(isCheckedSavedRow);
  const checked: ValidatableRow[] = rows.map((r) => {
    const info = r.postingDate && r.stages?.length ? { stages: r.stages, pipeline: r.pipeline, hasPostStage: r.stages.includes('Post') } : null;
    const auto = info && r.planKind !== 'individual' ? autoDeadlineKeys(r.postingDate, info as never, ctx.today) : {};
    return {
      rowNumber: r.rowId,
      gridRow: gridRowById.get(r.rowId),
      topic: r.topic,
      type: r.type,
      postingDate: r.postingDate,
      calendar,
      needsScript: r.needsScript,
      needsShoot: r.needsShoot,
      needsContent: r.needsContent !== false,
      customStages: r.customStages,
      sourceVideoLink: r.sourceVideoLink,
      postingOwnerId: r.ownerIds?.Post || (r.planKind !== 'individual' && r.stages?.includes('Post') ? firstPoster : null),
      stagePlan: (r.stages || []).map((s) => ({
        stageKey: s,
        ownerId: r.ownerIds?.[s] || null,
        dueKey: (r.ownerSources?.[s]?.deadline !== 'manual' && (auto as Record<string, string>)[s]) || r.stepDeadlines?.[s] || undefined,
      })),
    } as ValidatableRow;
  });
  const ordered = [...context, ...checked].sort((a, b) => (a.gridRow ?? 0) - (b.gridRow ?? 0));
  const validation = validatePlanRows(ordered, { ...ctx, today: ctx.today, period: periodOfMonth(opts.month), kind: 'monthly', calendar, now: `${ctx.today}T12:00:00+05:30` });
  const out: Record<string, Record<string, string[]>> = {};
  for (const e of validation.errors) {
    if (!e.rowNumber) continue;
    const errs = (out[String(e.rowNumber)] ||= {});
    const list = (errs[cellFieldOf(e.field)] ||= []);
    if (!list.includes(e.message)) list.push(e.message);
  }
  return out;
}
