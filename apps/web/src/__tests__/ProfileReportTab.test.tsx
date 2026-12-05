import '@testing-library/jest-dom';
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, within, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { COLLECTING_BASELINE } from '@mmp/shared';

// R4: the profile "Report" tab is the /reports engine (GET /api/reports/v2) with the person fixed
// to the profile, plus the person-only quality block.
const calls: string[] = [];
let viewer: Record<string, unknown> = { _id: 'head-1', role: 'creative_lead', name: 'Marketing Head' };
let respondReport: (url: string) => Promise<unknown> = async () => ({ data: report() });
const profiles: Record<string, unknown> = {};

vi.mock('../lib/api', () => ({
  apiFetch: vi.fn(async (url: string) => {
    calls.push(url);
    if (url.startsWith('/api/reports/v2')) return respondReport(url);
    const m = url.match(/^\/api\/team\/([^/?]+)(\/[a-z]+)?/);
    if (m) {
      if (!profiles[m[1]]) throw Object.assign(new Error('Not found'), { status: 404 });
      if (m[2] === '/overview') return { success: true, data: overview };
      if (m[2] === '/kpis') return { success: true, data: { period: { label: 'December 2026' }, canDownload: true, worker: { stepsDue: 1 }, creativeHead: null } };
      if (m[2]) return { success: true, data: {} };
      return { success: true, data: profiles[m[1]] };
    }
    return { data: [] };
  }),
}));
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: viewer, logout: vi.fn(), hasPermission: () => true }),
}));
// Charts are stubbed; the trend chart prints its data so both screens can be compared exactly.
vi.mock('recharts', async () => {
  const Stub = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  const Trend = ({ data, children }: { data?: unknown; children?: React.ReactNode }) => (
    <div>
      <pre data-testid="trend-data">{JSON.stringify(data)}</pre>
      {children}
    </div>
  );
  const Nothing = () => null;
  return {
    ResponsiveContainer: Stub, ComposedChart: Trend, PieChart: Stub, BarChart: Stub, LineChart: Stub,
    Pie: Nothing, Cell: Nothing, Area: Nothing, Line: Nothing, Bar: Nothing, LabelList: Nothing, Legend: Nothing,
    XAxis: Nothing, YAxis: Nothing, CartesianGrid: Nothing, Tooltip: Nothing,
  };
});

import { WorkerProfilePage } from '../pages/team/WorkerProfilePage';
import { ReportsOverviewPage } from '../pages/reports/ReportsOverviewPage';

const overview = {
  rightNow: [{ _id: 'st-1', workItemId: 'w-1', title: 'Diwali Reel', stageKey: 'Content', status: 'In Progress', deadline: '2026-12-08', measures: { workTimeFormatted: '2h', approvalWaitFormatted: '—' } }],
  nextUp: [{ _id: 'st-2', workItemId: 'w-2', title: 'Launch Post', stageKey: 'Script', status: 'Not Started', deadline: '2026-12-10', measures: { workTimeFormatted: '—', approvalWaitFormatted: '—' } }],
  loadTrend: [],
};

const writer = {
  _id: 'user-1',
  name: 'Asha Pillai',
  role: 'executive',
  jobRole: 'Writer',
  department: { _id: 'dept-1', name: 'SEO & Content' },
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
  kpis: { inProgressCount: 2, waitingApprovalCount: 1, lateCount: 0, onTimeRate: 95, averageRating: null, ratingCount: 1 },
};

const quality = (over: Record<string, unknown> = {}) => ({
  ratingsCount: 2,
  averageRating: null,
  ratingDistribution: null,
  firstPassRate: 100,
  firstPassCount: 2,
  firstPassBase: 2,
  ...over,
});

