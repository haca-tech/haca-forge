import React, { useEffect, useId, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  CalendarCheck,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileEdit,
  Lock,
  MoveRight,
  PauseCircle,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  UserPlus,
  UserX,
  Users,
  X,
} from 'lucide-react';
import { CALENDAR_LIST, formatShortDate, isMonthKey, monthKeyInAppTz, monthPeriod, nextMonthKey, todayKey } from '@mmp/shared';
import { apiFetch } from '../../lib/api';
import { useAccess } from '../../lib/access';
import { statusClass, type StatusTone } from '../../lib/statusTone';
import { useDialogFocus } from '../../lib/useDialogFocus';
import { useSocket } from '../../hooks/useSocket';
import { ReportWorkPanel } from '../reports/ReportWorkPanel';
import { PlannedWork } from './parts/PlannedWork';
import type { PlannedWorkItem } from './parts/types';

/**
 * Dashboard (D2): the leadership "right now" view on GET /api/dashboard/v2 (the reports engine's
 * rules, so its numbers match Reports). Right now cards (each opens its list), Needs attention
 * (this viewer's items, routed by calendar), the In progress board, Coming up and Just completed.
 * A work opens the same work panel as Reports (?work=). Refreshes every 60 s, on window focus and
 * on a new notification, keeping the previous data on screen. Names only; nothing per person.
 * The old dashboard was removed in D4; /dashboard/legacy redirects here.
 *
 * Phase DM: one calendar month at a time (?month=YYYY-MM, default the current IST month, so the
 * view moves on by itself on the 1st). The carried-over line links to the Work list filtered to
 * the earlier months' unfinished steps. The step-limit line is not scoped to the month.
 */

// ── API shapes (GET /api/dashboard/v2) ───────────────────────────────────────

type StepState = 'blocked' | 'paused' | 'locked' | 'waiting_approval' | 'changes_requested' | 'in_progress' | 'not_started' | 'done';

export interface DashStep {
  workId: string;
  stepId: string;
  stage: string;
  topic: string;
  calendar: string;
  ownerName: string | null;
  due: string | null;
  state: StepState;
  overdueDays: number;
  started: string | null;
  locked: boolean;
  waitDays?: number | null;
  reason?: string;
}

export interface DashWork {
  workId: string;
  topic: string;
  calendar: string;
  publishDate: string | null;
  completed?: boolean;
  completedDate?: string;
  day?: 'today' | 'yesterday';
  onTime?: boolean;
  stuckAt?: string | null;
}

export type AttentionKind =
  | 'review'
  | 'plan_approval'
  | 'edit_request'
  | 'delete_request'
  | 'move_request'
  | 'pause_request'
  | 'access_request'
  | 'request_sent_back'
  | 'unowned_step'
  | 'overdue_step'
  | 'post_due';

export interface AttentionItem {
  kind: AttentionKind;
  workId: string | null;
  planId?: string | null;
  stepId: string | null;
  stage: string | null;
  topic: string;
  calendar: string | null;
  ownerName: string | null;
  days: number;
  reason: string;
  link: string;
  readOnly: boolean;
  since: string | null;
}

export interface DashboardV2 {
  generatedAt: string;
  today: string;
  calendar: string;
  rightNow: {
    dueToday: { count: number; list: string };
    overdueNow: { count: number; list: string };
    waitingApproval: { count: number; oldestDays: number | null; list: string };
    blockedOrPaused: { count: number; list: string };
    postingToday: { count: number; completed: number; list: string };
  };
  attention: { items: AttentionItem[]; total: number; readOnly: boolean };
  board: { stages: Array<{ stage: string; count: number; items: DashStep[]; total: number }>; total: number };
  comingUp: { from: string; to: string; steps: { items: DashStep[]; total: number }; posts: { items: DashWork[]; total: number } };
  justCompleted: { today: number; yesterday: number; items: DashWork[] };
  atLimit: number;
  /** Phase DM: the month shown, the current IST month, rows planned for it, steps carried over (current month only). */
  month?: string | null;
  currentMonth?: string;
  planned?: number | null;
  carriedOver?: { count: number } | null;
  /** The Planned work calendar: the works going live in the month (IST day), with their status. */
  plannedWork?: PlannedWorkItem[] | null;
}

