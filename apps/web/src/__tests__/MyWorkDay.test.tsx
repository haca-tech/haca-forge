import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, within, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { CALENDAR_LIST, addDaysKey, formatShortDate, keyToStoredDate, todayKey } from '@mmp/shared';

// D3: the "your day" section at the top of My Work, on GET /api/dashboard/v2/me (mocked).
let currentRole = 'executive';
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'me-1', id: 'me-1', name: 'Asha Pillai', role: currentRole, status: 'active', permissions: [] },
    hasPermission: () => true,
  }),
}));

const handlers: Record<string, (...args: unknown[]) => void> = {};
vi.mock('../hooks/useSocket', () => ({
  useSocket: () => ({
    isConnected: true,
    on: (event: string, cb: (...args: unknown[]) => void) => {
      handlers[event] = cb;
      return () => {
        if (handlers[event] === cb) delete handlers[event];
      };
    },
    emit: vi.fn(),
  }),
}));

const calls: Array<{ url: string; init?: any }> = [];
let meResponse: () => Promise<any>;
let delayLate = false;
vi.mock('../lib/api', () => ({
  apiFetch: vi.fn(async (url: string, init?: any) => {
    calls.push({ url, init });
    if (url.startsWith('/api/dashboard/v2/me')) return meResponse();
    if (url === '/api/my-work') return { data: myWork() };
    if (url.endsWith('/delay-context')) return { data: { late: delayLate, daysLate: delayLate ? 2 : 0, upstream: null, lastReason: null } };
    if (url.endsWith('/transition')) return { data: {} };
    return { data: [] };
  }),
}));

import { MyWorkPage } from '../pages/work/MyWorkPage';
import { TODO_SHOWN, workingFor } from '../pages/work/MyDaySection';

const key = (n: number) => addDaysKey(todayKey(), n);
const stored = (n: number) => keyToStoredDate(key(n)).toISOString();

const listItem = (id: string, topic: string, extra: Record<string, unknown>) => ({
  _id: id,
  title: `${topic} step`,
  workType: 'Reel',
  stageKey: 'Edit',
  stageOrder: 2,
  status: 'In Progress',
  priority: 'Normal',
  revisions: 0,
  isLocked: false,
  ownerId: 'me-1',
  contentPieceId: { _id: `p-${id}`, topic },
  deadline: stored(3),
  ...extra,
});

function myWork() {
  return {
    overdue: [listItem('o1', 'List overdue', { deadline: stored(-2), timeLabels: [{ kind: 'overdue', text: '2 days overdue', days: 2 }] })],
    today: [listItem('t1', 'List today', { status: 'Not Started', stageKey: 'Script', deadline: stored(0) })],
    thisWeek: [
      listItem('c1', 'List changes', { status: 'Feedback', stageKey: 'Design', latestSubmissionStatus: 'changes_requested', revisions: 1 }),
      listItem('w1', 'List waiting', { status: 'Pending', stageKey: 'Shoot', latestSubmissionStatus: 'submitted' }),
    ],
    upcoming: [],
    completed: [],
    stats: { activeCount: 4, overdueCount: 1, todayCount: 1, completedCount: 0, avgRevisions: 0 },
  };
}

const step = (stepId: string, stage: string, topic: string, extra: Record<string, unknown> = {}) => ({
  stepId,
  workId: `p-${stepId}`,
  stage,
  topic,
  calendar: 'sm',
  due: key(2),
  overdueDays: 0,
  state: 'not_started',
  link: `/work/${stepId}`,
  ...extra,
});

