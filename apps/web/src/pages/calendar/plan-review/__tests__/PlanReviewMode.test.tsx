import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { formatShortDateTime } from '@mmp/shared';
import { PlanGridPage } from '../../PlanGridPage';
import { PlansTab } from '../../PlansTab';
import type { PlanReviewData, ReviewItem, ReviewRow } from '../PlanReviewMode';
import { PLAN_REQUESTS_CHANGED } from '../../../../lib/planRequests';
import * as authContext from '../../../../context/AuthContext';
import * as apiModule from '../../../../lib/api';

// H3: plan review mode (monthly plans in the plan grid, individual plans in the Plans tab).
vi.mock('../../../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../../../lib/api', async () => {
  class ApiError extends Error {
    code: string;
    statusCode: number;
    constructor(message: string, code = 'X', statusCode = 400) {
      super(message);
      this.code = code;
      this.statusCode = statusCode;
    }
  }
  return { ApiError, apiFetch: vi.fn() };
});

const apiFetch = apiModule.apiFetch as unknown as ReturnType<typeof vi.fn>;
const { ApiError } = apiModule as unknown as { ApiError: new (m: string, c: string, s?: number) => Error };
const AT = '2026-12-05T06:00:00.000Z';

const step = (stage: string, state: string, owner = 'Asha', deadline = '2026-12-10') => ({ stage, owner, deadline, status: state, state });
const row = (rowId: string, topic: string, extra: Partial<ReviewRow> = {}): ReviewRow =>
  ({
    rowId, topic, postingDate: '2026-12-12', type: 'Static Post', rowStatus: 'approved', workflow: 'with_content', brief: `Brief for ${topic}`,
    stages: ['Design', 'Post'], steps: [step('Design', 'Not created yet'), step('Post', 'Not created yet', 'Sara', '2026-12-12')], ...extra,
  }) as unknown as ReviewRow;
const item = (key: string, kind: ReviewItem['kind'], extra: Partial<ReviewItem> = {}): ReviewItem => ({
  key, kind, rowId: kind === 'move' ? null : key, title: key, requestedBy: 'Sara Menon', requestedAt: AT, reason: kind === 'new' ? 'Submitted for approval' : `Reason for ${key}`,
  version: kind === 'new' ? null : 1, changes: [], move: null, canDecide: true, blockedReason: null, ...extra,
});

const ITEMS = (): ReviewItem[] => [
  item('move', 'move', { title: 'December plan', move: { from: { calendar: 'sm', name: 'SM Calendar' }, to: { calendar: 'sales', name: 'Sales Calendar' } } }),
  item('r-edit', 'edit', {
    title: 'Course teaser', version: 2,
    changes: [
      { key: 'postingDate', label: 'Publish date', from: '12 Dec 2026', to: '14 Dec 2026' },
      { key: 'owner.Design', label: 'Design owner', from: 'Asha', to: 'Ravi' },
    ],
  }),
  item('r-del', 'delete', { title: 'Founder story' }),
  item('r-n1', 'new', { title: 'Festival greeting' }),
  item('r-n2', 'new', { title: 'Alumni carousel' }),
];
const ROWS = (): ReviewRow[] => [
  row('r-edit', 'Course teaser'),
  row('r-del', 'Founder story', { steps: [step('Design', 'In progress'), step('Post', 'Locked', 'Sara')] } as Partial<ReviewRow>),
  row('r-n1', 'Festival greeting', { rowStatus: 'submitted' }),
  row('r-n2', 'Alumni carousel', { rowStatus: 'submitted' }),
  row('r-plain', 'Library tour', { postingDate: '2026-12-20' }),
];
const data = (extra: Partial<PlanReviewData> = {}): PlanReviewData => ({
  plan: { id: 'p1', code: 'PLAN-2026-12-001', title: 'December plan', kind: 'monthly', calendar: 'sm', calendarName: 'SM Calendar', month: '2026-12', status: 'Submitted', requester: 'Sara Menon', link: '/calendar/plan-grid?calendar=sm&month=2026-12&plan=p1' },
  viewer: { readOnly: false, deciderRole: 'Creative Manager', canDecideAny: true },
  items: ITEMS(),
  rows: ROWS(),
  hubLink: '/feedback?tab=calendar_approvals',
  ...extra,
});

