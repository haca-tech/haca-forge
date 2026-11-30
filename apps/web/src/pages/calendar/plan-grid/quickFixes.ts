/**
 * One-click fixes for posting dates that are past or too close (docs/CALENDAR_PREPARATION.md):
 * move to the earliest valid date (today + one day per production step), use a shorter workflow
 * (offered only when it makes the date fit), or remove the row. The same fixes serve rows in the
 * working copy and the plan's draft rows before Submit. Shared rules (@mmp/shared) decide.
 */
import {
  earliestValidPostingKey,
  shorterWorkflowsFor,
  workflowFlags,
  workflowFromFlags,
  rowPipeline,
  minLeadDays,
  daysBetweenKeys,
  formatDayKey,
  ROW_WORKFLOW_LABELS,
  type RowWorkflow,
} from '@mmp/shared';

export interface RowDates {
  type: string;
  postingDate: string;
  needsScript?: boolean;
  needsShoot?: boolean;
  needsContent?: boolean;
  /** Deadlines set by hand, by step ('YYYY-MM-DD'). */
  manualDeadlines?: Record<string, string>;
}

export type DateProblem = 'past' | 'tight' | 'manual-past' | null;

/** What is wrong with this row's dates today, if anything. */
export function dateProblemOf(row: RowDates, today: string): DateProblem {
  if (!row.type || !/^\d{4}-\d{2}-\d{2}$/.test(row.postingDate || '')) return null;
  if (row.postingDate < today) return 'past';
  if (Object.values(row.manualDeadlines || {}).some((d) => d && d < today)) return 'manual-past';
  const need = minLeadDays(rowPipeline(row.type, row).stages as string[]);
  return daysBetweenKeys(today, row.postingDate) < need ? 'tight' : null;
}

export interface QuickFix {
  kind: 'move' | 'workflow' | 'clearDeadlines' | 'remove';
  label: string;
  /** Cells to apply (grid cell input); none for remove. */
  cells?: Record<string, unknown>;
}

/** The fixes offered for a row's date problem, best first. */
export function quickFixesFor(row: RowDates, today: string): QuickFix[] {
  const problem = dateProblemOf(row, today);
  if (!problem) return [];
  const fixes: QuickFix[] = [];
  if (problem === 'manual-past') {
    const cleared = Object.fromEntries(Object.entries(row.manualDeadlines || {}).filter(([, d]) => d && d < today).map(([s]) => [s, '']));
    fixes.push({ kind: 'clearDeadlines', label: 'Use automatic deadlines', cells: { deadlines: cleared } });
  }
  if (problem === 'past' || problem === 'tight') {
    const earliest = earliestValidPostingKey(row.type, row, today);
    fixes.push({ kind: 'move', label: `Move to ${formatDayKey(earliest)}`, cells: { postingDate: earliest } });
  }
  if (problem === 'tight') {
    for (const w of shorterWorkflowsFor(row.type, row, row.postingDate, today)) {
      fixes.push({ kind: 'workflow', label: `Use ${ROW_WORKFLOW_LABELS[w as RowWorkflow]}`, cells: { workflow: w } });
    }
  }
  fixes.push({ kind: 'remove', label: 'Remove row' });
  return fixes;
}

/** The workflow flags of a row (for display). */
export const workflowNameOf = (row: RowDates) => {
  const w = workflowFromFlags(row.type, row);
  return w ? ROW_WORKFLOW_LABELS[w] : '';
};

/** Flags for a workflow choice (for applying a workflow fix to a row's own flags). */
export const flagsOfWorkflow = (w: RowWorkflow) => workflowFlags(w);