const STARTED_AT = () => new Date(Date.now() - 80 * 60000).toISOString();
function meData(over: Record<string, unknown> = {}) {
  return {
    generatedAt: new Date().toISOString(),
    today: key(0),
    calendar: 'all',
    rightNow: { ...step('o1', 'Edit', 'Sports Reel', { state: 'in_progress', due: key(-2), overdueDays: 2 }), startedAt: STARTED_AT(), started: key(-3), alsoInProgress: 0 },
    myDay: { dueToday: 1, overdue: 1, changesRequested: 1, waitingApproval: 1 },
    toDoNext: {
      items: [
        { ...step('o1', 'Edit', 'Sports Reel', { state: 'in_progress', due: key(-2), overdueDays: 2 }), action: 'submit' },
        { ...step('c1', 'Design', 'Campus Poster', { state: 'changes_requested' }), action: 'start_rework' },
        { ...step('t1', 'Script', 'Webinar Promo', { due: key(0) }), action: 'start' },
      ],
      total: 3,
    },
    comingToMe: {
      items: [{ ...step('k1', 'Edit', 'Library Reel', { state: 'locked', due: key(5) }), waitingOn: { stepId: 'k0', stage: 'Shoot', ownerName: 'Faiz', due: key(3), done: false } }],
      total: 1,
    },
    recentFeedback: [
      { stepId: 'f1', workId: 'pf1', stage: 'Design', topic: 'Alumni Carousel', version: 2, decision: 'approved', at: stored(-1), date: key(-1), by: 'Leela Nair', rating: { score: 4, tags: ['Clear message'], feedback: 'Nice and clean' }, comment: null, link: '/work/f1' },
      { stepId: 'f2', workId: 'pf2', stage: 'Script', topic: 'Hackathon Post', version: 1, decision: 'changes_requested', at: stored(-2), date: key(-2), by: 'Leela Nair', rating: null, comment: 'Tighten the intro', link: '/work/f2' },
      { stepId: 'f3', workId: 'pf3', stage: 'Edit', topic: 'Sports Reel', version: 1, decision: 'approved', at: stored(-3), date: key(-3), by: 'Gautam Rao', rating: { score: 2, tags: [], feedback: '' }, comment: null, link: '/work/f3' },
    ],
    myWeek: { period: { start: key(-3), end: key(3), label: 'This week' }, completed: 3, onTime: 2, late: 1, pending: 4 },
    ...over,
  };
}

let lastLocation = '';
const Probe = () => {
  const loc = useLocation();
  lastLocation = `${loc.pathname}${loc.search}`;
  return null;
};
const show = (path = '/my-work') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Probe />
      <Routes>
        <Route path="/my-work" element={<MyWorkPage />} />
        <Route path="*" element={<div data-testid="elsewhere" />} />
      </Routes>
    </MemoryRouter>,
  );
const meCalls = () => calls.filter((c) => c.url.startsWith('/api/dashboard/v2/me'));

beforeEach(() => {
  calls.length = 0;
  for (const k of Object.keys(handlers)) delete handlers[k];
  currentRole = 'executive';
  delayLate = false;
  meResponse = async () => ({ data: meData() });
});
afterEach(() => cleanup());