interface DashList {
  key: string;
  calendar: string;
  month?: string | null;
  items: Array<DashStep | DashWork>;
  total: number;
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/** 'January 2027' for '2027-01'. */
export function monthLabel(month: string): string {
  return new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(monthPeriod(month).periodStart);
}

/** The month before '2027-01': '2026-12'. */
export function previousMonthKey(month: string): string {
  const start = monthPeriod(month).periodStart;
  return new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
}

export const REFETCH_MS = 60_000;
const date = (key: string | null | undefined) => (key ? formatShortDate(key) : '');
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const STATE_LABEL: Record<StepState, string> = {
  blocked: 'Blocked',
  paused: 'Paused',
  locked: 'Locked',
  waiting_approval: 'Waiting for approval',
  changes_requested: 'Changes requested',
  in_progress: 'In progress',
  not_started: 'Not started',
  done: 'Done',
};
const STATE_TONE: Record<StepState, StatusTone> = {
  blocked: 'blocked',
  paused: 'blocked',
  locked: 'locked',
  waiting_approval: 'waiting',
  changes_requested: 'changes',
  in_progress: 'in-progress',
  not_started: 'not-started',
  done: 'approved',
};

const StateChip: React.FC<{ state: StepState; overdueDays?: number }> = ({ state, overdueDays = 0 }) => (
  <span className="inline-flex flex-wrap items-center gap-1">
    <span className={`status-chip ${statusClass(STATE_TONE[state] || 'not-started')} text-xs font-medium`}>{STATE_LABEL[state] || state}</span>
    {overdueDays > 0 && <span className="status-chip status-blocked text-xs font-medium">{plural(overdueDays, 'day')} overdue</span>}
  </span>
);

const CalDot: React.FC<{ calendar: string | null }> = ({ calendar }) => (calendar ? <span className={`cal-dot cal-${calendar} shrink-0`} aria-hidden="true" /> : null);

const KIND: Record<AttentionKind, { label: string; icon: React.ElementType; action: string }> = {
  review: { label: 'Review', icon: Send, action: 'Review' },
  plan_approval: { label: 'Plan approval', icon: CalendarCheck, action: 'Open plan' },
  edit_request: { label: 'Edit request', icon: FileEdit, action: 'Open request' },
  delete_request: { label: 'Delete request', icon: Trash2, action: 'Open request' },
  move_request: { label: 'Move request', icon: MoveRight, action: 'Open request' },
  pause_request: { label: 'Pause request', icon: PauseCircle, action: 'Decide' },
  access_request: { label: 'Access request', icon: UserPlus, action: 'Open requests' },
  request_sent_back: { label: 'Sent back to you', icon: FileEdit, action: 'Open plan' },
  unowned_step: { label: 'No owner', icon: UserX, action: 'Open work' },
  overdue_step: { label: 'Overdue', icon: AlertTriangle, action: 'Open work' },
  post_due: { label: 'Post due', icon: Clock, action: 'Open work' },
};

/** Where an attention item is handled: a page, or the work panel (`work`). */
export function attentionTarget(item: AttentionItem): { to: string } | { work: string } | null {
  const plan = item.planId ? `/calendar?tab=plans&planId=${encodeURIComponent(item.planId)}` : '/calendar?tab=plans';
  switch (item.kind) {
    case 'review':
      return item.stepId ? { to: `/work/${item.stepId}/review` } : null;
    case 'edit_request':
    case 'delete_request':
      return item.workId ? { to: `/feedback?request=row-${item.workId}` } : null;
    case 'move_request':
      return item.planId ? { to: `/feedback?request=move-${item.planId}` } : null;
    case 'pause_request':
      return { to: '/feedback?tab=pauses' };
    case 'access_request':
      return { to: '/admin/access-requests' };
    case 'plan_approval':
    case 'request_sent_back':
      return { to: plan };
    default:
      return item.workId ? { work: item.workId } : null;
  }
}

/** "Updated just now" / "Updated 3 min ago", ticking every 30 s. */
function useUpdatedText(at: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => setNow(Date.now()), [at]);
  if (!at) return '';
  const min = Math.floor((now - at) / 60_000);
  return min < 1 ? 'Updated just now' : `Updated ${min} min ago`;
}

// ── Pieces ───────────────────────────────────────────────────────────────────

/**
 * A dashboard card with the same head as Planned work: the section title (with an optional count
 * badge beside it) and its notes as chips on the right.
 */
