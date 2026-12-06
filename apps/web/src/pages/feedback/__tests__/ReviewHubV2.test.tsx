import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { formatShortDate } from '@mmp/shared';
import { ReviewHubPage, statusLine, EMPTY, type HubItem } from '../ReviewHubPage';
import * as authContext from '../../../context/AuthContext';
import * as apiModule from '../../../lib/api';

// H2: the Review Hub page on GET /api/review-hub/v2 (tabs, cards, inline actions, filters in the URL).
vi.mock('../../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../../lib/api', () => ({ apiFetch: vi.fn() }));

const apiFetch = apiModule.apiFetch as unknown as ReturnType<typeof vi.fn>;
const useAuth = authContext.useAuth as unknown as ReturnType<typeof vi.fn>;
const as = (role: string) => useAuth.mockReturnValue({ user: { _id: `${role}-1`, role, name: role }, hasPermission: () => true });

const SUBMITTED = '2026-12-05T06:00:00.000Z';
const base: HubItem = {
  kind: 'work_review', id: 'w1', stepId: 'w1', version: 1, submittedAt: SUBMITTED, rowCount: null,
  title: 'Open day reel – Edit', shortTitle: 'Open day reel – Edit', calendar: 'sm', calendarName: 'SM Calendar', step: 'Edit', type: 'Reel',
  owner: 'Hrishi', requester: null, reason: 'Version 1 submitted on time. Waiting 1 day for review.', comment: null,
  dueDate: '2026-12-07', dueLabel: '7 Dec', priority: 'Normal', statusLabel: 'Waiting for approval',
  submittedState: 'on_time', submittedLabel: 'Submitted on time', daysLate: 0, waitingDays: 1, waitingLabel: 'Waiting 1 day for review',
  overdue: false, overdueDays: 0, overdueLabel: '', subState: null, subStateLabel: '', requestType: null, plan: null,
  canAct: true, link: '/feedback/review-studio?submissionId=s1', at: SUBMITTED,
};
const it_ = (extra: Partial<HubItem>): HubItem => ({ ...base, ...extra });
const APPROVER_TABS = [
  { key: 'work_reviews', label: 'Work reviews', group: 'todo', count: 2 },
  { key: 'calendar_approvals', label: 'Calendar approvals', group: 'todo', count: 3 },
  { key: 'pauses', label: 'Pause requests', group: 'todo', count: 1 },
  { key: 'flags', label: 'Flagged (round 4)', group: 'todo', count: 1 },
  { key: 'sent_back', label: 'Sent back', group: 'follow', count: 2 },
  { key: 'history', label: 'History (last 30 days)', group: 'follow', count: 25 },
];
const hubData = (extra: Record<string, unknown>) => ({ viewer: 'approver', readOnly: false, tab: 'work_reviews', tabs: APPROVER_TABS, total: 7, items: [], page: 1, pages: 1, itemsTotal: 0, ...extra });

const routes: { hub: any; counts?: any; timeline?: any } = { hub: null };
const mockApi = () =>
  apiFetch.mockImplementation(async (url: string) => {
    if (url.startsWith('/api/review-hub/v2/counts')) return { data: routes.counts || { tabs: routes.hub?.tabs, total: routes.hub?.total } };
    if (url.startsWith('/api/review-hub/v2')) return { data: routes.hub };
    if (url.startsWith('/api/review-hub/steps/')) return { data: routes.timeline || { events: [] } };
    return { data: {} };
  });
const Where: React.FC = () => {
  const l = useLocation();
  return <div data-testid="where">{l.pathname + l.search}</div>;
};
const open = (path = '/feedback') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/feedback" element={<><ReviewHubPage /><Where /></>} />
      </Routes>
    </MemoryRouter>
  );
const hubCalls = () => apiFetch.mock.calls.map((c) => String(c[0])).filter((u) => u.startsWith('/api/review-hub/v2'));
const posts = () => apiFetch.mock.calls.filter((c) => c[1]?.method === 'POST').map((c) => [String(c[0]), JSON.parse(c[1].body || '{}')]);

beforeEach(() => {
  vi.clearAllMocks();
  routes.hub = null;
  routes.counts = null;
  routes.timeline = null;
  mockApi();
});

