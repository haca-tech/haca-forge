import '@testing-library/jest-dom';
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, within, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// Rework tracking (display only): the rework card on Reports and the profile, the Reworks column
// (sortable) and "Has rework" filter, the work panel's rounds, the profile's details and the
// needs-coaching note exactly as the API sends them.
const calls: string[] = [];
let reportData: () => Record<string, unknown> = () => report();
let detailData: () => Record<string, unknown> = () => detail();
vi.mock('../lib/api', () => ({
  apiFetch: vi.fn(async (url: string) => {
    calls.push(url);
    if (url.startsWith('/api/reports/v2/works/')) return { data: detailData() };
    if (url.startsWith('/api/reports/v2')) return { data: reportData() };
    return { data: [] };
  }),
  apiDownload: vi.fn(),
}));
vi.mock('../lib/access', () => ({ useAccess: () => ({ can: () => true, seesAll: true }) }));
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { _id: 'u1', name: 'Head', role: 'admin', status: 'active' }, logout: vi.fn(), hasPermission: () => true }),
}));
vi.mock('recharts', async () => {
  const Stub = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  const Nothing = () => null;
  return { ResponsiveContainer: Stub, ComposedChart: Stub, PieChart: Stub, Pie: Nothing, Cell: Nothing, Area: Nothing, Line: Nothing, XAxis: Nothing, YAxis: Nothing, CartesianGrid: Nothing, Tooltip: Nothing };
});

import { ReportsOverviewPage } from '../pages/reports/ReportsOverviewPage';
import { ReportWorkPanel } from '../pages/reports/ReportWorkPanel';
import { ProfileReportTab } from '../pages/team/ProfileReportTab';
import { ReworkCard, StepRework } from '../pages/reports/reworkKit';

const REWORK = {
  totalReworks: 5, stepsSentBack: 3, onOtherWorks: 0, reviewedSteps: 6, firstPassSteps: 3, firstPassRate: 50,
  byCause: [
    { cause: 'Brief unclear', group: 'not_worker_side', count: 1 },
    { cause: 'Creative direction unclear', group: 'not_worker_side', count: 0 },
    { cause: 'Technical error', group: 'worker_side', count: 2 },
    { cause: 'Brand guideline deviation', group: 'worker_side', count: 1 },
    { cause: 'Scope change', group: 'not_worker_side', count: 0 },
    { cause: 'Approval delay', group: 'not_worker_side', count: 0 },
    { cause: 'Other', group: 'other', count: 0 },
    { cause: 'Not recorded', group: 'not_recorded', count: 1 },
  ],
  byCauseGroup: [
    { group: 'worker_side', label: 'Worker side', count: 3 },
    { group: 'not_worker_side', label: 'Not worker side', count: 1 },
    { group: 'other', label: 'Other', count: 0 },
    { group: 'not_recorded', label: 'Not recorded', count: 1 },
  ],
};
const work = (i: number, reworks: number) => ({
  id: `w${i}`, topic: `Reel ${i}`, contentType: 'Reel', calendar: 'sm', calendarName: 'SM Calendar', publishDate: '2026-12-02', rowStatus: 'approved',
  bucket: 'in_progress', bucketLabel: 'In progress', completedDate: null, daysLate: 0, daysOverdue: 0, stuck: false, current: null, rootCause: null, reworks,
});
function report(over: Record<string, unknown> = {}) {
  return {
    period: { type: 'week', start: '2026-11-30', end: '2026-12-06', label: 'Week 49, 2026 (30 Nov to 6 Dec)', prevKey: '2026-11-23', nextKey: '2026-12-07', buckets: [] },
    filters: { period: 'week', date: '2026-12-02', calendar: 'all', person: 'all', personName: null, status: 'all', delay: 'all', q: '', sort: 'publish', rework: 'all' },
    people: [{ id: 'p-asha', name: 'Asha' }],
    summary: {
      planned: 2, approved: 2, awaitingPlanApproval: 0, completed: 0, onTime: 0, late: 0, pending: 2,
      pendingBreakdown: { overdue: 0, waitingApproval: 0, inProgress: 2, notStarted: 0 },
      lateOverdueNow: { completedLate: 0, overdueWorks: 0, overdueSteps: 0, stepsHandedInLate: 0 },
      stuck: 0,
      rework: REWORK,
    },
    statusBreakdown: [{ bucket: 'in_progress', label: 'In progress', count: 2 }],
    byCalendar: [],
    trend: [],
    delayReasons: { total: 0, byCategory: [] },
    works: { items: [work(1, 3), work(2, 0)], total: 2, page: 1, limit: 50 },
    ...over,
  };
}
const round = (version: number, cause: string | null, group: string | null, extra: Record<string, unknown> = {}) => ({
  date: `2026-12-0${version}`, version, reviewerName: 'Leela', cause, causeGroup: group, causeGroupLabel: group === 'worker_side' ? 'Worker side' : group === 'not_worker_side' ? 'Not worker side' : group ? 'Not recorded' : null,
  comment: null, ownerId: 'p-asha', ownerName: 'Asha', ...extra,
});
const tstep = (id: string, stageKey: string, rounds: unknown[]) => ({
  id, stageKey, stageOrder: 1, status: 'Approved', isSkipped: false, isLocked: false, ownerId: 'p-asha', ownerName: 'Asha', due: null, unlocked: null, started: null,
  submitted: null, latestSubmitted: null, approved: '2026-12-04', posted: null, daysLate: 0, daysOverdue: 0, approvalWait: null, delayReason: null, upstream: null,
  causedBy: null, blocker: null, pause: null, reworks: rounds.length, reworkRounds: rounds,
});
function detail() {
  return {
    work: work(1, 3),
    steps: [
      tstep('s1', 'Script', [round(1, 'Technical error', 'worker_side', { comment: 'Typo in the hook' }), round(2, 'Brief unclear', 'not_worker_side')]),
      tstep('s2', 'Design', [round(3, null, null)]),
      tstep('s3', 'Edit', []),
    ],
    stuckAt: null,
    rootCause: null,
    totalReworks: 3,
    plan: null,
  };
}