const Section: React.FC<{ title: string; testId: string; count?: React.ReactNode; note?: React.ReactNode; children: React.ReactNode; className?: string }> = ({
  title,
  testId,
  count,
  note,
  children,
  className = '',
}) => (
  <section className={`glass-card p-4 sm:p-6 min-w-0 ${className}`} aria-label={title} data-testid={testId}>
    <div className="flex flex-wrap items-center gap-2 mb-4" data-testid={`${testId}-head`}>
      <h2 className="m-0 flex-1 basis-[180px] flex items-center gap-2 text-ds-section text-ui-ink">
        <span>{title}</span>
        {count}
      </h2>
      {note && <div className="flex flex-wrap items-center gap-2">{note}</div>}
    </div>
    {children}
  </section>
);

/** A note in a card head: an inset chip, like the Planned work totals. */
const HeadChip: React.FC<{ children: React.ReactNode; testId?: string }> = ({ children, testId }) => (
  <span className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-ui-inset text-[13px] font-semibold text-ui-ink whitespace-nowrap" data-testid={testId}>
    {children}
  </span>
);

/** The count beside a card title. Lime when it is work waiting on the viewer. */
const CountBadge: React.FC<{ n: number; accent?: boolean; testId?: string }> = ({ n, accent = false, testId }) => (
  <span
    className={`inline-flex items-center justify-center min-w-[28px] h-7 px-2 rounded-full text-[13px] font-bold tabular-nums ${accent && n > 0 ? 'bg-ui-accent text-ui-accent-ink' : 'bg-ui-inset text-ui-ink'}`}
    data-testid={testId}
  >
    {n}
  </span>
);

const Empty: React.FC<{ text: string; testId: string }> = ({ text, testId }) => (
  <p className="text-sm text-ui-muted py-2" data-testid={testId}>
    {text}
  </p>
);

const Skeleton: React.FC<{ rows?: number; testId?: string }> = ({ rows = 3, testId }) => (
  <div className="space-y-2" role="status" aria-busy="true" aria-label="Loading" data-testid={testId}>
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="animate-pulse rounded-ui-inner bg-ui-inset h-11" />
    ))}
  </div>
);

/** A work line you can open (the whole line is the button). */
const WorkButton: React.FC<{ onOpen: () => void; testId: string; label: string; children: React.ReactNode; className?: string }> = ({ onOpen, testId, label, children, className = '' }) => (
  <button
    type="button"
    onClick={onOpen}
    aria-label={label}
    data-testid={testId}
    className={`w-full min-h-[44px] text-left rounded-ui-inner border border-ui-line bg-ui-inset hover:bg-ui-card-hover px-3 py-2 min-w-0 transition-colors ${className}`}
  >
    {children}
  </button>
);

const CARDS: Array<{ key: keyof DashboardV2['rightNow']; title: string }> = [
  { key: 'dueToday', title: 'Due today' },
  { key: 'overdueNow', title: 'Overdue now' },
  { key: 'waitingApproval', title: 'Waiting approval' },
  { key: 'blockedOrPaused', title: 'Blocked or paused' },
  { key: 'postingToday', title: 'Posting today' },
];

