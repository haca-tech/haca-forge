import type { PlanEditCounts, PlanGridColumn, PlanGridColumnKey, PlanRowSuggestions, RowWorkflow, StageKey, SuggestionCandidate } from '@mmp/shared';

/** Phase 13: the lead's open change request on a row (null when none). */
export interface RowChangeRequest {
  message: string;
  suggestions: PlanRowSuggestions;
  requestedAt: string | null;
}

/** One change in an edit request, as the approver sees it. */
export interface PendingEditChange {
  key: string;
  label: string;
  from: string;
  to: string;
}

/**
 * The SM Manager's open edit request on an approved row (null when none). Nothing on the row or
 * its steps changes until the calendar's approver approves it.
 */
export interface PendingRowEdit {
  status: 'pending' | 'changes_requested' | 'applying';
  kind: 'edit' | 'delete';
  reason: string;
  changes: PendingEditChange[];
  requestedAt: string | null;
  requestedById: string | null;
  requestedByName: string;
  /** The approver's request for changes on it. */
  comment: string | null;
  commentAt: string | null;
  /** Bumped on every merge / resubmit; the decision sends it (stale: 409 EDIT_REQUEST_CHANGED). */
  version?: number;
}

/** One row as returned by GET /api/calendar-plans/grid (see planGrid.service.js toGridRow). */
export interface GridRow {
  rowId: string;
  /** The plan the row belongs to: the month's plan, or an individual-work plan listed alongside it. */
  planId?: string;
  planKind?: 'monthly' | 'individual';
  planCode?: string;
  rowStatus: 'draft' | 'submitted' | 'changes_requested' | 'approved';
  editable: boolean;
  /** The viewer added or submitted this row: another approver decides it (the API refuses). */
  ownRow?: boolean;
  createdById?: string | null;
  submittedById?: string | null;
  /** Static Post / Carousel Post: false = Design only. */
  needsContent?: boolean;
  /** Row workflow read from the stored flags; null for types with a fixed step list. */
  workflow?: RowWorkflow | null;
  /** Other only: explicit workflow steps chosen for this row. */
  customStages?: StageKey[];
  contentDoneDate?: string;
  /** False once any of the row's steps has started; delete is then refused (409). */
  deletable?: boolean;
  /** Steps that have started: their owner and deadline are locked, and so are the type and workflow. */
  startedStages?: StageKey[];
  /** Edit history counts of the row (display only). */
  editCounts?: PlanEditCounts;
  postingDate: string;
  topic: string;
  type: string;
  scriptStatus: string;
  scriptDoneDate: string;
  scriptOwner: string;
  shootStatus: string;
  shootDoneDate: string;
  shootOwner: string;
  editStatus: string;
  editDoneDate: string;
  editOwner: string;
  approvalStatus: string;
  approvalDate: string;
  publishedDate: string;
  postingOwner: string;
  turnaroundDays: number | null;
  remarks: string;
  brief: string;
  publishTime: string;
  contentLink: string;
  reviewFeedback: string;
  changeRequest?: RowChangeRequest | null;
  /** An approved row's open edit request. */
  pendingEdit?: PendingRowEdit | null;
  stepDeadlines: Partial<Record<StageKey, string>>;
  ownerSources: Partial<Record<StageKey, { owner: 'manual' | 'suggested'; deadline: 'manual' | 'auto'; reason?: string | null; warning?: string | null }>>;
  ownerIds: Partial<Record<StageKey, string | null>>;
  contentOwner: string;
  designOwner: string;
  contentStatus: string;
  designStatus: string;
  needsScript: boolean;
  needsShoot: boolean;
  programOrEvent: string;
  referenceLink: string;
  priority: string;
  sourceVideoLink: string;
  pipeline: string;
  stages: StageKey[];
}

export interface GridPlanSummary {
  _id: string;
  code: string;
  title: string;
  status: string;
  rowCount: number;
  periodStart: string;
  periodEnd: string;
  periodIssue: string | null;
}

export interface GridPerson {
  _id: string;
  name: string;
  role: string;
  workPreferences: string[];
}

export interface GridData {
  calendar: string;
  month: string;
  columns: PlanGridColumn[];
  displayColumns: PlanGridColumn[];
  types: string[];
  plans: GridPlanSummary[];
  selectionRequired: boolean;
  plan: GridPlanSummary | null;
  rows: GridRow[];
  /** canEdit: the SM Manager (approved rows by edit request). Approvers and Admin only review. */
  permissions: { canEdit: boolean; canReview: boolean; readOnly: boolean };
  /** Names of the people who approve this calendar's plans now (from its settings). */
  planApprovers?: string[];
  people: GridPerson[];
  /** For live checks with the shared rules (planners only): today (IST), owner rule, workload. */
  ruleContext?: RuleContext | null;
}