describe('My Work: your day (D3)', () => {
  it('renders from /v2/me; Right now shows own working time from startedAt and own due date; the old strip is gone', async () => {
    show();
    expect(await screen.findByTestId('me-right-now-title')).toHaveTextContent('Sports Reel · Edit');
    expect(screen.getByTestId('me-working-for')).toHaveTextContent('Working for 1h 20m');
    expect(screen.getByTestId('me-right-now-due')).toHaveTextContent(`Due ${formatShortDate(key(-2))}`);
    expect(screen.getByTestId('me-submit')).toHaveTextContent('Edit done – Submit');
    // One Right now, no KPI strip above the list (its Overdue / Due today would repeat My day).
    expect(screen.getAllByTestId('me-right-now')).toHaveLength(1);
    await screen.findByText('List overdue');
    expect(screen.queryByText('Daily commitment')).toBeNull();
    expect(screen.queryByText('In your queue')).toBeNull();
    expect(meCalls()[0].url).toBe('/api/dashboard/v2/me?calendar=all');
  });

  it('working time is the caller\'s own, in hours and minutes', () => {
    const now = Date.parse('2026-12-05T10:00:00Z');
    expect(workingFor('2026-12-05T09:15:00Z', now)).toBe('45m');
    expect(workingFor('2026-12-05T08:40:00Z', now)).toBe('1h 20m');
    expect(workingFor('2026-12-03T07:00:00Z', now)).toBe('2d 3h');
    expect(workingFor(null, now)).toBe('');
  });

  it('nothing in progress: the calm empty text', async () => {
    meResponse = async () => ({ data: meData({ rightNow: null }) });
    show();
    expect(await screen.findByTestId('me-right-now-empty')).toHaveTextContent('Nothing in progress. Pick your next step below.');
  });

  it('Open goes to the step', async () => {
    show();
    fireEvent.click(await screen.findByTestId('me-open'));
    await waitFor(() => expect(lastLocation).toBe('/work/o1'));
  });

  it('My day cards show the counts and set the list filter to that state', async () => {
    show();
    await screen.findByText('List overdue');
    expect(screen.getByTestId('me-day-due_today-value')).toHaveTextContent('1');
    const cases: Array<[string, string, string]> = [
      ['overdue', 'Overdue', 'List overdue'],
      ['due_today', 'Due today', 'List today'],
      ['changes_requested', 'Changes requested', 'List changes'],
      ['waiting_approval', 'Waiting approval', 'List waiting'],
    ];
    const all = ['List overdue', 'List today', 'List changes', 'List waiting'];
    for (const [k, label, only] of cases) {
      fireEvent.click(screen.getByTestId(`me-day-${k}`));
      expect(screen.getByTestId('list-state-filter')).toHaveTextContent(label);
      for (const t of all) {
        if (t === only) expect(screen.getByText(t)).toBeInTheDocument();
        else expect(screen.queryByText(t)).toBeNull();
      }
    }
    fireEvent.click(screen.getByTestId('list-state-filter-clear'));
    expect(screen.queryByTestId('list-state-filter')).toBeNull();
    for (const t of all) expect(screen.getByText(t)).toBeInTheDocument();
  });

  it('To do next: Start and Start rework use the list\'s own transition, then the list and the section reload', async () => {
    show();
    const items = await screen.findAllByTestId('me-todo-item');
    expect(items.map((i) => i.getAttribute('data-action'))).toEqual(['submit', 'start_rework', 'start']);
    const before = meCalls().length;

    fireEvent.click(within(items[2]).getByTestId('me-todo-action'));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/work/t1/transition')).toBe(true));
    const start = calls.find((c) => c.url === '/api/work/t1/transition')!;
    expect(start.init.method).toBe('POST');
    expect(JSON.parse(start.init.body)).toEqual({ toStatus: 'In Progress' });
    expect(within(items[2]).getByTestId('me-todo-action')).toHaveTextContent('Start');

    fireEvent.click(within(items[1]).getByTestId('me-todo-action'));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/work/c1/transition')).toBe(true));
    expect(JSON.parse(calls.find((c) => c.url === '/api/work/c1/transition')!.init.body)).toEqual({ toStatus: 'In Progress' });

    await waitFor(() => expect(meCalls().length).toBeGreaterThanOrEqual(before + 2));
    expect(calls.filter((c) => c.url === '/api/my-work').length).toBeGreaterThanOrEqual(3);
  });

  it('To do next: Submit opens the existing submit dialog, with the delay reason when late', async () => {
    delayLate = true;
    show();
    const items = await screen.findAllByTestId('me-todo-item');
    await screen.findByText('List overdue');
    fireEvent.click(within(items[0]).getByTestId('me-todo-action'));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(await screen.findByTestId('delay-reason-section')).toBeInTheDocument();
    expect(screen.getByTestId('delay-late-line')).toHaveTextContent("You're submitting 2 days after the deadline.");
    expect(calls.some((c) => c.url === '/api/work/o1/delay-context')).toBe(true);
  });

  it('Right now submit opens the same dialog; not late, no delay reason', async () => {
    show();
    await screen.findByText('List overdue');
    fireEvent.click(await screen.findByTestId('me-submit'));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await waitFor(() => expect(calls.some((c) => c.url === '/api/work/o1/delay-context')).toBe(true));
    expect(screen.queryByTestId('delay-reason-section')).toBeNull();
  });

  it(`To do next shows at most ${TODO_SHOWN}; See all goes to the full list`, async () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ ...step(`s${i}`, 'Script', `Topic ${i}`), action: 'start' }));
    meResponse = async () => ({ data: meData({ toDoNext: { items: many, total: 8 } }) });
    show();
    expect(await screen.findAllByTestId('me-todo-item')).toHaveLength(TODO_SHOWN);
    await screen.findByText('List overdue');
    fireEvent.click(screen.getByTestId('me-day-overdue'));
    expect(screen.getByTestId('list-state-filter')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('me-todo-see-all'));
    expect(screen.getByTestId('me-todo-see-all')).toHaveTextContent('See all (8)');
    expect(screen.queryByTestId('list-state-filter')).toBeNull();
    expect(screen.getByText('List today')).toBeInTheDocument();
  });

  it('Coming to me names the earlier step, its owner and my own due date; hidden when empty', async () => {
    show();
    const item = await screen.findByTestId('me-coming-item');
    expect(item.textContent?.replace(/\s+/g, ' ').trim()).toBe(`Edit · Library Reel · waiting for Shoot (Faiz) · my due ${formatShortDate(key(5))}`);
    cleanup();
    meResponse = async () => ({ data: meData({ comingToMe: { items: [], total: 0 } }) });
    show();
    await screen.findByTestId('me-right-now-title');
    expect(screen.queryByTestId('me-coming')).toBeNull();
  });

  it('Recent feedback: a rating per decision, tags and text, or the comment; never an average', async () => {
    show();
    const items = await screen.findAllByTestId('me-feedback-item');
    expect(items).toHaveLength(3);
    expect(within(items[0]).getByRole('img', { name: 'Rated 4 of 5' })).toBeInTheDocument();
    expect(items[0]).toHaveTextContent('Approved');
    expect(items[0]).toHaveTextContent('Clear message');
    expect(items[0]).toHaveTextContent('Nice and clean');
    expect(items[1]).toHaveTextContent('Sent back');
    expect(items[1]).toHaveTextContent('Tighten the intro');
    expect(within(items[1]).queryByRole('img')).toBeNull();
    expect(within(items[2]).getByRole('img', { name: 'Rated 2 of 5' })).toBeInTheDocument();
    const section = screen.getByTestId('me-feedback');
    expect(section.textContent).not.toMatch(/average|avg|3\.0|3 of 5/i);
    fireEvent.click(items[1]);
    await waitFor(() => expect(lastLocation).toBe('/work/f2'));
  });

  it('My week shows the API values and links to the profile Report tab', async () => {
    show();
    expect(await screen.findByTestId('me-week-completed')).toHaveTextContent('3');
    await waitFor(() => expect(screen.getByTestId('me-week-completed')).toHaveTextContent('3'));
    expect(screen.getByTestId('me-week-on_time')).toHaveTextContent('2');
    expect(screen.getByTestId('me-week-late')).toHaveTextContent('1');
    expect(screen.getByTestId('me-week-pending')).toHaveTextContent('4');
    expect(screen.getByTestId('me-week-report')).toHaveAttribute('href', '/profile?tab=report');
  });

  it('the Calendar filter is in the URL and asks /v2/me for that calendar', async () => {
    const cal = CALENDAR_LIST[2].key;
    show();
    await screen.findByTestId('me-right-now-title');
    fireEvent.change(screen.getByTestId('me-calendar'), { target: { value: cal } });
    await waitFor(() => expect(meCalls().some((c) => c.url === `/api/dashboard/v2/me?calendar=${cal}`)).toBe(true));
    expect(lastLocation).toBe(`/my-work?calendar=${cal}`);
    cleanup();
    calls.length = 0;
    show(`/my-work?calendar=${cal}`);
    await screen.findByTestId('me-right-now-title');
    expect(meCalls()[0].url).toBe(`/api/dashboard/v2/me?calendar=${cal}`);
    expect(screen.getByTestId('me-calendar')).toHaveValue(cal);
  });

  it('refetches on window focus and on notification:new, keeping the data on screen', async () => {
    show();
    await screen.findByTestId('me-right-now-title');
    const n = meCalls().length;
    let release: (v: unknown) => void = () => {};
    meResponse = () => new Promise((r) => (release = r));
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await waitFor(() => expect(meCalls().length).toBe(n + 1));
    // While it reloads, the previous data stays (no skeleton, no flicker).
    expect(screen.getByTestId('me-right-now-title')).toHaveTextContent('Sports Reel · Edit');
    expect(screen.queryByTestId('me-loading')).toBeNull();
    await act(async () => release({ data: meData({ rightNow: null }) }));
    expect(await screen.findByTestId('me-right-now-empty')).toBeInTheDocument();

    meResponse = async () => ({ data: meData() });
    expect(typeof handlers['notification:new']).toBe('function');
    act(() => handlers['notification:new']());
    await waitFor(() => expect(meCalls().length).toBe(n + 2));
    expect(await screen.findByTestId('me-right-now-title')).toBeInTheDocument();
  });

  it('an error shows Retry, which loads again', async () => {
    meResponse = async () => {
      throw new Error('down');
    };
    show();
    expect(await screen.findByTestId('me-error')).toBeInTheDocument();
    meResponse = async () => ({ data: meData() });
    fireEvent.click(screen.getByTestId('me-retry'));
    expect(await screen.findByTestId('me-right-now-title')).toBeInTheDocument();
    expect(screen.queryByTestId('me-error')).toBeNull();
  });

  it("an answer without the day's figures is an error with Retry, never zeros", async () => {
    meResponse = async () => ({ data: {} });
    show();
    expect(await screen.findByTestId('me-error')).toBeInTheDocument();
    expect(screen.queryByTestId('me-my-day')).toBeNull();
    expect(within(screen.getByTestId('my-day')).queryByText('Changes requested')).toBeNull();
  });

  it('the SM Manager sees the section for their own steps', async () => {
    currentRole = 'sm_manager';
    show();
    expect(await screen.findByTestId('me-right-now-title')).toBeInTheDocument();
    expect(meCalls().length).toBeGreaterThan(0);
  });

  for (const role of ['creative_lead', 'growth_lead', 'admin']) {
    it(`${role} (no steps of their own): no section, never calls /v2/me, the list page is unchanged`, async () => {
      currentRole = role;
      show();
      expect(await screen.findByText('List overdue')).toBeInTheDocument();
      expect(screen.queryByTestId('my-day')).toBeNull();
      expect(screen.getByText('Daily commitment')).toBeInTheDocument();
      expect(meCalls()).toHaveLength(0);
    });
  }

  it('360px: My day is 2×2, lists full width, every control at least 44px, nothing wider than the screen', async () => {
    show();
    await screen.findByTestId('me-right-now-title');
    const root = screen.getByTestId('my-day');
    expect(root.className).toContain('min-w-0');
    expect(screen.getByTestId('me-my-day').className).toMatch(/(^| )grid-cols-2( |$)/);
    for (const el of within(root).getAllByRole('button').concat(within(root).getAllByRole('link'), [screen.getByTestId('me-calendar')])) {
      expect(el.className, el.textContent || '').toMatch(/(^| )h-11( |$)|min-h-\[44px\]/);
    }
    for (const id of ['me-todo', 'me-feedback', 'me-coming', 'me-week']) expect(screen.getByTestId(id).className).toContain('min-w-0');
  });
});
