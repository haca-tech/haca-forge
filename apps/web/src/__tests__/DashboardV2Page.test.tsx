import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, within, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';

// D2: the leadership Dashboard on GET /api/dashboard/v2 (mocked). The work panel is stubbed (it
// has its own tests); the socket hook hands its handlers to the test.
const calls: string[] = [];
let role = 'creative_lead';
let dash: () => unknown = () => dashboard();
let fail = false;
vi.mock('../lib/api', () => ({
  apiFetch: vi.fn(async (url: string) => {
    calls.push(url);
    if (fail) throw new Error('Network down');
    if (url.startsWith('/api/dashboard/v2/list')) return { data: listOf(url) };
    if (url.startsWith('/api/dashboard/v2')) return { data: dash() };
    return { data: [] };
  }),
}));
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { _id: 'me', name: 'Me', role, status: 'active' }, logout: vi.fn(), hasPermission: () => true }),
}));
const handlers: Record<string, () => void> = {};
vi.mock('../hooks/useSocket', () => ({
  useSocket: () => ({
    isConnected: true,
    on: (event: string, h: () => void) => {
      handlers[event] = h;
      return () => {
        delete handlers[event];
      };
    },
  }),
}));
vi.mock('../pages/reports/ReportWorkPanel', () => ({
  ReportWorkPanel: ({ workId, onClose }: { workId: string; onClose: () => void }) => (
    <div data-testid="work-panel">
      {workId}
      <button type="button" onClick={onClose}>
        close panel
      </button>
    </div>
  ),
}));

import { monthKeyInAppTz } from '@mmp/shared';
import { DashboardPage, REFETCH_MS, attentionTarget, monthLabel, previousMonthKey, type AttentionItem } from '../pages/dashboard/DashboardPage';

/** Phase DM: every dashboard call names the month (the current IST month by default). */
const M = () => monthKeyInAppTz(new Date());

const step = (i: number, extra: Record<string, unknown> = {}) => ({
  workId: `w${i}`,
  stepId: `s${i}`,
  stage: 'Design',
  topic: `Work ${i}`,
  calendar: 'sm',
  ownerName: `Owner ${i}`,
  due: '2026-12-07',
  state: 'in_progress',
  overdueDays: 0,
  started: '2026-12-01',
  locked: false,
  ...extra,
});

const item = (kind: string, extra: Partial<AttentionItem> = {}): AttentionItem => ({
  kind: kind as AttentionItem['kind'],
  workId: 'w1',
  planId: 'p1',
  stepId: 's1',
  stage: 'Design',
  topic: `Topic ${kind}`,
  calendar: 'sm',
  ownerName: 'Divya',
  days: 2,
  reason: `Reason ${kind}`,
  link: '',
  readOnly: false,
  since: null,
  ...extra,
});

const KINDS = ['review', 'plan_approval', 'edit_request', 'delete_request', 'move_request', 'pause_request', 'access_request', 'request_sent_back', 'unowned_step', 'overdue_step', 'post_due'];

function dashboard(over: Record<string, unknown> = {}) {
  return {
    generatedAt: '2026-12-05T10:00:00.000Z',
    today: '2026-12-05',
    calendar: 'all',
    rightNow: {
      dueToday: { count: 3, list: 'due_today' },
      overdueNow: { count: 2, list: 'overdue_now' },
      waitingApproval: { count: 4, oldestDays: 3, list: 'waiting_approval' },
      blockedOrPaused: { count: 1, list: 'blocked_or_paused' },
      postingToday: { count: 5, completed: 2, list: 'posting_today' },
    },
    attention: { items: [item('review', { readOnly: role === 'viewer' })], total: 1, readOnly: role === 'viewer' },
    board: {
      stages: ['Script', 'Shoot', 'Content', 'Design', 'Edit', 'Post'].map((stage) =>
        stage === 'Design'
          ? { stage, count: 17, total: 17, items: Array.from({ length: 15 }, (_, i) => step(i + 10)) }
          : { stage, count: 0, total: 0, items: [] }
      ),
      total: 17,
    },
    comingUp: {
      from: '2026-12-06',
      to: '2026-12-08',
      steps: { items: [step(30, { due: '2026-12-06', stage: 'Edit', locked: true, state: 'locked' }), step(31, { due: '2026-12-07' })], total: 2 },
      posts: { items: [{ workId: 'w40', topic: 'Launch post', calendar: 'ads', publishDate: '2026-12-08', completed: false }], total: 1 },
    },
    justCompleted: {
      today: 1,
      yesterday: 1,
      items: [
        { workId: 'w50', topic: 'Done today', calendar: 'sm', completedDate: '2026-12-05', day: 'today', onTime: true, publishDate: '2026-12-05' },
        { workId: 'w51', topic: 'Done yesterday', calendar: 'sm', completedDate: '2026-12-04', day: 'yesterday', onTime: false, publishDate: '2026-12-03' },
      ],
    },
    atLimit: 2,
    ...over,
  };
}

