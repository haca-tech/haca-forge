import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, FilePenLine, MoveRight, Trash2 } from 'lucide-react';
import { formatShortDate, formatShortDateTime } from '@mmp/shared';
import { apiFetch, ApiError } from '../../lib/api';
import { toast } from '../../lib/uiFeedback';
import { PLAN_REQUESTS_CHANGED } from '../../lib/planRequests';

/** Pending edit, delete and move requests on plans, as GET /api/review-hub/requests gives them. */
export interface PlanRequestItem {
  id: string;
  type: 'edit' | 'delete' | 'move';
  plan: { _id: string; code: string; title: string; kind: string; periodStart?: string };
  calendar: string;
  calendarName: string;
  toCalendar: string | null;
  toCalendarName: string | null;
  row: { _id: string; topic: string; postingDate?: string; contentType?: string } | null;
  requestedBy: { _id: string | null; name: string };
  requestedAt: string | null;
  reason: string;
  changes: Array<{ key: string; label: string; from: string; to: string }>;
  requestVersion: number;
  canDecide: boolean;
}


const TYPE_LABEL: Record<PlanRequestItem['type'], string> = { edit: 'Edit request', delete: 'Delete request', move: 'Move request' };
const TYPE_ICON = { edit: FilePenLine, delete: Trash2, move: MoveRight };
const APPROVE_LABEL: Record<PlanRequestItem['type'], string> = { edit: 'Approve edit', delete: 'Approve delete', move: 'Approve move' };

const decisionUrl = (r: PlanRequestItem) =>
  r.type === 'move'
    ? `/api/calendar-plans/${r.plan._id}/move-request/decision`
    : `/api/calendar-plans/${r.plan._id}/rows/${r.row?._id}/edit-request/decision`;

/**
 * Review Hub "Requests": every pending edit, delete and move request on plans the viewer decides
 * (monthly and individual), oldest first. Approve or request changes (comment required) through the
 * calendar-plans decision routes, on the version shown. Read-only viewers see the list without actions.
 */
