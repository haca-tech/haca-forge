import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { FeedbackPage } from '../FeedbackPage';
import { PlanGridPage } from '../../calendar/PlanGridPage';
import { Layout } from '../../../components/Layout';
import { PLAN_REQUESTS_CHANGED } from '../../../lib/planRequests';
import * as authContext from '../../../context/AuthContext';
import * as apiModule from '../../../lib/api';

vi.mock('../../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../../lib/api', async (orig) => {
  const real = await orig<typeof import('../../../lib/api')>();
  return { ApiError: real.ApiError, apiFetch: vi.fn() };
});
vi.mock('../../calendar/plan-grid/PlanGrid', () => ({ PlanGrid: (p: { initialPlanId?: string }) => <div>Grid for {p.initialPlanId}</div> }));

const apiFetch = apiModule.apiFetch as unknown as ReturnType<typeof vi.fn>;
const { ApiError } = apiModule;
const useAuth = authContext.useAuth as unknown as ReturnType<typeof vi.fn>;
const as = (role: string) => useAuth.mockReturnValue({ user: { _id: `${role}-1`, role, name: role }, hasPermission: () => true, logout: vi.fn() });

const TABS = [{ key: 'waiting', label: 'Waiting for review', count: 0 }];
const req = (id: string, extra: Record<string, unknown> = {}) => ({
  id, type: 'delete', calendar: 'sales', calendarName: 'Sales Calendar', toCalendar: null, toCalendarName: null,
  plan: { _id: 'p1', code: 'PLAN-2026-12-002', title: 'Sales week', kind: 'individual' },
  row: { _id: id.replace('row-', ''), topic: 'Open day post', postingDate: '2026-12-14T00:00:00.000Z' },
  requestedBy: { _id: 'sm1', name: 'Sam Manager' }, requestedAt: '2026-12-03T10:00:00.000Z',
  reason: 'Client cancelled this post', changes: [], requestVersion: 1, canDecide: true, ...extra,
});
const EDIT = req('row-r2', {
  type: 'edit', plan: { _id: 'p2', code: 'PLAN-2026-12-001', title: 'December', kind: 'monthly' }, row: { _id: 'r2', topic: 'Hostel reel', postingDate: '2026-12-20T00:00:00.000Z' },
  reason: 'Client changed the date',
  changes: [
    { key: 'postingDate', label: 'Publish date', from: '20 Dec', to: '22 Dec' },
    { key: 'owner.Edit', label: 'Edit owner', from: 'Asha', to: 'Ravi' },
    { key: 'deadline.Edit', label: 'Edit deadline', from: '17 Dec', to: '19 Dec' },
  ],
});
const MOVE = req('move-p3', { type: 'move', plan: { _id: 'p3', code: 'PLAN-2026-12-003', title: 'Ads push', kind: 'individual' }, row: null, toCalendar: 'other', toCalendarName: 'Other' });

let requests: any[] = [];
let viewer = 'lead';
let decide: (url: string, body: any) => Promise<any> = async () => ({ data: {} });
beforeEach(() => {
  vi.clearAllMocks();
  requests = [req('row-r1'), EDIT, MOVE];
  viewer = 'lead';
  decide = async () => ({ data: {} });
  apiFetch.mockImplementation(async (url: string, opts?: { method?: string; body?: string }) => {
    if (opts?.method === 'POST') return decide(url, JSON.parse(opts.body || '{}'));
    if (url === '/api/review-hub/requests') return { data: { items: requests, count: requests.length, canAct: requests.some((r) => r.canDecide) } };
    if (url.startsWith('/api/review-hub')) return { data: { viewer, tab: 'waiting', tabs: TABS, items: [] } };
    return { data: [] };
  });
});
const open = (path = '/feedback') => render(<MemoryRouter initialEntries={[path]}><FeedbackPage /></MemoryRouter>);
const card = (id: string) => screen.getByTestId(`request-${id}`);