function listOf(url: string) {
  const key = new URL(url, 'http://x').searchParams.get('key');
  if (key === 'posting_today') return { key, calendar: 'all', items: [{ workId: 'w60', topic: 'Posting now', calendar: 'sm', publishDate: '2026-12-05', completed: false, stuckAt: 'Post due' }], total: 1 };
  return { key, calendar: 'all', items: [step(70, { state: 'blocked', overdueDays: 2 }), step(71)], total: 2 };
}

const Probe = () => {
  const loc = useLocation();
  return <div data-testid="location">{`${loc.pathname}${loc.search}`}</div>;
};

let client: QueryClient;
function renderAt(path = '/dashboard') {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/my-work" element={<div data-testid="my-work">My Work</div>} />
          <Route path="*" element={<div data-testid="elsewhere" />} />
        </Routes>
        <Probe />
      </MemoryRouter>
    </QueryClientProvider>
  );
}
const dashCalls = () => calls.filter((u) => u.startsWith('/api/dashboard/v2?'));
const loaded = () => screen.findByText('Work 10');

beforeEach(() => {
  calls.length = 0;
  role = 'creative_lead';
  dash = () => dashboard();
  fail = false;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Dashboard v2: header, filter and refresh', () => {
  it('loads /api/dashboard/v2 for all calendars; the Calendar filter updates the URL and the query', async () => {
    renderAt();
    await loaded();
    expect(dashCalls()[0]).toBe(`/api/dashboard/v2?calendar=all&month=${M()}`);
    fireEvent.change(screen.getByTestId('filter-calendar'), { target: { value: 'ads' } });
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/dashboard?calendar=ads'));
    await waitFor(() => expect(dashCalls()).toContain(`/api/dashboard/v2?calendar=ads&month=${M()}`));
  });

  it('reads the calendar from the URL; "Updated" text and the Refresh button', async () => {
    renderAt('/dashboard?calendar=sm');
    await loaded();
    expect(dashCalls()[0]).toBe(`/api/dashboard/v2?calendar=sm&month=${M()}`);
    expect(screen.getByTestId('updated')).toHaveTextContent('Updated just now');
    const n = dashCalls().length;
    fireEvent.click(screen.getByTestId('refresh'));
    await waitFor(() => expect(dashCalls().length).toBe(n + 1));
  });

  it('refetches every 60 seconds, keeping the figures on screen', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderAt();
    await loaded();
    const n = dashCalls().length;
    dash = () => dashboard({ rightNow: { ...dashboard().rightNow, dueToday: { count: 9, list: 'due_today' } } });
    await act(async () => {
      vi.advanceTimersByTime(REFETCH_MS + 10);
    });
    await waitFor(() => expect(dashCalls().length).toBeGreaterThan(n));
    await waitFor(() => expect(screen.getByTestId('card-dueToday-value')).toHaveTextContent('9'));
  });

  it('refetches on window focus and on a new notification', async () => {
    renderAt();
    await loaded();
    let n = dashCalls().length;
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await waitFor(() => expect(dashCalls().length).toBeGreaterThan(n));
    act(() => focusManager.setFocused(undefined as unknown as boolean));
    n = dashCalls().length;
    expect(handlers['notification:new']).toBeTypeOf('function');
    act(() => handlers['notification:new']());
    await waitFor(() => expect(dashCalls().length).toBeGreaterThan(n));
    // No flicker: the cards keep their figures while it refetches.
    expect(screen.getByTestId('card-overdueNow-value')).toHaveTextContent('2');
  });

  it('SM Manager sees "New plan" (the create flow); others do not; nobody sees "New Deliverable"', async () => {
    role = 'sm_manager';
    renderAt();
    await loaded();
    fireEvent.click(screen.getByTestId('new-plan'));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/calendar?tab=plans&new=individual'));
    cleanup();
    for (const r of ['creative_lead', 'admin', 'viewer', 'growth_lead', 'creative_head']) {
      role = r;
      renderAt();
      await loaded();
      expect(screen.queryByTestId('new-plan'), r).toBeNull();
      expect(screen.queryByText(/New Deliverable/i)).toBeNull();
      cleanup();
    }
  });

  it('an Executive lands on My Work and never asks the dashboard API', async () => {
    role = 'executive';
    renderAt();
    expect(await screen.findByTestId('my-work')).toBeInTheDocument();
    expect(dashCalls()).toEqual([]);
  });

  it('loading skeletons, then an error with Try again', async () => {
    fail = true;
    renderAt();
    expect(screen.getByTestId('attention-loading')).toBeInTheDocument();
    expect(screen.getByTestId('board-loading')).toBeInTheDocument();
    expect(await screen.findByTestId('dashboard-error')).toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByTestId('dashboard-retry'));
    await loaded();
  });
});

