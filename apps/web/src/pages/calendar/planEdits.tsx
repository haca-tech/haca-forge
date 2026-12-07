import React, { useEffect, useMemo, useRef, useState } from 'react';
import { History, X } from 'lucide-react';
import {
  PLAN_EDIT_OUTCOME_LABELS,
  PLAN_EDIT_TYPE_LABELS,
  editedBadgeLabel,
  formatShortDateTime,
  monthEditSummaryText,
  type PlanEditCounts,
  type PlanEditOutcome,
  type PlanEditRequest,
  type PlanEditTotals,
  type PlanEditType,
} from '@mmp/shared';
import { apiFetch } from '../../lib/api';
import { useDialogFocus } from '../../lib/useDialogFocus';

/**
 * Edit history of approved plan rows (display only), the same in the plan grid and the Plans tab
 * and for monthly and individual plans: the "Edited N×" badge, the plan's Edit history list and
 * the month's counts. The figures come from the API (GET .../edit-history, .../edit-summary),
 * which counts them with the shared helper; nothing is worked out again here.
 */

/** A started step in an approved row's edit form. */
export const STARTED_LOCK_TEXT = 'Started — can’t change';
/** Why an approved row with started work has no delete. */
export const DELETE_BLOCKED_TEXT = 'Work has started — can’t delete';
/** Type and workflow of a row with started work. */
export const WORKFLOW_LOCK_TEXT = 'Work has started — the type and workflow can’t change';

const OUTCOME_TONE: Record<PlanEditOutcome, string> = {
  approved: 'status-approved',
  sent_back: 'status-changes',
  withdrawn: 'status-not-started',
  pending: 'status-waiting',
};

/** "Edited 2×": a row's approved edits. Nothing when it has none. A button when `onClick` is given. */
export const EditedBadge: React.FC<{ counts?: Pick<PlanEditCounts, 'editsApproved'> | null; topic?: string; onClick?: () => void; className?: string }> = ({
  counts,
  topic,
  onClick,
  className = '',
}) => {
  const label = editedBadgeLabel(counts);
  if (!label) return null;
  const n = counts?.editsApproved || 0;
  const cls = `status-chip status-not-started text-[11px] whitespace-nowrap ${className}`;
  if (!onClick) {
    return (
      <span className={cls} data-testid="edited-badge">
        {label}
      </span>
    );
  }
  return (
    <button
      type="button"
      className={`${cls} hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-ui-ink`}
      onClick={onClick}
      aria-label={`${label}${topic ? `: ${topic}` : ''}. ${n === 1 ? '1 approved edit' : `${n} approved edits`}. Open the row history.`}
      title="Open the row history"
      data-testid="edited-badge"
    >
      {label}
    </button>
  );
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A plan's totals in one line. */
export function planEditTotalsText(t: PlanEditTotals): string {
  return [
    `${plural(t.editsApproved, 'edit')} approved`,
    `${t.editsSentBack} sent back`,
    `${t.editsWithdrawn} withdrawn`,
    `${t.pending} pending`,
    plural(t.deletesRequested, 'delete request'),
    `${plural(t.rowsEdited, 'row')} edited`,
  ].join(' · ');
}

function outcomeLine(r: PlanEditRequest): string {
  const at = r.decidedAt ? formatShortDateTime(r.decidedAt) : '';
  if (r.outcome === 'approved') return `Approved by ${r.decidedBy || 'the approver'}${at ? ` on ${at}` : ''}`;
  if (r.outcome === 'sent_back') {
    return `Sent back by ${r.decidedBy || 'the approver'}${at ? ` on ${at}` : ''}${r.withdrawnAt ? `, then withdrawn on ${formatShortDateTime(r.withdrawnAt)}` : ''}`;
  }
  if (r.outcome === 'withdrawn') return `Withdrawn by ${r.decidedBy || 'the SM Manager'}${at ? ` on ${at}` : ''}`;
  return 'Waiting for the approver';
}

/** One request: when, which row, what kind, who asked and why, before → after, and the outcome. */
export const PlanEditRequestCard: React.FC<{ request: PlanEditRequest; showTopic?: boolean }> = ({ request: r, showTopic = true }) => (
  <li className="rounded-xl border border-ui-line p-3 min-w-0 space-y-1.5" data-testid="edit-history-item" data-outcome={r.outcome} data-type={r.type}>
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="text-xs font-semibold text-ui-ink" data-testid="edit-history-date">
        {formatShortDateTime(r.requestedAt)}
      </span>
      <span className="status-chip status-not-started text-[11px]" data-testid="edit-history-type">
        {PLAN_EDIT_TYPE_LABELS[r.type]}
      </span>
      <span className={`status-chip ${OUTCOME_TONE[r.outcome]} text-[11px]`} data-testid="edit-history-outcome">
        {PLAN_EDIT_OUTCOME_LABELS[r.outcome]}
      </span>
    </div>
    {showTopic && (
      <p className="text-sm font-semibold text-ui-ink break-words" data-testid="edit-history-topic">
        {r.topic || 'Untitled'}
      </p>
    )}
    <p className="text-xs text-ui-muted break-words">Requested by {r.requestedBy || 'the SM Manager'}</p>
    {r.reason && (
      <p className="text-sm text-ui-text break-words whitespace-pre-wrap" data-testid="edit-history-reason">
        <span className="font-semibold text-ui-ink">Reason:</span> {r.reason}
      </p>
    )}
    {r.type !== 'delete' && r.changes.length > 0 && (
      <ul className="text-sm text-ui-text space-y-0.5" aria-label="Before and after" data-testid="edit-history-changes">
        {r.changes.map((c) => (
          <li key={c.key} className="break-words">
            <span className="font-semibold text-ui-ink">{c.label}:</span> {c.from || '(empty)'} → {c.to || '(empty)'}
          </li>
        ))}
      </ul>
    )}
    <p className="text-xs text-ui-text break-words" data-testid="edit-history-decision">
      {outcomeLine(r)}
    </p>
    {r.outcome === 'sent_back' && r.comment && (
      <p className="text-sm text-ui-text break-words whitespace-pre-wrap status-tint status-changes rounded-ui-control px-2 py-1" data-testid="edit-history-comment">
        “{r.comment}”
      </p>
    )}
  </li>
);

type EditHistoryData = { totals: PlanEditTotals; requests: PlanEditRequest[] };

function useEditHistory(planId: string | undefined, refreshKey?: string) {
  const [data, setData] = useState<EditHistoryData | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!planId) return undefined;
    let alive = true;
    setFailed(false);
    apiFetch<{ data: EditHistoryData }>(`/api/calendar-plans/${planId}/edit-history`)
      .then((res) => alive && setData(res?.data && Array.isArray(res.data.requests) ? res.data : { totals: null as unknown as PlanEditTotals, requests: [] }))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [planId, refreshKey]);
  return { data, failed };
}