describe('Review Hub: Requests', () => {
  it('lists the requests at the top with a count, oldest first as given, with their details', async () => {
    as('creative_lead');
    open();
    const heading = await screen.findByRole('heading', { name: /Requests \(3\)/ });
    // Above the tabs.
    expect(heading.compareDocumentPosition(screen.getByRole('tablist')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const list = screen.getByRole('list', { name: 'Requests' });
    expect(within(list).getAllByRole('listitem', { hidden: false }).filter((li) => li.dataset.testid).map((li) => li.dataset.testid)).toEqual(['request-row-r1', 'request-row-r2', 'request-move-p3']);
    const del = card('row-r1');
    expect(within(del).getByText('Delete request')).toBeInTheDocument();
    expect(within(del).getByText('PLAN-2026-12-002')).toBeInTheDocument();
    expect(within(del).getByText('Sales week')).toBeInTheDocument();
    expect(within(del).getByText(/Sales Calendar · Individual plan/)).toBeInTheDocument();
    expect(within(del).getByText('Open day post')).toBeInTheDocument();
    expect(within(del).getByText(/posting/)).toBeInTheDocument();
    expect(within(del).getByText(/Requested by Sam Manager/)).toBeInTheDocument();
    expect(within(del).getByText('Client cancelled this post')).toBeInTheDocument();
    const edit = card('row-r2');
    const changes = within(edit).getByRole('list', { name: 'Changes' });
    expect(within(changes).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Publish date:20 Dec22 Dec', 'Edit owner:AshaRavi', 'Edit deadline:17 Dec19 Dec']);
    expect(within(card('move-p3')).getByText('Other')).toBeInTheDocument();
  });

  it('approve sends the version shown, reloads and tells the menu badge', async () => {
    as('creative_lead');
    const calls: any[] = [];
    decide = async (url, body) => {
      calls.push([url, body]);
      requests = requests.filter((r) => r.id !== 'row-r1');
      return { data: {} };
    };
    const told = vi.fn();
    window.addEventListener(PLAN_REQUESTS_CHANGED, told);
    open();
    await screen.findByRole('heading', { name: /Requests \(3\)/ });
    fireEvent.click(within(card('row-r1')).getByRole('button', { name: 'Approve delete' }));
    await screen.findByRole('heading', { name: /Requests \(2\)/ });
    expect(calls).toEqual([['/api/calendar-plans/p1/rows/r1/edit-request/decision', { action: 'approve', requestVersion: 1 }]]);
    expect(told).toHaveBeenCalled();
    window.removeEventListener(PLAN_REQUESTS_CHANGED, told);
  });

  it('request changes needs a comment, then sends it (move request route)', async () => {
    as('creative_lead');
    const calls: any[] = [];
    decide = async (url, body) => (calls.push([url, body]), { data: {} });
    open();
    await screen.findByRole('heading', { name: /Requests \(3\)/ });
    const move = card('move-p3');
    fireEvent.click(within(move).getByRole('button', { name: 'Request changes' }));
    fireEvent.click(within(move).getByRole('button', { name: 'Send request for changes' }));
    expect(await within(move).findByRole('alert')).toHaveTextContent('Say what should change in this request.');
    expect(calls).toEqual([]);
    fireEvent.change(within(move).getByLabelText('What should change?'), { target: { value: 'Keep it on Sales' } });
    fireEvent.click(within(move).getByRole('button', { name: 'Send request for changes' }));
    await waitFor(() => expect(calls).toEqual([['/api/calendar-plans/p3/move-request/decision', { action: 'request_changes', requestVersion: 1, comment: 'Keep it on Sales' }]]));
  });

  it('a 409 EDIT_REQUEST_CHANGED reloads the item and asks to review it again', async () => {
    as('creative_lead');
    decide = async () => {
      requests = requests.map((r) => (r.id === 'row-r2' ? { ...r, requestVersion: 2, reason: 'Client changed the date again' } : r));
      throw new ApiError('This request was updated after you opened it. Review it again.', 'EDIT_REQUEST_CHANGED', 409);
    };
    open();
    await screen.findByRole('heading', { name: /Requests \(3\)/ });
    fireEvent.click(within(card('row-r2')).getByRole('button', { name: 'Approve edit' }));
    expect(await within(card('row-r2')).findByRole('alert')).toHaveTextContent('This request was updated, review it again.');
    expect(within(card('row-r2')).getByText('Client changed the date again')).toBeInTheDocument();
    // The next decision uses the new version.
    const calls: any[] = [];
    decide = async (_url, body) => (calls.push(body), { data: {} });
    fireEvent.click(within(card('row-r2')).getByRole('button', { name: 'Approve edit' }));
    await waitFor(() => expect(calls).toEqual([{ action: 'approve', requestVersion: 2 }]));
  });

  it('read-only viewers see the list without actions', async () => {
    as('creative_head');
    viewer = 'viewer';
    requests = requests.map((r) => ({ ...r, canDecide: false }));
    open();
    await screen.findByRole('heading', { name: /Requests \(3\)/ });
    const list = screen.getByRole('list', { name: 'Requests' });
    expect(within(list).queryAllByRole('button')).toEqual([]);
  });

  it('workers get no Requests section and no request call', async () => {
    as('executive');
    viewer = 'worker';
    open();
    await screen.findByRole('tablist');
    expect(screen.queryByRole('heading', { name: /Requests/ })).not.toBeInTheDocument();
    expect(apiFetch.mock.calls.some(([u]) => u === '/api/review-hub/requests')).toBe(false);
  });

  it('empty state', async () => {
    as('creative_lead');
    requests = [];
    open();
    await screen.findByRole('heading', { name: /Requests \(0\)/ });
    expect(screen.getByText('No requests waiting')).toBeInTheDocument();
  });

  it('a notification deep link opens the request (monthly and individual plans)', async () => {
    as('creative_lead');
    for (const id of ['row-r1', 'row-r2']) {
      const { unmount } = open(`/feedback?request=${id}`);
      await screen.findByRole('heading', { name: /Requests \(3\)/ });
      await waitFor(() => expect(document.activeElement).toBe(card(id)));
      expect(card(id).className).toMatch(/ring-2/);
      unmount();
    }
  });
});

const Where = () => {
  const loc = useLocation();
  return <p data-testid="where">{loc.pathname + loc.search}</p>;
};
const openGrid = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/calendar/plan-grid" element={<PlanGridPage />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>
  );

describe('Plan grid link with a plan id', () => {
  it('an individual plan opens its view in the Plans tab, with no error', async () => {
    as('creative_lead');
    apiFetch.mockImplementation(async (url: string) => (url === '/api/calendar-plans/ind1' ? { data: { _id: 'ind1', kind: 'individual' } } : { data: [] }));
    openGrid('/calendar/plan-grid?calendar=sales&month=2026-12&plan=ind1');
    expect(await screen.findByTestId('where')).toHaveTextContent('/calendar?tab=plans&planId=ind1');
    expect(screen.queryByText(/not a monthly plan/)).not.toBeInTheDocument();
  });

  it('a monthly plan opens the grid', async () => {
    as('creative_lead');
    apiFetch.mockImplementation(async (url: string) => (url === '/api/calendar-plans/mon1' ? { data: { _id: 'mon1', kind: 'monthly' } } : { data: [] }));
    openGrid('/calendar/plan-grid?calendar=sales&month=2026-12&plan=mon1');
    expect(await screen.findByText('Grid for mon1')).toBeInTheDocument();
  });
});

describe('Review Hub menu badge', () => {
  it('shows the pending request count and updates after a decision', async () => {
    as('creative_lead');
    let count = 3;
    apiFetch.mockImplementation(async (url: string) => (url === '/api/review-hub/requests' ? { data: { items: [], count } } : { data: [] }));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/dashboard']}>
          <Layout><div>Page</div></Layout>
        </MemoryRouter>
      </QueryClientProvider>
    );
    const hubLinks = () => screen.getAllByRole('link', { name: /Review Hub/ }).filter((a) => a.getAttribute('href') === '/feedback');
    await waitFor(() => expect(hubLinks().some((a) => /3/.test(a.textContent || ''))).toBe(true));
    count = 2;
    await act(async () => {
      window.dispatchEvent(new Event(PLAN_REQUESTS_CHANGED));
    });
    await waitFor(() => expect(hubLinks().some((a) => /2/.test(a.textContent || ''))).toBe(true));
    expect(hubLinks().some((a) => /3/.test(a.textContent || ''))).toBe(false);
  });

  it('workers get no badge request', async () => {
    as('executive');
    apiFetch.mockResolvedValue({ data: [] });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/my-work']}>
          <Layout><div>Page</div></Layout>
        </MemoryRouter>
      </QueryClientProvider>
    );
    await screen.findByText('Page');
    expect(apiFetch.mock.calls.some(([u]) => u === '/api/review-hub/requests')).toBe(false);
  });
});