describe('Dashboard v2: right now cards and the list drawer', () => {
  it('five cards with their figures; Waiting approval shows the oldest wait', async () => {
    renderAt();
    await loaded();
    expect(screen.getByTestId('card-dueToday-value')).toHaveTextContent('3');
    expect(screen.getByTestId('card-overdueNow-value')).toHaveTextContent('2');
    expect(screen.getByTestId('card-waitingApproval-value')).toHaveTextContent('4');
    expect(screen.getByTestId('card-waitingApproval-sub')).toHaveTextContent('oldest 3 days');
    expect(screen.getByTestId('card-blockedOrPaused-value')).toHaveTextContent('1');
    expect(screen.getByTestId('card-postingToday-value')).toHaveTextContent('5');
  });

  it('a card opens the drawer on /v2/list with its key; a row opens the work panel', async () => {
    renderAt('/dashboard?calendar=sm');
    await loaded();
    fireEvent.click(screen.getByTestId('card-overdueNow'));
    const drawer = await screen.findByTestId('list-drawer');
    await waitFor(() => expect(calls).toContain(`/api/dashboard/v2/list?key=overdue_now&calendar=sm&month=${M()}`));
    const rows = await within(drawer).findAllByTestId('list-row');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Work 70');
    expect(rows[0]).toHaveTextContent('Owner 70');
    expect(rows[0]).toHaveTextContent('Blocked');
    expect(rows[0]).toHaveTextContent('2 days overdue');
    fireEvent.click(rows[0]);
    expect(await screen.findByTestId('work-panel')).toHaveTextContent('w70');
    expect(screen.queryByTestId('list-drawer')).toBeNull();
    expect(screen.getByTestId('location')).toHaveTextContent('work=w70');
  });

  it('Posting today lists works', async () => {
    renderAt();
    await loaded();
    fireEvent.click(screen.getByTestId('card-postingToday'));
    const row = await screen.findByTestId('list-row');
    expect(row).toHaveTextContent('Posting now');
    expect(calls).toContain(`/api/dashboard/v2/list?key=posting_today&calendar=all&month=${M()}`);
    fireEvent.click(screen.getByTestId('list-close'));
    expect(screen.queryByTestId('list-drawer')).toBeNull();
  });
});

