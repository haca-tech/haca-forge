import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import {
  DELIVERABLE_TYPE_KEYS,
  PLAN_GRID_COLUMNS,
  PLAN_GRID_DISPLAY_COLUMNS,
  editedBadgeLabel,
  monthEditSummaryText,
  planEditCounts,
  planEditCountsByRow,
  planEditRequests,
  planEditTotals,
  type PlanEditEvent,
  type PlanEditRequest,
} from '@mmp/shared';
import { PlanGrid } from '../plan-grid/PlanGrid';
import { PlansTab } from '../PlansTab';
import { PlanEditHistory, RowEditHistoryDialog, MonthEditSummary } from '../planEdits';
import { approvedEditErrors, validateRowSteps, type StepLineState } from '../planRowSteps';
import type { GridData, GridRow } from '../plan-grid/types';
import { resetUiFeedback } from '../../../lib/uiFeedback';
import * as authContext from '../../../context/AuthContext';
import * as apiModule from '../../../lib/api';

/**
 * Approved rows are edited the same way in a monthly plan (plan grid row details, Plans tab) and
 * an individual plan (Plans tab): an edit request with a reason, started steps locked, delete by
 * request until work starts. Leadership sees the counts and the history; nobody else gets edit
 * actions.
 */
vi.mock('../../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../../lib/api', async () => {
  class ApiError extends Error {
    code: string;
    constructor(message: string, code = 'X') {
      super(message);
      this.code = code;
    }
  }
  return { ApiError, apiFetch: vi.fn() };
});
const apiFetch = apiModule.apiFetch as unknown as ReturnType<typeof vi.fn>;
const writes = () => apiFetch.mock.calls.filter(([, o]: any[]) => o?.method && o.method !== 'GET').map(([url, o]: any[]) => ({ url, method: o.method, body: o.body ? JSON.parse(o.body) : undefined }));
const as = (role: string) => (authContext.useAuth as any).mockReturnValue({ user: { _id: 'u1', id: 'u1', role, name: role }, hasPermission: () => true });

// ── The shared helper ────────────────────────────────────────────────────────────────────────
const ev = (action: string, at: string, over: Partial<PlanEditEvent> = {}): PlanEditEvent => ({
  action: `row.${action}`,
  at,
  rowId: 'r1',
  planId: 'p1',
  topic: 'Founder reel',
  kind: 'edit',
  reason: 'Client moved the shoot',
  changes: [{ key: 'topic', label: 'Topic', from: 'Founder reel', to: 'Founder reel v2' }],
  by: { name: 'Sara' },
  ...over,
});

// Each test here takes 0.1-0.5 s alone. In the full run (97 files in parallel) the first render of
// the plan grid in this file ran past 5 s (the next one took 3.4 s), so the default is too tight; same margin as the
// grid's WorkingCopy tests. No request or timer is waited on.
vi.setConfig({ testTimeout: 15000 });

