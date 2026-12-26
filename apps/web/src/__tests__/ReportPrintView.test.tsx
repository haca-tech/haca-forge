import '@testing-library/jest-dom';
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, within, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { BRAND, COLLECTING_BASELINE } from '@mmp/shared';

// R5: the print view (Download PDF) and Export CSV, on GET /api/reports/v2/export.
const calls: string[] = [];
const downloads: Array<[string, string]> = [];
let respond: (url: string) => Promise<unknown> = async () => ({ data: exported() });
let viewer: Record<string, unknown> = { _id: 'head-1', name: 'Marketing Head', role: 'admin' };
vi.mock('../lib/api', () => ({
  apiFetch: vi.fn(async (url: string) => {
    calls.push(url);
    if (url.startsWith('/api/reports/v2/export')) return respond(url);
    if (url.startsWith('/api/reports/v2')) return { data: exported() };
    return { data: [] };
  }),
  apiDownload: vi.fn(async (url: string, name: string) => {
    downloads.push([url, name]);
  }),
}));
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: viewer, logout: vi.fn(), hasPermission: () => true }),
}));
// Charts draw an <svg> so the view can tell they rendered.
vi.mock('recharts', async () => {
  const Svg = ({ children }: { children?: React.ReactNode }) => <svg data-testid="chart-svg">{children as never}</svg>;
  const Stub = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  const Nothing = () => null;
  return { ResponsiveContainer: Stub, ComposedChart: Svg, PieChart: Svg, Pie: Nothing, Cell: Nothing, Area: Nothing, Line: Nothing, XAxis: Nothing, YAxis: Nothing, CartesianGrid: Nothing, Tooltip: Nothing };
});

import { ReportsPrintPage, ProfileReportPrintPage, causedByText } from '../pages/reports/ReportPrintView';
import { ReportsOverviewPage } from '../pages/reports/ReportsOverviewPage';
import { statusLine, type WorkDetailData } from '../pages/reports/ReportWorkPanel';

const work = (i: number, extra: Record<string, unknown> = {}) => ({
  id: `w${i}`,
  topic: `Reel ${i}`,
  contentType: 'Reel',
  calendar: 'sm',
  calendarName: 'SM Calendar',
  publishDate: '2026-12-02',
  rowStatus: 'approved',
  bucket: 'completed_on_time',
  bucketLabel: 'Completed on time',
  completedDate: '2026-12-01',
  daysLate: 0,
  daysOverdue: 0,
  stuck: false,
  current: null,
  rootCause: null,
  ...extra,
});
const step = (id: string, stageKey: string, extra: Record<string, unknown> = {}) => ({
  id, stageKey, stageOrder: 1, status: 'Approved', isSkipped: false, isLocked: false, ownerId: 'p-asha', ownerName: 'Asha', due: '2026-11-28',
  unlocked: '2026-11-20', started: '2026-11-21', submitted: '2026-12-01', latestSubmitted: '2026-12-01', approved: '2026-12-01', posted: null,
  daysLate: 3, daysOverdue: 0, approvalWait: null, delayReason: { category: 'Technical issue', note: 'Laptop died' }, upstream: null, causedBy: null, blocker: null, pause: null,
  ...extra,
});
const lateRoot = { kind: 'late_step', stepId: 's1', stageKey: 'Script', ownerId: 'p-asha', ownerName: 'Asha', days: 3, open: false, delayReason: { category: 'Technical issue', note: 'Laptop died' }, approverName: null, approverNames: [], text: 'Script approved 3 days late (Asha): Technical issue' };
const waitRoot = { kind: 'approval_wait', stepId: 's9', stageKey: 'Design', ownerId: 'p-divya', ownerName: 'Divya', days: 4, open: true, delayReason: null, approverName: null, approverNames: ['Leela', 'Gautam'], text: 'Design waiting for approval, 4 days past its deadline (Leela, Gautam)' };