/** What the browser needs to run the shared plan-row rules live (GET /grid). */
export interface RuleContext {
  today: string;
  people: Record<string, { name: string; status?: string; jobRole?: string; role?: string; workPreferences?: string[] }>;
  ownable: Record<string, Record<string, string[]>>;
  candidates: SuggestionCandidate[];
}

/** Cells sent to POST /grid/rows. Owner columns may be sent as `<field>Id` (picked from a list). */
export type GridCellInput = Partial<Record<PlanGridColumnKey, string>> & {
  typeExact?: boolean;
  deadlines?: Partial<Record<StageKey, string>>;
  customStages?: StageKey[];
  [key: string]: unknown;
};

export interface GridRowResult {
  clientKey: string;
  rowId: string | null;
  /** edit_requested: a change to an approved row, sent to the approver (nothing applied yet). */
  status: 'saved' | 'valid' | 'invalid' | 'locked' | 'edit_requested' | 'unchanged';
  cellErrors: Record<string, string[]>;
  warnings: { field: string; code: string; message: string }[];
  ignoredCells: string[];
  resolved?: {
    postingDate?: { input: string; value: string; byMonth: boolean };
    type?: { input: string; value: string };
  };
  row?: GridRow;
  /** The cells that were sent, for rows that were not saved. */
  input?: GridCellInput;
}

export interface GridSaveResponse {
  calendar: string;
  month: string;
  dryRun: boolean;
  planCreated: boolean;
  plan: GridPlanSummary | null;
  paste: { headerDetected: boolean; unknownHeaders: string[]; rowCount: number } | null;
  upload?: { layout: 'grid' | 'legacy'; rowCount: number };
  counts: { total: number; saved: number; valid: number; invalid: number; locked: number; requested?: number };
  results: GridRowResult[];
  warnings: { code: string; message: string }[];
}

/** A row being edited in the grid: saved rows plus unsaved local rows (new or with errors). */
export interface GridLine {
  key: string;
  rowId: string | null;
  saved: GridRow | null;
  /** Unsaved cell text the user typed or pasted, by column. */
  draft: GridCellInput;
  errors: Record<string, string[]>;
  warnings: string[];
  /** Rows not yet in the plan: where they came from. Uploaded and pasted rows stay in the working
   *  copy until "Save ready rows"; typed rows save into the plan as soon as they are valid. */
  origin?: 'upload' | 'paste' | 'typed';
}

/** Owner column -> step. */
export const OWNER_STAGE: Partial<Record<PlanGridColumnKey, StageKey>> = {
  scriptOwner: 'Script',
  shootOwner: 'Shoot',
  editOwner: 'Edit',
  postingOwner: 'Post',
  contentOwner: 'Content',
  designOwner: 'Design',
};

/** Status column -> step (Approval/Published/Turnaround are not step columns). */
export const STATUS_STAGE: Partial<Record<PlanGridColumnKey, StageKey>> = {
  scriptStatus: 'Script',
  scriptDoneDate: 'Script',
  shootStatus: 'Shoot',
  shootDoneDate: 'Shoot',
  editStatus: 'Edit',
  editDoneDate: 'Edit',
};

/** An approved row whose work has started: the SM Manager sees delete switched off, with the reason. */
export function rowDeleteBlocked(row: GridRow | null | undefined, canEdit: boolean): boolean {
  return Boolean(row && canEdit && row.rowStatus === 'approved' && row.deletable === false);
}

/** The SM Manager can delete a saved row until any of its steps has started (an approved row: by request). */
export function rowCanBeDeleted(row: GridRow | null | undefined, canEdit: boolean): boolean {
  if (!row || !canEdit) return false;
  return row.deletable ?? row.editable;
}

/** Shortest reason accepted for an edit request (the API checks it too: REASON_REQUIRED). */
export const EDIT_REASON_MIN = 10;

/** The part of a request the badge needs (grid rows, Plans tab rows, Tracker pieces). */
export type PendingEditLike = { status: PendingRowEdit['status']; kind?: PendingRowEdit['kind'] };

/** The badge for an approved row's open edit request, or null. */
export function pendingEditBadge(row: { pendingEdit?: PendingEditLike | null } | null | undefined): { tone: string; label: string } | null {
  const pe = row?.pendingEdit;
  if (!pe) return null;
  if (pe.status === 'changes_requested') return { tone: 'status-changes', label: 'Edit changes requested' };
  return { tone: 'status-waiting', label: pe.kind === 'delete' ? 'Delete waiting for approval' : 'Edit waiting for approval' };
}