const OUTCOMES: PlanEditOutcome[] = ['approved', 'sent_back', 'withdrawn', 'pending'];
const TYPES: PlanEditType[] = ['edit', 'delete', 'move'];

/**
 * The plan view's "Edit history": every edit, delete and move request of the plan, newest first,
 * with filters by outcome and type. Read-only for everyone.
 */
export const PlanEditHistory: React.FC<{ planId: string; refreshKey?: string }> = ({ planId, refreshKey }) => {
  const { data, failed } = useEditHistory(planId, refreshKey);
  const [outcome, setOutcome] = useState<PlanEditOutcome | ''>('');
  const [type, setType] = useState<PlanEditType | ''>('');
  const shown = useMemo(() => (data?.requests || []).filter((r) => (!outcome || r.outcome === outcome) && (!type || r.type === type)), [data, outcome, type]);
  return (
    <section aria-labelledby="plan-edit-history-title" className="glass-panel rounded-ui-panel p-5 sm:p-6 min-w-0 space-y-3" data-testid="plan-edit-history">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h3 id="plan-edit-history-title" className="flex items-center gap-1.5 text-sm font-bold text-ui-ink">
            <History className="w-4 h-4" aria-hidden="true" />
            Edit history
          </h3>
          <p className="text-xs text-ui-muted mt-0.5">Changes asked on approved rows of this plan, and what the approver decided.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="flex flex-col gap-1">
            <label htmlFor="edit-history-outcome" className="text-xs text-ui-text font-medium">
              Outcome
            </label>
            <select id="edit-history-outcome" className="ui-select h-11 min-w-[140px]" value={outcome} onChange={(e) => setOutcome(e.target.value as PlanEditOutcome | '')}>
              <option value="">All outcomes</option>
              {OUTCOMES.map((o) => (
                <option key={o} value={o}>
                  {PLAN_EDIT_OUTCOME_LABELS[o]}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="edit-history-type" className="text-xs text-ui-text font-medium">
              Type
            </label>
            <select id="edit-history-type" className="ui-select h-11 min-w-[120px]" value={type} onChange={(e) => setType(e.target.value as PlanEditType | '')}>
              <option value="">All types</option>
              {TYPES.map((t) => (
                <option key={t} value={t}>
                  {PLAN_EDIT_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>
      {failed ? (
        <p role="alert" className="text-sm text-ui-ink status-tint status-changes rounded-ui-control px-3 py-2">
          The edit history could not be loaded. Reload to try again.
        </p>
      ) : !data ? (
        <p className="text-sm text-ui-muted">Loading the edit history…</p>
      ) : (
        <>
          {data.totals && (
            <p className="text-xs text-ui-text break-words" data-testid="plan-edit-totals">
              {planEditTotalsText(data.totals)}
            </p>
          )}
          {data.requests.length === 0 ? (
            <p className="text-sm text-ui-muted" data-testid="edit-history-empty">
              No edit or delete requests on this plan yet.
            </p>
          ) : shown.length === 0 ? (
            <p className="text-sm text-ui-muted" data-testid="edit-history-empty">
              No requests match these filters.
            </p>
          ) : (
            <ol className="space-y-2" aria-label="Edit, delete and move requests, newest first">
              {shown.map((r) => (
                <PlanEditRequestCard key={r.id} request={r} />
              ))}
            </ol>
          )}
        </>
      )}
    </section>
  );
};

/** One row's requests, opened from its "Edited N×" badge in the Plans tab. */
export const RowEditHistoryDialog: React.FC<{ planId: string; rowId: string; topic: string; onClose: () => void }> = ({ planId, rowId, topic, onClose }) => {
  const ref = useRef<HTMLDivElement>(null);
  useDialogFocus(ref, true, onClose);
  const { data, failed } = useEditHistory(planId);
  const rows = (data?.requests || []).filter((r) => r.rowId === rowId);
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 ui-scrim">
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="row-edit-history-title" className="glass-modal w-full max-w-lg max-h-[85vh] flex flex-col" data-testid="row-edit-history">
        <div className="flex items-start justify-between gap-3 p-5 border-b border-ui-line">
          <div className="min-w-0">
            <h2 id="row-edit-history-title" className="text-base font-bold text-ui-ink">
              Row history
            </h2>
            <p className="text-sm text-ui-muted break-words">{topic}</p>
          </div>
          <button type="button" onClick={onClose} className="ui-icon-btn h-11 w-11 shrink-0" aria-label="Close row history">
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto">
          {failed ? (
            <p role="alert" className="text-sm text-ui-ink status-tint status-changes rounded-ui-control px-3 py-2">
              The row history could not be loaded. Reload to try again.
            </p>
          ) : !data ? (
            <p className="text-sm text-ui-muted">Loading…</p>
          ) : rows.length === 0 ? (
            <p className="text-sm text-ui-muted">No edit or delete requests on this row.</p>
          ) : (
            <ol className="space-y-2" aria-label="Requests on this row, newest first">
              {rows.map((r) => (
                <PlanEditRequestCard key={r.id} request={r} showTopic={false} />
              ))}
            </ol>
          )}
        </div>
      </div>
    </div>
  );
};

/** Plans tab header: "This month: N edits approved · N sent back · N pending" for one calendar. */
export const MonthEditSummary: React.FC<{ calendar: string; month: string; refreshKey?: string; className?: string }> = ({ calendar, month, refreshKey, className = '' }) => {
  const [counts, setCounts] = useState<PlanEditCounts | null>(null);
  useEffect(() => {
    let alive = true;
    apiFetch<{ data: PlanEditCounts }>(`/api/calendar-plans/edit-summary?calendar=${encodeURIComponent(calendar)}&month=${encodeURIComponent(month)}`)
      .then((res) => alive && setCounts(res?.data && typeof res.data.editsApproved === 'number' ? res.data : null))
      .catch(() => alive && setCounts(null));
    return () => {
      alive = false;
    };
  }, [calendar, month, refreshKey]);
  if (!counts) return null;
  return (
    <p className={`text-xs text-ui-text ${className}`} data-testid="month-edit-summary">
      {monthEditSummaryText(counts)}
    </p>
  );
};
