import '@testing-library/jest-dom';
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, within, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation, useNavigate } from 'react-router-dom';

// The page (GET /api/reports/v2) and the panel (GET /api/reports/v2/works/:id), both mocked.
const calls: string[] = [];
let detail: (id: string) => Promise<unknown> = async () => ({ data: chainDetail() });
vi.mock('../lib/api', () => ({
  apiFetch: vi.fn(async (url: string) => {
    calls.push(url);
    const m = /^\/api\/reports\/v2\/works\/([^?]+)/.exec(url);
    if (m) return detail(decodeURIComponent(m[1]));
    if (url.startsWith('/api/reports/v2')) return { data: report() };
    return { data: [] };
  }),
}));
let perms: string[] = ['work.view_all'];
vi.mock('../lib/access', () => ({ useAccess: () => ({ can: (p: string) => perms.includes(p), seesAll: true }) }));
vi.mock('recharts', async () => {
  const Stub = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  const Nothing = () => null;
  return { ResponsiveContainer: Stub, ComposedChart: Stub, PieChart: Stub, Pie: Nothing, Cell: Nothing, Area: Nothing, Line: Nothing, XAxis: Nothing, YAxis: Nothing, CartesianGrid: Nothing, Tooltip: Nothing };
});

import { ReportsOverviewPage } from '../pages/reports/ReportsOverviewPage';
import { statusLine, type WorkDetailData } from '../pages/reports/ReportWorkPanel';

// ───────────────────────────── Fixtures (shapes of the R1 API) ─────────────────────────────

const workRow = (extra: Record<string, unknown> = {}) => ({
  id: 'w1',
  topic: 'Founder story reel',
  contentType: 'Reel',
  calendar: 'sm',
  calendarName: 'SM Calendar',
  publishDate: '2026-11-15',
  rowStatus: 'approved',
  bucket: 'completed_late',
  bucketLabel: 'Completed late',
  completedDate: '2026-11-16',
  daysLate: 1,
  daysOverdue: 0,
  stuck: false,
  current: null,
  rootCause: null,
  ...extra,
});

function report() {
  return {
    period: { type: 'week', start: '2026-11-09', end: '2026-11-15', label: 'Week 46, 2026 (9 Nov to 15 Nov)', prevKey: '2026-11-02', nextKey: '2026-11-16', buckets: [] },
    filters: { period: 'week', date: '2026-11-15', calendar: 'sm', person: 'all', personName: null, status: 'all', delay: 'all', q: '', sort: 'publish' },
    people: [],
    summary: {
      planned: 2, approved: 2, awaitingPlanApproval: 0, completed: 1, onTime: 0, late: 1, pending: 1,
      pendingBreakdown: { overdue: 1, waitingApproval: 0, inProgress: 0, notStarted: 0 },
      lateOverdueNow: { completedLate: 1, overdueWorks: 1, overdueSteps: 1, stepsHandedInLate: 1 },
      stuck: 1,
    },
    statusBreakdown: [],
    byCalendar: [],
    trend: [],
    delayReasons: { total: 0, byCategory: [] },
    works: { items: [workRow(), workRow({ id: 'w2', topic: 'Campus tour video', bucket: 'overdue', bucketLabel: 'Overdue', daysLate: 0, daysOverdue: 2 })], total: 2, page: 1, limit: 50 },
  };
}

const step = (stageKey: string, order: number, extra: Record<string, unknown> = {}) => ({
  id: `s-${stageKey}`,
  stageKey,
  stageOrder: order,
  status: 'Approved',
  isSkipped: false,
  isLocked: false,
  ownerId: `p-${stageKey}`,
  ownerName: null,
  due: '2026-11-07',
  unlocked: null,
  started: null,
  submitted: null,
  latestSubmitted: null,
  approved: null,
  posted: null,
  daysLate: 0,
  daysOverdue: 0,
  approvalWait: null,
  delayReason: null,
  upstream: null,
  causedBy: null,
  blocker: null,
  pause: null,
  ...extra,
});

