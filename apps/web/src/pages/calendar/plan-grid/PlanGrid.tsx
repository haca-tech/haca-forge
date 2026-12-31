import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, ClipboardPaste, Download, HelpCircle, List, ListChecks, MessageSquare, PanelRightOpen, Plus, Send, Table, Trash2, Upload } from 'lucide-react';
import {
  CALENDAR_LIST,
  formatGridDate,
  getPipelineForContent,
  getStepStatusLabel,
  monthKeyInAppTz,
  nextMonthKey,
  parseClipboardTsv,
  parseGridDate,
  pastedRowsToCells,
  parseWorkflow,
  defaultWorkflowFor,
  workflowFlags,
  workflowOptionsFor,
  ROW_WORKFLOW_LABELS,
  type PlanGridColumnKey,
  type StageKey,
  type PlanRowSuggestions,
} from '@mmp/shared';
import { apiDownload, apiFetch, ApiError } from '../../../lib/api';
import { statusClass, statusTone } from '../../../lib/statusTone';
import { PlanGridPreviewDialog } from './PlanGridPreviewDialog';
import { PlanGridRowPanel } from './PlanGridRowPanel';
import { PlanGridConfirmDialog } from './PlanGridConfirmDialog';
import { PendingEditBadge } from './PendingEditBadge';
import { DELETE_BLOCKED_TEXT, EditedBadge } from '../planEdits';
import { REQUEST_SENT_TEXT, wasRequested } from '../../../lib/requestResult';
import { PlanChangesDialog } from './PlanRowChangeRequest';
import { PlanGridPasteDialog } from './PlanGridPasteDialog';
import { PlanGridReview } from './PlanGridReview';
import { useMediaQuery } from './useMediaQuery';
import { useWorkingCopy } from './useWorkingCopy';
import { checkWorkingRows, checkSavedRows, isCheckedSavedRow, type LiveResult } from './liveCheck';
import { quickFixesFor, type QuickFix, type RowDates } from './quickFixes';
import { todayKey, deliverableTypeLabel } from '@mmp/shared';
import { useAuth } from '../../../context/AuthContext';
import { BAND_DOT, ownerOptionLabel, useTeamWorkload } from '../../../lib/workload';
import { OWNER_FIELD_BY_STAGE, PLANNING_COLUMNS, PROGRESS_COLUMNS, SIMPLE_COLUMNS, STAGE_LABEL, stageForColumn, type PlanCol, type PlanColGroup } from './columns';
import { EDIT_REASON_MIN, STATUS_STAGE, pendingEditBadge, rowCanBeDeleted, rowDeleteBlocked, type GridCellInput, type GridData, type GridLine, type GridRow, type GridRowResult, type GridSaveResponse } from './types';

const ROW_STATUS: Record<string, { tone: string; label: string }> = {
  draft: { tone: 'status-not-started', label: 'Draft' },
  submitted: { tone: 'status-waiting', label: 'Submitted' },
  changes_requested: { tone: 'status-changes', label: 'Changes' },
  approved: { tone: 'status-approved', label: 'Approved' },
};

/** "2026-12" → "December 2026" */
const monthTitle = (ym: string) => {
  const [y, m] = ym.split('-').map(Number);
  if (!y || !m) return ym;
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
};

type GridView = 'simple' | 'detailed';
const VIEW_KEY = 'planGrid.view';
const readView = (): GridView => {
  try {
    return localStorage.getItem(VIEW_KEY) === 'detailed' ? 'detailed' : 'simple';
  } catch {
    return 'simple';
  }
};

let lineSeq = 0;
const newLine = (draft: GridCellInput = {}, errors: Record<string, string[]> = {}): GridLine => ({ key: `new-${Date.now().toString(36)}-${++lineSeq}`, rowId: null, saved: null, draft, errors, warnings: [] });
const savedLine = (row: GridRow): GridLine => ({ key: row.rowId, rowId: row.rowId, saved: row, draft: {}, errors: {}, warnings: [] });
const isBlank = (l: GridLine) =>
  !l.saved && Object.values(l.draft).every((v) => v === undefined || (typeof v === 'object' && v !== null ? !Object.keys(v as object).length : String(v).trim() === ''));
const withTrailingBlank = (lines: GridLine[]) => (lines.length && isBlank(lines[lines.length - 1]) ? lines : [...lines, newLine()]);

/** Type as the server will read it ("Poster" typed by hand means Static Post). */
function typeOf(line: GridLine): string {
  const type = line.draft.type !== undefined ? String(line.draft.type || '').trim() : line.saved?.type || '';
  return type === 'Poster' && line.draft.type !== undefined && !line.draft.typeExact ? 'Static Post' : type;
}

/** Workflow a line has: the typed choice, else the saved one, else the type's default. */
function workflowOf(line: GridLine): string | null {
  const type = typeOf(line);
  if (line.draft.workflow !== undefined) {
    const r = parseWorkflow(type, line.draft.workflow);
    if (r.ok) return r.value || defaultWorkflowFor(type);
  }
  if (line.saved && line.draft.type === undefined) return line.saved.workflow ?? null;
  return defaultWorkflowFor(type);
}

const CUSTOM_OTHER_STAGES: StageKey[] = ['Content', 'Script', 'Shoot', 'Design', 'Edit', 'Post'];
const DEFAULT_OTHER_STAGES: StageKey[] = ['Content', 'Design'];

function customStagesOf(line: GridLine): StageKey[] {
  if (Array.isArray(line.draft.customStages) && line.draft.customStages.length) {
    return line.draft.customStages as StageKey[];
  }
  if (line.saved && line.draft.type === undefined && Array.isArray(line.saved.customStages) && line.saved.customStages.length) {
    return line.saved.customStages;
  }
  return DEFAULT_OTHER_STAGES;
}

/** Steps a line has: from the saved row, or worked out from the typed type and workflow (defaults: Full / With content). */
function stagesOf(line: GridLine): StageKey[] | null {
  if (line.saved && line.draft.type === undefined && line.draft.workflow === undefined && line.draft.customStages === undefined) return line.saved.stages;
  const type = typeOf(line);
  if (!type) return null;
  if (type === 'Other') {
    return getPipelineForContent({ contentType: type, customStages: customStagesOf(line) }).stages as StageKey[];
  }
  const w = workflowOf(line);
  const flags = w ? workflowFlags(w as keyof typeof ROW_WORKFLOW_LABELS) : { needsScript: true, needsShoot: true, needsContent: true };
  return getPipelineForContent({ contentType: type, ...flags }).stages as StageKey[];
}

/** The neutral note after an upload or paste: the file's columns that were not used. */
function unusedNote(cols: string[] | undefined): string {
  const list = (cols || []).filter(Boolean);
  return list.length ? ` Columns not used: ${list.join(', ')}.` : '';
}

/** Text value of a planning cell (draft wins over saved). */
function textOf(line: GridLine, key: string): string {
  if (line.draft[key] !== undefined) return String(line.draft[key] ?? '');
  const row = line.saved as unknown as Record<string, unknown> | null;
  if (!row) return '';
  const v = row[key];
  return v === null || v === undefined ? '' : String(v);
}

/** Frozen-column widths; narrower below 1024px so other columns can scroll into view on tablets. */
function gridLayout(compact: boolean, withSelect: boolean, withDelete = false, simple = false) {
  // Simple view: the lead column is just the row number (status and actions have their own columns).
  const lead = simple ? 52 + (withSelect ? 40 : 0) : (compact ? 136 : 190) + (withSelect ? 44 : 0) + (withDelete ? 44 : 0);
  const frozen = compact ? { postingDate: 146, topic: 170, type: 140 } : { postingDate: 150, topic: 240, type: 160 };
  const widthOf = (c: PlanCol) => (frozen as Record<string, number>)[c.key] ?? c.width;
  const left: Record<string, number> = { postingDate: lead, topic: lead + frozen.postingDate, type: lead + frozen.postingDate + frozen.topic };
  return { lead, widthOf, left };
}

/** Native date picker cell. Saves on blur, or shortly after a complete date is picked or typed. */
const DateCell: React.FC<{
  id: string;
  value: string;
  label: string;
  line: number;
  col: string;
  excelCol?: string;
  invalid?: string;
  describedBy?: string;
  onCommit: (iso: string) => void;
  onEnter: () => void;
}> = ({ id, value, label, line, col, excelCol, invalid, describedBy, onCommit, onEnter }) => {
  const [v, setV] = useState(value);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const committed = useRef(value);
  useEffect(() => {
    setV(value);
    committed.current = value;
  }, [value]);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );
  const flush = (next: string) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (next !== committed.current) {
      committed.current = next;
      onCommit(next);
    }
  };
  return (
    <input
      id={id}
      type="date"
      data-cell
      data-line={line}
      data-col={col}
      data-excel-col={excelCol}
      aria-label={label}
      aria-invalid={invalid ? true : undefined}
      aria-describedby={describedBy}
      title={invalid || undefined}
      className={`ui-input h-11 w-full${invalid ? ' ring-2 ring-inset ring-ui-coral' : ''}`}
      value={v}
      onChange={(e) => {
        const next = e.target.value;
        setV(next);
        if (timer.current) clearTimeout(timer.current);
        // A picked date (or a typed one with a full year) saves after a short pause.
        if (!next || Number(next.slice(0, 4)) >= 2000) timer.current = setTimeout(() => flush(next), 700);
      }}
      onBlur={(e) => flush(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          flush((e.target as HTMLInputElement).value);
          onEnter();
        }
      }}
    />
  );
};

interface Props {
  initialCalendar: string;
  initialMonth?: string;
  initialPlanId?: string;
  /** H4: open this row's panel once the grid has loaded (a sent-back notice to the SM Manager). */
  initialRowId?: string;
  onClose: () => void;
  onChanged?: () => void;
  /** Called when calendar, month or plan change, so the page URL can follow (reload keeps the place). */
  onLocationChange?: (loc: { calendar: string; month: string; planId?: string }) => void;
}