function exported(over: Record<string, unknown> = {}) {
  // 60 works: more than one screen page (50), all of them in the print view.
  const items = [
    work(1, { bucket: 'completed_late', bucketLabel: 'Completed late', completedDate: '2026-12-04', daysLate: 2, rootCause: lateRoot.text }),
    work(2, { bucket: 'overdue', bucketLabel: 'Overdue', completedDate: null, daysOverdue: 4, stuck: true, current: { stepId: 's9', stageKey: 'Design', ownerId: 'p-divya', ownerName: 'Divya', state: 'waiting_approval', days: 4, approverIds: [], approverNames: ['Leela', 'Gautam'] }, rootCause: waitRoot.text }),
    ...Array.from({ length: 58 }, (_, i) => work(i + 3)),
  ];
  return {
    period: { type: 'week', start: '2026-11-30', end: '2026-12-06', label: 'Week 49, 2026 (30 Nov to 6 Dec)', prevKey: '2026-11-23', nextKey: '2026-12-07', buckets: [] },
    filters: { period: 'week', date: '2026-12-02', calendar: 'sm', person: 'all', personName: null, status: 'all', delay: 'all', q: '', sort: 'publish' },
    people: [{ id: 'p-asha', name: 'Asha' }],
    summary: {
      planned: 61, approved: 60, awaitingPlanApproval: 1, completed: 59, onTime: 58, late: 1, pending: 1,
      pendingBreakdown: { overdue: 1, waitingApproval: 0, inProgress: 0, notStarted: 0 },
      lateOverdueNow: { completedLate: 1, overdueWorks: 1, overdueSteps: 1, stepsHandedInLate: 1 },
      stuck: 1,
    },
    statusBreakdown: [
      { bucket: 'completed_on_time', label: 'Completed on time', count: 58 },
      { bucket: 'completed_late', label: 'Completed late', count: 1 },
      { bucket: 'overdue', label: 'Overdue', count: 1 },
      { bucket: 'awaiting_plan_approval', label: 'Awaiting plan approval', count: 1 },
      { bucket: 'not_started', label: 'Not started', count: 0 },
    ],
    byCalendar: [{ calendar: 'sm', name: 'SM Calendar', planned: 61, approved: 60, awaitingPlanApproval: 1, completed: 59, onTime: 58, late: 1, pending: 1 }],
    trend: [{ key: '2026-11-30', label: 'Mon 30 Nov', start: '2026-11-30', end: '2026-11-30', planned: 3, completed: 1, onTime: 1 }],
    delayReasons: { total: 2, byCategory: [{ category: 'Technical issue', count: 1 }, { category: 'Waiting for approval', count: 1 }, { category: 'Brief unclear', count: 0 }] },
    works: { items, total: items.length },
    details: [
      { workId: 'w1', steps: [step('s1', 'Script'), step('s2', 'Shoot', { ownerName: 'Ravi', delayReason: null, causedBy: 'Caused by Script approved 3 days late (Asha): Technical issue' })], stuckAt: null, rootCause: lateRoot, plan: null },
      { workId: 'w2', steps: [step('s9', 'Design', { ownerName: 'Divya', status: 'Pending', approved: null, daysLate: 0, daysOverdue: 4, delayReason: null, approvalWait: { days: 4, approverName: null, approverNames: ['Leela', 'Gautam'], waiting: true } })], stuckAt: { stepId: 's9', stageKey: 'Design', ownerId: 'p-divya', ownerName: 'Divya', state: 'waiting_approval', days: 4, approverIds: [], approverNames: ['Leela', 'Gautam'] }, rootCause: waitRoot, plan: null },
    ],
    generatedAt: '2026-12-05T06:30:00.000Z',
    ...over,
  };
}

const exportCalls = () => calls.filter((c) => c.startsWith('/api/reports/v2/export'));
const openPrint = (url: string) =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/reports/print" element={<ReportsPrintPage />} />
        <Route path="/team/:id/report" element={<ProfileReportPrintPage />} />
        <Route path="/reports" element={<ReportsOverviewPage />} />
      </Routes>
    </MemoryRouter>
  );

let printSpy: ReturnType<typeof vi.fn>;
beforeEach(() => {
  calls.length = 0;
  downloads.length = 0;
  respond = async () => ({ data: exported() });
  viewer = { _id: 'head-1', name: 'Marketing Head', role: 'admin' };
  printSpy = vi.fn();
  window.print = printSpy as unknown as typeof window.print;
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} }),
  });
});
afterEach(() => {
  cleanup();
  // @ts-expect-error reset between tests
  delete window.matchMedia;
});

