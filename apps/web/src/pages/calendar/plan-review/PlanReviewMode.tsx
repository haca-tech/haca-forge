import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Check, CheckCircle2, ChevronLeft, ChevronRight, Copy, ExternalLink, FileText, History, Info, MessageSquare } from 'lucide-react';
import { ROW_WORKFLOW_LABELS, deliverableTypeLabel, formatGridDate, formatShortDateTime } from '@mmp/shared';
import { ApiError, apiFetch } from '../../../lib/api';
import { PLAN_REQUESTS_CHANGED } from '../../../lib/planRequests';
import { useIsDesktop } from '../../feedback/review-studio/reviewModel';
import { STAGE_LABEL } from '../plan-grid/columns';
import type { GridRow, PendingEditChange } from '../plan-grid/types';

/**
 * Plan approval screen (H3, reworked in Phase PR) for one plan: monthly and project plans in the
 * plan grid, individual plans in the Plans tab. A top bar with Prev / Next, a header with the plan's
 * name, the plan's rows (ticked rows are decided together), the selected row's details, and a
 * sticky "Your decision" column (a bottom bar on a phone). Data: GET /api/calendar-plans/:id/review.
 * Decisions use the existing routes: plan review (new rows), edit-request decision (edit and
 * delete), move-request decision; each sends the request version it showed. "Can decide" comes from
 * the server (the same check those routes run). Display only otherwise: no logic lives here.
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
  plan: {
    id: string;
    code: string;
    title: string;
    kind: string;
    calendar: string;
    calendarName: string;
    month: string;
    status: string;
    requester: string | null;
    /** When the plan was submitted (null before its first submit). */
    submittedAt?: string | null;
    link: string;
  };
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
  /** What the host's normal view is ("Open the plan grid", "Open the plan view"); the button's tooltip. */
  exitLabel: string;
}

export const BADGE: Record<ReviewKind, string> = { new: 'New', edit: 'Edit waiting', delete: 'Delete waiting', move: 'Move waiting' };
const KIND_TITLE: Record<ReviewKind, string> = { new: 'New row', edit: 'Edit request', delete: 'Delete request', move: 'Move request' };
const PLAN_KIND: Record<string, string> = { monthly: 'Monthly plan', individual: 'Individual plan', project: 'Project plan' };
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
const joinAnd = (parts: string[]) => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`);
const pendingDecisionHint = 'This request was updated, review it again.';
const NOTE_LABEL = 'Note · required to request changes';
const NOTE_HELP = 'Applies to all selected rows. For different notes, select one row at a time.';
const APPROVE_HELP = 'Approving locks the rows and creates their steps for each owner.';
const CARD = 'rounded-ui-card border border-ui-line bg-white';
const CHIP = 'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium';

// ---------------------------------------------------------------------------------------------
// Display helpers (exported for the tests)

const URL_ONLY = /^(https?:\/\/|www\.)\S+$/i;
const URL_IN_TEXT = /\bhttps?:\/\/[^\s<>"']+/i;

/** True when the text is just a web address. */
export const isUrlText = (text: string | null | undefined) => URL_ONLY.test((text || '').trim());

/** A row's title: its topic, or "<Type> · <posting date>" when the topic is empty or a web address. */
export function rowTitle(r: Pick<GridRow, 'topic' | 'type' | 'postingDate'>): string {
  const topic = (r.topic || '').trim();
  if (topic && !isUrlText(topic)) return topic;
  const date = formatGridDate(r.postingDate);
  return date ? `${deliverableTypeLabel(r.type)} · ${date}` : deliverableTypeLabel(r.type);
}

/** The brief's link: a topic that is a web address, else the first address in the brief. */
export function briefLinkOf(r: Pick<GridRow, 'topic' | 'brief'>): string | null {
  const topic = (r.topic || '').trim();
  if (isUrlText(topic)) return /^www\./i.test(topic) ? `https://${topic}` : topic;
  const m = (r.brief || '').match(URL_IN_TEXT);
  return m ? m[0] : null;
}

