import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  CalendarDays,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Flag,
  History,
  Inbox,
  PauseCircle,
  PlayCircle,
  RotateCcw,
  Search,
  Send,
  Sparkles,
} from 'lucide-react';
import { CALENDAR_LIST, CANONICAL_REVISION_ROOT_CAUSES, formatShortDate, formatShortDateTime, type CanonicalRevisionRootCause } from '@mmp/shared';
import { apiFetch } from '../../lib/api';
import { useQuery } from '@tanstack/react-query';
import { REVIEW_HUB_LIST_KEY, WORK_STALE_MS } from '../../lib/workQueries';
import { useAccess } from '../../lib/access';
import { pauseApi } from '../../components/pause/PauseControls';
import { StepSubmitDialog } from '../../components/StepSubmitDialog';
import { submitButtonLabel } from '../../lib/stepLinks';
import { describe, type TimelineEvent } from './timeline';
import { notifyReviewCountsChanged } from '../../lib/reviewCountsEvents';

/**
 * Review Hub (H2): one page on GET /api/review-hub/v2. One toolbar (To do and To follow tabs with
 * counts, search and calendar, all in the URL), one card for every kind with its one action, and
 * the step's timeline inline. Calendar approvals are grouped by plan; Sent back is split into
 * Not started and Rework in progress. After any action the list and /v2/counts are read again.
 * The old page was removed in H4; /feedback/legacy now redirects here.
 */

export type HubKind = 'work_review' | 'plan_rows' | 'row_edit' | 'row_delete' | 'plan_move' | 'pause' | 'flag' | 'sent_back' | 'history' | 'my_request';
export interface HubItem {
  kind: HubKind;
  id: string;
  stepId: string | null;
  version: number | null;
  submittedAt: string | null;
  rowCount: number | null;
  title: string;
  shortTitle: string;
  calendar: string;
  calendarName: string;
  step: string | null;
  type: string | null;
  owner: string | null;
  requester: string | null;
  reason: string;
  comment: string | null;
  dueDate: string | null;
  dueLabel: string;
  priority: 'Normal' | 'Urgent';
  statusLabel: string;
  submittedState: 'on_time' | 'late' | null;
  submittedLabel: string;
  daysLate: number;
  waitingDays: number;
  waitingLabel: string;
  overdue: boolean;
  overdueDays: number;
  overdueLabel: string;
  subState: 'not_started' | 'rework' | null;
  subStateLabel: string;
  requestType: string | null;
  plan: { id: string; code: string; title: string; kind: 'monthly' | 'individual' } | null;
  canAct: boolean;
  link: string | null;
  at: string | null;
}
type Mode = 'approver' | 'admin' | 'readonly' | 'planner' | 'worker';
interface HubTab { key: string; label: string; group: 'todo' | 'follow'; count: number }
interface HubData {
  viewer: Mode;
  readOnly: boolean;
  tab: string;
  tabs: HubTab[];
  total: number;
  items: HubItem[];
  page: number;
  pages: number;
  itemsTotal: number;
}

export const SUBTITLE: Record<Mode, string> = {
  approver: 'Things waiting for your decision',
  admin: 'Things waiting for your decision',
  readonly: 'What is waiting across the team',
  planner: 'Your requests and what came back to you',
  worker: 'Your work in review',
};

export const EMPTY: Record<string, string> = {
  work_reviews: 'Nothing waiting for your review',
  calendar_approvals: 'No calendar approvals waiting',
  pauses: 'No pause requests waiting',
  flags: 'No flagged steps to classify',
  sent_back: 'Nothing sent back right now',
  history: 'Nothing approved in the last 30 days',
  sent_back_to_me: 'Nothing sent back to you',
  waiting_for_approver: 'None of your requests are waiting',
  my_steps_sent_back: 'None of your steps were sent back',
  needs_my_action: 'Nothing needs your action',
  waiting: 'None of your work is waiting for approval',
};

/** Old /feedback links (Dashboard, notifications) still land on the right tab. */
const LEGACY_TAB: Record<string, string> = { stages: 'work_reviews', waiting: 'work_reviews', changes: 'sent_back', plans: 'calendar_approvals', flagged: 'flags', needs_action: 'needs_my_action' };

