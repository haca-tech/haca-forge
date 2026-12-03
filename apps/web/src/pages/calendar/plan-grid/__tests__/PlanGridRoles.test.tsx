import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PLAN_GRID_DISPLAY_COLUMNS, DELIVERABLE_TYPE_KEYS, PLAN_GRID_COLUMNS } from '@mmp/shared';
import { PlanGrid } from '../PlanGrid';
import { PlansApprovalTab } from '../../../feedback/PlansApprovalTab';
import type { GridData, GridRow } from '../types';

const calls: { url: string; method: string; body: any }[] = [];
let gridResponse: GridData;
let saveHandler: (body: any) => any;
let role = 'creative_lead';

vi.mock('../../../../context/AuthContext', () => ({ useAuth: () => ({ user: { _id: 'u1', role, name: 'User' }, hasPermission: () => true }) }));
vi.mock('../../../../lib/api', async () => {
  class ApiError extends Error {
    code: string;
    constructor(message: string, code = 'X') {
      super(message);
      this.code = code;
    }
  }
  return {
    ApiError,
    apiFetch: vi.fn(async (url: string, opts: any = {}) => {
      const method = opts.method || 'GET';
      const body = opts.body instanceof FormData ? Object.fromEntries(opts.body.entries()) : opts.body ? JSON.parse(opts.body) : undefined;
      calls.push({ url, method, body });
      if (url.startsWith('/api/calendar-plans/grid?')) return { data: gridResponse };
      if (url === '/api/calendar-plans/grid/rows') return { data: saveHandler(body) };
      if (url === '/api/calendar-plans') return { data: approvalPlans };
      if (url.startsWith('/api/calendar-plans/plan1') && method === 'GET') return { data: { ...approvalPlans[0], rows: [] } };
      if (url.endsWith('/autofill')) return { data: { stages: [] } };
      if (url.endsWith('/review')) return reviewResponse;
      if (url.includes('/edit-request/decision') && decisionError) throw new ApiError(decisionError.message, decisionError.code);
      return { data: {} };
    }),
  };
});

let approvalPlans: any[] = [];
let decisionError: { message: string; code: string } | null = null;
let reviewResponse: any = { data: {} };
const monthlyApprovalPlans = [
  { _id: 'plan1', code: 'PLAN-2031-11-001', title: 'SM November 2031', kind: 'monthly', calendar: 'sm', periodStart: '2031-11-01T00:00:00.000Z', periodEnd: '2031-11-30T23:59:59.999Z', status: 'Submitted', createdAt: '2031-10-01T00:00:00.000Z', rowCount: 2, submittedRowCount: 1, approvedRowCount: 0 },
];
const individualApprovalPlans = [
  { ...monthlyApprovalPlans[0], kind: 'individual', title: 'Sales one-off', code: 'PLAN-2031-11-002' },
];

const people = [
  { _id: 'p-writer', name: 'Asha Writer', role: 'executive', workPreferences: ['Script', 'Content'] },
  { _id: 'p-editor', name: 'Ravi Editor', role: 'executive', workPreferences: ['Edit'] },
  { _id: 'p-designer', name: 'Dia Designer', role: 'executive', workPreferences: ['Design'] },
];
const base: GridRow = {
  rowId: 'r1', rowStatus: 'submitted', editable: true, postingDate: '2031-11-12', topic: 'Founder reel', type: 'Reel',
  scriptStatus: '', scriptDoneDate: '', scriptOwner: 'Asha Writer', shootStatus: '', shootDoneDate: '', shootOwner: '',
  editStatus: '', editDoneDate: '', editOwner: 'Ravi Editor', approvalStatus: '', approvalDate: '', publishedDate: '',
  postingOwner: '', turnaroundDays: null, remarks: '', brief: 'Brief', publishTime: '18:00', contentLink: '',
  reviewFeedback: '', stepDeadlines: { Script: '2031-11-04', Shoot: '2031-11-07', Edit: '2031-11-10', Post: '2031-11-12' },
  ownerSources: {}, ownerIds: { Script: 'p-writer', Edit: 'p-editor' }, contentOwner: '', designOwner: '', contentStatus: 'N/A', designStatus: 'N/A',
  needsScript: true, needsShoot: true, programOrEvent: '', referenceLink: '', priority: 'Normal', sourceVideoLink: '', pipeline: 'reel_a',
  stages: ['Script', 'Shoot', 'Edit', 'Post'],
};
const draftRow: GridRow = { ...base, rowId: 'r2', rowStatus: 'changes_requested', topic: 'Campus tour', reviewFeedback: 'Shorter hook, please.' };

