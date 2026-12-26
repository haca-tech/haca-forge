import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CalendarRange, CheckCircle2, ChevronLeft, ChevronRight, History, MessageSquare, X } from 'lucide-react';
import { ROW_WORKFLOW_LABELS, deliverableTypeLabel, formatGridDate, formatShortDateTime } from '@mmp/shared';
import { ApiError, apiFetch } from '../../../lib/api';
import { PLAN_REQUESTS_CHANGED } from '../../../lib/planRequests';
import { STAGE_LABEL } from '../plan-grid/columns';
import type { GridRow, PendingEditChange } from '../plan-grid/types';

/**
 * H3 review mode for one plan (monthly plans in the plan grid, individual plans in the Plans tab):
 * a banner with the items to decide and Prev / Next, the plan's rows with the pending ones marked,
 * and one panel for the selected item (right side on desktop, a bottom sheet on a phone). Data:
 * GET /api/calendar-plans/:id/review. Decisions use the existing routes: plan review (new rows),
 * edit-request decision (edit and delete), move-request decision; each sends the request version
 * it showed. "Can decide" comes from the server (the same check those routes run).
 */

export type ReviewKind = 'new' | 'edit' | 'delete' | 'move';

export interface ReviewItem {
  key: string;
  kind: ReviewKind;
  rowId: string | null;
  title: string;
  requestedBy: string | null;
  requestedAt: string | null;
  reason: string;
  version: number | null;
  changes: PendingEditChange[];
  move: { from: { calendar: string; name: string }; to: { calendar: string; name: string } } | null;
  canDecide: boolean;
  blockedReason: string | null;
}

export interface ReviewStep {
  stage: keyof typeof STAGE_LABEL;
  owner: string;
  deadline: string;
  status: string;
  state: string;
}

export type ReviewRow = GridRow & { steps: ReviewStep[] };

export interface PlanReviewData {
  plan: { id: string; code: string; title: string; kind: string; calendar: string; calendarName: string; month: string; status: string; requester: string | null; link: string };
  viewer: { readOnly: boolean; deciderRole: string; canDecideAny: boolean };
  items: ReviewItem[];
  rows: ReviewRow[];
  hubLink: string;
}

interface Props {
  planId: string;
  /** The selected item or row ("move" or a row id) from the URL; '' for none. */
  reviewKey: string;
  /** Select an item or row (the host puts it in the URL as review=). */
  onSelect: (key: string) => void;
  /** Leave review mode (the host drops review= and shows its normal view). */
  onExit: () => void;
  exitLabel: string;
}

