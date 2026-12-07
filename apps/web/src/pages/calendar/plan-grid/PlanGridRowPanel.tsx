import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, Trash2, CheckCircle2, MessageSquare, Send, AlertTriangle } from 'lucide-react';
import {
  PRIORITIES,
  ROW_WORKFLOW_LABELS,
  defaultWorkflowFor,
  formatGridDate,
  getPipelineForContent,
  normalizePriority,
  parseGridDate,
  workflowFlags,
  workflowFromFlags,
  workflowOptionsFor,
  type PlanRowSuggestions,
  type RowWorkflow,
  type StageKey,
} from '@mmp/shared';
import { apiFetch } from '../../../lib/api';
import { useDialogFocus } from '../../../lib/useDialogFocus';
import {
  applyAutofill,
  applyPostingDateChange,
  applyTypeChange,
  approvedEditErrors,
  buildDefaultSteps,
  calculateDueDateString,
  getExpectedStepDefs,
  setStepDueDate,
  validateRowSteps,
  type AutofillStage,
  type StepLineState,
} from '../planRowSteps';
import { OWNER_FIELD_BY_STAGE, STAGE_LABEL } from './columns';
import { ownerOptionLabel, useTeamWorkload } from '../../../lib/workload';
import { ChangeRequestBanner, RowHistory, SuggestFields, cleanSuggestions } from './PlanRowChangeRequest';
import { EDIT_REASON_MIN, pendingEditBadge, rowCanBeDeleted, rowDeleteBlocked, type GridCellInput, type GridLine, type GridPerson } from './types';
import { DELETE_BLOCKED_TEXT, EditedBadge, STARTED_LOCK_TEXT, WORKFLOW_LOCK_TEXT } from '../planEdits';

const ROW_STATUS: Record<string, { tone: string; label: string }> = {
  draft: { tone: 'status-not-started', label: 'Draft' },
  submitted: { tone: 'status-waiting', label: 'Submitted' },
  changes_requested: { tone: 'status-changes', label: 'Changes requested' },
  approved: { tone: 'status-approved', label: 'Approved' },
};

interface Props {
  line: GridLine;
  planId?: string;
  month: string;
  canEdit: boolean;
  /** Can delete rows (planners only). Defaults to canEdit. Approvers edit approved rows but never delete. */
  canDeleteRows?: boolean;
  /** The lead of this calendar (or admin): approve or return a submitted row. */
  canReview?: boolean;
  people?: GridPerson[];
  types?: string[];
  isSaving: boolean;
  /** A failed save/review shown inside the panel (the grid's notice is behind the drawer). */
  actionError?: string | null;
  /** reason: an approved row's change is an edit request for the approver (reason required). */
  onSave: (cells: GridCellInput, reason?: string) => void;
  onDelete: () => void;
  onSubmitRow?: () => void;
  onReview?: (action: 'approve' | 'changes', comment?: string, suggestions?: PlanRowSuggestions) => void;
  /** SM Manager: apply the lead's suggested values to a row sent back (Phase 13). */
  onApplySuggestion?: () => void;
  /** Approver: approve or request changes on an approved row's edit request. */
  onDecideEdit?: (action: 'approve' | 'request_changes', comment?: string) => void;
  /** SM Manager: withdraw the open edit request. */
  onWithdrawEdit?: () => void;
  /** The viewer: nobody decides an edit request they sent. */
  viewerId?: string;
  onClose: () => void;
}

/** ISO date for a draft or saved value ('' if it cannot be read). */
const isoOf = (value: unknown, month: string) => {
  const s = String(value ?? '').trim();
  if (!s) return '';
  const r = parseGridDate(s, { month });
  return r.ok ? r.value : '';
};

/** Step flags for a type and workflow ('' = the type has fixed steps). */
function flagsOf(workflow: RowWorkflow | ''): { needsScript: boolean; needsShoot: boolean; needsContent: boolean } {
  if (workflow) return workflowFlags(workflow);
  return { needsScript: false, needsShoot: false, needsContent: true };
}

/** Every step the type can have (its fullest workflow), to list the ones this workflow does not need. */
function allStepsOf(type: string): StageKey[] {
  if (!type) return [];
  return getPipelineForContent({ contentType: type, needsScript: true, needsShoot: true, needsContent: true }).stages as StageKey[];
}

const CUSTOM_OTHER_STAGES: StageKey[] = ['Content', 'Script', 'Shoot', 'Design', 'Edit', 'Post'];
const DEFAULT_OTHER_STAGES: StageKey[] = ['Content', 'Design'];