describe('Print view: /reports/print', () => {
  it('asks the export for exactly the URL filters, and shows the header values', async () => {
    openPrint('/reports/print?period=week&date=2026-12-02&calendar=sm&person=all&autoprint=0');
    await screen.findByTestId('report-print-view');
    expect(exportCalls()).toEqual(['/api/reports/v2/export?period=week&date=2026-12-02&calendar=sm&person=all&format=json']);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Creative Production Report');
    expect(screen.getByTestId('print-period')).toHaveTextContent('Week 49, 2026 (30 Nov to 6 Dec)');
    expect(screen.getByTestId('print-calendar')).toHaveTextContent('SM Calendar');
    expect(screen.getByTestId('print-person')).toHaveTextContent('Everyone');
    expect(screen.getByTestId('print-generated')).toHaveTextContent(/5 Dec 2026.*12:00 IST by Marketing Head/);
    expect(screen.getByAltText(BRAND.logoAlt)).toHaveAttribute('src', BRAND.lockup);
  });

  it('the table filters travel too (status, delay, search, sort)', async () => {
    openPrint('/reports/print?period=month&date=2026-11-15&calendar=all&status=overdue&delay=Technical%20issue&q=reel&sort=delay&autoprint=0');
    await screen.findByTestId('report-print-view');
    expect(exportCalls()[0]).toBe('/api/reports/v2/export?period=month&date=2026-11-15&calendar=all&person=all&status=overdue&delay=Technical+issue&q=reel&sort=delay&format=json');
  });

  it('summary as the screen, every work in the table (no pages), late and overdue details', async () => {
    openPrint('/reports/print?period=week&date=2026-12-02&calendar=sm&autoprint=0');
    await screen.findByTestId('report-print-view');
    expect(screen.getByTestId('card-planned-value')).toHaveTextContent('61');
    expect(screen.getByTestId('card-completed-pct')).toHaveTextContent('98% of approved');
    expect(screen.getAllByTestId('print-work-row')).toHaveLength(60);
    expect(screen.getByTestId('print-works')).toHaveTextContent('Works (60)');
    // The legend and the delay reasons are static text (print hides buttons).
    expect(within(screen.getByTestId('print-status-legend')).getAllByRole('listitem')).toHaveLength(4);
    expect(screen.getByTestId('print-delays')).toHaveTextContent('Technical issue1');
    expect(screen.getByTestId('print-delays')).not.toHaveTextContent('Brief unclear');
    // One calendar: no By calendar section.
    expect(screen.queryByTestId('print-by-calendar')).toBeNull();

    const details = screen.getAllByTestId('print-detail');
    expect(details).toHaveLength(2);
    const ex = exported();
    // Where it is stuck and why (the panel's status line), the root cause, the note and who.
    const late = details[0];
    expect(late).toHaveTextContent('Reel 1');
    expect(within(late).getByTestId('print-detail-status')).toHaveTextContent(statusLine({ ...ex.details[0], work: ex.works.items[0] } as unknown as WorkDetailData));
    expect(within(late).getByTestId('print-detail-root')).toHaveTextContent('Root cause: Script approved 3 days late (Asha): Technical issue');
    expect(within(late).getByTestId('print-detail-root')).toHaveTextContent('“Laptop died”');
    expect(within(late).getByTestId('print-detail-root')).toHaveTextContent('Caused by: Asha');
    expect(within(late).getByTestId('print-detail-steps')).toHaveTextContent('Caused by Script approved 3 days late');
    const waiting = details[1];
    expect(within(waiting).getByTestId('print-detail-status')).toHaveTextContent(statusLine({ ...ex.details[1], work: ex.works.items[1] } as unknown as WorkDetailData));
    expect(within(waiting).getByTestId('print-detail-root')).toHaveTextContent('Caused by: Leela, Gautam');
    expect(within(waiting).getByTestId('print-detail-steps')).toHaveTextContent('Leela');
  });

  it('no buttons, no links, no contact details', async () => {
    openPrint('/reports/print?period=week&date=2026-12-02&calendar=sm&autoprint=0');
    const view = await screen.findByTestId('report-print-view');
    expect(within(view).queryAllByRole('button')).toHaveLength(0);
    expect(within(view).queryAllByRole('link')).toHaveLength(0);
    expect(view.textContent).not.toMatch(/@|\+91/);
  });

  it('All calendars: the By calendar section', async () => {
    respond = async () => ({ data: exported({ filters: { ...exported().filters, calendar: 'all' } }) });
    openPrint('/reports/print?period=week&date=2026-12-02&autoprint=0');
    expect(await screen.findByTestId('print-by-calendar')).toHaveTextContent('SM Calendar');
    expect(screen.getByTestId('print-calendar')).toHaveTextContent('All calendars');
  });

  it('prints only after the report and its charts have rendered, once', async () => {
    let release: (v: unknown) => void = () => {};
    respond = () => new Promise((r) => (release = r));
    openPrint('/reports/print?period=week&date=2026-12-02&calendar=sm');
    await waitFor(() => expect(exportCalls()).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 200));
    expect(printSpy).not.toHaveBeenCalled();
    release({ data: exported() });
    const view = await screen.findByTestId('report-print-view');
    await new Promise((r) => setTimeout(r, 200));
    // Not before the logo has loaded.
    expect(view).toHaveAttribute('data-print-ready', 'false');
    expect(printSpy).not.toHaveBeenCalled();
    fireEvent.load(screen.getByAltText(BRAND.logoAlt));
    await waitFor(() => expect(view).toHaveAttribute('data-print-ready', 'true'));
    // Both charts had drawn when it became ready.
    expect(view.querySelectorAll('[data-print-chart] svg')).toHaveLength(2);
    await waitFor(() => expect(printSpy).toHaveBeenCalledTimes(1));
  });

  it('autoprint=0 never prints', async () => {
    openPrint('/reports/print?period=week&date=2026-12-02&calendar=sm&autoprint=0');
    const view = await screen.findByTestId('report-print-view');
    fireEvent.error(screen.getByAltText(BRAND.logoAlt));
    await waitFor(() => expect(view).toHaveAttribute('data-print-ready', 'true'));
    await new Promise((r) => setTimeout(r, 150));
    expect(printSpy).not.toHaveBeenCalled();
  });

  it('too many works: the API message; no print', async () => {
    respond = async () => {
      throw Object.assign(new Error('This report has 6000 works; an export holds at most 5000. Narrow the filters and try again.'), { statusCode: 400 });
    };
    openPrint('/reports/print?period=year&date=2026-12-02');
    expect(await screen.findByTestId('print-error')).toHaveTextContent('Narrow the filters');
    expect(printSpy).not.toHaveBeenCalled();
  });

  it('causedByText: owner, approvers, or the plan approval', () => {
    expect(causedByText(null)).toBe('');
    expect(causedByText(lateRoot as never)).toBe('Asha');
    expect(causedByText(waitRoot as never)).toBe('Leela, Gautam');
    expect(causedByText({ ...lateRoot, kind: 'plan_approval' } as never)).toBe('Late plan approval');
  });
});