function report(over: Record<string, unknown> = {}) {
  return {
    period: { type: 'month', start: '2026-11-01', end: '2026-11-30', label: 'November 2026', prevKey: '2026-10-01', nextKey: '2026-12-01', buckets: [] },
    filters: { period: 'month', date: '2026-11-15', calendar: 'all', person: 'user-1', personName: 'Asha Pillai', status: 'all', delay: 'all', q: '', sort: 'publish' },
    people: [{ id: 'user-1', name: 'Asha Pillai' }],
    summary: {
      planned: 7, approved: 6, awaitingPlanApproval: 1, completed: 4, onTime: 3, late: 1, pending: 2,
      pendingBreakdown: { overdue: 1, waitingApproval: 1, inProgress: 0, notStarted: 0 },
      lateOverdueNow: { completedLate: 1, overdueWorks: 1, overdueSteps: 2, stepsHandedInLate: 1 },
      stuck: 0,
    },
    statusBreakdown: [
      { bucket: 'completed_on_time', label: 'Completed on time', count: 3 },
      { bucket: 'completed_late', label: 'Completed late', count: 1 },
      { bucket: 'overdue', label: 'Overdue', count: 1 },
    ],
    byCalendar: [{ calendar: 'sm', name: 'SM Calendar', planned: 7, approved: 6, awaitingPlanApproval: 1, completed: 4, onTime: 3, late: 1, pending: 2 }],
    trend: [{ key: '2026-11-02', label: 'Week 45', start: '2026-11-02', end: '2026-11-08', planned: 3, completed: 2, onTime: 2 }],
    delayReasons: { total: 1, byCategory: [{ category: 'Brief unclear', count: 1 }] },
    works: {
      items: [
        { id: 'w1', topic: 'Diwali Reel', contentType: 'Reel', calendar: 'sm', calendarName: 'SM Calendar', publishDate: '2026-11-12', rowStatus: 'approved', bucket: 'completed_late', bucketLabel: 'Completed late', completedDate: '2026-11-13', daysLate: 1, daysOverdue: 0, stuck: false, current: null, rootCause: 'Script handed in 1 day late (Asha Pillai): Brief unclear' },
      ],
      total: 1, page: 1, limit: 50,
    },
    quality: quality(),
    ...over,
  };
}

const v2Calls = () => calls.filter((c) => c.startsWith('/api/reports/v2'));
const lastQuery = () => new URLSearchParams(v2Calls().at(-1)!.split('?')[1]);

const openProfile = (url: string) =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/team/:id" element={<WorkerProfilePage />} />
        <Route path="/profile" element={<WorkerProfilePage />} />
      </Routes>
    </MemoryRouter>
  );

let mql: ((q: string) => boolean) | null = null;
beforeEach(() => {
  calls.length = 0;
  viewer = { _id: 'head-1', role: 'creative_lead', name: 'Marketing Head' };
  respondReport = async () => ({ data: report() });
  for (const k of Object.keys(profiles)) delete profiles[k];
  profiles['user-1'] = writer;
  mql = null;
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (q: string) => ({ matches: mql ? mql(q) : false, media: q, addEventListener: () => {}, removeEventListener: () => {} }),
  });
});
afterEach(() => {
  cleanup();
  // @ts-expect-error reset between tests
  delete window.matchMedia;
});