/** What a brief link points at: "Google Doc", "Google Sheet", "Google Slides", "Drive" or "Link". */
export function linkKindOf(url: string): { kind: string; domain: string } {
  let host = '';
  let path = '';
  try {
    const u = new URL(url);
    host = u.hostname.replace(/^www\./, '');
    path = u.pathname;
  } catch {
    return { kind: 'Link', domain: '' };
  }
  if (host === 'docs.google.com') {
    if (path.startsWith('/spreadsheets')) return { kind: 'Google Sheet', domain: host };
    if (path.startsWith('/presentation')) return { kind: 'Google Slides', domain: host };
    return { kind: 'Google Doc', domain: host };
  }
  if (host === 'drive.google.com') return { kind: 'Drive', domain: host };
  return { kind: 'Link', domain: host };
}

const briefChipLabel = (url: string) => {
  const { kind } = linkKindOf(url);
  return kind === 'Link' ? 'Link' : `${kind} brief`;
};

const workflowOf = (r: ReviewRow) =>
  (r.workflow && ROW_WORKFLOW_LABELS[r.workflow as keyof typeof ROW_WORKFLOW_LABELS]) || r.steps.map((s) => STAGE_LABEL[s.stage] || s.stage).join(' + ') || '—';

const sameDay = (a: string, b: string) => Boolean(a && b) && a.slice(0, 10) === b.slice(0, 10);

/** Quiet checks on a row (display only): steps due on the posting date, steps with no owner. */
export function rowChecks(r: Pick<ReviewRow, 'postingDate' | 'steps'>): string[] {
  const out: string[] = [];
  const label = (s: ReviewStep) => STAGE_LABEL[s.stage] || s.stage;
  const onPostingDay = r.steps.filter((s) => s.stage !== 'Post' && sameDay(s.deadline, r.postingDate)).map(label);
  if (onPostingDay.length) {
    out.push(`${joinAnd(onPostingDay)} and posting are ${onPostingDay.length === 1 ? 'both' : 'all'} due on ${formatGridDate(r.postingDate)}, the posting date.`);
  }
  const noOwner = r.steps.filter((s) => !s.owner).map(label);
  if (noOwner.length) out.push(`${joinAnd(noOwner)} ${noOwner.length === 1 ? 'has' : 'have'} no owner yet.`);
  return out;
}

// ---------------------------------------------------------------------------------------------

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

