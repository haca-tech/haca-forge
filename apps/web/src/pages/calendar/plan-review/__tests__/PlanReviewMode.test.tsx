import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { formatShortDateTime } from '@mmp/shared';
import { PlanGridPage } from '../../PlanGridPage';
import { PlansTab } from '../../PlansTab';
import { briefLinkOf, linkKindOf, rowChecks, rowTitle } from '../PlanReviewMode';
import type { PlanReviewData, ReviewItem, ReviewRow } from '../PlanReviewMode';
import { PLAN_REQUESTS_CHANGED } from '../../../../lib/planRequests';
import * as authContext from '../../../../context/AuthContext';
import * as apiModule from '../../../../lib/api';

// H3 plan review mode, reworked in Phase PR (plan approval screen): monthly plans in the plan grid,
// individual plans in the Plans tab. Made-up links only.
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
const DOC = 'https://docs.google.com/document/d/made-up-brief-id/edit';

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
  plan: { id: 'p1', code: 'PLAN-2026-12-001', title: 'December plan', kind: 'monthly', calendar: 'sm', calendarName: 'SM Calendar', month: '2026-12', status: 'Submitted', requester: 'Sara Menon', submittedAt: AT, link: '/calendar/plan-grid?calendar=sm&month=2026-12&plan=p1' },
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
const panel = () => screen.getByTestId('decision-panel');
const selected = () => screen.getByTestId('selected-row');
const where = () => screen.getByTestId('where').textContent || '';
/** A phone-width viewport for useIsDesktop (jsdom has no matchMedia: desktop by default). */
const asPhone = () => {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() })) as any;
};

beforeEach(() => {
  vi.clearAllMocks();
  reviews = [data()];
  postError = null;
  kind = 'monthly';
  (authContext.useAuth as any).mockReturnValue({ user: { _id: 'cm1', role: 'creative_lead', name: 'CM' }, hasPermission: () => true });
  Element.prototype.scrollIntoView = vi.fn();
  mockApi();
});
afterEach(() => {
  delete (window as any).matchMedia;
});

describe('Plan approval (PR): top bar and header', () => {
  it('header: plan name, kind, calendar, rows to decide; code · requester · submitted time', async () => {
    openGrid();
    expect(await screen.findByRole('heading', { level: 1, name: 'December plan' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 }).className).toContain('text-[28px]');
    const chips = within(screen.getByTestId('review-chips'));
    expect(chips.getByText('Monthly plan')).toBeInTheDocument();
    expect(chips.getByText('SM Calendar')).toBeInTheDocument();
    // The move is the plan's, not a row's: 4 rows to decide.
    expect(chips.getByTestId('rows-to-decide')).toHaveTextContent('4 rows to decide');
    expect(chips.getByTestId('rows-to-decide').className).toContain('bg-amber-50');
    expect(screen.getByTestId('review-subline')).toHaveTextContent(`PLAN-2026-12-001 · Requested by Sara Menon · ${formatShortDateTime(AT)}`);
    expect(apiFetch).toHaveBeenCalledWith('/api/calendar-plans/p1/review');
  });

  it('top bar: Back to Review Hub, "Plan approvals", position, Open the full plan', async () => {
    openGrid();
    const bar = within(await screen.findByTestId('review-topbar'));
    expect(bar.getByRole('link', { name: 'Back to Review Hub' })).toHaveAttribute('href', '/feedback?tab=calendar_approvals');
    expect(bar.getByText('Plan approvals')).toBeInTheDocument();
    expect(bar.getByTestId('review-position')).toHaveTextContent('2 of 5');
    expect(bar.getByRole('button', { name: 'Open the full plan' })).toHaveAttribute('title', 'Open the plan grid');
  });

  it('a plan with no submit time yet: no time in the line; an individual plan says so', async () => {
    reviews = [data({ plan: { ...data().plan, kind: 'individual', submittedAt: null, requester: null } })];
    openGrid();
    expect(await screen.findByTestId('review-subline')).toHaveTextContent(/^PLAN-2026-12-001$/);
    expect(within(screen.getByTestId('review-chips')).getByText('Individual plan')).toBeInTheDocument();
  });

  it('Prev / Next walk the items in order', async () => {
    openGrid('r-edit');
    await screen.findByTestId('decision-panel');
    fireEvent.click(screen.getByRole('button', { name: 'Next item' }));
    await waitFor(() => expect(where()).toContain('review=r-del'));
    expect(screen.getByTestId('panel-title')).toHaveTextContent('Founder story');
    fireEvent.click(screen.getByRole('button', { name: 'Previous item' }));
    fireEvent.click(screen.getByRole('button', { name: 'Previous item' }));
    await waitFor(() => expect(where()).toContain('review=move'));
    expect(screen.getByRole('button', { name: 'Previous item' })).toBeDisabled();
    expect(screen.getByTestId('review-position')).toHaveTextContent('1 of 5');
  });

  it('Open the full plan leaves review mode (review= dropped)', async () => {
    openGrid('r-edit');
    await screen.findByTestId('decision-panel');
    fireEvent.click(screen.getByRole('button', { name: 'Open the full plan' }));
    await waitFor(() => expect(where()).not.toContain('review='));
    expect(where()).toContain('plan=p1');
  });
});