describe('Print view: /team/:id/report', () => {
  it('the person comes from the route; quality block and coaching note', async () => {
    respond = async () => ({
      data: exported({
        filters: { ...exported().filters, person: 'p-asha', personName: 'Asha Pillai' },
        quality: { ratingsCount: 2, averageRating: null, ratingDistribution: null, firstPassRate: 50, firstPassCount: 1, firstPassBase: 2 },
      }),
    });
    openPrint('/team/p-asha/report?period=week&date=2026-12-02&calendar=sm&person=someone-else&autoprint=0');
    await screen.findByTestId('report-print-view');
    expect(new URLSearchParams(exportCalls()[0].split('?')[1]).get('person')).toBe('p-asha');
    expect(screen.getByTestId('print-person')).toHaveTextContent('Asha Pillai');
    expect(screen.getByTestId('print-coaching-note')).toHaveTextContent('For coaching only');
    expect(screen.getByTestId('print-coaching-note')).toHaveTextContent('nothing is compared with anyone else');
    expect(screen.getByTestId('quality-rating-value')).toHaveTextContent(COLLECTING_BASELINE);
    expect(screen.getByTestId('quality-firstpass-value')).toHaveTextContent('50%');
  });

  it('/reports/print never shows quality or the coaching note', async () => {
    openPrint('/reports/print?period=week&date=2026-12-02&calendar=sm&autoprint=0');
    await screen.findByTestId('report-print-view');
    expect(screen.queryByTestId('print-quality')).toBeNull();
    expect(screen.queryByTestId('print-coaching-note')).toBeNull();
  });

  it('404 from the API: the not-found page', async () => {
    respond = async () => {
      throw Object.assign(new Error('Not found'), { statusCode: 404 });
    };
    openPrint('/team/p-other/report?autoprint=0');
    expect(await screen.findByText(/not found|isn.t available|doesn.t exist/i)).toBeInTheDocument();
    expect(screen.queryByTestId('report-print-view')).toBeNull();
  });
});

