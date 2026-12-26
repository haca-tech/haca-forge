import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Area, CartesianGrid, Cell, ComposedChart, Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown, Download, Printer, Search, X } from 'lucide-react';
import {
  CALENDAR_LIST,
  REPORT_STATUS_BUCKETS,
  REPORT_STATUS_LABELS,
  formatShortDate,
  reportExportFileName,
  todayKey,
  type ReportPeriod,
  type ReportResult,
  type ReportStatusBucket,
  type ReportWork,
  type StuckAt,
} from '@mmp/shared';
import { apiDownload, apiFetch } from '../../lib/api';
import { useAccess } from '../../lib/access';
import { statusClass } from '../../lib/statusTone';
import { useMediaQuery } from '../calendar/plan-grid/useMediaQuery';
import { CHART_AXIS, CHART_COLORS } from './chartTheme';
import { BUCKET_TONE, ReportWorkPanel } from './ReportWorkPanel';
import { ReworkCard } from './reworkKit';
import type { ReworkCoachingNote, ReworkDetail } from '@mmp/shared';

export { BUCKET_TONE };

/**
 * The report kit (R2, shared since R4): everything on the reports engine (GET /api/reports/v2) that
 * /reports and the profile Report tab both show. Every figure comes from the API as is; the views
 * only lay it out. All filters live in the URL, so a reload or a shared link shows the same report.
 * Names only, never contact details; no totals per person.
 */

export type PeriodType = 'week' | 'month' | 'year';
const PERIODS: { id: PeriodType; label: string; current: string }[] = [
  { id: 'week', label: 'Weekly', current: 'This week' },
  { id: 'month', label: 'Monthly', current: 'This month' },
  { id: 'year', label: 'Yearly', current: 'This year' },
];
const SORTS = [
  { id: 'publish', label: 'Publish date (earliest first)' },
  { id: 'publish_desc', label: 'Publish date (latest first)' },
  { id: 'delay', label: 'Most days late or overdue' },
  { id: 'reworks', label: 'Most reworks first' },
] as const;
export const PAGE_SIZE = 50;

export interface ReportV2Data {
  period: ReportPeriod;
  filters: { period: PeriodType; date: string; calendar: string; person: string; personName: string | null; status: string; delay: string; q: string; sort: string; rework?: string };
  people: { id: string; name: string }[];
  summary: ReportResult['summary'];
  statusBreakdown: ReportResult['statusBreakdown'];
  byCalendar: ReportResult['byCalendar'];
  trend: ReportResult['trend'];
  delayReasons: ReportResult['delayReasons'];
  works: { items: ReportWork[]; total: number; page: number; limit: number };
  /** One person only (R4). */
  quality?: ReportQuality | null;
  /** One person only: their reworks in the period (the profile's "View details"). */
  reworkDetails?: ReworkDetail[];
  /** Leaders only, someone else's report: the needs-coaching note (null when it does not apply). */
  coaching?: ReworkCoachingNote | null;
}

export interface ReportV2Filters {
  period: PeriodType;
  date: string;
  calendar: string;
  person: string;
  status: string;
  delay: string;
  q: string;
  sort: string;
  /** 'has': only works with a rework in the period. */
  rework: string;
  page: number;
}

const isPeriod = (v: string | null): v is PeriodType => v === 'week' || v === 'month' || v === 'year';
const isDay = (v: string | null): v is string => Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v));