const KIND_ICON: Record<HubKind, React.ComponentType<{ className?: string }>> = {
  work_review: Sparkles,
  plan_rows: CalendarDays,
  row_edit: CalendarDays,
  row_delete: CalendarDays,
  plan_move: CalendarDays,
  pause: PauseCircle,
  flag: Flag,
  sent_back: RotateCcw,
  history: History,
  my_request: ClipboardList,
};

const lower = (s: string) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);

/** The one status line of a card, from the API's fields only. */
export function statusLine(it: HubItem): string {
  const parts: string[] = [];
  const who = it.owner || it.requester;
  if (who) parts.push(who);
  if (it.version) parts.push(`v${it.version}`);
  switch (it.kind) {
    case 'work_review':
      if (it.submittedLabel) parts.push(`${lower(it.submittedLabel)}${it.submittedAt ? ` (${formatShortDate(it.submittedAt)})` : ''}`);
      if (it.waitingLabel) parts.push(lower(it.waitingLabel));
      break;
    case 'sent_back':
      if (it.subStateLabel) parts.push(lower(it.subStateLabel));
      if (it.waitingLabel) parts.push(lower(it.waitingLabel));
      break;
    case 'history':
      if (it.reason) parts.push(lower(it.reason));
      break;
    default:
      if (it.waitingLabel) parts.push(lower(it.waitingLabel));
  }
  if (it.overdueLabel) parts.push(lower(it.overdueLabel));
  else if (it.dueLabel && it.kind !== 'history') parts.push(`due ${it.dueLabel}`);
  return parts.join(' · ');
}

/** The reason or comment shown under the status line (only when it adds something). */
function noteOf(it: HubItem): string {
  if (it.comment) return it.comment;
  if (['work_review', 'history'].includes(it.kind)) return '';
  if (it.kind === 'sent_back' && !it.requestType) return '';
  return it.reason || '';
}

const Chip: React.FC<{ children: React.ReactNode; tone?: string; testId?: string }> = ({ children, tone = 'status-not-started', testId }) => (
  <span className={`status-chip ${tone} text-[11px]`} data-testid={testId}>{children}</span>
);

/** The step's review story, read when the card is opened. */
const InlineTimeline: React.FC<{ stepId: string }> = ({ stepId }) => {
  const [events, setEvents] = useState<TimelineEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    apiFetch<{ data: { events: TimelineEvent[] } }>(`/api/review-hub/steps/${stepId}/timeline`)
      .then((res) => live && setEvents(Array.isArray(res?.data?.events) ? res.data.events : []))
      .catch((err) => live && setError(err?.message || 'Could not load the history.'));
    return () => {
      live = false;
    };
  }, [stepId]);
  if (error) return <p role="alert" className="text-xs text-ui-ink">{error}</p>;
  if (!events) return <div className="animate-pulse rounded-xl bg-ui-ink/[0.06] h-16" data-testid="timeline-loading" />;
  if (events.length === 0) return <p className="text-sm text-ui-muted">Nothing has been submitted yet.</p>;
  return (
    <ol className="space-y-2.5" aria-label="Review timeline">
      {events.map((e, i) => {
        const d = describe(e);
        const Icon = d.icon;
        return (
          <li key={i} className="flex gap-2.5" data-kind={e.kind}>
            <span className="mt-0.5 w-6 h-6 rounded-full bg-white/80 border border-ui-line flex items-center justify-center shrink-0">
              <Icon className="w-3 h-3 text-ui-ink" aria-hidden="true" />
            </span>
            <div className="min-w-0 space-y-0.5">
              <p className="text-[13px] font-semibold text-ui-ink break-words">{d.title}</p>
              <p className="text-[11px] text-ui-muted">{formatShortDateTime(e.at)}</p>
              {d.body ? <p className="text-[13px] text-ui-text whitespace-pre-wrap break-words">{d.body}</p> : null}
              {d.extra}
            </div>
          </li>
        );
      })}
    </ol>
  );
};