describe('/reports: Download PDF and Export CSV', () => {
  it('PDF opens the print view with the current filters in a new tab; CSV downloads the export', async () => {
    openPrint('/reports?period=month&date=2026-11-15&calendar=sm&status=overdue');
    await screen.findByTestId('summary-cards');
    const pdf = screen.getByTestId('report-download-pdf');
    expect(pdf).toHaveAttribute('href', '/reports/print?period=month&date=2026-11-15&calendar=sm&person=all&status=overdue');
    expect(pdf).toHaveAttribute('target', '_blank');
    fireEvent.click(screen.getByTestId('report-export-csv'));
    await waitFor(() => expect(downloads).toHaveLength(1));
    expect(downloads[0][0]).toBe('/api/reports/v2/export?period=month&date=2026-11-15&calendar=sm&person=all&status=overdue&format=csv');
    expect(downloads[0][1]).toBe('HACA-Report-Week 49 2026 30 Nov to 6 Dec-SM Calendar-Everyone.csv');
  });
});

describe("one person's downloads need team.profile.report", () => {
  const as = (role: string) => {
    viewer = { _id: `${role}-1`, name: role, role, status: 'active' };
  };
  const PERSON = '/reports?period=month&date=2026-11-15&calendar=sm&person=p-asha';

  it('/reports with a person selected: SM Manager and Viewer get no Download PDF / Export CSV', async () => {
    for (const role of ['sm_manager', 'viewer']) {
      as(role);
      openPrint(PERSON);
      await screen.findByTestId('summary-cards');
      expect(screen.queryByTestId('report-downloads'), role).toBeNull();
      cleanup();
    }
  });

  it('/reports with everyone: SM Manager and Viewer keep the buttons (report.view)', async () => {
    for (const role of ['sm_manager', 'viewer']) {
      as(role);
      openPrint('/reports?period=month&date=2026-11-15&calendar=sm');
      await screen.findByTestId('summary-cards');
      expect(screen.getByTestId('report-download-pdf'), role).toBeInTheDocument();
      expect(screen.getByTestId('report-export-csv'), role).toBeInTheDocument();
      cleanup();
    }
  });

  it('/reports with a person selected: the Creative Manager keeps the buttons; an Executive gets none', async () => {
    as('creative_lead');
    openPrint(PERSON);
    await screen.findByTestId('summary-cards');
    expect(screen.getByTestId('report-download-pdf')).toHaveAttribute('href', '/reports/print?period=month&date=2026-11-15&calendar=sm&person=p-asha');
    cleanup();
    as('executive');
    openPrint(PERSON);
    await screen.findByTestId('summary-cards');
    expect(screen.queryByTestId('report-downloads')).toBeNull();
  });

  it('print view of one person: "Not available" for SM Manager, Viewer and Executive, with no export request', async () => {
    for (const role of ['sm_manager', 'viewer', 'executive']) {
      as(role);
      calls.length = 0;
      openPrint('/reports/print?period=month&date=2026-11-15&calendar=sm&person=p-asha&autoprint=0');
      expect(await screen.findByTestId('print-not-available'), role).toHaveTextContent('Not available');
      expect(exportCalls(), role).toEqual([]);
      cleanup();
      openPrint('/team/p-asha/report?autoprint=0');
      expect(await screen.findByTestId('print-not-available'), role).toBeInTheDocument();
      expect(exportCalls(), role).toEqual([]);
      cleanup();
    }
    expect(printSpy).not.toHaveBeenCalled();
  });

  it('print view: everyone still prints for SM Manager; one person prints for the Creative Manager', async () => {
    as('sm_manager');
    openPrint('/reports/print?period=week&date=2026-12-02&calendar=sm&person=all&autoprint=0');
    expect(await screen.findByTestId('report-print-view')).toBeInTheDocument();
    cleanup();
    as('creative_lead');
    openPrint('/reports/print?period=week&date=2026-12-02&calendar=sm&person=p-asha&autoprint=0');
    expect(await screen.findByTestId('report-print-view')).toBeInTheDocument();
    expect(new URLSearchParams(exportCalls().at(-1)!.split('?')[1]).get('person')).toBe('p-asha');
  });

  it('a 403 from the export shows "Not available"', async () => {
    respond = async () => {
      throw Object.assign(new Error('Forbidden'), { statusCode: 403 });
    };
    openPrint('/reports/print?period=week&date=2026-12-02&calendar=sm&person=p-asha&autoprint=0');
    expect(await screen.findByTestId('print-not-available')).toHaveTextContent('Not available');
  });
});

