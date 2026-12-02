import type { PlanGridColumn, PlanGridColumnKey, PlanRowSuggestions, RowWorkflow, StageKey, SuggestionCandidate } from '@mmp/shared';

/** Phase 13: the lead's open change request on a row (null when none). */
export interface RowChangeRequest {
  message: string;
  suggestions: PlanRowSuggestions;
  requestedAt: string | null;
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
  contentDoneDate?: string;
  /** False once any of the row's steps has started; delete is then refused (409). */
  deletable?: boolean;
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
  /** canEditApproved: may change approved rows (planners, and this calendar's approvers). */
  permissions: { canEdit: boolean; canEditApproved?: boolean; canReview: boolean; readOnly: boolean };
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
  [key: string]: unknown;
};

export interface GridRowResult {
  clientKey: string;
  rowId: string | null;
  status: 'saved' | 'valid' | 'invalid' | 'locked';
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
  counts: { total: number; saved: number; valid: number; invalid: number; locked: number };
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

/** SM Manager / Admin can delete a saved row until any of its steps has started. */
export function rowCanBeDeleted(row: GridRow | null | undefined, canEdit: boolean): boolean {
  if (!row || !canEdit) return false;
  return row.deletable ?? row.editable;
}