describe('planEdits (shared helper): requests and counts from the row history', () => {
  it('each send is one entry with its outcome; a resend after a send-back is a new entry', () => {
    const requests = planEditRequests([
      ev('edit_requested', '2031-11-01T05:00:00Z'),
      ev('edit_changes_requested', '2031-11-01T06:00:00Z', { message: 'Keep the title', by: { name: 'Leela' } }),
      ev('edit_resubmitted', '2031-11-01T07:00:00Z', { reason: 'Client moved the shoot again' }),
      ev('edit_approved', '2031-11-01T08:00:00Z', { by: { name: 'Leela' } }),
    ]);
    expect(requests.map((r) => [r.type, r.outcome, r.decidedBy])).toEqual([
      ['edit', 'sent_back', 'Leela'],
      ['edit', 'approved', 'Leela'],
    ]);
    expect(requests[0].comment).toBe('Keep the title');
    expect(requests[1].reason).toBe('Client moved the shoot again');
    expect(requests[1].changes).toEqual([{ key: 'topic', label: 'Topic', from: 'Founder reel', to: 'Founder reel v2' }]);
    expect(planEditCounts(requests)).toEqual({ editsApproved: 1, editsSentBack: 1, editsWithdrawn: 0, editPending: false, pending: 0, deletesRequested: 0 });
  });

  it('withdrawn and sent back are counted separately; a waiting request sets the pending flag', () => {
    const requests = planEditRequests([
      ev('edit_requested', '2031-11-01T05:00:00Z'),
      ev('edit_withdrawn', '2031-11-01T06:00:00Z'),
      ev('edit_requested', '2031-11-02T05:00:00Z', { rowId: 'r2', topic: 'Poster' }),
      ev('edit_changes_requested', '2031-11-02T06:00:00Z', { rowId: 'r2', message: 'No' }),
      ev('edit_requested', '2031-11-03T05:00:00Z', { rowId: 'r3', topic: 'Carousel' }),
      ev('edit_requested', '2031-11-04T05:00:00Z', { rowId: 'r4', topic: 'Old post', kind: 'delete', changes: [] }),
    ]);
    const counts = planEditCounts(requests);
    expect(counts).toEqual({ editsApproved: 0, editsSentBack: 1, editsWithdrawn: 1, editPending: true, pending: 2, deletesRequested: 1 });
    const byRow = planEditCountsByRow(requests);
    expect(byRow.get('r1')).toMatchObject({ editsWithdrawn: 1, editPending: false });
    expect(byRow.get('r2')).toMatchObject({ editsSentBack: 1, editPending: false });
    expect(byRow.get('r3')).toMatchObject({ editPending: true, pending: 1 });
    expect(byRow.get('r4')).toMatchObject({ deletesRequested: 1, editPending: true });
  });

  it('a request sent again while it waits replaces the waiting one; a sent-back request can be withdrawn', () => {
    const replaced = planEditRequests([ev('edit_requested', '2031-11-01T05:00:00Z'), ev('edit_resubmitted', '2031-11-01T05:30:00Z', { reason: 'Second thoughts on it' })]);
    expect(replaced).toHaveLength(1);
    expect(replaced[0]).toMatchObject({ outcome: 'pending', reason: 'Second thoughts on it' });
    const back = planEditRequests([ev('edit_requested', '2031-11-01T05:00:00Z'), ev('edit_changes_requested', '2031-11-01T06:00:00Z'), ev('edit_withdrawn', '2031-11-01T07:00:00Z')]);
    expect(back).toHaveLength(1);
    expect(back[0].outcome).toBe('sent_back');
    expect(back[0].withdrawnAt).toBe('2031-11-01T07:00:00.000Z');
    expect(planEditCounts(back)).toMatchObject({ editsSentBack: 1, editsWithdrawn: 1, editPending: false });
  });

  it('plan totals count the rows edited; moves are listed but not counted; a move with no request is ignored', () => {
    const requests = planEditRequests([
      ev('edit_requested', '2031-11-01T05:00:00Z'),
      ev('edit_approved', '2031-11-01T06:00:00Z'),
      ev('edit_requested', '2031-11-02T05:00:00Z'),
      ev('edit_approved', '2031-11-02T06:00:00Z'),
      ev('edit_requested', '2031-11-03T05:00:00Z', { rowId: 'r2' }),
      ev('edit_approved', '2031-11-03T06:00:00Z', { rowId: 'r2' }),
      { action: 'plan.calendar_moved', at: '2031-10-01T05:00:00Z', planId: 'p1' },
      { action: 'plan.move_requested', at: '2031-11-04T05:00:00Z', planId: 'p1', reason: 'Belongs to the Ads team', changes: [{ key: 'calendar', label: 'Calendar', from: 'sm', to: 'ads' }], by: { name: 'Sara' } },
      { action: 'plan.calendar_moved', at: '2031-11-04T06:00:00Z', planId: 'p1', by: { name: 'Leela' } },
    ]);
    expect(planEditTotals(requests)).toEqual({ editsApproved: 3, editsSentBack: 0, editsWithdrawn: 0, editPending: false, pending: 0, deletesRequested: 0, rowsEdited: 2 });
    const move = requests.find((r) => r.type === 'move')!;
    expect(move).toMatchObject({ outcome: 'approved', decidedBy: 'Leela', rowId: null });
    expect(requests.filter((r) => r.type === 'move')).toHaveLength(1);
  });

  it('labels', () => {
    expect(editedBadgeLabel({ editsApproved: 0 })).toBe('');
    expect(editedBadgeLabel({ editsApproved: 2 })).toBe('Edited 2×');
    expect(monthEditSummaryText({ editsApproved: 3, editsSentBack: 1, pending: 2 })).toBe('This month: 3 edits approved · 1 sent back · 2 pending');
    expect(monthEditSummaryText({ editsApproved: 1, editsSentBack: 0, pending: 0 })).toBe('This month: 1 edit approved · 0 sent back · 0 pending');
  });
});

// ── The form check behind the bug ────────────────────────────────────────────────────────────
describe('approvedEditErrors: only what the edit changes is checked', () => {
  const step = (stageKey: string, dueDate: string): StepLineState => ({ stageKey: stageKey as StepLineState['stageKey'], ownerId: 'p', ownerName: 'P', ownerSource: 'manual', dueDate, dueDateSource: 'manual', offsetDays: 0 });
  const past = [step('Script', '2020-01-03'), step('Shoot', '2020-01-06'), step('Edit', '2099-01-10'), step('Post', '2099-01-12')];
  const check = (steps: StepLineState[], postingDate = '2099-01-12') => validateRowSteps({ steps, postingDate, type: 'Reel', needsShoot: true, sourceVideoLink: '' }).errors;

  it('the new-row rules flag every deadline that has passed (what used to stop the request)', () => {
    expect(Object.keys(check(past)).sort()).toEqual(['Script', 'Shoot']);
  });

  it('untouched deadlines and started steps never stop an approved row’s edit', () => {
    expect(approvedEditErrors(check(past), { steps: past, initialSteps: past, postingDate: '2099-01-12', initialPostingDate: '2099-01-12', startedStages: ['Script'] })).toEqual({});
  });

  it('a deadline the person changes is still checked', () => {
    const changed = past.map((s) => (s.stageKey === 'Shoot' ? { ...s, dueDate: '2020-01-07' } : s));
    const out = approvedEditErrors(check(changed), { steps: changed, initialSteps: past, postingDate: '2099-01-12', initialPostingDate: '2099-01-12', startedStages: ['Script'] });
    expect(Object.keys(out)).toEqual(['Shoot']);
  });
});