const setWidth = (narrow: boolean) =>
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (q: string) => ({ matches: narrow && q.includes('max-width'), media: q, addEventListener: () => {}, removeEventListener: () => {} }),
  });
beforeEach(() => {
  calls.length = 0;
  reportData = () => report();
  detailData = () => detail();
  setWidth(false);
});
afterEach(() => cleanup());

const lastReportQuery = () => new URLSearchParams(calls.filter((c) => c.startsWith('/api/reports/v2?')).at(-1)!.split('?')[1]);

describe('Rework card', () => {
  it('total, steps sent back, first pass, cause groups (labelled) and the causes with a count', () => {
    render(<ReworkCard rework={REWORK as never} />);
    expect(screen.getByTestId('rework-total')).toHaveTextContent('5');
    expect(screen.getByTestId('rework-sent-back')).toHaveTextContent('change requests in this period · 3 steps sent back');
    expect(screen.getByTestId('rework-firstpass')).toHaveTextContent('First pass: 50% (3 of 6 reviewed steps)');
    expect(within(screen.getByTestId('rework-groups')).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Worker side3', 'Not worker side1', 'Other0', 'Not recorded1']);
    const causes = within(screen.getByTestId('rework-causes')).getAllByTestId('rework-cause').map((li) => li.textContent);
    expect(causes).toEqual(['Brief unclearNot worker side1', 'Technical errorWorker side2', 'Brand guideline deviationWorker side1', 'Not recordedNot recorded1']);
    expect(screen.queryByTestId('rework-other-works')).toBeNull();
  });

  it('nothing in the period: zero and a plain line, no first pass yet', () => {
    const none = { ...REWORK, totalReworks: 0, stepsSentBack: 0, reviewedSteps: 0, firstPassSteps: 0, firstPassRate: null, byCause: REWORK.byCause.map((c) => ({ ...c, count: 0 })), byCauseGroup: REWORK.byCauseGroup.map((g) => ({ ...g, count: 0 })) };
    render(<ReworkCard rework={none as never} />);
    expect(screen.getByTestId('rework-total')).toHaveTextContent('0');
    expect(screen.getByTestId('rework-causes-none')).toHaveTextContent('No change requests in this period.');
    expect(screen.getByTestId('rework-firstpass')).toHaveTextContent('First pass: No reviewed steps');
  });

  it('no data from the API: no card', () => {
    const { container } = render(<ReworkCard rework={undefined} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('Reports page', () => {
  const open = (path = '/reports') =>
    render(
      <MemoryRouter initialEntries={[path]}>
        <ReportsOverviewPage />
      </MemoryRouter>
    );

  it('the rework card, and the Reworks column with each work\'s figure', async () => {
    open();
    await screen.findByTestId('rework-card');
    const table = screen.getByTestId('works-table');
    expect(within(table).getAllByRole('columnheader').map((h) => h.textContent)).toContain('Reworks');
    expect(within(table).getAllByTestId('work-reworks').map((c) => c.textContent)).toEqual(['3', '0']);
  });

  it('the Reworks header sorts by most reworks, and back', async () => {
    open();
    await screen.findByTestId('works-table');
    fireEvent.click(screen.getByTestId('works-sort-reworks'));
    await waitFor(() => expect(lastReportQuery().get('sort')).toBe('reworks'));
    expect(screen.getByTestId('works-sort-reworks').closest('th')).toHaveAttribute('aria-sort', 'descending');
    expect(screen.getByTestId('works-sort')).toHaveValue('reworks');
    fireEvent.click(screen.getByTestId('works-sort-reworks'));
    await waitFor(() => expect(lastReportQuery().get('sort')).toBeNull());
  });

  it('"Has rework" filter', async () => {
    open();
    await screen.findByTestId('works-table');
    fireEvent.change(screen.getByTestId('works-rework'), { target: { value: 'has' } });
    await waitFor(() => expect(lastReportQuery().get('rework')).toBe('has'));
    fireEvent.change(screen.getByTestId('works-rework'), { target: { value: 'all' } });
    await waitFor(() => expect(lastReportQuery().get('rework')).toBeNull());
  });

  it('on a phone: the work card shows its reworks', async () => {
    setWidth(true);
    open();
    const cards = await screen.findAllByTestId('work-card');
    expect(within(cards[0]).getByTestId('work-card-reworks')).toHaveTextContent('Reworks: 3');
    expect(within(cards[1]).queryByTestId('work-card-reworks')).toBeNull();
  });

  it('everyone: no coaching note, no per-person list', async () => {
    open();
    await screen.findByTestId('rework-card');
    expect(screen.queryByTestId('rework-coaching')).toBeNull();
    expect(screen.queryByTestId('rework-details-toggle')).toBeNull();
  });
});

describe('Work panel', () => {
  it('Total reworks, and each step\'s "Rework N rounds" opens its rounds', async () => {
    render(
      <MemoryRouter>
        <ReportWorkPanel workId="w1" onClose={() => {}} />
      </MemoryRouter>
    );
    expect(await screen.findByTestId('panel-total-reworks')).toHaveTextContent('Total reworks 3');
    const script = screen.getByTestId('step-Script');
    const toggle = within(script).getByTestId('step-rework-toggle');
    expect(toggle).toHaveTextContent('Rework 2 rounds');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(within(script).queryByTestId('rework-rounds')).toBeNull();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const rounds = within(script).getAllByTestId('rework-round');
    expect(rounds).toHaveLength(2);
    expect(rounds[0]).toHaveTextContent('Version 1');
    expect(rounds[0]).toHaveTextContent('Sent back by Leela');
    expect(within(rounds[0]).getByTestId('rework-round-cause')).toHaveTextContent('Technical error');
    expect(within(rounds[0]).getByTestId('rework-group-chip')).toHaveTextContent('Worker side');
    expect(within(rounds[0]).getByTestId('rework-round-comment')).toHaveTextContent('Typo in the hook');
    expect(within(rounds[1]).getByTestId('rework-group-chip')).toHaveTextContent('Not worker side');
    // A round whose cause the viewer may not read (own-scope viewer, someone else's step).
    fireEvent.click(within(screen.getByTestId('step-Design')).getByTestId('step-rework-toggle'));
    expect(within(screen.getByTestId('step-Design')).getByTestId('rework-round')).toHaveTextContent('Cause shown to the step owner and leads');
    // A step never sent back shows nothing.
    expect(within(screen.getByTestId('step-Edit')).queryByTestId('step-rework')).toBeNull();
  });

  it('one round reads "Rework 1 round"', () => {
    render(<StepRework reworks={1} rounds={[round(1, 'Other', 'other') as never]} />);
    expect(screen.getByTestId('step-rework-toggle')).toHaveTextContent('Rework 1 round');
  });
});

describe('Profile Report tab', () => {
  const details = [
    { ...round(2, 'Technical error', 'worker_side', { comment: 'Again the typo' }), workId: 'w1', topic: 'Reel 1', publishDate: '2026-12-02', stepId: 's1', stageKey: 'Script' },
    { ...round(1, 'Not recorded', 'not_recorded'), workId: 'w2', topic: 'Reel 2', publishDate: '2026-12-03', stepId: 's9', stageKey: 'Design' },
  ];
  const openProfile = () =>
    render(
      <MemoryRouter initialEntries={['/team/p-asha?tab=report']}>
        <ProfileReportTab personId="p-asha" />
      </MemoryRouter>
    );

  it('the rework card with "View details" (every rework of this person) and the coaching note', async () => {
    const text = 'Worth a coaching conversation: 4 of 6 steps needed rework for worker-side reasons (Technical error ×3, Brand guideline deviation ×1).';
    reportData = () => report({ filters: { ...report().filters, person: 'p-asha', personName: 'Asha' }, reworkDetails: details, coaching: { text, workerSideSteps: 4, reviewedSteps: 6, byCause: [] } });
    openProfile();
    const card = await screen.findByTestId('rework-card');
    expect(within(card).getByTestId('rework-coaching')).toHaveTextContent(text);
    const toggle = within(card).getByTestId('rework-details-toggle');
    expect(toggle).toHaveTextContent('View details');
    fireEvent.click(toggle);
    expect(toggle).toHaveTextContent('Hide details');
    const rows = within(within(card).getByTestId('rework-details')).getAllByTestId('rework-round');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByTestId('rework-round-work')).toHaveTextContent('Reel 1 · Script');
    expect(rows[0]).toHaveTextContent('Again the typo');
    expect(within(rows[1]).getByTestId('rework-group-chip')).toHaveTextContent('Not recorded');
    expect(lastReportQuery().get('person')).toBe('p-asha');
  });

  it('no coaching note when the API sends none (the person themselves, or it does not apply)', async () => {
    reportData = () => report({ filters: { ...report().filters, person: 'p-asha' }, reworkDetails: [], coaching: null });
    openProfile();
    await screen.findByTestId('rework-card');
    expect(screen.queryByTestId('rework-coaching')).toBeNull();
    expect(screen.queryByTestId('rework-details-toggle')).toBeNull();
  });

  it('360px: the card and the details fit the screen (stacked, wrapping)', async () => {
    setWidth(true);
    reportData = () => report({ filters: { ...report().filters, person: 'p-asha' }, reworkDetails: details });
    openProfile();
    const card = await screen.findByTestId('rework-card');
    expect(card.firstElementChild!.className).toMatch(/grid-cols-1/);
    fireEvent.click(within(card).getByTestId('rework-details-toggle'));
    for (const row of within(card).getAllByTestId('rework-round')) expect(row.className).toMatch(/min-w-0/);
    expect(within(card).getByTestId('rework-details-toggle').className).toMatch(/h-11/);
  });
});