/** The brief's link: kind and domain, the address, Open (new tab) and Copy link. */
const BriefLinkCard: React.FC<{ url: string; phone: boolean }> = ({ url, phone }) => {
  const [copied, setCopied] = useState(false);
  const { kind, domain } = linkKindOf(url);
  useEffect(() => setCopied(false), [url]);
  const copy = async () => {
    try {
      await navigator.clipboard?.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-ui-line bg-ui-canvas/60 p-3" data-testid="brief-link-card">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-ui-muted" aria-hidden="true">
        <FileText className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-semibold text-ui-ink">{domain ? `${kind} · ${domain}` : kind}</p>
        <p className="truncate text-xs text-ui-muted" title={url}>
          {url}
        </p>
      </div>
      <div className={`flex gap-2 ${phone ? 'w-full' : ''}`}>
        <a href={url} target="_blank" rel="noopener noreferrer" className={`ui-btn ui-btn-secondary h-11 [@media(pointer:fine)]:h-9 px-3 ${phone ? 'flex-1 justify-center' : ''}`}>
          <ExternalLink className="h-4 w-4" aria-hidden="true" />
          {phone ? 'Open brief' : 'Open'}
        </a>
        <button type="button" onClick={() => void copy()} className={`ui-btn ui-btn-secondary h-11 [@media(pointer:fine)]:h-9 px-3 ${phone ? 'flex-1 justify-center' : ''}`}>
          {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
          {copied ? 'Copied' : 'Copy link'}
        </button>
      </div>
    </div>
  );
};

/** The selected row: posting date, type, workflow, calendar; the brief; each step and its owner. */
const SelectedRow: React.FC<{ row: ReviewRow; calendarName: string; phone: boolean }> = ({ row, calendarName, phone }) => {
  const link = briefLinkOf(row);
  const brief = (row.brief || '').trim();
  // The link shows in its own card, so the text drops it.
  const briefText = link ? brief.split(link).join('').trim() : brief;
  const checks = rowChecks(row);
  const facts: Array<[string, string]> = [
    ['Posting date', formatGridDate(row.postingDate) || 'No date'],
    ['Type', deliverableTypeLabel(row.type)],
    ['Workflow', workflowOf(row)],
    ['Calendar', calendarName || '—'],
  ];
  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 lg:grid-cols-4" data-testid="row-facts">
        {facts.map(([k, v]) => (
          <div key={k} className="min-w-0">
            <dt className="text-xs text-ui-muted">{k}</dt>
            <dd className="text-sm font-medium text-ui-ink break-words">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-ui-muted">Brief</h3>
        {briefText && <p className="text-sm text-ui-text break-words whitespace-pre-line" data-testid="brief-text">{briefText}</p>}
        {link && <BriefLinkCard url={link} phone={phone} />}
        {!briefText && !link && <p className="text-sm text-ui-muted">No brief.</p>}
      </div>
      {row.steps.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-ui-muted">Workflow and owners</h3>
          <ol className={phone ? 'space-y-2' : 'grid gap-2 grid-cols-[repeat(auto-fit,minmax(150px,1fr))]'} aria-label="Steps" data-testid="row-steps">
            {row.steps.map((s, i) => (
              <li key={s.stage} className="flex gap-2.5 rounded-xl border border-ui-line bg-ui-inset p-2.5">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ui-canvas text-xs font-semibold tabular-nums text-ui-ink" aria-hidden="true">
                  {i + 1}
                </span>
                <div className="min-w-0 text-[13px]">
                  <p className="font-semibold text-ui-ink">{STAGE_LABEL[s.stage] || s.stage}</p>
                  <p className={s.owner ? 'text-ui-text' : 'text-ui-muted'}>{s.owner || 'No owner yet'}</p>
                  {s.deadline && <p className="text-ui-muted">Due {formatGridDate(s.deadline)}</p>}
                  {i > 0 && <p className="text-xs text-ui-muted">starts after {STAGE_LABEL[row.steps[i - 1].stage] || row.steps[i - 1].stage}</p>}
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}
      {checks.length > 0 && (
        <p className="flex items-start gap-2 rounded-xl border border-sky-100 bg-sky-50 px-3 py-2 text-[13px] text-sky-900" data-testid="row-check">
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{checks.join(' ')}</span>
        </p>
      )}
    </div>
  );
};

/** What a request asks for: who and when, the reason, and the edit, delete or move itself. */
const RequestDetails: React.FC<{ item: ReviewItem; row: ReviewRow | null }> = ({ item, row }) => (
  <div className="space-y-3">
    <div className="space-y-1 text-[13px]" data-testid="panel-request">
      <p className="text-[11px] font-bold uppercase tracking-wider text-ui-muted">{KIND_TITLE[item.kind]}</p>
      <p className="text-ui-muted">
        {item.requestedBy ? `Requested by ${item.requestedBy}` : 'Requested'}
        {item.requestedAt ? ` · ${formatShortDateTime(item.requestedAt)}` : ''}
      </p>
      <p className="text-ui-text">{item.kind === 'new' ? item.reason || 'Submitted for approval' : item.reason ? `Reason: ${item.reason}` : 'No reason given.'}</p>
    </div>
    {item.kind === 'edit' && (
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
    {item.kind === 'delete' && row && (
      <div className="space-y-2" data-testid="delete-impact">
        <p className="text-[13px] font-semibold text-ui-ink">Approving removes this post and its steps:</p>
        <ul className="space-y-1 text-[13px]">
          {row.steps.map((s) => (
            <li key={s.stage} className="rounded-lg bg-ui-canvas/60 px-2.5 py-1.5">
              <span className="font-semibold text-ui-ink">{STAGE_LABEL[s.stage] || s.stage}</span>
              <span className="text-ui-muted">
                {' · '}
                {s.owner || 'No owner yet'}
                {s.deadline ? ` · due ${formatGridDate(s.deadline)}` : ''}
                {` · ${s.state}`}
              </span>
            </li>
          ))}
        </ul>
      </div>
    )}
    {item.kind === 'move' && item.move && (
      <p className="flex flex-wrap items-center gap-2 text-[13px] text-ui-ink" data-testid="move-calendars">
        <span className="font-semibold">From {item.move.from.name}</span>
        <span aria-hidden="true">→</span>
        <span className="font-semibold">To {item.move.to.name}</span>
      </p>
    )}
  </div>
);

export const PlanReviewMode: React.FC<Props> = ({ planId, reviewKey, onSelect, onExit, exitLabel }) => {
  const isDesktop = useIsDesktop();
  const [data, setData] = useState<PlanReviewData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'warn' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [allDone, setAllDone] = useState(false);
  // One note: the comment for a request, or for every ticked new row sent back.
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState<string | null>(null);
  // New rows ticked to decide together.
  const [picked, setPicked] = useState<Set<string>>(new Set());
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

  // A new selection: clear the note, tick that row (new rows), bring it into view.
  useEffect(() => {
    setNote('');
    setNoteError(null);
    setPicked(item?.kind === 'new' && item.canDecide ? new Set([item.key]) : new Set());
    const el = rowRefs.current[reviewKey];
    el?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewKey, item?.kind]);

  const select = (key: string) => {
    setAllDone(false);
    onSelect(key);
  };
  const step = (dir: 1 | -1) => {
    if (!queue.length) return;
    const next = pos < 0 ? queue[0] : queue[pos + dir];
    if (next) select(next.key);
  };
  /** Tick or untick a new row. While an edit, delete or move is open, ticking a row opens that row. */
  const toggle = (key: string) => {
    if (item && item.kind !== 'new') {
      select(key);
      return;
    }
    setNoteError(null);
    setPicked((cur) => {
      const next = new Set(cur);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  /** Runs one decision, then reloads and moves on to the next item (or "All done"). */
  // Set at once (state updates only on the next render): a second click while a decision is being
  // saved sends nothing.
  const savingDecision = useRef(false);
  const decide = async (send: () => Promise<unknown>, success: string) => {
    if (!data || savingDecision.current) return;
    savingDecision.current = true;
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
      savingDecision.current = false;
      setBusy(false);
    }
  };

  const post = (url: string, body: unknown) => apiFetch(url, { method: 'POST', body: JSON.stringify(body) });
  const decideRequest = (action: 'approve' | 'request_changes') => {
    if (!item) return;
    const text = note.trim();
    if (action === 'request_changes' && !text) {
      setNoteError('Write what should change.');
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
    const text = note.trim();
    if (!text) {
      setNoteError('Write what should change.');
      return;
    }
    // The one note is the comment for every ticked row (the server needs one per row).
    const changes = ids.map((rowId) => ({ rowId, comment: text }));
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
  if (!data) return <p className="p-6 text-sm text-ui-muted" role="status">Opening plan approval…</p>;

  const phone = !isDesktop;
  const deciding = data.viewer.canDecideAny;
  const nothingLeft = allDone || data.items.length === 0;
  const moveItem = data.items.find((i) => i.kind === 'move') || null;
  // Read-only roles get no decision column; the request's details move to the left column.
  const showDecision = !data.viewer.readOnly && !nothingLeft && Boolean(item || row);
  // What the decision column decides: a request (edit, delete, move), or the ticked new rows.
  const mode: 'request' | 'blocked' | 'rows' | 'none' = !item
    ? newRows.length && deciding
      ? 'rows'
      : 'none'
    : !item.canDecide
      ? 'blocked'
      : item.kind === 'new'
        ? 'rows'
        : 'request';
  const showBar = phone && showDecision && (mode === 'request' || mode === 'rows');
  const rowsToDecide = (deciding ? queue : data.items).filter((i) => i.rowId).length;
  const counts = {
    new: data.rows.filter((r) => r.rowStatus === 'submitted').length,
    approved: data.rows.filter((r) => r.rowStatus === 'approved').length,
    sentBack: data.rows.filter((r) => r.rowStatus === 'changes_requested').length,
  };
  const subLine = [data.plan.code, data.plan.requester ? `Requested by ${data.plan.requester}` : '', data.plan.submittedAt ? formatShortDateTime(data.plan.submittedAt) : ''].filter(Boolean).join(' · ');
  const canTick = (r: ReviewRow) => {
    const it = itemOfRow(r.rowId);
    return Boolean(it && it.kind === 'new' && it.canDecide && deciding && !nothingLeft);
  };

  const statusChip = (r: ReviewRow) => {
    const it = itemOfRow(r.rowId);
    if (it) {
      return (
        <span className="status-chip status-waiting text-[11px] whitespace-nowrap" data-testid="pending-badge">
          {BADGE[it.kind]}
        </span>
      );
    }
    const st = ROW_STATUS[r.rowStatus];
    return <span className={`status-chip ${st.tone} text-[11px] whitespace-nowrap`}>{st.label}</span>;
  };
  const briefChip = (r: ReviewRow) => {
    const link = briefLinkOf(r);
    return link ? (
      <span className={`${CHIP} border-ui-line bg-ui-canvas text-ui-muted`} data-testid="brief-chip">
        {briefChipLabel(link)}
      </span>
    ) : null;
  };
  const tick = (r: ReviewRow) =>
    canTick(r) ? (
      <input
        type="checkbox"
        className="h-5 w-5 accent-ui-ink"
        aria-label={`Select ${rowTitle(r)}`}
        checked={picked.has(r.rowId)}
        onClick={(e) => e.stopPropagation()}
        onChange={() => toggle(r.rowId)}
      />
    ) : null;

  // --- Rows: a table on desktop, cards on a phone ---
  const rowsTable = (
    <table className="w-full table-fixed text-left text-[13px]">
      <thead className="border-b border-ui-line text-xs text-ui-muted">
        <tr>
          <th className="w-11 py-2 pl-4 font-medium">
            <span className="sr-only">Select</span>
          </th>
          <th className="w-[5.5rem] py-2 pr-2 font-medium">Posting</th>
          <th className="py-2 pr-2 font-medium">Deliverable</th>
          <th className="w-[8rem] py-2 pr-2 font-medium">Type</th>
          <th className="w-[8rem] py-2 pr-2 font-medium">Workflow</th>
          <th className="w-[10.5rem] py-2 pr-4 font-medium">Status</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-ui-line">
        {data.rows.map((r) => {
          const it = itemOfRow(r.rowId);
          const selected = reviewKey === r.rowId;
          return (
            <tr
              key={r.rowId}
              ref={(el) => {
                rowRefs.current[r.rowId] = el;
              }}
              data-testid={`review-row-${r.rowId}`}
              data-pending={it ? it.kind : ''}
              aria-current={selected ? 'true' : undefined}
              onClick={() => select(r.rowId)}
              className={`cursor-pointer transition-colors ${selected ? 'bg-amber-50' : 'hover:bg-ui-canvas/60'}`}
            >
              <td className={`py-2.5 pl-4 align-middle ${selected ? 'shadow-[inset_3px_0_0_0_#D97706]' : ''}`}>{tick(r)}</td>
              <td className="py-2.5 pr-2 align-middle tabular-nums text-ui-muted">{formatGridDate(r.postingDate).replace(/ \d{4}$/, '')}</td>
              <td className="py-2.5 pr-2 align-middle">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <button type="button" className="min-h-9 min-w-0 text-left font-medium text-ui-ink break-words hover:underline" data-testid="row-title">
                    {rowTitle(r)}
                  </button>
                  {briefChip(r)}
                </div>
              </td>
              <td className="py-2.5 pr-2 align-middle text-ui-text">{deliverableTypeLabel(r.type)}</td>
              <td className="py-2.5 pr-2 align-middle text-ui-text break-words">{workflowOf(r)}</td>
              <td className="py-2.5 pr-4 align-middle">{statusChip(r)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
  const rowsCards = (
    <ul className="divide-y divide-ui-line">
      {data.rows.map((r) => {
        const it = itemOfRow(r.rowId);
        const selected = reviewKey === r.rowId;
        const box = tick(r);
        return (
          <li key={r.rowId} className={`flex items-start gap-2 px-3 ${selected ? 'bg-amber-50 shadow-[inset_3px_0_0_0_#D97706]' : ''}`}>
            {box && <label className="flex h-11 w-8 shrink-0 items-center justify-center">{box}</label>}
            <button
              type="button"
              ref={(el) => {
                rowRefs.current[r.rowId] = el;
              }}
              data-testid={`review-row-${r.rowId}`}
              data-pending={it ? it.kind : ''}
              aria-current={selected ? 'true' : undefined}
              onClick={() => select(r.rowId)}
              className="flex min-h-11 min-w-0 flex-1 flex-col items-start gap-1 py-2.5 text-left"
            >
              <span className="flex w-full min-w-0 flex-wrap items-center gap-1.5">
                <span className="min-w-0 text-sm font-medium text-ui-ink break-words" data-testid="row-title">
                  {rowTitle(r)}
                </span>
                {briefChip(r)}
              </span>
              <span className="text-xs text-ui-muted">
                {formatGridDate(r.postingDate).replace(/ \d{4}$/, '')} · {deliverableTypeLabel(r.type)} · {workflowOf(r)}
              </span>
              {statusChip(r)}
            </button>
          </li>
        );
      })}
    </ul>
  );

  // --- The decision column ---
  const noteField = (help: boolean) => (
    <div className="space-y-1.5">
      <label htmlFor="review-note" className="block text-[13px] font-semibold text-ui-ink">
        {NOTE_LABEL}
      </label>
      <textarea
        id="review-note"
        rows={3}
        className="ui-input ui-textarea w-full resize-none text-base lg:text-sm"
        value={note}
        aria-describedby={help ? 'review-note-help' : undefined}
        onChange={(e) => {
          setNote(e.target.value);
          setNoteError(null);
        }}
      />
      {help && (
        <p id="review-note-help" className="text-xs text-ui-muted">
          {NOTE_HELP}
        </p>
      )}
      {noteError && (
        <p role="alert" className="text-xs font-semibold text-ui-coral">
          {noteError}
        </p>
      )}
    </div>
  );
  const approveLabel = mode === 'rows' ? `Approve ${plural(picked.size, 'row')}` : `Approve ${item?.kind === 'move' ? 'move' : item?.kind === 'delete' ? 'delete' : 'edit'}`;
  const buttons = (bar: boolean) => {
    if (mode !== 'rows' && mode !== 'request') return null;
    const size = bar ? 'h-12 justify-center' : 'h-11';
    const sendBack = mode === 'rows' ? sendBackRows : () => decideRequest('request_changes');
    const approve = mode === 'rows' ? () => approveRows([...picked]) : () => decideRequest('approve');
    const off = busy || (mode === 'rows' && picked.size === 0);
    return (
      <div className={bar ? 'grid grid-cols-2 gap-3' : 'flex flex-wrap gap-2'}>
        <button type="button" className={`ui-btn ui-btn-secondary ${size}`} disabled={off} onClick={sendBack}>
          <MessageSquare className="h-4 w-4" aria-hidden="true" />
          Request changes
        </button>
        <button type="button" className={`ui-btn ui-btn-primary ${size}`} disabled={off} onClick={approve}>
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
          {approveLabel}
        </button>
      </div>
    );
  };
  const approveAll =
    mode === 'rows' && newRows.length > 1 ? (
      <div className="space-y-1.5 border-t border-ui-line pt-3" data-testid="approve-all">
        <button type="button" className="ui-btn h-11 px-3 border border-ui-line bg-white text-ui-ink hover:bg-ui-canvas" disabled={busy} onClick={() => approveRows(newRows.map((n) => n.key))}>
          Approve all {plural(newRows.length, 'new row')}
        </button>
        <p className="text-xs text-ui-muted">{APPROVE_HELP}</p>
      </div>
    ) : null;

  const decisionPanel = (
    <section aria-label="Your decision" data-testid="decision-panel" className={`${CARD} p-4 space-y-4 ${phone ? '' : 'lg:sticky lg:top-4'}`}>
      <div>
        <h2 className="text-base font-semibold text-ui-ink">Your decision</h2>
        {mode === 'rows' && (
          <p className="text-[13px] text-ui-muted" data-testid="selected-count" aria-live="polite">
            {plural(picked.size, 'row')} selected
          </p>
        )}
      </div>
      {item && item.kind !== 'new' && <RequestDetails item={item} row={row} />}
      {item?.kind === 'new' && (
        <p className="text-[13px] text-ui-muted" data-testid="panel-request">
          {item.requestedBy ? `Requested by ${item.requestedBy}` : 'Requested'}
          {item.requestedAt ? ` · ${formatShortDateTime(item.requestedAt)}` : ''}
          {' · '}
          {item.reason || 'Submitted for approval'}
        </p>
      )}
      {!item && <p className="text-[13px] text-ui-muted">Nothing is waiting on this row.</p>}
      {mode === 'blocked' && item?.blockedReason && (
        <p className="status-tint status-not-started rounded-ui-control px-3 py-2 text-[13px]" data-testid="blocked-reason">
          {item.blockedReason}
        </p>
      )}
      {(mode === 'rows' || mode === 'request') && noteField(mode === 'rows')}
      {!phone && buttons(false)}
      {approveAll}
    </section>
  );

  const header = (
    <header className="space-y-2" data-testid="review-header">
      <h1 id="review-title" className={`${phone ? 'text-[22px] leading-7' : 'text-[28px] leading-9'} font-bold text-ui-ink break-words`}>
        {data.plan.title || data.plan.code}
      </h1>
      <div className="flex flex-wrap items-center gap-1.5" data-testid="review-chips">
        <span className={`${CHIP} border-ui-line bg-white text-ui-text`}>{PLAN_KIND[data.plan.kind] || `${data.plan.kind} plan`}</span>
        {data.plan.calendarName && <span className={`${CHIP} border-ui-line bg-white text-ui-text`}>{data.plan.calendarName}</span>}
        <span className={`${CHIP} border-amber-200 bg-amber-50 text-amber-800`} data-testid="rows-to-decide">
          {deciding || nothingLeft ? `${plural(nothingLeft ? 0 : rowsToDecide, 'row')} to decide` : `${plural(rowsToDecide, 'row')} waiting`}
        </span>
      </div>
      <p className="text-[13px] text-ui-muted break-words" data-testid="review-subline">
        {subLine}
      </p>
    </header>
  );

  const nav = (
    <div className="flex items-center gap-0.5">
      <button type="button" className="ui-icon-btn h-11 w-11 border-transparent bg-transparent" disabled={busy || queue.length === 0 || pos === 0} onClick={() => step(-1)} aria-label="Previous item">
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
      </button>
      <span className="min-w-[3.5rem] px-1 text-center text-sm tabular-nums text-ui-text" aria-live="polite" data-testid="review-position">
        {pos >= 0 ? `${pos + 1} of ${queue.length}` : ''}
      </span>
      <button
        type="button"
        className="ui-icon-btn h-11 w-11 border-transparent bg-transparent"
        disabled={busy || queue.length === 0 || (pos >= 0 && pos >= queue.length - 1)}
        onClick={() => step(1)}
        aria-label="Next item"
      >
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
  const openFull = (
    <button type="button" className="ui-btn ui-btn-secondary h-11 px-3" title={exitLabel} onClick={onExit}>
      <ExternalLink className="h-4 w-4" aria-hidden="true" />
      Open the full plan
    </button>
  );

  return (
    <section
      className={`w-full min-w-0 max-w-[1440px] mx-auto space-y-4 ${showBar ? 'pb-36' : 'pb-6'}`}
      aria-labelledby="review-title"
      data-testid="plan-review-mode"
    >
      {/* Top bar */}
      <div className={`${CARD} flex min-h-[56px] items-center gap-2 px-2 py-1.5 sm:px-3`} data-testid="review-topbar">
        <Link to={data.hubLink} className="ui-icon-btn h-11 w-11" aria-label="Back to Review Hub">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </Link>
        <span className="text-sm font-semibold text-ui-ink">{phone ? 'Plan approval' : 'Plan approvals'}</span>
        <div className={phone ? 'ml-auto' : 'ml-3'}>{nav}</div>
        {!phone && <div className="ml-auto">{openFull}</div>}
      </div>

      {header}
      {phone && <div>{openFull}</div>}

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

      <div className={showDecision && !phone ? 'grid grid-cols-[minmax(0,1fr)_400px] items-start gap-5 min-w-0' : 'space-y-4 min-w-0'}>
        <div className="space-y-4 min-w-0">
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
              className={`flex w-full min-h-11 flex-wrap items-center gap-x-3 gap-y-1 rounded-ui-card border px-4 py-2.5 text-left ${
                reviewKey === 'move' ? 'border-amber-300 bg-amber-50 shadow-[inset_3px_0_0_0_#D97706]' : 'border-ui-line bg-white hover:bg-ui-canvas/60'
              }`}
            >
              <span className="min-w-0 flex-1 text-[13px] font-medium text-ui-ink break-words">
                Move this plan: {moveItem.move?.from.name} → {moveItem.move?.to.name}
              </span>
              <span className="status-chip status-waiting text-[11px]" data-testid="pending-badge">
                {BADGE.move}
              </span>
            </button>
          )}

          <div className={`${CARD} overflow-hidden`} data-testid="rows-card">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-4 pt-3 pb-2">
              <h2 className="text-sm font-semibold text-ui-ink">Rows in this plan</h2>
              <p className="text-xs text-ui-muted" data-testid="rows-count">
                {counts.new} new · {counts.approved} approved · {counts.sentBack} sent back
              </p>
            </div>
            {data.rows.length === 0 ? <p className="px-4 pb-4 text-sm text-ui-muted">This plan has no rows.</p> : phone ? rowsCards : rowsTable}
          </div>

          {data.viewer.readOnly && item && (
            <div className={`${CARD} p-4`} data-testid="request-card">
              <RequestDetails item={item} row={row} />
            </div>
          )}

          {row && (
            <div className={`${CARD} p-4 space-y-3`} data-testid="selected-row">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="mr-auto text-base font-semibold text-ui-ink break-words" data-testid="panel-title">
                  {rowTitle(row)}
                </h2>
                {statusChip(row)}
              </div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-ui-muted">Selected row</p>
              <SelectedRow row={row} calendarName={data.plan.calendarName} phone={phone} />
              <RowHistory planId={planId} rowId={row.rowId} />
            </div>
          )}
        </div>

        {showDecision && decisionPanel}
      </div>

      {showBar && (
        <div
          className="fixed bottom-0 inset-x-0 z-40 bg-ui-card border-t border-ui-line shadow-ui-panel px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
          data-testid="decision-bar"
        >
          {buttons(true)}
        </div>
      )}
    </section>
  );
};

export default PlanReviewMode;