describe('Dashboard v2: needs attention', () => {
  it('each kind\'s button goes where it is handled', () => {
    const to = (kind: string) => attentionTarget(item(kind));
    expect(to('review')).toEqual({ to: '/work/s1/review' });
    expect(to('plan_approval')).toEqual({ to: '/calendar?tab=plans&planId=p1' });
    expect(to('edit_request')).toEqual({ to: '/feedback?request=row-w1' });
    expect(to('delete_request')).toEqual({ to: '/feedback?request=row-w1' });
    expect(to('move_request')).toEqual({ to: '/feedback?request=move-p1' });
    expect(to('pause_request')).toEqual({ to: '/feedback?tab=pauses' });
    expect(to('access_request')).toEqual({ to: '/admin/access-requests' });
    expect(to('request_sent_back')).toEqual({ to: '/calendar?tab=plans&planId=p1' });
    expect(to('unowned_step')).toEqual({ work: 'w1' });
    expect(to('overdue_step')).toEqual({ work: 'w1' });
    expect(to('post_due')).toEqual({ work: 'w1' });
  });

  it('rows: kind, work and step, owner, days, reason; buttons navigate or open the panel; "N more"', async () => {
    dash = () => dashboard({ attention: { items: KINDS.map((k) => item(k, { stepId: `s-${k}`, workId: `w-${k}`, planId: `p-${k}` })), total: 25, readOnly: false } });
    renderAt();
    await loaded();
    const rows = screen.getAllByTestId('attention-item');
    expect(rows).toHaveLength(KINDS.length);
    const review = rows[0];
    expect(review).toHaveTextContent('Topic review · Design');
    expect(review).toHaveTextContent('Divya');
    expect(review).toHaveTextContent('2 days');
    expect(review).toHaveTextContent('Reason review');
    expect(screen.getByTestId('attention-more')).toHaveTextContent('14 more');
    fireEvent.click(within(review).getByTestId('attention-action'));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/work/s-review/review'));
  });

  it('a step item opens the work panel', async () => {
    dash = () => dashboard({ attention: { items: [item('overdue_step', { workId: 'w-over' })], total: 1, readOnly: false } });
    renderAt();
    await loaded();
    fireEvent.click(screen.getByTestId('attention-action'));
    expect(await screen.findByTestId('work-panel')).toHaveTextContent('w-over');
  });

  it('every kind navigates to its place', async () => {
    for (const kind of KINDS.filter((k) => !['unowned_step', 'overdue_step', 'post_due'].includes(k))) {
      dash = () => dashboard({ attention: { items: [item(kind)], total: 1, readOnly: false } });
      renderAt();
      await loaded();
      fireEvent.click(screen.getByTestId('attention-action'));
      const target = attentionTarget(item(kind)) as { to: string };
      await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(target.to));
      cleanup();
    }
  });

  it('read-only roles: the same list, no buttons', async () => {
    for (const r of ['viewer', 'creative_head', 'production_head']) {
      role = r;
      dash = () => dashboard({ attention: { items: KINDS.filter((k) => k !== 'access_request').map((k) => item(k, { readOnly: true })), total: 10, readOnly: true } });
      renderAt();
      await loaded();
      expect(screen.getAllByTestId('attention-item')).toHaveLength(10);
      expect(screen.queryByTestId('attention-action'), r).toBeNull();
      cleanup();
    }
  });

  it('empty: "Nothing needs your attention"', async () => {
    dash = () => dashboard({ attention: { items: [], total: 0, readOnly: false } });
    renderAt();
    await loaded();
    expect(screen.getByTestId('attention-empty')).toHaveTextContent('Nothing needs your attention');
  });
});