const grid = (over: Partial<GridData> = {}): GridData => ({
  calendar: 'sm', month: '2031-11', columns: PLAN_GRID_COLUMNS, displayColumns: PLAN_GRID_DISPLAY_COLUMNS, types: [...DELIVERABLE_TYPE_KEYS],
  plans: [{ _id: 'plan1', code: 'PLAN-2031-11-001', title: 'SM November 2031', status: 'Submitted', rowCount: 2, periodStart: '', periodEnd: '', periodIssue: null }],
  selectionRequired: false,
  plan: { _id: 'plan1', code: 'PLAN-2031-11-001', title: 'SM November 2031', status: 'Submitted', rowCount: 2, periodStart: '', periodEnd: '', periodIssue: null },
  rows: [base, draftRow],
  permissions: { canEdit: false, canReview: true, readOnly: false },
  people: [],
  ...over,
});

const show = async (over: Partial<GridData> = {}) => {
  gridResponse = grid(over);
  render(<PlanGrid initialCalendar="sm" initialMonth="2031-11" onClose={vi.fn()} />);
  await screen.findByText(/PLAN-2031-11-001 ·/);
};
const reviewCalls = () => calls.filter((c) => c.url === '/api/calendar-plans/plan1/review');

let mql: ((q: string) => boolean) | null = null;
beforeEach(() => {
  // These tests cover the detailed (one column per step) view; the simple view has its own test.
  const store: Record<string, string> = { 'planGrid.view': 'detailed', 'planGrid.reviewLayout': 'grid' };
  vi.stubGlobal('localStorage', { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; }, removeItem: (k: string) => { delete store[k]; } });
  calls.length = 0;
  role = 'creative_lead';
  saveHandler = () => ({ calendar: 'sm', month: '2031-11', dryRun: false, planCreated: false, plan: grid().plan, paste: null, counts: { total: 0, saved: 0, valid: 0, invalid: 0, locked: 0 }, results: [], warnings: [] });
  mql = null;
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (q: string) => ({ matches: mql ? mql(q) : false, media: q, addEventListener: () => {}, removeEventListener: () => {} }),
  });
});
afterEach(() => {
  // @ts-expect-error reset between tests
  delete window.matchMedia;
});