function RightNow({ data, onOpen }: { data: DashboardV2 | undefined; onOpen: (key: string, title: string) => void }) {
  return (
    <div className="grid grid-cols-1 min-[360px]:grid-cols-2 lg:grid-cols-5 gap-3" data-testid="right-now">
      {CARDS.map(({ key, title }) => {
        const card = data?.rightNow[key];
        const sub =
          key === 'waitingApproval' && data && data.rightNow.waitingApproval.oldestDays !== null && data.rightNow.waitingApproval.count > 0
            ? `oldest ${plural(data.rightNow.waitingApproval.oldestDays, 'day')}`
            : key === 'postingToday' && data
              ? `${data.rightNow.postingToday.completed} posted`
              : key === 'overdueNow'
                ? 'steps past their due day'
                : 'steps';
        return (
          <button
            key={key}
            type="button"
            disabled={!card}
            onClick={() => card && onOpen(card.list, title)}
            className="glass-card p-4 text-left min-w-0 min-h-[44px] hover:ring-2 hover:ring-ui-line focus-visible:ring-2 transition"
            data-testid={`card-${key}`}
          >
            <span className="block text-[13px] font-medium text-ui-muted">{title}</span>
            <span className="block text-[28px] leading-tight font-extrabold tracking-[-0.02em] text-ui-ink mt-1" data-testid={`card-${key}-value`}>
              {card ? card.count : '–'}
            </span>
            <span className="block text-[13px] text-ui-muted mt-0.5" data-testid={`card-${key}-sub`}>
              {card ? sub : ''}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** The list behind a right-now card (GET /api/dashboard/v2/list). */
function ListDrawer({ listKey, title, calendar, month, onClose, onOpenWork }: { listKey: string; title: string; calendar: string; month: string; onClose: () => void; onOpenWork: (id: string) => void }) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  useDialogFocus(panelRef, true, onClose, { initialFocusRef: closeRef });
  const q = useQuery({
    queryKey: ['dashboard-v2-list', listKey, calendar, month],
    queryFn: async () =>
      (await apiFetch<{ data: DashList }>(`/api/dashboard/v2/list?key=${encodeURIComponent(listKey)}&calendar=${encodeURIComponent(calendar)}&month=${encodeURIComponent(month)}`)).data,
  });
  const items = q.data?.items ?? [];
  return (
    <div className="fixed inset-0 z-50 overflow-hidden ui-scrim" data-testid="list-drawer">
      <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />
      <div className="absolute inset-y-0 right-0 w-full sm:max-w-xl flex sm:pl-10 pointer-events-none">
        <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId} className="w-full ui-drawer sm:rounded-l-ui-panel overflow-hidden pointer-events-auto flex flex-col h-full">
          <div className="p-4 sm:p-5 border-b border-ui-line flex items-start justify-between gap-3 shrink-0">
            <div className="min-w-0">
              <p className="text-xs text-ui-muted font-medium">{monthLabel(month)}</p>
              <h2 id={titleId} className="text-lg font-extrabold text-ui-ink tracking-tight">
                {title}
                {q.data ? ` (${q.data.total})` : ''}
              </h2>
            </div>
            <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" className="ui-icon-btn w-11 h-11 shrink-0" data-testid="list-close">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-5">
            {q.isError ? (
              <div role="alert" className="space-y-3" data-testid="list-error">
                <p className="text-sm text-ui-ink">Could not load the list.</p>
                <button type="button" className="ui-btn ui-btn-primary h-11" onClick={() => q.refetch()}>
                  Try again
                </button>
              </div>
            ) : q.isLoading ? (
              <Skeleton rows={5} testId="list-loading" />
            ) : items.length === 0 ? (
              <Empty text="Nothing here right now." testId="list-empty" />
            ) : (
              <ul className="space-y-2" data-testid="list-items">
                {items.map((it) => {
                  const step = 'stepId' in it ? (it as DashStep) : null;
                  const work = it as DashWork;
                  return (
                    <li key={step ? step.stepId : work.workId}>
                      <WorkButton onOpen={() => onOpenWork(it.workId)} testId="list-row" label={`Open ${it.topic}`}>
                        <span className="flex items-center gap-1.5 text-sm font-semibold text-ui-ink min-w-0">
                          <CalDot calendar={it.calendar} />
                          <span className="break-words line-clamp-2">{it.topic}</span>
                        </span>
                        {step ? (
                          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-ui-muted">
                            <span>{step.stage}</span>
                            <span>{step.ownerName || 'No owner'}</span>
                            {step.due && <span>Due {date(step.due)}</span>}
                            <StateChip state={step.state} overdueDays={step.overdueDays} />
                          </span>
                        ) : (
                          <span className="mt-1 flex flex-wrap items-center gap-x-2 text-[13px] text-ui-muted">
                            <span>Publish {date(work.publishDate)}</span>
                            <span>{work.completed ? 'Posted' : work.stuckAt || 'Not posted yet'}</span>
                          </span>
                        )}
                      </WorkButton>
                    </li>
                  );
                })}
              </ul>
            )}
            {q.data && q.data.total > items.length && (
              <p className="text-[13px] text-ui-muted mt-3" data-testid="list-more">
                Showing {items.length} of {q.data.total}.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Attention({ data, readOnly, onOpenWork }: { data: DashboardV2['attention']; readOnly: boolean; onOpenWork: (id: string) => void }) {
  const navigate = useNavigate();
  if (data.items.length === 0) return <Empty text="Nothing needs your attention" testId="attention-empty" />;
  const more = data.total - data.items.length;
  return (
    <>
      <ul className="divide-y divide-ui-line ds-scroll max-h-[420px] pr-2 -mr-2" data-testid="attention-list">
        {data.items.map((item, i) => {
          const meta = KIND[item.kind] || KIND.overdue_step;
          const Icon = meta.icon;
          const target = attentionTarget(item);
          const showButton = !readOnly && !item.readOnly && target;
          return (
            <li key={`${item.kind}-${item.stepId || item.workId || item.planId || i}`} className="py-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 min-w-0" data-testid="attention-item" data-kind={item.kind}>
              <span className="flex items-start gap-3 min-w-0 flex-1">
                <span className="w-9 h-9 rounded-ui-inner bg-ui-inset flex items-center justify-center shrink-0" title={meta.label}>
                  <Icon className="w-4 h-4 text-ui-ink" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-sm font-semibold text-ui-ink min-w-0">
                    <CalDot calendar={item.calendar} />
                    <span className="break-words line-clamp-2">
                      {item.topic || meta.label}
                      {item.stage ? ` · ${item.stage}` : ''}
                    </span>
                  </span>
                  <span className="mt-0.5 flex flex-wrap gap-x-2 text-[13px] text-ui-muted">
                    <span className="font-medium text-ui-text">{meta.label}</span>
                    {item.ownerName && <span>{item.ownerName}</span>}
                    {item.days > 0 && <span>{plural(item.days, 'day')}</span>}
                  </span>
                  {item.reason && <span className="block text-[13px] text-ui-muted break-words line-clamp-2">{item.reason}</span>}
                </span>
              </span>
              {showButton && (
                <button
                  type="button"
                  className="ui-btn ui-btn-secondary h-11 px-4 shrink-0 self-start sm:self-auto"
                  data-testid="attention-action"
                  onClick={() => ('work' in target ? onOpenWork(target.work) : navigate(target.to))}
                >
                  {meta.action}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {more > 0 && (
        <p className="text-[13px] text-ui-muted mt-2" data-testid="attention-more">
          {more} more not shown.
        </p>
      )}
    </>
  );
}

function StepCard({ s, onOpen, testId }: { s: DashStep; onOpen: () => void; testId: string }) {
  return (
    <WorkButton onOpen={onOpen} testId={testId} label={`Open ${s.topic}, ${s.stage}`}>
      <span className="block text-sm font-semibold text-ui-ink break-words line-clamp-2">{s.topic}</span>
      <span className="mt-1 block text-[13px] text-ui-muted">{s.ownerName || 'No owner'}</span>
      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-ui-muted">
        {s.due && <span>Due {date(s.due)}</span>}
        {s.started && <span>Started {date(s.started)}</span>}
      </span>
      <span className="mt-1.5 block">
        <StateChip state={s.state} overdueDays={s.overdueDays} />
      </span>
    </WorkButton>
  );
}

function Board({ board, onOpenWork }: { board: DashboardV2['board']; onOpenWork: (id: string) => void }) {
  if (board.total === 0) return <Empty text="No steps in progress." testId="board-empty" />;
  return (
    // The columns scroll sideways inside the section, never the page.
    <div className="overflow-x-auto -mx-1 px-1 pb-2" data-testid="board-scroll">
      <div className="grid grid-flow-col auto-cols-[minmax(180px,1fr)] gap-3">
        {board.stages.map((col) => (
          <div key={col.stage} className="min-w-0" data-testid={`board-col-${col.stage}`}>
            <h3 className="text-sm font-semibold text-ui-ink mb-2.5 flex items-center gap-2">
              <span>{col.stage}</span>
              <span className={`inline-flex items-center justify-center min-w-[24px] h-6 px-1.5 rounded-full text-xs font-bold tabular-nums ${col.count > 0 ? 'bg-ui-ink text-white' : 'bg-ui-inset text-ui-muted'}`} data-testid={`board-count-${col.stage}`}>
                {col.count}
              </span>
            </h3>
            {col.items.length === 0 ? (
              <p className="m-0 text-[13px] text-ui-muted text-center py-4 rounded-ui-inner border border-dashed border-ui-line-mid">None</p>
            ) : (
              <ul className="space-y-2 ds-scroll max-h-[360px] pr-1.5 -mr-1.5" data-testid={`board-list-${col.stage}`}>
                {col.items.map((s) => (
                  <li key={s.stepId}>
                    <StepCard s={s} onOpen={() => onOpenWork(s.workId)} testId="board-card" />
                  </li>
                ))}
              </ul>
            )}
            {col.count > col.items.length && (
              <p className="text-[13px] text-ui-muted mt-2" data-testid={`board-more-${col.stage}`}>
                +{col.count - col.items.length} more
              </p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function ComingUp({ data, onOpenWork }: { data: DashboardV2['comingUp']; onOpenWork: (id: string) => void }) {
  const days: string[] = [];
  for (const s of data.steps.items) if (s.due && !days.includes(s.due)) days.push(s.due);
  for (const p of data.posts.items) if (p.publishDate && !days.includes(p.publishDate)) days.push(p.publishDate);
  days.sort();
  if (days.length === 0) return <Empty text="Nothing due in the next 3 days." testId="coming-empty" />;
  const more = data.steps.total - data.steps.items.length + (data.posts.total - data.posts.items.length);
  return (
    <div className="space-y-4 ds-scroll max-h-[360px] pr-2 -mr-2" data-testid="coming-days">
      {days.map((d) => (
        <div key={d} data-testid="coming-day">
          <h3 className="text-[13px] font-semibold text-ui-muted mb-2">{date(d)}</h3>
          <ul className="space-y-2">
            {data.posts.items
              .filter((p) => p.publishDate === d)
              .map((p) => (
                <li key={`post-${p.workId}`}>
                  <WorkButton onOpen={() => onOpenWork(p.workId)} testId="coming-post" label={`Open ${p.topic}`}>
                    <span className="flex items-center gap-1.5 text-sm font-semibold text-ui-ink min-w-0">
                      <CalDot calendar={p.calendar} />
                      <span className="break-words line-clamp-2">{p.topic}</span>
                    </span>
                    <span className="text-[13px] text-ui-muted">{p.completed ? 'Goes live (already posted)' : 'Goes live'}</span>
                  </WorkButton>
                </li>
              ))}
            {data.steps.items
              .filter((s) => s.due === d)
              .map((s) => (
                <li key={s.stepId}>
                  <WorkButton onOpen={() => onOpenWork(s.workId)} testId="coming-step" label={`Open ${s.topic}, ${s.stage}`}>
                    <span className="flex items-center gap-1.5 text-sm font-semibold text-ui-ink min-w-0">
                      <CalDot calendar={s.calendar} />
                      <span className="break-words line-clamp-2">
                        {s.topic} · {s.stage}
                      </span>
                    </span>
                    <span className="flex flex-wrap items-center gap-x-2 text-[13px] text-ui-muted">
                      <span>{s.ownerName || 'No owner'}</span>
                      {s.locked && (
                        <span className="inline-flex items-center gap-1" data-testid="coming-locked">
                          <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                          Waiting on an earlier step
                        </span>
                      )}
                    </span>
                  </WorkButton>
                </li>
              ))}
          </ul>
        </div>
      ))}
      {more > 0 && <p className="text-[13px] text-ui-muted">{more} more not shown.</p>}
    </div>
  );
}

function JustCompleted({ data, onOpenWork }: { data: DashboardV2['justCompleted']; onOpenWork: (id: string) => void }) {
  if (data.items.length === 0) return <Empty text="Nothing completed today or yesterday." testId="done-empty" />;
  return (
    <div className="space-y-4 ds-scroll max-h-[360px] pr-2 -mr-2" data-testid="done-list">
      {(['today', 'yesterday'] as const).map((day) => {
        const list = data.items.filter((w) => w.day === day);
        if (!list.length) return null;
        return (
          <div key={day} data-testid={`done-${day}`}>
            <h3 className="text-[13px] font-semibold text-ui-muted mb-2">{day === 'today' ? 'Today' : 'Yesterday'}</h3>
            <ul className="space-y-2">
              {list.map((w) => (
                <li key={w.workId}>
                  <WorkButton onOpen={() => onOpenWork(w.workId)} testId="done-row" label={`Open ${w.topic}`}>
                    <span className="flex items-center gap-1.5 text-sm font-semibold text-ui-ink min-w-0">
                      <CalDot calendar={w.calendar} />
                      <span className="break-words line-clamp-2">{w.topic}</span>
                    </span>
                    <span className={`status-chip ${w.onTime ? 'status-approved' : 'status-changes'} text-xs font-medium mt-1`}>{w.onTime ? 'On time' : 'Late'}</span>
                  </WorkButton>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

// ── The page ─────────────────────────────────────────────────────────────────

export const DashboardPage: React.FC = () => {
  const access = useAccess();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const calendarParam = params.get('calendar') || 'all';
  const calendar = calendarParam === 'all' || CALENDAR_LIST.some((c) => c.key === calendarParam) ? calendarParam : 'all';
  // The month: ?month= when valid (up to next month), else the current IST month. Read on each
  // render, so an open page moves to the new month after midnight on the 1st.
  const currentMonth = monthKeyInAppTz(new Date());
  const monthParam = params.get('month');
  const month = monthParam && isMonthKey(monthParam) && monthParam <= nextMonthKey(currentMonth) ? monthParam : currentMonth;
  const isCurrentMonth = month === currentMonth;
  const workId = params.get('work');
  const [drawer, setDrawer] = useState<{ key: string; title: string } | null>(null);

  const q = useQuery({
    queryKey: ['dashboard-v2', calendar, month],
    queryFn: async () => (await apiFetch<{ data: DashboardV2 }>(`/api/dashboard/v2?calendar=${encodeURIComponent(calendar)}&month=${encodeURIComponent(month)}`)).data,
    refetchInterval: REFETCH_MS,
    refetchOnWindowFocus: true,
    placeholderData: keepPreviousData,
    enabled: !access.isOwnScope,
  });
  const { refetch } = q;

  // A new notification (a submission, a request, a decision) refreshes the view.
  const { on, isConnected } = useSocket();
  useEffect(() => on('notification:new', () => void refetch()), [on, isConnected, refetch]);

  const updated = useUpdatedText(q.dataUpdatedAt);

  // The work panel: ?work= (pushed, so Back closes it), as on Reports.
  const openedHere = useRef(false);
  const openWork = (id: string) => {
    setDrawer(null);
    const next = new URLSearchParams(params);
    next.set('work', id);
    openedHere.current = true;
    setParams(next);
  };
  const closeWork = () => {
    if (openedHere.current) {
      openedHere.current = false;
      navigate(-1);
      return;
    }
    const next = new URLSearchParams(params);
    next.delete('work');
    setParams(next, { replace: true });
  };
  const setCalendar = (value: string) => {
    const next = new URLSearchParams(params);
    if (value === 'all') next.delete('calendar');
    else next.set('calendar', value);
    setParams(next);
  };
  const setMonth = (value: string) => {
    const next = new URLSearchParams(params);
    if (value === currentMonth) next.delete('month');
    else next.set('month', value);
    setParams(next);
  };

  // Workers keep landing on My Work (their section comes in D3).
  if (access.isOwnScope) return <Navigate to="/my-work" replace />;

  const data = q.data;
  const readOnly = access.isReadOnly || Boolean(data?.attention.readOnly);
  const canPlan = access.can('calendar.plan') && !access.isSuperuser;
  const canWorkload = access.can('people.view');

  return (
    <div className="space-y-4 sm:space-y-5 max-w-[1400px] mx-auto w-full min-w-0 overflow-x-hidden" data-testid="dashboard-v2">
      <header className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[28px] sm:text-[32px] leading-tight font-extrabold tracking-[-0.02em] text-ui-ink">Dashboard</h1>
          <p className="mt-1 text-[15px] text-ui-muted" data-testid="dashboard-subtitle">
            What is happening in {monthLabel(month)}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2 min-w-0">
          <div className="min-w-0" role="group" aria-label="Month">
            <div className="flex items-center gap-1">
              <button type="button" className="ui-icon-btn w-11 h-11" onClick={() => setMonth(previousMonthKey(month))} aria-label={`Previous month, ${monthLabel(previousMonthKey(month))}`} data-testid="month-prev">
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              </button>
              <span className="min-w-[9.5rem] h-11 inline-flex items-center justify-center text-sm font-semibold text-ui-ink tabular-nums" aria-live="polite" data-testid="month-label">
                {monthLabel(month)}
              </span>
              <button
                type="button"
                className="ui-icon-btn w-11 h-11 disabled:opacity-40 disabled:cursor-not-allowed"
                onClick={() => setMonth(nextMonthKey(month))}
                disabled={month >= nextMonthKey(currentMonth)}
                aria-label={`Next month, ${monthLabel(nextMonthKey(month))}`}
                data-testid="month-next"
              >
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
              {!isCurrentMonth && (
                <button type="button" className="ui-btn ui-btn-secondary h-11 px-3" onClick={() => setMonth(currentMonth)} data-testid="month-current">
                  This month
                </button>
              )}
            </div>
          </div>
          <label className="text-[13px] font-medium text-ui-muted space-y-1 min-w-0 w-full min-[420px]:w-auto">
            <span>Calendar</span>
            <select className="ui-select h-11 w-full min-[420px]:w-56" value={calendar} onChange={(e) => setCalendar(e.target.value)} data-testid="filter-calendar">
              <option value="all">All calendars</option>
              {CALENDAR_LIST.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <span className="text-[13px] text-ui-muted h-11 inline-flex items-center" data-testid="updated" aria-live="polite">
            {updated}
          </span>
          <button type="button" className="ui-btn ui-btn-secondary h-11 px-3" onClick={() => void refetch()} aria-label="Refresh" data-testid="refresh">
            <RefreshCw className={`w-4 h-4 ${q.isFetching ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
          {canPlan && (
            <button type="button" className="ui-btn ui-btn-primary h-11 px-4" onClick={() => navigate('/calendar?tab=plans&new=individual')} data-testid="new-plan">
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>New plan</span>
            </button>
          )}
        </div>
      </header>

      {q.isError && !data ? (
        <div className="glass-card p-5 space-y-3" role="alert" data-testid="dashboard-error">
          <p className="text-sm text-ui-ink">Could not load the dashboard.</p>
          <button type="button" className="ui-btn ui-btn-primary h-11" onClick={() => void refetch()} data-testid="dashboard-retry">
            Try again
          </button>
        </div>
      ) : (
        <>
          {q.isError && data && (
            <p className="text-[13px] text-ui-muted" role="status" data-testid="dashboard-stale">
              Could not refresh; showing the last figures.
            </p>
          )}
          <RightNow data={data} onOpen={(key, title) => setDrawer({ key, title })} />

          {/* One line under the cards, its height kept so switching months does not move the page:
              the empty-month note, the carried-over line (current month only) and the step-limit line. */}
          <div className="min-h-[44px] flex flex-wrap items-center gap-x-6 gap-y-1" data-testid="month-notes">
            {data && data.month === month && data.planned === 0 && (
              <p className="text-sm text-ui-muted" data-testid="month-empty">
                No work planned for {monthLabel(month)} yet.
              </p>
            )}
            {data && isCurrentMonth && data.month === month && (data.carriedOver?.count ?? 0) > 0 && (
              <p className="text-sm text-ui-muted" data-testid="carried-over">
                {data.carriedOver!.count} unfinished from earlier months ·{' '}
                <Link
                  to={`/work?carriedOver=${month}${calendar === 'all' ? '' : `&calendar=${encodeURIComponent(calendar)}`}`}
                  className="inline-flex items-center min-h-[44px] font-semibold text-ui-ink underline-offset-2 hover:underline"
                  data-testid="carried-over-view"
                >
                  View
                </Link>
              </p>
            )}
            {data && data.atLimit > 0 && canWorkload && (
              <Link to="/workload" className="inline-flex items-center gap-2 min-h-[44px] text-sm font-semibold text-ui-ink underline-offset-2 hover:underline" data-testid="at-limit">
                <Users className="w-4 h-4" aria-hidden="true" />
                {data.atLimit} {data.atLimit === 1 ? 'person is' : 'people are'} at their step limit
              </Link>
            )}
          </div>

          <PlannedWork
            month={month}
            today={data?.today || todayKey(new Date())}
            items={data && data.month === month ? (data.plannedWork ?? []) : null}
            loading={q.isLoading}
            error={q.isError}
            onRetry={() => void refetch()}
            onOpenWork={openWork}
          />

          <Section title="Needs attention" testId="section-attention" count={data && data.attention.total > 0 ? <CountBadge n={data.attention.total} accent testId="attention-total" /> : undefined}>
            {data ? <Attention data={data.attention} readOnly={readOnly} onOpenWork={openWork} /> : <Skeleton testId="attention-loading" />}
          </Section>

          <Section title="In progress" testId="section-board" note={data ? <HeadChip testId="board-total">{plural(data.board.total, 'step')}</HeadChip> : undefined}>
            {data ? <Board board={data.board} onOpenWork={openWork} /> : <Skeleton testId="board-loading" />}
          </Section>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
            <Section title="Coming up" testId="section-coming" note={<HeadChip>Next 3 days</HeadChip>}>
              {data ? <ComingUp data={data.comingUp} onOpenWork={openWork} /> : <Skeleton testId="coming-loading" />}
            </Section>
            <Section
              title="Just completed"
              testId="section-done"
              note={
                data ? (
                  <>
                    <HeadChip testId="done-today-count">{data.justCompleted.today} today</HeadChip>
                    <HeadChip testId="done-yesterday-count">{data.justCompleted.yesterday} yesterday</HeadChip>
                  </>
                ) : undefined
              }
            >
              {data ? <JustCompleted data={data.justCompleted} onOpenWork={openWork} /> : <Skeleton testId="done-loading" />}
            </Section>
          </div>
        </>
      )}

      {drawer && <ListDrawer listKey={drawer.key} title={drawer.title} calendar={calendar} month={month} onClose={() => setDrawer(null)} onOpenWork={openWork} />}
      {workId && <ReportWorkPanel workId={workId} onClose={closeWork} />}
    </div>
  );
};

export default DashboardPage;