describe('Profile Report tab', () => {
  it('replaces Performance; shows the API values for person=<id>, with no Person picker', async () => {
    openProfile('/team/user-1');
    await screen.findByText('Asha Pillai');
    expect(screen.queryByRole('button', { name: 'Performance' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Report' }));
    await screen.findByTestId('summary-cards');
    expect(lastQuery().get('person')).toBe('user-1');
    expect(screen.getByTestId('card-planned-value')).toHaveTextContent('7');
    expect(screen.getByTestId('card-completed-value')).toHaveTextContent('4');
    expect(screen.getByTestId('card-pending-value')).toHaveTextContent('2');
    expect(screen.getByTestId('card-late-value')).toHaveTextContent('1');
    expect(screen.getByText('Diwali Reel', { selector: '[data-testid="works"] *' })).toBeInTheDocument();
    expect(screen.queryByTestId('filter-person')).toBeNull();
    // Weekly | Monthly | Yearly with ‹ ›, and the calendar filter (All + the calendars).
    for (const id of ['period-week', 'period-month', 'period-year', 'filter-calendar']) expect(screen.getByTestId(id)).toBeInTheDocument();
    expect(screen.getByTestId('profile-coaching-note')).toHaveTextContent('For coaching only');
    expect(screen.getByTestId('profile-coaching-note')).toHaveTextContent('nothing is compared with anyone else');
  });

  it('a filter change keeps the person fixed; ?tab=report reopens the tab on reload', async () => {
    openProfile('/team/user-1?tab=report&period=month&date=2026-11-15');
    await screen.findByTestId('summary-cards');
    expect(lastQuery().get('period')).toBe('month');
    fireEvent.change(screen.getByTestId('filter-calendar'), { target: { value: 'sm' } });
    await waitFor(() => expect(lastQuery().get('calendar')).toBe('sm'));
    expect(lastQuery().get('person')).toBe('user-1');
  });

  it('an executive on /profile gets their own report (person=<self>)', async () => {
    viewer = { _id: 'user-1', role: 'executive', name: 'Asha Pillai' };
    openProfile('/profile?tab=report');
    await screen.findByTestId('summary-cards');
    expect(v2Calls().length).toBeGreaterThan(0);
    expect(v2Calls().every((u) => new URLSearchParams(u.split('?')[1]).get('person') === 'user-1')).toBe(true);
  });

  it('an executive on another profile gets the not-found page and no report', async () => {
    viewer = { _id: 'user-1', role: 'executive', name: 'Asha Pillai' };
    openProfile('/team/user-2?tab=report');
    expect(await screen.findByText('Profile Not Found')).toBeInTheDocument();
    expect(v2Calls()).toHaveLength(0);
  });
});

describe('Profile Report tab: downloads (R5)', () => {
  it('team.profile.report: Download PDF opens this person’s print view with the filters; Export CSV is there', async () => {
    viewer = { _id: 'admin-1', role: 'admin', name: 'Admin' };
    openProfile('/team/user-1?tab=report&period=month&date=2026-11-15&calendar=sm');
    await screen.findByTestId('summary-cards');
    expect(screen.getByTestId('report-download-pdf')).toHaveAttribute('href', '/team/user-1/report?period=month&date=2026-11-15&calendar=sm');
    expect(screen.getByTestId('report-export-csv')).toBeInTheDocument();
  });
  it('an Executive on their own profile: no download (the current rule)', async () => {
    viewer = { _id: 'user-1', role: 'executive', name: 'Asha Pillai' };
    openProfile('/profile?tab=report');
    await screen.findByTestId('summary-cards');
    expect(screen.queryByTestId('report-downloads')).toBeNull();
  });
  it('the old PDF/CSV buttons are gone from the Overview', async () => {
    viewer = { _id: 'admin-1', role: 'admin', name: 'Admin' };
    openProfile('/team/user-1');
    expect(await screen.findByText(/Right Now \(1\)/)).toBeInTheDocument();
    expect(screen.queryByTestId('profile-download-row')).toBeNull();
    expect(screen.queryByTestId('profile-download-pdf')).toBeNull();
    expect(screen.queryByTestId('profile-download-csv')).toBeNull();
  });
});

describe('Profile Report tab: quality', () => {
  it('under 3 ratings: "Collecting baseline", no distribution, first pass shown', async () => {
    openProfile('/team/user-1?tab=report');
    await screen.findByTestId('profile-quality');
    expect(screen.getByTestId('quality-rating-value')).toHaveTextContent(COLLECTING_BASELINE);
    expect(screen.getByTestId('quality-rating-count')).toHaveTextContent('2 ratings in this period');
    expect(screen.queryByTestId('quality-score-5')).toBeNull();
    expect(screen.getByTestId('quality-firstpass-value')).toHaveTextContent('100%');
  });

  it('3 or more ratings: the average and the distribution', async () => {
    respondReport = async () => ({
      data: report({
        quality: quality({
          ratingsCount: 3, averageRating: 4, firstPassRate: 50, firstPassCount: 1, firstPassBase: 2,
          ratingDistribution: [1, 2, 3, 4, 5].map((score) => ({ score, count: score >= 3 ? 1 : 0 })),
        }),
      }),
    });
    openProfile('/team/user-1?tab=report');
    await screen.findByTestId('profile-quality');
    expect(screen.getByTestId('quality-rating-value')).toHaveTextContent('4.0');
    expect(screen.getByTestId('quality-score-5')).toHaveTextContent('1');
    expect(screen.getByTestId('quality-score-1')).toHaveTextContent('0');
    expect(screen.getByTestId('quality-firstpass-value')).toHaveTextContent('50%');
    expect(screen.getByTestId('quality-firstpass')).toHaveTextContent('1 of 2');
  });

  it('/reports never shows a quality block', async () => {
    render(
      <MemoryRouter initialEntries={['/reports?person=user-1']}>
        <Routes>
          <Route path="/reports" element={<ReportsOverviewPage />} />
        </Routes>
      </MemoryRouter>
    );
    await screen.findByTestId('summary-cards');
    expect(screen.queryByTestId('profile-quality')).toBeNull();
  });
});

describe('Profile Report tab: same numbers as /reports', () => {
  it('the same filters with Person = X on /reports and on X\u2019s profile: identical query, cards, trend and works', async () => {
    const filters = 'period=month&date=2026-11-15&calendar=sm';
    const reports = render(
      <MemoryRouter initialEntries={[`/reports?${filters}&person=user-1`]}>
        <Routes>
          <Route path="/reports" element={<ReportsOverviewPage />} />
        </Routes>
      </MemoryRouter>
    );
    await screen.findByTestId('summary-cards');
    const onReports = {
      query: v2Calls().at(-1),
      cards: screen.getByTestId('summary-cards').textContent,
      trend: screen.getByTestId('trend-data').textContent,
      works: screen.getByTestId('works').textContent,
    };
    reports.unmount();
    calls.length = 0;

    openProfile(`/team/user-1?tab=report&${filters}`);
    await screen.findByTestId('summary-cards');
    expect(v2Calls().at(-1)).toBe(onReports.query);
    expect(screen.getByTestId('summary-cards').textContent).toBe(onReports.cards);
    expect(screen.getByTestId('trend-data').textContent).toBe(onReports.trend);
    expect(screen.getByTestId('works').textContent).toBe(onReports.works);
  });
});

describe('Profile: the old figures are gone, the rest stays', () => {
  it('no top strip, no Work figures cards, no time summary; Right Now and Next Up render; other tabs stay', async () => {
    openProfile('/team/user-1');
    await screen.findByText('Asha Pillai');
    expect(await screen.findByText(/Right Now \(1\)/)).toBeInTheDocument();
    expect(screen.getByText(/Next Up \(1\)/)).toBeInTheDocument();
    // The old strip (On-Time Rate 95%, "< 3 ratings"), the 12 cards and the time summary.
    expect(screen.queryByText('95%')).toBeNull();
    expect(screen.queryByText('< 3 ratings')).toBeNull();
    expect(screen.queryByTestId('profile-on-time')).toBeNull();
    expect(screen.queryByTestId('profile-kpis')).toBeNull();
    expect(screen.queryByTestId('profile-time-summary')).toBeNull();
    // R5: the old download left the Overview (Download PDF / Export CSV are on the Report tab).
    expect(screen.queryByTestId('profile-download-row')).toBeNull();
    for (const name of ['Overview', 'Work', 'Report', 'Ratings', 'Activity', 'Changes Log']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    // No /performance request any more.
    expect(calls.some((u) => u.includes('/performance'))).toBe(false);
  });
});

describe('Profile Report tab: phone (360px)', () => {
  it('same rules as /reports: stacked works, no wide table, no sideways scroll, 44px controls', async () => {
    mql = (q) => q.includes('max-width: 767px');
    openProfile('/team/user-1?tab=report');
    await screen.findByTestId('summary-cards');
    expect(screen.queryByTestId('works-table')).toBeNull();
    expect(within(screen.getByTestId('works-cards')).getAllByTestId('work-card')).toHaveLength(1);
    expect(screen.getByTestId('summary-cards').className).toMatch(/grid-cols-1 min-\[360px\]:grid-cols-2/);
    expect(screen.getByTestId('profile-quality').className).toMatch(/grid-cols-1 min-\[360px\]:grid-cols-2/);
    expect(screen.getByTestId('summary-cards').closest('.overflow-x-hidden')).not.toBeNull();
    for (const el of [
      ...within(screen.getByRole('group', { name: 'Report filters' })).getAllByRole('button'),
      screen.getByTestId('filter-calendar'),
      screen.getByTestId('works-search'),
      screen.getByTestId('works-status'),
      screen.getByTestId('works-sort'),
    ]) {
      expect(el.className, el.getAttribute('data-testid') || el.textContent || '').toMatch(/\b(h-11|min-h-\[44px\])/);
    }
  });
});