type Run = (fn: () => Promise<unknown>, done?: string) => Promise<boolean>;

/** One card for every kind: icon, title, chips, status line, note, one action, ▸ timeline. */
const HubCard: React.FC<{ item: HubItem; tab: string; readOnly: boolean; run: Run; busy: boolean; openFirst?: boolean; onResubmit: (it: HubItem) => void }> = ({ item: it, tab, readOnly, run, busy, openFirst, onResubmit }) => {
  const [open, setOpen] = useState(Boolean(openFirst));
  const [form, setForm] = useState<null | 'reject' | 'classify'>(null);
  const [message, setMessage] = useState('');
  const [cause, setCause] = useState<CanonicalRevisionRootCause>(CANONICAL_REVISION_ROOT_CAUSES[0]);
  const [formError, setFormError] = useState<string | null>(null);
  const Icon = KIND_ICON[it.kind] || Inbox;
  const ownStep = tab === 'needs_my_action' || tab === 'my_steps_sent_back';
  const note = noteOf(it);
  const titleId = `hub-card-${it.id}`;

  const action = (() => {
    if (readOnly || (!it.canAct && !['sent_back', 'history', 'my_request'].includes(it.kind))) return null;
    if (it.kind === 'work_review') {
      return it.canAct && it.link ? <Link to={it.link} className="ui-btn ui-btn-primary h-11 gap-1.5">Review →</Link> : null;
    }
    if (it.kind === 'pause' && it.stepId) {
      return (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} className="ui-btn ui-btn-primary h-11" onClick={() => run(() => pauseApi.decide(it.stepId!, 'approve'), `Approved: "${it.shortTitle}" is paused.`)}>Approve</button>
          <button type="button" disabled={busy} className="ui-btn ui-btn-secondary h-11" onClick={() => { setForm(form === 'reject' ? null : 'reject'); setFormError(null); }} aria-expanded={form === 'reject'}>Reject</button>
        </div>
      );
    }
    if (it.kind === 'flag') {
      return <button type="button" disabled={busy} className="ui-btn ui-btn-primary h-11 gap-1.5" onClick={() => { setForm(form === 'classify' ? null : 'classify'); setFormError(null); }} aria-expanded={form === 'classify'}><Flag className="w-4 h-4" aria-hidden="true" /> Classify</button>;
    }
    if (it.kind === 'sent_back' && ownStep && it.stepId) {
      return it.subState === 'rework' ? (
        <button type="button" disabled={busy} className="ui-btn ui-btn-primary h-11 gap-1.5" onClick={() => onResubmit(it)}><Send className="w-4 h-4" aria-hidden="true" /> {submitButtonLabel(it.step || '', true)}</button>
      ) : (
        <button type="button" disabled={busy} className="ui-btn ui-btn-primary h-11 gap-1.5" onClick={() => run(() => apiFetch(`/api/work/${it.stepId}/transition`, { method: 'POST', body: JSON.stringify({ toStatus: 'In Progress' }) }), 'Rework started.')}><PlayCircle className="w-4 h-4" aria-hidden="true" /> Start rework</button>
      );
    }
    return it.link ? <Link to={it.link} className="ui-btn ui-btn-secondary h-11">Open</Link> : null;
  })();

  return (
    <li className="glass-card p-4 space-y-2.5 min-w-0" data-testid="hub-card" data-kind={it.kind} aria-labelledby={titleId}>
      <div className="flex items-start gap-3 min-w-0">
        <span className="mt-0.5 w-9 h-9 rounded-xl bg-white/80 border border-ui-line flex items-center justify-center shrink-0">
          <Icon className="w-4 h-4 text-ui-ink" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1 space-y-1.5">
          <h3 id={titleId} title={it.title} className={`text-sm font-bold text-ui-ink break-words ${open ? '' : 'line-clamp-2'}`}>{open ? it.title : it.shortTitle}</h3>
          <div className="flex flex-wrap gap-1.5">
            {it.step && <Chip>{it.step}</Chip>}
            {it.type && <Chip>{it.type}</Chip>}
            <Chip tone="status-in-progress">{it.calendarName}</Chip>
            {it.priority === 'Urgent' && <Chip tone="status-blocked" testId="chip-urgent">Urgent</Chip>}
          </div>
          <p className="text-[13px] text-ui-text break-words" data-testid="status-line">{statusLine(it)}</p>
          {note && <p className="text-[13px] text-ui-muted break-words whitespace-pre-wrap" data-testid="card-note">{note}</p>}
        </div>
      </div>
      {form === 'reject' && (
        <form
          className="space-y-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!message.trim()) return setFormError('Write a message to the worker.');
            if (await run(() => pauseApi.decide(it.stepId!, 'reject', message.trim()), `Rejected: "${it.shortTitle}" stays in progress.`)) setForm(null);
          }}
        >
          <label htmlFor={`reject-${it.id}`} className="block text-[13px] font-medium text-ui-muted">Message to the worker</label>
          <textarea id={`reject-${it.id}`} className="ui-input ui-textarea w-full min-h-[64px]" value={message} onChange={(e) => setMessage(e.target.value)} aria-invalid={Boolean(formError)} />
          {formError && <p role="alert" className="text-xs font-semibold text-ui-ink">{formError}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy} className="ui-btn ui-btn-primary h-11">Reject pause</button>
            <button type="button" className="ui-btn ui-btn-secondary h-11" onClick={() => setForm(null)}>Cancel</button>
          </div>
        </form>
      )}
      {form === 'classify' && (
        <form
          className="space-y-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await run(() => apiFetch(`/api/revisions/flags/${it.id}/classify`, { method: 'POST', body: JSON.stringify({ rootCause: cause, rootCauseNotes: message.trim() }) }), 'Root cause saved.')) setForm(null);
          }}
        >
          <label htmlFor={`cause-${it.id}`} className="block text-[13px] font-medium text-ui-muted">Root cause</label>
          <select id={`cause-${it.id}`} className="ui-select h-11 w-full" value={cause} onChange={(e) => setCause(e.target.value as CanonicalRevisionRootCause)}>
            {CANONICAL_REVISION_ROOT_CAUSES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <label htmlFor={`cause-notes-${it.id}`} className="block text-[13px] font-medium text-ui-muted">Notes (optional)</label>
          <textarea id={`cause-notes-${it.id}`} className="ui-input ui-textarea w-full min-h-[56px]" value={message} onChange={(e) => setMessage(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy} className="ui-btn ui-btn-primary h-11">Save root cause</button>
            <button type="button" className="ui-btn ui-btn-secondary h-11" onClick={() => setForm(null)}>Cancel</button>
          </div>
        </form>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {it.stepId ? (
          <button type="button" className="inline-flex items-center gap-1 min-h-[44px] text-[13px] font-semibold text-ui-muted hover:text-ui-ink" aria-expanded={open} onClick={() => setOpen(!open)} data-testid="toggle-timeline">
            {open ? <ChevronDown className="w-4 h-4" aria-hidden="true" /> : <ChevronRight className="w-4 h-4" aria-hidden="true" />} {open ? 'Hide history' : 'History'}
          </button>
        ) : (
          <span />
        )}
        {action && <div data-testid="card-action">{action}</div>}
      </div>
      {open && it.stepId && (
        <div className="border-t border-ui-line pt-3">
          <InlineTimeline stepId={it.stepId} />
        </div>
      )}
    </li>
  );
};

