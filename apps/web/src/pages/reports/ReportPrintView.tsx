import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Area, CartesianGrid, Cell, ComposedChart, Line, Pie, PieChart, XAxis, YAxis } from 'recharts';
import { BRAND, formatShortDate, type ReportTimelineStep, type RootCause, type StuckAt } from '@mmp/shared';
import { apiFetch } from '../../lib/api';
import { statusClass } from '../../lib/statusTone';
import { useAuth } from '../../context/AuthContext';
import { useAccess } from '../../lib/access';
import { NotFoundState } from '../../components/RoleBoundary';
import { DataLoader } from '../../components/DataLoader';
import { CHART_AXIS, CHART_COLORS } from './chartTheme';
import { BUCKET_TONE, TimelineStep, statusLine, type WorkDetailData } from './ReportWorkPanel';
import {
  BUCKET_FILL,
  SummaryCards,
  calendarNameOf,
  currentText,
  delayText,
  readReportV2Filters,
  reportExportQuery,
  type ReportV2Data,
} from './reportKit';
import { QualityBlock, COACHING_NOTE } from '../team/ProfileReportTab';
import { ReworkCard, ReworkRoundsList } from './reworkKit';

/**
 * The report's print view (R5), for the browser's Save as PDF on A4 portrait: GET
 * /api/reports/v2/export with exactly the filters in the URL (the same as the screen), every work,
 * and every late or overdue work explained (where it is stuck, why, who, the root cause). Charts
 * are drawn at a fixed size with no animation, and the print dialog opens only once the report,
 * its charts and the logo have rendered (`?autoprint=0` turns that off). No buttons, no
 * navigation, no contact details on paper: the screen-only Back button (PrintBackButton) is hidden
 * when printing.
 */

export type ReportExportData = Omit<ReportV2Data, 'works'> & {
  works: { items: ReportV2Data['works']['items']; total: number };
  details: Array<{ workId: string; steps: ReportTimelineStep[]; stuckAt: StuckAt | null; rootCause: RootCause | null; plan: WorkDetailData['plan'] }>;
  generatedAt: string;
};

const IST_STAMP = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });

/** Who the delay traces back to (the same rule as the CSV's "Caused by"). */
export function causedByText(cause: RootCause | null): string {
  if (!cause) return '';
  if (cause.kind === 'plan_approval') return 'Late plan approval';
  if (cause.kind === 'approval_wait') return cause.approverName || cause.approverNames.join(', ');
  return cause.ownerName || '';
}

const TREND_W = 640;
const TREND_H = 220;
const DONUT = 190;

const Section: React.FC<{ title: string; testId: string; breakBefore?: boolean; children: React.ReactNode }> = ({ title, testId, breakBefore, children }) => (
  <section className={`print-section ${breakBefore ? 'print-break-before' : ''}`} data-testid={testId} aria-label={title}>
    <h2 className="text-base font-bold text-black mb-2">{title}</h2>
    {children}
  </section>
);