/** The filters from the URL, with the defaults: this week, every calendar, everyone. */
export function readReportV2Filters(params: URLSearchParams, now: Date = new Date()): ReportV2Filters {
  const page = Number(params.get('page'));
  const sort = params.get('sort');
  const status = params.get('status');
  return {
    period: isPeriod(params.get('period')) ? (params.get('period') as PeriodType) : 'week',
    date: isDay(params.get('date')) ? (params.get('date') as string) : todayKey(now),
    calendar: params.get('calendar') || 'all',
    person: params.get('person') || 'all',
    status: status && (REPORT_STATUS_BUCKETS as readonly string[]).includes(status) ? status : 'all',
    delay: params.get('delay') || 'all',
    q: params.get('q') || '',
    sort: SORTS.some((s) => s.id === sort) ? (sort as string) : 'publish',
    rework: params.get('rework') === 'has' ? 'has' : 'all',
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
}

/** The API query for the filters (the table filters only when set). */
/** The filters for an export or a print view: everything but the page (R5). */
export function reportExportQuery(f: ReportV2Filters, { withPerson = true }: { withPerson?: boolean } = {}): string {
  const q = new URLSearchParams({ period: f.period, date: f.date, calendar: f.calendar });
  if (withPerson) q.set('person', f.person);
  if (f.status !== 'all') q.set('status', f.status);
  if (f.delay !== 'all') q.set('delay', f.delay);
  if (f.q) q.set('q', f.q);
  if (f.sort !== 'publish') q.set('sort', f.sort);
  if (f.rework === 'has') q.set('rework', 'has');
  return q.toString();
}

export const calendarNameOf = (key: string) => (key === 'all' ? 'All calendars' : CALENDAR_LIST.find((c) => c.key === key)?.name || key);

export function reportV2Query(f: ReportV2Filters): string {
  const q = new URLSearchParams({ period: f.period, date: f.date, calendar: f.calendar, person: f.person, page: String(f.page), limit: String(PAGE_SIZE) });
  if (f.status !== 'all') q.set('status', f.status);
  if (f.delay !== 'all') q.set('delay', f.delay);
  if (f.q) q.set('q', f.q);
  if (f.sort !== 'publish') q.set('sort', f.sort);
  if (f.rework === 'has') q.set('rework', 'has');
  return q.toString();
}

export const BUCKET_FILL: Record<ReportStatusBucket, string> = {
  completed_on_time: '#4f9a73',
  completed_late: '#8b2d2a',
  overdue: CHART_COLORS.c,
  waiting_approval: '#c79a3e',
  in_progress: CHART_COLORS.a,
  not_started: '#8a93a3',
  awaiting_plan_approval: '#d3d8e1',
};

const STATE_TEXT: Record<StuckAt['state'], string> = {
  not_started_overdue: 'not started, overdue',
  in_progress_overdue: 'in progress, overdue',
  waiting_approval: 'waiting for approval',
  changes_requested: 'changes requested',
  blocked: 'blocked',
  paused: 'paused',
  locked: 'locked',
};
const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;

export function currentText(w: ReportWork): string {
  if (w.current) {
    const owner = w.current.ownerName || 'Unassigned';
    const days_ = w.current.days > 0 ? ` (${days(w.current.days)})` : '';
    return `${w.current.stageKey} · ${owner}: ${STATE_TEXT[w.current.state] || w.current.state}${days_}`;
  }
  if (w.bucket === 'completed_on_time' || w.bucket === 'completed_late') return w.completedDate ? `Done ${formatShortDate(w.completedDate)}` : 'Done';
  if (w.bucket === 'awaiting_plan_approval') return 'Plan not approved yet';
  return 'On track';
}
export function delayText(w: ReportWork): string {
  if (w.daysLate > 0) return `${days(w.daysLate)} late`;
  if (w.daysOverdue > 0) return `${days(w.daysOverdue)} overdue`;
  return '—';
}

// ───────────────────────────── Small parts ─────────────────────────────

const Skeleton: React.FC<{ className?: string }> = ({ className = '' }) => <div className={`animate-pulse rounded-2xl bg-ui-ink/[0.06] ${className}`} aria-hidden="true" />;

const Card: React.FC<{ title: string; value: React.ReactNode; testId: string; children?: React.ReactNode }> = ({ title, value, testId, children }) => (
  <section className="glass-card p-4 sm:p-5 min-w-0" data-testid={testId} aria-label={title}>
    <h2 className="text-[13px] font-medium text-ui-muted">{title}</h2>
    <div className="text-[28px] sm:text-[32px] leading-tight font-extrabold tracking-[-0.02em] text-ui-ink mt-1" data-testid={`${testId}-value`}>
      {value}
    </div>
    <div className="text-[13px] text-ui-muted mt-1 space-y-0.5 break-words">{children}</div>
  </section>
);

const Figure: React.FC<{ n: number; label: string; testId?: string }> = ({ n, label, testId }) => (
  <span data-testid={testId}>
    <span className="font-semibold text-ui-text">{n}</span> {label}
  </span>
);

/** Person filter: a searchable list of names (from the report itself; names only). */
const PersonPicker: React.FC<{ value: string; name: string | null; people: { id: string; name: string }[]; onChange: (id: string) => void }> = ({ value, name, people, onChange }) => {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  const shown = people.filter((p) => p.name.toLowerCase().includes(text.trim().toLowerCase()));
  const pick = (id: string) => {
    onChange(id);
    setOpen(false);
    setText('');
  };
  const label = value === 'all' ? 'Everyone' : name || people.find((p) => p.id === value)?.name || 'One person';
  return (
    <div className="relative min-w-0" ref={box}>
      <button
        type="button"
        className="ui-select h-11 w-full text-left truncate"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        data-testid="filter-person"
      >
        {label}
      </button>
      {open && (
        <div className="absolute z-30 mt-1 w-full min-w-[220px] max-w-[calc(100vw-2rem)] glass-card p-2 shadow-lg bg-ui-card" data-testid="person-menu">
          <input
            autoFocus
            className="ui-input h-11 w-full"
            placeholder="Search names"
            aria-label="Search names"
            value={text}
            onChange={(e) => setText(e.target.value)}
            data-testid="person-search"
          />
          <ul role="listbox" aria-label="People" className="max-h-64 overflow-y-auto mt-2">
            {[{ id: 'all', name: 'Everyone' }, ...shown].map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={p.id === value}
                  className={`w-full text-left px-3 min-h-[44px] rounded-xl text-sm hover:bg-ui-ink/[0.05] ${p.id === value ? 'font-semibold text-ui-ink' : 'text-ui-text'}`}
                  onClick={() => pick(p.id)}
                >
                  {p.name}
                </button>
              </li>
            ))}
            {shown.length === 0 && <li className="px-3 py-2 text-sm text-ui-muted">No names match</li>}
          </ul>
        </div>
      )}
    </div>
  );
};

// ───────────────────────────── Sections (shared by /reports and the profile Report tab) ─────────────────────────────