/** Steps of a saved row as the Add Row form holds them. */
function stepsFromRow(line: GridLine, people: GridPerson[]): StepLineState[] {
  const row = line.saved!;
  const defs = getExpectedStepDefs(row.type, row.needsScript, row.needsShoot, row.needsContent !== false, row.customStages);
  return row.stages.map((s) => {
    const id = row.ownerIds[s] || null;
    return {
      stageKey: s,
      ownerId: id,
      ownerName: people.find((p) => p._id === id)?.name || '',
      ownerSource: row.ownerSources[s]?.owner || 'suggested',
      dueDate: row.stepDeadlines[s] || '',
      dueDateSource: row.ownerSources[s]?.deadline || 'auto',
      offsetDays: defs.find((d) => d.stageKey === s)?.offset ?? 0,
    };
  });
}

/**
 * Row editor: every planning field (same fields as the Add Row form), Steps & Deadlines for
 * every step the row has (Content and Design included), review feedback, and the Creative Manager's review.
 */
export const PlanGridRowPanel: React.FC<Props> = ({
  line,
  planId,
  month,
  canEdit,
  canDeleteRows,
  canReview = false,
  people = [],
  types = [],
  isSaving,
  actionError,
  onSave,
  onDelete,
  onSubmitRow,
  onReview,
  onApplySuggestion,
  onDecideEdit,
  onWithdrawEdit,
  viewerId = '',
  onClose,
}) => {
  const me = viewerId;
  const teamWorkload = useTeamWorkload(canEdit);
  const ref = useRef<HTMLDivElement>(null);
  useDialogFocus(ref, true, onClose);
  const row = line.saved;
  const editable = canEdit && (!row || row.editable);
  const pendingEdit = row?.pendingEdit || null;
  // Not while an edit request waits (withdraw it first).
  const canDelete = rowCanBeDeleted(row, canDeleteRows ?? canEdit) && !(pendingEdit && pendingEdit.kind === 'edit');
  // An approved row: the change is an edit request with a reason; the approver decides it.
  const editingApproved = editable && row?.rowStatus === 'approved';
  // Started work is locked for everyone: those steps keep their owner and deadline, and the type
  // and workflow stay as they are (the API refuses the request otherwise).
  const startedStages: StageKey[] = editingApproved ? row?.startedStages || [] : [];
  const isStarted = (stage: StageKey) => startedStages.includes(stage);
  const workStarted = startedStages.length > 0;
  const deleteBlocked = rowDeleteBlocked(row, canDeleteRows ?? canEdit);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [editComment, setEditComment] = useState('');
  const [editCommentError, setEditCommentError] = useState<string | null>(null);
  const decidesEdit = Boolean(canReview && onDecideEdit && pendingEdit?.status === 'pending' && pendingEdit.requestedById !== me);
  const d = line.draft;

  const initial = useMemo(
    () => ({
      postingDate: d.postingDate !== undefined ? isoOf(d.postingDate, month) : row?.postingDate ?? '',
      topic: d.topic !== undefined ? String(d.topic) : row?.topic ?? '',
      type: d.type !== undefined ? String(d.type) : row?.type ?? '',
      brief: d.brief !== undefined ? String(d.brief) : row?.brief ?? '',
      contentLink: d.contentLink !== undefined ? String(d.contentLink) : row?.contentLink ?? '',
      remarks: d.remarks !== undefined ? String(d.remarks) : row?.remarks ?? '',
      programOrEvent: row?.programOrEvent ?? '',
      referenceLink: row?.referenceLink ?? '',
      // An older stored value (Low, Medium, High) shows as Normal and is only sent if changed.
      priority: normalizePriority(row?.priority),
      sourceVideoLink: row?.sourceVideoLink ?? '',
      // Workflow: the saved row's (from its stored flags), else the type's default (Full / With content).
      workflow: (row && d.type === undefined
        ? row.workflow ?? workflowFromFlags(row.type, row) ?? ''
        : defaultWorkflowFor(d.type !== undefined ? String(d.type) : row?.type) ?? '') as RowWorkflow | '',
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [row, d]
  );
  const initialSteps = useMemo(() => (row ? stepsFromRow(line, people) : []), [row, line, people]);
  const [form, setForm] = useState(initial);
  const [steps, setSteps] = useState<StepLineState[]>(() => {
    if (row) return initialSteps;
    if (!initial.type || !initial.postingDate) return [];
    const f = flagsOf(initial.workflow);
    return buildDefaultSteps(initial.type, f.needsScript, f.needsShoot, initial.postingDate, people, f.needsContent);
  });
  const [showErrors, setShowErrors] = useState(false);
  const [changesComment, setChangesComment] = useState('');
  const [changesError, setChangesError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<PlanRowSuggestions>({});
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const [customStages, setCustomStages] = useState<StageKey[]>(() =>
    row?.customStages?.length ? row.customStages : d.customStages?.length ? d.customStages : DEFAULT_OTHER_STAGES
  );
  const flags = flagsOf(form.workflow);
  const workflowChoices = workflowOptionsFor(form.type);

  const toggleCustomStage = (stage: StageKey) => {
    setCustomStages((prev) => {
      const hasStage = prev.includes(stage);
      const next = hasStage ? prev.filter((s) => s !== stage) : CUSTOM_OTHER_STAGES.filter((s) => s === stage || prev.includes(s));
      if (!next.length) return prev;
      setSteps((curr) => applyTypeChange(curr, form.type, false, false, form.postingDate, people, next.includes('Content'), next));
      return next;
    });
  };

  // Owner suggestions from the same endpoint the Add Row form uses (POST .../autofill); unused steps are skipped.
  const suggest = async (type: string, postingDate: string, workflow: RowWorkflow | '') => {
    if (!type || !postingDate || !editable) return;
    try {
      const url = planId ? `/api/calendar-plans/${planId}/rows/autofill` : '/api/calendar-plans/autofill';
      const res = await apiFetch<{ data: { stages: AutofillStage[] } }>(url, {
        method: 'POST',
        body: JSON.stringify({ type, postingDate, ...flagsOf(workflow) }),
      });
      if (res?.data?.stages) setSteps((prev) => applyAutofill(prev, res.data.stages));
    } catch {
      // Suggestions are optional; the server autofills blanks on save.
    }
  };
  useEffect(() => {
    if (!row && initial.type && initial.postingDate) suggest(initial.type, initial.postingDate, initial.workflow);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const changePostingDate = (value: string) => {
    set('postingDate', value);
    if (!value) return;
    setSteps((prev) =>
      // Started steps keep their deadline whatever the new posting date is.
      (prev.length ? applyPostingDateChange(prev, value) : form.type ? buildDefaultSteps(form.type, flags.needsScript, flags.needsShoot, value, people, flags.needsContent) : prev).map((s) =>
        isStarted(s.stageKey) ? initialSteps.find((x) => x.stageKey === s.stageKey) || s : s
      )
    );
    if (!row && form.type && !steps.length) suggest(form.type, value, form.workflow);
  };
  /** Type or workflow changed. A new type starts at its default workflow. */
  const changeTypeOrWorkflow = (type: string, workflow: RowWorkflow | '') => {
    setForm((f) => ({ ...f, type, workflow }));
    if (!type) return;
    const f = flagsOf(workflow);
    const nextCustom = type === 'Other' ? customStages : undefined;
    setSteps((prev) => applyTypeChange(prev, type, f.needsScript, f.needsShoot, form.postingDate, people, f.needsContent, nextCustom));
    suggest(type, form.postingDate, workflow);
  };
  const changeOwner = (stageKey: StageKey, ownerId: string) =>
    setSteps((prev) =>
      prev.map((s) =>
        s.stageKey !== stageKey
          ? s
          : ownerId
            ? { ...s, ownerId, ownerName: people.find((p) => p._id === ownerId)?.name || '', ownerSource: 'manual', ownerReason: '' }
            : { ...s, ownerId: null, ownerName: '', ownerSource: 'suggested', ownerReason: 'Auto-assign on save' }
      )
    );
  const resetDeadline = (stageKey: StageKey) =>
    setSteps((prev) =>
      prev.map((s) =>
        s.stageKey !== stageKey ? s : { ...s, dueDateSource: 'auto', dueDate: s.stageKey === 'Post' ? form.postingDate : calculateDueDateString(form.postingDate, s.offsetDays) }
      )
    );

  const validation = useMemo(
    () => validateRowSteps({ steps, postingDate: form.postingDate, type: form.type, needsShoot: flags.needsShoot, sourceVideoLink: form.sourceVideoLink, members: people }),
    [steps, form.postingDate, form.type, flags.needsShoot, form.sourceVideoLink, people]
  );
  // An approved row: only what this edit changes is checked (a deadline that has passed, or a
  // started step, never stops the request from being sent).
  const stepErrors = useMemo(
    () =>
      editingApproved
        ? approvedEditErrors(validation.errors, { steps, initialSteps, postingDate: form.postingDate, initialPostingDate: initial.postingDate, startedStages })
        : validation.errors,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editingApproved, validation, steps, initialSteps, form.postingDate, initial.postingDate, startedStages.join('|')]
  );
  const fieldErrors: Record<string, string> = {};
  if (!form.postingDate) fieldErrors.postingDate = 'Posting date is required.';
  else if (stepErrors.postingDate) fieldErrors.postingDate = stepErrors.postingDate;
  if (form.topic.trim().length < 2) fieldErrors.topic = 'Topic is required.';
  if (!form.type) fieldErrors.type = 'Type is required.';
  if (stepErrors.sourceVideoLink) fieldErrors.sourceVideoLink = stepErrors.sourceVideoLink;

  const save = () => {
    if (Object.keys(fieldErrors).length || Object.keys(stepErrors).length) {
      setShowErrors(true);
      return;
    }
    const cells: GridCellInput = {};
    if (form.postingDate !== initial.postingDate || (!row && form.postingDate)) cells.postingDate = form.postingDate;
    if (form.topic !== initial.topic || (!row && form.topic)) cells.topic = form.topic;
    if (form.type !== initial.type || (!row && form.type)) {
      cells.type = form.type;
      cells.typeExact = true;
    }
    (['brief', 'contentLink', 'remarks', 'programOrEvent', 'referenceLink', 'priority', 'sourceVideoLink'] as const).forEach((k) => {
      if (form[k] !== initial[k]) cells[k] = form[k];
    });
    const initialCustom = row?.customStages?.length ? row.customStages : DEFAULT_OTHER_STAGES;
    const customChanged = form.type === 'Other' && (customStages.join('|') !== initialCustom.join('|') || form.type !== initial.type || !row);
    if (customChanged) cells.customStages = customStages;
    if (form.type !== 'Other' && workflowChoices.length && (form.workflow !== initial.workflow || form.type !== initial.type || !row)) cells.workflow = form.workflow;
    // Steps: send what the user set; suggested owners and automatic deadlines are recalculated by the same rules on save.
    const deadlines: Partial<Record<StageKey, string>> = {};
    for (const s of steps) {
      if (isStarted(s.stageKey)) continue;
      const before = initialSteps.find((x) => x.stageKey === s.stageKey);
      const field = OWNER_FIELD_BY_STAGE[s.stageKey];
      if (s.ownerSource === 'manual' && s.ownerId && (s.ownerId !== before?.ownerId || before?.ownerSource !== 'manual')) cells[`${field}Id`] = s.ownerId;
      else if (s.ownerSource !== 'manual' && before?.ownerSource === 'manual') cells[field] = '';
      if (s.dueDateSource === 'manual' && (s.dueDate !== before?.dueDate || before?.dueDateSource !== 'manual')) deadlines[s.stageKey] = s.dueDate;
      else if (s.dueDateSource !== 'manual' && before?.dueDateSource === 'manual') deadlines[s.stageKey] = '';
    }
    if (Object.keys(deadlines).length) cells.deadlines = deadlines;
    if (editingApproved) {
      if (!Object.keys(cells).length) {
        onSave(cells);
        return;
      }
      if (reason.trim().length < EDIT_REASON_MIN) {
        setReasonError(`Give a reason of at least ${EDIT_REASON_MIN} characters. The approver reads it.`);
        return;
      }
      onSave(cells, reason.trim());
      return;
    }
    onSave(cells);
  };

  const err = (key: string) => (line.errors[key] || line.errors[`${key}Id`])?.join(' ') || (showErrors ? fieldErrors[key] : '') || '';
  const field = (id: string, label: string, control: React.ReactNode, error?: string) => (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-xs font-semibold text-ui-text">{label}</label>
      {control}
      {error && <p id={`${id}-error`} className="text-xs text-ui-ink status-tint status-changes rounded-ui-control px-2 py-1">{error}</p>}
    </div>
  );
  const described = (id: string, error?: string) => ({ 'aria-invalid': error ? true : undefined, 'aria-describedby': error ? `${id}-error` : undefined });
  const status = row ? ROW_STATUS[row.rowStatus] : null;
  // Never on a row the viewer added or submitted (another approver decides it).
  const reviewable = canReview && row?.rowStatus === 'submitted' && !row?.ownRow;
  const title = row?.topic || form.topic || 'New row';
  const stagesNow: StageKey[] = form.type ? (getPipelineForContent({ contentType: form.type, ...flags, customStages: form.type === 'Other' ? customStages : undefined }).stages as StageKey[]) : [];
  const notNeeded = allStepsOf(form.type).filter((st) => !stagesNow.includes(st));
  const missing = steps.filter((s) => !s.ownerId || !s.dueDate).map((s) => `${STAGE_LABEL[s.stageKey]} ${!s.ownerId ? 'owner' : 'deadline'}`);
  const canSubmitRow = Boolean(onSubmitRow && editable && row && (row.rowStatus === 'draft' || row.rowStatus === 'changes_requested'));

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button type="button" aria-label="Close row details" className="absolute inset-0 ui-scrim cursor-default" onClick={onClose} tabIndex={-1} />
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="plan-row-panel-title" className="relative ui-drawer w-full max-w-lg h-full flex flex-col">
        <div className="flex items-start justify-between gap-3 p-5 border-b border-ui-line">
          <div className="min-w-0">
            <h2 id="plan-row-panel-title" className="text-base font-bold text-ui-ink truncate">{title}</h2>
            <p className="text-sm text-ui-muted">{row ? `${formatGridDate(row.postingDate)} · ${row.type}` : 'New row: not saved yet'}</p>
          </div>
          <button type="button" onClick={onClose} className="ui-icon-btn h-11 w-11" aria-label="Close row details">
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {actionError && <p role="alert" className="status-tint status-changes rounded-ui-control px-3 py-2 text-sm text-ui-ink">{actionError}</p>}
          {status && (
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-ui-text">Row status</span>
              <span className={`status-chip ${status.tone} text-[11px]`}>{status.label}</span>
              <EditedBadge counts={row?.editCounts} />
            </div>
          )}

          {row?.changeRequest && (
            <ChangeRequestBanner
              row={row}
              request={row.changeRequest}
              canApply={editable && row.rowStatus === 'changes_requested'}
              isBusy={isSaving}
              onApply={onApplySuggestion}
            />
          )}

          {row?.reviewFeedback && !row.changeRequest && (
            <section aria-labelledby="row-feedback-title" className="status-tint status-changes rounded-ui-card p-3">
              <h3 id="row-feedback-title" className="text-xs font-semibold text-ui-ink">Review feedback</h3>
              <p className="text-sm text-ui-text mt-1 whitespace-pre-wrap">{row.reviewFeedback}</p>
            </section>
          )}

          {reviewable && onReview && (
            <section aria-labelledby="row-review-title" className="glass-card rounded-ui-card p-3 space-y-3">
              <h3 id="row-review-title" className="text-sm font-semibold text-ui-ink">Review this row</h3>
              <button type="button" className="ui-btn ui-btn-primary h-11 w-full" disabled={isSaving} onClick={() => onReview('approve')}>
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                Approve row
              </button>
              <div className="space-y-1">
                <label htmlFor="row-changes" className="block text-xs font-semibold text-ui-text">What needs to change</label>
                <textarea
                  id="row-changes"
                  className="ui-input ui-textarea w-full min-h-[88px]"
                  value={changesComment}
                  aria-invalid={changesError ? true : undefined}
                  aria-describedby={changesError ? 'row-changes-error' : undefined}
                  onChange={(e) => {
                    setChangesComment(e.target.value);
                    setChangesError(null);
                  }}
                />
                {changesError && <p id="row-changes-error" className="text-xs text-ui-ink status-tint status-changes rounded-ui-control px-2 py-1">{changesError}</p>}
              </div>
              {row && (
                <details className="rounded-ui-card border border-ui-line p-3">
                  <summary className="cursor-pointer text-sm font-semibold text-ui-ink min-h-[44px] flex items-center">Suggest new values</summary>
                  <div className="pt-2">
                    <SuggestFields row={row} month={month} types={types} value={suggestions} onChange={setSuggestions} />
                  </div>
                </details>
              )}
              <button
                type="button"
                className="ui-btn ui-btn-secondary h-11 w-full"
                disabled={isSaving}
                onClick={() => {
                  if (!changesComment.trim()) {
                    setChangesError('Say what needs to change before sending the row back.');
                    return;
                  }
                  onReview('changes', changesComment.trim(), row ? cleanSuggestions(row, suggestions) : undefined);
                }}
              >
                <MessageSquare className="w-4 h-4" aria-hidden="true" />
                Request changes
              </button>
            </section>
          )}

          {pendingEdit && (
            <section aria-labelledby="pending-edit-title" className="glass-card rounded-ui-card p-3 space-y-3" data-testid="pending-edit">
              <div className="flex flex-wrap items-center gap-2">
                <h3 id="pending-edit-title" className="text-sm font-semibold text-ui-ink">{pendingEdit.kind === 'delete' ? 'Delete request' : 'Edit request'}</h3>
                {pendingEditBadge(row) && <span className={`status-chip ${pendingEditBadge(row)!.tone} text-[11px]`}>{pendingEditBadge(row)!.label}</span>}
              </div>
              <p className="text-xs text-ui-muted">
                {pendingEdit.requestedByName || 'The SM Manager'} asked{pendingEdit.requestedAt ? ` on ${formatGridDate(String(pendingEdit.requestedAt).slice(0, 10))}` : ''}. Nothing changes until it is approved.
              </p>
              <div>
                <p className="text-xs font-semibold text-ui-text">Reason</p>
                <p className="text-sm text-ui-ink whitespace-pre-wrap">{pendingEdit.reason}</p>
              </div>
              {pendingEdit.changes.length > 0 && (
                <ul className="space-y-1 text-sm text-ui-ink" aria-label="Requested changes">
                  {pendingEdit.changes.map((c) => (
                    <li key={c.key}>
                      <span className="font-semibold">{c.label}:</span> {c.from || '(empty)'} → {c.to || '(empty)'}
                    </li>
                  ))}
                </ul>
              )}
              {pendingEdit.status === 'changes_requested' && pendingEdit.comment && (
                <div className="status-tint status-changes rounded-ui-control p-2">
                  <p className="text-xs font-semibold text-ui-ink">Approver asked for changes</p>
                  <p className="text-sm text-ui-text whitespace-pre-wrap">{pendingEdit.comment}</p>
                  {editable && <p className="text-xs text-ui-muted mt-1">Change the fields below and send the edit again, or withdraw it.</p>}
                </div>
              )}
              {decidesEdit && (
                <div className="space-y-2">
                  <button type="button" className="ui-btn ui-btn-primary h-11 w-full" disabled={isSaving} onClick={() => onDecideEdit!('approve')}>
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    {pendingEdit.kind === 'delete' ? 'Approve delete' : 'Approve edit'}
                  </button>
                  <label htmlFor="edit-changes" className="block text-xs font-semibold text-ui-text">What should change in this request</label>
                  <textarea
                    id="edit-changes"
                    className="ui-input ui-textarea w-full min-h-[72px]"
                    value={editComment}
                    aria-invalid={editCommentError ? true : undefined}
                    aria-describedby={editCommentError ? 'edit-changes-error' : undefined}
                    onChange={(e) => {
                      setEditComment(e.target.value);
                      setEditCommentError(null);
                    }}
                  />
                  {editCommentError && <p id="edit-changes-error" className="text-xs text-ui-ink status-tint status-changes rounded-ui-control px-2 py-1">{editCommentError}</p>}
                  <button
                    type="button"
                    className="ui-btn ui-btn-secondary h-11 w-full"
                    disabled={isSaving}
                    onClick={() => {
                      if (!editComment.trim()) {
                        setEditCommentError('Say what should change before sending the request back.');
                        return;
                      }
                      onDecideEdit!('request_changes', editComment.trim());
                    }}
                  >
                    <MessageSquare className="w-4 h-4" aria-hidden="true" />
                    Request changes
                  </button>
                </div>
              )}
              {editable && onWithdrawEdit && pendingEdit.status !== 'applying' && (
                <button type="button" className="ui-btn ui-btn-secondary h-11" disabled={isSaving} onClick={onWithdrawEdit}>
                  Withdraw request
                </button>
              )}
            </section>
          )}

          {planId && row && row.rowStatus !== 'draft' && (
            <RowHistory planId={planId} row={row} refreshKey={`${row.rowStatus}:${row.changeRequest?.requestedAt || ''}:${row.postingDate}:${row.workflow || ''}`} />
          )}

          <fieldset className="space-y-3">
            <legend className="text-xs font-semibold text-ui-text">Plan</legend>
            {field('row-date', 'Posting date', (
              <input id="row-date" type="date" className="ui-input h-11 w-full" value={form.postingDate} readOnly={!editable} onChange={(e) => changePostingDate(e.target.value)} {...described('row-date', err('postingDate'))} />
            ), err('postingDate'))}
            {field('row-topic', 'Topic', (
              <input id="row-topic" className="ui-input h-11 w-full" value={form.topic} readOnly={!editable} onChange={(e) => set('topic', e.target.value)} {...described('row-topic', err('topic'))} />
            ), err('topic'))}
            {field('row-type', 'Type', (
              <select id="row-type" className="ui-select h-11 w-full" value={form.type} disabled={!editable || workStarted} onChange={(e) => changeTypeOrWorkflow(e.target.value, defaultWorkflowFor(e.target.value) ?? '')} {...described('row-type', err('type'))}>
                <option value="">Choose type</option>
                {form.type && !types.includes(form.type) && <option value={form.type}>{form.type}</option>}
                {types.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            ), err('type'))}
            {form.type !== 'Other' && workflowChoices.length > 0 &&
              field('row-workflow', 'Workflow', (
                <select id="row-workflow" className="ui-select h-11 w-full" value={form.workflow} disabled={!editable || workStarted} onChange={(e) => changeTypeOrWorkflow(form.type, e.target.value as RowWorkflow)} {...described('row-workflow', err('workflow'))}>
                  {workflowChoices.map((w) => <option key={w} value={w}>{ROW_WORKFLOW_LABELS[w]}</option>)}
                </select>
              ), err('workflow'))}
            {workStarted && (
              <p className="text-xs text-ui-muted" data-testid="workflow-locked">{WORKFLOW_LOCK_TEXT}.</p>
            )}
            {form.type === 'Other' && (
              <div className="space-y-1.5">
                <span className="block text-xs font-semibold text-ui-text">Custom workflow steps</span>
                <div className="flex flex-wrap gap-2">
                  {CUSTOM_OTHER_STAGES.map((st) => {
                    const checked = customStages.includes(st);
                    return (
                      <label key={st} className={`inline-flex items-center gap-1.5 rounded-ui-control border px-2.5 py-1.5 text-xs font-medium cursor-pointer ${checked ? 'border-ui-ink bg-ui-surface-alt text-ui-ink' : 'border-ui-line text-ui-muted'}`}>
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={!editable || workStarted}
                          onChange={() => toggleCustomStage(st)}
                          className="rounded border-ui-line text-ui-ink focus:ring-ui-ink"
                        />
                        {STAGE_LABEL[st]}
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
            {form.workflow === 'edit_only' &&
              field('row-source', 'Source video link (https link)', (
                <input id="row-source" type="url" className="ui-input h-11 w-full" value={form.sourceVideoLink} readOnly={!editable} placeholder="https://drive.google.com/..." onChange={(e) => set('sourceVideoLink', e.target.value)} {...described('row-source', err('sourceVideoLink'))} />
              ), err('sourceVideoLink'))}
            {field('row-brief', 'Brief', (
              <textarea id="row-brief" className="ui-input ui-textarea w-full min-h-[88px]" value={form.brief} readOnly={!editable} onChange={(e) => set('brief', e.target.value)} {...described('row-brief', err('brief'))} />
            ), err('brief'))}
          </fieldset>

          <fieldset className="space-y-2" aria-describedby={missing.length ? 'row-steps-attention' : undefined}>
            <legend className="flex items-center gap-2 text-xs font-semibold text-ui-text">
              Steps &amp; Deadlines
              {missing.length > 0 && <span className="status-chip status-changes text-[11px]">Needs attention</span>}
            </legend>
            <p className="text-xs text-ui-muted">Deadlines are worked out from the posting date. Change one to fix it (“Set by you”); “Use auto” puts it back.</p>
            {missing.length > 0 && (
              <p id="row-steps-attention" className="flex items-start gap-1 text-xs text-ui-ink status-tint status-changes rounded-ui-control px-2 py-1">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                Missing: {missing.join(', ')}.{!row ? ' Owners left on Auto are assigned when the row is saved.' : ''}
              </p>
            )}
            {!stagesNow.length && <p className="text-sm text-ui-muted">Choose a type and posting date to see the steps.</p>}
            {notNeeded.length > 0 && (
              <p className="text-xs text-ui-muted">Not needed with this workflow: {notNeeded.map((st) => STAGE_LABEL[st]).join(', ')}.</p>
            )}
            {steps.map((s) => {
              const ownerId = `row-owner-${s.stageKey}`;
              const dueId = `row-deadline-${s.stageKey}`;
              const locked = isStarted(s.stageKey);
              const stepErr = (showErrors || s.dueDateSource === 'manual' || s.ownerSource === 'manual' ? stepErrors[s.stageKey] : '') || err(OWNER_FIELD_BY_STAGE[s.stageKey]) || err(`deadline.${s.stageKey}`);
              const stepErrId = `row-step-${s.stageKey}-error`;
              const options = people.filter((p) => p.workPreferences.includes(s.stageKey) || p._id === s.ownerId);
              return (
                <div key={s.stageKey} className="rounded-ui-card glass-card p-3 space-y-2" data-testid={`row-step-${s.stageKey}`}>
                  <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ui-ink">
                    {STAGE_LABEL[s.stageKey]}
                    {locked && (
                      <span className="status-chip status-not-started text-[11px] font-medium" data-testid={`step-locked-${s.stageKey}`}>
                        {STARTED_LOCK_TEXT}
                      </span>
                    )}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {field(ownerId, `${STAGE_LABEL[s.stageKey]} owner`, (
                      <select id={ownerId} className="ui-select h-11 w-full" value={s.ownerId || ''} disabled={!editable || locked} onChange={(e) => changeOwner(s.stageKey, e.target.value)} aria-invalid={stepErr ? true : undefined} aria-describedby={stepErr ? stepErrId : undefined}>
                        <option value="">Auto-assign</option>
                        {options.map((p) => <option key={p._id} value={p._id}>{ownerOptionLabel(p.name, teamWorkload.get(String(p._id)))}</option>)}
                      </select>
                    ))}
                    {field(dueId, `${STAGE_LABEL[s.stageKey]} deadline`, (
                      <input id={dueId} type="date" className="ui-input h-11 w-full" value={s.dueDate} readOnly={!editable || locked} disabled={locked} onChange={(e) => setSteps((prev) => setStepDueDate(prev, s.stageKey, e.target.value))} aria-invalid={stepErr ? true : undefined} aria-describedby={stepErr ? stepErrId : undefined} />
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`status-chip text-[11px] ${s.ownerSource === 'manual' ? 'status-in-progress' : 'status-not-started'}`}>
                      Owner: {s.ownerSource === 'manual' ? 'Set by you' : 'Suggested'}
                    </span>
                    <span className={`status-chip text-[11px] ${s.dueDateSource === 'manual' ? 'status-in-progress' : 'status-not-started'}`}>
                      Deadline: {s.dueDateSource === 'manual' ? 'Set by you' : 'Auto'}
                    </span>
                    {editable && !locked && s.dueDateSource === 'manual' && (
                      <button type="button" className="ui-btn ui-btn-secondary h-11" onClick={() => resetDeadline(s.stageKey)}>
                        Use auto
                      </button>
                    )}
                  </div>
                  {stepErr && <p id={stepErrId} className="text-xs text-ui-ink status-tint status-changes rounded-ui-control px-2 py-1">{stepErr}</p>}
                  {!stepErr && !locked && validation.warnings[s.stageKey] && <p className="text-xs text-ui-muted">{validation.warnings[s.stageKey]}</p>}
                </div>
              );
            })}
          </fieldset>

          <fieldset className="space-y-3">
            <legend className="text-xs font-semibold text-ui-text">Details</legend>
            {field('row-content-link', 'Content link', (
              <input id="row-content-link" type="url" className="ui-input h-11 w-full" value={form.contentLink} readOnly={!editable} onChange={(e) => set('contentLink', e.target.value)} />
            ))}
            {field('row-remarks', 'Remarks', (
              <input id="row-remarks" className="ui-input h-11 w-full" value={form.remarks} readOnly={!editable} onChange={(e) => set('remarks', e.target.value)} />
            ), err('remarks'))}
            <div className="grid grid-cols-2 gap-3">
              {field('row-priority', 'Priority', (
                <select id="row-priority" className="ui-select h-11 w-full" value={form.priority} disabled={!editable} onChange={(e) => set('priority', normalizePriority(e.target.value))}>
                  {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              ), err('priority'))}
              {field('row-program', 'Program or event', (
                <input id="row-program" className="ui-input h-11 w-full" value={form.programOrEvent} readOnly={!editable} onChange={(e) => set('programOrEvent', e.target.value)} />
              ))}
            </div>
            {field('row-ref', 'Reference link', (
              <input id="row-ref" type="url" className="ui-input h-11 w-full" value={form.referenceLink} readOnly={!editable} onChange={(e) => set('referenceLink', e.target.value)} />
            ))}
          </fieldset>
        </div>

        {editingApproved && (
          <div className="mx-5 mb-0 mt-2 space-y-2 rounded-ui-card border border-ui-line bg-ui-canvas p-3" data-testid="approved-edit-note">
            <p className="text-xs text-ui-text">
              This post is approved. Your changes go to the approver as an edit request; the post and its steps stay as they are until it is approved. Started steps keep their owner and deadline, and the type or workflow can change only before any step starts.
            </p>
            <label htmlFor="edit-reason" className="block text-xs font-semibold text-ui-text">Reason for the change</label>
            <textarea
              id="edit-reason"
              className="ui-input ui-textarea w-full min-h-[64px]"
              value={reason}
              aria-invalid={reasonError ? true : undefined}
              aria-describedby={reasonError ? 'edit-reason-error' : undefined}
              onChange={(e) => {
                setReason(e.target.value);
                setReasonError(null);
              }}
            />
            {reasonError && <p id="edit-reason-error" className="text-xs text-ui-ink status-tint status-changes rounded-ui-control px-2 py-1">{reasonError}</p>}
          </div>
        )}
        {/* A read-only row can still be deleted until any of its steps has started. */}
        {!editable && canDelete && (
          <div className="flex flex-wrap items-center gap-2 p-5 border-t border-ui-line">
            <button type="button" onClick={onDelete} className="ui-btn ui-btn-secondary h-11 mr-auto" disabled={isSaving}>
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              Delete row
            </button>
            <button type="button" onClick={onClose} className="ui-btn ui-btn-secondary h-11">Close</button>
          </div>
        )}
        {!editable && !canDelete && deleteBlocked && (
          <div className="flex flex-wrap items-center gap-2 p-5 border-t border-ui-line">
            <button type="button" className="ui-btn ui-btn-secondary h-11" disabled aria-describedby="row-delete-blocked" data-testid="row-delete-blocked-button">
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              Delete row
            </button>
            <span id="row-delete-blocked" className="text-xs text-ui-muted mr-auto" data-testid="row-delete-blocked">{DELETE_BLOCKED_TEXT}</span>
            <button type="button" onClick={onClose} className="ui-btn ui-btn-secondary h-11">Close</button>
          </div>
        )}
        {editable && (
          <div className="flex flex-wrap items-center gap-2 p-5 border-t border-ui-line">
            {row && canDelete && (
              <button type="button" onClick={onDelete} className="ui-btn ui-btn-secondary h-11 mr-auto" disabled={isSaving}>
                <Trash2 className="w-4 h-4" aria-hidden="true" />
                Delete row
              </button>
            )}
            {row && !canDelete && deleteBlocked && (
              <span className="mr-auto flex flex-wrap items-center gap-2 min-w-0">
                <button type="button" className="ui-btn ui-btn-secondary h-11" disabled aria-describedby="row-delete-blocked" data-testid="row-delete-blocked-button">
                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                  Delete row
                </button>
                <span id="row-delete-blocked" className="text-xs text-ui-muted" data-testid="row-delete-blocked">{DELETE_BLOCKED_TEXT}</span>
              </span>
            )}
            {canSubmitRow && (
              <button type="button" onClick={onSubmitRow} className="ui-btn ui-btn-secondary h-11" disabled={isSaving}>
                <Send className="w-4 h-4" aria-hidden="true" />
                {row?.rowStatus === 'changes_requested' ? 'Resubmit row' : 'Submit row'}
              </button>
            )}
            <button type="button" onClick={onClose} className="ui-btn ui-btn-secondary h-11">Cancel</button>
            <button type="button" onClick={save} className="ui-btn ui-btn-primary h-11" disabled={isSaving}>
              {isSaving ? 'Saving…' : editingApproved ? 'Send edit for approval' : 'Save row'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