/** Review responses in order (the last one repeats); POST answers or errors by URL. */
let reviews: PlanReviewData[] = [];
let postError: Error | null = null;
let kind = 'monthly';
const mockApi = () =>
  apiFetch.mockImplementation(async (url: string, opts?: { method?: string }) => {
    if (opts?.method === 'POST') {
      if (postError) throw postError;
      return { data: {} };
    }
    if (/\/api\/calendar-plans\/p\d\/review$/.test(url)) return { data: reviews.length > 1 ? reviews.shift() : reviews[0] };
    if (/\/rows\/[^/]+\/history$/.test(url)) return { data: [{ action: 'edit_requested', at: AT, by: { name: 'Sara Menon' }, reason: 'Client moved the event' }] };
    if (/^\/api\/calendar-plans\/p\d$/.test(url)) return { data: { _id: url.slice(-2), kind, rows: [], createdById: { _id: 'sm1', name: 'SM' }, status: 'Submitted', periodStart: AT, periodEnd: AT } };
    if (url === '/api/calendar-plans' || url.startsWith('/api/calendar-plans?')) return { data: [] };
    return { data: [] };
  });
const posts = () => apiFetch.mock.calls.filter((c) => c[1]?.method === 'POST').map((c) => [String(c[0]), JSON.parse(c[1].body || '{}')]);
const reviewLoads = () => apiFetch.mock.calls.filter((c) => /\/review$/.test(String(c[0])) && !c[1]?.method).length;

const Where: React.FC = () => {
  const l = useLocation();
  return <div data-testid="where">{l.pathname + l.search}</div>;
};
const openGrid = (review: string | null = 'r-edit', plan = 'p1') =>
  render(
    <MemoryRouter initialEntries={[`/calendar/plan-grid?calendar=sm&month=2026-12&plan=${plan}${review !== null ? `&review=${review}` : ''}`]}>
      <Routes>
        <Route path="/calendar/plan-grid" element={<><PlanGridPage /><Where /></>} />
        <Route path="/calendar" element={<Where />} />
      </Routes>
    </MemoryRouter>
  );
const panel = () => screen.getByTestId('review-panel');
const where = () => screen.getByTestId('where').textContent || '';

beforeEach(() => {
  vi.clearAllMocks();
  reviews = [data()];
  postError = null;
  kind = 'monthly';
  (authContext.useAuth as any).mockReturnValue({ user: { _id: 'cm1', role: 'creative_lead', name: 'CM' }, hasPermission: () => true });
  Element.prototype.scrollIntoView = vi.fn();
  mockApi();
});