const CHAIN = 'Script approved 3 days late (Asha Pillai): Brief unclear';
/** The late writer: Script handed in late with a reason; Shoot, Edit and Post late because of it. */
function chainDetail(): WorkDetailData {
  return {
    work: workRow({ rootCause: CHAIN }),
    stuckAt: null,
    rootCause: {
      kind: 'late_step', stepId: 's-Script', stageKey: 'Script', ownerId: 'p-writer', ownerName: 'Asha Pillai', days: 3, open: false,
      delayReason: { category: 'Brief unclear', note: 'Brief changed twice' }, approverName: null, approverNames: [], text: CHAIN,
    },
    steps: [
      step('Script', 1, { ownerName: 'Asha Pillai', due: '2026-11-07', started: '2026-11-06', submitted: '2026-11-10', approved: '2026-11-10', daysLate: 3, delayReason: { category: 'Brief unclear', note: 'Brief changed twice' }, approvalWait: { days: 0, approverName: 'Leela Nair', approverNames: [], waiting: false } }),
      step('Shoot', 2, { ownerName: 'Ravi Kumar', due: '2026-11-09', unlocked: '2026-11-10', submitted: '2026-11-12', approved: '2026-11-12', daysLate: 3, causedBy: `Caused by ${CHAIN}` }),
      step('Edit', 3, { ownerName: 'Meera Iyer', due: '2026-11-11', unlocked: '2026-11-12', submitted: '2026-11-13', approved: '2026-11-13', daysLate: 2, causedBy: `Caused by ${CHAIN}` }),
      step('Post', 4, { status: 'Published', ownerName: 'Sara Menon', due: '2026-11-15', posted: '2026-11-16', daysLate: 1, causedBy: `Caused by ${CHAIN}` }),
    ],
    plan: { submittedAt: '2026-10-01T00:00:00.000Z', approvedAt: '2026-10-03T00:00:00.000Z' },
  } as unknown as WorkDetailData;
}

const detailWith = (work: Record<string, unknown>, stuckAt: Record<string, unknown> | null, rest: Partial<Record<string, unknown>> = {}): WorkDetailData =>
  ({ ...chainDetail(), rootCause: null, work: workRow(work), stuckAt, ...rest }) as unknown as WorkDetailData;

// ───────────────────────────── Harness ─────────────────────────────

const LocationProbe = () => {
  const loc = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output data-testid="location">{loc.pathname + loc.search}</output>
      <button type="button" data-testid="browser-back" onClick={() => navigate(-1)}>
        back
      </button>
    </>
  );
};
const open = (url = '/reports?date=2026-11-15&calendar=sm') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route
          path="/reports"
          element={
            <>
              <ReportsOverviewPage />
              <LocationProbe />
            </>
          }
        />
      </Routes>
    </MemoryRouter>
  );
const workParam = () => new URLSearchParams(screen.getByTestId('location').textContent!.split('?')[1] || '').get('work');
const panel = () => screen.findByTestId('work-panel');
const ready = async () => within(await panel()).findByTestId('panel-statusline');

let mql: ((q: string) => boolean) | null = null;
beforeEach(() => {
  calls.length = 0;
  perms = ['work.view_all'];
  detail = async () => ({ data: chainDetail() });
  mql = null;
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (q: string) => ({ matches: mql ? mql(q) : false, media: q, addEventListener: () => {}, removeEventListener: () => {} }),
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  // @ts-expect-error reset between tests
  delete window.matchMedia;
});