describe('Plan approval (PR): rows in this plan', () => {
  it('a table with the counts; pending rows carry their badge; the selected row is highlighted and scrolled into view', async () => {
    openGrid('r-del');
    await screen.findByTestId('decision-panel');
    expect(screen.getByTestId('rows-count')).toHaveTextContent('2 new · 3 approved · 0 sent back');
    const heads = within(screen.getByTestId('rows-card')).getAllByRole('columnheader').map((h) => h.textContent);
    expect(heads).toEqual(['Select', 'Posting', 'Deliverable', 'Type', 'Workflow', 'Status']);
    const badge = (id: string) => within(screen.getByTestId(`review-row-${id}`)).queryByTestId('pending-badge')?.textContent;
    expect(badge('r-edit')).toBe('Edit waiting');
    expect(badge('r-del')).toBe('Delete waiting');
    expect(badge('r-n1')).toBe('New');
    expect(badge('r-plain')).toBeUndefined();
    expect(within(screen.getByTestId('review-row-r-plain')).getByText('Approved')).toBeInTheDocument();
    expect(within(screen.getByTestId('review-row-r-plain')).getByText('With content')).toBeInTheDocument();
    expect(within(screen.getByTestId('review-row-move')).getByTestId('pending-badge')).toHaveTextContent('Move waiting');
    expect(screen.getByTestId('review-row-r-del')).toHaveAttribute('aria-current', 'true');
    expect(screen.getByTestId('review-row-r-del').className).toContain('bg-amber-50');
    expect(screen.getByTestId('review-row-r-edit')).not.toHaveAttribute('aria-current');
    await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalled());
  });

  it('only new rows the viewer can decide have a checkbox', async () => {
    openGrid('r-n1');
    await screen.findByTestId('decision-panel');
    for (const id of ['r-n1', 'r-n2']) expect(within(screen.getByTestId(`review-row-${id}`)).getByRole('checkbox')).toBeInTheDocument();
    for (const id of ['r-edit', 'r-del', 'r-plain']) expect(within(screen.getByTestId(`review-row-${id}`)).queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('a topic that is a link: the title falls back to "<Type> · <posting date>", the link shows as a brief chip', async () => {
    reviews = [data({ rows: [...ROWS().slice(0, 2), row('r-n1', DOC, { rowStatus: 'submitted', brief: '' }), ...ROWS().slice(3)] })];
    openGrid('r-n1');
    await screen.findByTestId('decision-panel');
    const r = within(screen.getByTestId('review-row-r-n1'));
    expect(r.getByTestId('row-title')).toHaveTextContent('Static Post · 12 Dec 2026');
    expect(r.getByTestId('brief-chip')).toHaveTextContent('Google Doc brief');
    expect(screen.getByTestId('panel-title')).toHaveTextContent('Static Post · 12 Dec 2026');
    // No title anywhere is the raw link.
    for (const t of screen.getAllByTestId('row-title')) expect(t.textContent).not.toMatch(/^https?:/);
    expect(screen.getByRole('checkbox', { name: 'Select Static Post · 12 Dec 2026' })).toBeChecked();
  });

  it('helpers: title fallback, link kind and checks', () => {
    expect(rowTitle({ topic: '', type: 'Reel', postingDate: '2026-12-12' })).toBe('Reel · 12 Dec 2026');
    expect(rowTitle({ topic: 'www.example.com/brief', type: 'Reel', postingDate: '2026-12-12' })).toBe('Reel · 12 Dec 2026');
    expect(rowTitle({ topic: 'Library tour', type: 'Reel', postingDate: '2026-12-12' })).toBe('Library tour');
    expect(briefLinkOf({ topic: 'Tour', brief: 'See https://drive.google.com/file/d/made-up/view for shots' })).toBe('https://drive.google.com/file/d/made-up/view');
    expect(briefLinkOf({ topic: 'Tour', brief: 'No link' })).toBeNull();
    expect(linkKindOf('https://drive.google.com/x').kind).toBe('Drive');
    expect(linkKindOf('https://docs.google.com/spreadsheets/d/x').kind).toBe('Google Sheet');
    expect(linkKindOf('https://example.com/x')).toEqual({ kind: 'Link', domain: 'example.com' });
    expect(rowChecks({ postingDate: '2026-12-12', steps: [step('Design', 's', 'Asha', '2026-12-12'), step('Post', 's', '', '2026-12-12')] as any })).toEqual([
      'Design and posting are both due on 12 Dec 2026, the posting date.',
      'Posting has no owner yet.',
    ]);
    expect(rowChecks({ postingDate: '2026-12-12', steps: [step('Design', 's'), step('Post', 's', 'Sara', '2026-12-12')] as any })).toEqual([]);
  });
});

describe('Plan approval (PR): selected row', () => {
  it('clicking a row selects it: details in four columns, the brief, steps with owner, due date and "starts after"', async () => {
    openGrid('r-edit');
    await screen.findByTestId('decision-panel');
    fireEvent.click(screen.getByTestId('review-row-r-plain'));
    await waitFor(() => expect(where()).toContain('review=r-plain'));
    expect(screen.getByTestId('panel-title')).toHaveTextContent('Library tour');
    const facts = within(selected()).getByTestId('row-facts');
    expect(facts.className).toContain('lg:grid-cols-4');
    expect(facts).toHaveTextContent('Posting date20 Dec 2026TypeStatic PostWorkflowWith contentCalendarSM Calendar');
    expect(within(selected()).getByTestId('brief-text')).toHaveTextContent('Brief for Library tour');
    const steps = within(within(selected()).getByTestId('row-steps')).getAllByRole('listitem').map((li) => li.textContent);
    expect(steps).toEqual(['1DesignAshaDue 10 Dec 2026', '2PostingSaraDue 12 Dec 2026starts after Design']);
    expect(within(panel()).getByText('Nothing is waiting on this row.')).toBeInTheDocument();
  });

  it('the info line shows only when a check applies', async () => {
    reviews = [data({ rows: [row('r-edit', 'Course teaser', { steps: [step('Design', 's', 'Asha', '2026-12-12'), step('Post', 's', 'Sara', '2026-12-12')] } as any), ...ROWS().slice(1)] })];
    openGrid('r-edit');
    expect(await screen.findByTestId('row-check')).toHaveTextContent('Design and posting are both due on 12 Dec 2026, the posting date.');
    fireEvent.click(screen.getByTestId('review-row-r-plain'));
    await waitFor(() => expect(screen.getByTestId('panel-title')).toHaveTextContent('Library tour'));
    expect(screen.queryByTestId('row-check')).not.toBeInTheDocument();
  });

  it('a brief link: a card with kind · domain, Open in a new tab (noopener) and Copy link', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    reviews = [data({ rows: [row('r-edit', 'Course teaser', { brief: `Script and captions: ${DOC}` }), ...ROWS().slice(1)] })];
    openGrid('r-edit');
    const card = within(await screen.findByTestId('brief-link-card'));
    expect(card.getByText('Google Doc · docs.google.com')).toBeInTheDocument();
    // The link is not repeated in the brief text.
    expect(screen.getByTestId('brief-text')).toHaveTextContent(/^Script and captions:$/);
    const open = card.getByRole('link', { name: 'Open' });
    expect(open).toHaveAttribute('href', DOC);
    expect(open).toHaveAttribute('target', '_blank');
    expect(open.getAttribute('rel')).toContain('noopener');
    fireEvent.click(card.getByRole('button', { name: 'Copy link' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(DOC));
    expect(await card.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
    expect(screen.getByTestId('review-row-r-edit').querySelector('[data-testid="brief-chip"]')).toHaveTextContent('Google Doc brief');
  });

  it('row history opens on request, under the selected row', async () => {
    openGrid('r-edit');
    await screen.findByTestId('selected-row');
    fireEvent.click(within(selected()).getByRole('button', { name: 'Row history' }));
    expect(await within(selected()).findByTestId('row-history')).toHaveTextContent('Edit requested · Sara Menon');
    expect(apiFetch).toHaveBeenCalledWith('/api/calendar-plans/p1/rows/r-edit/history');
  });
});

describe('Plan approval (PR): the decision column per kind', () => {
  it('edit: who, when, reason and the before → after list', async () => {
    openGrid('r-edit');
    const p = await screen.findByTestId('decision-panel');
    expect(within(p).getByRole('heading', { name: 'Your decision' })).toBeInTheDocument();
    expect(within(p).getByText('Edit request')).toBeInTheDocument();
    expect(within(p).getByTestId('panel-request')).toHaveTextContent(`Requested by Sara Menon · ${formatShortDateTime(AT)}`);
    expect(within(p).getByText('Reason: Reason for r-edit')).toBeInTheDocument();
    const table = within(p).getByTestId('edit-changes');
    const cells = within(table).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('cell').map((c) => c.textContent));
    expect(cells).toEqual([
      ['Publish date', '12 Dec 2026', '→ 14 Dec 2026'],
      ['Design owner', 'Asha', '→ Ravi'],
    ]);
    expect(within(p).getByRole('button', { name: 'Approve edit' })).toBeEnabled();
    expect(within(p).getByLabelText('Note · required to request changes')).toBeInTheDocument();
  });

  it('delete: what will be removed, each step with its owner, deadline and state', async () => {
    openGrid('r-del');
    const impact = within(await screen.findByTestId('decision-panel')).getByTestId('delete-impact');
    expect(impact).toHaveTextContent('Approving removes this post and its steps:');
    expect(within(impact).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Design · Asha · due 10 Dec 2026 · In progress', 'Posting · Sara · due 10 Dec 2026 · Locked']);
  });

  it('move: "Move this plan" above the table; from calendar → to calendar in the decision column', async () => {
    openGrid('move');
    const p = await screen.findByTestId('decision-panel');
    expect(within(p).getByTestId('move-calendars')).toHaveTextContent('From SM Calendar→To Sales Calendar');
    expect(within(p).getByText('Reason: Reason for move')).toBeInTheDocument();
    expect(screen.getByTestId('review-row-move')).toHaveTextContent('Move this plan: SM Calendar → Sales Calendar');
    expect(screen.queryByTestId('selected-row')).not.toBeInTheDocument();
  });

  it('new rows: "N rows selected", the shared note with its helper, Request changes / Approve rows, and a separate Approve all', async () => {
    openGrid('r-n1');
    const p = within(await screen.findByTestId('decision-panel'));
    expect(p.getByTestId('selected-count')).toHaveTextContent('1 row selected');
    expect(p.getByLabelText('Note · required to request changes')).toHaveAccessibleDescription('Applies to all selected rows. For different notes, select one row at a time.');
    expect(p.getByRole('button', { name: 'Approve 1 row' })).toBeEnabled();
    expect(p.getByRole('button', { name: 'Request changes' })).toBeEnabled();
    const all = within(p.getByTestId('approve-all'));
    expect(all.getByRole('button', { name: 'Approve all 2 new rows' })).toBeEnabled();
    expect(all.getByText('Approving locks the rows and creates their steps for each owner.')).toBeInTheDocument();
    // Checkboxes drive the count.
    fireEvent.click(within(screen.getByTestId('review-row-r-n2')).getByRole('checkbox'));
    expect(p.getByTestId('selected-count')).toHaveTextContent('2 rows selected');
    expect(p.getByRole('button', { name: 'Approve 2 rows' })).toBeEnabled();
    fireEvent.click(within(screen.getByTestId('review-row-r-n1')).getByRole('checkbox'));
    fireEvent.click(within(screen.getByTestId('review-row-r-n2')).getByRole('checkbox'));
    expect(p.getByTestId('selected-count')).toHaveTextContent('0 rows selected');
    expect(p.getByRole('button', { name: 'Approve 0 rows' })).toBeDisabled();
    expect(p.getByRole('button', { name: 'Request changes' })).toBeDisabled();
    // Ticking a box does not change the selected row.
    expect(where()).toContain('review=r-n1');
  });

  it('ticking a new row while an edit is open opens that row, ticked', async () => {
    openGrid('r-edit');
    await screen.findByTestId('decision-panel');
    fireEvent.click(within(screen.getByTestId('review-row-r-n2')).getByRole('checkbox'));
    await waitFor(() => expect(where()).toContain('review=r-n2'));
    await waitFor(() => expect(within(panel()).getByTestId('selected-count')).toHaveTextContent('1 row selected'));
    expect(within(screen.getByTestId('review-row-r-n2')).getByRole('checkbox')).toBeChecked();
  });
});

describe('Plan approval (PR): deciding (contract: same routes, same payloads)', () => {
  const after = (drop: string[]) => data({ items: ITEMS().filter((i) => !drop.includes(i.key)) });

  it('approve an edit: existing route with the version shown, success, the badge event, then the next item', async () => {
    reviews = [data(), after(['r-edit'])];
    const events = vi.fn();
    window.addEventListener(PLAN_REQUESTS_CHANGED, events);
    openGrid('r-edit');
    fireEvent.click(within(await screen.findByTestId('decision-panel')).getByRole('button', { name: 'Approve edit' }));
    await waitFor(() => expect(where()).toContain('review=r-del'));
    expect(posts()).toEqual([['/api/calendar-plans/p1/rows/r-edit/edit-request/decision', { action: 'approve', requestVersion: 2 }]]);
    expect(screen.getByTestId('review-notice')).toHaveTextContent('Edit approved.');
    expect(events).toHaveBeenCalled();
    expect(screen.getByTestId('rows-to-decide')).toHaveTextContent('3 rows to decide');
    window.removeEventListener(PLAN_REQUESTS_CHANGED, events);
  });

  it('request changes on an edit: the note is the comment, with the version', async () => {
    reviews = [data(), after(['r-edit'])];
    openGrid('r-edit');
    const p = within(await screen.findByTestId('decision-panel'));
    fireEvent.change(p.getByLabelText('Note · required to request changes'), { target: { value: 'Keep the 12th' } });
    fireEvent.click(p.getByRole('button', { name: 'Request changes' }));
    await waitFor(() => expect(posts()).toEqual([['/api/calendar-plans/p1/rows/r-edit/edit-request/decision', { action: 'request_changes', requestVersion: 2, comment: 'Keep the 12th' }]]));
    await waitFor(() => expect(screen.getByTestId('review-notice')).toHaveTextContent('Changes requested.'));
  });

  it('request changes on a move needs a note; then it is sent with it', async () => {
    reviews = [data(), after(['move'])];
    openGrid('move');
    const p = await screen.findByTestId('decision-panel');
    fireEvent.click(within(p).getByRole('button', { name: 'Request changes' }));
    expect(within(p).getByRole('alert')).toHaveTextContent('Write what should change.');
    expect(posts()).toEqual([]);
    fireEvent.change(within(p).getByLabelText('Note · required to request changes'), { target: { value: 'Keep it on SM' } });
    fireEvent.click(within(p).getByRole('button', { name: 'Request changes' }));
    await waitFor(() => expect(posts()).toEqual([['/api/calendar-plans/p1/move-request/decision', { action: 'request_changes', requestVersion: 1, comment: 'Keep it on SM' }]]));
    await waitFor(() => expect(where()).toContain('review=r-edit'));
    expect(screen.getByTestId('review-notice')).toHaveTextContent('Changes requested.');
  });

  it('approve a move: the move-request route with its version', async () => {
    reviews = [data(), after(['move'])];
    openGrid('move');
    fireEvent.click(within(await screen.findByTestId('decision-panel')).getByRole('button', { name: 'Approve move' }));
    await waitFor(() => expect(posts()).toEqual([['/api/calendar-plans/p1/move-request/decision', { action: 'approve', requestVersion: 1 }]]));
    await waitFor(() => expect(screen.getByTestId('review-notice')).toHaveTextContent('Move approved.'));
  });

  it('new rows: approve the ticked rows, then approve all', async () => {
    reviews = [data()];
    openGrid('r-n1');
    let p = within(await screen.findByTestId('decision-panel'));
    fireEvent.click(p.getByRole('button', { name: 'Approve 1 row' }));
    await waitFor(() => expect(posts()[0]).toEqual(['/api/calendar-plans/p1/review', { action: 'approve_selected', approvedRowIds: ['r-n1'], selectedRowIds: ['r-n1'] }]));
    expect(await screen.findByTestId('review-notice')).toHaveTextContent('Approved 1 row.');
    p = within(await screen.findByTestId('decision-panel'));
    await waitFor(() => expect(p.getByRole('button', { name: 'Approve all 2 new rows' })).toBeEnabled());
    fireEvent.click(p.getByRole('button', { name: 'Approve all 2 new rows' }));
    await waitFor(() => expect(posts()[1]).toEqual(['/api/calendar-plans/p1/review', { action: 'approve_selected', approvedRowIds: ['r-n1', 'r-n2'], selectedRowIds: ['r-n1', 'r-n2'] }]));
  });

  it('new rows: send back needs the note; the one note goes with every ticked row', async () => {
    reviews = [data(), after(['r-n1', 'r-n2'])];
    openGrid('r-n1');
    const p = within(await screen.findByTestId('decision-panel'));
    fireEvent.click(within(screen.getByTestId('review-row-r-n2')).getByRole('checkbox'));
    fireEvent.click(p.getByRole('button', { name: 'Request changes' }));
    expect(p.getByRole('alert')).toHaveTextContent('Write what should change.');
    expect(posts()).toEqual([]);
    fireEvent.change(p.getByLabelText('Note · required to request changes'), { target: { value: '  Use the new logo  ' } });
    fireEvent.click(p.getByRole('button', { name: 'Request changes' }));
    await waitFor(() =>
      expect(posts()).toEqual([['/api/calendar-plans/p1/review', { action: 'request_changes', changes: [{ rowId: 'r-n1', comment: 'Use the new logo' }, { rowId: 'r-n2', comment: 'Use the new logo' }] }]])
    );
    expect(await screen.findByTestId('review-notice')).toHaveTextContent('Sent back 2 rows.');
  });

  it('the last item: "All done" and Back to Review Hub; no decision column', async () => {
    reviews = [data({ items: [ITEMS()[2]] }), data({ items: [] })];
    openGrid('r-del');
    fireEvent.click(within(await screen.findByTestId('decision-panel')).getByRole('button', { name: 'Approve delete' }));
    const done = await screen.findByTestId('all-done');
    expect(done).toHaveTextContent('All done');
    expect(within(done).getByRole('link', { name: 'Back to Review Hub' })).toHaveAttribute('href', '/feedback?tab=calendar_approvals');
    expect(screen.queryByTestId('decision-panel')).not.toBeInTheDocument();
    expect(screen.getByTestId('review-notice')).toHaveTextContent('Delete approved.');
    expect(posts()).toEqual([['/api/calendar-plans/p1/rows/r-del/edit-request/decision', { action: 'approve', requestVersion: 1 }]]);
  });

  it('409 EDIT_REQUEST_CHANGED: the item is reloaded with "review it again", and stays selected', async () => {
    postError = new ApiError('This request was updated after you opened it. Review it again.', 'EDIT_REQUEST_CHANGED', 409);
    openGrid('r-edit');
    await screen.findByTestId('decision-panel');
    const loads = reviewLoads();
    fireEvent.click(within(panel()).getByRole('button', { name: 'Approve edit' }));
    expect(await screen.findByTestId('review-notice')).toHaveTextContent('This request was updated, review it again.');
    expect(reviewLoads()).toBe(loads + 1);
    expect(where()).toContain('review=r-edit');
  });

  it('another error is shown and nothing moves on', async () => {
    postError = new ApiError('Only this calendar\'s approver decides edit requests.', 'FORBIDDEN_APPROVAL', 403);
    openGrid('r-edit');
    fireEvent.click(within(await screen.findByTestId('decision-panel')).getByRole('button', { name: 'Approve edit' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Only this calendar's approver decides edit requests.");
    expect(where()).toContain('review=r-edit');
  });
});

describe('Plan approval (PR): who decides', () => {
  it('read-only: no decision column; the request stays readable; rows "waiting"', async () => {
    reviews = [data({ viewer: { readOnly: true, deciderRole: 'Creative Manager', canDecideAny: false }, items: ITEMS().map((i) => ({ ...i, canDecide: false, blockedReason: null })) })];
    openGrid('r-edit');
    const card = await screen.findByTestId('request-card');
    expect(screen.queryByTestId('decision-panel')).not.toBeInTheDocument();
    expect(screen.getByTestId('rows-to-decide')).toHaveTextContent('4 rows waiting');
    expect(screen.queryByRole('button', { name: /Approve|Request changes/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(within(card).getByTestId('edit-changes')).toBeInTheDocument();
    expect(screen.getByTestId('selected-row')).toBeInTheDocument();
  });

  it('not the approver (or own request): no buttons and "Only <role> can decide this"', async () => {
    reviews = [data({ viewer: { readOnly: false, deciderRole: 'Creative Manager', canDecideAny: false }, items: ITEMS().map((i) => ({ ...i, canDecide: false, blockedReason: 'Only the Creative Manager can decide this.' })) })];
    openGrid('r-n1');
    const p = await screen.findByTestId('decision-panel');
    expect(within(p).getByTestId('blocked-reason')).toHaveTextContent('Only the Creative Manager can decide this.');
    expect(screen.queryByRole('button', { name: /Approve|Request changes/ })).not.toBeInTheDocument();
    expect(within(p).queryByLabelText(/Note/)).not.toBeInTheDocument();
  });

  it('only decidable items are in the approver\'s queue', async () => {
    reviews = [data({ items: ITEMS().map((i) => (i.key === 'r-edit' ? { ...i, canDecide: false, blockedReason: 'You made this request, so only another Creative Manager can decide it.' } : i)) })];
    openGrid('r-del');
    await screen.findByTestId('decision-panel');
    expect(screen.getByTestId('rows-to-decide')).toHaveTextContent('3 rows to decide');
    expect(screen.getByTestId('review-position')).toHaveTextContent('2 of 4');
    fireEvent.click(screen.getByRole('button', { name: 'Previous item' }));
    await waitFor(() => expect(where()).toContain('review=move'));
  });
});

describe('Plan approval (PR): links', () => {
  it('a notice link without an item opens the first item to decide', async () => {
    openGrid('');
    await waitFor(() => expect(where()).toContain('review=move'));
    expect(await screen.findByTestId('move-calendars')).toHaveTextContent('From SM Calendar');
  });

  it('a grid link to an individual plan goes to its Plans tab view, review kept', async () => {
    kind = 'individual';
    openGrid('r-n1', 'p2');
    await waitFor(() => expect(where()).toBe('/calendar?tab=plans&planId=p2&review=r-n1'));
  });

  it('the Plans tab: ?planId=&review= opens the same screen on that row', async () => {
    reviews = [data({ plan: { ...data().plan, id: 'p2', kind: 'individual', link: '/calendar?tab=plans&planId=p2' }, items: [ITEMS()[3]], rows: [ROWS()[2]] })];
    render(
      <MemoryRouter initialEntries={['/calendar?tab=plans&planId=p2&review=r-n1']}>
        <PlansTab selectedCalendar="all" />
        <Where />
      </MemoryRouter>
    );
    expect(await screen.findByRole('heading', { level: 1, name: 'December plan' })).toBeInTheDocument();
    expect(screen.getByTestId('rows-to-decide')).toHaveTextContent('1 row to decide');
    expect(apiFetch).toHaveBeenCalledWith('/api/calendar-plans/p2/review');
    expect(screen.getByTestId('panel-title')).toHaveTextContent('Festival greeting');
    // One new row: Approve 1 row is enough, no separate Approve all.
    expect(screen.getByRole('button', { name: 'Approve 1 row' })).toBeEnabled();
    expect(screen.queryByTestId('approve-all')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open the full plan' }));
    await waitFor(() => expect(where()).toBe('/calendar?tab=plans&planId=p2'));
  });
});

describe('Plan approval (PR): phone', () => {
  it('rows as cards, "Plan approval", a sticky bottom bar with safe-area padding, 16 px note, 44 px targets', async () => {
    asPhone();
    openGrid('r-n1');
    const bar = await screen.findByTestId('decision-bar');
    expect(within(screen.getByTestId('review-topbar')).getByText('Plan approval')).toBeInTheDocument();
    expect(within(screen.getByTestId('rows-card')).queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByTestId('review-row-r-n1').tagName).toBe('BUTTON');
    expect(screen.getByTestId('review-row-r-n1')).toHaveTextContent('12 Dec · Static Post · With content');
    for (const c of ['fixed', 'bottom-0', 'inset-x-0', 'pb-[calc(0.75rem+env(safe-area-inset-bottom))]']) expect(bar.className).toContain(c);
    expect(within(bar).getAllByRole('button').map((b) => b.textContent)).toEqual(['Request changes', 'Approve 1 row']);
    // The decision column keeps the note and Approve all; its buttons live in the bar.
    const p = within(panel());
    expect(p.queryByRole('button', { name: 'Request changes' })).not.toBeInTheDocument();
    expect(p.getByRole('button', { name: 'Approve all 2 new rows' })).toBeInTheDocument();
    expect(p.getByLabelText('Note · required to request changes').className).toContain('text-base');
    expect(screen.getByTestId('plan-review-mode').className).toContain('pb-36');
    for (const b of [...within(bar).getAllByRole('button'), ...within(screen.getByTestId('review-topbar')).getAllByRole('button')]) expect(b.className).toMatch(/\bh-1[12]\b/);
    // The bar's buttons send the same payloads.
    fireEvent.change(p.getByLabelText('Note · required to request changes'), { target: { value: 'Add the date' } });
    fireEvent.click(within(bar).getByRole('button', { name: 'Request changes' }));
    await waitFor(() => expect(posts()).toEqual([['/api/calendar-plans/p1/review', { action: 'request_changes', changes: [{ rowId: 'r-n1', comment: 'Add the date' }] }]]));
  });

  it('nothing is wider than 390 px: no fixed widths, no table, the brief card stacks its buttons', async () => {
    asPhone();
    reviews = [data({ rows: [row('r-edit', 'Course teaser', { brief: DOC }), ...ROWS().slice(1)] })];
    openGrid('r-edit');
    const root = await screen.findByTestId('plan-review-mode');
    expect(root.className).toContain('min-w-0');
    expect(within(screen.getByTestId('rows-card')).queryByRole('table')).not.toBeInTheDocument();
    for (const el of root.querySelectorAll('*')) {
      const cls = el.getAttribute('class') || '';
      for (const m of cls.matchAll(/(?:^|\s)(?:min-)?w-\[(\d+)px\]/g)) expect(Number(m[1])).toBeLessThanOrEqual(390);
      expect(cls).not.toMatch(/(?:^|\s)grid-cols-\[minmax\(0,1fr\)_400px\]/);
    }
    const card = within(screen.getByTestId('brief-link-card'));
    expect(card.getByRole('link', { name: 'Open brief' }).className).toContain('flex-1');
    expect(card.getByRole('button', { name: 'Copy link' })).toBeInTheDocument();
    expect(within(screen.getByTestId('row-steps')).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByTestId('row-steps').className).toBe('space-y-2');
    expect(within(screen.getByTestId('decision-bar')).getByRole('button', { name: 'Approve edit' })).toBeInTheDocument();
  });
});