describe('Marketing Head review in the grid', () => {
  it('shows only submitted rows by default, with no editing controls', async () => {
    await show();
    expect(screen.getByLabelText(/Only rows waiting for review \(1\)/)).toBeChecked();
    expect(screen.getAllByText('Founder reel').length).toBeGreaterThan(0);
    expect(screen.queryByText('Campus tour')).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: /Type, row/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Upload' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Submit for review/ })).not.toBeInTheDocument();
  });

  it('approves selected rows with the existing approve_selected rule', async () => {
    await show();
    fireEvent.click(screen.getByLabelText('Select Founder reel for approval'));
    fireEvent.click(screen.getByRole('button', { name: 'Approve selected (1)' }));
    await waitFor(() => expect(reviewCalls()).toHaveLength(1));
    expect(reviewCalls()[0].body).toEqual({ action: 'approve_selected', approvedRowIds: ['r1'] });
  });

  it('approves one row or requests changes from the row panel; a note is required', async () => {
    await show();
    fireEvent.click(screen.getByRole('button', { name: 'Review row: Founder reel' }));
    const panel = await screen.findByRole('dialog', { name: 'Founder reel' });
    expect(panel.contains(document.activeElement)).toBe(true);
    fireEvent.click(within(panel).getByRole('button', { name: 'Request changes' }));
    expect(within(panel).getByText('Say what needs to change before sending the row back.')).toBeInTheDocument();
    expect(within(panel).getByLabelText('What needs to change')).toHaveAttribute('aria-invalid', 'true');
    expect(reviewCalls()).toHaveLength(0);
    fireEvent.change(within(panel).getByLabelText('What needs to change'), { target: { value: 'Use the new logo.' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Request changes' }));
    await waitFor(() => expect(reviewCalls()).toHaveLength(1));
    expect(reviewCalls()[0].body).toEqual({ action: 'request_changes', changes: [{ rowId: 'r1', comment: 'Use the new logo.' }] });

    fireEvent.click(await screen.findByRole('button', { name: 'Review row: Founder reel' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Founder reel' })).getByRole('button', { name: 'Approve row' }));
    await waitFor(() => expect(reviewCalls()).toHaveLength(2));
    expect(reviewCalls()[1].body).toEqual({ action: 'approve_selected', approvedRowIds: ['r1'] });
  });

  it('keeps review feedback visible in the row panel', async () => {
    await show();
    fireEvent.click(screen.getByLabelText(/Only rows waiting for review/));
    fireEvent.click(screen.getByRole('button', { name: 'Row details: Campus tour' }));
    const panel = await screen.findByRole('dialog', { name: 'Campus tour' });
    expect(within(panel).getByRole('region', { name: 'Review feedback' })).toHaveTextContent('Shorter hook, please.');
    expect(within(panel).queryByRole('button', { name: 'Approve row' })).not.toBeInTheDocument(); // not submitted
  });

  it('whole-plan approval is offered only when every open row is submitted, and asks first', async () => {
    await show();
    expect(screen.getByRole('button', { name: 'Approve whole plan' })).toBeDisabled(); // a row was sent back
  });

  it('the approver never edits an approved row: it is read-only, with no delete', async () => {
    const approvedRow: GridRow = { ...base, rowId: 'r3', topic: 'Approved reel', rowStatus: 'approved', editable: true };
    await show({ rows: [approvedRow, draftRow], permissions: { canEdit: false, canReview: true, readOnly: false }, people });
    fireEvent.click(screen.getByLabelText(/Only rows waiting for review/));
    fireEvent.click(screen.getByRole('button', { name: 'Row details: Approved reel' }));
    const panel = await screen.findByRole('dialog', { name: 'Approved reel' });
    expect(within(panel).queryByTestId('approved-edit-note')).not.toBeInTheDocument();
    expect(within(panel).getByLabelText('Topic')).toHaveAttribute('readonly');
    expect(within(panel).queryByRole('button', { name: /Delete row/ })).not.toBeInTheDocument();
    expect(within(panel).queryByRole('button', { name: /Send edit for approval|Save row/ })).not.toBeInTheDocument();
  });

  it('an edit request: badge in the grid; the approver sees reason and changes, approves or requests changes (comment required)', async () => {
    const pendingEdit = {
      status: 'pending' as const, kind: 'edit' as const, reason: 'Client moved the shoot', requestedAt: '2031-11-01T10:00:00.000Z', requestedById: 'sm1', requestedByName: 'Sam SM',
      changes: [{ key: 'topic', label: 'Topic', from: 'Approved reel', to: 'Approved reel v2' }], comment: null, commentAt: null,
    };
    const approvedRow: GridRow = { ...base, rowId: 'r3', topic: 'Approved reel', rowStatus: 'approved', editable: true, pendingEdit };
    await show({ rows: [approvedRow], permissions: { canEdit: false, canReview: true, readOnly: false }, people });
    expect(screen.getAllByTestId('pending-edit-badge')[0]).toHaveTextContent('Edit waiting for approval');
    fireEvent.click(screen.getByRole('button', { name: 'Row details: Approved reel' }));
    const panel = await screen.findByRole('dialog', { name: 'Approved reel' });
    const req = within(panel).getByTestId('pending-edit');
    expect(req).toHaveTextContent('Client moved the shoot');
    expect(req).toHaveTextContent('Topic: Approved reel → Approved reel v2');
    fireEvent.click(within(req).getByRole('button', { name: 'Request changes' }));
    expect(await within(req).findByText(/Say what should change/)).toBeInTheDocument();
    expect(calls.filter((c) => c.url.includes('/edit-request/decision'))).toHaveLength(0);
    fireEvent.change(within(req).getByLabelText('What should change in this request'), { target: { value: 'Keep the old topic' } });
    fireEvent.click(within(req).getByRole('button', { name: 'Request changes' }));
    await waitFor(() => expect(calls.filter((c) => c.url.includes('/edit-request/decision'))).toHaveLength(1));
    expect(calls.find((c) => c.url.includes('/edit-request/decision'))).toMatchObject({ url: '/api/calendar-plans/plan1/rows/r3/edit-request/decision', method: 'POST', body: { action: 'request_changes', comment: 'Keep the old topic' } });
  });

  it('the approver approves an edit request', async () => {
    const pendingEdit = { status: 'pending' as const, kind: 'edit' as const, reason: 'Client moved the shoot', requestedAt: null, requestedById: 'sm1', requestedByName: 'Sam SM', changes: [], comment: null, commentAt: null, version: 3 };
    await show({ rows: [{ ...base, rowId: 'r3', topic: 'Approved reel', rowStatus: 'approved', editable: true, pendingEdit }], permissions: { canEdit: false, canReview: true, readOnly: false }, people });
    fireEvent.click(screen.getByRole('button', { name: 'Row details: Approved reel' }));
    const panel = await screen.findByRole('dialog', { name: 'Approved reel' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Approve edit' }));
    await waitFor(() => expect(calls.filter((c) => c.url.includes('/edit-request/decision'))).toHaveLength(1));
    // The decision names the request version the approver saw.
    expect(calls.find((c) => c.url.includes('/edit-request/decision'))!.body).toEqual({ action: 'approve', requestVersion: 3 });
  });

  it('a request changed after the approver opened it: 409 EDIT_REQUEST_CHANGED reloads it and says to review again', async () => {
    const pendingEdit = { status: 'pending' as const, kind: 'edit' as const, reason: 'Client moved the shoot', requestedAt: null, requestedById: 'sm1', requestedByName: 'Sam SM', changes: [], comment: null, commentAt: null, version: 3 };
    decisionError = { message: 'This request was updated after you opened it. Review it again.', code: 'EDIT_REQUEST_CHANGED' };
    await show({ rows: [{ ...base, rowId: 'r3', topic: 'Approved reel', rowStatus: 'approved', editable: true, pendingEdit }], permissions: { canEdit: false, canReview: true, readOnly: false }, people });
    const loadsBefore = calls.filter((c) => c.url.startsWith('/api/calendar-plans/grid?')).length;
    fireEvent.click(screen.getByRole('button', { name: 'Row details: Approved reel' }));
    const panel = await screen.findByRole('dialog', { name: 'Approved reel' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Approve edit' }));
    expect(await screen.findAllByText('This request was updated, review it again.')).not.toHaveLength(0);
    expect(calls.filter((c) => c.url.startsWith('/api/calendar-plans/grid?')).length).toBeGreaterThan(loadsBefore);
    decisionError = null;
  });

  it('the SM Manager edits an approved row by request: reason required, then sent with the change', async () => {
    role = 'sm_manager';
    saveHandler = () => ({ counts: { saved: 0, requested: 1 }, results: [{ clientKey: 'x', rowId: 'r3', status: 'edit_requested', cellErrors: {}, warnings: [], ignoredCells: [] }], plan: null, planCreated: false });
    const approvedRow: GridRow = {
      ...base, rowId: 'r3', topic: 'Approved reel', rowStatus: 'approved', editable: true,
      pendingEdit: { status: 'changes_requested', kind: 'edit', reason: 'Old reason here', requestedAt: null, requestedById: 'u1', requestedByName: 'User', changes: [], comment: 'Use the new writer', commentAt: null },
    };
    try {
      await show({ rows: [approvedRow], permissions: { canEdit: true, canReview: false, readOnly: false }, people });
      expect(screen.getAllByTestId('pending-edit-badge')[0]).toHaveTextContent('Edit changes requested');
      fireEvent.click(screen.getByRole('button', { name: 'Row details: Approved reel' }));
      const panel = await screen.findByRole('dialog', { name: 'Approved reel' });
      expect(within(panel).getByTestId('pending-edit')).toHaveTextContent('Use the new writer');
      expect(within(panel).getByRole('button', { name: 'Withdraw request' })).toBeInTheDocument();
      fireEvent.change(within(panel).getByLabelText('Topic'), { target: { value: 'Approved reel v2' } });
      fireEvent.click(within(panel).getByRole('button', { name: 'Send edit for approval' }));
      expect(await within(panel).findByText(/Give a reason of at least 10 characters/)).toBeInTheDocument();
      expect(calls.filter((c) => c.url === '/api/calendar-plans/grid/rows')).toHaveLength(0);
      fireEvent.change(within(panel).getByLabelText('Reason for the change'), { target: { value: 'The client renamed the series' } });
      fireEvent.click(within(panel).getByRole('button', { name: 'Send edit for approval' }));
      await waitFor(() => expect(calls.filter((c) => c.url === '/api/calendar-plans/grid/rows')).toHaveLength(1));
      const sent = calls.find((c) => c.url === '/api/calendar-plans/grid/rows')!.body;
      expect(sent).toMatchObject({ reason: 'The client renamed the series', rows: [{ rowId: 'r3', cells: { topic: 'Approved reel v2' } }] });
    } finally {
      role = 'creative_lead';
    }
  });

  it('whole-plan approval uses approve_all after confirmation', async () => {
    await show({ rows: [base, { ...base, rowId: 'r3', topic: 'Old approved', rowStatus: 'approved', editable: false }] });
    fireEvent.click(screen.getByRole('button', { name: 'Approve whole plan' }));
    const dlg = await screen.findByRole('alertdialog', { name: 'Approve the whole plan?' });
    expect(dlg.contains(document.activeElement)).toBe(true);
    fireEvent.click(within(dlg).getByRole('button', { name: 'Approve whole plan' }));
    await waitFor(() => expect(reviewCalls()).toHaveLength(1));
    expect(reviewCalls()[0].body).toEqual({ action: 'approve_all' });
  });

  it('rows the viewer added or submitted: no approve or send-back controls, whole-plan decisions off with a note (M4)', async () => {
    await show({ rows: [{ ...base, ownRow: true }, { ...base, rowId: 'r2', topic: 'Campus walk', ownRow: false }] });
    expect(screen.queryByLabelText('Select Founder reel for approval')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Select Campus walk for approval')).toBeInTheDocument();
    expect(screen.getByText('Yours')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve whole plan' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Request changes on plan/ })).toBeDisabled();
    expect(screen.getByTestId('own-rows-note')).toHaveTextContent('You added or submitted a waiting row: another approver decides it.');
  });

  it('whole-plan approval: rows another lead decided after the page loaded are reported (issue 1, phone path)', async () => {
    reviewResponse = { data: { decision: { summary: '1 approved', approved: ['r1'], changesRequested: [], alreadyDecided: [] } } };
    try {
      await show({ rows: [base, { ...base, rowId: 'r2', topic: 'Campus walk' }] });
      fireEvent.click(screen.getByRole('button', { name: 'Approve whole plan' }));
      const dlg = await screen.findByRole('alertdialog', { name: 'Approve the whole plan?' });
      fireEvent.click(within(dlg).getByRole('button', { name: 'Approve whole plan' }));
      expect(await screen.findByText('1 approved, 1 already decided by someone else since this page loaded.')).toBeInTheDocument();
    } finally {
      reviewResponse = { data: {} };
    }
  });

  it('rows another lead decided first are reported, not shown as a plain success (issue 1)', async () => {
    reviewResponse = { data: { decision: { summary: '1 approved, 1 already decided', alreadyDecided: [{ rowId: 'r3', topic: 'Old approved' }] } } };
    try {
      await show({ rows: [base, { ...base, rowId: 'r3', topic: 'Old approved', rowStatus: 'approved', editable: false }] });
      fireEvent.click(screen.getByRole('button', { name: 'Approve whole plan' }));
      const dlg = await screen.findByRole('alertdialog', { name: 'Approve the whole plan?' });
      fireEvent.click(within(dlg).getByRole('button', { name: 'Approve whole plan' }));
      expect(await screen.findByText('1 approved, 1 already decided. "Old approved" was already decided by someone else.')).toBeInTheDocument();
      expect(screen.queryByText('Plan approved.')).not.toBeInTheDocument();
    } finally {
      reviewResponse = { data: {} };
    }
  });
});

describe('Executive read-only grid', () => {
  it('hides editing, paste, delete, submit and review actions', async () => {
    role = 'creative_head';
    // The note names the calendar's configured plan approvers (from the API), not a role.
    await show({ permissions: { canEdit: false, canReview: false, readOnly: true }, planApprovers: ['Check Lead'] });
    expect(screen.getByText("Read-only view: Check Lead approves this calendar's plans.")).toBeInTheDocument();
    for (const name of [/Download Template/, /^Upload$/, /Submit for review/, /Approve selected/, /Approve whole plan/]) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
    expect(screen.queryByRole('link', { name: /Download Template/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Select .* for approval/)).not.toBeInTheDocument();

    // Paste does nothing.
    const table = screen.getByRole('table');
    await act(async () => {
      fireEvent.paste(table, { clipboardData: { getData: () => 'a\tb\r\nc\td' } });
    });
    expect(calls.some((c) => c.method === 'POST')).toBe(false);

    // Row panel opens read-only: no save or delete.
    fireEvent.click(screen.getByRole('button', { name: 'Row details: Founder reel' }));
    const panel = await screen.findByRole('dialog', { name: 'Founder reel' });
    expect(within(panel).queryByRole('button', { name: /Save row|Delete row|Approve row|Request changes/ })).not.toBeInTheDocument();
  });
});

describe('Phone view (360px)', () => {
  beforeEach(() => {
    role = 'sm_manager';
    mql = (q) => q.includes('639px') || q.includes('1023px');
  });

  it('shows rows as cards, adds a row through the row panel, and explains paste', async () => {
    saveHandler = (body) => ({
      calendar: 'sm', month: '2031-11', dryRun: false, planCreated: false, plan: grid().plan, paste: null,
      counts: { total: 1, saved: 1, valid: 0, invalid: 0, locked: 0 },
      results: [{ clientKey: body.rows[0].clientKey, rowId: 'r9', status: 'saved', cellErrors: {}, warnings: [], ignoredCells: [], row: { ...base, rowId: 'r9', rowStatus: 'draft', topic: 'Phone post', type: 'Static Post', stages: ['Content', 'Design', 'Post'] } }],
      warnings: [],
    });
    await show({ permissions: { canEdit: true, canReview: false, readOnly: false }, people, rows: [{ ...base, rowStatus: 'draft' }] });
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByText(/Paste from Excel works on a tablet or computer/)).toBeInTheDocument();
    const list = screen.getByRole('list', { name: /Rows for SM Calendar, 2031-11/ });
    expect(within(list).getByText('Founder reel')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Submit for review/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Add row' }));
    const panel = await screen.findByRole('dialog', { name: 'New row' });
    fireEvent.change(within(panel).getByLabelText('Posting date'), { target: { value: '2031-11-20' } });
    fireEvent.change(within(panel).getByLabelText('Topic'), { target: { value: 'Phone post' } });
    fireEvent.change(within(panel).getByLabelText('Type'), { target: { value: 'Static Post' } });
    fireEvent.change(within(panel).getByLabelText('Design owner'), { target: { value: 'p-designer' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Save row' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/calendar-plans/grid/rows')).toBe(true));
    const sent = calls.find((c) => c.url === '/api/calendar-plans/grid/rows')!.body.rows[0];
    expect(sent.rowId).toBeNull();
    expect(sent.cells).toMatchObject({ postingDate: '2031-11-20', topic: 'Phone post', type: 'Static Post', typeExact: true, designOwnerId: 'p-designer' });
    expect(await screen.findByText('Phone post')).toBeInTheDocument();
  });

  it('edits an existing row from its card', async () => {
    saveHandler = (body) => ({
      calendar: 'sm', month: '2031-11', dryRun: false, planCreated: false, plan: grid().plan, paste: null,
      counts: { total: 1, saved: 0, valid: 0, invalid: 1, locked: 0 },
      results: [{ clientKey: body.rows[0].clientKey, rowId: 'r1', status: 'invalid', cellErrors: { postingDate: ['"03/04/2031" could be 3 Apr 2031 or 4 Mar 2031.'] }, warnings: [], ignoredCells: [] }],
      warnings: [],
    });
    await show({ permissions: { canEdit: true, canReview: false, readOnly: false }, people, rows: [{ ...base, rowStatus: 'draft' }] });
    fireEvent.click(screen.getByRole('button', { name: 'Edit row: Founder reel' }));
    const panel = await screen.findByRole('dialog', { name: 'Founder reel' });
    fireEvent.change(within(panel).getByLabelText('Topic'), { target: { value: 'Founder reel v2' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Save row' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/calendar-plans/grid/rows')).toBe(true));
    expect(calls.find((c) => c.url === '/api/calendar-plans/grid/rows')!.body.rows[0]).toEqual({ clientKey: 'r1', rowId: 'r1', cells: { topic: 'Founder reel v2' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Cancel' }));
    // The card shows the problem in words.
    expect(await screen.findByRole('list', { name: 'Problems in row 1' })).toHaveTextContent(/Posting Date: .*could be 3 Apr 2031/);
  });
});

describe('Accessible names and cell errors', () => {
  it('names the table, each row and each cell; failed cells show a visible, linked error', async () => {
    role = 'sm_manager';
    saveHandler = (body) => ({
      calendar: 'sm', month: '2031-11', dryRun: false, planCreated: false, plan: grid().plan, paste: null,
      counts: { total: 1, saved: 0, valid: 0, invalid: 1, locked: 0 },
      results: [{ clientKey: body.rows[0].clientKey, rowId: 'r1', status: 'invalid', cellErrors: { editOwner: ['No active person is named exactly "Nobody".'] }, warnings: [], ignoredCells: [] }],
      warnings: [],
    });
    await show({ permissions: { canEdit: true, canReview: false, readOnly: false }, people, rows: [{ ...base, rowStatus: 'draft' }] });
    expect(screen.getByRole('table', { name: 'Plan grid for SM Calendar, 2031-11' })).toBeInTheDocument();
    expect(screen.getByRole('rowheader', { name: /Row 1: Founder reel/ })).toBeInTheDocument();
    const edit = screen.getByRole('combobox', { name: 'Edit Owner, row 1, Founder reel' });
    fireEvent.change(edit, { target: { value: 'p-editor' } });
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Edit Owner, row 1, Founder reel' })).toHaveAttribute('aria-invalid', 'true'));
    const cell = screen.getByRole('combobox', { name: 'Edit Owner, row 1, Founder reel' });
    expect(cell).toHaveAccessibleDescription(/No active person is named exactly "Nobody"/);
    const visible = document.getElementById(cell.getAttribute('aria-describedby')!)!;
    expect(visible).toBeVisible();
    expect(visible.className).not.toMatch(/sr-only/);
  });
});

describe('Plans waiting for approval (Feedback page)', () => {

  it('monthly plans: admin (backup reviewer) and the Creative Manager get the review link, and no review buttons here', async () => {
    approvalPlans = monthlyApprovalPlans;
    for (const r of ['admin', 'creative_lead']) {
      role = r;
      const { unmount } = render(
        <MemoryRouter>
          <PlansApprovalTab />
        </MemoryRouter>
      );
      await screen.findByRole('button', { name: /PLAN-2031-11-001/ });
      expect(await screen.findByRole('button', { name: 'Review in plan grid' })).toBeInTheDocument();
      expect(screen.getByText('Monthly plans are reviewed row by row in the plan grid.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Approve All Rows|Approve Selected|Request Changes/ })).not.toBeInTheDocument();
      unmount();
    }
  });

  it('individual plans (not in the grid) keep their review here, for the leads and admin', async () => {
    approvalPlans = individualApprovalPlans;
    role = 'creative_lead';
    const { unmount } = render(
      <MemoryRouter>
        <PlansApprovalTab />
      </MemoryRouter>
    );
    await screen.findByRole('button', { name: /PLAN-2031-11-002/ });
    expect(await screen.findByRole('button', { name: 'Approve All Rows' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /in plan grid/ })).not.toBeInTheDocument();
    unmount();
    // Admin is a backup reviewer (Phase 12b): the same review buttons.
    role = 'admin';
    const admin = render(
      <MemoryRouter>
        <PlansApprovalTab />
      </MemoryRouter>
    );
    await screen.findByRole('button', { name: /PLAN-2031-11-002/ });
    expect(await screen.findByRole('button', { name: 'Approve All Rows' })).toBeInTheDocument();
    admin.unmount();
    // A read-only head sees the plan, with no review buttons.
    role = 'creative_head';
    render(
      <MemoryRouter>
        <PlansApprovalTab />
      </MemoryRouter>
    );
    await screen.findByRole('button', { name: /PLAN-2031-11-002/ });
    expect(await screen.findByText('Only a Creative Manager, a Marketing Growth Manager or an Admin can approve or return plan rows.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve All Rows' })).not.toBeInTheDocument();
  });
});