describe('Plan review mode (H3): banner and rows', () => {
  it('banner: plan code, items to decide, position, Back to Review Hub', async () => {
    openGrid();
    expect(await screen.findByRole('heading', { level: 1, name: 'Reviewing PLAN-2026-12-001 · 5 items to decide' })).toBeInTheDocument();
    expect(screen.getByTestId('review-position')).toHaveTextContent('2 of 5');
    const back = within(screen.getByTestId('review-banner')).getByRole('link', { name: /Back to Review Hub/ });
    expect(back).toHaveAttribute('href', '/feedback?tab=calendar_approvals');
    expect(apiFetch).toHaveBeenCalledWith('/api/calendar-plans/p1/review');
  });

  it('pending rows are highlighted with their badge; the selected row is marked and scrolled into view', async () => {
    openGrid('r-del');
    await screen.findByTestId('review-panel');
    const badge = (id: string) => within(screen.getByTestId(`review-row-${id}`)).queryByTestId('pending-badge')?.textContent;
    expect(badge('r-edit')).toBe('Edit waiting');
    expect(badge('r-del')).toBe('Delete waiting');
    expect(badge('r-n1')).toBe('New');
    expect(badge('r-plain')).toBeUndefined();
    expect(screen.getByTestId('review-row-r-plain')).toHaveAttribute('data-pending', '');
    expect(within(screen.getByTestId('review-row-r-plain')).getByText('Approved')).toBeInTheDocument();
    expect(within(screen.getByTestId('review-row-move')).getByTestId('pending-badge')).toHaveTextContent('Move waiting');
    expect(screen.getByTestId('review-row-r-del')).toHaveAttribute('aria-current', 'true');
    expect(screen.getByTestId('review-row-r-edit')).not.toHaveAttribute('aria-current');
    // The scroll runs in an effect after the rows are on screen, so it can follow the render.
    await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalled());
  });

  it('Prev / Next walk the items in order', async () => {
    openGrid('r-edit');
    await screen.findByTestId('review-panel');
    fireEvent.click(screen.getByRole('button', { name: 'Next item' }));
    await waitFor(() => expect(where()).toContain('review=r-del'));
    expect(screen.getByTestId('panel-title')).toHaveTextContent('Founder story');
    fireEvent.click(screen.getByRole('button', { name: 'Previous item' }));
    fireEvent.click(screen.getByRole('button', { name: 'Previous item' }));
    await waitFor(() => expect(where()).toContain('review=move'));
    expect(screen.getByRole('button', { name: 'Previous item' })).toBeDisabled();
    expect(screen.getByTestId('review-position')).toHaveTextContent('1 of 5');
  });

  it('clicking a row selects it; a row with nothing pending shows its details only', async () => {
    openGrid('r-edit');
    await screen.findByTestId('review-panel');
    fireEvent.click(screen.getByTestId('review-row-r-plain'));
    await waitFor(() => expect(where()).toContain('review=r-plain'));
    expect(within(panel()).getByText('Nothing is waiting on this row.')).toBeInTheDocument();
    expect(within(panel()).queryByRole('button', { name: /Approve/ })).not.toBeInTheDocument();
  });

  it('Open the plan grid leaves review mode (review= dropped)', async () => {
    openGrid('r-edit');
    await screen.findByTestId('review-panel');
    fireEvent.click(screen.getByRole('button', { name: /Open the plan grid/ }));
    await waitFor(() => expect(where()).not.toContain('review='));
    expect(where()).toContain('plan=p1');
  });
});

describe('Plan review mode (H3): the panel per kind', () => {
  it('edit: who, when, reason and the before → after list', async () => {
    openGrid('r-edit');
    const p = await screen.findByTestId('review-panel');
    expect(within(p).getByText('Edit request')).toBeInTheDocument();
    expect(within(p).getByTestId('panel-request')).toHaveTextContent(`Requested by Sara Menon · ${formatShortDateTime(AT)}`);
    expect(within(p).getByText('Reason: Reason for r-edit')).toBeInTheDocument();
    const table = within(p).getByTestId('edit-changes');
    const cells = within(table).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map((c) => c.textContent));
    expect(cells).toEqual([
      ['Publish date', '12 Dec 2026', '→ 14 Dec 2026'],
      ['Design owner', 'Asha', '→ Ravi'],
    ]);
  });

  it('delete: what will be removed, each step with its owner, deadline and state', async () => {
    openGrid('r-del');
    const impact = within(await screen.findByTestId('review-panel')).getByTestId('delete-impact');
    expect(impact).toHaveTextContent('Approving removes this post and its steps:');
    const steps = within(impact).getAllByRole('listitem').map((li) => li.textContent);
    expect(steps).toEqual(['Design · Asha · due 10 Dec 2026 · In progress', 'Posting · Sara · due 10 Dec 2026 · Locked']);
  });

  it('move: from calendar → to calendar', async () => {
    openGrid('move');
    const p = await screen.findByTestId('review-panel');
    expect(within(p).getByTestId('move-calendars')).toHaveTextContent('From SM Calendar→To Sales Calendar');
    expect(within(p).getByText('Reason: Reason for move')).toBeInTheDocument();
  });

  it('new rows: details, "Submitted for approval", the plan\'s new rows with Approve selected / Approve all / Request changes', async () => {
    openGrid('r-n1');
    const p = await screen.findByTestId('review-panel');
    expect(within(p).getByText('Submitted for approval')).toBeInTheDocument();
    expect(within(p).getByText('Brief for Festival greeting')).toBeInTheDocument();
    const box = within(p).getByTestId('new-rows-decision');
    expect(within(box).getByText('New rows waiting in this plan (2)')).toBeInTheDocument();
    const ticks = within(box).getAllByRole('checkbox') as HTMLInputElement[];
    expect(ticks.map((t) => t.checked)).toEqual([true, false]);
    expect(within(box).getByRole('button', { name: 'Approve selected (1)' })).toBeEnabled();
    expect(within(box).getByRole('button', { name: 'Approve all (2)' })).toBeEnabled();
  });

  it('row history opens on request', async () => {
    openGrid('r-edit');
    const p = await screen.findByTestId('review-panel');
    fireEvent.click(within(p).getByRole('button', { name: 'Row history' }));
    expect(await within(p).findByTestId('row-history')).toHaveTextContent('Edit requested · Sara Menon');
    expect(apiFetch).toHaveBeenCalledWith('/api/calendar-plans/p1/rows/r-edit/history');
  });
});