describe('Dashboard v2: board, coming up, just completed, step limit', () => {
  it('board: columns by stage with counts, cards with owner, due, state and start; "+N more"; a card opens the panel', async () => {
    renderAt();
    await loaded();
    expect(screen.getByTestId('board-count-Design')).toHaveTextContent('17');
    expect(screen.getByTestId('board-count-Script')).toHaveTextContent('0');
    const col = screen.getByTestId('board-col-Design');
    const cards = within(col).getAllByTestId('board-card');
    expect(cards).toHaveLength(15);
    expect(cards[0]).toHaveTextContent('Owner 10');
    expect(cards[0]).toHaveTextContent('Due 7 Dec');
    expect(cards[0]).toHaveTextContent('Started 1 Dec');
    expect(cards[0]).toHaveTextContent('In progress');
    expect(screen.getByTestId('board-more-Design')).toHaveTextContent('+2 more');
    fireEvent.click(cards[0]);
    expect(await screen.findByTestId('work-panel')).toHaveTextContent('w10');
  });

  it('coming up: grouped by day, locked steps marked, posts listed; a row opens the panel', async () => {
    renderAt();
    await loaded();
    const days = screen.getAllByTestId('coming-day');
    expect(days.map((d) => d.querySelector('h3')?.textContent)).toEqual(['6 Dec', '7 Dec', '8 Dec']);
    expect(within(days[0]).getByTestId('coming-locked')).toHaveTextContent('Waiting on an earlier step');
    expect(within(days[2]).getByTestId('coming-post')).toHaveTextContent('Launch post');
    fireEvent.click(within(days[2]).getByTestId('coming-post'));
    expect(await screen.findByTestId('work-panel')).toHaveTextContent('w40');
  });

  it('just completed: today and yesterday, on time or late; a row opens the panel', async () => {
    renderAt();
    await loaded();
    expect(screen.getByTestId('done-today')).toHaveTextContent('Done today');
    expect(screen.getByTestId('done-today')).toHaveTextContent('On time');
    expect(screen.getByTestId('done-yesterday')).toHaveTextContent('Late');
    fireEvent.click(within(screen.getByTestId('done-yesterday')).getByTestId('done-row'));
    expect(await screen.findByTestId('work-panel')).toHaveTextContent('w51');
  });

  it('empty sections say so', async () => {
    dash = () =>
      dashboard({
        board: { stages: [], total: 0 },
        comingUp: { from: '2026-12-06', to: '2026-12-08', steps: { items: [], total: 0 }, posts: { items: [], total: 0 } },
        justCompleted: { today: 0, yesterday: 0, items: [] },
      });
    renderAt();
    await screen.findByTestId('board-empty');
    expect(screen.getByTestId('coming-empty')).toBeInTheDocument();
    expect(screen.getByTestId('done-empty')).toBeInTheDocument();
  });

  it('"N people at their step limit" links to /workload only for people who can open it; a number, no names', async () => {
    renderAt();
    await loaded();
    const link = screen.getByTestId('at-limit');
    expect(link).toHaveTextContent('2 people are at their step limit');
    expect(link).toHaveAttribute('href', '/workload');
    cleanup();
    role = 'viewer'; // no people.view: no Workload page
    renderAt();
    await loaded();
    expect(screen.queryByTestId('at-limit')).toBeNull();
  });
});

describe('Dashboard v2: phone (360px)', () => {
  it('the page never scrolls sideways; the board scrolls inside its section; targets are 44px', async () => {
    renderAt();
    await loaded();
    const page = screen.getByTestId('dashboard-v2');
    expect(page.className).toMatch(/overflow-x-hidden/);
    expect(page.className).toMatch(/min-w-0/);
    expect(screen.getByTestId('board-scroll').className).toMatch(/overflow-x-auto/);
    expect(screen.getByTestId('right-now').className).toMatch(/grid-cols-1 min-\[360px\]:grid-cols-2/);
    for (const el of [screen.getByTestId('refresh'), screen.getByTestId('filter-calendar'), ...screen.getAllByTestId('board-card')]) {
      expect(el.className).toMatch(/(h-11|min-h-\[44px\])/);
    }
    for (const card of ['dueToday', 'overdueNow', 'waitingApproval', 'blockedOrPaused', 'postingToday']) {
      expect(screen.getByTestId(`card-${card}`).className).toMatch(/min-h-\[44px\]/);
    }
  });
});