// ── Monthly plan: the grid's row details ─────────────────────────────────────────────────────
const people = [
  { _id: 'p-writer', name: 'Asha Writer', role: 'executive', workPreferences: ['Script', 'Content'] },
  { _id: 'p-writer2', name: 'Nikhil Writer', role: 'executive', workPreferences: ['Script', 'Content'] },
  { _id: 'p-shooter', name: 'Ravi Shooter', role: 'executive', workPreferences: ['Shoot'] },
  { _id: 'p-editor', name: 'Meera Editor', role: 'executive', workPreferences: ['Edit'] },
  { _id: 'p-editor2', name: 'Omar Editor', role: 'executive', workPreferences: ['Edit'] },
  { _id: 'p-poster', name: 'Sara Poster', role: 'sm_manager', workPreferences: ['Post'] },
];
const gridRow = (over: Partial<GridRow> = {}): GridRow => ({
  rowId: 'r1', rowStatus: 'approved', editable: true, deletable: true, startedStages: [], postingDate: '2099-11-20', topic: 'Founder reel', type: 'Reel',
  scriptStatus: '', scriptDoneDate: '', scriptOwner: 'Asha Writer', shootStatus: '', shootDoneDate: '', shootOwner: 'Ravi Shooter',
  editStatus: '', editDoneDate: '', editOwner: 'Meera Editor', approvalStatus: '', approvalDate: '', publishedDate: '',
  postingOwner: 'Sara Poster', turnaroundDays: null, remarks: '', brief: 'Brief', publishTime: '18:00', contentLink: '', reviewFeedback: '',
  stepDeadlines: { Script: '2099-11-10', Shoot: '2099-11-13', Edit: '2099-11-17', Post: '2099-11-20' },
  ownerSources: { Script: { owner: 'manual', deadline: 'manual' }, Shoot: { owner: 'manual', deadline: 'manual' }, Edit: { owner: 'manual', deadline: 'manual' }, Post: { owner: 'manual', deadline: 'manual' } },
  ownerIds: { Script: 'p-writer', Shoot: 'p-shooter', Edit: 'p-editor', Post: 'p-poster' },
  contentOwner: '', designOwner: '', contentStatus: 'N/A', designStatus: 'N/A', needsScript: true, needsShoot: true, workflow: 'full',
  programOrEvent: '', referenceLink: '', priority: 'Normal', sourceVideoLink: '', pipeline: 'reel_a', stages: ['Script', 'Shoot', 'Edit', 'Post'],
  planKind: 'monthly', pendingEdit: null,
  ...over,
} as GridRow);
// Mid-month: the first step is done and the second is being worked on; both deadlines have passed.
const midMonth = gridRow({ startedStages: ['Script', 'Shoot'], deletable: false, scriptStatus: 'Approved', shootStatus: 'In Progress', stepDeadlines: { Script: '2020-11-03', Shoot: '2020-11-06', Edit: '2099-11-17', Post: '2099-11-20' } });
const plan = { _id: 'plan1', code: 'PLAN-2099-11-001', title: 'SM November 2099', status: 'Approved', rowCount: 1, periodStart: '', periodEnd: '', periodIssue: null };
const gridData = (rows: GridRow[], permissions = { canEdit: true, canReview: false, readOnly: false }): GridData =>
  ({ calendar: 'sm', month: '2099-11', columns: PLAN_GRID_COLUMNS, displayColumns: PLAN_GRID_DISPLAY_COLUMNS, types: [...DELIVERABLE_TYPE_KEYS], plans: [plan], selectionRequired: false, plan, rows, permissions, people }) as unknown as GridData;

const openGrid = async (rows: GridRow[], permissions?: GridData['permissions'], view: 'simple' | 'detailed' = 'simple') => {
  const data = gridData(rows, permissions);
  const store: Record<string, string> = { 'planGrid.view': view, 'planGrid.reviewLayout': 'grid' };
  vi.stubGlobal('localStorage', { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; }, removeItem: (k: string) => { delete store[k]; } });
  apiFetch.mockImplementation(async (url: string, o: any = {}) => {
    const method = o.method || 'GET';
    if (url.startsWith('/api/calendar-plans/grid?')) return { data };
    if (url === '/api/calendar-plans/grid/rows' && method === 'POST') {
      const body = JSON.parse(o.body);
      if (body.dryRun) return { data: { results: [], counts: {} } };
      const request = { status: 'pending', kind: 'edit', reason: body.reason, changes: [], version: 1, requestedById: 'u1' };
      return { data: { editRequested: true, request, requests: [request], plan, results: [{ clientKey: body.rows[0].clientKey, rowId: body.rows[0].rowId, status: 'edit_requested', cellErrors: {}, warnings: [], editRequest: request, row: { ...rows[0], pendingEdit: request } }], counts: { requested: 1 } } };
    }
    if (url.startsWith('/api/calendar-plans/working-copy')) return { data: null };
    if (url === '/api/workload') return { data: { bands: { available: 0, busy: 0, over: 0 }, people: [], jobRoles: [], canEditLimit: true } };
    if (method === 'DELETE') return { data: { editRequested: true } };
    return { data: [] };
  });
  render(<PlanGrid initialCalendar="sm" initialMonth="2099-11" onClose={vi.fn()} />);
  await screen.findByRole('table');
  await waitFor(() => expect(screen.queryByText('Loading…')).not.toBeInTheDocument());
};
const openPanel = async (topic = 'Founder reel') => {
  fireEvent.click(screen.getByRole('button', { name: `Row details: ${topic}` }));
  return screen.findByRole('dialog', { name: new RegExp(topic) });
};
const gridSaves = () => writes().filter((w) => w.url === '/api/calendar-plans/grid/rows' && !w.body?.dryRun);