describe('Work detail panel: opening and closing', () => {
  it('a row click opens the panel with ?work=<id>; X closes it and removes the parameter', async () => {
    open();
    const rows = await screen.findAllByTestId('work-row');
    fireEvent.click(rows[1]);
    expect(workParam()).toBe('w2');
    await ready();
    expect(calls).toContain('/api/reports/v2/works/w2');
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Founder story reel');
    fireEvent.click(screen.getByTestId('panel-close'));
    await waitFor(() => expect(screen.queryByTestId('work-panel')).toBeNull());
    expect(workParam()).toBeNull();
    expect(screen.getByTestId('location').textContent).toBe('/reports?date=2026-11-15&calendar=sm');
  });

  it('Enter and Space on a focused row open it; Esc closes it', async () => {
    open();
    const [row] = await screen.findAllByTestId('work-row');
    row.focus();
    fireEvent.keyDown(row, { key: 'Enter' });
    expect(workParam()).toBe('w1');
    await ready();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('work-panel')).toBeNull());
    expect(workParam()).toBeNull();
    fireEvent.keyDown(row, { key: ' ' });
    expect(workParam()).toBe('w1');
    expect(await panel()).toBeInTheDocument();
  });

  it('browser Back closes the panel', async () => {
    open();
    fireEvent.click((await screen.findAllByTestId('work-row'))[0]);
    await ready();
    fireEvent.click(screen.getByTestId('browser-back'));
    await waitFor(() => expect(screen.queryByTestId('work-panel')).toBeNull());
    expect(workParam()).toBeNull();
  });

  it('a shared link opens the panel directly; closing it keeps the filters', async () => {
    open('/reports?date=2026-11-15&calendar=sm&work=w9');
    await ready();
    expect(calls).toContain('/api/reports/v2/works/w9');
    fireEvent.click(screen.getByTestId('panel-close'));
    await waitFor(() => expect(screen.queryByTestId('work-panel')).toBeNull());
    expect(screen.getByTestId('location').textContent).toBe('/reports?date=2026-11-15&calendar=sm');
  });
});