describe('Phase DM: the month', () => {
  // 15 Jan 2027, 11:30 IST.
  const JAN = new Date('2027-01-15T06:00:00Z');
  const monthOf = (url: string) => new URL(url, 'http://x').searchParams.get('month');
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(JAN);
    dash = () => dashboard({ month: '2027-01', currentMonth: '2027-01', planned: 12, carriedOver: { count: 4 } });
  });

  it('labels and the previous month', () => {
    expect(monthLabel('2027-01')).toBe('January 2027');
    expect(previousMonthKey('2027-01')).toBe('2026-12');
    expect(previousMonthKey('2026-03')).toBe('2026-02');
  });

  it('a fresh visit opens the current month: subtitle, switcher, no "This month"', async () => {
    renderAt();
    await loaded();
    expect(monthOf(dashCalls()[0])).toBe('2027-01');
    expect(screen.getByTestId('dashboard-subtitle')).toHaveTextContent('What is happening in January 2027');
    expect(screen.getByTestId('month-label')).toHaveTextContent('January 2027');
    expect(screen.queryByTestId('month-current')).toBeNull();
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/dashboard$/);
  });

  it('‹ goes to the month before (in the URL, with the calendar); "This month" comes back', async () => {
    renderAt('/dashboard?calendar=sm');
    await loaded();
    fireEvent.click(screen.getByTestId('month-prev'));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/dashboard?calendar=sm&month=2026-12'));
    await waitFor(() => expect(dashCalls()).toContain('/api/dashboard/v2?calendar=sm&month=2026-12'));
    expect(screen.getByTestId('dashboard-subtitle')).toHaveTextContent('What is happening in December 2026');
    fireEvent.click(screen.getByTestId('month-current'));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/dashboard\?calendar=sm$/));
    expect(screen.queryByTestId('month-current')).toBeNull();
  });

  it('› stops at next month; an invalid or far month in the URL opens the current month', async () => {
    renderAt('/dashboard?month=2027-02');
    await loaded();
    expect(monthOf(dashCalls()[0])).toBe('2027-02');
    expect(screen.getByTestId('month-next')).toBeDisabled();
    cleanup();
    calls.length = 0;
    renderAt('/dashboard?month=2030-05');
    await loaded();
    expect(monthOf(dashCalls()[0])).toBe('2027-01');
    cleanup();
    calls.length = 0;
    renderAt('/dashboard?month=nope');
    await loaded();
    expect(monthOf(dashCalls()[0])).toBe('2027-01');
  });

  it('the carried-over line: current month only, linking to the Work list filter', async () => {
    renderAt('/dashboard?calendar=ads');
    await loaded();
    const line = await screen.findByTestId('carried-over');
    expect(line).toHaveTextContent('4 unfinished from earlier months · View');
    expect(within(line).getByTestId('carried-over-view')).toHaveAttribute('href', '/work?carriedOver=2027-01&calendar=ads');
    cleanup();
    dash = () => dashboard({ month: '2026-12', currentMonth: '2027-01', planned: 12, carriedOver: null });
    renderAt('/dashboard?month=2026-12');
    await loaded();
    expect(screen.queryByTestId('carried-over')).toBeNull();
    cleanup();
    dash = () => dashboard({ month: '2027-01', currentMonth: '2027-01', planned: 12, carriedOver: { count: 0 } });
    renderAt();
    await loaded();
    expect(screen.queryByTestId('carried-over')).toBeNull();
  });

  it('an empty month says so; the sections and the notes line keep their place', async () => {
    dash = () =>
      dashboard({ month: '2027-02', currentMonth: '2027-01', planned: 0, carriedOver: null, board: { stages: [], total: 0 }, attention: { items: [], total: 0, readOnly: false } });
    renderAt('/dashboard?month=2027-02');
    expect(await screen.findByTestId('month-empty')).toHaveTextContent('No work planned for February 2027 yet.');
    for (const id of ['month-notes', 'right-now', 'section-attention', 'section-board', 'section-coming', 'section-done']) expect(screen.getByTestId(id)).toBeInTheDocument();
    expect(screen.getByTestId('month-notes').className).toContain('min-h-[44px]');
  });

  it('the list drawer asks for the selected month', async () => {
    dash = () => dashboard({ month: '2026-12', currentMonth: '2027-01', planned: 3, carriedOver: null });
    renderAt('/dashboard?month=2026-12');
    await loaded();
    fireEvent.click(screen.getByTestId('card-overdueNow'));
    await waitFor(() => expect(calls).toContain('/api/dashboard/v2/list?key=overdue_now&calendar=all&month=2026-12'));
  });
});