describe('Monthly plan, plan grid: the SM Manager edits an approved row', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetUiFeedback();
    as('sm_manager');
  });

  it('root cause: a row whose step deadlines have passed still sends the edit request (reason asked, badge shown)', async () => {
    await openGrid([midMonth]);
    const panel = await openPanel();
    fireEvent.change(within(panel).getByLabelText('Topic'), { target: { value: 'Founder reel (part 1)' } });
    // No reason yet: asked for, nothing sent.
    fireEvent.click(within(panel).getByRole('button', { name: 'Send edit for approval' }));
    expect(await within(panel).findByText(/Give a reason of at least 10 characters/)).toBeInTheDocument();
    expect(gridSaves()).toHaveLength(0);
    fireEvent.change(within(panel).getByLabelText('Reason for the change'), { target: { value: 'Splitting the talk in two' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Send edit for approval' }));
    await waitFor(() => expect(gridSaves()).toHaveLength(1));
    // No "deadline is in the past" for steps the edit does not touch.
    expect(screen.queryByText(/is in the past/)).not.toBeInTheDocument();
    expect(gridSaves()[0].body).toMatchObject({ reason: 'Splitting the talk in two', rows: [{ rowId: 'r1', cells: { topic: 'Founder reel (part 1)' } }] });
    expect(Object.keys(gridSaves()[0].body.rows[0].cells)).toEqual(['topic']);
    expect(await screen.findByText(/Sent to the approver for approval: "Founder reel"/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByTestId('pending-edit-badge')[0]).toHaveTextContent('Edit waiting for approval'));
  });

  it('started steps show "Started — can’t change"; the type and workflow are locked; the other steps stay open', async () => {
    await openGrid([midMonth]);
    const panel = await openPanel();
    for (const stage of ['Script', 'Shoot']) {
      expect(within(panel).getByTestId(`step-locked-${stage}`)).toHaveTextContent('Started — can’t change');
      expect(within(panel).getByLabelText(`${stage} owner`)).toBeDisabled();
      expect(within(panel).getByLabelText(`${stage} deadline`)).toBeDisabled();
    }
    expect(within(panel).queryByTestId('step-locked-Edit')).not.toBeInTheDocument();
    expect(within(panel).getByLabelText('Edit owner')).toBeEnabled();
    expect(within(panel).getByLabelText('Edit deadline')).toBeEnabled();
    expect(within(panel).getByLabelText('Type')).toBeDisabled();
    expect(within(panel).getByLabelText('Workflow')).toBeDisabled();
    expect(within(panel).getByTestId('workflow-locked')).toHaveTextContent('Work has started — the type and workflow can’t change');
    // Unstarted parts go into the request; the started steps are never sent.
    fireEvent.change(within(panel).getByLabelText('Edit owner'), { target: { value: 'p-editor2' } });
    fireEvent.change(within(panel).getByLabelText('Edit deadline'), { target: { value: '2099-11-18' } });
    fireEvent.change(within(panel).getByLabelText('Reason for the change'), { target: { value: 'Meera is on leave that week' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Send edit for approval' }));
    await waitFor(() => expect(gridSaves()).toHaveLength(1));
    expect(gridSaves()[0].body.rows[0].cells).toEqual({ editOwnerId: 'p-editor2', deadlines: { Edit: '2099-11-18' } });
  });

  it('no step started: owner, deadline, publish date, type and workflow can all change', async () => {
    await openGrid([gridRow()]);
    const panel = await openPanel();
    expect(within(panel).queryByText('Started — can’t change')).not.toBeInTheDocument();
    expect(within(panel).getByLabelText('Type')).toBeEnabled();
    expect(within(panel).getByLabelText('Workflow')).toBeEnabled();
    fireEvent.change(within(panel).getByLabelText('Script owner'), { target: { value: 'p-writer2' } });
    fireEvent.change(within(panel).getByLabelText('Posting date'), { target: { value: '2099-11-22' } });
    fireEvent.change(within(panel).getByLabelText('Workflow'), { target: { value: 'shoot_edit' } });
    fireEvent.change(within(panel).getByLabelText('Reason for the change'), { target: { value: 'The script is ready-made' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Send edit for approval' }));
    await waitFor(() => expect(gridSaves()).toHaveLength(1));
    expect(gridSaves()[0].body.rows[0].cells).toMatchObject({ postingDate: '2099-11-22', workflow: 'shoot_edit' });
  });

  it('a deadline the SM Manager moves into the past is still refused in the form', async () => {
    await openGrid([gridRow()]);
    const panel = await openPanel();
    fireEvent.change(within(panel).getByLabelText('Edit deadline'), { target: { value: '2020-01-01' } });
    fireEvent.change(within(panel).getByLabelText('Reason for the change'), { target: { value: 'Trying an old date here' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Send edit for approval' }));
    expect(await within(panel).findByText("The Edit deadline is in the past.")).toBeInTheDocument();
    expect(gridSaves()).toHaveLength(0);
  });

  it('an approved row’s cells open row details (the edit goes to the approver from there)', async () => {
    await openGrid([gridRow()]);
    const cell = screen.getAllByTestId('approved-cell').find((c) => c.textContent === 'Founder reel')!;
    expect(cell).toHaveAccessibleName(/Approved: edit in row details/);
    fireEvent.click(cell);
    const panel = await screen.findByRole('dialog', { name: /Founder reel/ });
    expect(within(panel).getByTestId('approved-edit-note')).toBeInTheDocument();
  });

  it('delete: a request with a reason while nothing has started; switched off with the reason once work has', async () => {
    await openGrid([gridRow({ rowId: 'r1', topic: 'Founder reel' }), { ...midMonth, rowId: 'r2', topic: 'Started reel' }]);
    expect(screen.getByRole('button', { name: 'Delete row: Started reel. Work has started — can’t delete' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete row: Founder reel' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Ask to delete this approved post?' });
    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: 'The campaign was cancelled' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send delete request' }));
    await waitFor(() => expect(writes().some((w) => w.method === 'DELETE')).toBe(true));
    const del = writes().find((w) => w.method === 'DELETE')!;
    expect(del.url).toBe('/api/calendar-plans/plan1/rows/r1');
    expect(del.body).toEqual({ reason: 'The campaign was cancelled' });
    expect(await screen.findByText(/Sent to the approver for approval: deleting "Founder reel"/)).toBeInTheDocument();
  });

  it('"Edited N×" shows the approved edits and opens the row (its history is in row details)', async () => {
    await openGrid([gridRow({ editCounts: { editsApproved: 2, editsSentBack: 1, editsWithdrawn: 0, editPending: false, pending: 0, deletesRequested: 0 } }), gridRow({ rowId: 'r2', topic: 'Never edited' })]);
    const badges = screen.getAllByTestId('edited-badge');
    expect(badges).toHaveLength(1);
    expect(badges[0]).toHaveTextContent('Edited 2×');
    fireEvent.click(badges[0]);
    expect(await screen.findByRole('dialog', { name: /Founder reel/ })).toBeInTheDocument();
  });

  it('approvers review only: no edit form, no approved-cell buttons, no delete (review mode is unchanged)', async () => {
    as('creative_lead');
    await openGrid([gridRow({ pendingEdit: { status: 'pending', kind: 'edit', reason: 'Client moved the shoot', changes: [], requestedAt: '2099-11-01T05:00:00.000Z', requestedById: 'sm1', requestedByName: 'Sara', comment: null, commentAt: null, version: 1 } })], { canEdit: false, canReview: true, readOnly: false });
    expect(screen.queryByTestId('approved-cell')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Delete row/ })).not.toBeInTheDocument();
    const panel = await openPanel();
    expect(within(panel).queryByRole('button', { name: 'Send edit for approval' })).not.toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Approve edit' })).toBeInTheDocument();
  });
});

// ── Plans tab: monthly and individual plans, the same form and actions ───────────────────────
const stage = (stageKey: string, ownerId: string, dueDate: string) => ({ stageKey, ownerId: { _id: ownerId, name: people.find((p) => p._id === ownerId)!.name }, dueDate: `${dueDate}T00:00:00.000Z`, ownerSource: 'manual', dueDateSource: 'manual' });
const planRow = (over: Record<string, unknown> = {}) => ({
  _id: 'r1', topic: 'Founder reel', contentType: 'Reel', type: 'Reel', postingDate: '2099-11-20T00:00:00.000Z', rowStatus: 'approved', brief: 'Brief', needsScript: true, needsShoot: true,
  pendingEdit: null, startedStages: [], deletable: true, editCounts: { editsApproved: 0, editsSentBack: 0, editsWithdrawn: 0, editPending: false, pending: 0, deletesRequested: 0 },
  stagePlan: [stage('Script', 'p-writer', '2099-11-10'), stage('Shoot', 'p-shooter', '2099-11-13'), stage('Edit', 'p-editor', '2099-11-17'), stage('Post', 'p-poster', '2099-11-20')],
  ...over,
});
const startedPlanRow = planRow({
  _id: 'r2', topic: 'Started reel', startedStages: ['Script', 'Shoot'], deletable: false,
  stagePlan: [stage('Script', 'p-writer', '2020-11-03'), stage('Shoot', 'p-shooter', '2020-11-06'), stage('Edit', 'p-editor', '2099-11-17'), stage('Post', 'p-poster', '2099-11-20')],
});
const HISTORY: PlanEditRequest[] = [
  { id: 'a', rowId: 'r1', planId: 'p1', topic: 'Founder reel', type: 'edit', requestedAt: '2031-11-05T05:00:00.000Z', requestedBy: 'Sara Menon', reason: 'Client moved the shoot', changes: [{ key: 'postingDate', label: 'Publish date', from: '20 Nov 2031', to: '22 Nov 2031' }], outcome: 'pending', decidedAt: null, decidedBy: '', comment: '', withdrawnAt: null },
  { id: 'b', rowId: 'r1', planId: 'p1', topic: 'Founder reel', type: 'edit', requestedAt: '2031-11-04T05:00:00.000Z', requestedBy: 'Sara Menon', reason: 'New title from the client', changes: [{ key: 'topic', label: 'Topic', from: 'Founder story', to: 'Founder reel' }], outcome: 'approved', decidedAt: '2031-11-04T07:00:00.000Z', decidedBy: 'Leela Nair', comment: '', withdrawnAt: null },
  { id: 'c', rowId: 'r2', planId: 'p1', topic: 'Started reel', type: 'edit', requestedAt: '2031-11-03T05:00:00.000Z', requestedBy: 'Sara Menon', reason: 'Swap the editor please', changes: [{ key: 'owner.Edit', label: 'Edit owner', from: 'Meera Editor', to: 'Omar Editor' }], outcome: 'sent_back', decidedAt: '2031-11-03T06:00:00.000Z', decidedBy: 'Leela Nair', comment: 'Omar is full that week', withdrawnAt: null },
  { id: 'd', rowId: 'r9', planId: 'p1', topic: 'Old poster', type: 'delete', requestedAt: '2031-11-02T05:00:00.000Z', requestedBy: 'Sara Menon', reason: 'The event was cancelled', changes: [{ key: 'delete', label: 'Post', from: 'In the plan', to: 'Deleted' }], outcome: 'withdrawn', decidedAt: '2031-11-02T06:00:00.000Z', decidedBy: 'Sara Menon', comment: '', withdrawnAt: null },
  { id: 'e', rowId: null, planId: 'p1', topic: 'SM November', type: 'move', requestedAt: '2031-11-01T05:00:00.000Z', requestedBy: 'Sara Menon', reason: 'Belongs to the Ads team', changes: [{ key: 'calendar', label: 'Calendar', from: 'sm', to: 'ads' }], outcome: 'approved', decidedAt: '2031-11-01T06:00:00.000Z', decidedBy: 'Gautam Rao', comment: '', withdrawnAt: null },
];
const TOTALS = { editsApproved: 1, editsSentBack: 1, editsWithdrawn: 0, editPending: true, pending: 1, deletesRequested: 1, rowsEdited: 1 };

const openPlansTab = async (kind: 'monthly' | 'individual', rows: Array<Record<string, unknown>>) => {
  const p = {
    _id: 'p1', code: 'PLAN-2099-11-001', title: kind === 'monthly' ? 'SM November' : 'One-off work', kind, calendar: 'sm', status: 'Approved', periodStart: '2099-11-01T00:00:00.000Z', periodEnd: '2099-11-30T23:59:59.999Z',
    createdAt: '2099-10-20T00:00:00.000Z', rowCount: rows.length, approvedRowCount: rows.length, createdById: { _id: 'u1', name: 'SM' }, editTotals: TOTALS, rows,
  };
  apiFetch.mockImplementation(async (url: string, o: any = {}) => {
    if (o.method && o.method !== 'GET') return { data: { editRequested: true } };
    if (url === '/api/calendar-plans/p1/edit-history') return { data: { planId: 'p1', planKind: kind, totals: TOTALS, requests: HISTORY } };
    if (url.startsWith('/api/calendar-plans/edit-summary')) return { data: { calendar: 'sm', month: '2099-11', plans: 1, ...TOTALS } };
    if (url === '/api/calendar-plans' || url.startsWith('/api/calendar-plans?')) return { data: [p] };
    if (url === '/api/calendar-plans/p1') return { data: p };
    if (url.includes('owner-choices') || url.includes('/api/people') || url.includes('/api/team')) return { data: people };
    return { data: [] };
  });
  render(
    <MemoryRouter>
      <PlansTab selectedCalendar="sm" />
    </MemoryRouter>
  );
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(p.title) }));
  await screen.findAllByText(String(rows[0].topic));
};
const patches = () => writes().filter((w) => w.method === 'PATCH' && /\/rows\//.test(w.url));

for (const kind of ['monthly', 'individual'] as const) {
  describe(`Plans tab, ${kind} plan: the same edit and delete requests on approved rows`, () => {
    beforeEach(() => {
      vi.clearAllMocks();
      resetUiFeedback();
      as('sm_manager');
    });

    it('SM Manager: edit request with a reason; the answer is "Sent to the approver for approval"', async () => {
      await openPlansTab(kind, [planRow()]);
      fireEvent.click(screen.getByRole('button', { name: 'Request an edit to this approved row' }));
      const form = (await screen.findByText('Request an Edit to an Approved Row')).closest('div')!.parentElement!;
      expect(screen.getByTestId('plans-approved-edit-note')).toBeInTheDocument();
      fireEvent.change(within(form).getByPlaceholderText(/5 Tech Tips/), { target: { value: 'Founder reel v2' } });
      fireEvent.change(screen.getByLabelText('Reason for the change'), { target: { value: 'New title from the client' } });
      fireEvent.click(screen.getByRole('button', { name: /^(Save Changes|Send edit for approval|Send for approval)$/i }));
      await waitFor(() => expect(patches()).toHaveLength(1));
      expect(patches()[0].url).toBe('/api/calendar-plans/p1/rows/r1');
      expect(patches()[0].body).toMatchObject({ reason: 'New title from the client', topic: 'Founder reel v2' });
      expect(await screen.findByText(/Sent to the approver for approval/)).toBeInTheDocument();
    });

    it('a row with started work whose deadlines have passed: started steps locked, the request is still sent', async () => {
      await openPlansTab(kind, [startedPlanRow]);
      fireEvent.click(screen.getByRole('button', { name: 'Request an edit to this approved row' }));
      await screen.findByText('Request an Edit to an Approved Row');
      for (const s of ['Script', 'Shoot']) {
        expect(screen.getByTestId(`plans-step-locked-${s}`)).toHaveTextContent('Started — can’t change');
        expect(screen.getByLabelText(`${s} owner`)).toBeDisabled();
        expect(screen.getByLabelText(`${s} deadline`)).toBeDisabled();
      }
      expect(screen.getByLabelText('Edit owner')).toBeEnabled();
      expect(screen.getByLabelText('Edit deadline')).toBeEnabled();
      expect(screen.getByTestId('plans-workflow-locked')).toHaveTextContent('Work has started — the type and workflow can’t change');
      expect(screen.getByLabelText(/Needs Script/i)).toBeDisabled();
      fireEvent.change(screen.getByLabelText('Edit deadline'), { target: { value: '2099-11-18' } });
      fireEvent.change(screen.getByLabelText('Reason for the change'), { target: { value: 'Meera is on leave that week' } });
      fireEvent.click(screen.getByRole('button', { name: /^(Save Changes|Send edit for approval|Send for approval)$/i }));
      await waitFor(() => expect(patches()).toHaveLength(1));
      expect(screen.queryByText(/Please resolve all step errors/)).not.toBeInTheDocument();
    });

    it('delete: a request with a reason while nothing has started; switched off once work has', async () => {
      await openPlansTab(kind, [planRow(), startedPlanRow]);
      expect(screen.getByRole('button', { name: 'Delete row: Started reel. Work has started — can’t delete' })).toBeDisabled();
      const ask = screen.getAllByRole('button', { name: 'Ask to delete this approved row' });
      expect(ask).toHaveLength(1);
      fireEvent.click(ask[0]);
      const dlg = await screen.findByRole('dialog', { name: 'Reason to delete "Founder reel"' });
      fireEvent.change(within(dlg).getByRole('textbox'), { target: { value: 'The campaign was cancelled' } });
      fireEvent.click(within(dlg).getByRole('button', { name: 'Send for approval' }));
      await waitFor(() => expect(writes().some((w) => w.method === 'DELETE')).toBe(true));
      expect(writes().find((w) => w.method === 'DELETE')).toMatchObject({ url: '/api/calendar-plans/p1/rows/r1', body: { reason: 'The campaign was cancelled' } });
    });

    it('badges, the month line and the Edit history with its filters', async () => {
      await openPlansTab(kind, [planRow({ pendingEdit: { status: 'pending', kind: 'edit' }, editCounts: { editsApproved: 1, editsSentBack: 0, editsWithdrawn: 0, editPending: true, pending: 1, deletesRequested: 0 } }), startedPlanRow]);
      expect(screen.getAllByTestId('pending-edit-badge')[0]).toHaveTextContent('Edit waiting for approval');
      expect(await screen.findByTestId('month-edit-summary')).toHaveTextContent('This month: 1 edit approved · 1 sent back · 1 pending');
      const history = await screen.findByTestId('plan-edit-history');
      await waitFor(() => expect(within(history).getAllByTestId('edit-history-item')).toHaveLength(5));
      expect(within(history).getByTestId('plan-edit-totals')).toHaveTextContent('1 edit approved · 1 sent back · 0 withdrawn · 1 pending · 1 delete request · 1 row edited');
      fireEvent.change(within(history).getByLabelText('Outcome'), { target: { value: 'sent_back' } });
      expect(within(history).getAllByTestId('edit-history-item')).toHaveLength(1);
      expect(within(history).getByTestId('edit-history-comment')).toHaveTextContent('Omar is full that week');
      fireEvent.change(within(history).getByLabelText('Outcome'), { target: { value: '' } });
      fireEvent.change(within(history).getByLabelText('Type'), { target: { value: 'delete' } });
      expect(within(history).getAllByTestId('edit-history-item')).toHaveLength(1);
      expect(within(history).getByTestId('edit-history-topic')).toHaveTextContent('Old poster');
      // The row badge opens that row's history.
      const badge = screen.getByTestId('edited-badge');
      expect(badge).toHaveTextContent('Edited 1×');
      fireEvent.click(badge);
      const rowHistory = await screen.findByTestId('row-edit-history');
      await waitFor(() => expect(within(rowHistory).getAllByTestId('edit-history-item')).toHaveLength(2));
    });

    for (const role of ['admin', 'creative_head', 'production_head', 'creative_lead', 'growth_lead', 'viewer']) {
      it(`${role}: sees the counts and the history, with no edit or delete actions`, async () => {
        as(role);
        await openPlansTab(kind, [planRow({ editCounts: { editsApproved: 1, editsSentBack: 0, editsWithdrawn: 0, editPending: false, pending: 0, deletesRequested: 0 } }), startedPlanRow]);
        expect(await screen.findByTestId('plan-edit-history')).toBeInTheDocument();
        expect(screen.getByTestId('edited-badge')).toHaveTextContent('Edited 1×');
        expect(await screen.findByTestId('month-edit-summary')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Request an edit to this approved row' })).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /delete/i })).not.toBeInTheDocument();
      });
    }
  });
}

// ── The history list on its own ──────────────────────────────────────────────────────────────
describe('Edit history: every outcome, before → after, who and when', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiFetch.mockImplementation(async (url: string) => {
      if (url === '/api/calendar-plans/p1/edit-history') return { data: { planId: 'p1', planKind: 'monthly', totals: TOTALS, requests: HISTORY } };
      if (url.startsWith('/api/calendar-plans/edit-summary')) return { data: { calendar: 'ads', month: '2031-11', plans: 1, ...TOTALS, editsApproved: 4 } };
      throw new Error('unexpected');
    });
  });

  it('lists all five kinds with their type, reason, changes and decision; no action buttons', async () => {
    render(<PlanEditHistory planId="p1" />);
    const items = await screen.findAllByTestId('edit-history-item');
    expect(items.map((li) => `${li.getAttribute('data-type')}/${li.getAttribute('data-outcome')}`)).toEqual(['edit/pending', 'edit/approved', 'edit/sent_back', 'delete/withdrawn', 'move/approved']);
    expect(within(items[0]).getByTestId('edit-history-decision')).toHaveTextContent('Waiting for the approver');
    expect(within(items[0]).getByTestId('edit-history-changes')).toHaveTextContent('Publish date: 20 Nov 2031 → 22 Nov 2031');
    expect(within(items[0]).getByTestId('edit-history-reason')).toHaveTextContent('Reason: Client moved the shoot');
    expect(items[0]).toHaveTextContent('Requested by Sara Menon');
    // IST: 05:00 UTC is 10:30 in India.
    expect(within(items[0]).getByTestId('edit-history-date')).toHaveTextContent('5 Nov 2031, 10:30');
    expect(within(items[1]).getByTestId('edit-history-decision')).toHaveTextContent('Approved by Leela Nair on 4 Nov 2031, 12:30');
    expect(within(items[2]).getByTestId('edit-history-decision')).toHaveTextContent('Sent back by Leela Nair on 3 Nov 2031, 11:30');
    expect(within(items[3]).getByTestId('edit-history-decision')).toHaveTextContent('Withdrawn by Sara Menon');
    expect(within(items[3]).queryByTestId('edit-history-changes')).not.toBeInTheDocument();
    expect(within(items[4]).getByTestId('edit-history-type')).toHaveTextContent('Move');
    expect(within(items[4]).getByTestId('edit-history-changes')).toHaveTextContent('Calendar: sm → ads');
    expect(within(screen.getByTestId('plan-edit-history')).queryAllByRole('button')).toHaveLength(0);
  });

  it('filters by outcome and type together; an empty result says so', async () => {
    render(<PlanEditHistory planId="p1" />);
    await screen.findAllByTestId('edit-history-item');
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'edit' } });
    expect(screen.getAllByTestId('edit-history-item')).toHaveLength(3);
    fireEvent.change(screen.getByLabelText('Outcome'), { target: { value: 'approved' } });
    expect(screen.getAllByTestId('edit-history-item')).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('Outcome'), { target: { value: 'withdrawn' } });
    expect(screen.getByTestId('edit-history-empty')).toHaveTextContent('No requests match these filters.');
  });

  it('one row’s history, and the month line', async () => {
    render(
      <>
        <RowEditHistoryDialog planId="p1" rowId="r2" topic="Started reel" onClose={vi.fn()} />
        <MonthEditSummary calendar="ads" month="2031-11" />
      </>
    );
    const dlg = await screen.findByRole('dialog', { name: 'Row history' });
    await waitFor(() => expect(within(dlg).getAllByTestId('edit-history-item')).toHaveLength(1));
    expect(dlg).toHaveTextContent('Swap the editor please');
    expect(await screen.findByTestId('month-edit-summary')).toHaveTextContent('This month: 4 edits approved · 1 sent back · 1 pending');
    expect(apiFetch).toHaveBeenCalledWith('/api/calendar-plans/edit-summary?calendar=ads&month=2031-11');
  });

  it('a failed load says so; nothing is shown as zero', async () => {
    apiFetch.mockRejectedValue(new Error('down'));
    render(<PlanEditHistory planId="p1" />);
    expect(await screen.findByRole('alert')).toHaveTextContent('The edit history could not be loaded');
  });
});