describe('Review Hub (H2): per role', () => {
  it('approver: header, To do and To follow pills with counts, Open Review Studio, no Requests box', async () => {
    as('creative_lead');
    routes.hub = hubData({ items: [it_({})], itemsTotal: 1 });
    open();
    expect(await screen.findByText('Open day reel – Edit')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Review Hub' })).toBeInTheDocument();
    expect(screen.getByTestId('hub-subtitle')).toHaveTextContent('Things waiting for your decision');
    expect(screen.getByRole('link', { name: /Open Review Studio/ })).toHaveAttribute('href', '/feedback/review-studio');
    const pills = within(screen.getByTestId('hub-pills'));
    expect(pills.getByText('To do')).toBeInTheDocument();
    expect(pills.getByText('To follow')).toBeInTheDocument();
    expect(pills.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Work reviews2', 'Calendar approvals3', 'Pause requests1', 'Flagged (round 4)1', 'Sent back2', 'History (last 30 days)25']);
    expect(screen.queryByText(/Requests \(/)).not.toBeInTheDocument();
    expect(apiFetch.mock.calls.some((c) => String(c[0]) === '/api/review-hub/requests')).toBe(false);
    expect(within(screen.getByTestId('card-action')).getByRole('link', { name: 'Review →' })).toHaveAttribute('href', '/feedback/review-studio?submissionId=s1');
  });

  it('read-only head: same tabs, the team line, no buttons anywhere on cards, no Review Studio', async () => {
    as('creative_head');
    routes.hub = hubData({ viewer: 'readonly', readOnly: true, total: 0, items: [it_({ canAct: false })], itemsTotal: 1 });
    open();
    await screen.findByText('Open day reel – Edit');
    expect(screen.getByTestId('hub-subtitle')).toHaveTextContent('What is waiting across the team');
    expect(screen.queryByRole('link', { name: /Open Review Studio/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId('card-action')).not.toBeInTheDocument();
  });

  it('read-only head on calendar approvals and pauses: no buttons', async () => {
    as('production_head');
    routes.hub = hubData({ viewer: 'readonly', readOnly: true, tab: 'pauses', items: [it_({ kind: 'pause', id: 'p1', stepId: 'w9', canAct: false, version: null, link: null })] });
    open('/feedback?tab=pauses');
    await screen.findByText('Open day reel – Edit');
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument();
  });

  it('SM Manager: their own tabs and line; executive: theirs', async () => {
    as('sm_manager');
    routes.hub = hubData({ viewer: 'planner', tab: 'sent_back_to_me', tabs: [{ key: 'sent_back_to_me', label: 'Sent back to me', group: 'todo', count: 0 }, { key: 'waiting_for_approver', label: 'Waiting for the approver', group: 'follow', count: 2 }, { key: 'my_steps_sent_back', label: 'My steps sent back', group: 'todo', count: 0 }, { key: 'history', label: 'History (last 30 days)', group: 'follow', count: 0 }] });
    const { unmount } = open();
    expect(await screen.findByText(EMPTY.sent_back_to_me)).toBeInTheDocument();
    expect(screen.getByTestId('hub-subtitle')).toHaveTextContent('Your requests and what came back to you');
    expect(screen.queryByRole('link', { name: /Open Review Studio/ })).not.toBeInTheDocument();
    unmount();
    as('executive');
    routes.hub = hubData({ viewer: 'worker', tab: 'needs_my_action', tabs: [{ key: 'needs_my_action', label: 'Needs my action', group: 'todo', count: 0 }, { key: 'waiting', label: 'Waiting for approval', group: 'follow', count: 1 }, { key: 'history', label: 'History (last 30 days)', group: 'follow', count: 0 }] });
    open();
    expect(await screen.findByText(EMPTY.needs_my_action)).toBeInTheDocument();
    expect(screen.getByTestId('hub-subtitle')).toHaveTextContent('Your work in review');
  });
});

describe('Cards: the status line from the API', () => {
  const day = formatShortDate(SUBMITTED);
  it('on time, late, waiting', () => {
    expect(statusLine(it_({}))).toBe(`Hrishi · v1 · submitted on time (${day}) · waiting 1 day for review · due 7 Dec`);
    expect(statusLine(it_({ submittedState: 'late', submittedLabel: 'Submitted 2 days late', daysLate: 2, waitingDays: 3, waitingLabel: 'Waiting 3 days for review' }))).toBe(`Hrishi · v1 · submitted 2 days late (${day}) · waiting 3 days for review · due 7 Dec`);
    expect(statusLine(it_({ waitingDays: 0, waitingLabel: 'Waiting since today for review' }))).toContain('waiting since today for review');
  });
  it('rework overdue and sent back', () => {
    expect(statusLine(it_({ kind: 'sent_back', version: 2, subState: 'rework', subStateLabel: 'Rework in progress', waitingLabel: 'Sent back 2 days ago', overdue: true, overdueDays: 3, overdueLabel: 'Rework overdue 3 days' })))
      .toBe('Hrishi · v2 · rework in progress · sent back 2 days ago · rework overdue 3 days');
    expect(statusLine(it_({ kind: 'pause', version: null, waitingLabel: 'Waiting 1 day for a decision' }))).toBe('Hrishi · waiting 1 day for a decision · due 7 Dec');
  });
  it('shown on the card with the chips (Urgent) and the 2-line title', async () => {
    as('creative_lead');
    routes.hub = hubData({ items: [it_({ priority: 'Urgent', title: 'Full title that is long', shortTitle: 'Full title…' })] });
    open();
    const card = await screen.findByTestId('hub-card');
    expect(within(card).getByTestId('status-line')).toHaveTextContent(`Hrishi · v1 · submitted on time (${day})`);
    expect(within(card).getByTestId('chip-urgent')).toBeInTheDocument();
    const title = within(card).getByRole('heading', { level: 3 });
    expect(title).toHaveTextContent('Full title…');
    expect(title).toHaveAttribute('title', 'Full title that is long');
    expect(title.className).toContain('line-clamp-2');
  });
  it('cards keep the API order (the to-do order)', async () => {
    as('creative_lead');
    routes.hub = hubData({ items: [it_({ id: 'a', shortTitle: 'Urgent one', title: 'Urgent one', priority: 'Urgent' }), it_({ id: 'b', shortTitle: 'Waited longest', title: 'Waited longest' }), it_({ id: 'c', shortTitle: 'Due soonest', title: 'Due soonest' })] });
    open();
    await screen.findByText('Urgent one');
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Urgent one', 'Waited longest', 'Due soonest']);
  });
});

describe('Filters in the URL, on every tab', () => {
  it('search and calendar reach the API and stay when the tab changes', async () => {
    as('creative_lead');
    routes.hub = hubData({ items: [it_({})] });
    open();
    await screen.findByText('Open day reel – Edit');
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search title or name' }), { target: { value: 'reel' } });
    await waitFor(() => expect(hubCalls().some((u) => u.includes('q=reel'))).toBe(true));
    fireEvent.change(screen.getByRole('combobox', { name: 'Calendar' }), { target: { value: 'ads' } });
    await waitFor(() => expect(hubCalls().some((u) => u.includes('calendar=ads') && u.includes('q=reel'))).toBe(true));
    for (const key of ['pauses', 'calendar_approvals', 'history']) {
      fireEvent.click(screen.getByTestId(`tab-${key}`));
      await waitFor(() => expect(hubCalls().some((u) => u.includes(`tab=${key}`) && u.includes('calendar=ads') && u.includes('q=reel'))).toBe(true));
      expect(screen.getByRole('combobox', { name: 'Calendar' })).toBeInTheDocument();
    }
    expect(screen.getByTestId('where')).toHaveTextContent('calendar=ads');
  });

  it('old links land on the new tabs', async () => {
    as('creative_lead');
    routes.hub = hubData({});
    open('/feedback?tab=waiting&step=w1');
    await waitFor(() => expect(hubCalls()[0]).toContain('tab=work_reviews'));
    vi.clearAllMocks();
    mockApi();
    open('/feedback?request=row-r1');
    await waitFor(() => expect(hubCalls()[0]).toContain('tab=calendar_approvals'));
  });
});

describe('Inline actions refetch the list and the counts', () => {
  it('pause: Approve', async () => {
    as('creative_lead');
    routes.hub = hubData({ tab: 'pauses', items: [it_({ kind: 'pause', id: 'p1', stepId: 'w9', version: null, link: null, reason: 'Pause requested: Urgent task' })] });
    open('/feedback?tab=pauses');
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(posts()).toEqual([['/api/work/w9/pause-request/decide', { decision: 'approve' }]]));
    await waitFor(() => expect(hubCalls().filter((u) => u.startsWith('/api/review-hub/v2/counts')).length).toBe(1));
    expect(hubCalls().filter((u) => !u.includes('/counts')).length).toBe(2);
    expect(await screen.findByRole('status')).toHaveTextContent('Approved');
  });

  it('pause: Reject needs a message', async () => {
    as('creative_lead');
    routes.hub = hubData({ tab: 'pauses', items: [it_({ kind: 'pause', id: 'p1', stepId: 'w9', version: null, link: null })] });
    open('/feedback?tab=pauses');
    fireEvent.click(await screen.findByRole('button', { name: 'Reject' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reject pause' }));
    expect(await screen.findByText('Write a message to the worker.')).toBeInTheDocument();
    expect(posts()).toEqual([]);
    fireEvent.change(screen.getByLabelText('Message to the worker'), { target: { value: 'Admissions first' } });
    fireEvent.click(screen.getByRole('button', { name: 'Reject pause' }));
    await waitFor(() => expect(posts()).toEqual([['/api/work/w9/pause-request/decide', { decision: 'reject', message: 'Admissions first' }]]));
    await waitFor(() => expect(hubCalls().some((u) => u.startsWith('/api/review-hub/v2/counts'))).toBe(true));
  });

  it('flag: Classify inline with the root-cause list', async () => {
    as('creative_lead');
    routes.hub = hubData({ tab: 'flags', items: [it_({ kind: 'flag', id: 'f1', stepId: 'w5', link: null })] });
    open('/feedback?tab=flags');
    fireEvent.click(await screen.findByRole('button', { name: /Classify/ }));
    const select = screen.getByLabelText('Root cause') as HTMLSelectElement;
    expect(select.options.length).toBeGreaterThan(3);
    fireEvent.change(select, { target: { value: select.options[1].value } });
    fireEvent.click(screen.getByRole('button', { name: 'Save root cause' }));
    await waitFor(() => expect(posts()[0]).toEqual(['/api/revisions/flags/f1/classify', { rootCause: select.options[1].value, rootCauseNotes: '' }]));
    await waitFor(() => expect(hubCalls().some((u) => u.startsWith('/api/review-hub/v2/counts'))).toBe(true));
  });

  it('worker: Start rework and Resubmit (the existing flows)', async () => {
    as('executive');
    routes.hub = hubData({
      viewer: 'worker', tab: 'needs_my_action', tabs: [{ key: 'needs_my_action', label: 'Needs my action', group: 'todo', count: 2 }],
      items: [it_({ kind: 'sent_back', id: 's1', stepId: 's1', shortTitle: 'Sent back one', title: 'Sent back one', subState: 'not_started', subStateLabel: 'Changes requested – not started', link: '/work/s1' }), it_({ kind: 'sent_back', id: 's2', stepId: 's2', shortTitle: 'Rework one', title: 'Rework one', subState: 'rework', subStateLabel: 'Rework in progress', link: '/work/s2' })],
    });
    open();
    expect(await screen.findByTestId('section-not-started')).toHaveTextContent('Not started (1)');
    expect(screen.getByTestId('section-rework')).toHaveTextContent('Rework in progress (1)');
    fireEvent.click(screen.getByRole('button', { name: /Start rework/ }));
    await waitFor(() => expect(posts()[0]).toEqual(['/api/work/s1/transition', { toStatus: 'In Progress' }]));
    fireEvent.click(within(screen.getByTestId('section-rework')).getByRole('button', { name: /Resubmit|Submit/ }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });
});

describe('Calendar approvals, sent back, links', () => {
  it('grouped by plan: code, title, calendar, requester, one line per item, one Review in calendar', async () => {
    as('creative_lead');
    const plan = { id: 'pl1', code: 'SM-DEC', title: 'December plan', kind: 'monthly' as const };
    routes.hub = hubData({
      tab: 'calendar_approvals',
      items: [
        it_({ kind: 'plan_rows', id: 'plan-pl1', stepId: null, version: null, rowCount: 3, requester: 'Sara', owner: null, plan, reason: '3 rows waiting for plan approval', waitingLabel: 'Waiting 2 days for approval', link: '/calendar/plan-grid?calendar=sm&month=2026-12&plan=pl1&review=r1' }),
        it_({ kind: 'row_edit', id: 'row-r2', stepId: null, version: null, title: 'Hostel tour', requester: 'Sara', owner: null, plan, reason: 'Edit requested: new date', waitingLabel: 'Waiting 1 day for a decision', link: '/calendar/plan-grid?calendar=sm&month=2026-12&plan=pl1&review=r2' }),
        it_({ kind: 'plan_move', id: 'move-pl2', stepId: null, version: null, title: 'Sales plan', requester: 'Sara', owner: null, calendarName: 'Sales Calendar', plan: { id: 'pl2', code: 'SALES-1', title: 'Sales plan', kind: 'individual' }, reason: 'Move to Other requested: wrong calendar', waitingLabel: 'Waiting 1 day for a decision', link: '/calendar?tab=plans&planId=pl2&review=move' }),
      ],
    });
    open('/feedback?tab=calendar_approvals');
    const groups = await screen.findAllByTestId('plan-group');
    expect(groups).toHaveLength(2);
    expect(groups[0]).toHaveTextContent('December plan');
    expect(groups[0]).toHaveTextContent('SM-DEC');
    expect(groups[0]).toHaveTextContent('SM Calendar');
    expect(groups[0]).toHaveTextContent('Requested by Sara');
    expect(within(groups[0]).getAllByTestId('plan-line').map((l) => l.querySelector('p')?.textContent)).toEqual(['New rows 3', 'Edit: Hostel tour']);
    expect(groups[0]).toHaveTextContent('waiting 2 days for approval');
    expect(within(groups[0]).getAllByRole('link', { name: 'Review in calendar →' })).toHaveLength(1);
    expect(within(groups[0]).getByRole('link', { name: 'Review in calendar →' })).toHaveAttribute('href', '/calendar/plan-grid?calendar=sm&month=2026-12&plan=pl1&review=r1');
    expect(within(groups[1]).getByText('Move')).toBeInTheDocument();
    expect(within(groups[1]).getByRole('link', { name: 'Review in calendar →' })).toHaveAttribute('href', '/calendar?tab=plans&planId=pl2&review=move');
  });

  it('sent back (approver): two sections and Open; history: Open', async () => {
    as('creative_lead');
    routes.hub = hubData({ tab: 'sent_back', items: [it_({ kind: 'sent_back', id: 'x1', canAct: false, subState: 'not_started', link: '/work/x1' }), it_({ kind: 'sent_back', id: 'x2', shortTitle: 'Second', title: 'Second', canAct: false, subState: 'rework', link: '/work/x2' })] });
    const { unmount } = open('/feedback?tab=sent_back');
    expect(await screen.findByTestId('section-not-started')).toBeInTheDocument();
    expect(within(screen.getByTestId('section-rework')).getByRole('link', { name: 'Open' })).toHaveAttribute('href', '/work/x2');
    unmount();
    routes.hub = hubData({ tab: 'history', items: [it_({ kind: 'history', canAct: false, reason: 'Approved 4 Dec', link: '/work/w1' })], page: 1, pages: 2, itemsTotal: 25 });
    open('/feedback?tab=history');
    expect(await screen.findByRole('link', { name: 'Open' })).toHaveAttribute('href', '/work/w1');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(hubCalls().some((u) => u.includes('page=2'))).toBe(true));
  });

  it('▸ opens the timeline inline (no side panel)', async () => {
    as('creative_lead');
    routes.hub = hubData({ items: [it_({})] });
    routes.timeline = { events: [{ kind: 'submitted', at: SUBMITTED, by: 'Hrishi', version: 1 }] };
    open();
    fireEvent.click(await screen.findByTestId('toggle-timeline'));
    expect(await screen.findByText('Version 1 submitted by Hrishi')).toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledWith('/api/review-hub/steps/w1/timeline');
  });
});

describe('States and small screens', () => {
  it('loading skeleton, then the empty text', async () => {
    as('creative_lead');
    let release: (v: unknown) => void = () => {};
    apiFetch.mockImplementation(() => new Promise((r) => (release = r)));
    open();
    expect(screen.getByTestId('hub-loading')).toBeInTheDocument();
    release({ data: hubData({}) });
    expect(await screen.findByText(EMPTY.work_reviews)).toBeInTheDocument();
  });

  it('error with Retry', async () => {
    as('creative_lead');
    apiFetch.mockRejectedValueOnce(new Error('Network down'));
    routes.hub = hubData({ items: [it_({})] });
    open();
    expect(await screen.findByText('Network down')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Open day reel – Edit')).toBeInTheDocument();
  });

  it('360px: pills scroll inside the toolbar, cards full width, every control 44px', async () => {
    as('creative_lead');
    routes.hub = hubData({ tab: 'pauses', items: [it_({ kind: 'pause', id: 'p1', stepId: 'w9', version: null, link: null })] });
    open('/feedback?tab=pauses');
    await screen.findByRole('button', { name: 'Approve' });
    expect(screen.getByTestId('hub-pills').className).toMatch(/overflow-x-auto/);
    expect(screen.getByTestId('hub-pills').className).toContain('min-w-0');
    expect(screen.getByTestId('review-hub').className).toContain('min-w-0');
    for (const card of screen.getAllByTestId('hub-card')) expect(card.className).toContain('min-w-0');
    const controls = [...screen.getAllByRole('button'), ...screen.getAllByRole('link'), screen.getByRole('combobox', { name: 'Calendar' })];
    for (const el of controls) expect(el.className, el.textContent || '').toMatch(/(^| )h-11( |$)|min-h-\[44px\]|ui-tab/);
  });
});
