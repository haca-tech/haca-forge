import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within, cleanup } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ReviewHubPage, type HubItem } from '../ReviewHubPage';
import * as authContext from '../../../context/AuthContext';
import * as apiModule from '../../../lib/api';

// H4: old stored links on the Review Hub (?request=, ?tab=stages&workItemId=) and the toolbar on one line.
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
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>
  );
const hubCalls = () => apiFetch.mock.calls.map((c) => String(c[0])).filter((u) => u.startsWith('/api/review-hub/v2'));

beforeEach(() => {
  vi.clearAllMocks();
  routes.hub = null;
  routes.counts = undefined;
  mockApi();
});

const MON_LINK = '/calendar/plan-grid?calendar=sm&month=2026-12&plan=p1&review=r1';
const IND_LINK = '/calendar?tab=plans&planId=p2&review=r2';
const req = (id: string, link: string, kind: HubItem['kind'] = 'row_edit') => it_({ kind, id, stepId: null, version: null, link, requestType: kind === 'plan_move' ? 'move' : 'edit' });

describe('Old /feedback?request= links', () => {
  it('a waiting request (monthly plan) opens review mode on that row', async () => {
    as('creative_lead');
    routes.hub = hubData({ tab: 'calendar_approvals', items: [req('row-r9', '/x'), req('row-r1', MON_LINK)] });
    open('/feedback?request=row-r1');
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(MON_LINK));
    expect(hubCalls()[0]).toContain('tab=calendar_approvals');
  });

  it('a waiting request (individual plan) opens review mode on that row; a move request on the move', async () => {
    as('creative_lead');
    routes.hub = hubData({ tab: 'calendar_approvals', items: [req('row-r2', IND_LINK), req('move-p2', '/calendar?tab=plans&planId=p2&review=move', 'plan_move')] });
    open('/feedback?request=row-r2');
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(IND_LINK));
    cleanup();
    open('/feedback?request=move-p2');
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/calendar?tab=plans&planId=p2&review=move'));
  });

  it('found on a later page of the list', async () => {
    as('creative_lead');
    const page1 = hubData({ tab: 'calendar_approvals', items: [req('row-a', '/a')], page: 1, pages: 2 });
    const page2 = hubData({ tab: 'calendar_approvals', items: [req('row-r1', MON_LINK)], page: 2, pages: 2 });
    apiFetch.mockImplementation(async (url: string) => {
      if (url.startsWith('/api/review-hub/v2/counts')) return { data: { tabs: APPROVER_TABS, total: 7 } };
      if (url.startsWith('/api/review-hub/v2')) return { data: url.includes('page=2') ? page2 : page1 };
      return { data: {} };
    });
    open('/feedback?request=row-r1');
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(MON_LINK));
  });

  it('an already decided request: the hub, on its tab, says so', async () => {
    as('creative_lead');
    routes.hub = hubData({ tab: 'calendar_approvals', items: [req('row-r9', '/x')] });
    open('/feedback?request=row-gone');
    expect(await screen.findByText('This request has already been decided.')).toBeInTheDocument();
    expect(screen.getByTestId('where').textContent).toMatch(/^\/feedback/);
    // The notice is an ordinary state update; the router applies the new URL in a transition, so it
    // can land one render later.
    await waitFor(() => expect(screen.getByTestId('where').textContent).not.toContain('request='));
    expect(hubCalls()[0]).toContain('tab=calendar_approvals');
  });
});

describe('Old work-review links', () => {
  it('/feedback?tab=stages&workItemId= opens that step in Review Studio', async () => {
    as('creative_lead');
    routes.hub = hubData({});
    open('/feedback?tab=stages&workItemId=w7&version=2');
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/feedback/review-studio?workItemId=w7'));
  });

  it('/feedback?workItemId= (clip notices) too', async () => {
    as('admin');
    routes.hub = hubData({});
    open('/feedback?workItemId=w8');
    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent('/feedback/review-studio?workItemId=w8'));
  });

  it('/feedback?tab=flagged&step= lands on the Flagged tab', async () => {
    as('creative_lead');
    routes.hub = hubData({ tab: 'flags' });
    open('/feedback?tab=flagged&step=w5');
    await waitFor(() => expect(hubCalls()[0]).toContain('tab=flags'));
  });
});

describe('Toolbar', () => {
  it('desktop (xl, 1280px and up): one line of pills, no wrap; phones keep the scrolling row', async () => {
    as('creative_lead');
    routes.hub = hubData({});
    open('/feedback');
    const pills = await screen.findByTestId('hub-pills');
    expect(pills.className).toContain('xl:flex-nowrap');
    expect(pills.className).toContain('overflow-x-auto');
    await within(pills).findByTestId(`tab-${APPROVER_TABS[0].key}`); // the tabs arrive with the list
    for (const t of APPROVER_TABS) expect(within(pills).getByTestId(`tab-${t.key}`).className).toContain('whitespace-nowrap');
  });
});