export const ReportPrintView: React.FC<{ personId?: string }> = ({ personId }) => {
  const [params] = useSearchParams();
  const { user } = useAuth();
  const filters = personId ? { ...readReportV2Filters(params), person: personId } : readReportV2Filters(params);
  const query = reportExportQuery(filters);
  const access = useAccess();
  // One person's report needs team.profile.report; without it there is nothing to ask for.
  const blocked = filters.person !== 'all' && !access.can('team.profile.report');
  const [data, setData] = useState<ReportExportData | null>(null);
  const [failure, setFailure] = useState<{ status: number; message: string } | null>(null);
  const [ready, setReady] = useState(false);
  // The logo has loaded (or failed: printing never waits on a missing image).
  const [logoDone, setLogoDone] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    setData(null);
    setFailure(null);
    setReady(false);
    if (blocked) return;
    apiFetch<{ data: ReportExportData }>(`/api/reports/v2/export?${query}&format=json`)
      .then((res) => {
        if (!res?.data?.summary || !res.data.period) throw Object.assign(new Error('The report came back incomplete'), { statusCode: 0 });
        if (alive) setData(res.data);
      })
      .catch((err: { statusCode?: number; status?: number; message?: string }) => {
        if (alive) setFailure({ status: err?.statusCode ?? err?.status ?? 0, message: err?.message || 'Could not load the report' });
      });
    return () => {
      alive = false;
    };
  }, [query, blocked]);

  const donut = data ? data.statusBreakdown.filter((b) => b.count > 0) : [];
  const charts = data ? (data.trend.length ? 1 : 0) + (donut.length ? 1 : 0) : 0;

  // Ready when every chart has drawn its SVG, the logo has loaded and the fonts are in.
  useEffect(() => {
    if (!data) return;
    let alive = true;
    let tries = 0;
    const check = async () => {
      if (!alive) return;
      const el = root.current;
      const drawn = el ? el.querySelectorAll('[data-print-chart] svg').length : 0;
      // At most 5 s: a chart that never draws must not keep the dialog from opening.
      if ((drawn >= charts && logoDone) || tries >= 50) {
        await (document as Document & { fonts?: { ready: Promise<unknown> } }).fonts?.ready;
        if (alive) setReady(true);
        return;
      }
      tries += 1;
      setTimeout(check, 100);
    };
    requestAnimationFrame(() => requestAnimationFrame(check));
    return () => {
      alive = false;
    };
  }, [data, charts, logoDone]);

  useEffect(() => {
    if (!ready || params.get('autoprint') === '0') return;
    const t = setTimeout(() => window.print(), 50);
    return () => clearTimeout(t);
  }, [ready, params]);

  if (blocked || failure?.status === 403) {
    return (
      <div className="max-w-xl mx-auto my-16 p-8 text-sm text-black" role="alert" data-testid="print-not-available">
        <p className="font-semibold">Not available</p>
        <p className="mt-1">Downloading one person's report needs the profile report permission.</p>
      </div>
    );
  }
  if (failure?.status === 404) return <NotFoundState />;
  if (failure) {
    return (
      <div className="max-w-xl mx-auto my-16 p-8 text-sm text-black" role="alert" data-testid="print-error">
        {failure.message}
      </div>
    );
  }
  if (!data) return <DataLoader variant="page" label="Preparing the report…" />;

  const byId = new Map(data.works.items.map((w) => [w.id, w]));
  const personName = data.filters.person === 'all' ? 'Everyone' : data.filters.personName || 'One person';
  const generated = IST_STAMP.format(new Date(data.generatedAt));

  return (
    <div ref={root} className="report-print report-print-v2 bg-white text-black min-h-screen p-6 space-y-5 max-w-[794px] mx-auto" data-testid="report-print-view" data-print-ready={ready ? 'true' : 'false'}>
      {/* A div, not <header>: the app's print CSS hides header, nav, aside and buttons. */}
      <div className="flex items-start justify-between gap-4 border-b border-black/20 pb-3" data-testid="print-header">
        <div className="min-w-0">
          <h1 className="text-2xl font-extrabold tracking-tight">Creative Production Report</h1>
          <dl className="text-xs mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
            <dt className="font-semibold">Period</dt>
            <dd data-testid="print-period">{data.period.label} (by publish date, IST)</dd>
            <dt className="font-semibold">Calendar</dt>
            <dd data-testid="print-calendar">{calendarNameOf(data.filters.calendar)}</dd>
            <dt className="font-semibold">Person</dt>
            <dd data-testid="print-person">{personName}</dd>
            <dt className="font-semibold">Generated</dt>
            <dd data-testid="print-generated">
              {generated} IST{user?.name ? ` by ${user.name}` : ''}
            </dd>
          </dl>
        </div>
        <img
          src={BRAND.lockup}
          alt={BRAND.logoAlt}
          width={Math.round(40 * BRAND.lockupAspect)}
          height={40}
          className="h-10 w-auto shrink-0"
          onLoad={() => setLogoDone(true)}
          onError={() => setLogoDone(true)}
          ref={(img) => {
            if (img?.complete && img.naturalWidth > 0 && !logoDone) setLogoDone(true);
          }}
        />
      </div>

      {personId && (
        <p className="text-xs border border-black/20 rounded-lg p-2" data-testid="print-coaching-note">
          {COACHING_NOTE}
        </p>
      )}

      <Section title="Summary" testId="print-summary">
        <SummaryCards data={data} />
      </Section>

      {data.quality && (
        <Section title="Quality" testId="print-quality">
          <QualityBlock quality={data.quality} />
        </Section>
      )}

      {data.summary.rework && (
        <Section title="Rework" testId="print-rework">
          <ReworkCard rework={data.summary.rework} />
          {/* One person's report: each rework in the period (the profile's "View details"). */}
          {data.reworkDetails && data.reworkDetails.length > 0 && (
            <div className="mt-3" data-testid="print-rework-details">
              <ReworkRoundsList rounds={data.reworkDetails} withWork testId="print-rework-rounds" />
            </div>
          )}
        </Section>
      )}

      {data.filters.calendar === 'all' && (
        <Section title="By calendar" testId="print-by-calendar">
          <table className="print-table w-full text-xs">
            <thead>
              <tr>
                <th>Calendar</th>
                <th className="num">Planned</th>
                <th className="num">Approved</th>
                <th className="num">Completed</th>
                <th className="num">On time</th>
                <th className="num">Late</th>
                <th className="num">Pending</th>
              </tr>
            </thead>
            <tbody>
              {data.byCalendar.map((c) => (
                <tr key={c.calendar}>
                  <td>{c.name}</td>
                  <td className="num">{c.planned}</td>
                  <td className="num">{c.approved}</td>
                  <td className="num">{c.completed}</td>
                  <td className="num">{c.onTime}</td>
                  <td className="num">{c.late}</td>
                  <td className="num">{c.pending}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}

      <Section title="Planned, completed and on time" testId="print-trend">
        {data.trend.length ? (
          <div data-print-chart="" style={{ width: TREND_W, height: TREND_H }}>
            <ComposedChart width={TREND_W} height={TREND_H} data={data.trend} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(0,0,0,0.15)" vertical={false} />
              <XAxis dataKey="label" {...CHART_AXIS} interval="preserveStartEnd" tickFormatter={(v: string) => String(v).split(' to ')[0]} />
              <YAxis allowDecimals={false} {...CHART_AXIS} width={40} />
              <Area type="monotone" dataKey="planned" name="Planned" stroke={CHART_COLORS.a} fill={CHART_COLORS.a} fillOpacity={0.18} strokeWidth={2} isAnimationActive={false} />
              <Line type="monotone" dataKey="completed" name="Completed" stroke={CHART_COLORS.b} strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line type="monotone" dataKey="onTime" name="On time" stroke="#4f9a73" strokeWidth={2} strokeDasharray="5 3" dot={false} isAnimationActive={false} />
            </ComposedChart>
          </div>
        ) : (
          <p className="text-xs">No parts in this period.</p>
        )}
        <p className="text-xs mt-1">
          <span className="print-swatch" style={{ background: CHART_COLORS.a, opacity: 0.5 }} /> Planned
          <span className="print-swatch ml-3" style={{ background: CHART_COLORS.b, height: 2 }} /> Completed
          <span className="print-swatch ml-3" style={{ background: '#4f9a73', height: 2 }} /> On time
        </p>
      </Section>

      <Section title="Status of the works" testId="print-status">
        {donut.length ? (
          <div className="flex items-center gap-6">
            <div data-print-chart="" style={{ width: DONUT, height: DONUT }}>
              <PieChart width={DONUT} height={DONUT}>
                <Pie data={donut} dataKey="count" nameKey="label" innerRadius="58%" outerRadius="90%" paddingAngle={1} isAnimationActive={false} stroke="none">
                  {donut.map((b) => (
                    <Cell key={b.bucket} fill={BUCKET_FILL[b.bucket]} />
                  ))}
                </Pie>
              </PieChart>
            </div>
            <ul className="text-sm space-y-1" data-testid="print-status-legend">
              {donut.map((b) => (
                <li key={b.bucket} className="flex items-center gap-2">
                  <span className="print-swatch rounded-full" style={{ background: BUCKET_FILL[b.bucket] }} />
                  <span className="flex-1">{b.label}</span>
                  <span className="font-semibold tabular-nums">{b.count}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-xs">No works in this period.</p>
        )}
      </Section>

      <Section title="Why delays happened" testId="print-delays">
        {data.delayReasons.total > 0 ? (
          <ul className="text-sm grid grid-cols-2 gap-x-6 gap-y-0.5">
            {data.delayReasons.byCategory
              .filter((c) => c.count > 0)
              .map((c) => (
                <li key={c.category} className="flex justify-between gap-2">
                  <span>{c.category}</span>
                  <span className="font-semibold tabular-nums">{c.count}</span>
                </li>
              ))}
          </ul>
        ) : (
          <p className="text-xs">Nothing was late in this period.</p>
        )}
      </Section>

      <Section title={`Works (${data.works.total})`} testId="print-works" breakBefore>
        {data.works.items.length ? (
          <table className="print-table print-works w-full text-[10.5px]" data-testid="print-works-table">
            <colgroup>
              <col style={{ width: '17%' }} />
              <col style={{ width: '8%' }} />
              <col style={{ width: '9%' }} />
              <col style={{ width: '8%' }} />
              <col style={{ width: '15%' }} />
              <col style={{ width: '11%' }} />
              <col style={{ width: '9%' }} />
              <col style={{ width: '6%' }} />
              <col style={{ width: '17%' }} />
            </colgroup>
            <thead>
              <tr>
                <th>Post</th>
                <th>Type</th>
                <th>Calendar</th>
                <th>Publish</th>
                <th>Current or stuck step</th>
                <th>Status</th>
                <th>Delay</th>
                <th className="num">Reworks</th>
                <th>Root cause</th>
              </tr>
            </thead>
            <tbody>
              {data.works.items.map((w) => (
                <tr key={w.id} data-testid="print-work-row">
                  <td className="font-semibold">{w.topic}</td>
                  <td>{w.contentType}</td>
                  <td>{w.calendarName}</td>
                  <td className="whitespace-nowrap">{w.publishDate ? formatShortDate(w.publishDate) : '—'}</td>
                  <td>{currentText(w)}</td>
                  <td>
                    <span className={`print-chip ${statusClass(BUCKET_TONE[w.bucket])}`}>{w.bucketLabel}</span>
                  </td>
                  <td>{delayText(w)}</td>
                  <td className="num" data-testid="print-work-reworks">{w.reworks ?? 0}</td>
                  <td>{w.rootCause || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-xs">No works in this period.</p>
        )}
      </Section>

      <Section title={`Late and overdue details (${data.details.length})`} testId="print-details" breakBefore>
        {data.details.length === 0 ? (
          <p className="text-xs">No late or overdue works in this period.</p>
        ) : (
          <div className="space-y-5">
            {data.details.map((d) => {
              const w = byId.get(d.workId);
              if (!w) return null;
              const detail = { ...d, work: w } as unknown as WorkDetailData;
              const who = causedByText(d.rootCause);
              return (
                <article key={d.workId} className="print-detail border-t border-black/20 pt-3" data-testid="print-detail">
                  <div className="print-keep">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="text-sm font-bold">{w.topic}</h3>
                      <span className={`print-chip ${statusClass(BUCKET_TONE[w.bucket])}`}>{w.bucketLabel}</span>
                    </div>
                    <p className="text-xs">
                      {w.contentType} · {w.calendarName} · publish {w.publishDate ? formatShortDate(w.publishDate) : '—'}
                    </p>
                    <p className="text-sm font-semibold mt-1" data-testid="print-detail-status">
                      {statusLine(detail)}
                    </p>
                    {d.rootCause && (
                      <div className="text-xs mt-1 border border-black/20 rounded-lg p-2" data-testid="print-detail-root">
                        <p>
                          <span className="font-semibold">Root cause:</span> {d.rootCause.text}
                        </p>
                        {d.rootCause.delayReason?.note && <p>“{d.rootCause.delayReason.note}”</p>}
                        {who && (
                          <p>
                            <span className="font-semibold">Caused by:</span> {who}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                  <ol className="mt-2" data-testid="print-detail-steps">
                    {d.steps.map((s, i) => (
                      <TimelineStep key={s.id} step={s} last={i === d.steps.length - 1} />
                    ))}
                  </ol>
                </article>
              );
            })}
          </div>
        )}
      </Section>
    </div>
  );
};

/** /reports/print: the report with the URL filters. */
/**
 * Screen-only Back (the installed app has no browser Back button). "Download PDF" opens this page in
 * a new tab, where there is no page to go back to, so it then goes to `fallback`. Never printed:
 * `no-print`, and the print CSS hides every button.
 */
export const PrintBackButton: React.FC<{ fallback: string }> = ({ fallback }) => {
  const navigate = useNavigate();
  const goBack = () => (window.history.length > 1 ? navigate(-1) : navigate(fallback));
  return (
    <div className="no-print print:hidden max-w-[794px] mx-auto px-6 pt-[calc(1rem+env(safe-area-inset-top))]">
      <button
        type="button"
        onClick={goBack}
        data-testid="print-back"
        className="inline-flex items-center gap-1.5 min-h-[44px] text-[13px] font-semibold text-ui-muted hover:text-ui-ink transition-colors rounded-full"
      >
        <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
        Back
      </button>
    </div>
  );
};

export const ReportsPrintPage: React.FC = () => (
  <>
    <PrintBackButton fallback="/reports" />
    <ReportPrintView />
  </>
);

/** /team/:id/report: the person's report (the person comes from the route, never the query). */
export const ProfileReportPrintPage: React.FC = () => {
  const { id } = useParams();
  return id ? (
    <>
      <PrintBackButton fallback={`/team/${encodeURIComponent(id)}`} />
      <ReportPrintView personId={id} />
    </>
  ) : (
    <NotFoundState />
  );
};