const REQUEST_LINE: Record<string, (it: HubItem) => string> = {
  plan_rows: (it) => `New rows ${it.rowCount ?? ''}`.trim(),
  row_edit: (it) => `Edit: ${it.title}`,
  row_delete: (it) => `Delete: ${it.title}`,
  plan_move: () => 'Move',
};

/** Calendar approvals: one card per plan, one line per item, one "Review in calendar →". */
const PlanGroup: React.FC<{ items: HubItem[]; readOnly: boolean }> = ({ items, readOnly }) => {
  const plan = items[0].plan;
  const first = items.find((i) => i.link) || items[0];
  const requester = items.map((i) => i.requester).find(Boolean);
  return (
    <li className="glass-card p-4 space-y-3 min-w-0" data-testid="plan-group">
      <div className="flex items-start gap-3 min-w-0">
        <span className="mt-0.5 w-9 h-9 rounded-xl bg-white/80 border border-ui-line flex items-center justify-center shrink-0">
          <CalendarDays className="w-4 h-4 text-ui-ink" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1 space-y-1.5">
          <h3 className="text-sm font-bold text-ui-ink break-words line-clamp-2" title={plan?.title || first.title}>{plan?.title || first.title}</h3>
          <div className="flex flex-wrap gap-1.5">
            {plan?.code && <Chip>{plan.code}</Chip>}
            <Chip tone="status-in-progress">{first.calendarName}</Chip>
            {plan && <Chip>{plan.kind === 'individual' ? 'Individual plan' : 'Monthly plan'}</Chip>}
            {items.some((i) => i.priority === 'Urgent') && <Chip tone="status-blocked">Urgent</Chip>}
          </div>
          {requester && <p className="text-[13px] text-ui-text">Requested by {requester}</p>}
        </div>
      </div>
      <ul className="divide-y divide-ui-line border-y border-ui-line">
        {items.map((it) => (
          <li key={it.id} className="py-2 flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1 min-w-0" data-testid="plan-line" data-kind={it.kind}>
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-ui-ink break-words">{(REQUEST_LINE[it.kind] || ((x: HubItem) => x.title))(it)}</p>
              {it.kind !== 'plan_rows' && it.reason && <p className="text-[13px] text-ui-muted break-words">{it.reason}</p>}
            </div>
            <p className="text-[12px] text-ui-muted shrink-0">{lower(it.waitingLabel)}{it.dueLabel ? ` · first post ${it.dueLabel}` : ''}</p>
          </li>
        ))}
      </ul>
      {!readOnly && first.canAct && first.link && (
        <div className="flex justify-end" data-testid="card-action">
          <Link to={first.link} className="ui-btn ui-btn-primary h-11">Review in calendar →</Link>
        </div>
      )}
    </li>
  );
};