describe('Work detail panel: content', () => {
  it('header: topic, type, calendar, publish date and the status badge in the table colours', async () => {
    open('/reports?work=w1');
    await ready();
    const p = screen.getByTestId('work-panel');
    expect(within(p).getByTestId('panel-title')).toHaveTextContent('Founder story reel');
    expect(within(p).getByTestId('panel-calendar')).toHaveTextContent('SM Calendar');
    expect(within(p).getByText('Reel')).toBeInTheDocument();
    expect(within(p).getByTestId('panel-publish')).toHaveTextContent(/Publish 15 Nov/);
    expect(within(p).getByTestId('panel-status')).toHaveTextContent('Completed late');
    expect(within(p).getByTestId('panel-status')).toHaveClass('status-chip', 'status-changes');
  });

  const line = (work: Record<string, unknown>, stuck: Record<string, unknown> | null) => statusLine(detailWith(work, stuck));
  const pending = (bucket: string, daysOverdue = 0) => ({ bucket, bucketLabel: bucket, daysLate: 0, daysOverdue, completedDate: null });
  const at = (state: string, extra: Record<string, unknown> = {}) => ({ stepId: 's-x', stageKey: 'Edit', ownerId: 'p1', ownerName: 'Anu', state, days: 2, ...extra });

  it('status line: every variant, from the API fields', () => {
    expect(line(pending('overdue', 2), at('in_progress_overdue'))).toBe('Overdue 2 days — stuck at Edit (Anu, in progress)');
    expect(line(pending('overdue', 4), at('not_started_overdue', { stageKey: 'Script', ownerName: 'Nikhil' }))).toBe('Overdue 4 days — stuck at Script (Nikhil, not started)');
    expect(line(pending('waiting_approval'), at('waiting_approval', { stageKey: 'Design', days: 3, approverNames: ['Leela Nair', 'Gautam Rao'] }))).toBe('Waiting 3 days for approval of Design (Leela Nair, Gautam Rao)');
    expect(line(pending('in_progress'), at('changes_requested', { stageKey: 'Script', ownerName: 'Asha' }))).toBe('Changes requested at Script (Asha)');
    expect(line(pending('overdue', 2), at('blocked', { stageKey: 'Shoot', ownerName: 'Ravi', days: 3, reason: 'Waiting for data' }))).toBe('Overdue 2 days — blocked 3 days at Shoot (Ravi): Waiting for data');
    expect(line(pending('in_progress'), at('paused', { ownerName: 'Meera', days: 1, reason: 'Client hold' }))).toBe('Paused 1 day at Edit (Meera): Client hold');
    expect(line(pending('in_progress'), at('locked'))).toBe('Locked at Edit (Anu), waiting for the step before');
    expect(line({ bucket: 'completed_on_time', daysLate: 0 }, null)).toBe('Completed on time');
    expect(line({ bucket: 'completed_late', daysLate: 1 }, null)).toBe('Completed 1 day late');
    expect(line({ bucket: 'completed_late', daysLate: 3 }, null)).toBe('Completed 3 days late');
    expect(line(pending('in_progress'), null)).toBe('In progress, on track');
    expect(line(pending('awaiting_plan_approval'), null)).toBe('Waiting for plan approval');
  });

  it('the status line is shown in the panel (waiting for approval, with the approver)', async () => {
    detail = async () => ({ data: detailWith(pending('waiting_approval'), at('waiting_approval', { stageKey: 'Design', days: 3, approverNames: ['Leela Nair'] })) });
    open('/reports?work=w1');
    expect(await ready()).toHaveTextContent('Waiting 3 days for approval of Design (Leela Nair)');
  });

  it('root cause chain: the writer late; Shoot, Edit and Post show "Caused by" the Script step', async () => {
    // Pin the clock to December 2026, so the November dates show without a year. Only Date is faked.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T06:30:00.000Z'));
    open('/reports?work=w1');
    await ready();
    const p = screen.getByTestId('work-panel');
    expect(within(p).getByTestId('panel-statusline')).toHaveTextContent('Completed 1 day late');
    expect(within(p).getByTestId('panel-rootcause-text')).toHaveTextContent(CHAIN);
    expect(within(p).getByTestId('panel-rootcause-note')).toHaveTextContent('“Brief changed twice”');
    const script = within(p).getByTestId('step-Script');
    expect(within(script).getByTestId('step-late')).toHaveTextContent('3 days late');
    expect(within(script).getByTestId('step-reason')).toHaveTextContent('Delay reason: Brief unclear — “Brief changed twice”');
    expect(within(script).queryByTestId('step-caused')).toBeNull();
    expect(script).toHaveTextContent('Asha Pillai · Due 7 Nov');
    expect(script).toHaveTextContent('Started 6 Nov · Submitted 10 Nov · Approved 10 Nov');
    expect(within(script).getByTestId('step-wait')).toHaveTextContent('Approved the same day (Leela Nair)');
    for (const s of ['Shoot', 'Edit', 'Post']) {
      expect(within(within(p).getByTestId(`step-${s}`)).getByTestId('step-caused')).toHaveTextContent(`Caused by ${CHAIN}`);
    }
    expect(within(within(p).getByTestId('step-Shoot')).getByTestId('step-late')).toHaveTextContent('3 days late');
    expect(within(p).getByTestId('step-Post')).toHaveTextContent('Posted 16 Nov');
    // Pipeline order.
    expect(within(within(p).getByTestId('panel-steps')).getAllByRole('listitem').map((li) => li.getAttribute('data-testid'))).toEqual(['step-Script', 'step-Shoot', 'step-Edit', 'step-Post']);
  });

  it('approval wait as the root cause: the approver and the days waited', async () => {
    const text = 'Design approved 2 days late, waiting for approval (Leela Nair)';
    detail = async () => ({
      data: detailWith({ bucket: 'completed_on_time', bucketLabel: 'Completed on time', daysLate: 0 }, null, {
        rootCause: { kind: 'approval_wait', stepId: 's-Design', stageKey: 'Design', ownerId: 'p', ownerName: 'Divya Shah', days: 2, open: false, delayReason: null, approverName: 'Leela Nair', approverNames: [], text },
        steps: [
          step('Design', 1, { ownerName: 'Divya Shah', due: '2026-11-12', submitted: '2026-11-11', approved: '2026-11-14', approvalWait: { days: 3, approverName: 'Leela Nair', approverNames: [], waiting: false } }),
          step('Post', 2, { status: 'Published', ownerName: 'Sara Menon', due: '2026-11-15', posted: '2026-11-15' }),
        ],
      }),
    });
    open('/reports?work=w1');
    await ready();
    expect(screen.getByTestId('panel-rootcause-text')).toHaveTextContent(text);
    expect(screen.queryByTestId('panel-rootcause-note')).toBeNull();
    expect(within(screen.getByTestId('step-Design')).getByTestId('step-wait')).toHaveTextContent('Approved after 3 days waiting (Leela Nair)');
  });

  it('a step waiting now: the people who can decide', async () => {
    detail = async () => ({
      data: detailWith(pending('waiting_approval'), at('waiting_approval', { stageKey: 'Design', days: 3, approverNames: ['Leela Nair'] }), {
        // Resubmitted after changes were asked: the raw status still says Feedback, the API says waiting.
        steps: [step('Design', 1, { status: 'Feedback', ownerName: 'Divya Shah', submitted: '2026-11-12', approvalWait: { days: 3, approverName: null, approverNames: ['Leela Nair', 'Gautam Rao'], waiting: true } })],
      }),
    });
    open('/reports?work=w1');
    await ready();
    const design = screen.getByTestId('step-Design');
    expect(within(design).getByTestId('step-state')).toHaveTextContent('Waiting for approval');
    expect(within(design).getByTestId('step-state')).toHaveClass('status-waiting');
    expect(within(design).getByTestId('step-wait')).toHaveTextContent('Waiting 3 days for approval (Leela Nair, Gautam Rao)');
  });

  it('late plan approval: the box, and the first step "Caused by" it', async () => {
    const text = "Plan approved 2 days after the first step's deadline";
    detail = async () => ({
      data: detailWith(pending('overdue', 4), at('in_progress_overdue', { stageKey: 'Script', ownerName: 'Asha Pillai', days: 4 }), {
        rootCause: { kind: 'plan_approval', stepId: null, stageKey: null, ownerId: null, ownerName: null, days: 2, open: false, delayReason: null, approverName: null, approverNames: [], text },
        steps: [step('Script', 1, { status: 'In Progress', ownerName: 'Asha Pillai', unlocked: '2026-11-09', started: '2026-11-09', daysOverdue: 4, causedBy: `Caused by ${text}` }), step('Post', 2, { status: 'Not Started', isLocked: true, ownerName: 'Sara Menon' })],
      }),
    });
    open('/reports?work=w1');
    await ready();
    expect(screen.getByTestId('panel-statusline')).toHaveTextContent('Overdue 4 days — stuck at Script (Asha Pillai, in progress)');
    expect(screen.getByTestId('panel-rootcause-text')).toHaveTextContent(text);
    const script = screen.getByTestId('step-Script');
    expect(within(script).getByTestId('step-overdue')).toHaveTextContent('4 days overdue');
    expect(within(script).getByTestId('step-caused')).toHaveTextContent(`Caused by ${text}`);
  });

  it('no delay: no root cause box', async () => {
    detail = async () => ({ data: detailWith({ bucket: 'completed_on_time', bucketLabel: 'Completed on time', daysLate: 0 }, null, { steps: [step('Design', 1, { ownerName: 'Divya Shah', approved: '2026-11-10' })] }) });
    open('/reports?work=w1');
    expect(await ready()).toHaveTextContent('Completed on time');
    expect(screen.queryByTestId('panel-rootcause')).toBeNull();
    expect(screen.queryByTestId('step-caused')).toBeNull();
    expect(screen.queryByTestId('step-late')).toBeNull();
  });

  it('skipped steps are greyed "Skipped"; locked steps say "Locked"; blocker and pause reasons', async () => {
    // Pin the clock to December 2026, so the November dates show without a year. Only Date is faked.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T06:30:00.000Z'));
    detail = async () => ({
      data: detailWith(pending('overdue', 2), at('blocked', { stageKey: 'Shoot', ownerName: 'Ravi Kumar', days: 3, reason: 'Waiting for data' }), {
        steps: [
          step('Script', 1, { isSkipped: true, ownerName: 'Asha Pillai', daysLate: 0 }),
          step('Shoot', 2, { status: 'Blocked', ownerName: 'Ravi Kumar', daysOverdue: 2, blocker: { reason: 'Waiting for data', since: '2026-11-12' } }),
          step('Edit', 3, { status: 'In Progress', ownerName: 'Meera Iyer', pause: { reason: 'Client hold', since: '2026-11-13' } }),
          step('Post', 4, { status: 'Not Started', isLocked: true, ownerName: 'Sara Menon' }),
        ],
      }),
    });
    open('/reports?work=w1');
    await ready();
    const script = screen.getByTestId('step-Script');
    expect(within(script).getByTestId('step-state')).toHaveTextContent('Skipped');
    expect(script.className).toMatch(/opacity-/);
    expect(script).not.toHaveTextContent('Asha Pillai'); // nothing else on a skipped step
    expect(within(screen.getByTestId('step-Post')).getByTestId('step-state')).toHaveTextContent('Locked');
    expect(within(screen.getByTestId('step-Shoot')).getByTestId('step-blocker')).toHaveTextContent('Blocked since 12 Nov: Waiting for data');
    expect(within(screen.getByTestId('step-Edit')).getByTestId('step-pause')).toHaveTextContent('Paused since 13 Nov: Client hold');
  });

  it('"Open work" goes to the stuck step for roles that may open work; hidden otherwise', async () => {
    detail = async () => ({ data: detailWith(pending('overdue', 2), at('in_progress_overdue', { stepId: 's-Edit' })) });
    open('/reports?work=w1');
    await ready();
    expect(screen.getByTestId('panel-open-work')).toHaveAttribute('href', '/work/s-Edit');
    cleanup();

    // No stuck step: the last live step.
    detail = async () => ({ data: chainDetail() });
    open('/reports?work=w1');
    await ready();
    expect(screen.getByTestId('panel-open-work')).toHaveAttribute('href', '/work/s-Post');
    cleanup();

    for (const p of ['work.update.own', 'work.request']) {
      perms = [p];
      open('/reports?work=w1');
      await ready();
      expect(screen.getByTestId('panel-open-work'), p).toBeInTheDocument();
      cleanup();
    }
    perms = ['report.view'];
    open('/reports?work=w1');
    await ready();
    expect(screen.queryByTestId('panel-open-work')).toBeNull();
  });

  it('names only: no email or phone in the panel', async () => {
    open('/reports?work=w1');
    await ready();
    expect(screen.getByTestId('work-panel').textContent).not.toMatch(/@|\+91/);
  });
});