export const BADGE: Record<ReviewKind, string> = { new: 'New', edit: 'Edit waiting', delete: 'Delete waiting', move: 'Move waiting' };
const KIND_TITLE: Record<ReviewKind, string> = { new: 'New row', edit: 'Edit request', delete: 'Delete request', move: 'Move request' };
const ROW_STATUS: Record<GridRow['rowStatus'], { tone: string; label: string }> = {
  draft: { tone: 'status-not-started', label: 'Draft' },
  submitted: { tone: 'status-waiting', label: 'Waiting for approval' },
  changes_requested: { tone: 'status-changes', label: 'Sent back' },
  approved: { tone: 'status-approved', label: 'Approved' },
};
const HISTORY_WORDS: Record<string, string> = {
  submitted: 'Submitted',
  resubmitted: 'Submitted again',
  approved: 'Approved',
  changes_requested: 'Changes requested',
  edited_after_approval: 'Edited after approval',
  edit_requested: 'Edit requested',
  edit_approved: 'Edit request approved',
  edit_changes_requested: 'Changes requested on the edit request',
  edit_withdrawn: 'Edit request withdrawn',
  suggestion_applied: 'Suggestion applied',
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const pendingDecisionHint = 'This request was updated, review it again.';

/** Row facts shown in the panel: posting date, type, workflow, brief and each step. */
const RowFacts: React.FC<{ row: ReviewRow; withStates?: boolean }> = ({ row, withStates }) => {
  const workflow = row.workflow ? ROW_WORKFLOW_LABELS[row.workflow as keyof typeof ROW_WORKFLOW_LABELS] : '';
  return (
    <div className="space-y-2 text-[13px]">
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
        <dt className="text-ui-muted">Posting date</dt>
        <dd className="text-ui-ink">{formatGridDate(row.postingDate) || 'No date'}</dd>
        <dt className="text-ui-muted">Type</dt>
        <dd className="text-ui-ink">{deliverableTypeLabel(row.type)}</dd>
        {workflow && (
          <>
            <dt className="text-ui-muted">Workflow</dt>
            <dd className="text-ui-ink">{workflow}</dd>
          </>
        )}
        <dt className="text-ui-muted">Details</dt>
        <dd className="text-ui-ink break-words">{row.brief || 'No brief.'}</dd>
      </dl>
      {row.steps.length > 0 && (
        <ul className="space-y-1" aria-label="Steps" data-testid="row-steps">
          {row.steps.map((s) => (
            <li key={s.stage} className="rounded-ui-control bg-white/70 px-2.5 py-1.5">
              <span className="font-semibold text-ui-ink">{STAGE_LABEL[s.stage] || s.stage}</span>
              <span className="text-ui-muted">
                {' · '}
                {s.owner || 'No owner yet'}
                {s.deadline ? ` · due ${formatGridDate(s.deadline)}` : ''}
                {withStates ? ` · ${s.state}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

/** The row's history, loaded when opened. */
const RowHistory: React.FC<{ planId: string; rowId: string }> = ({ planId, rowId }) => {
  const [open, setOpen] = useState(false);
  const [events, setEvents] = useState<Array<{ action: string; at: string; by: { name: string } | null; message?: string; reason?: string }> | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setOpen(false);
    setEvents(null);
    setFailed(false);
  }, [rowId]);
  useEffect(() => {
    if (!open || events) return;
    let alive = true;
    apiFetch<{ data: typeof events }>(`/api/calendar-plans/${planId}/rows/${rowId}/history`)
      .then((res) => alive && setEvents(res.data || []))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [open, events, planId, rowId]);
  return (
    <div className="border-t border-ui-line pt-2">
      <button type="button" className="ui-btn h-11 px-2 text-ui-muted hover:text-ui-ink" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <History className="h-4 w-4" aria-hidden="true" />
        Row history
      </button>
      {open && (
        <div className="pb-1 text-xs" data-testid="row-history">
          {failed ? (
            <p className="text-ui-muted">Could not load the history.</p>
          ) : !events ? (
            <p className="text-ui-muted">Loading…</p>
          ) : events.length === 0 ? (
            <p className="text-ui-muted">No history yet.</p>
          ) : (
            <ol className="space-y-1.5">
              {events.map((e, i) => (
                <li key={i}>
                  <span className="font-semibold text-ui-ink">{HISTORY_WORDS[e.action] || e.action.replace(/_/g, ' ')}</span>
                  <span className="text-ui-muted">
                    {e.by?.name ? ` · ${e.by.name}` : ''} · {formatShortDateTime(e.at)}
                  </span>
                  {(e.message || e.reason) && <p className="text-ui-text">{e.message || e.reason}</p>}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  );
};

export const PlanReviewMode: React.FC<Props> = ({ planId, reviewKey, onSelect, onExit, exitLabel }) => {
  const [data, setData] = useState<PlanReviewData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'warn' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [allDone, setAllDone] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(Boolean(reviewKey));
  const [comment, setComment] = useState('');
  const [commentError, setCommentError] = useState<string | null>(null);
  // New rows: the ones ticked to decide together, and a comment per row (needed to send one back).
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [rowComments, setRowComments] = useState<Record<string, string>>({});
  const rowRefs = useRef<Record<string, HTMLElement | null>>({});

  const load = useCallback(async () => {
    const res = await apiFetch<{ data: PlanReviewData }>(`/api/calendar-plans/${planId}/review`);
    setData(res.data);
    setLoadError(null);
    return res.data;
  }, [planId]);

  useEffect(() => {
    load().catch((err) => setLoadError(err instanceof Error ? err.message : 'Could not load the plan.'));
  }, [load]);

  const queue = useMemo(() => (data ? (data.viewer.canDecideAny ? data.items.filter((i) => i.canDecide) : data.items) : []), [data]);
  const item = data?.items.find((i) => i.key === reviewKey) || null;
  const row = data?.rows.find((r) => r.rowId === (item?.rowId || reviewKey)) || null;
  const itemOfRow = (rowId: string) => data?.items.find((i) => i.rowId === rowId) || null;
  const pos = queue.findIndex((i) => i.key === reviewKey);
  const newRows = useMemo(() => (data ? data.items.filter((i) => i.kind === 'new' && i.canDecide) : []), [data]);

  // No item chosen (or an unknown one): open the first in the queue.
  useEffect(() => {
    if (!data || allDone) return;
    const known = data.items.some((i) => i.key === reviewKey) || data.rows.some((r) => r.rowId === reviewKey);
    if ((!reviewKey || !known) && queue[0]) onSelect(queue[0].key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, reviewKey]);

  // A new selection: clear the form, tick that row (new rows), bring it into view.
  useEffect(() => {
    setComment('');
    setCommentError(null);
    setPicked(item?.kind === 'new' && item.canDecide ? new Set([item.key]) : new Set());
    const el = rowRefs.current[reviewKey];
    el?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewKey, item?.kind]);

  const select = (key: string) => {
    setAllDone(false);
    setSheetOpen(true);
    onSelect(key);
  };
  const step = (dir: 1 | -1) => {
    if (!queue.length) return;
    const next = pos < 0 ? queue[0] : queue[pos + dir];
    if (next) select(next.key);
  };

  /** Runs one decision, then reloads and moves on to the next item (or "All done"). */
  const decide = async (send: () => Promise<unknown>, success: string) => {
    if (!data) return;
    setBusy(true);
    setNotice(null);
    const order = queue.map((i) => i.key);
    const at = order.indexOf(reviewKey);
    try {
      await send();
      window.dispatchEvent(new Event(PLAN_REQUESTS_CHANGED));
      const fresh = await load();
      const left = new Set((fresh.viewer.canDecideAny ? fresh.items.filter((i) => i.canDecide) : []).map((i) => i.key));
      const next = order.slice(at + 1).find((k) => left.has(k)) || order.slice(0, Math.max(at, 0)).find((k) => left.has(k)) || [...left][0];
      setNotice({ tone: 'ok', text: success });
      if (next) {
        onSelect(next);
      } else {
        setAllDone(true);
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'EDIT_REQUEST_CHANGED') {
        await load().catch(() => undefined);
        setNotice({ tone: 'warn', text: pendingDecisionHint });
      } else {
        setNotice({ tone: 'error', text: err instanceof Error ? err.message : 'Could not save the decision.' });
      }
    } finally {
      setBusy(false);
    }
  };

  const post = (url: string, body: unknown) => apiFetch(url, { method: 'POST', body: JSON.stringify(body) });
  const decideRequest = (action: 'approve' | 'request_changes') => {
    if (!item) return;
    const text = comment.trim();
    if (action === 'request_changes' && !text) {
      setCommentError('Write what should change.');
      return;
    }
    const body = { action, requestVersion: item.version ?? 1, ...(text ? { comment: text } : {}) };
    const url = item.kind === 'move' ? `/api/calendar-plans/${planId}/move-request/decision` : `/api/calendar-plans/${planId}/rows/${item.rowId}/edit-request/decision`;
    const what = item.kind === 'move' ? 'Move' : item.kind === 'delete' ? 'Delete' : 'Edit';
    void decide(() => post(url, body), action === 'approve' ? `${what} approved.` : 'Changes requested.');
  };
  const approveRows = (ids: string[]) => {
    if (!ids.length) return;
    void decide(() => post(`/api/calendar-plans/${planId}/review`, { action: 'approve_selected', approvedRowIds: ids, selectedRowIds: ids }), `Approved ${plural(ids.length, 'row')}.`);
  };
  const sendBackRows = () => {
    const ids = [...picked];
    if (!ids.length) return;
    const missing = ids.filter((id) => !(rowComments[id] || '').trim());
    if (missing.length) {
      setCommentError(ids.length === 1 ? 'Write what should change.' : 'Write what should change for each ticked row.');
      return;
    }
    const changes = ids.map((rowId) => ({ rowId, comment: rowComments[rowId].trim() }));
    void decide(() => post(`/api/calendar-plans/${planId}/review`, { action: 'request_changes', changes }), `Sent back ${plural(ids.length, 'row')}.`);
  };

  if (loadError) {
    return (
      <div className="glass-card p-6 space-y-3 text-center" role="alert">
        <p className="text-sm font-semibold text-ui-ink">{loadError}</p>
        <button type="button" className="ui-btn ui-btn-secondary h-11" onClick={() => load().catch((e) => setLoadError(e instanceof Error ? e.message : 'Could not load the plan.'))}>
          Retry
        </button>
      </div>
    );
  }
  if (!data) return <p className="p-6 text-sm text-ui-muted" role="status">Opening review mode…</p>;

  const deciding = data.viewer.canDecideAny;
  const nothingLeft = allDone || data.items.length === 0;
  const moveItem = data.items.find((i) => i.kind === 'move') || null;
  const panelOpen = Boolean(item || row) && !nothingLeft;

  const actions = () => {
    if (!item) return null;
    if (!item.canDecide) {
      return item.blockedReason ? (
        <p className="status-tint status-not-started rounded-ui-control px-3 py-2 text-[13px]" data-testid="blocked-reason">
          {item.blockedReason}
        </p>
      ) : null;
    }
    if (item.kind === 'new') {
      return (
        <div className="space-y-3" data-testid="new-rows-decision">
          <p className="text-[13px] font-semibold text-ui-ink">New rows waiting in this plan ({newRows.length})</p>
          <ul className="space-y-2">
            {newRows.map((n) => {
              const r = data.rows.find((x) => x.rowId === n.rowId);
              const on = picked.has(n.key);
              return (
                <li key={n.key} className="rounded-ui-control bg-white/70 p-2 space-y-1.5">
                  <label className="flex min-h-11 items-center gap-2.5 text-[13px] text-ui-ink">
                    <input
                      type="checkbox"
                      className="h-5 w-5 accent-ui-ink"
                      checked={on}
                      onChange={() =>
                        setPicked((cur) => {
                          const next = new Set(cur);
                          if (on) next.delete(n.key);
                          else next.add(n.key);
                          return next;
                        })
                      }
                    />
                    <span className="min-w-0 break-words">
                      {r ? `${formatGridDate(r.postingDate)} · ` : ''}
                      {n.title}
                    </span>
                  </label>
                  {on && (
                    <input
                      type="text"
                      className="ui-input h-11 w-full"
                      aria-label={`What should change in ${n.title}`}
                      placeholder="What should change (needed to send it back)"
                      value={rowComments[n.key] || ''}
                      onChange={(e) => {
                        setCommentError(null);
                        setRowComments((cur) => ({ ...cur, [n.key]: e.target.value }));
                      }}
                    />
                  )}
                </li>
              );
            })}
          </ul>
          {commentError && (
            <p role="alert" className="text-xs font-semibold text-ui-coral">
              {commentError}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="ui-btn ui-btn-primary h-11" disabled={busy || picked.size === 0} onClick={() => approveRows([...picked])}>
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              Approve selected ({picked.size})
            </button>
            <button type="button" className="ui-btn ui-btn-secondary h-11" disabled={busy || newRows.length === 0} onClick={() => approveRows(newRows.map((n) => n.key))}>
              Approve all ({newRows.length})
            </button>
            <button type="button" className="ui-btn ui-btn-secondary h-11" disabled={busy || picked.size === 0} onClick={sendBackRows}>
              <MessageSquare className="h-4 w-4" aria-hidden="true" />
              Request changes
            </button>
          </div>
        </div>
      );
    }
    return (
      <div className="space-y-2" data-testid="request-decision">
        <label htmlFor="review-comment" className="text-[13px] font-medium text-ui-muted">
          Comment <span className="font-normal">(needed to request changes)</span>
        </label>
        <textarea
          id="review-comment"
          rows={2}
          className="ui-input ui-textarea w-full resize-none"
          value={comment}
          onChange={(e) => {
            setComment(e.target.value);
            setCommentError(null);
          }}
        />
        {commentError && (
          <p role="alert" className="text-xs font-semibold text-ui-coral">
            {commentError}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="ui-btn ui-btn-primary h-11" disabled={busy} onClick={() => decideRequest('approve')}>
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            Approve
          </button>
          <button type="button" className="ui-btn ui-btn-secondary h-11" disabled={busy} onClick={() => decideRequest('request_changes')}>
            <MessageSquare className="h-4 w-4" aria-hidden="true" />
            Request changes
          </button>
        </div>
      </div>
    );
  };

  const panel = () => (
    <div className="space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-wider text-ui-muted">{item ? KIND_TITLE[item.kind] : 'Row'}</p>
          <h2 className="text-base font-semibold text-ui-ink break-words" data-testid="panel-title">
            {item?.title || row?.topic}
          </h2>
        </div>
        <button type="button" className="ui-icon-btn h-11 w-11 shrink-0 lg:hidden" aria-label="Close the panel" onClick={() => setSheetOpen(false)}>
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      {item ? (
        <div className="space-y-1 text-[13px]" data-testid="panel-request">
          <p className="text-ui-muted">
            {item.requestedBy ? `Requested by ${item.requestedBy}` : 'Requested'}
            {item.requestedAt ? ` · ${formatShortDateTime(item.requestedAt)}` : ''}
          </p>
          <p className="text-ui-text">{item.kind === 'new' ? item.reason || 'Submitted for approval' : item.reason ? `Reason: ${item.reason}` : 'No reason given.'}</p>
        </div>
      ) : (
        <p className="text-[13px] text-ui-muted">Nothing is waiting on this row.</p>
      )}

      {item?.kind === 'edit' && (
        <div data-testid="edit-changes">
          {item.changes.length ? (
            <table className="w-full table-fixed text-left text-[13px]">
              <thead className="text-ui-muted">
                <tr>
                  <th className="w-[6.5rem] py-1 pr-2 font-medium">Field</th>
                  <th className="py-1 pr-2 font-medium">Before</th>
                  <th className="py-1 font-medium">After</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ui-line">
                {item.changes.map((c) => (
                  <tr key={c.key}>
                    <td className="py-1.5 pr-2 align-top font-semibold text-ui-ink">{c.label}</td>
                    <td className="py-1.5 pr-2 align-top text-ui-muted break-words">{c.from || '(empty)'}</td>
                    <td className="py-1.5 align-top text-ui-ink break-words">→ {c.to || '(empty)'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-[13px] text-ui-muted">No field changes listed.</p>
          )}
        </div>
      )}
      {item?.kind === 'delete' && row && (
        <div className="space-y-2" data-testid="delete-impact">
          <p className="text-[13px] font-semibold text-ui-ink">Approving removes this post and its steps:</p>
          <RowFacts row={row} withStates />
        </div>
      )}
      {item?.kind === 'move' && item.move && (
        <p className="flex flex-wrap items-center gap-2 text-[13px] text-ui-ink" data-testid="move-calendars">
          <span className="font-semibold">From {item.move.from.name}</span>
          <span aria-hidden="true">→</span>
          <span className="font-semibold">To {item.move.to.name}</span>
        </p>
      )}
      {(item?.kind === 'new' || item?.kind === 'edit' || !item) && row && <RowFacts row={row} withStates={!item} />}

      {actions()}
      {row && <RowHistory planId={planId} rowId={row.rowId} />}
    </div>
  );

  const rowButton = (r: ReviewRow) => {
    const it = itemOfRow(r.rowId);
    const selected = reviewKey === r.rowId;
    const st = ROW_STATUS[r.rowStatus];
    return (
      <li key={r.rowId}>
        <button
          type="button"
          ref={(el) => {
            rowRefs.current[r.rowId] = el;
          }}
          data-testid={`review-row-${r.rowId}`}
          data-pending={it ? it.kind : ''}
          aria-current={selected ? 'true' : undefined}
          onClick={() => select(r.rowId)}
          className={`flex w-full min-h-11 flex-wrap items-center gap-x-3 gap-y-1 rounded-ui-card border px-3 py-2.5 text-left transition-colors ${
            it ? 'border-amber-300 bg-amber-50/80' : 'border-transparent bg-white/60'
          } ${selected ? 'ring-2 ring-ui-ink' : ''}`}
        >
          <span className="w-16 shrink-0 text-xs tabular-nums text-ui-muted">{formatGridDate(r.postingDate).replace(/ \d{4}$/, '')}</span>
          <span className="min-w-0 flex-1 text-[13px] font-medium text-ui-ink break-words">{r.topic}</span>
          <span className="text-xs text-ui-muted">{deliverableTypeLabel(r.type)}</span>
          {it ? (
            <span className="status-chip status-waiting text-[11px]" data-testid="pending-badge">
              {BADGE[it.kind]}
            </span>
          ) : (
            <span className={`status-chip ${st.tone} text-[11px]`}>{st.label}</span>
          )}
        </button>
      </li>
    );
  };

  return (
    <section className="w-full min-w-0 max-w-6xl mx-auto space-y-3 pb-6" aria-labelledby="review-banner-title" data-testid="plan-review-mode">
      {/* Banner */}
      <div className="glass-panel rounded-ui-panel px-4 py-3 flex flex-wrap items-center gap-2" data-testid="review-banner">
        <div className="min-w-0 mr-auto">
          <h1 id="review-banner-title" className="text-base font-bold text-ui-ink break-words">
            Reviewing {data.plan.code} · {deciding || nothingLeft ? plural(nothingLeft ? 0 : queue.length, 'item') + ' to decide' : `${plural(data.items.length, 'item')} waiting`}
          </h1>
          <p className="text-xs text-ui-muted break-words">
            {data.plan.title} · {data.plan.calendarName}
            {data.plan.requester ? ` · ${data.plan.requester}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="ui-btn ui-btn-secondary h-11 px-3" disabled={busy || queue.length === 0 || pos === 0} onClick={() => step(-1)} aria-label="Previous item">
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            Prev
          </button>
          <span className="text-xs tabular-nums text-ui-muted" aria-live="polite" data-testid="review-position">
            {pos >= 0 ? `${pos + 1} of ${queue.length}` : ''}
          </span>
          <button
            type="button"
            className="ui-btn ui-btn-secondary h-11 px-3"
            disabled={busy || queue.length === 0 || (pos >= 0 && pos >= queue.length - 1)}
            onClick={() => step(1)}
            aria-label="Next item"
          >
            Next
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
          <Link to={data.hubLink} className="ui-btn ui-btn-secondary h-11 px-3">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to Review Hub
          </Link>
          <button type="button" className="ui-btn h-11 px-3 text-ui-muted hover:text-ui-ink" onClick={onExit}>
            <CalendarRange className="h-4 w-4" aria-hidden="true" />
            {exitLabel}
          </button>
        </div>
      </div>

      {notice && (
        <p
          role={notice.tone === 'error' ? 'alert' : 'status'}
          className={`status-tint ${notice.tone === 'error' ? 'status-changes' : notice.tone === 'warn' ? 'status-waiting' : 'status-approved'} rounded-ui-control px-3 py-2 text-sm`}
          data-testid="review-notice"
        >
          {notice.text}
        </p>
      )}

      {nothingLeft && (
        <div className="glass-card p-8 text-center space-y-3" data-testid="all-done">
          <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-500" aria-hidden="true" />
          <p className="text-sm font-semibold text-ui-ink">{data.items.length === 0 ? 'All done. Nothing in this plan is waiting.' : 'All done. Nothing else in this plan is waiting for you.'}</p>
          <Link to={data.hubLink} className="ui-btn ui-btn-primary h-11">
            Back to Review Hub
          </Link>
        </div>
      )}

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start lg:gap-4 space-y-3 lg:space-y-0 min-w-0">
        <div className="space-y-2 min-w-0">
          {moveItem && (
            <button
              type="button"
              ref={(el) => {
                rowRefs.current.move = el;
              }}
              data-testid="review-row-move"
              data-pending="move"
              aria-current={reviewKey === 'move' ? 'true' : undefined}
              onClick={() => select('move')}
              className={`flex w-full min-h-11 flex-wrap items-center gap-x-3 gap-y-1 rounded-ui-card border border-amber-300 bg-amber-50/80 px-3 py-2.5 text-left ${reviewKey === 'move' ? 'ring-2 ring-ui-ink' : ''}`}
            >
              <span className="min-w-0 flex-1 text-[13px] font-medium text-ui-ink break-words">
                Move this plan: {moveItem.move?.from.name} → {moveItem.move?.to.name}
              </span>
              <span className="status-chip status-waiting text-[11px]" data-testid="pending-badge">
                {BADGE.move}
              </span>
            </button>
          )}
          <ul className="space-y-2" aria-label={`Rows in ${data.plan.code}`}>
            {data.rows.map(rowButton)}
          </ul>
          {data.rows.length === 0 && <p className="text-sm text-ui-muted">This plan has no rows.</p>}
        </div>

        {panelOpen && (
          <aside
            aria-label="Review panel"
            data-testid="review-panel"
            className={`${sheetOpen ? 'fixed' : 'hidden'} inset-x-0 bottom-0 z-40 max-h-[75vh] overflow-y-auto overscroll-contain rounded-t-ui-panel border-t border-ui-line bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] lg:pb-4 shadow-ui-modal lg:sticky lg:top-4 lg:z-auto lg:block lg:max-h-[calc(100vh-2rem)] lg:rounded-ui-panel lg:border lg:border-white/70 lg:bg-white/85 lg:shadow-ui-card`}
          >
            {panel()}
          </aside>
        )}
      </div>
    </section>
  );
};

export default PlanReviewMode;