// Rework tracking: the Reworks column, the rework section, and one person's rework list.
const REWORK = {
  totalReworks: 3, stepsSentBack: 2, onOtherWorks: 1, reviewedSteps: 4, firstPassSteps: 2, firstPassRate: 50,
  byCause: [
    { cause: 'Brief unclear', group: 'not_worker_side', count: 1 }, { cause: 'Creative direction unclear', group: 'not_worker_side', count: 0 },
    { cause: 'Technical error', group: 'worker_side', count: 2 }, { cause: 'Brand guideline deviation', group: 'worker_side', count: 0 },
    { cause: 'Scope change', group: 'not_worker_side', count: 0 }, { cause: 'Approval delay', group: 'not_worker_side', count: 0 },
    { cause: 'Other', group: 'other', count: 0 }, { cause: 'Not recorded', group: 'not_recorded', count: 0 },
  ],
  byCauseGroup: [
    { group: 'worker_side', label: 'Worker side', count: 2 }, { group: 'not_worker_side', label: 'Not worker side', count: 1 },
    { group: 'other', label: 'Other', count: 0 }, { group: 'not_recorded', label: 'Not recorded', count: 0 },
  ],
};
describe('Print view: rework', () => {
  it('the Reworks column and the rework section', async () => {
    respond = async () => {
      const base = exported({ summary: { ...exported().summary, rework: REWORK } });
      base.works.items[0] = { ...base.works.items[0], reworks: 2 } as never;
      return { data: base };
    };
    openPrint('/reports/print?period=week&date=2026-12-02&calendar=sm&autoprint=0');
    await screen.findByTestId('report-print-view');
    const table = screen.getByTestId('print-works-table');
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toContain('Reworks');
    expect(within(table).getAllByTestId('print-work-reworks')[0]).toHaveTextContent('2');
    const section = screen.getByTestId('print-rework');
    expect(within(section).getByTestId('rework-total')).toHaveTextContent('3');
    expect(within(section).getByTestId('rework-firstpass')).toHaveTextContent('50% (2 of 4 reviewed steps)');
    expect(within(section).getByTestId('rework-group-worker_side')).toHaveTextContent('Worker side2');
    expect(within(section).getByTestId('rework-other-works')).toHaveTextContent('1 on works published in another period');
    // Everyone: no per-person list.
    expect(screen.queryByTestId('print-rework-details')).toBeNull();
  });

  it('one person: each rework in the period, with work, cause and group', async () => {
    respond = async () => ({
      data: exported({
        filters: { ...exported().filters, person: 'p-asha', personName: 'Asha Pillai' },
        summary: { ...exported().summary, rework: REWORK },
        reworkDetails: [
          { workId: 'w1', topic: 'Reel 1', publishDate: '2026-12-02', stepId: 's1', stageKey: 'Script', date: '2026-12-01', version: 1, reviewerName: 'Leela', cause: 'Technical error', causeGroup: 'worker_side', causeGroupLabel: 'Worker side', comment: 'Typo', ownerId: 'p-asha', ownerName: 'Asha' },
        ],
      }),
    });
    openPrint('/team/p-asha/report?period=week&date=2026-12-02&calendar=sm&autoprint=0');
    await screen.findByTestId('report-print-view');
    const list = screen.getByTestId('print-rework-details');
    expect(within(list).getByTestId('rework-round-work')).toHaveTextContent('Reel 1 · Script');
    expect(within(list).getByTestId('rework-round-cause')).toHaveTextContent('Technical error');
    expect(within(list).getByTestId('rework-group-chip')).toHaveTextContent('Worker side');
    expect(list).toHaveTextContent('Sent back by Leela');
    expect(screen.queryByTestId('rework-coaching')).toBeNull();
  });
});