function groupByPlan(items: HubItem[]): HubItem[][] {
  const out: HubItem[][] = [];
  const at = new Map<string, number>();
  for (const it of items) {
    const key = it.plan?.id || it.id;
    if (!at.has(key)) {
      at.set(key, out.length);
      out.push([]);
    }
    out[at.get(key)!].push(it);
  }
  return out;
}

const Skeleton: React.FC = () => (
  <ul className="space-y-3" data-testid="hub-loading" aria-label="Loading">
    {[0, 1, 2].map((i) => <li key={i} className="animate-pulse rounded-2xl bg-ui-ink/[0.06] h-28" />)}
  </ul>
);

export const ReviewHubPage: React.FC = () => {
  const access = useAccess();
  const [params, setParams] = useSearchParams();
  const rawTab = params.get('tab') || (params.get('request') ? 'calendar_approvals' : '');
  const tab = !access.isOwnScope && LEGACY_TAB[rawTab] ? LEGACY_TAB[rawTab] : rawTab === 'needs_action' ? 'needs_my_action' : rawTab;
  const q = params.get('q') || '';
  const calendar = params.get('calendar') || '';
  const page = Number(params.get('page') || '1') || 1;
  const focusStep = params.get('step') || '';
  const [data, setData] = useState<HubData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [qDraft, setQDraft] = useState(q);
  const [searchOpen, setSearchOpen] = useState(Boolean(q));
  const [resubmitting, setResubmitting] = useState<HubItem | null>(null);

  const query = useMemo(() => {
    const s = new URLSearchParams();
    if (tab) s.set('tab', tab);
    if (calendar) s.set('calendar', calendar);
    if (q) s.set('q', q);
    if (page > 1) s.set('page', String(page));
    return s.toString();
  }, [tab, calendar, q, page]);

  // Phase PERF: cached per tab/filter/page (30 s) and refreshed by work:changed; a return visit
  // shows the list at once.
  const hub = useQuery({
    queryKey: [...REVIEW_HUB_LIST_KEY, query],
    queryFn: async () => {
      const res = await apiFetch<{ data: HubData }>(`/api/review-hub/v2${query ? `?${query}` : ''}`);
      if (!res?.data || !Array.isArray(res.data.items) || !Array.isArray(res.data.tabs)) throw new Error('Could not load the Review Hub.');
      return res.data;
    },
    staleTime: WORK_STALE_MS,
  });
  useEffect(() => {
    if (hub.data) {
      setData(hub.data);
      setError(null);
    }
  }, [hub.data]);
  useEffect(() => {
    if (hub.error) setError((hub.error as Error)?.message || 'Could not load the Review Hub.');
  }, [hub.error]);
  useEffect(() => {
    setLoading(hub.isFetching && !hub.data);
  }, [hub.isFetching, hub.data]);
  const refetchHub = hub.refetch;
  const load = useCallback(async () => {
    setError(null);
    await refetchHub();
  }, [refetchHub]);

  // H4: old stored links keep working.
  // - /feedback?tab=stages&workItemId=… (and ?workItemId=…): the step in Review Studio.
  // - /feedback?request=row-…|move-…: review mode on that request while it is still waiting
  //   (searched in this person's list, every page); otherwise the hub says it was decided.
  const navigate = useNavigate();
  const legacyStep = params.get('workItemId') || '';
  useEffect(() => {
    if (legacyStep && !access.isOwnScope) navigate(`/feedback/review-studio?workItemId=${encodeURIComponent(legacyStep)}`, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [legacyStep]);
  const requestKey = params.get('request') || '';
  const resolvedRequest = useRef('');
  useEffect(() => {
    if (!requestKey || !data || resolvedRequest.current === requestKey) return;
    resolvedRequest.current = requestKey;
    let alive = true;
    (async () => {
      let found: HubItem | undefined = data.items.find((i) => i.id === requestKey);
      for (let p = 2; !found && p <= Math.min(data.pages || 1, 50); p++) {
        try {
          const res = await apiFetch<{ data: HubData }>(`/api/review-hub/v2?${new URLSearchParams({ tab: data.tab, page: String(p) })}`);
          found = res?.data?.items?.find((i) => i.id === requestKey);
        } catch {
          break;
        }
      }
      if (!alive) return;
      if (found?.link) {
        navigate(found.link, { replace: true });
        return;
      }
      setNotice('This request has already been decided.');
      const out = new URLSearchParams(params);
      out.delete('request');
      setParams(out, { replace: true });
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey, data]);

  // Search: typed text reaches the URL after a short pause.
  useEffect(() => {
    if (qDraft === q) return;
    const t = setTimeout(() => setParam({ q: qDraft.trim() }), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qDraft]);

  function setParam(next: Record<string, string>) {
    const out = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) {
      if (v) out.set(k, v);
      else out.delete(k);
    }
    if (!('page' in next)) out.delete('page');
    out.delete('request');
    setParams(out, { replace: true });
  }

  /** After any action: the list and /v2/counts again (the menu badge too). */
  const refresh = useCallback(async () => {
    await load();
    try {
      const c = await apiFetch<{ data: { tabs: HubTab[]; total: number } }>(`/api/review-hub/v2/counts${calendar || q ? `?${new URLSearchParams({ ...(calendar ? { calendar } : {}), ...(q ? { q } : {}) })}` : ''}`);
      if (c?.data?.tabs) setData((d) => (d ? { ...d, tabs: c.data.tabs, total: c.data.total } : d));
    } catch {
      // the list already holds this person's counts
    }
    notifyReviewCountsChanged();
  }, [load, calendar, q]);

  const run: Run = async (fn, done) => {
    setBusy(true);
    setActionError(null);
    setNotice(null);
    try {
      await fn();
      if (done) setNotice(done);
      await refresh();
      return true;
    } catch (err: any) {
      setActionError(err?.message || 'Something went wrong.');
      await refresh();
      return false;
    } finally {
      setBusy(false);
    }
  };

  const mode: Mode = data?.viewer || (access.isOwnScope ? 'worker' : access.isReadOnly ? 'readonly' : 'approver');
  const readOnly = Boolean(data?.readOnly);
  const activeTab = data?.tab || tab;
  const canOpenStudio = access.can('review.decide') && !access.isReadOnly;
  const todo = (data?.tabs || []).filter((t) => t.group === 'todo');
  const follow = (data?.tabs || []).filter((t) => t.group === 'follow');
  const items = data?.items || [];
  const splitSentBack = ['sent_back', 'needs_my_action', 'my_steps_sent_back'].includes(activeTab);

  const pill = (t: HubTab) => {
    const active = t.key === activeTab;
    const followStyle = t.group === 'follow';
    return (
      <button
        key={t.key}
        type="button"
        role="tab"
        aria-selected={active}
        onClick={() => setParam({ tab: t.key, step: '' })}
        className={`ui-tab shrink-0 gap-1.5 px-3 xl:gap-1 xl:px-2.5 whitespace-nowrap ${active ? 'is-active' : ''} ${followStyle && !active ? 'opacity-80 font-medium' : ''}`}
        data-testid={`tab-${t.key}`}
      >
        {t.label}
        <span className={`tabular-nums text-[11px] px-1.5 rounded-full ${active ? 'bg-white/20' : followStyle ? '' : 'bg-ui-ink/[0.08]'}`} data-testid={`tab-count-${t.key}`}>{t.count}</span>
      </button>
    );
  };

  const cards = (list: HubItem[]) => (
    <ul className="space-y-3">
      {list.map((it) => (
        <HubCard key={it.id} item={it} tab={activeTab} readOnly={readOnly} run={run} busy={busy} openFirst={Boolean(focusStep) && it.stepId === focusStep} onResubmit={setResubmitting} />
      ))}
    </ul>
  );

  const body = () => {
    if (error && !data) {
      return (
        <div className="glass-card p-6 text-center space-y-3" role="alert">
          <p className="text-sm font-semibold text-ui-ink">{error}</p>
          <button type="button" className="ui-btn ui-btn-secondary h-11" onClick={() => { setLoading(true); load(); }}>Retry</button>
        </div>
      );
    }
    if (loading && !data) return <Skeleton />;
    if (items.length === 0) {
      return (
        <div className="glass-card p-10 text-center space-y-2" data-testid="hub-empty">
          <Inbox className="w-8 h-8 mx-auto text-ui-muted" aria-hidden="true" />
          <p className="text-sm font-semibold text-ui-ink">{q || calendar ? 'Nothing matches these filters' : EMPTY[activeTab] || 'Nothing here'}</p>
        </div>
      );
    }
    if (activeTab === 'calendar_approvals') {
      return (
        <ul className="space-y-3">
          {groupByPlan(items).map((g) => <PlanGroup key={g[0].plan?.id || g[0].id} items={g} readOnly={readOnly} />)}
        </ul>
      );
    }
    if (splitSentBack) {
      const notStarted = items.filter((i) => i.subState !== 'rework');
      const rework = items.filter((i) => i.subState === 'rework');
      return (
        <div className="space-y-5">
          {[['Not started', notStarted, 'section-not-started'], ['Rework in progress', rework, 'section-rework']].map(([label, list, id]) => (
            <section key={id as string} aria-labelledby={id as string} data-testid={id as string} className="space-y-2">
              <h2 id={id as string} className="text-xs font-semibold uppercase tracking-wide text-ui-muted">{label as string} ({(list as HubItem[]).length})</h2>
              {(list as HubItem[]).length ? cards(list as HubItem[]) : <p className="text-sm text-ui-muted">None.</p>}
            </section>
          ))}
        </div>
      );
    }
    return cards(items);
  };

  return (
    <div className="max-w-6xl 2xl:max-w-7xl mx-auto space-y-4 min-w-0" data-testid="review-hub">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[26px] leading-tight font-extrabold tracking-[-0.02em] text-ui-ink">Review Hub</h1>
          <p className="text-sm text-ui-muted" data-testid="hub-subtitle">{SUBTITLE[mode]}</p>
        </div>
        {canOpenStudio && (
          <Link to="/feedback/review-studio" className="ui-btn ui-btn-secondary h-11 gap-1.5">
            <Sparkles className="w-4 h-4" aria-hidden="true" /> Open Review Studio
          </Link>
        )}
      </header>

      <div className="glass-card p-2 flex flex-col lg:flex-row lg:flex-wrap lg:items-center gap-2 min-w-0" data-testid="hub-toolbar">
        <div className="flex items-center gap-1 overflow-x-auto lg:overflow-visible lg:flex-wrap xl:flex-nowrap xl:flex-none xl:max-w-full xl:gap-0.5 min-w-0 flex-1 pb-0.5 xl:pb-0" role="tablist" aria-label="Review Hub tabs" data-testid="hub-pills">
          {todo.length > 0 && <span className="shrink-0 px-2 xl:px-1.5 text-[10px] font-bold uppercase tracking-wider text-ui-muted whitespace-nowrap">To do</span>}
          {todo.map(pill)}
          {follow.length > 0 && <span className="shrink-0 ml-2 px-2 xl:ml-1 xl:px-1.5 text-[10px] font-bold uppercase tracking-wider text-ui-muted border-l border-ui-line whitespace-nowrap">To follow</span>}
          {follow.map(pill)}
        </div>
        {/* From 1280 px the pills keep one line; search and the calendar move below them when both do not fit. */}
        <div className="flex items-center gap-2 shrink-0 min-w-0 lg:ml-auto">
          {searchOpen ? (
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-ui-muted" aria-hidden="true" />
              <input
                type="search"
                aria-label="Search title or name"
                placeholder="Search title or name"
                className="ui-input h-11 w-full lg:w-56 pl-9"
                value={qDraft}
                autoFocus={!q}
                onChange={(e) => setQDraft(e.target.value)}
                onBlur={() => !qDraft && setSearchOpen(false)}
              />
            </div>
          ) : (
            <button type="button" className="ui-icon-btn h-11 w-11 shrink-0" aria-label="Search" onClick={() => setSearchOpen(true)}>
              <Search className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
          <select aria-label="Calendar" className="ui-select h-11 min-w-0 flex-1 lg:flex-none lg:w-44 xl:w-40" value={calendar} onChange={(e) => setParam({ calendar: e.target.value })}>
            <option value="">All calendars</option>
            {CALENDAR_LIST.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      </div>

      {notice && <p role="status" className="p-3 status-tint status-approved rounded-xl text-xs font-semibold">{notice}</p>}
      {actionError && <p role="alert" className="p-3 status-tint status-changes rounded-xl text-xs font-semibold">{actionError}</p>}
      {error && data && (
        <p role="alert" className="p-3 status-tint status-changes rounded-xl text-xs font-semibold flex flex-wrap items-center justify-between gap-2">
          {error} <button type="button" className="ui-btn ui-btn-secondary h-11" onClick={() => load()}>Retry</button>
        </p>
      )}

      {body()}

      {data && data.pages > 1 && (
        <nav className="flex items-center justify-between gap-2" aria-label="History pages">
          <button type="button" className="ui-btn ui-btn-secondary h-11" disabled={data.page <= 1} onClick={() => setParam({ page: String(data.page - 1) })}>Previous</button>
          <span className="text-sm text-ui-muted">Page {data.page} of {data.pages}</span>
          <button type="button" className="ui-btn ui-btn-secondary h-11" disabled={data.page >= data.pages} onClick={() => setParam({ page: String(data.page + 1) })}>Next</button>
        </nav>
      )}

      {resubmitting && resubmitting.stepId && (
        <StepSubmitDialog
          step={{ _id: resubmitting.stepId, title: resubmitting.title, stageKey: resubmitting.step || '' }}
          resubmit
          onClose={() => setResubmitting(null)}
          onDone={async () => {
            setResubmitting(null);
            setNotice('Resubmitted for review.');
            await refresh();
          }}
        />
      )}
    </div>
  );
};

export default ReviewHubPage;