describe('Plan review mode (H3): deciding', () => {
  const after = (drop: string[]) => data({ items: ITEMS().filter((i) => !drop.includes(i.key)) });

  it('approve an edit: existing route with the version shown, success, the badge event, then the next item', async () => {
    reviews = [data(), after(['r-edit'])];
    const events = vi.fn();
    window.addEventListener(PLAN_REQUESTS_CHANGED, events);
    openGrid('r-edit');
    fireEvent.click(within(await screen.findByTestId('review-panel')).getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(where()).toContain('review=r-del'));
    expect(posts()).toEqual([['/api/calendar-plans/p1/rows/r-edit/edit-request/decision', { action: 'approve', requestVersion: 2 }]]);
    expect(screen.getByTestId('review-notice')).toHaveTextContent('Edit approved.');
    expect(events).toHaveBeenCalled();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('4 items to decide');
    window.removeEventListener(PLAN_REQUESTS_CHANGED, events);
  });

  it('request changes needs a comment; then it is sent with it', async () => {
    reviews = [data(), after(['move'])];
    openGrid('move');
    const p = await screen.findByTestId('review-panel');
    fireEvent.click(within(p).getByRole('button', { name: 'Request changes' }));
    expect(within(p).getByRole('alert')).toHaveTextContent('Write what should change.');
    expect(posts()).toEqual([]);
    fireEvent.change(within(p).getByLabelText(/Comment/), { target: { value: 'Keep it on SM' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Request changes' }));
    await waitFor(() => expect(posts()).toEqual([['/api/calendar-plans/p1/move-request/decision', { action: 'request_changes', requestVersion: 1, comment: 'Keep it on SM' }]]));
    await waitFor(() => expect(where()).toContain('review=r-edit'));
    expect(screen.getByTestId('review-notice')).toHaveTextContent('Changes requested.');
  });

  it('new rows: approve selected, approve all, and request changes with a comment per ticked row', async () => {
    reviews = [data()];
    openGrid('r-n1');
    let box = within(await screen.findByTestId('new-rows-decision'));
    fireEvent.click(box.getByRole('button', { name: 'Approve selected (1)' }));
    await waitFor(() => expect(posts()[0]).toEqual(['/api/calendar-plans/p1/review', { action: 'approve_selected', approvedRowIds: ['r-n1'], selectedRowIds: ['r-n1'] }]));
    box = within(await screen.findByTestId('new-rows-decision'));
    await waitFor(() => expect(box.getByRole('button', { name: /Approve all/ })).toBeEnabled());
    fireEvent.click(box.getByRole('button', { name: 'Approve all (2)' }));
    await waitFor(() => expect(posts()[1]).toEqual(['/api/calendar-plans/p1/review', { action: 'approve_selected', approvedRowIds: ['r-n1', 'r-n2'], selectedRowIds: ['r-n1', 'r-n2'] }]));
  });

  it('new rows: send back needs what should change for each ticked row', async () => {
    reviews = [data(), after(['r-n1', 'r-n2'])];
    openGrid('r-n1');
    const box = within(await screen.findByTestId('new-rows-decision'));
    fireEvent.click(box.getAllByRole('checkbox')[1]);
    fireEvent.change(box.getByLabelText('What should change in Festival greeting'), { target: { value: 'Use the new logo' } });
    fireEvent.click(box.getByRole('button', { name: 'Request changes' }));
    expect(box.getByRole('alert')).toHaveTextContent('Write what should change for each ticked row.');
    expect(posts()).toEqual([]);
    fireEvent.change(box.getByLabelText('What should change in Alumni carousel'), { target: { value: 'Add the date' } });
    fireEvent.click(box.getByRole('button', { name: 'Request changes' }));
    await waitFor(() =>
      expect(posts()).toEqual([['/api/calendar-plans/p1/review', { action: 'request_changes', changes: [{ rowId: 'r-n1', comment: 'Use the new logo' }, { rowId: 'r-n2', comment: 'Add the date' }] }]])
    );
    expect(await screen.findByTestId('review-notice')).toHaveTextContent('Sent back 2 rows.');
  });

  it('the last item: "All done" and Back to Review Hub', async () => {
    reviews = [data({ items: [ITEMS()[2]] }), data({ items: [] })];
    openGrid('r-del');
    fireEvent.click(within(await screen.findByTestId('review-panel')).getByRole('button', { name: 'Approve' }));
    const done = await screen.findByTestId('all-done');
    expect(done).toHaveTextContent('All done');
    expect(within(done).getByRole('link', { name: 'Back to Review Hub' })).toHaveAttribute('href', '/feedback?tab=calendar_approvals');
    expect(screen.queryByTestId('review-panel')).not.toBeInTheDocument();
    expect(screen.getByTestId('review-notice')).toHaveTextContent('Delete approved.');
  });

  it('409 EDIT_REQUEST_CHANGED: the item is reloaded with "review it again", and stays selected', async () => {
    postError = new ApiError('This request was updated after you opened it. Review it again.', 'EDIT_REQUEST_CHANGED', 409);
    openGrid('r-edit');
    await screen.findByTestId('review-panel');
    const loads = reviewLoads();
    fireEvent.click(within(panel()).getByRole('button', { name: 'Approve' }));
    expect(await screen.findByTestId('review-notice')).toHaveTextContent('This request was updated, review it again.');
    expect(reviewLoads()).toBe(loads + 1);
    expect(where()).toContain('review=r-edit');
  });

  it('another error is shown and nothing moves on', async () => {
    postError = new ApiError('Only this calendar\'s approver decides edit requests.', 'FORBIDDEN_APPROVAL', 403);
    openGrid('r-edit');
    fireEvent.click(within(await screen.findByTestId('review-panel')).getByRole('button', { name: 'Approve' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Only this calendar's approver decides edit requests.");
    expect(where()).toContain('review=r-edit');
  });
});

describe('Plan review mode (H3): who decides', () => {
  it('read-only: no buttons, no "only" line, items "waiting"', async () => {
    reviews = [data({ viewer: { readOnly: true, deciderRole: 'Creative Manager', canDecideAny: false }, items: ITEMS().map((i) => ({ ...i, canDecide: false, blockedReason: null })) })];
    openGrid('r-edit');
    const p = await screen.findByTestId('review-panel');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Reviewing PLAN-2026-12-001 · 5 items waiting');
    expect(within(p).queryByRole('button', { name: /Approve|Request changes/ })).not.toBeInTheDocument();
    expect(within(p).queryByTestId('blocked-reason')).not.toBeInTheDocument();
    expect(within(p).getByTestId('edit-changes')).toBeInTheDocument();
  });

  it('not the approver (or own request): no buttons and "Only <role> can decide this"', async () => {
    reviews = [data({ viewer: { readOnly: false, deciderRole: 'Creative Manager', canDecideAny: false }, items: ITEMS().map((i) => ({ ...i, canDecide: false, blockedReason: 'Only the Creative Manager can decide this.' })) })];
    openGrid('r-n1');
    const p = await screen.findByTestId('review-panel');
    expect(within(p).getByTestId('blocked-reason')).toHaveTextContent('Only the Creative Manager can decide this.');
    expect(within(p).queryByRole('button', { name: /Approve|Request changes/ })).not.toBeInTheDocument();
    expect(within(p).queryByTestId('new-rows-decision')).not.toBeInTheDocument();
  });

  it('only decidable items are in the approver\'s queue', async () => {
    reviews = [data({ items: ITEMS().map((i) => (i.key === 'r-edit' ? { ...i, canDecide: false, blockedReason: 'You made this request, so only another Creative Manager can decide it.' } : i)) })];
    openGrid('r-del');
    await screen.findByTestId('review-panel');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('4 items to decide');
    fireEvent.click(screen.getByRole('button', { name: 'Previous item' }));
    await waitFor(() => expect(where()).toContain('review=move'));
  });
});

describe('Plan review mode (H3): links', () => {
  it('a notice link without an item opens the first item to decide', async () => {
    openGrid('');
    await waitFor(() => expect(where()).toContain('review=move'));
    expect(await screen.findByTestId('panel-title')).toHaveTextContent('December plan');
  });

  it('a grid link to an individual plan goes to its Plans tab view, review kept', async () => {
    kind = 'individual';
    openGrid('r-n1', 'p2');
    await waitFor(() => expect(where()).toBe('/calendar?tab=plans&planId=p2&review=r-n1'));
  });

  it('the Plans tab: ?planId=&review= opens the same review mode on that row', async () => {
    (authContext.useAuth as any).mockReturnValue({ user: { _id: 'cm1', role: 'creative_lead', name: 'CM' }, hasPermission: () => true });
    reviews = [data({ plan: { ...data().plan, id: 'p2', kind: 'individual', link: '/calendar?tab=plans&planId=p2' } })];
    render(
      <MemoryRouter initialEntries={['/calendar?tab=plans&planId=p2&review=r-n1']}>
        <PlansTab selectedCalendar="all" />
        <Where />
      </MemoryRouter>
    );
    expect(await screen.findByTestId('review-banner')).toHaveTextContent('Reviewing PLAN-2026-12-001');
    expect(apiFetch).toHaveBeenCalledWith('/api/calendar-plans/p2/review');
    expect(screen.getByTestId('panel-title')).toHaveTextContent('Festival greeting');
    fireEvent.click(screen.getByRole('button', { name: /Open the plan view/ }));
    await waitFor(() => expect(where()).toBe('/calendar?tab=plans&planId=p2'));
  });
});

describe('Plan review mode (H3): 360px', () => {
  it('the panel is a bottom sheet on a phone (fixed, scrolls inside, no sideways overflow), a side panel from lg', async () => {
    openGrid('r-edit');
    const p = await screen.findByTestId('review-panel');
    for (const c of ['fixed', 'inset-x-0', 'bottom-0', 'max-h-[75vh]', 'overflow-y-auto', 'lg:sticky', 'lg:block']) expect(p.className).toContain(c);
    expect(screen.getByTestId('plan-review-mode').className).toContain('min-w-0');
    // Every control in the banner and panel is at least 44px tall (h-11).
    for (const b of [...within(screen.getByTestId('review-banner')).getAllByRole('button'), ...within(p).getAllByRole('button')]) expect(b.className).toMatch(/\bh-11\b|\bmin-h-11\b/);
    fireEvent.click(within(p).getByRole('button', { name: 'Close the panel' }));
    expect(panel().className).toMatch(/(^|\s)hidden(\s|$)/);
    fireEvent.click(screen.getByTestId('review-row-r-del'));
    await waitFor(() => expect(panel().className).toMatch(/(^|\s)fixed(\s|$)/));
  });
});