export interface ReportKitCtx {
  data: ReportV2Data;
  filters: ReportV2Filters;
  update: (changes: Partial<Record<keyof ReportV2Filters, string>>) => void;
  narrow: boolean;
  openWork: (id: string) => void;
  rowKeys: (id: string) => (e: React.KeyboardEvent) => void;
  search: string;
  setSearch: (v: string) => void;
  tableBusy: boolean;
  pages: number;
  donut: ReportV2Data['statusBreakdown'];
  chips: ReportV2Data['delayReasons']['byCategory'];
}

/** Planned, Completed, Pending and Late / Overdue now: the API values as given. */
export function SummaryCards({ data }: { data: Pick<ReportV2Data, 'summary'> }) {
  const s = data.summary;
  const pct = s.approved > 0 ? Math.round((s.completed / s.approved) * 100) : null;
  return (
    <div className="grid grid-cols-1 min-[360px]:grid-cols-2 lg:grid-cols-4 gap-3" data-testid="summary-cards">
      <Card title="Planned" value={s.planned} testId="card-planned">
        <div className="flex flex-wrap gap-x-2">
          <Figure n={s.approved} label="approved" testId="card-planned-approved" />
          <Figure n={s.awaitingPlanApproval} label="awaiting plan approval" testId="card-planned-awaiting" />
        </div>
      </Card>
      <Card title="Completed" value={s.completed} testId="card-completed">
        <div className="flex flex-wrap gap-x-2">
          <Figure n={s.onTime} label="on time" testId="card-completed-ontime" />
          <span aria-hidden="true">·</span>
          <Figure n={s.late} label="late" testId="card-completed-late" />
        </div>
        {pct !== null && <div data-testid="card-completed-pct">{pct}% of approved</div>}
      </Card>
      <Card title="Pending" value={s.pending} testId="card-pending">
        <div className="flex flex-wrap gap-x-2">
          <Figure n={s.pendingBreakdown.overdue} label="overdue" testId="card-pending-overdue" />
          <Figure n={s.pendingBreakdown.waitingApproval} label="waiting approval" testId="card-pending-waiting" />
          <Figure n={s.pendingBreakdown.inProgress} label="in progress" testId="card-pending-progress" />
          <Figure n={s.pendingBreakdown.notStarted} label="not started" testId="card-pending-notstarted" />
        </div>
        <div className={s.stuck > 0 ? 'text-ui-ink font-semibold' : ''} data-testid="card-pending-stuck">
          {s.stuck} stuck
        </div>
      </Card>
      <Card title="Late / Overdue now" value={s.lateOverdueNow.overdueWorks} testId="card-late">
        <div data-testid="card-late-overdue-works">overdue works</div>
        <div className="flex flex-wrap gap-x-2">
          <Figure n={s.lateOverdueNow.completedLate} label="completed late" testId="card-late-completed" />
          <Figure n={s.lateOverdueNow.overdueSteps} label="overdue steps" testId="card-late-overdue-steps" />
        </div>
      </Card>
    </div>
  );
}

/** The trend (planned, completed, on time) and the status donut; a slice filters the works. */
export function ChartsRow({ ctx }: { ctx: ReportKitCtx }) {
  const { data, filters, update, donut } = ctx;
  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
      <figure className="glass-card p-4 sm:p-5 min-w-0 lg:col-span-2" data-testid="chart-trend">
        <figcaption className="text-sm font-semibold text-ui-ink mb-3">Planned, completed and on time</figcaption>
        <div className="h-[240px] sm:h-[260px] w-full" role="img" aria-label="Trend: planned, completed and on time per part of the period">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data.trend} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(39, 50, 71, 0.12)" vertical={false} />
              <XAxis dataKey="label" {...CHART_AXIS} interval="preserveStartEnd" tickFormatter={(v: string) => String(v).split(' to ')[0]} />
              <YAxis allowDecimals={false} {...CHART_AXIS} width={40} />
              <Tooltip labelFormatter={(label) => String(label)} />
              <Area type="monotone" dataKey="planned" name="Planned" stroke={CHART_COLORS.a} fill={CHART_COLORS.a} fillOpacity={0.18} strokeWidth={2} isAnimationActive={false} />
              <Line type="monotone" dataKey="completed" name="Completed" stroke={CHART_COLORS.b} strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line type="monotone" dataKey="onTime" name="On time" stroke="#4f9a73" strokeWidth={2} strokeDasharray="5 3" dot={false} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-xs text-ui-muted" aria-hidden="true">
          <span className="inline-flex items-center gap-1.5"><span className="w-3 h-2 rounded-sm" style={{ background: CHART_COLORS.a, opacity: 0.5 }} />Planned</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-3 h-0.5" style={{ background: CHART_COLORS.b }} />Completed</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-3 h-0.5" style={{ background: '#4f9a73' }} />On time</span>
        </div>
      </figure>

      <figure className="glass-card p-4 sm:p-5 min-w-0" data-testid="chart-status">
        <figcaption className="text-sm font-semibold text-ui-ink mb-3">Status of the works</figcaption>
        <div className="h-[200px] w-full" role="img" aria-label="Status of the works">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={donut}
                dataKey="count"
                nameKey="label"
                innerRadius="58%"
                outerRadius="90%"
                paddingAngle={1}
                isAnimationActive={false}
                stroke="none"
                onClick={(entry: { bucket?: string; payload?: { bucket?: string } }) => {
                  const bucket = entry?.bucket ?? entry?.payload?.bucket;
                  if (bucket) update({ status: filters.status === bucket ? 'all' : bucket });
                }}
                cursor="pointer"
              >
                {donut.map((b) => (
                  <Cell key={b.bucket} fill={BUCKET_FILL[b.bucket]} opacity={filters.status === 'all' || filters.status === b.bucket ? 1 : 0.35} />
                ))}
              </Pie>
              <Tooltip />
            </PieChart>
          </ResponsiveContainer>
        </div>
        <ul className="mt-3 space-y-0.5" data-testid="status-legend">
          {donut.map((b) => (
            <li key={b.bucket}>
              <button
                type="button"
                className={`w-full min-h-[44px] sm:min-h-[36px] flex items-center gap-2 px-2 rounded-xl text-sm text-left hover:bg-ui-ink/[0.05] ${filters.status === b.bucket ? 'bg-ui-ink/[0.06] font-semibold' : ''}`}
                aria-pressed={filters.status === b.bucket}
                onClick={() => update({ status: filters.status === b.bucket ? 'all' : b.bucket })}
                data-testid={`legend-${b.bucket}`}
              >
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: BUCKET_FILL[b.bucket] }} />
                <span className="flex-1 min-w-0 truncate text-ui-text">{b.label}</span>
                <span className="font-semibold text-ui-ink tabular-nums">{b.count}</span>
              </button>
            </li>
          ))}
        </ul>
      </figure>
    </div>
  );
}