export const PlanGrid: React.FC<Props> = ({ initialCalendar, initialMonth, initialPlanId, initialRowId, onClose, onChanged, onLocationChange }) => {
  const [calendar, setCalendar] = useState(initialCalendar && initialCalendar !== 'all' ? initialCalendar : 'sm');
  const [month, setMonth] = useState(initialMonth || nextMonthKey(monthKeyInAppTz(new Date())));
  const [planId, setPlanId] = useState<string | undefined>(initialPlanId);
  // Owner options show each person's load (band dot, "N due this week"); over-limit is marked, still selectable.
  const [data, setData] = useState<GridData | null>(null);
  const [lines, setLines] = useState<GridLine[]>([newLine()]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'warn' | 'error' | 'info'; text: string } | null>(null);
  // After a save or submit that failed: list every problem (row, column, message) until fixed.
  const [showProblems, setShowProblems] = useState(false);
  const [savingKeys, setSavingKeys] = useState<Set<string>>(new Set());
  const [showProgress, setShowProgress] = useState(false);
  const [panelKey, setPanelKeyRaw] = useState<string | null>(null);
  const setPanelKey = (key: string | null) => {
    if (key) setNotice((n) => (n?.tone === 'error' ? null : n));
    setPanelKeyRaw(key);
  };
  const [panelSaving, setPanelSaving] = useState(false);
  // H4: ?row=<rowId> opens that row once it is on the grid (only the first time).
  const openedRowRef = useRef(false);
  useEffect(() => {
    if (!initialRowId || openedRowRef.current) return;
    if (lines.some((l) => l.key === initialRowId)) {
      openedRowRef.current = true;
      setPanelKey(initialRowId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, initialRowId]);
  const [submitting, setSubmitting] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const pasteChecking = false;
  const [preview, setPreview] = useState<{
    source: 'paste' | 'upload';
    response: GridSaveResponse;
    rows: { clientKey: string; rowId: string | null; cells: GridCellInput }[];
    file?: File;
  } | null>(null);
  const [previewSaving, setPreviewSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  const linesRef = useRef<GridLine[]>(lines);
  linesRef.current = lines;
  /** Plan id learned from the server (load or first save). Adopting it must not reload and wipe local edits. */
  const adoptedPlanRef = useRef<string | undefined>(undefined);
  const adoptPlan = (id: string) => {
    adoptedPlanRef.current = id;
    setPlanId(id);
  };

  const canEdit = Boolean(data?.permissions.canEdit) && !data?.selectionRequired;
  // Creative Manager reviews rows; never edits planning fields (the API refuses those writes too).
  const canReview = Boolean(data?.permissions.canReview) && !data?.selectionRequired;
  const readOnly = Boolean(data?.permissions.readOnly); // executive
  /** May this person change this line (in row details)? The SM Manager only; approvers review. */
  const canEditLine = (l: GridLine | null | undefined): boolean => {
    if (!l) return canEdit;
    if (l.saved && !l.saved.editable) return false;
    return canEdit;
  };
  /** Typed straight into a cell: not approved rows (their changes go to the approver with a reason, from row details). */
  const canInlineEdit = (l: GridLine | null | undefined): boolean => canEditLine(l) && l?.saved?.rowStatus !== 'approved';
  // Load figures for the owner pickers only when this person can pick owners (not read-only viewers).
  const teamWorkload = useTeamWorkload(canEdit);
  const people = data?.people || [];
  const isPhone = useMediaQuery('(max-width: 639px)');
  const isCompact = useMediaQuery('(max-width: 1023px)');

  // ── Working copy: rows not yet in the plan, saved as they are edited (never lost) ──
  let userId = '';
  try {
    // eslint-disable-next-line react-hooks/rules-of-hooks
    const auth = useAuth();
    userId = String(auth?.user?.id || auth?.user?._id || '');
  } catch {
    userId = '';
  }
  const wc = useWorkingCopy({ calendar, month, planId, userId, enabled: Boolean(data?.permissions.canEdit) });
  const [wcFilter, setWcFilter] = useState<'all' | 'fix' | 'ready'>('all');
  const [savingReady, setSavingReady] = useState(false);
  const identity = `${calendar}|${month}`;
  const mergedFor = useRef('');
  const wcRowsRef = useRef(wc.rows);
  wcRowsRef.current = wc.rows;

  // The working copy's rows join the grid as unsaved lines (once per calendar and month, and after an upload).
  const hasData = Boolean(data);
  useEffect(() => {
    if (!wc.loaded || loading || !hasData) return;
    setLines((prev) => {
      const have = new Set(prev.map((l) => l.key));
      const add = wcRowsRef.current.filter((r) => !have.has(r.key)).map((r): GridLine => ({ key: r.key, rowId: null, saved: null, draft: r.cells, errors: {}, warnings: [], origin: r.origin }));
      if (!add.length) return prev;
      return withTrailingBlank([...prev.filter((l) => !isBlank(l)), ...add]);
    });
    // Only rows that arrived (load, upload, save-ready): never re-add a line the grid just saved.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wc.loaded, wc.arrivals, loading, hasData]);

  // Unsaved lines are the working copy: every change is saved (browser at once, server shortly after).
  useEffect(() => {
    if (!wc.loaded || loading || !data?.permissions.canEdit) return;
    if (mergedFor.current !== identity) {
      const keys = new Set(lines.map((l) => l.key));
      if (!wcRowsRef.current.every((r) => keys.has(r.key))) return; // still merging
      mergedFor.current = identity;
    }
    wc.setRows(lines.filter((l) => !l.saved && !isBlank(l)).map((l) => ({ key: l.key, cells: l.draft, origin: l.origin || 'typed' })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lines, wc.loaded, loading, identity, data?.permissions.canEdit]);

  // The row number each line shows in the grid (saved lines are keyed by row id): named by the duplicate rule.
  const gridRowByKey = useMemo(() => new Map(lines.map((l, i) => [l.key, i + 1])), [lines]);
  // Live checks with the shared rules (the same ones the API runs on save).
  const unsavedLines = useMemo(() => lines.filter((l) => !l.saved && !isBlank(l)), [lines]);
  const live = useMemo<Record<string, LiveResult>>(() => {
    if (!data?.ruleContext || !unsavedLines.length) return {};
    try {
      return checkWorkingRows({
        rows: unsavedLines.map((l) => ({ key: l.key, cells: l.draft })),
        saved: lines.filter((l) => l.saved).map((l) => l.saved as GridRow),
        people,
        ruleContext: data.ruleContext,
        month,
        calendar,
        gridRowOf: (key) => gridRowByKey.get(key),
      });
    } catch {
      return {};
    }
  }, [unsavedLines, lines, gridRowByKey, data, people, month, calendar]);
  // The plan's draft and sent-back rows, checked as Submit will check them (recalculated on every
  // change and when the grid opens).
  const savedChecks = useMemo<Record<string, Record<string, string[]>>>(() => {
    if (!data?.ruleContext) return {};
    try {
      return checkSavedRows({ rows: lines.filter((l) => l.saved).map((l) => l.saved as GridRow), ruleContext: data.ruleContext, month, calendar, gridRowOf: (id) => gridRowByKey.get(id) });
    } catch {
      return {};
    }
  }, [lines, gridRowByKey, data, month, calendar]);
  /**
   * A row's problems by cell: the one list behind both the red status and the messages under the
   * cells. Rows not yet in the plan: the live check. Saved rows: the last save's or submit's answer
   * while it stands, else the live check of drafts and sent-back rows.
   */
  const errorsOf = (l: GridLine): Record<string, string[]> => {
    if (!l.saved) return live[l.key]?.errors || {};
    if (Object.keys(l.errors).length) return l.errors;
    return isCheckedSavedRow(l.saved) ? savedChecks[l.saved.rowId] || {} : {};
  };
  const hasErrors = (l: GridLine) => Object.values(errorsOf(l)).some((m) => m.length > 0);
  const wcCounts = useMemo(() => {
    let ready = 0;
    let fix = 0;
    for (const l of unsavedLines) {
      const st = live[l.key]?.status;
      if (st === 'fix') fix += 1;
      else if (st === 'ready') ready += 1;
    }
    return { ready, fix };
  }, [unsavedLines, live]);
  /** Ready / Needs fixes for a row not yet in the plan. Red only with a message on the row. */
  const wcBadge = (l: GridLine): { label: string; tone: string } => {
    const st = live[l.key]?.status;
    if (st === 'fix' && hasErrors(l)) return { label: 'Needs fixes', tone: 'status-changes' };
    if (st === 'ready') return { label: 'Ready', tone: 'status-approved' };
    return { label: 'Unsaved', tone: 'status-not-started' };
  };
  // ── Quick fixes for past / too-close dates (working copy rows and the plan's draft rows) ──
  const today = data?.ruleContext?.today || todayKey();
  const [wcSelected, setWcSelected] = useState<Set<string>>(new Set());
  /** A line's dates as the quick fixes read them; null when it has no date or type yet, or is not editable. */
  const datesOf = (l: GridLine): RowDates | null => {
    if (l.saved) {
      const r = l.saved;
      if (!r.editable || r.planKind === 'individual' || !(r.rowStatus === 'draft' || r.rowStatus === 'changes_requested')) return null;
      const manual = Object.fromEntries((r.stages || []).filter((s) => r.ownerSources?.[s]?.deadline === 'manual' && r.stepDeadlines?.[s]).map((s) => [s, r.stepDeadlines[s] as string]));
      return { type: r.type, postingDate: r.postingDate, needsScript: r.needsScript, needsShoot: r.needsShoot, needsContent: r.needsContent !== false, manualDeadlines: manual };
    }
    const pv = live[l.key]?.preview;
    if (!pv) return null;
    const st = pv.stages;
    const manual = Object.fromEntries(Object.entries(pv.deadlineSource).filter(([, src]) => src === 'manual').map(([s]) => [s, pv.deadlines[s]]));
    return { type: pv.type, postingDate: pv.postingDate, needsScript: st.includes('Script'), needsShoot: st.includes('Shoot'), needsContent: st.includes('Content') || !st.includes('Design'), manualDeadlines: manual };
  };
  const fixesFor = (l: GridLine): QuickFix[] => {
    const d = datesOf(l);
    return d ? quickFixesFor(d, today) : [];
  };
  const removeLine = (l: GridLine) => {
    if (l.saved) setConfirm({ kind: 'deleteRow', key: l.key });
    else setLines((prev) => withTrailingBlank(prev.filter((x) => x.key !== l.key)));
  };
  const applyFix = async (l: GridLine, fix: QuickFix) => {
    if (fix.kind === 'remove') return removeLine(l);
    await commit(l, fix.cells as GridCellInput);
  };
  const bulkMove = () => {
    setLines((prev) =>
      prev.map((l) => {
        if (!wcSelected.has(l.key) || l.saved) return l;
        const fix = fixesFor(l).find((f) => f.kind === 'move' || f.kind === 'clearDeadlines');
        if (!fix) return l;
        const cells = fix.cells as GridCellInput;
        return { ...l, draft: { ...l.draft, ...cells, ...(cells.deadlines ? { deadlines: { ...(l.draft.deadlines || {}), ...cells.deadlines } } : {}) } };
      })
    );
    setWcSelected(new Set());
  };
  const bulkRemove = () => {
    setLines((prev) => withTrailingBlank(prev.filter((l) => l.saved || !wcSelected.has(l.key))));
    setWcSelected(new Set());
  };
  const selectDateProblems = () => setWcSelected(new Set(unsavedLines.filter((l) => fixesFor(l).some((f) => f.kind === 'move')).map((l) => l.key)));
  const fixButtons = (l: GridLine) => {
    const fixes = canEdit ? fixesFor(l) : [];
    if (!fixes.length) return null;
    return (
      <div className="mt-1 flex flex-wrap gap-1 px-1" role="group" aria-label={`Quick fixes for row ${l.saved?.topic || String(l.draft.topic || '')}`}>
        {fixes.map((f) => (
          <button key={f.label} type="button" className={`text-[11px] underline ${f.kind === 'remove' ? 'text-ui-muted' : 'text-ui-ink'} hover:text-ui-text`} onClick={() => void applyFix(l, f)}>
            {f.label}
          </button>
        ))}
      </div>
    );
  };
  const selectBox = (l: GridLine) =>
    canEdit && !l.saved && !isBlank(l) ? (
      <input
        type="checkbox"
        className="w-4 h-4 accent-ui-ink"
        aria-label={`Select ${String(l.draft.topic || 'row')}`}
        checked={wcSelected.has(l.key)}
        onChange={(e) =>
          setWcSelected((cur) => {
            const n = new Set(cur);
            if (e.target.checked) n.add(l.key);
            else n.delete(l.key);
            return n;
          })
        }
      />
    ) : null;

  const hiddenByFilter = (l: GridLine) => {
    if (wcFilter === 'all') return false;
    if (l.saved || isBlank(l)) return true;
    const st = live[l.key]?.status;
    return wcFilter === 'fix' ? st !== 'fix' : st === 'fix' || !st;
  };
  // Simple view (default) or the full Excel-style columns; remembered on this device.
  const [view, setView] = useState<GridView>(readView);
  // Reviewers get the review list by default; the grid stays one click away. Remembered on this device.
  const [reviewLayout, setReviewLayout] = useState<'list' | 'grid'>(() => {
    try {
      return localStorage.getItem('planGrid.reviewLayout') === 'grid' ? 'grid' : 'list';
    } catch {
      return 'list';
    }
  });
  const chooseReviewLayout = (v: 'list' | 'grid') => {
    setReviewLayout(v);
    try {
      localStorage.setItem('planGrid.reviewLayout', v);
    } catch {
      /* private mode */
    }
  };
  const chooseView = (v: GridView) => {
    setView(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* private mode: the choice lasts until reload */
    }
  };
  const layout = useMemo(() => gridLayout(isCompact, canReview, canEdit, view === 'simple'), [isCompact, canReview, canEdit, view]);
  const [onlyWaiting, setOnlyWaiting] = useState<boolean | null>(null);
  const showOnlyWaiting = onlyWaiting ?? canReview;
  /** Waiting on the approver: a submitted row, or an approved row's edit request. */
  const waitsForReview = (row: GridRow | null | undefined) => row?.rowStatus === 'submitted' || row?.pendingEdit?.status === 'pending';
  const reviewMode = canReview && reviewLayout === 'list';
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  // An approved row's delete is a request: its reason.
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteReasonError, setDeleteReasonError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<null | { kind: 'approveAll' } | { kind: 'planChanges' } | { kind: 'deleteRow'; key: string } | { kind: 'discardCopy' }>(null);
  // Bumped after a suggestion is applied, so the open row panel re-reads the saved row.
  const [panelVersion, setPanelVersion] = useState(0);
  const [reviewBusy, setReviewBusy] = useState(false);
  const reviewing = useRef(false);

  // Progress columns are only useful once rows are approved (their steps exist).
  const hasProgress = lines.some((l) => l.saved?.rowStatus === 'approved');
  const columns: PlanCol[] = useMemo(
    () => (view === 'simple' ? SIMPLE_COLUMNS : [...PLANNING_COLUMNS, ...(showProgress && hasProgress ? PROGRESS_COLUMNS : [])]),
    [view, showProgress, hasProgress]
  );
  // Group headings (Plan / Script / Shoot ...) only help when the step columns are shown.
  const showGroups = view === 'detailed';
  const groups = useMemo(() => {
    const out: { group: PlanColGroup; span: number }[] = [];
    for (const c of columns) {
      const last = out[out.length - 1];
      if (last && last.group === c.group) last.span++;
      else out.push({ group: c.group, span: 1 });
    }
    return out;
  }, [columns]);

  useEffect(() => {
    onLocationChange?.({ calendar, month, planId });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calendar, month, planId]);

  const load = useCallback(
    async (keepLocalIn?: GridLine[]) => {
      // Rows not yet in the plan (the working copy) survive a reload of the same calendar and month;
      // dropping them would let autosave empty the working copy. Read when the response arrives,
      // not when the request starts: the working copy may have joined the grid in between.
      const keepNow = () =>
        keepLocalIn ?? (mergedFor.current === `${calendar}|${month}` || wcRowsRef.current.length ? linesRef.current.filter((l) => !l.saved && !isBlank(l)) : []);
      setLoading(true);
      setLoadError(null);
      try {
        const q = new URLSearchParams({ calendar, month });
        if (planId) q.set('planId', planId);
        const res = await apiFetch<{ data: GridData }>(`/api/calendar-plans/grid?${q.toString()}`);
        setData(res.data);
        if (res.data.plan && res.data.plan._id !== planId) adoptPlan(res.data.plan._id);
        setLines(withTrailingBlank([...res.data.rows.map(savedLine), ...keepNow()]));
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'Could not load the plan grid.');
        setData(null);
        setLines([newLine()]);
      } finally {
        setLoading(false);
      }
    },
    [calendar, month, planId]
  );

  // Another calendar or month: its own working copy. Unsaved lines of the previous one leave the
  // grid at once (they stay in that month's working copy), so they can never be saved into this one.
  const shownIdentity = useRef(identity);
  useEffect(() => {
    if (shownIdentity.current === identity) return;
    shownIdentity.current = identity;
    mergedFor.current = '';
    setLines((prev) => withTrailingBlank(prev.filter((l) => l.saved)));
  }, [identity]);

  useEffect(() => {
    if (planId && planId === adoptedPlanRef.current) {
      adoptedPlanRef.current = undefined;
      return;
    }
    load();
    // Reload only when the grid identity changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calendar, month, planId]);

  const send = async (body: Record<string, unknown>) =>
    (
      await apiFetch<{ data: GridSaveResponse }>('/api/calendar-plans/grid/rows', {
        method: 'POST',
        body: JSON.stringify({ calendar, month, planId, ...body }),
      })
    ).data;

  const reportError = (err: unknown) => {
    if (err instanceof ApiError && err.code === 'PLAN_SUBMISSION_BLOCKED' && Array.isArray(err.details?.problems)) {
      // Each problem goes to its row and cell, and the list below the header shows them all.
      const byRow = new Map<string, Record<string, string[]>>();
      for (const pr of err.details.problems as Array<{ rowId: string | null; cell: string; message: string }>) {
        if (!pr.rowId) continue;
        const errs = byRow.get(pr.rowId) || {};
        const list = (errs[pr.cell || 'row'] ||= []);
        if (!list.includes(pr.message)) list.push(pr.message);
        byRow.set(pr.rowId, errs);
      }
      setLines((prev) => prev.map((l) => (l.saved && byRow.has(l.saved.rowId) ? { ...l, errors: byRow.get(l.saved.rowId)! } : l)));
      setShowProblems(true);
      const n = (err.details.problems as unknown[]).length;
      setNotice({ tone: 'error', text: `Not sent: ${n} ${n === 1 ? 'problem needs' : 'problems need'} fixing. Each is listed below; select one to go to its cell.` });
      return;
    }
    if (err instanceof ApiError && err.code === 'PLAN_SELECTION_REQUIRED') {
      setNotice({ tone: 'error', text: 'This month has more than one plan. Choose one above before editing.' });
    } else {
      setNotice({ tone: 'error', text: err instanceof Error ? err.message : 'Could not save.' });
    }
  };

  /** Apply a save response to the lines it was sent for. */
  const applyResults = (results: GridRowResult[], sentCells: Record<string, GridCellInput>) => {
    setLines((prev) =>
      withTrailingBlank(
        prev.map((l) => {
          const r = results.find((x) => x.clientKey === l.key);
          if (!r) return l;
          if (r.status === 'saved' && r.row) return savedLine(r.row);
          return { ...l, draft: { ...l.draft, ...sentCells[l.key] }, errors: r.cellErrors, warnings: r.warnings.map((w) => w.message) };
        })
      )
    );
  };

  const afterSave = (res: GridSaveResponse) => {
    if (res.plan && res.plan._id !== planId) adoptPlan(res.plan._id);
    if (res.planCreated) {
      setNotice({ tone: 'ok', text: `Draft plan ${res.plan?.code} created for this month.` });
      onChanged?.();
    }
    if (res.plan) setData((d) => (d ? { ...d, plan: res.plan, plans: d.plans.some((p) => p._id === res.plan!._id) ? d.plans : [...d.plans, res.plan!] } : d));
  };

  /** Save one or more cells of a line. New lines save once date, topic and type are there. */
  const commit = async (staleLine: GridLine, cells: GridCellInput) => {
    if (!canInlineEdit(staleLine)) return false;
    // Read the latest version of the line: quick edits can arrive before a re-render.
    const line = linesRef.current.find((l) => l.key === staleLine.key) || staleLine;
    let toSend: GridCellInput = cells;
    if (!line.saved) {
      const merged: GridCellInput = { ...line.draft, ...cells };
      if (cells.deadlines || line.draft.deadlines) merged.deadlines = { ...(line.draft.deadlines || {}), ...(cells.deadlines || {}) };
      linesRef.current = linesRef.current.map((l) => (l.key === line.key ? { ...l, draft: merged } : l));
      setLines((prev) => withTrailingBlank(prev.map((l) => (l.key === line.key ? { ...l, draft: merged } : l))));
      // Uploaded and pasted rows stay in the working copy until "Save ready rows" (checked live meanwhile).
      if (line.origin === 'upload' || line.origin === 'paste') return true;
      const ready = ['postingDate', 'topic', 'type'].every((k) => String(merged[k] ?? '').trim() !== '');
      if (!ready) return false;
      toSend = merged;
    }
    setSavingKeys((s) => new Set(s).add(line.key));
    try {
      const res = await send({ rows: [{ clientKey: line.key, rowId: line.rowId, cells: toSend }] });
      applyResults(res.results, { [line.key]: toSend });
      afterSave(res);
      const ok = res.results[0]?.status === 'saved';
      if (ok) setNotice(null);
      else setShowProblems(true);
      return ok;
    } catch (err) {
      reportError(err);
      return false;
    } finally {
      setSavingKeys((s) => {
        const n = new Set(s);
        n.delete(line.key);
        return n;
      });
    }
  };

  // ── Paste (separate action, plus multi-row paste on Excel-aligned cells) ──
  const checkRows = async (rows: { clientKey: string; rowId: string | null; cells: GridCellInput }[]) => {
    const response = await send({ rows, dryRun: true });
    setPreview({ source: 'paste', response, rows });
  };
  const checkPastedText = async (text: string) => {
    const { cells, unknownHeaders } = pastedRowsToCells(parseClipboardTsv(text), 'postingDate');
    if (!cells.length) {
      setNotice({ tone: 'error', text: 'Nothing to paste: no rows were found.' });
      return;
    }
    // Pasted rows go into the working copy, checked live; nothing is saved to the plan yet.
    const added = cells.map((c): GridLine => ({ key: `paste-${Date.now().toString(36)}-${++lineSeq}`, rowId: null, saved: null, draft: c as GridCellInput, errors: {}, warnings: [], origin: 'paste' }));
    setLines((prev) => withTrailingBlank([...prev.filter((l) => !isBlank(l)), ...added]));
    setPasteOpen(false);
    setWcFilter('all');
    setNotice({ tone: 'info', text: `${added.length} ${added.length === 1 ? 'row' : 'rows'} added to your working copy.${unusedNote(unknownHeaders)}` });
  };
  const onPaste = async (e: React.ClipboardEvent<HTMLTableElement>) => {
    if (!canEdit) return;
    const text = e.clipboardData.getData('text/plain');
    if (!text) return;
    const target = (e.target as HTMLElement).closest<HTMLElement>('[data-col]');
    const multi = text.includes('\t') || /\r?\n./.test(text);
    // One value pasted into a date picker: read it like Excel does (2 Nov, 2026 / 16/11/2026).
    if (!multi && target instanceof HTMLInputElement && target.type === 'date') {
      e.preventDefault();
      const r = parseGridDate(text, { month });
      const line = lines[Number(target.dataset.line)];
      const col = target.dataset.col || '';
      if (!line) return;
      const stage = PLANNING_COLUMNS.find((c) => c.key === col)?.stage;
      if (!r.ok) {
        const errKey = col === 'postingDate' ? 'postingDate' : `deadline.${stage}`;
        setLines((prev) => prev.map((l) => (l.key === line.key ? { ...l, errors: { ...l.errors, [errKey]: [r.error] } } : l)));
        return;
      }
      if (col === 'postingDate') commit(line, { postingDate: r.value });
      else if (stage) commit(line, { deadlines: { [stage]: r.value } });
      return;
    }
    if (!multi) return; // single value into a text cell: normal paste
    e.preventDefault();
    const excelCol = target?.dataset.excelCol as PlanGridColumnKey | undefined;
    if (!excelCol) {
      setNotice({ tone: 'error', text: 'To paste several Excel rows, use “Paste from Excel”, or paste into Posting Date, Topic or Type.' });
      return;
    }
    const startLine = Number(target?.dataset.line ?? lines.length - 1);
    const { cells, headerDetected } = pastedRowsToCells(parseClipboardTsv(text), excelCol);
    if (!cells.length) return;
    const rows = cells.map((c, i) => {
      const at = headerDetected ? undefined : lines[startLine + i];
      if (at?.saved) return { clientKey: at.key, rowId: at.rowId, cells: c as GridCellInput };
      if (at && !at.saved) return { clientKey: at.key, rowId: null, cells: { ...at.draft, ...c } as GridCellInput };
      return { clientKey: `paste-${++lineSeq}`, rowId: null, cells: c as GridCellInput };
    });
    try {
      await checkRows(rows);
    } catch (err) {
      reportError(err);
    }
  };

  // ── Template download (through the API helper, so an expired login is renewed and an error
  // is shown instead of being saved as a broken .xlsx) ──
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const downloadTemplate = async () => {
    setDownloadingTemplate(true);
    try {
      await apiDownload('/api/calendar-plans/template', 'haca-calendar-plan-template.xlsx');
    } catch (err) {
      reportError(err);
    } finally {
      setDownloadingTemplate(false);
    }
  };

  // ── Upload ───────────────────────────────────────────────────────────────
  const uploadFile = async (file: File, dryRun: boolean) => {
    const form = new FormData();
    form.append('file', file);
    form.append('calendar', calendar);
    form.append('month', month);
    if (planId) form.append('planId', planId);
    form.append('dryRun', String(dryRun));
    return (await apiFetch<{ data: GridSaveResponse }>('/api/calendar-plans/grid/upload', { method: 'POST', body: form })).data;
  };
  const onFileChosen = async (file: File | undefined) => {
    if (!file) return;
    try {
      const res = await wc.upload(file);
      setWcFilter('all');
      setNotice({ tone: 'info', text: `${res.added} ${res.added === 1 ? 'row' : 'rows'} from ${file.name} added to your working copy.${unusedNote(res.upload?.unusedColumns)}` });
    } catch (err) {
      reportError(err);
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const confirmPreview = async () => {
    if (!preview) return;
    setPreviewSaving(true);
    try {
      const res = preview.source === 'upload' && preview.file ? await uploadFile(preview.file, false) : await send({ rows: preview.rows });
      afterSave(res);
      // Rows that could not be saved stay in the grid, unsaved, with their cells marked.
      const sentByKey = Object.fromEntries(preview.rows.map((r) => [r.clientKey, r.cells]));
      const failedSaved = new Map<string, GridRowResult>();
      const failedNew: GridLine[] = [];
      for (const r of res.results) {
        if (r.status === 'saved') continue;
        const existing = lines.find((l) => l.key === r.clientKey && l.saved);
        if (existing) failedSaved.set(existing.key, r);
        else failedNew.push(newLine({ ...(sentByKey[r.clientKey] || r.input || {}) }, r.cellErrors));
      }
      setPreview(null);
      const saved = res.counts.saved;
      setNotice({
        tone: res.counts.invalid ? 'error' : 'ok',
        text: `${saved} ${saved === 1 ? 'row' : 'rows'} saved.${res.counts.invalid ? ` ${res.counts.invalid} need fixing; the marked cells show why.` : ''}`,
      });
      await load(failedNew);
      if (failedSaved.size) {
        setLines((prev) =>
          prev.map((l) => {
            const r = failedSaved.get(l.key);
            return r ? { ...l, draft: { ...(sentByKey[l.key] || {}) }, errors: r.cellErrors } : l;
          })
        );
      }
      onChanged?.();
    } catch (err) {
      reportError(err);
    } finally {
      setPreviewSaving(false);
    }
  };

  // ── Working copy: save ready rows into the plan, or discard ─────────────────
  const saveReadyRows = async () => {
    const keys = unsavedLines.filter((l) => live[l.key] && live[l.key].status !== 'fix').map((l) => l.key);
    if (!keys.length) return;
    setSavingReady(true);
    try {
      const res = await wc.saveReady(keys);
      const result = res.result as GridSaveResponse;
      afterSave(result);
      const saved = result.counts.saved;
      const kept = result.results.filter((r) => r.status !== 'saved');
      setNotice({
        tone: kept.length ? 'warn' : 'ok',
        text: `${saved} ${saved === 1 ? 'row' : 'rows'} saved to the plan as drafts.${kept.length ? ` ${kept.length} stayed in your working copy; the marked cells show why.` : ''}`,
      });
      if (kept.length) setShowProblems(true);
      const byKey = new Map(kept.map((r) => [r.clientKey, r.cellErrors]));
      const remaining = (res.workingCopy?.rows || []).map((r): GridLine => ({ key: r.key, rowId: null, saved: null, draft: r.cells, errors: byKey.get(r.key) || {}, warnings: [], origin: r.origin }));
      await load(remaining);
      onChanged?.();
    } catch (err) {
      reportError(err);
    } finally {
      setSavingReady(false);
    }
  };
  const discardWorkingCopy = async () => {
    try {
      await wc.discard();
      setLines((prev) => withTrailingBlank(prev.filter((l) => l.saved)));
      setNotice({ tone: 'ok', text: 'Working copy discarded.' });
    } catch (err) {
      reportError(err);
    }
  };
  const focusNextError = () => {
    const active = document.activeElement as HTMLElement | null;
    const from = Number(active?.closest?.('[data-line]')?.getAttribute('data-line') ?? -1);
    const order = lines.map((l, i) => ({ l, i })).filter(({ l }) => hasErrors(l));
    const next = order.find(({ i }) => i > from) || order[0];
    if (!next) return;
    if (wcFilter === 'ready') setWcFilter('all');
    goToProblem(next.i, Object.keys(errorsOf(next.l))[0] || 'postingDate');
  };

  // ── Submit, review & delete ──────────────────────────────────────────────
  const plan = data?.plan || null;
  /** Individual work rows are their own small plans, shown here alongside the month's plan. */
  const isIndividual = (l: GridLine) => l.saved?.planKind === 'individual';
  /** The plan a row's actions go to: its own plan (individual work) or the month's plan. */
  const planOf = (l: GridLine | null | undefined) => l?.saved?.planId || plan?._id;
  const toSubmit = lines.filter((l) => l.saved && !isIndividual(l) && (l.saved.rowStatus === 'draft' || l.saved.rowStatus === 'changes_requested')).length;
  const unsavedWithContent = lines.filter((l) => !isBlank(l) && (!l.saved || Object.keys(l.errors).length > 0)).length;
  const keepUnsaved = () => linesRef.current.filter((l) => !l.saved && !isBlank(l));
  const submitPlan = async () => {
    if (!plan) return;
    setSubmitting(true);
    try {
      await apiFetch(`/api/calendar-plans/${plan._id}/submit`, { method: 'POST' });
      setShowProblems(false);
      setNotice({ tone: 'ok', text: 'Sent to the Creative Manager for review.' });
      await load(keepUnsaved());
      onChanged?.();
    } catch (err) {
      reportError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const review = async (body: Record<string, unknown>, okText: string, targetPlanId: string | undefined = plan?._id) => {
    // Set at once (state updates only on the next render): a second click while a decision is
    // being saved sends nothing.
    if (!targetPlanId || reviewing.current) return false;
    reviewing.current = true;
    setReviewBusy(true);
    try {
      // What this screen showed as waiting, for whole-plan decisions (they act on what is waiting now).
      const shownWaiting = body.action === 'approve_all' || body.action === 'request_changes_all' ? submittedMonthly.length : 0;
      const res = await apiFetch<{ data?: { decision?: { summary?: string; approved?: string[]; changesRequested?: string[]; alreadyDecided?: Array<{ topic: string }> } } }>(
        `/api/calendar-plans/${targetPlanId}/review`,
        { method: 'POST', body: JSON.stringify(body) }
      );
      // Rows another lead decided first are reported, not lost: "2 approved, 1 already decided".
      const decision = res?.data?.decision;
      const lostRows = decision?.alreadyDecided || [];
      const decided = (decision?.approved?.length || 0) + (decision?.changesRequested?.length || 0);
      const decidedElsewhere = decision && shownWaiting > decided + lostRows.length ? shownWaiting - decided : 0;
      setNotice(
        lostRows.length
          ? { tone: 'warn', text: `${decision?.summary || ''}. ${lostRows.map((r) => `"${r.topic}"`).join(', ')} ${lostRows.length === 1 ? 'was' : 'were'} already decided by someone else.` }
          : decidedElsewhere
            ? { tone: 'warn', text: `${decision?.summary || ''}, ${decidedElsewhere} already decided by someone else since this page loaded.` }
            : { tone: 'ok', text: okText }
      );
      setSelectedIds(new Set());
      await load();
      onChanged?.();
      return true;
    } catch (err) {
      reportError(err);
      return false;
    } finally {
      reviewing.current = false;
      setReviewBusy(false);
    }
  };
  const submittedLines = lines.filter((l) => l.saved?.rowStatus === 'submitted');
  // Whole-plan decisions act on the month's plan only; individual work is decided row by row.
  const submittedMonthly = submittedLines.filter((l) => !isIndividual(l));
  /** Group row ids by the plan they belong to (the month's plan or individual work). */
  const byPlanOf = <T extends { rowId: string }>(items: T[]) => {
    const out = new Map<string, T[]>();
    for (const it of items) {
      const pid = planOf(lines.find((l) => l.saved?.rowId === it.rowId));
      if (pid) out.set(pid, [...(out.get(pid) || []), it]);
    }
    return out;
  };
  /** Review list: approve rows (one request per plan). */
  const approveRows = async (rowIds: string[]) => {
    const n = rowIds.length;
    const one = n === 1 ? lines.find((l) => l.saved?.rowId === rowIds[0])?.saved?.topic : null;
    for (const [pid, items] of byPlanOf(rowIds.map((rowId) => ({ rowId })))) {
      const ok = await review(
        { action: 'approve_selected', approvedRowIds: items.map((i) => i.rowId) },
        one ? `Approved "${one}". Its steps are now created.` : `Approved ${n} rows. Their steps are now created.`,
        pid
      );
      if (!ok) return false;
    }
    return true;
  };
  /** Review list: send rows back, each with its message (one request per plan). */
  const requestChangesRows = async (items: { rowId: string; comment: string }[]) => {
    const n = items.length;
    const one = n === 1 ? lines.find((l) => l.saved?.rowId === items[0].rowId)?.saved?.topic : null;
    for (const [pid, group] of byPlanOf(items)) {
      const ok = await review({ action: 'request_changes', changes: group }, one ? `Sent "${one}" back with your note.` : `Sent ${n} rows back with your note.`, pid);
      if (!ok) return false;
    }
    return true;
  };
  /** Approve the ticked rows, one request per plan they belong to. */
  const approveSelected = async () => {
    const byPlan = new Map<string, string[]>();
    for (const l of lines) {
      if (!l.saved || !selectedIds.has(l.saved.rowId)) continue;
      const pid = planOf(l);
      if (!pid) continue;
      byPlan.set(pid, [...(byPlan.get(pid) || []), l.saved.rowId]);
    }
    const n = selectedIds.size;
    for (const [pid, ids] of byPlan) {
      const ok = await review({ action: 'approve_selected', approvedRowIds: ids }, `Approved ${n} ${n === 1 ? 'row' : 'rows'}.`, pid);
      if (!ok) return;
    }
  };
  // Whole-plan approval uses the existing approve_all rule (approves every row); offered only when
  // every row not yet approved has been submitted, so no draft is approved by accident.
  // Rows the viewer added or submitted are decided by another approver (the API refuses them),
  // so whole-plan decisions are off while any of them is waiting.
  const ownWaiting = submittedMonthly.filter((l) => l.saved?.ownRow).length;
  const ownWaitingNote = ownWaiting
    ? `You added or submitted ${ownWaiting === 1 ? 'a waiting row' : `${ownWaiting} waiting rows`}: another approver decides ${ownWaiting === 1 ? 'it' : 'them'}. Approve the other rows one by one.`
    : undefined;
  const canApproveWhole =
    canReview && !ownWaiting && submittedMonthly.length > 0 && lines.every((l) => !l.saved || isIndividual(l) || l.saved.rowStatus === 'submitted' || l.saved.rowStatus === 'approved');

  const panelLine = lines.find((l) => l.key === panelKey) || null;
  const savePanel = async (cells: GridCellInput, reason?: string) => {
    if (!panelLine) return;
    if (Object.keys(cells).length === 0) {
      setPanelKey(null);
      return;
    }
    setPanelSaving(true);
    const ok = panelLine.saved?.rowStatus === 'approved' ? await requestEdit(panelLine, cells, reason || '') : await commit(panelLine, cells);
    setPanelSaving(false);
    if (ok) setPanelKey(null);
  };
  /** SM Manager: a change to an approved row goes to the approver as a request (nothing changes yet). */
  const requestEdit = async (line: GridLine, cells: GridCellInput, reason: string) => {
    try {
      const res = await send({ rows: [{ clientKey: line.key, rowId: line.rowId, cells }], reason });
      const r = res.results[0];
      if (r?.status === 'edit_requested' || r?.status === 'unchanged') {
        if (r.row) setLines((prev) => withTrailingBlank(prev.map((l) => (l.key === line.key ? savedLine(r.row!) : l))));
        setNotice(
          r.status === 'unchanged'
            ? { tone: 'ok', text: 'Nothing changed.' }
            : { tone: 'info', text: `${REQUEST_SENT_TEXT}: "${line.saved?.topic}". The post and its steps stay as they are until it is approved.` }
        );
        return true;
      }
      applyResults(res.results, { [line.key]: cells });
      return false;
    } catch (err) {
      reportError(err);
      return false;
    }
  };
  /** Approver: approve or request changes on an approved row's edit request. */
  const decidePanelEdit = async (action: 'approve' | 'request_changes', comment?: string) => {
    const pid = planOf(panelLine);
    if (!panelLine?.rowId || !pid || reviewing.current) return;
    reviewing.current = true;
    setPanelSaving(true);
    try {
      const requestVersion = panelLine.saved?.pendingEdit?.version ?? 1;
      await apiFetch(`/api/calendar-plans/${pid}/rows/${panelLine.rowId}/edit-request/decision`, { method: 'POST', body: JSON.stringify({ action, comment, requestVersion }) });
      setNotice({
        tone: 'ok',
        text: action === 'approve' ? `Edit request on "${panelLine.saved?.topic}" approved. The post and its steps were updated.` : `Sent the edit request on "${panelLine.saved?.topic}" back with your note.`,
      });
      setPanelKey(null);
      await load(keepUnsaved());
      onChanged?.();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'EDIT_REQUEST_CHANGED') {
        // The SM Manager changed the request after it was opened: show the new version.
        await load(keepUnsaved());
        setPanelVersion((v) => v + 1);
        setNotice({ tone: 'warn', text: 'This request was updated, review it again.' });
      } else {
        reportError(err);
      }
    } finally {
      reviewing.current = false;
      setPanelSaving(false);
    }
  };
  /** SM Manager: withdraw the open edit request. */
  const withdrawPanelEdit = async () => {
    const pid = planOf(panelLine);
    if (!panelLine?.rowId || !pid) return;
    setPanelSaving(true);
    try {
      await apiFetch(`/api/calendar-plans/${pid}/rows/${panelLine.rowId}/edit-request`, { method: 'DELETE' });
      setNotice({ tone: 'ok', text: `Edit request on "${panelLine.saved?.topic}" withdrawn.` });
      await load(keepUnsaved());
      setPanelVersion((v) => v + 1);
    } catch (err) {
      reportError(err);
    } finally {
      setPanelSaving(false);
    }
  };
  const submitPanelRow = async () => {
    const pid = planOf(panelLine);
    if (!panelLine?.rowId || !pid) return;
    setPanelSaving(true);
    try {
      await apiFetch(`/api/calendar-plans/${pid}/rows/${panelLine.rowId}/submit`, { method: 'POST' });
      setNotice({ tone: 'ok', text: `Sent "${panelLine.saved?.topic}" for review.` });
      setPanelKey(null);
      await load(keepUnsaved());
      onChanged?.();
    } catch (err) {
      reportError(err);
    } finally {
      setPanelSaving(false);
    }
  };
  const reviewPanelRow = async (action: 'approve' | 'changes', comment?: string, suggestions?: PlanRowSuggestions) => {
    if (!panelLine?.rowId) return;
    setPanelSaving(true);
    const ok =
      action === 'approve'
        ? await review({ action: 'approve_selected', approvedRowIds: [panelLine.rowId] }, `Approved "${panelLine.saved?.topic}". Its steps are now created.`, planOf(panelLine))
        : await review(
            { action: 'request_changes', changes: [{ rowId: panelLine.rowId, comment, ...(suggestions ? { suggestions } : {}) }] },
            `Sent "${panelLine.saved?.topic}" back with your note${suggestions ? ' and suggested values' : ''}.`,
            planOf(panelLine)
          );
    setPanelSaving(false);
    if (ok) setPanelKey(null);
  };
  /** SM Manager: apply the lead's suggested values; the panel stays open to resubmit. */
  const applyPanelSuggestion = async () => {
    const pid = planOf(panelLine);
    if (!panelLine?.rowId || !pid) return;
    setPanelSaving(true);
    try {
      await apiFetch(`/api/calendar-plans/${pid}/rows/${panelLine.rowId}/apply-suggestion`, { method: 'POST' });
      setNotice({ tone: 'ok', text: `Suggestion applied to "${panelLine.saved?.topic}". Resubmit the row when it is ready.` });
      await load(keepUnsaved());
      setPanelVersion((v) => v + 1);
      onChanged?.();
    } catch (err) {
      reportError(err);
    } finally {
      setPanelSaving(false);
    }
  };
  const deleteRowConfirmed = async (key: string) => {
    const target = lines.find((l) => l.key === key);
    const pid = planOf(target);
    if (!target?.rowId || !pid) return;
    const approved = target.saved?.rowStatus === 'approved';
    if (approved && deleteReason.trim().length < EDIT_REASON_MIN) {
      setDeleteReasonError(`Give a reason of at least ${EDIT_REASON_MIN} characters.`);
      return;
    }
    setConfirm(null);
    setPanelSaving(true);
    try {
      const res = await apiFetch<{ data: { editRequested?: boolean } }>(`/api/calendar-plans/${pid}/rows/${target.rowId}`, { method: 'DELETE', ...(approved ? { body: JSON.stringify({ reason: deleteReason.trim() }) } : {}) });
      setNotice(
        wasRequested(res?.data)
          ? { tone: 'info', text: `${REQUEST_SENT_TEXT}: deleting "${target.saved?.topic}". The post stays until it is approved.` }
          : { tone: 'ok', text: `"${target.saved?.topic}" deleted.` }
      );
      setDeleteReason('');
      if (panelKey === key) setPanelKey(null);
      await load(keepUnsaved());
      onChanged?.();
    } catch (err) {
      reportError(err);
    } finally {
      setPanelSaving(false);
    }
  };
  const addRow = () => {
    const blank = lines.find((l) => isBlank(l));
    if (blank) setPanelKey(blank.key);
  };

  // ── Keyboard movement between cells ──────────────────────────────────────
  const focusCell = (lineIdx: number, colKey: string) => {
    tableRef.current?.querySelector<HTMLElement>(`[data-line="${lineIdx}"][data-col="${colKey}"]`)?.focus();
  };
  /** The column that shows a problem's message in this view (null: shown with the row status). */
  const cellOfField = (field: string): string | null => {
    const f = field.replace(/Id$/, '');
    if (f === 'postingDate' || f === 'topic' || f === 'type') return f;
    if (f === 'workflow' || f === 'sourceVideoLink') return 'workflow';
    const dl = /^deadline\.([A-Za-z]+)$/.exec(f);
    const ownerStage = (Object.entries(OWNER_FIELD_BY_STAGE) as [string, string][]).find(([, v]) => v === f)?.[0];
    const stage = dl?.[1] || ownerStage;
    if (!stage) return null;
    if (view === 'simple') return 'team';
    return PLANNING_COLUMNS.find((c) => c.kind === (dl ? 'deadline' : 'owner') && (c.stage === stage || c.altStage === stage))?.key || null;
  };
  /** A problem's column, in words: "Edit deadline", "Posting owner", "Topic". */
  const columnWords = (field: string): string => {
    const f = field.replace(/Id$/, '');
    const dl = /^deadline\.([A-Za-z]+)$/.exec(f);
    if (dl) return `${STAGE_LABEL[dl[1] as StageKey] || dl[1]} deadline`;
    const ownerStage = (Object.entries(OWNER_FIELD_BY_STAGE) as [string, string][]).find(([, v]) => v === f)?.[0];
    if (ownerStage) return `${STAGE_LABEL[ownerStage as StageKey] || ownerStage} owner`;
    if (f === 'sourceVideoLink') return 'Source video link';
    return PLANNING_COLUMNS.find((c) => c.key === f)?.header || 'Row';
  };
  /** Go to the cell that shows a problem (the row panel on a phone, or when no cell shows it). */
  const goToProblem = (lineIdx: number, field: string) => {
    const line = lines[lineIdx];
    if (!line) return;
    if (wcFilter !== 'all') setWcFilter('all');
    const col = cellOfField(field);
    if (isPhone || !col) return setPanelKey(line.key);
    setTimeout(() => {
      const el = tableRef.current?.querySelector<HTMLElement>(`[data-line="${lineIdx}"][data-col="${col}"]`);
      if (el) {
        el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
        el.focus();
      } else setPanelKey(line.key);
    }, 0);
  };
  /** Messages no column shows in this view: they go with the row's status. */
  const unplacedOf = (l: GridLine): string[] =>
    Object.entries(errorsOf(l))
      .filter(([f, m]) => m.length && !cellOfField(f))
      .flatMap(([, m]) => m);
  const moveSideways = (from: HTMLElement, dir: 1 | -1) => {
    const all = Array.from(tableRef.current?.querySelectorAll<HTMLElement>('[data-cell]') || []);
    all[all.indexOf(from) + dir]?.focus();
  };
  const onTextKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, lineIdx: number, colKey: string) => {
    const el = e.currentTarget;
    if (e.key === 'ArrowDown' || (e.key === 'Enter' && !e.shiftKey)) {
      e.preventDefault();
      el.blur();
      focusCell(lineIdx + 1, colKey);
    } else if (e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey)) {
      e.preventDefault();
      el.blur();
      focusCell(lineIdx - 1, colKey);
    } else if (e.key === 'ArrowLeft' && el.selectionStart === 0 && el.selectionEnd === 0) {
      e.preventDefault();
      moveSideways(el, -1);
    } else if (e.key === 'ArrowRight' && el.selectionStart === el.value.length) {
      e.preventDefault();
      moveSideways(el, 1);
    } else if (e.key === 'Escape') {
      el.value = el.defaultValue;
    }
  };

  // ── Cells ────────────────────────────────────────────────────────────────
  const errorFor = (line: GridLine, ...keys: string[]) =>
    keys
      .map((k) => errorsOf(line)[k]?.join(' '))
      .filter(Boolean)
      .join(' ');

  const renderPlanning = (line: GridLine, idx: number, col: PlanCol) => {
    const key = col.key;
    const stages = stagesOf(line);
    // Script / Content: reels show Script, design rows show their Content step.
    const stage = stageForColumn(col, stages);
    const id = `cell-${line.key}-${key}`;
    const label = `${col.header}, row ${idx + 1}${line.saved ? `, ${line.saved.topic}` : ''}`;
    const locked = !canInlineEdit(line);
    const err =
      col.kind === 'owner' && stage
        ? errorFor(line, ...new Set([OWNER_FIELD_BY_STAGE[stage], `${OWNER_FIELD_BY_STAGE[stage]}Id`, String(col.key), `${col.key}Id`]))
        : col.kind === 'deadline' && stage
          ? errorFor(line, `deadline.${stage}`)
          : col.kind === 'workflow'
            ? errorFor(line, 'workflow', 'sourceVideoLink')
            : errorFor(line, key);
    const errNode = err ? (
      <span id={`${id}-err`} className="block mt-0.5 px-1 text-[11px] leading-snug text-ui-ink whitespace-normal">
        <span aria-hidden="true">⚠ </span>
        {err}
      </span>
    ) : null;
    const invalidCls = err ? ' ring-2 ring-inset ring-ui-coral' : '';
    const common = {
      id,
      'data-cell': true,
      'data-line': idx,
      'data-col': key,
      'data-excel-col': col.excelKey,
      'aria-label': label,
      'aria-invalid': err ? true : undefined,
      'aria-describedby': err ? `${id}-err` : undefined,
      title: err || undefined,
    } as const;

    if (stage && stages && !stages.includes(stage)) {
      return (
        <span className="block px-2 text-sm text-ui-muted">
          Not needed<span className="sr-only">{`: this row's workflow has no ${STAGE_LABEL[stage]} step`}</span>
        </span>
      );
    }
    const typeNow = typeOf(line);
    const workflowChoices = workflowOptionsFor(typeNow);
    if (col.kind === 'workflow' && typeNow !== 'Other' && !workflowChoices.length) {
      return (
        <span className="block px-2 text-sm text-ui-muted" title={typeNow ? `${typeNow} has fixed steps` : 'Choose a type first'}>
          –<span className="sr-only">{typeNow ? `: ${typeNow} has fixed steps` : ': choose a type first'}</span>
        </span>
      );
    }

    // Read-only text (approved rows; every row for reviewers and viewers).
    if (locked) {
      let text = '';
      if (col.kind === 'deadline' && stage) text = line.saved?.stepDeadlines[stage] ? formatGridDate(line.saved.stepDeadlines[stage]!) : '';
      else if (col.kind === 'workflow') {
        text = typeNow === 'Other'
          ? customStagesOf(line).map((s) => STAGE_LABEL[s]).join(' · ')
          : ROW_WORKFLOW_LABELS[workflowOf(line) as keyof typeof ROW_WORKFLOW_LABELS] || '';
      }
      else if (col.kind === 'owner' && stage) text = String((line.saved as unknown as Record<string, unknown> | null)?.[OWNER_FIELD_BY_STAGE[stage]] || '');
      else if (col.kind === 'date') text = line.saved ? formatGridDate(line.saved.postingDate) : textOf(line, key);
      else if (col.kind === 'type') text = deliverableTypeLabel(textOf(line, key));
      else text = textOf(line, key);
      // The SM Manager's approved row: the cell opens row details, where the change is sent to the approver.
      if (line.saved?.rowStatus === 'approved' && canEditLine(line)) {
        return (
          <button
            type="button"
            className="block w-full px-2 py-2 text-left text-sm text-ui-ink truncate rounded-[10px] hover:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ui-ink"
            title={`${text ? `${text}. ` : ''}Approved: edit in row details (the change goes to the approver)`}
            aria-label={`${label}${text ? `: ${text}` : ''}. Approved: edit in row details.`}
            data-testid="approved-cell"
            onClick={() => setPanelKey(line.key)}
          >
            {text || <span className="text-ui-muted">–</span>}
          </button>
        );
      }
      return (
        <span className="block px-2 py-2 text-sm text-ui-ink truncate" title={text || undefined}>
          {text || <span className="text-ui-muted">–</span>}
        </span>
      );
    }

    if (col.kind === 'date') {
      const draft = line.draft.postingDate;
      let iso = line.saved?.postingDate || '';
      if (draft !== undefined) {
        const r = parseGridDate(String(draft), { month });
        iso = r.ok ? r.value : '';
      }
      return (
        <>
          <DateCell id={id} value={iso} label={label} line={idx} col={key} excelCol={col.excelKey} invalid={err} describedBy={err ? `${id}-err` : undefined} onCommit={(v) => commit(line, { postingDate: v })} onEnter={() => focusCell(idx + 1, key)} />
          {errNode}
          {fixButtons(line)}
        </>
      );
    }

    if (col.kind === 'deadline' && stage) {
      if (!line.saved) {
        const pv = live[line.key]?.preview;
        const due = pv?.deadlines[stage];
        if (!due) {
          return (
            <>
              <span className="block px-2 text-sm text-ui-muted" title="Worked out from the posting date">
                Auto
              </span>
              {errNode}
            </>
          );
        }
        const handSet = pv?.deadlineSource[stage] === 'manual';
        return (
          <>
            <DateCell
              id={id}
              value={due}
              label={`${label}${handSet ? ', set by you' : ', automatic'}`}
              line={idx}
              col={key}
              invalid={err}
              describedBy={err ? `${id}-err` : undefined}
              onCommit={(v) => commit(line, { deadlines: { [stage]: v } })}
              onEnter={() => focusCell(idx + 1, key)}
            />
            <span className="block px-1 text-[11px] text-ui-text">{handSet ? 'Set by you' : <span className="status-chip status-not-started text-[10px]" data-testid="auto-deadline-chip">Auto</span>}</span>
            {errNode}
          </>
        );
      }
      const manual = line.saved.ownerSources[stage]?.deadline === 'manual';
      return (
        <>
          <DateCell
            id={id}
            value={line.saved.stepDeadlines[stage] || ''}
            label={`${label}${manual ? ', set by you' : ', automatic'}`}
            line={idx}
            col={key}
            invalid={err}
            describedBy={err ? `${id}-err` : undefined}
            onCommit={(v) => commit(line, { deadlines: { [stage]: v } })}
            onEnter={() => focusCell(idx + 1, key)}
          />
          {manual ? (
            <span className="block px-1 text-[11px] text-ui-text">Set by you</span>
          ) : line.saved.editable ? (
            <span className="block px-1 text-[11px]"><span className="status-chip status-not-started text-[10px]" data-testid="auto-deadline-chip">Auto</span></span>
          ) : null}
          {errNode}
        </>
      );
    }

    if (col.kind === 'type') {
      const current = line.draft.type !== undefined ? String(line.draft.type) : line.saved?.type || '';
      const known = (data?.types || []).includes(current);
      return (
        <>
          <select {...common} className={`ui-select h-11 w-full${invalidCls}`} value={current} onChange={(e) => commit(line, e.target.value === 'Other' ? { type: e.target.value, typeExact: true, customStages: customStagesOf(line) } : { type: e.target.value, typeExact: true })}>
            <option value="">Choose type</option>
            {!known && current && <option value={current}>{current}</option>}
            {(data?.types || []).map((t) => (
              <option key={t} value={t}>{deliverableTypeLabel(t)}</option>
            ))}
          </select>
          {errNode}
        </>
      );
    }

    if (col.kind === 'workflow') {
      if (typeNow === 'Other') {
        const selected = customStagesOf(line);
        return (
          <>
            <div className="flex flex-wrap gap-1 py-1" role="group" aria-label="Custom workflow steps">
              {CUSTOM_OTHER_STAGES.map((st) => {
                const active = selected.includes(st);
                return (
                  <button
                    key={st}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      const next = active
                        ? selected.filter((s) => s !== st)
                        : CUSTOM_OTHER_STAGES.filter((s) => s === st || selected.includes(s));
                      if (!next.length) return;
                      commit(line, { customStages: next });
                    }}
                    className={`rounded-md border px-1.5 py-0.5 text-[11px] font-medium leading-tight transition-colors ${
                      active ? 'border-ui-ink bg-ui-ink text-white' : 'border-ui-line bg-white text-ui-muted hover:border-ui-ink/50'
                    }`}
                  >
                    {st === 'Edit' ? 'Editor' : st === 'Design' ? 'Designer' : st === 'Post' ? 'Publish' : st}
                  </button>
                );
              })}
            </div>
            {errNode}
          </>
        );
      }
      const current = workflowOf(line) || '';
      return (
        <>
          <select {...common} className={`ui-select h-11 w-full${invalidCls}`} value={current} onChange={(e) => commit(line, { workflow: e.target.value })}>
            {workflowChoices.map((w) => (
              <option key={w} value={w}>{ROW_WORKFLOW_LABELS[w]}</option>
            ))}
          </select>
          {errNode}
        </>
      );
    }

    if (col.kind === 'owner' && stage) {
      const field = OWNER_FIELD_BY_STAGE[stage];
      const draftId = line.draft[`${field}Id`];
      const savedId = line.saved?.ownerIds[stage] || '';
      const pv = !line.saved ? live[line.key]?.preview : null;
      const value = draftId !== undefined ? String(draftId) : line.saved ? savedId || '' : pv?.ownerIds[stage] || '';
      const source = line.saved ? line.saved.ownerSources[stage]?.owner : pv?.ownerSource[stage];
      const why = line.saved ? line.saved.ownerSources[stage]?.reason || '' : pv?.ownerReason[stage] || '';
      // Close names for a name that matched nobody: kept under the column it was typed in (the
      // Script / Content column sets the Content owner on design rows), so look under both.
      const liveHints = !line.saved ? live[line.key]?.hints || {} : {};
      const hints = [...(liveHints[field] || []), ...(String(col.key) !== field ? liveHints[String(col.key)] || [] : [])].filter((p, i, all) => all.findIndex((x) => x._id === p._id) === i);
      // Same rule as the Add Row form: owners hold the step in their work preferences.
      const options = people.filter((p) => p.workPreferences.includes(stage) || p._id === value);
      const typedName = line.draft[field] !== undefined ? String(line.draft[field]) : '';
      const emptyLabel = typedName ? `“${typedName}” (not matched)` : 'Auto-assign';
      // Closed, the cell shows only the band dot and the name so it fits the column; the open
      // list keeps the full label ("N due this week"). The select's own text is hidden under it.
      const chosen = options.find((p) => p._id === value);
      const chosenLoad = chosen ? teamWorkload.get(String(chosen._id)) : undefined;
      const closedLabel = chosen ? `${chosenLoad ? `${BAND_DOT[chosenLoad.band]} ` : ''}${chosen.name}` : emptyLabel;
      return (
        <div>
          <div className="flex flex-wrap items-center gap-1">
            <div className="relative w-full min-w-[9rem] flex-1">
              <select {...common} className={`ui-select h-11 w-full text-transparent${invalidCls}`} value={value} onChange={(e) => commit(line, e.target.value ? { [`${field}Id`]: e.target.value } : { [field]: '' })}>
                <option value="" className="text-ui-ink">{emptyLabel}</option>
                {options.map((p) => (
                  <option key={p._id} value={p._id} className="text-ui-ink">{ownerOptionLabel(p.name, teamWorkload.get(String(p._id)))}</option>
                ))}
              </select>
              <span aria-hidden="true" data-testid="owner-closed-label" className="pointer-events-none absolute inset-y-0 left-0 right-10 flex items-center pl-4 text-[0.8125rem] text-ui-ink">
                <span className="truncate">{closedLabel}</span>
              </span>
            </div>
            {value && source === 'suggested' && draftId === undefined && (
              <span className="status-chip status-not-started text-[11px] shrink-0" title={`Suggested by autofill${why ? `: ${why}` : ''}.`} data-testid="auto-chip">
                Auto
              </span>
            )}
          </div>
          {errNode}
          {hints.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1 px-1">
              {hints.map((p) => (
                <button
                  key={p._id}
                  type="button"
                  className="text-[11px] underline text-ui-ink hover:text-ui-text"
                  onClick={() => commit(line, { [`${field}Id`]: p._id, [field]: p.name })}
                >
                  Use {p.name}
                </button>
              ))}
            </div>
          )}
        </div>
      );
    }

    // Text: topic, brief, content link, remarks.
    const display = textOf(line, key);
    return (
      <>
        <input
          {...common}
          key={`${line.key}-${key}-${display}`}
          type={key === 'contentLink' ? 'url' : 'text'}
          defaultValue={display}
          className={`ui-input h-11 w-full${invalidCls}`}
          onKeyDown={(e) => onTextKeyDown(e, idx, key)}
          onBlur={(e) => {
            if (e.target.value !== display) commit(line, { [key]: e.target.value });
          }}
        />
        {errNode}
      </>
    );
  };

  /**
   * Simple view: one line per row. Overlapping initials for the step owners and the span of step
   * deadlines; the owner and deadline problems of the row show under it. The full list is in the
   * accessible name and tooltip; the cell opens the row panel to change it.
   */
  const renderTeam = (line: GridLine, idx: number) => {
    const row = line.saved;
    const teamErrs = Object.entries(errorsOf(line))
      .filter(([f, m]) => m.length && cellOfField(f) === 'team')
      .flatMap(([, m]) => m);
    const teamErrId = `cell-${line.key}-team-err`;
    const teamErrNode = teamErrs.length ? (
      <span id={teamErrId} className="block mt-0.5 px-1 text-[11px] leading-snug text-ui-ink whitespace-normal">
        <span aria-hidden="true">⚠ </span>
        {teamErrs.join(' ')}
      </span>
    ) : null;
    if (!row) {
      return (
        <>
          <button
            type="button"
            data-cell
            data-line={idx}
            data-col="team"
            onClick={() => setPanelKey(line.key)}
            aria-describedby={teamErrs.length ? teamErrId : undefined}
            className={`block w-full rounded-ui-control px-2 py-2 text-left text-[13px] text-ui-muted hover:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ui-ink${teamErrs.length ? ' ring-2 ring-inset ring-ui-coral' : ''}`}
          >
            Set automatically when saved
          </button>
          {teamErrNode}
        </>
      );
    }
    const shortDate = (iso: string) =>
      new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
    const steps = row.stages.map((s) => {
      const ownerId = row.ownerIds[s];
      const name = ownerId ? people.find((p) => p._id === ownerId)?.name || String((row as unknown as Record<string, unknown>)[OWNER_FIELD_BY_STAGE[s]] || '') : '';
      return { s, name, due: row.stepDeadlines[s] || '' };
    });
    const dues = steps.map((t) => t.due).filter(Boolean).sort();
    const range = dues.length ? (dues[0] === dues[dues.length - 1] ? shortDate(dues[0]) : `${shortDate(dues[0])} – ${shortDate(dues[dues.length - 1])}`) : 'No deadlines';
    const summary = steps.map((t) => `${STAGE_LABEL[t.s]}: ${t.name || 'no owner'}${t.due ? `, due ${formatGridDate(t.due)}` : ', no deadline'}`).join('; ');
    const initials = (n: string) =>
      n
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0]!.toUpperCase())
        .join('');
    return (
      <>
      <button
        type="button"
        data-cell
        data-line={idx}
        data-col="team"
        onClick={() => setPanelKey(line.key)}
        aria-describedby={teamErrs.length ? teamErrId : undefined}
        title={summary.split('; ').join('\n')}
        aria-label={`Team and deadlines, row ${idx + 1}, ${row.topic}: ${summary}. ${canEditLine(line) ? 'Edit' : 'View'} in row details.`}
        className={`flex h-[38px] w-full items-center gap-2.5 rounded-[10px] border border-transparent px-2 text-left transition-colors hover:border-ui-line hover:bg-white focus:outline-none focus-visible:border-ui-ink focus-visible:bg-white${teamErrs.length ? ' ring-2 ring-inset ring-ui-coral' : ''}`}
      >
        <span className="flex shrink-0 -space-x-1.5" aria-hidden="true">
          {steps.map(({ s, name }) => (
            <span
              key={s}
              className={`flex h-6 w-6 items-center justify-center rounded-full text-[9px] font-bold ring-2 ring-white ${
                name ? 'bg-ui-ink text-white' : 'border border-dashed border-ui-line bg-white text-ui-muted'
              }`}
            >
              {name ? initials(name) : '?'}
            </span>
          ))}
        </span>
        <span className="min-w-0 flex-1 truncate text-[13px] text-ui-text tabular-nums" aria-hidden="true">{range}</span>
      </button>
      {teamErrNode}
      </>
    );
  };

  const renderProgress = (line: GridLine, col: PlanCol) => {
    const row = line.saved;
    if (!row) return <span className="text-ui-muted" aria-hidden="true">–</span>;
    const ownStage = STATUS_STAGE[col.key as PlanGridColumnKey];
    const stage = stageForColumn({ stage: ownStage, altStage: col.altStage }, row.stages);
    if (stage && !row.stages.includes(stage)) return <span className="text-sm text-ui-muted">Not needed</span>;
    // Script / Content: a design row shows its Content step's status and done date here.
    const valueKey = stage && ownStage && stage !== ownStage ? col.key.replace(/^script/, 'content') : col.key;
    const raw = (row as unknown as Record<string, unknown>)[valueKey];
    if (col.key.endsWith('Status')) {
      const s = String(raw || '');
      if (!s) return <span className="text-sm text-ui-muted">Not started</span>;
      if (col.key === 'approvalStatus') {
        const tone = s === 'Approved' ? 'approved' : s === 'Changes requested' ? 'changes' : 'waiting';
        return <span className={`status-chip ${statusClass(tone)} text-[11px]`}>{s}</span>;
      }
      if (s === 'Skipped') return <span className="status-chip status-locked text-[11px]">Skipped</span>;
      return (
        <span className={`status-chip ${statusClass(statusTone(s === 'Locked' ? 'Not Started' : s, s === 'Locked'))} text-[11px]`}>
          {s === 'Locked' ? 'Locked' : getStepStatusLabel(s)}
        </span>
      );
    }
    if (col.key === 'turnaroundDays') return <span className="text-sm text-ui-text">{raw === null || raw === undefined ? '–' : `${raw}`}</span>;
    const text = String(raw || '');
    return <span className="text-sm text-ui-text whitespace-nowrap">{text ? formatGridDate(text) : '–'}</span>;
  };

  const cellStyle = (col: PlanCol | null): React.CSSProperties => {
    if (!col) return { left: 0, minWidth: layout.lead, width: layout.lead };
    const w = layout.widthOf(col);
    const left = layout.left[col.key];
    return left !== undefined ? { left, minWidth: w, width: w } : { minWidth: w, width: w };
  };
  const isFrozen = (col: PlanCol) => layout.left[col.key] !== undefined;

  // Every problem, row by row: shown after a save or submit that failed, and always for the plan's
  // own rows (the working copy has its own count and "Next error").
  const problemList = lines
    .map((l, i) => ({ l, i }))
    .filter(({ l }) => !isBlank(l) && (showProblems || l.saved))
    .flatMap(({ l, i }) => Object.entries(errorsOf(l)).flatMap(([field, msgs]) => msgs.map((message) => ({ l, i, field, message }))));
  const selectedPlan = data?.plans.find((p) => p._id === planId) || null;
  const calendarName = CALENDAR_LIST.find((c) => c.id === calendar)?.name || calendar;

  return (
    <section aria-labelledby="plan-grid-title" className="plan-grid space-y-3 w-full min-w-0">
      {/* Header: title and plan facts on the left, the main actions on the right */}
      <div className="glass-panel rounded-ui-panel px-4 py-4 sm:px-5 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={onClose} className="ui-btn ui-btn-secondary h-10 [@media(pointer:coarse)]:h-11 px-3.5" aria-label="Back to plans" title="Back to plans">
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span className="hidden sm:inline">Plans</span>
          </button>
          <div className="min-w-0 mr-auto">
            <h1 id="plan-grid-title" className="text-lg font-bold text-ui-ink leading-tight">
              Plan grid
            </h1>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[13px] text-ui-muted">
              <span className="font-medium text-ui-text">{calendarName}</span>
              <span aria-hidden="true">·</span>
              <span>{monthTitle(month)}</span>
              <span aria-hidden="true">·</span>
              <span aria-live="polite">
                {loading
                  ? 'Loading…'
                  : plan
                    ? `${plan.code} · ${plan.status} · ${lines.filter((l) => l.saved).length} rows`
                    : data?.selectionRequired
                      ? 'Choose a plan'
                      : 'No plan yet. The draft is created when the first row is saved.'}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {data?.permissions.canEdit && !isPhone && (
              <div role="group" aria-label="Import from Excel" className="flex items-center rounded-full border border-ui-line bg-white/60 p-0.5">
                {canEdit && (
                  <button type="button" className="ui-btn h-9 min-h-0 px-3 text-ui-text hover:bg-white" onClick={() => setPasteOpen(true)}>
                    <ClipboardPaste className="w-4 h-4" aria-hidden="true" />
                    Paste from Excel
                  </button>
                )}
                <input ref={fileRef} type="file" accept=".xlsx,.csv" className="sr-only" id="plan-grid-upload" aria-label="Upload an Excel or CSV plan file" onChange={(e) => onFileChosen(e.target.files?.[0])} disabled={!canEdit} />
                <button type="button" className="ui-btn h-9 min-h-0 px-3 text-ui-text hover:bg-white" onClick={() => fileRef.current?.click()} disabled={!canEdit}>
                  <Upload className="w-4 h-4" aria-hidden="true" />
                  Upload
                </button>
                <button
                  type="button"
                  className="ui-btn h-9 min-h-0 px-3 text-ui-text hover:bg-white"
                  title="Download the Excel template"
                  disabled={downloadingTemplate}
                  onClick={downloadTemplate}
                >
                  <Download className="w-4 h-4" aria-hidden="true" />
                  <span className="sr-only">Download Template</span>
                  <span aria-hidden="true">{downloadingTemplate ? 'Downloading…' : 'Template'}</span>
                </button>
              </div>
            )}
            {data?.permissions.canEdit && isPhone && (
              <input ref={fileRef} type="file" accept=".xlsx,.csv" className="sr-only" id="plan-grid-upload" aria-label="Upload an Excel or CSV plan file" onChange={(e) => onFileChosen(e.target.files?.[0])} disabled={!canEdit} />
            )}
            {canEdit && (
              <button type="button" className="ui-btn ui-btn-secondary h-10 [@media(pointer:coarse)]:h-11" onClick={addRow}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                Add row
              </button>
            )}
            {data?.permissions.canEdit && (
              <button
                type="button"
                className="ui-btn ui-btn-primary h-10 [@media(pointer:coarse)]:h-11"
                onClick={submitPlan}
                disabled={!plan || toSubmit === 0 || submitting}
                title={toSubmit === 0 ? 'No draft rows to send.' : unsavedWithContent > 0 ? 'Rows in your working copy are not part of the plan yet and are not sent.' : undefined}
              >
                <Send className="w-4 h-4" aria-hidden="true" />
                {submitting ? 'Submitting…' : `Submit for review${toSubmit ? ` (${toSubmit})` : ''}`}
              </button>
            )}
            {canReview && !reviewMode && (
              <>
                <button
                  type="button"
                  className="ui-btn ui-btn-secondary h-10 [@media(pointer:coarse)]:h-11"
                  disabled={selectedIds.size === 0 || reviewBusy}
                  onClick={approveSelected}
                >
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  Approve selected ({selectedIds.size})
                </button>
                <button
                  type="button"
                  className="ui-btn ui-btn-secondary h-10 [@media(pointer:coarse)]:h-11"
                  disabled={submittedMonthly.length === 0 || ownWaiting > 0 || reviewBusy}
                  title={ownWaitingNote}
                  onClick={() => setConfirm({ kind: 'planChanges' })}
                >
                  <MessageSquare className="w-4 h-4" aria-hidden="true" />
                  Request changes on plan
                </button>
                <button
                  type="button"
                  className="ui-btn ui-btn-primary h-10 [@media(pointer:coarse)]:h-11"
                  disabled={!canApproveWhole || reviewBusy}
                  title={ownWaitingNote || (!canApproveWhole && submittedMonthly.length > 0 ? 'Some rows are still drafts or sent back, so approve rows one by one.' : undefined)}
                  onClick={() => setConfirm({ kind: 'approveAll' })}
                >
                  <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                  Approve whole plan
                </button>
                {ownWaitingNote && <p className="w-full text-xs text-ui-muted" data-testid="own-rows-note">{ownWaitingNote}</p>}
              </>
            )}
          </div>
        </div>

        {/* Where you are (calendar, month, plan) and how the grid is shown */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <div className="flex items-center gap-2 min-w-0 max-w-full">
            <label htmlFor="plan-grid-calendar" className="text-[13px] font-medium text-ui-muted">Calendar</label>
            <select
              id="plan-grid-calendar"
              className="ui-select h-10 [@media(pointer:coarse)]:h-11 min-h-0 min-w-0 flex-1 sm:flex-none sm:min-w-[10rem]"
              value={calendar}
              onChange={(e) => {
                setPlanId(undefined);
                setCalendar(e.target.value);
              }}
            >
              {CALENDAR_LIST.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="plan-grid-month" className="text-[13px] font-medium text-ui-muted">Month</label>
            <input
              id="plan-grid-month"
              type="month"
              className="ui-input h-10 [@media(pointer:coarse)]:h-11 min-h-0"
              value={month}
              onChange={(e) => {
                if (!e.target.value) return;
                setPlanId(undefined);
                setMonth(e.target.value);
              }}
            />
          </div>
          {data && data.plans.length > 1 && (
            <div className="flex items-center gap-2">
              <label htmlFor="plan-grid-plan" className="text-[13px] font-medium text-ui-muted">Plan for this month</label>
              <select id="plan-grid-plan" className="ui-select h-10 [@media(pointer:coarse)]:h-11 min-h-0" value={planId || ''} onChange={(e) => setPlanId(e.target.value || undefined)}>
                <option value="">Choose a plan</option>
                {data.plans.map((p) => (
                  <option key={p._id} value={p._id}>
                    {p.code} · {p.title} ({p.rowCount} {p.rowCount === 1 ? 'row' : 'rows'})
                  </option>
                ))}
              </select>
            </div>
          )}
          {canReview && !reviewMode && (
            <label className="inline-flex items-center gap-2.5 min-h-[40px] text-sm text-ui-text">
              <input type="checkbox" className="w-5 h-5 accent-ui-ink" checked={showOnlyWaiting} onChange={(e) => setOnlyWaiting(e.target.checked)} />
              Only rows waiting for review ({submittedLines.length})
            </label>
          )}

          <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
            {view === 'detailed' && hasProgress && !isPhone && (
              <button type="button" className="ui-btn ui-btn-secondary h-10 [@media(pointer:coarse)]:h-11" aria-pressed={showProgress} onClick={() => setShowProgress((v) => !v)}>
                <ListChecks className="w-4 h-4" aria-hidden="true" />
                {showProgress ? 'Hide progress' : 'Show progress'}
              </button>
            )}
            {canReview && (
              <div role="group" aria-label="Review layout" className="flex items-center rounded-full border border-ui-line bg-white/60 p-0.5">
                {(
                  [
                    ['list', 'Review list', ListChecks],
                    ['grid', 'Grid', Table],
                  ] as const
                ).map(([key, text, Icon]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={reviewLayout === key}
                    onClick={() => chooseReviewLayout(key)}
                    className={`inline-flex h-9 [@media(pointer:coarse)]:h-11 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold transition-colors ${
                      reviewLayout === key ? 'bg-ui-ink text-white' : 'text-ui-muted hover:text-ui-ink'
                    }`}
                  >
                    <Icon className="w-4 h-4" aria-hidden="true" />
                    {text}
                  </button>
                ))}
              </div>
            )}
            {!isPhone && !reviewMode && (
              <div role="group" aria-label="Grid view" className="flex items-center rounded-full border border-ui-line bg-white/60 p-0.5">
                {(
                  [
                    ['simple', 'Simple view', List],
                    ['detailed', 'Detailed view', Table],
                  ] as const
                ).map(([key, text, Icon]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={view === key}
                    onClick={() => chooseView(key)}
                    className={`inline-flex h-9 [@media(pointer:coarse)]:h-11 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold transition-colors ${
                      view === key ? 'bg-ui-ink text-white' : 'text-ui-muted hover:text-ui-ink'
                    }`}
                  >
                    <Icon className="w-4 h-4" aria-hidden="true" />
                    {text}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {(canReview || readOnly || isPhone) && (
          <p className="text-[13px] text-ui-muted">
            {canReview
              ? reviewMode
                ? 'Approve rows or send them back with a reason. Tick several to decide them together.'
                : 'Review submitted rows: approve them, or send them back with a note.'
              : readOnly
                ? 'Read-only view of the month plan.'
                : 'Paste from Excel works on a tablet or computer. Here, add or edit one row at a time.'}
          </p>
        )}

        {readOnly && data && (
          <p className="text-sm text-ui-muted">
            {data.planApprovers?.length
              ? `Read-only view: ${data.planApprovers.join(', ')} ${data.planApprovers.length === 1 ? 'approves' : 'approve'} this calendar's plans.`
              : "Read-only view: this calendar's plan approvers review its plans."}
          </p>
        )}
        {data?.selectionRequired && (
          <p className="status-tint status-waiting rounded-ui-control px-3 py-2 text-sm">
            This month has {data.plans.length} plans for this calendar. Choose one to view or edit it; they are not merged.
          </p>
        )}
        {selectedPlan?.periodIssue && <p className="status-tint status-changes rounded-ui-control px-3 py-2 text-sm">This plan's saved period ends before it starts.</p>}
        {canEdit && unsavedLines.length > 0 && (
          <div className="glass-panel rounded-ui-panel px-3 py-2 flex flex-wrap items-center gap-x-4 gap-y-2" role="region" aria-label="Working copy">
            <p className="text-sm text-ui-ink">
              <span className="font-semibold">Working copy{wc.fileName ? ` · ${wc.fileName}` : ''}:</span>{' '}
              <span data-testid="wc-summary">
                {wcCounts.ready} ready · {wcCounts.fix} need{wcCounts.fix === 1 ? 's' : ''} fixes
              </span>
              <span className="block text-[11px] text-ui-muted">Not in the plan yet; not sent with Submit.</span>
            </p>
            <div role="group" aria-label="Show rows" className="ui-tabs">
              {(['all', 'fix', 'ready'] as const).map((f) => (
                <button key={f} type="button" className="ui-tab !min-h-[32px] !px-3 text-xs" aria-pressed={wcFilter === f} aria-selected={wcFilter === f} onClick={() => setWcFilter(f)}>
                  {f === 'all' ? 'All' : f === 'fix' ? 'Needs fixes' : 'Ready'}
                </button>
              ))}
            </div>
            <button type="button" className="ui-btn ui-btn-secondary h-9 min-h-0 px-3" onClick={focusNextError} disabled={!wcCounts.fix}>
              Next error
            </button>
            <span className="text-[11px] text-ui-muted" role="status" aria-live="polite" data-testid="wc-save-state">
              {wc.state === 'saving' ? 'Saving…' : wc.state === 'saved' ? 'Saved' : wc.state === 'offline' ? 'Offline: kept on this device, will retry' : wc.state === 'error' ? 'Not saved yet: kept on this device, retrying' : ''}
            </span>
            <div className="flex flex-wrap gap-2 ml-auto">
              <button type="button" className="ui-btn ui-btn-secondary h-9 min-h-0 px-3" onClick={() => setConfirm({ kind: 'discardCopy' })}>
                Discard upload
              </button>
              <button type="button" className="ui-btn ui-btn-primary h-9 min-h-0 px-3" onClick={saveReadyRows} disabled={!wcCounts.ready || savingReady}>
                {savingReady ? 'Saving…' : `Save ${wcCounts.ready} ready ${wcCounts.ready === 1 ? 'row' : 'rows'} to plan`}
              </button>
            </div>
          </div>
        )}
        {canEdit && unsavedLines.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 px-1 text-sm" role="group" aria-label="Selected rows">
            <button type="button" className="ui-btn ui-btn-secondary h-9 min-h-0 px-3" onClick={selectDateProblems} disabled={!unsavedLines.some((l) => fixesFor(l).some((f) => f.kind === 'move'))}>
              Select rows with date problems
            </button>
            {wcSelected.size > 0 && (
              <>
                <span className="text-ui-muted">{wcSelected.size} selected</span>
                <button type="button" className="ui-btn ui-btn-secondary h-9 min-h-0 px-3" onClick={bulkMove}>
                  Move selected to earliest valid dates
                </button>
                <button type="button" className="ui-btn ui-btn-secondary h-9 min-h-0 px-3" onClick={bulkRemove}>
                  Remove selected
                </button>
                <button type="button" className="text-xs underline text-ui-muted" onClick={() => setWcSelected(new Set())}>
                  Clear selection
                </button>
              </>
            )}
          </div>
        )}
        {wc.state === 'offline' && unsavedLines.length > 0 && (
          <p role="status" className="status-tint status-waiting rounded-ui-control px-3 py-2 text-sm">
            You are offline or the server cannot be reached. Your working copy is kept on this device and will be saved when the connection returns.
          </p>
        )}
        {notice && (
          <p role={notice.tone === 'error' ? 'alert' : 'status'} className={`status-tint ${notice.tone === 'error' ? 'status-changes' : notice.tone === 'warn' ? 'status-waiting' : notice.tone === 'info' ? 'status-not-started' : 'status-approved'} rounded-ui-control px-3 py-2 text-sm`}>
            {notice.text}
          </p>
        )}
        {problemList.length > 0 && (
          <div className="status-tint status-changes rounded-ui-control px-3 py-2 text-sm" role="region" aria-label="Problems to fix" data-testid="problem-list">
            <p className="font-semibold">
              {problemList.length} {problemList.length === 1 ? 'problem needs' : 'problems need'} fixing:
            </p>
            <ul className="mt-1 flex flex-wrap gap-2">
              {problemList.slice(0, 60).map((pr) => (
                <li key={`${pr.l.key}|${pr.field}|${pr.message}`}>
                  <button type="button" className="ui-btn ui-btn-secondary h-11 text-left" onClick={() => goToProblem(pr.i, pr.field)}>
                    Row {pr.i + 1} · {columnWords(pr.field)}: {pr.message}
                  </button>
                </li>
              ))}
              {problemList.length > 60 && <li className="self-center text-ui-muted">and {problemList.length - 60} more</li>}
            </ul>
          </div>
        )}
      </div>

      {loadError ? (
        <p role="alert" className="status-tint status-changes rounded-ui-control px-3 py-2 text-sm">{loadError}</p>
      ) : reviewMode ? (
        <PlanGridReview
          lines={lines}
          people={people}
          loading={loading}
          busy={reviewBusy}
          monthLabel={`${calendarName} · ${monthTitle(month)}`}
          onApprove={approveRows}
          onRequestChanges={requestChangesRows}
          onOpenDetails={(key) => setPanelKey(key)}
          canApproveWhole={canApproveWhole}
          onApproveWhole={() => setConfirm({ kind: 'approveAll' })}
          ownWaitingNote={ownWaitingNote}
        />
      ) : isPhone ? (
        <ul className="space-y-3" aria-label={`Rows for ${calendarName}, ${month}`}>
          {lines.map((line, idx) => {
            if (isBlank(line)) return null;
            if (hiddenByFilter(line)) return null;
            if (showOnlyWaiting && !waitsForReview(line.saved)) return null;
            const row = line.saved;
            const status = row ? ROW_STATUS[row.rowStatus] : null;
            const steps = row
              ? row.stages.map((s) => {
                  const ownerName = people.find((p) => p._id === row.ownerIds[s])?.name || String((row as unknown as Record<string, unknown>)[OWNER_FIELD_BY_STAGE[s]] || '') || 'auto';
                  return `${STAGE_LABEL[s]}: ${ownerName}${row.stepDeadlines[s] ? `, ${formatGridDate(row.stepDeadlines[s]!)}` : ''}`;
                })
              : [];
            const errs = Object.entries(errorsOf(line));
            const verb = canReview && row?.rowStatus === 'submitted' && !row?.ownRow ? 'Review row' : canReview && row?.pendingEdit?.status === 'pending' ? 'Review edit' : canEditLine(line) ? 'Edit row' : 'View row';
            return (
              <li key={line.key} className="glass-card rounded-ui-card p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs text-ui-muted">
                      Row {idx + 1} · {row ? formatGridDate(row.postingDate) : String(line.draft.postingDate || 'No date')} · {row ? deliverableTypeLabel(row.type) : String(line.draft.type || 'No type')}
                      {row?.planKind === 'individual' ? ' · Individual work' : ''}
                    </p>
                    <h3 className="text-sm font-semibold text-ui-ink break-words">{row?.topic || String(line.draft.topic || 'Untitled')}</h3>
                  </div>
                  {status ? (
                    <span className={`status-chip ${status.tone} text-[11px] shrink-0`}>{status.label}{hasErrors(line) ? ' · needs fixes' : ''}</span>
                  ) : (
                    <span className={`status-chip ${wcBadge(line).tone} text-[11px] shrink-0`}>{wcBadge(line).label}</span>
                  )}
                  <PendingEditBadge pendingEdit={row?.pendingEdit} className="shrink-0" />
                  <EditedBadge counts={row?.editCounts} topic={row?.topic} onClick={() => setPanelKey(line.key)} className="shrink-0" />
                </div>
                {steps.length > 0 && (
                  <ul className="text-xs text-ui-text space-y-0.5">
                    {steps.map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ul>
                )}
                {errs.length > 0 && (
                  <ul className="status-tint status-changes rounded-ui-control px-2 py-1 text-xs" aria-label={`Problems in row ${idx + 1}`}>
                    {errs.map(([f, m]) => (
                      <li key={f}>
                        <span className="font-semibold">{columnWords(f)}:</span> {m.join(' ')}
                      </li>
                    ))}
                  </ul>
                )}
                {fixButtons(line)}
                <button
                  type="button"
                  className="ui-btn ui-btn-secondary h-11 w-full"
                  aria-label={`${verb}: ${row?.topic || String(line.draft.topic || `row ${idx + 1}`)}`}
                  onClick={() => setPanelKey(line.key)}
                >
                  {verb}
                </button>
                {rowCanBeDeleted(row, canEdit) && (
                  <button
                    type="button"
                    className="ui-btn ui-btn-secondary h-11 w-full"
                    aria-label={`Delete row: ${row!.topic}`}
                    disabled={panelSaving}
                    onClick={() => setConfirm({ kind: 'deleteRow', key: line.key })}
                  >
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                    Delete row
                  </button>
                )}
                {rowDeleteBlocked(row, canEdit) && (
                  <>
                    <button type="button" className="ui-btn ui-btn-secondary h-11 w-full" disabled aria-label={`Delete row: ${row!.topic}. ${DELETE_BLOCKED_TEXT}`}>
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                      Delete row
                    </button>
                    <p className="text-xs text-ui-muted text-center" data-testid="delete-blocked-note">{DELETE_BLOCKED_TEXT}</p>
                  </>
                )}
              </li>
            );
          })}
          {!loading && lines.every((l) => isBlank(l) || (showOnlyWaiting && !waitsForReview(l.saved))) && (
            <li className="text-sm text-ui-muted">{showOnlyWaiting ? 'No rows are waiting for review.' : 'No rows yet.'}</li>
          )}
        </ul>
      ) : (
        <div className="glass-panel rounded-ui-panel overflow-hidden">
          <div className="overflow-auto max-h-[calc(100vh-260px)] supports-[height:100dvh]:max-h-[calc(100dvh-260px)] min-h-[320px]">
            <table ref={tableRef} onPaste={onPaste} className="border-separate border-spacing-0 text-sm" aria-label={`Plan grid for ${calendarName}, ${month}`} aria-busy={loading}>
              <thead>
                {showGroups && (
                <tr>
                  <th scope="col" rowSpan={2} className="sticky top-0 left-0 z-30 bg-ui-card border-b border-r border-ui-line px-2 text-left text-xs font-semibold text-ui-muted" style={cellStyle(null)}>
                    Row
                  </th>
                  {groups.map((g, i) => {
                    const frozen = g.group === 'Plan';
                    return (
                      <th
                        key={`${g.group}-${i}`}
                        scope="colgroup"
                        colSpan={g.span}
                        className={`sticky top-0 h-10 bg-ui-card border-b border-r border-ui-line px-2 text-left text-xs font-semibold text-ui-ink ${frozen ? 'z-30' : 'z-20'}`}
                        style={frozen ? { left: layout.lead } : undefined}
                      >
                        {g.group}
                      </th>
                    );
                  })}
                </tr>
                )}
                <tr>
                  {!showGroups && (
                    <th scope="col" className="sticky top-0 left-0 z-30 bg-ui-card border-b border-r border-ui-line px-3 h-11 text-right text-xs font-semibold text-ui-muted" style={cellStyle(null)}>
                      #
                    </th>
                  )}
                  {columns.map((c) => (
                    <th
                      key={c.key}
                      scope="col"
                      className={`sticky ${showGroups ? 'top-10' : 'top-0 h-11'} bg-ui-card border-b border-r border-ui-line px-2 py-2 text-left text-xs font-semibold ${c.kind === 'progress' ? 'text-ui-muted' : 'text-ui-ink'} ${isFrozen(c) ? 'z-30' : 'z-20'}`}
                      style={cellStyle(c)}
                    >
                      <span className="inline-flex items-center gap-1">
                        {c.header}
                        {c.help && (
                          <span className="inline-flex" title={c.help}>
                            <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
                            <span className="sr-only">: {c.help}</span>
                          </span>
                        )}
                      </span>
                    </th>
                  ))}
                  {view === 'simple' && (
                    <>
                      <th scope="col" className="sticky top-0 h-11 z-20 bg-ui-card border-b border-r border-ui-line px-3 text-left text-xs font-semibold text-ui-ink" style={{ minWidth: 150, width: 150 }}>
                        Status
                      </th>
                      <th scope="col" className="sticky top-0 h-11 z-20 bg-ui-card border-b border-ui-line px-3" style={{ minWidth: 96, width: 96 }}>
                        <span className="sr-only">Actions</span>
                      </th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {lines.map((line, idx) => {
                  const status = line.saved ? ROW_STATUS[line.saved.rowStatus] : null;
                  const saving = savingKeys.has(line.key);
                  const blank = isBlank(line);
                  if (!line.saved && blank && !canEdit) return null;
                  if (!blank && hiddenByFilter(line)) return null;
                  if (showOnlyWaiting && !waitsForReview(line.saved)) return null;
                  const unplaced = blank ? [] : unplacedOf(line);
                  const savedNeedsFix = Boolean(line.saved) && hasErrors(line);
                  return (
                    <tr key={line.key} className={saving ? 'opacity-70' : undefined}>
                      <th scope="row" className="sticky left-0 z-10 bg-ui-card border-b border-r border-ui-line px-2 text-left font-normal" style={cellStyle(null)}>
                        {view === 'simple' ? (
                          <div className="flex items-center justify-end gap-1">
                            {canReview && line.saved?.rowStatus === 'submitted' && !line.saved.ownRow && (
                              <label className="inline-flex items-center justify-center w-9 h-9 cursor-pointer">
                                <input
                                  type="checkbox"
                                  className="w-4 h-4 accent-ui-ink"
                                  aria-label={`Select ${line.saved.topic} for approval`}
                                  checked={selectedIds.has(line.saved.rowId)}
                                  onChange={(e) =>
                                    setSelectedIds((cur) => {
                                      const n = new Set(cur);
                                      if (e.target.checked) n.add(line.saved!.rowId);
                                      else n.delete(line.saved!.rowId);
                                      return n;
                                    })
                                  }
                                />
                              </label>
                            )}
                            {selectBox(line)}
                            <span className="text-xs text-ui-muted tabular-nums pr-1" aria-hidden="true">{blank ? '+' : idx + 1}</span>
                            <span className="sr-only">
                              {blank ? 'New row' : `Row ${idx + 1}: ${line.saved?.topic || String(line.draft.topic || 'unsaved row')}`}
                              {status ? `, ${status.label}` : !blank ? `, ${wcBadge(line).label}` : ''}
                              {pendingEditBadge(line.saved) ? `, ${pendingEditBadge(line.saved)!.label}` : ''}
                              {line.saved?.planKind === 'individual' ? ', Individual work' : ''}
                              {savedNeedsFix ? ', Needs fixes' : ''}
                            </span>
                          </div>
                        ) : (
                        <div className="flex items-center gap-1">
                          {selectBox(line)}
                          <span className="text-xs text-ui-muted w-6 text-right" aria-hidden="true">{blank ? '+' : idx + 1}</span>
                          <span className="sr-only">{blank ? 'New row' : `Row ${idx + 1}: ${line.saved?.topic || String(line.draft.topic || 'unsaved row')}`}</span>
                          {status ? (
                            isCompact ? (
                              <>
                                <span className={`inline-block w-2.5 h-2.5 rounded-full shrink-0 status-dot ${status.tone}`} title={status.label} aria-hidden="true" />
                                <span className="sr-only">{status.label}</span>
                              </>
                            ) : (
                              <span className={`status-chip ${status.tone} text-[11px]`}>{status.label}</span>
                            )
                          ) : !blank ? (
                            <span className={`status-chip ${wcBadge(line).tone} text-[11px]`}>
                              {isCompact ? '!' : wcBadge(line).label}
                              {isCompact && <span className="sr-only">{wcBadge(line).label}</span>}
                            </span>
                          ) : null}
                          <PendingEditBadge pendingEdit={line.saved?.pendingEdit} />
                          <EditedBadge counts={line.saved?.editCounts} topic={line.saved?.topic} onClick={() => setPanelKey(line.key)} />
                          {line.saved?.planKind === 'individual' && (
                            <span className="status-chip status-not-started text-[11px]" title={`Individual work${line.saved.planCode ? ` · ${line.saved.planCode}` : ''}`}>
                              {isCompact ? (
                                <>
                                  <span aria-hidden="true">I</span>
                                  <span className="sr-only">Individual work</span>
                                </>
                              ) : (
                                'Individual'
                              )}
                            </span>
                          )}
                          {savedNeedsFix && (
                            <span className="status-chip status-changes text-[11px]" title="Needs fixes: the marked cells show why">
                              {isCompact ? <span aria-hidden="true">!</span> : 'Needs fixes'}
                              {isCompact && <span className="sr-only">Needs fixes</span>}
                            </span>
                          )}
                          {canReview && line.saved?.rowStatus === 'submitted' && line.saved.ownRow && (
                            <span className="status-chip status-not-started text-[11px]" title="You added or submitted this row: another approver decides it.">
                              Yours
                            </span>
                          )}
                          {canReview && line.saved?.rowStatus === 'submitted' && !line.saved.ownRow && (
                            <label className="inline-flex items-center justify-center w-11 h-11 cursor-pointer">
                              <input
                                type="checkbox"
                                className="w-5 h-5 accent-ui-ink"
                                aria-label={`Select ${line.saved.topic} for approval`}
                                checked={selectedIds.has(line.saved.rowId)}
                                onChange={(e) =>
                                  setSelectedIds((cur) => {
                                    const n = new Set(cur);
                                    if (e.target.checked) n.add(line.saved!.rowId);
                                    else n.delete(line.saved!.rowId);
                                    return n;
                                  })
                                }
                              />
                            </label>
                          )}
                          {!blank && (
                            <button
                              type="button"
                              className="ui-icon-btn h-11 w-11 ml-auto shrink-0"
                              aria-label={`${canReview && line.saved?.rowStatus === 'submitted' && !line.saved?.ownRow ? 'Review row' : 'Row details'}: ${line.saved?.topic || String(line.draft.topic || `row ${idx + 1}`)}`}
                              onClick={() => setPanelKey(line.key)}
                            >
                              <PanelRightOpen className="w-4 h-4" aria-hidden="true" />
                            </button>
                          )}
                          {rowCanBeDeleted(line.saved, canEdit) && (
                            <button
                              type="button"
                              className="ui-icon-btn h-11 w-11 shrink-0"
                              aria-label={`Delete row: ${line.saved!.topic}`}
                              title="Delete row"
                              disabled={saving || panelSaving}
                              onClick={() => setConfirm({ kind: 'deleteRow', key: line.key })}
                            >
                              <Trash2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                          )}
                          {rowDeleteBlocked(line.saved, canEdit) && (
                            <button type="button" className="ui-icon-btn shrink-0" disabled aria-label={`Delete row: ${line.saved!.topic}. ${DELETE_BLOCKED_TEXT}`} title={DELETE_BLOCKED_TEXT} data-testid="delete-blocked">
                              <Trash2 className="w-4 h-4" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                        )}
                        {view !== 'simple' && unplaced.length > 0 && (
                          <span className="block px-1 pb-1 text-[11px] leading-snug text-ui-ink whitespace-normal" data-testid="row-messages">
                            <span aria-hidden="true">⚠ </span>
                            {unplaced.join(' ')}
                          </span>
                        )}
                      </th>
                      {columns.map((c) => (
                        <td key={c.key} className={`border-b border-r border-ui-line px-1 py-0.5 align-middle ${isFrozen(c) ? 'sticky z-10 bg-ui-card' : 'bg-white/40'}`} style={cellStyle(c)}>
                          {c.kind === 'progress' ? renderProgress(line, c) : c.kind === 'team' ? renderTeam(line, idx) : renderPlanning(line, idx, c)}
                        </td>
                      ))}
                      {view === 'simple' && (
                        <>
                          <td className="border-b border-r border-ui-line px-3 align-middle bg-white/40" style={{ minWidth: 150, width: 150 }}>
                            <div className="flex flex-wrap items-center gap-1">
                              <span className="contents" aria-hidden="true">
                              {status ? (
                                <span className={`status-chip ${status.tone} text-[11px]`}>{status.label}</span>
                              ) : !blank ? (
                                <span className={`status-chip ${wcBadge(line).tone} text-[11px]`}>{wcBadge(line).label}</span>
                              ) : (
                                <span className="text-[13px] text-ui-muted">New</span>
                              )}
                              <PendingEditBadge pendingEdit={line.saved?.pendingEdit} />
                              {line.saved?.planKind === 'individual' && (
                                <span className="status-chip status-not-started text-[11px]" title={`Individual work${line.saved.planCode ? ` · ${line.saved.planCode}` : ''}: edited in its own form; review it here.`}>
                                  Individual
                                </span>
                              )}
                              {canReview && line.saved?.rowStatus === 'submitted' && line.saved.ownRow && (
                                <span className="status-chip status-not-started text-[11px]" title="You added or submitted this row: another approver decides it.">
                                  Yours
                                </span>
                              )}
                              {savedNeedsFix && <span className="status-chip status-changes text-[11px]">Needs fixes</span>}
                              </span>
                              <EditedBadge counts={line.saved?.editCounts} topic={line.saved?.topic} onClick={() => setPanelKey(line.key)} />
                            </div>
                            {unplaced.length > 0 && (
                              <span className="block mt-0.5 text-[11px] leading-snug text-ui-ink whitespace-normal" data-testid="row-messages">
                                <span aria-hidden="true">⚠ </span>
                                {unplaced.join(' ')}
                              </span>
                            )}
                          </td>
                          <td className="border-b border-ui-line px-2 align-middle bg-white/40" style={{ minWidth: 96, width: 96 }}>
                            {!blank && (
                              <div className="flex items-center justify-end gap-0.5">
                                <button
                                  type="button"
                                  className="ui-icon-btn shrink-0"
                                  aria-label={`${canReview && line.saved?.rowStatus === 'submitted' && !line.saved?.ownRow ? 'Review row' : 'Row details'}: ${line.saved?.topic || String(line.draft.topic || `row ${idx + 1}`)}`}
                                  title="Row details"
                                  onClick={() => setPanelKey(line.key)}
                                >
                                  <PanelRightOpen className="w-4 h-4" aria-hidden="true" />
                                </button>
                                {rowCanBeDeleted(line.saved, canEdit) && (
                                  <button
                                    type="button"
                                    className="ui-icon-btn shrink-0 hover:!text-ui-coral"
                                    aria-label={`Delete row: ${line.saved!.topic}`}
                                    title="Delete row"
                                    disabled={saving || panelSaving}
                                    onClick={() => setConfirm({ kind: 'deleteRow', key: line.key })}
                                  >
                                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                                  </button>
                                )}
                                {rowDeleteBlocked(line.saved, canEdit) && (
                                  <button type="button" className="ui-icon-btn shrink-0" disabled aria-label={`Delete row: ${line.saved!.topic}. ${DELETE_BLOCKED_TEXT}`} title={DELETE_BLOCKED_TEXT} data-testid="delete-blocked">
                                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {pasteOpen && <PlanGridPasteDialog isChecking={pasteChecking} onCheck={checkPastedText} onCancel={() => setPasteOpen(false)} />}

      {preview && (
        <PlanGridPreviewDialog
          title={preview.source === 'paste' ? 'Check pasted rows' : 'Check uploaded rows'}
          source={preview.source}
          preview={preview.response}
          inputs={Object.fromEntries(preview.rows.map((r) => [r.clientKey, r.cells]))}
          isSaving={previewSaving}
          onConfirm={confirmPreview}
          onCancel={() => setPreview(null)}
        />
      )}

      {panelLine && (
        <PlanGridRowPanel
          key={`${panelLine.key}:${panelVersion}`}
          line={{ ...panelLine, errors: errorsOf(panelLine) }}
          planId={plan?._id}
          month={month}
          canEdit={canEditLine(panelLine)}
          canDeleteRows={canEdit}
          canReview={canReview}
          people={people}
          types={data?.types || []}
          isSaving={panelSaving || reviewBusy}
          actionError={notice?.tone === 'error' ? notice.text : null}
          onSave={savePanel}
          onDelete={() => panelLine && setConfirm({ kind: 'deleteRow', key: panelLine.key })}
          onSubmitRow={submitPanelRow}
          onReview={reviewPanelRow}
          onDecideEdit={decidePanelEdit}
          onWithdrawEdit={withdrawPanelEdit}
          viewerId={userId}
          onApplySuggestion={applyPanelSuggestion}
          onClose={() => setPanelKey(null)}
        />
      )}

      {confirm?.kind === 'discardCopy' && (
        <PlanGridConfirmDialog
          title="Discard the working copy?"
          message={`The ${unsavedLines.length} ${unsavedLines.length === 1 ? 'row' : 'rows'} not yet in the plan will be removed. Rows already saved to the plan are not touched.`}
          confirmLabel="Discard"
          onConfirm={() => {
            setConfirm(null);
            void discardWorkingCopy();
          }}
          onCancel={() => setConfirm(null)}
        />
      )}
      {confirm?.kind === 'approveAll' && (
        <PlanGridConfirmDialog
          title="Approve the whole plan?"
          message={`All ${submittedMonthly.length} submitted ${submittedMonthly.length === 1 ? 'row' : 'rows'} of ${plan?.code || 'this plan'} will be approved and their steps created. Later changes to approved rows come back to you as edit requests.${submittedLines.length > submittedMonthly.length ? ' Individual work is decided row by row.' : ''}`}
          confirmLabel="Approve whole plan"
          isBusy={reviewBusy}
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            const ok = await review({ action: 'approve_all' }, 'Plan approved.');
            if (ok) setConfirm(null);
          }}
        />
      )}
      {confirm?.kind === 'planChanges' && (
        <PlanChangesDialog
          submittedCount={submittedMonthly.length}
          isBusy={reviewBusy}
          onCancel={() => setConfirm(null)}
          onSend={async (message) => {
            const n = submittedMonthly.length;
            const ok = await review({ action: 'request_changes_all', message }, `Sent ${n} ${n === 1 ? 'row' : 'rows'} back with your message. Approved rows stay approved.`);
            if (ok) setConfirm(null);
          }}
        />
      )}
      {confirm?.kind === 'deleteRow' && (() => {
        const target = lines.find((l) => l.key === confirm.key)?.saved;
        if (!target) return null;
        const approved = target.rowStatus === 'approved';
        const close = () => {
          setConfirm(null);
          setDeleteReason('');
          setDeleteReasonError(null);
        };
        return (
          <PlanGridConfirmDialog
            title={approved ? 'Ask to delete this approved post?' : 'Delete this row?'}
            message={
              approved ? (
                <div className="space-y-3">
                  <p>
                    {formatGridDate(target.postingDate)}: "{target.topic}" is approved, so deleting it goes to the approver. It stays in the plan until they approve. Then its steps are removed, their owners are told, and every head is told an approved post was removed.
                  </p>
                  <div className="space-y-1">
                    <label htmlFor="delete-reason" className="block text-xs font-semibold text-ui-text">Reason (the approver reads it)</label>
                    <textarea
                      id="delete-reason"
                      className="ui-input ui-textarea w-full min-h-[72px]"
                      value={deleteReason}
                      aria-invalid={deleteReasonError ? true : undefined}
                      aria-describedby={deleteReasonError ? 'delete-reason-error' : undefined}
                      onChange={(e) => {
                        setDeleteReason(e.target.value);
                        setDeleteReasonError(null);
                      }}
                    />
                    {deleteReasonError && <p id="delete-reason-error" className="text-xs text-ui-ink status-tint status-changes rounded-ui-control px-2 py-1">{deleteReasonError}</p>}
                  </div>
                </div>
              ) : (
                `${formatGridDate(target.postingDate)}: "${target.topic}" will be removed from this plan.`
              )
            }
            confirmLabel={approved ? 'Send delete request' : 'Delete row'}
            isBusy={panelSaving}
            onCancel={close}
            onConfirm={() => deleteRowConfirmed(confirm.key)}
          />
        );
      })()}
    </section>
  );
};