describe('Work detail panel: states and phone', () => {
  it('loading: a skeleton', async () => {
    detail = () => new Promise(() => {});
    open('/reports?work=w1');
    expect(within(await panel()).getByTestId('panel-loading')).toBeInTheDocument();
  });

  it('error: the message and a retry that loads the work', async () => {
    let fail = true;
    detail = async () => {
      if (fail) throw Object.assign(new Error('Server unavailable'), { statusCode: 500 });
      return { data: chainDetail() };
    };
    open('/reports?work=w1');
    expect(await screen.findByTestId('panel-error')).toHaveTextContent('Server unavailable');
    fail = false;
    fireEvent.click(screen.getByTestId('panel-retry'));
    expect(await ready()).toHaveTextContent('Completed 1 day late');
  });

  it('404: "This work isn\'t available"', async () => {
    detail = async () => {
      throw Object.assign(new Error('Not found'), { statusCode: 404 });
    };
    open('/reports?work=nope');
    expect(await screen.findByTestId('panel-notfound')).toHaveTextContent('This work isn’t available');
    expect(screen.queryByTestId('panel-open-work')).toBeNull();
  });

  it('360px: a stacked card opens it; the panel is a full-screen sheet with 44px controls and no sideways scroll', async () => {
    mql = (q) => q.includes('max-width: 767px');
    open();
    const cards = await screen.findAllByTestId('work-card');
    expect(cards[0].tagName).toBe('BUTTON');
    expect(cards[0].className).toMatch(/min-h-\[44px\]/);
    fireEvent.click(cards[1]);
    expect(workParam()).toBe('w2');
    await ready();
    const dialog = screen.getByRole('dialog');
    // Full width below sm (640px): no side gap, no rounded edge; the drawer width only from sm up.
    expect(dialog.className).toMatch(/\bw-full\b/);
    expect(dialog.className).not.toMatch(/(^|\s)rounded-/);
    expect(dialog.parentElement!.className).toMatch(/\bw-full\b/);
    expect(dialog.parentElement!.className).not.toMatch(/(^|\s)(pl-|max-w-)/);
    expect(dialog.querySelector('.overflow-x-hidden')).not.toBeNull();
    expect(screen.getByTestId('panel-close').className).toMatch(/w-11 h-11/);
    expect(screen.getByTestId('panel-open-work').className).toMatch(/h-11/);
  });
});