/** "Why delays happened": hidden when nothing was late; a chip filters the works. */
export function DelayChips({ ctx }: { ctx: ReportKitCtx }) {
  const { data, filters, update, chips } = ctx;
  return (
    <>
      {data.delayReasons.total > 0 && (
        <section className="glass-card p-4 sm:p-5" data-testid="delay-reasons" aria-label="Why delays happened">
          <h2 className="text-sm font-semibold text-ui-ink">Why delays happened</h2>
          <p className="text-xs text-ui-muted mt-0.5 mb-3">Late or overdue steps, by cause. Pick one to see its works.</p>
          <div className="flex flex-wrap gap-2">
            {chips.map((c) => (
              <button
                key={c.category}
                type="button"
                className={`ui-btn h-11 ${filters.delay === c.category ? 'ui-btn-primary' : 'ui-btn-secondary'}`}
                aria-pressed={filters.delay === c.category}
                onClick={() => update({ delay: filters.delay === c.category ? 'all' : c.category })}
                data-testid={`delay-chip-${c.category}`}
              >
                {c.category}
                <span className="font-bold tabular-nums">{c.count}</span>
              </button>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

/** By calendar (only for All calendars); a row sets the calendar. */
export function ByCalendar({ ctx }: { ctx: ReportKitCtx }) {
  const { data, filters, update, narrow } = ctx;
  return (
    <>
      {filters.calendar === 'all' && (
        <section className="glass-card p-4 sm:p-5 min-w-0" data-testid="by-calendar" aria-label="By calendar">
          <h2 className="text-sm font-semibold text-ui-ink mb-3">By calendar</h2>
          {narrow ? (
            <ul className="space-y-2">
              {data.byCalendar.map((c) => (
                <li key={c.calendar}>
                  <button
                    type="button"
                    className="w-full min-h-[44px] text-left rounded-2xl border border-ui-line px-3 py-2 hover:bg-ui-ink/[0.04]"
                    onClick={() => update({ calendar: c.calendar })}
                    data-testid={`by-calendar-${c.calendar}`}
                  >
                    <span className="flex items-center gap-2 font-semibold text-ui-ink text-sm">
                      <span className={`cal-dot cal-${c.calendar}`} />
                      {c.name}
                    </span>
                    <span className="block text-xs text-ui-muted mt-0.5">
                      {c.planned} planned · {c.completed} completed ({c.onTime} on time, {c.late} late) · {c.pending} pending
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <table className="ui-table w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-ui-muted">
                  <th className="py-2 pr-3 font-medium">Calendar</th>
                  <th className="py-2 px-3 font-medium text-right">Planned</th>
                  <th className="py-2 px-3 font-medium text-right">Approved</th>
                  <th className="py-2 px-3 font-medium text-right">Completed</th>
                  <th className="py-2 px-3 font-medium text-right">On time</th>
                  <th className="py-2 px-3 font-medium text-right">Late</th>
                  <th className="py-2 pl-3 font-medium text-right">Pending</th>
                </tr>
              </thead>
              <tbody>
                {data.byCalendar.map((c) => (
                  <tr key={c.calendar} className="cursor-pointer hover:bg-ui-ink/[0.04]" onClick={() => update({ calendar: c.calendar })} data-testid={`by-calendar-${c.calendar}`}>
                    <td className="py-2 pr-3">
                      <button type="button" className="flex items-center gap-2 font-semibold text-ui-ink text-left" onClick={(e) => { e.stopPropagation(); update({ calendar: c.calendar }); }}>
                        <span className={`cal-dot cal-${c.calendar}`} />
                        {c.name}
                      </button>
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums">{c.planned}</td>
                    <td className="py-2 px-3 text-right tabular-nums">{c.approved}</td>
                    <td className="py-2 px-3 text-right tabular-nums">{c.completed}</td>
                    <td className="py-2 px-3 text-right tabular-nums">{c.onTime}</td>
                    <td className="py-2 px-3 text-right tabular-nums">{c.late}</td>
                    <td className="py-2 pl-3 text-right tabular-nums">{c.pending}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}
    </>
  );
}

/** The works table (cards on a phone): search, status, sort, pages; a row opens the work panel. */
export function WorksTable({ ctx }: { ctx: ReportKitCtx }) {
  const { data, filters, update, narrow, openWork, rowKeys, search, setSearch, tableBusy, pages } = ctx;
  return (
    <>
      <section className="glass-card p-4 sm:p-5 min-w-0" aria-label="Works" data-testid="works">
        <div className="flex flex-col gap-3 mb-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold text-ui-ink">Works</h2>
            <span className="text-xs text-ui-muted" data-testid="works-count">
              {data.works.total} {data.works.total === 1 ? 'work' : 'works'}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2">
            <label className="relative min-w-0">
              <span className="sr-only">Search by topic</span>
              <Search className="w-4 h-4 text-ui-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input className="ui-input h-11 w-full pl-9" placeholder="Search by topic" value={search} onChange={(e) => setSearch(e.target.value)} data-testid="works-search" />
            </label>
            <label className="min-w-0">
              <span className="sr-only">Status</span>
              <select className="ui-select h-11 w-full" value={filters.status} onChange={(e) => update({ status: e.target.value })} data-testid="works-status">
                <option value="all">Every status</option>
                {REPORT_STATUS_BUCKETS.map((b) => (
                  <option key={b} value={b}>
                    {REPORT_STATUS_LABELS[b]}
                  </option>
                ))}
              </select>
            </label>
            <label className="min-w-0">
              <span className="sr-only">Sort</span>
              <select className="ui-select h-11 w-full" value={filters.sort} onChange={(e) => update({ sort: e.target.value })} data-testid="works-sort">
                {SORTS.map((s_) => (
                  <option key={s_.id} value={s_.id}>
                    {s_.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="min-w-0">
              <span className="sr-only">Rework</span>
              <select className="ui-select h-11 w-full" value={filters.rework} onChange={(e) => update({ rework: e.target.value })} data-testid="works-rework">
                <option value="all">With or without rework</option>
                <option value="has">Has rework</option>
              </select>
            </label>
          </div>
          {filters.delay !== 'all' && (
            <div>
              <button type="button" className="ui-btn ui-btn-secondary h-11" onClick={() => update({ delay: 'all' })} data-testid="works-delay-clear">
                Delay: {filters.delay}
                <X className="w-3.5 h-3.5" aria-label="Clear" />
              </button>
            </div>
          )}
        </div>

        <div className={tableBusy ? 'opacity-60 transition-opacity' : ''} aria-busy={tableBusy}>
          {data.works.items.length === 0 ? (
            <p className="text-sm text-ui-muted py-6 text-center" data-testid="works-none">
              No works match these filters.
            </p>
          ) : narrow ? (
            <ul className="space-y-2" data-testid="works-cards">
              {data.works.items.map((w) => (
                <li key={w.id} className="min-w-0">
                  <button
                    type="button"
                    className="w-full text-left rounded-2xl border border-ui-line p-3 min-w-0 min-h-[44px] hover:bg-ui-ink/[0.04] focus-visible:outline focus-visible:outline-2 focus-visible:outline-ui-ink"
                    onClick={() => openWork(w.id)}
                    aria-label={`Open details: ${w.topic}`}
                    data-testid="work-card"
                  >
                  <span className="flex items-start justify-between gap-2">
                    <span className="font-semibold text-ui-ink text-sm break-words min-w-0 line-clamp-3" title={w.topic}>{w.topic}</span>
                    <span className={`status-chip ${statusClass(BUCKET_TONE[w.bucket])} text-xs font-medium shrink-0`}>{w.bucketLabel}</span>
                  </span>
                  <span className="text-xs text-ui-muted mt-1 flex flex-wrap items-center gap-x-1.5">
                    <span className={`cal-dot cal-${w.calendar}`} />
                    {w.calendarName} · {w.contentType} · {w.publishDate ? formatShortDate(w.publishDate) : 'No date'}
                  </span>
                  <span className="block text-xs text-ui-text mt-1 break-words">{currentText(w)}</span>
                  {w.reworks > 0 && (
                    <span className="block text-xs text-ui-text mt-1" data-testid="work-card-reworks">
                      Reworks: <span className="font-semibold text-ui-ink">{w.reworks}</span>
                    </span>
                  )}
                  {(delayText(w) !== '—' || w.rootCause) && (
                    <span className="block text-xs mt-1 break-words">
                      {delayText(w) !== '—' && <span className="font-semibold text-ui-ink">{delayText(w)}</span>}
                      {delayText(w) !== '—' && w.rootCause && <span className="text-ui-muted"> · </span>}
                      {w.rootCause && <span className="text-ui-muted">{w.rootCause}</span>}
                    </span>
                  )}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="max-w-full overflow-x-auto">
              <table className="ui-table w-full text-sm" data-testid="works-table">
                <thead>
                  <tr className="text-left text-xs text-ui-muted">
                    <th className="py-2 pr-3 font-medium min-w-[180px]">Post</th>
                    <th className="py-2 px-3 font-medium">Type</th>
                    <th className="py-2 px-3 font-medium">Calendar</th>
                    <th className="py-2 px-3 font-medium whitespace-nowrap">Publish date</th>
                    <th className="py-2 px-3 font-medium">Current or stuck step</th>
                    <th className="py-2 px-3 font-medium">Status</th>
                    <th className="py-2 px-3 font-medium">Delay</th>
                    <th className="py-2 px-2 font-medium whitespace-nowrap" aria-sort={filters.sort === 'reworks' ? 'descending' : 'none'}>
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 font-medium hover:text-ui-ink min-h-[32px]"
                        onClick={() => update({ sort: filters.sort === 'reworks' ? 'publish' : 'reworks' })}
                        title={filters.sort === 'reworks' ? 'Sorted by most reworks: click for publish date' : 'Sort by most reworks'}
                        data-testid="works-sort-reworks"
                      >
                        Reworks
                        {filters.sort === 'reworks' ? <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" /> : <ChevronsUpDown className="w-3.5 h-3.5" aria-hidden="true" />}
                      </button>
                    </th>
                    <th className="py-2 pl-3 font-medium">Root cause</th>
                  </tr>
                </thead>
                <tbody>
                  {data.works.items.map((w) => (
                    <tr
                      key={w.id}
                      className="align-top cursor-pointer hover:bg-ui-ink/[0.04] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ui-ink"
                      tabIndex={0}
                      aria-label={`Open details: ${w.topic}`}
                      onClick={() => openWork(w.id)}
                      onKeyDown={rowKeys(w.id)}
                      data-testid="work-row"
                    >
                      {/* A real minimum width: the global overflow-wrap:anywhere would otherwise let the
                          table squeeze this column to a few letters. Long titles (a pasted link)
                          stop at 3 lines; the full title is on hover and in the row label. */}
                      <td className="py-2 pr-3 font-semibold text-ui-ink min-w-[180px] w-[180px] max-w-[280px]">
                        <span className="line-clamp-3 break-words" title={w.topic} data-testid="work-topic">
                          {w.topic}
                        </span>
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">{w.contentType}</td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5">
                          <span className={`cal-dot cal-${w.calendar}`} />
                          {w.calendarName}
                        </span>
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">{w.publishDate ? formatShortDate(w.publishDate) : '—'}</td>
                      <td className="py-2 px-3 min-w-[150px]">
                        {currentText(w)}
                        {w.stuck && <span className="ml-1.5 status-chip status-blocked text-[11px] font-semibold">Stuck</span>}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        <span className={`status-chip ${statusClass(BUCKET_TONE[w.bucket])} text-xs font-medium`}>{w.bucketLabel}</span>
                      </td>
                      <td className="py-2 px-3 min-w-[84px] font-semibold text-ui-ink">{delayText(w)}</td>
                      <td className="py-2 px-2 whitespace-nowrap tabular-nums" data-testid="work-reworks">
                        {w.reworks > 0 ? <span className="font-semibold text-ui-ink">{w.reworks}</span> : <span className="text-ui-muted">0</span>}
                      </td>
                      <td className="py-2 pl-3 min-w-[160px] text-ui-muted">{w.rootCause || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {data.works.total > PAGE_SIZE && (
          <nav className="flex flex-wrap items-center justify-between gap-2 mt-3" aria-label="Pages" data-testid="works-pages">
            <button type="button" className="ui-btn ui-btn-secondary h-11" disabled={filters.page <= 1} onClick={() => update({ page: String(filters.page - 1) })} data-testid="works-prev">
              <ChevronLeft className="w-4 h-4" />
              Previous
            </button>
            <span className="text-xs text-ui-muted" data-testid="works-page">
              Page {filters.page} of {pages}
            </span>
            <button type="button" className="ui-btn ui-btn-secondary h-11" disabled={filters.page >= pages} onClick={() => update({ page: String(filters.page + 1) })} data-testid="works-next">
              Next
              <ChevronRight className="w-4 h-4" />
            </button>
          </nav>
        )}
      </section>
    </>
  );
}

// ───────────────────────────── The report view ─────────────────────────────

export interface ReportQuality {
  ratingsCount: number;
  averageRating: number | null;
  ratingDistribution: { score: number; count: number }[] | null;
  firstPassRate: number | null;
  firstPassCount: number;
  firstPassBase: number;
}

export interface ReportViewProps {
  /** The profile: the report of this one person, with no Person picker. */
  fixedPerson?: string;
  /** The page header (with a Refresh button), when there is one. */
  header?: (controls: { reload: () => void; loading: boolean }) => React.ReactNode;
  /** Rendered after the summary cards (the profile's quality block). */
  extra?: (data: ReportV2Data) => React.ReactNode;
  /** Rendered inside the rework card (the profile's "View details" and coaching note). */
  reworkExtra?: (data: ReportV2Data) => React.ReactNode;
  /** R5: "Download PDF" (the print view at this path, in a new tab) and "Export CSV". */
  downloads?: { printPath: string };
}

/**
 * "Download PDF" opens the print view with exactly these filters in a new tab (it prints once the
 * report and its charts have rendered); "Export CSV" downloads GET /api/reports/v2/export as CSV.
 */
const ReportDownloads: React.FC<{ printPath: string; filters: ReportV2Filters; data: ReportV2Data | null; withPerson: boolean }> = ({ printPath, filters, data, withPerson }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const csv = async () => {
    setBusy(true);
    setError(null);
    try {
      const name = reportExportFileName({
        periodLabel: data?.period.label || `${filters.period} ${filters.date}`,
        calendarName: calendarNameOf(filters.calendar),
        personName: filters.person === 'all' ? null : data?.filters.personName || null,
      });
      await apiDownload(`/api/reports/v2/export?${reportExportQuery(filters)}&format=csv`, name);
    } catch (err) {
      setError((err as Error).message || 'Could not export the CSV');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2 sm:ml-auto" data-testid="report-downloads">
      <a
        href={`${printPath}?${reportExportQuery(filters, { withPerson })}`}
        target="_blank"
        rel="noopener noreferrer"
        className="ui-btn ui-btn-primary h-11"
        data-testid="report-download-pdf"
      >
        <Printer className="w-4 h-4" aria-hidden="true" />
        Download PDF
      </a>
      <button type="button" className="ui-btn ui-btn-secondary h-11" onClick={csv} disabled={busy} data-testid="report-export-csv">
        <Download className="w-4 h-4" aria-hidden="true" />
        {busy ? 'Exporting…' : 'Export CSV'}
      </button>
      {error && (
        <span className="text-xs text-ui-ink basis-full" role="alert" data-testid="report-export-error">
          {error}
        </span>
      )}
    </div>
  );
};

/**
 * The whole report on GET /api/reports/v2: filters (in the URL), cards, trend, donut, delay
 * chips, by calendar, the works table and the work panel. /reports uses it as is; the profile
 * Report tab fixes the person to that profile, so both show the same numbers.
 */
export const ReportView: React.FC<ReportViewProps> = ({ fixedPerson, header: renderHeader, extra, reworkExtra, downloads }) => {
  const [params, setParams] = useSearchParams();
  const filters = fixedPerson ? { ...readReportV2Filters(params), person: fixedPerson } : readReportV2Filters(params);
  const query = reportV2Query(filters);
  const narrow = useMediaQuery('(max-width: 767px)');
  const navigate = useNavigate();
  const access = useAccess();
  // One person's report downloads need team.profile.report (the export answers 403 otherwise);
  // everyone's report keeps report.view. The profile passes downloads only when it allows them.
  const showDownloads = !!downloads && (!!fixedPerson || filters.person === 'all' || access.can('team.profile.report'));
  const workId = params.get('work');
  // Opening a work pushes ?work= (so Back closes the panel); closing goes back when we pushed it,
  // else (a shared link) just removes the parameter.
  const openedHere = useRef(false);
  const openWork = (id: string) => {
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
  useEffect(() => {
    if (!workId) openedHere.current = false;
  }, [workId]);
  const rowKeys = (id: string) => (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openWork(id);
    }
  };

  const [loaded, setLoaded] = useState<{ query: string; data: ReportV2Data } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [search, setSearch] = useState(filters.q);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    apiFetch<{ data: ReportV2Data }>(`/api/reports/v2?${query}`)
      .then((res) => {
        if (!res?.data?.summary || !res.data.period) throw new Error('The report came back incomplete');
        if (alive) setLoaded({ query, data: res.data });
      })
      .catch((err: Error) => alive && setError(err.message || 'Could not load the report'))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [query, reloadKey]);

  /** Sets URL params ('' or a default removes them). Any change but a page turn goes back to page 1. */
  const update = (changes: Partial<Record<keyof ReportV2Filters, string>>) => {
    const next = new URLSearchParams(params);
    const defaults: Record<string, string> = { calendar: 'all', person: 'all', status: 'all', delay: 'all', q: '', sort: 'publish', rework: 'all', page: '1' };
    for (const [k, v] of Object.entries(changes)) {
      if (v === undefined || v === '' || defaults[k] === v) next.delete(k);
      else next.set(k, v);
    }
    if (!('page' in changes)) next.delete('page');
    setParams(next, { replace: true });
  };

  // The search box writes to the URL a moment after typing stops.
  useEffect(() => setSearch(filters.q), [filters.q]);
  useEffect(() => {
    if (search.trim() === filters.q) return;
    const t = setTimeout(() => update({ q: search.trim() }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const data = loaded?.data ?? null;
  const period = data?.period ?? null;
  const today = todayKey();
  const inCurrent = period ? today >= period.start && today <= period.end : true;
  const periodMeta = PERIODS.find((p) => p.id === filters.period) as (typeof PERIODS)[number];
  const pages = data ? Math.max(1, Math.ceil(data.works.total / PAGE_SIZE)) : 1;
  const tableBusy = loading && Boolean(data);

  const donut = useMemo(() => (data ? data.statusBreakdown.filter((b) => b.count > 0) : []), [data]);
  const chips = useMemo(() => (data ? data.delayReasons.byCategory.filter((c) => c.count > 0) : []), [data]);

  const filterBar = (
    <div className="glass-card p-3 sm:p-4 space-y-3" role="group" aria-label="Report filters">
      <div className="flex flex-wrap items-center gap-2">
        <div className="ui-tabs" role="tablist" aria-label="Period">
          {PERIODS.map((p) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={filters.period === p.id}
              className={`ui-tab min-h-[44px] ${filters.period === p.id ? 'is-active' : ''}`}
              onClick={() => update({ period: p.id === 'week' ? '' : p.id })}
              data-testid={`period-${p.id}`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1 min-w-0">
          <button
            type="button"
            className="ui-btn ui-btn-secondary h-11 w-11 shrink-0 p-0 justify-center"
            aria-label="Previous period"
            disabled={!period}
            onClick={() => period && update({ date: period.prevKey })}
            data-testid="period-prev"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            className="ui-btn ui-btn-secondary h-11 w-11 shrink-0 p-0 justify-center"
            aria-label="Next period"
            disabled={!period}
            onClick={() => period && update({ date: period.nextKey })}
            data-testid="period-next"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <span className="text-sm font-semibold text-ui-ink px-1 min-w-0" data-testid="period-label" aria-live="polite">
            {period ? period.label : '…'}
          </span>
        </div>
        {!inCurrent && (
          <button type="button" className="ui-btn ui-btn-secondary h-11" onClick={() => update({ date: '' })} data-testid="period-current">
            {periodMeta.current}
          </button>
        )}
        {showDownloads && downloads && <ReportDownloads printPath={downloads.printPath} filters={filters} data={data} withPerson={!fixedPerson} />}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="text-[13px] font-medium text-ui-muted space-y-1 min-w-0">
          <span>Calendar</span>
          <select className="ui-select h-11 w-full" value={filters.calendar} onChange={(e) => update({ calendar: e.target.value })} data-testid="filter-calendar">
            <option value="all">All calendars</option>
            {CALENDAR_LIST.map((c) => (
              <option key={c.key} value={c.key}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        {!fixedPerson && (
          <div className="text-[13px] font-medium text-ui-muted space-y-1 min-w-0">
            <span>Person</span>
            <PersonPicker value={filters.person} name={data?.filters.personName ?? null} people={data?.people ?? []} onChange={(id) => update({ person: id })} />
          </div>
        )}
      </div>
    </div>
  );

  const header = renderHeader ? renderHeader({ reload: () => setReloadKey((k) => k + 1), loading }) : null;

  let body: React.ReactNode;
  if (error && !data) {
    body = (
      <div className="glass-card p-6 text-sm text-ui-ink space-y-3" role="alert" data-testid="report-error">
        <p>Could not load the report: {error}</p>
        <button type="button" className="ui-btn ui-btn-primary h-11" onClick={() => setReloadKey((k) => k + 1)} data-testid="report-retry">
          Try again
        </button>
      </div>
    );
  } else if (!data) {
    body = (
      <div className="space-y-5" data-testid="report-loading" role="status" aria-busy="true" aria-label="Loading the report">
        <div className="grid grid-cols-1 min-[360px]:grid-cols-2 lg:grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-32" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          <Skeleton className="h-72 lg:col-span-2" />
          <Skeleton className="h-72" />
        </div>
        <Skeleton className="h-64" />
      </div>
    );
  } else {
    const s = data.summary;
    const empty = s.planned === 0;
    const ctx: ReportKitCtx = { data, filters, update, narrow, openWork, rowKeys, search, setSearch, tableBusy, pages, donut, chips };
    body = (
      <div className="space-y-5">
        {error && (
          <div className="glass-card p-4 text-sm text-ui-ink flex flex-wrap items-center gap-3" role="alert" data-testid="report-error">
            <span>Could not refresh the report: {error}</span>
            <button type="button" className="ui-btn ui-btn-secondary h-11" onClick={() => setReloadKey((k) => k + 1)} data-testid="report-retry">
              Try again
            </button>
          </div>
        )}
        <SummaryCards data={data} />
        {extra ? extra(data) : null}
        <ReworkCard rework={data.summary.rework}>{reworkExtra ? reworkExtra(data) : null}</ReworkCard>

        {empty ? (
          <div className="glass-card p-8 text-center" data-testid="report-empty">
            <p className="text-base font-semibold text-ui-ink">No works in this period</p>
            <p className="text-sm text-ui-muted mt-1">Try another period, calendar or person.</p>
          </div>
        ) : (
          <>
            <ChartsRow ctx={ctx} />

            <DelayChips ctx={ctx} />

            <ByCalendar ctx={ctx} />
          </>
        )}

        {!empty && <WorksTable ctx={ctx} />}
      </div>
    );
  }

  return (
    <>
      <div className="space-y-5 min-w-0">
        {header}
        {filterBar}
        {body}
      </div>
      {workId && <ReportWorkPanel workId={workId} onClose={closeWork} />}
    </>
  );
};