export const PlanRequestsSection: React.FC<{ focusId?: string }> = ({ focusId = '' }) => {
  const [items, setItems] = useState<PlanRequestItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [commentFor, setCommentFor] = useState<string | null>(null);
  const [comments, setComments] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const focused = useRef(false);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{ data: { items: PlanRequestItem[] } }>('/api/review-hub/requests');
      setItems((res.data?.items || []).filter((r) => r && r.plan));
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Could not load the requests.');
      setItems([]);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Deep link (?request=row-<id> / move-<id>): bring that request into view once.
  useEffect(() => {
    if (!focusId || !items || focused.current) return;
    if (!items.some((r) => r.id === focusId)) return;
    focused.current = true;
    const el = document.getElementById(`request-${focusId}`);
    el?.scrollIntoView?.({ block: 'center' });
    el?.focus?.();
  }, [focusId, items]);

  const decide = async (r: PlanRequestItem, action: 'approve' | 'request_changes') => {
    const comment = (comments[r.id] || '').trim();
    if (action === 'request_changes' && !comment) {
      setNotes((n) => ({ ...n, [r.id]: 'Say what should change in this request.' }));
      return;
    }
    setBusy(r.id);
    setNotes((n) => ({ ...n, [r.id]: '' }));
    try {
      await apiFetch(decisionUrl(r), {
        method: 'POST',
        body: JSON.stringify({ action, requestVersion: r.requestVersion, ...(action === 'request_changes' ? { comment } : {}) }),
      });
      toast.success(action === 'approve' ? `${TYPE_LABEL[r.type]} approved.` : 'Changes requested. The SM Manager was told.');
      setCommentFor(null);
      setComments((c) => ({ ...c, [r.id]: '' }));
      await load();
      window.dispatchEvent(new Event(PLAN_REQUESTS_CHANGED));
    } catch (err: any) {
      if (err instanceof ApiError && err.code === 'EDIT_REQUEST_CHANGED') {
        await load();
        setCommentFor(null);
        setNotes((n) => ({ ...n, [r.id]: 'This request was updated, review it again.' }));
      } else {
        setNotes((n) => ({ ...n, [r.id]: err?.message || 'Could not save the decision.' }));
        if (err instanceof ApiError && err.code === 'EDIT_REQUEST_NOT_PENDING') {
          await load();
          window.dispatchEvent(new Event(PLAN_REQUESTS_CHANGED));
        }
      }
    } finally {
      setBusy(null);
    }
  };

  const count = items?.length ?? 0;
  return (
    <section aria-labelledby="hub-requests-title" className="glass-card p-3 sm:p-4 space-y-3 min-w-0">
      <h2 id="hub-requests-title" className="text-sm font-bold text-ui-ink">
        Requests <span className="tabular-nums" data-testid="requests-count">({count})</span>
      </h2>
      {error && <p role="alert" className="p-3 status-tint status-changes rounded-xl text-xs font-semibold">{error}</p>}
      {items === null ? (
        <p className="text-sm text-ui-muted" role="status">Loading requests…</p>
      ) : count === 0 ? (
        <p className="text-sm text-ui-muted">No requests waiting</p>
      ) : (
        <ul className="space-y-2.5" aria-label="Requests">
          {items.map((r) => {
            const Icon = TYPE_ICON[r.type];
            const isFocus = r.id === focusId;
            const note = notes[r.id];
            return (
              <li
                key={r.id}
                id={`request-${r.id}`}
                tabIndex={-1}
                data-testid={`request-${r.id}`}
                className={`rounded-xl border bg-white/70 p-3 sm:p-4 space-y-2 min-w-0 break-words ${isFocus ? 'border-ui-ink ring-2 ring-ui-ink/30' : 'border-ui-line'}`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`status-chip ${r.type === 'delete' ? 'status-changes' : 'status-waiting'} text-[11px] font-semibold px-2 py-0.5 inline-flex items-center gap-1`}>
                    <Icon className="w-3.5 h-3.5" aria-hidden="true" /> {TYPE_LABEL[r.type]}
                  </span>
                  <span className="font-mono text-xs font-semibold text-ui-ink bg-white px-2 py-0.5 rounded">{r.plan.code}</span>
                  <span className="text-sm font-semibold text-ui-ink min-w-0">{r.plan.title}</span>
                  <span className="text-xs text-ui-muted">
                    {r.calendarName} · {r.plan.kind === 'individual' ? 'Individual plan' : 'Monthly plan'}
                  </span>
                </div>
                {r.row && (
                  <p className="text-sm text-ui-text">
                    <span className="font-semibold">{r.row.topic}</span>
                    {r.row.postingDate && <span className="text-ui-muted"> · posting {formatShortDate(r.row.postingDate)}</span>}
                  </p>
                )}
                {r.type === 'move' && (
                  <p className="text-sm text-ui-text">
                    Move to <span className="font-semibold">{r.toCalendarName || r.toCalendar}</span>
                  </p>
                )}
                <p className="text-xs text-ui-muted">
                  Requested by {r.requestedBy.name}
                  {r.requestedAt && <> · {formatShortDateTime(r.requestedAt)}</>}
                </p>
                {r.reason && (
                  <p className="text-sm text-ui-text">
                    <span className="text-ui-muted">Reason: </span>
                    {r.reason}
                  </p>
                )}
                {r.type === 'edit' && r.changes.length > 0 && (
                  <ul className="text-xs text-ui-text space-y-1" aria-label="Changes">
                    {r.changes.map((c) => (
                      <li key={c.key} className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold">{c.label}:</span>
                        <span className="text-ui-muted line-through">{c.from || 'none'}</span>
                        <ArrowRight className="w-3 h-3 text-ui-muted" aria-label="to" />
                        <span>{c.to || 'none'}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {note && (
                  <p role="alert" className="p-2 status-tint status-changes rounded-lg text-xs font-semibold">{note}</p>
                )}
                {r.canDecide && (
                  <div className="space-y-2">
                    {commentFor === r.id && (
                      <div>
                        <label htmlFor={`request-comment-${r.id}`} className="block text-[12px] font-medium text-ui-muted mb-1">What should change?</label>
                        <textarea
                          id={`request-comment-${r.id}`}
                          className="ui-input w-full min-h-[72px] py-2"
                          value={comments[r.id] || ''}
                          onChange={(e) => setComments((c) => ({ ...c, [r.id]: e.target.value }))}
                        />
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className="ui-btn ui-btn-primary h-11" disabled={busy === r.id} onClick={() => decide(r, 'approve')}>
                        {APPROVE_LABEL[r.type]}
                      </button>
                      {commentFor === r.id ? (
                        <>
                          <button type="button" className="ui-btn h-11" disabled={busy === r.id} onClick={() => decide(r, 'request_changes')}>
                            Send request for changes
                          </button>
                          <button type="button" className="ui-btn h-11" disabled={busy === r.id} onClick={() => setCommentFor(null)}>
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button type="button" className="ui-btn h-11" disabled={busy === r.id} onClick={() => setCommentFor(r.id)}>
                          Request changes
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
