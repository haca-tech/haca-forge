import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { PLAN_GRID_DISPLAY_COLUMNS, DELIVERABLE_TYPE_KEYS, PLAN_GRID_COLUMNS } from '@mmp/shared';
import { PlanGrid } from '../PlanGrid';
import { PLANNING_COLUMNS, PROGRESS_COLUMNS } from '../columns';
import { calculateDueDateString, buildDefaultSteps, applyPostingDateChange, setStepDueDate, validateRowSteps } from '../../planRowSteps';
import type { GridData, GridRow } from '../types';

const calls: { url: string; method: string; body: any }[] = [];
let gridResponse: GridData;
let saveHandler: (body: any) => any;
let autofillHandler: (body: any) => any = () => ({ stages: [] });
let workloadPeople: any[] = [];
// What DELETE /rows/:rowId answers (editRequested for an approved row).
let deleteAnswer: Record<string, unknown> = { editRequested: false };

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
      if (url === '/api/calendar-plans/grid/rows' || url === '/api/calendar-plans/grid/upload') return { data: saveHandler(body) };
      if (url.endsWith('/autofill')) return { data: autofillHandler(body) };
      if (url.startsWith('/api/calendar-plans/working-copy/upload')) {
        return { data: { workingCopy: { version: 1, fileName: 'plan.xlsx', planId: 'plan1', rows: [{ key: 'up-1', cells: { topic: 'From file', postingDate: '2 Dec, 2031', type: 'Reel' }, origin: 'upload' }] }, added: 1 } };
      }
      if (url.startsWith('/api/calendar-plans/working-copy')) return { data: method === 'GET' ? null : { version: 1, fileName: '', planId: null, rows: body?.rows || [] } };
      if (url === '/api/workload') return { data: { bands: { available: 0, busy: 0, over: 0 }, people: workloadPeople, jobRoles: [], canEditLimit: true } };
      if (method === 'DELETE' && /\/rows\/[^/]+$/.test(url)) return { data: deleteAnswer };
      return { data: {} };
    }),
  };
});

const people = [
  { _id: 'p-writer', name: 'Asha Writer', role: 'executive', workPreferences: ['Script', 'Content'] },
  { _id: 'p-editor', name: 'Ravi Editor', role: 'executive', workPreferences: ['Edit'] },
  { _id: 'p-designer', name: 'Dia Designer', role: 'executive', workPreferences: ['Design'] },
  { _id: 'p-poster', name: 'Pia Poster', role: 'executive', workPreferences: ['Post'] },
];

const reel: GridRow = {
  rowId: 'r1', rowStatus: 'draft', editable: true, postingDate: '2031-11-12', topic: 'Founder reel', type: 'Reel',
  scriptStatus: '', scriptDoneDate: '', scriptOwner: 'Asha Writer', shootStatus: '', shootDoneDate: '', shootOwner: '',
  editStatus: '', editDoneDate: '', editOwner: 'Ravi Editor', approvalStatus: '', approvalDate: '', publishedDate: '',
  postingOwner: 'Pia Poster', turnaroundDays: null, remarks: 'Campus', brief: 'Brief text', publishTime: '18:00', contentLink: '',
  reviewFeedback: '', stepDeadlines: { Script: '2031-11-04', Shoot: '2031-11-07', Edit: '2031-11-10', Post: '2031-11-12' },
  ownerSources: { Script: { owner: 'manual', deadline: 'auto' }, Shoot: { owner: 'suggested', deadline: 'auto' }, Edit: { owner: 'suggested', deadline: 'manual' }, Post: { owner: 'suggested', deadline: 'auto' } },
  ownerIds: { Script: 'p-writer', Shoot: null, Edit: 'p-editor', Post: 'p-poster' },
  contentOwner: '', designOwner: '', contentStatus: 'N/A', designStatus: 'N/A', needsScript: true, needsShoot: true,
  programOrEvent: '', referenceLink: '', priority: 'Normal', sourceVideoLink: '', pipeline: 'reel_a', stages: ['Script', 'Shoot', 'Edit', 'Post'],
};
const staticRow: GridRow = {
  ...reel, rowId: 'r2', topic: 'Admissions post', type: 'Static Post', scriptOwner: '', editOwner: '', contentOwner: 'Asha Writer', designOwner: '',
  scriptStatus: 'N/A', shootStatus: 'N/A', editStatus: 'N/A', pipeline: 'design', stages: ['Content', 'Design', 'Post'],
  ownerIds: { Content: 'p-writer', Design: null, Post: 'p-poster' },
  ownerSources: { Content: { owner: 'manual', deadline: 'auto' }, Design: { owner: 'suggested', deadline: 'auto' }, Post: { owner: 'suggested', deadline: 'auto' } },
  stepDeadlines: { Content: '2031-11-11', Design: '2031-11-14', Post: '2031-11-16' }, postingDate: '2031-11-16',
};
const approvedRow: GridRow = { ...reel, rowId: 'r3', topic: 'Approved reel', rowStatus: 'approved', editable: false, scriptStatus: 'Approved', scriptDoneDate: '2031-11-03', turnaroundDays: 9 };

const baseGrid = (over: Partial<GridData> = {}): GridData => ({
  calendar: 'sm', month: '2031-11', columns: PLAN_GRID_COLUMNS, displayColumns: PLAN_GRID_DISPLAY_COLUMNS, types: [...DELIVERABLE_TYPE_KEYS],
  plans: [{ _id: 'plan1', code: 'PLAN-2031-11-001', title: 'SM November 2031', status: 'Draft', rowCount: 2, periodStart: '', periodEnd: '', periodIssue: null }],
  selectionRequired: false,
  plan: { _id: 'plan1', code: 'PLAN-2031-11-001', title: 'SM November 2031', status: 'Draft', rowCount: 2, periodStart: '', periodEnd: '', periodIssue: null },
  rows: [reel, staticRow],
  permissions: { canEdit: true, canReview: false, readOnly: false },
  people,
  ...over,
});
const okResponse = (results: any[], extra: any = {}) => ({
  calendar: 'sm', month: '2031-11', dryRun: false, planCreated: false, plan: baseGrid().plan, paste: null,
  counts: { total: results.length, saved: results.filter((r) => r.status === 'saved').length, valid: results.filter((r) => r.status === 'valid').length, invalid: results.filter((r) => r.status === 'invalid').length, locked: 0 },
  results, warnings: [], ...extra,
});
const gridCalls = () => calls.filter((c) => c.url === '/api/calendar-plans/grid/rows');

const renderGrid = async (over: Partial<GridData> = {}) => {
  gridResponse = baseGrid(over);
  render(<PlanGrid initialCalendar="sm" initialMonth="2031-11" onClose={vi.fn()} />);
  await screen.findByRole('table');
  await waitFor(() => expect(screen.queryByText('Loading…')).not.toBeInTheDocument());
};

beforeEach(() => {
  // These tests cover the detailed (one column per step) view; the simple view has its own test.
  const store: Record<string, string> = { 'planGrid.view': 'detailed', 'planGrid.reviewLayout': 'grid' };
  vi.stubGlobal('localStorage', { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; }, removeItem: (k: string) => { delete store[k]; } });
  calls.length = 0;
  saveHandler = () => okResponse([]);
  autofillHandler = () => ({ stages: [] });
});

describe('1. Default planning view and hidden Progress view', () => {
  it('simple view (the default): plan fields plus one Team & deadlines cell that opens the row details; Detailed view brings the step columns back', async () => {
    localStorage.setItem('planGrid.view', 'simple');
    await renderGrid();
    const headers = screen.getAllByRole('columnheader').map((h) => (h.textContent || '').split(':')[0]);
    expect(headers).toEqual(['#', 'Posting Date', 'Topic', 'Type', 'Workflow', 'Brief', 'Team & deadlines', 'Status', 'Actions']);
    expect(screen.getByRole('button', { name: 'Row details: Founder reel' })).toBeInTheDocument();
    expect(screen.getByRole('rowheader', { name: /Row 1: Founder reel, Draft/ })).toBeInTheDocument();
    expect(screen.queryByLabelText('Edit Owner, row 1, Founder reel')).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: 'Script / Content' })).not.toBeInTheDocument();

    const team = screen.getByRole('button', { name: /^Team and deadlines, row 1, Founder reel: / });
    expect(team).toHaveAccessibleName(/Edit: /);
    fireEvent.click(team);
    expect(await screen.findByRole('dialog', { name: 'Founder reel' })).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Founder reel' })).getAllByRole('button', { name: /close|cancel/i })[0]);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Founder reel' })).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Detailed view' }));
    expect(screen.getByLabelText('Edit Owner, row 1, Founder reel')).toBeInTheDocument();
    expect(localStorage.getItem('planGrid.view')).toBe('detailed');
  });

  it('shows the planning columns in order: Workflow next to Type, one Script / Content group, no status columns', async () => {
    await renderGrid();
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent || '');
    const expected = ['Posting Date', 'Topic', 'Type', 'Workflow', 'Brief', 'Script / Content Owner', 'Script / Content Deadline', 'Design Owner', 'Design Deadline', 'Shoot Owner', 'Shoot Deadline', 'Edit Owner', 'Edit Deadline', 'Posting Owner', 'Posting Deadline', 'Content Link', 'Remarks'];
    expect(PLANNING_COLUMNS.map((c) => c.header)).toEqual(expected);
    // A header with help reads "Header: help" (the help is screen-reader text).
    const positions = expected.map((h) => headers.findIndex((x) => x === h || x.startsWith(`${h}:`)));
    expect(screen.getByRole('columnheader', { name: 'Script / Content' })).toBeInTheDocument();
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    for (const gone of ['Publish Time', 'Content Owner', 'Script Status', 'Approval Status', 'Turnaround (Days)']) expect(headers).not.toContain(gone);
    // No per-group hide controls.
    expect(screen.queryByRole('button', { name: /hide columns|collapsed/i })).not.toBeInTheDocument();
    // No approved rows yet, so no Progress view to offer.
    expect(screen.queryByRole('button', { name: /Show progress/ })).not.toBeInTheDocument();
  });

  it('keeps all Excel progress columns behind one Show progress button once rows are approved', async () => {
    await renderGrid({ rows: [reel, approvedRow] });
    const toggle = screen.getByRole('button', { name: 'Show progress' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('columnheader', { name: /Script Status/ })).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Hide progress' })).toHaveAttribute('aria-pressed', 'true');
    for (const c of PROGRESS_COLUMNS) expect(screen.getByRole('columnheader', { name: new RegExp(`^${c.header.replace(/[()]/g, '\\$&')}`) })).toBeInTheDocument();
    expect(PROGRESS_COLUMNS).toHaveLength(10);
    expect(screen.getByRole('columnheader', { name: /Turnaround \(Days\).*row approval to publishing/ })).toBeInTheDocument();
  });

  it('Script / Content shows Script for reels and Content for design rows; unused steps read "Not needed"', async () => {
    await renderGrid();
    // Same column group: the reel's Script owner and the static post's Content owner.
    expect(screen.getByLabelText('Script / Content Owner, row 1, Founder reel')).toHaveValue('p-writer');
    expect(screen.getByLabelText('Script / Content Owner, row 2, Admissions post')).toHaveValue('p-writer');
    expect(screen.getByLabelText('Script / Content Deadline, row 2, Admissions post, automatic')).toHaveValue('2031-11-11');
    // Static post: no Shoot or Edit step, so those cells have no inputs and read "Not needed".
    expect(screen.queryByLabelText('Shoot Owner, row 2, Admissions post')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Edit Deadline, row 2/)).not.toBeInTheDocument();
    expect(screen.getAllByText(/workflow has no Shoot step/).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Not needed').length).toBeGreaterThanOrEqual(4);
    expect(screen.queryByText('N/A')).not.toBeInTheDocument();
    // Its Design owner is missing.
    expect(screen.getByRole('rowheader', { name: /Row 2: Admissions post.*Needs attention: Design owner/ })).toBeInTheDocument();
    expect(screen.getByRole('rowheader', { name: /Row 1: Founder reel.*Needs attention: Shoot owner/ })).toBeInTheDocument();
  });
});

describe('2. Deadline calculation and manual override', () => {
  it('uses the Add Row offsets, in UTC (no day lost in IST), and keeps manual deadlines when the date moves', () => {
    expect(calculateDueDateString('2031-11-12', 8)).toBe('2031-11-04');
    expect(calculateDueDateString('2031-03-01', 2)).toBe('2031-02-27');
    const steps = buildDefaultSteps('Reel', true, true, '2031-11-12', people);
    expect(steps.map((s) => `${s.stageKey}:${s.dueDate}:${s.dueDateSource}`)).toEqual([
      'Script:2031-11-04:auto', 'Shoot:2031-11-07:auto', 'Edit:2031-11-10:auto', 'Post:2031-11-12:auto',
    ]);
    const manual = setStepDueDate(steps, 'Edit', '2031-11-09');
    const moved = applyPostingDateChange(manual, '2031-11-20');
    expect(moved.map((s) => `${s.stageKey}:${s.dueDate}:${s.dueDateSource}`)).toEqual([
      'Script:2031-11-12:auto', 'Shoot:2031-11-15:auto', 'Edit:2031-11-09:manual', 'Post:2031-11-20:auto',
    ]);
  });

  it('shows "Set by you" on edited deadlines and saves a changed deadline', async () => {
    saveHandler = (body) => okResponse([{ clientKey: body.rows[0].clientKey, rowId: 'r1', status: 'saved', cellErrors: {}, warnings: [], ignoredCells: [], row: reel }]);
    await renderGrid();
    const edit = screen.getByLabelText('Edit Deadline, row 1, Founder reel, set by you');
    expect(edit).toHaveValue('2031-11-10');
    expect(screen.getByLabelText('Script / Content Deadline, row 1, Founder reel, automatic')).toHaveValue('2031-11-04');
    expect(screen.getAllByText('Set by you').length).toBeGreaterThan(0);
    fireEvent.change(edit, { target: { value: '2031-11-09' } });
    fireEvent.blur(edit);
    await waitFor(() => expect(gridCalls()).toHaveLength(1));
    expect(gridCalls()[0].body.rows[0]).toEqual({ clientKey: 'r1', rowId: 'r1', cells: { deadlines: { Edit: '2031-11-09' } } });
  });
});

describe('3. Calendar date selection', () => {
  it('Posting Date and step deadlines are native date pickers that save the picked date', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      saveHandler = (body) => okResponse([{ clientKey: body.rows[0].clientKey, rowId: 'r1', status: 'saved', cellErrors: {}, warnings: [], ignoredCells: [], row: reel }]);
      await renderGrid();
      const date = screen.getByLabelText('Posting Date, row 1, Founder reel');
      expect(date).toHaveAttribute('type', 'date');
      expect(screen.getByLabelText('Posting Deadline, row 1, Founder reel, automatic')).toHaveAttribute('type', 'date');
      fireEvent.change(date, { target: { value: '2031-11-14' } }); // picked from the calendar, no blur
      await act(async () => {
        vi.advanceTimersByTime(800);
      });
      await waitFor(() => expect(gridCalls()).toHaveLength(1));
      expect(gridCalls()[0].body.rows[0].cells).toEqual({ postingDate: '2031-11-14' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('a date pasted the Excel way into a date cell is read with the grid month', async () => {
    saveHandler = (body) => okResponse([{ clientKey: body.rows[0].clientKey, rowId: 'r1', status: 'saved', cellErrors: {}, warnings: [], ignoredCells: [], row: reel }]);
    await renderGrid();
    const date = screen.getByLabelText('Posting Date, row 1, Founder reel');
    await act(async () => {
      fireEvent.paste(date, { clipboardData: { getData: () => '05/11/2031' } });
    });
    await waitFor(() => expect(gridCalls()).toHaveLength(1));
    expect(gridCalls()[0].body.rows[0].cells).toEqual({ postingDate: '2031-11-05' });
  });

  it('keyboard: Enter in a date cell moves to the same column in the next row', async () => {
    await renderGrid();
    const first = screen.getByLabelText('Posting Date, row 1, Founder reel');
    first.focus();
    fireEvent.keyDown(first, { key: 'Enter' });
    expect(document.activeElement).toBe(screen.getByLabelText('Posting Date, row 2, Admissions post'));
  });
});

describe('4. Content and Design owners in the row panel', () => {
  it('shows Content, Design and Posting steps for a design row, flags the missing Design owner, and saves the choice', async () => {
    saveHandler = (body) => okResponse([{ clientKey: body.rows[0].clientKey, rowId: 'r2', status: 'saved', cellErrors: {}, warnings: [], ignoredCells: [], row: staticRow }]);
    await renderGrid();
    fireEvent.click(screen.getByRole('button', { name: 'Row details: Admissions post' }));
    const panel = await screen.findByRole('dialog', { name: 'Admissions post' });
    const steps = within(panel).getByRole('group', { name: /Steps & Deadlines/ });
    expect(within(steps).getByText('Needs attention')).toBeInTheDocument();
    expect(within(steps).getByText(/Missing: Design owner/)).toBeInTheDocument();
    expect(within(steps).getByLabelText('Content owner')).toHaveValue('p-writer');
    expect(within(steps).getByLabelText('Design deadline')).toHaveValue('2031-11-14');
    expect(within(steps).queryByLabelText('Script owner')).not.toBeInTheDocument();
    fireEvent.change(within(steps).getByLabelText('Design owner'), { target: { value: 'p-designer' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Save row' }));
    await waitFor(() => expect(gridCalls()).toHaveLength(1));
    expect(gridCalls()[0].body.rows[0]).toEqual({ clientKey: 'r2', rowId: 'r2', cells: { designOwnerId: 'p-designer' } });
  });
});

describe('5. Add Row parity', () => {
  it('Add row opens the full row form with the Add Row steps, suggestions from the same autofill endpoint, and the same checks', async () => {
    autofillHandler = (body) => ({
      stages:
        body.type === 'Reel'
          ? [
              { stageKey: 'Script', ownerId: 'p-writer', ownerName: 'Asha Writer', dueDate: '2031-11-12', reason: 'Lowest workload' },
              { stageKey: 'Edit', ownerId: 'p-editor', ownerName: 'Ravi Editor', dueDate: '2031-11-18', reason: 'Lowest workload' },
            ]
          : [],
    });
    saveHandler = (body) => okResponse([{ clientKey: body.rows[0].clientKey, rowId: 'r9', status: 'saved', cellErrors: {}, warnings: [], ignoredCells: [], row: { ...reel, rowId: 'r9', topic: 'New reel' } }]);
    await renderGrid();
    fireEvent.click(screen.getByRole('button', { name: 'Add row' }));
    const panel = await screen.findByRole('dialog', { name: 'New row' });
    // Same required checks as the Add Row form.
    fireEvent.click(within(panel).getByRole('button', { name: 'Save row' }));
    expect(within(panel).getByText('Posting date is required.')).toBeInTheDocument();
    expect(gridCalls()).toHaveLength(0);
    // No publish time: nothing uses it (the server keeps its 18:00 default).
    expect(within(panel).queryByLabelText(/publish time/i)).toBeNull();

    fireEvent.change(within(panel).getByLabelText('Posting date'), { target: { value: '2031-11-20' } });
    fireEvent.change(within(panel).getByLabelText('Topic'), { target: { value: 'New reel' } });
    fireEvent.change(within(panel).getByLabelText('Type'), { target: { value: 'Reel' } });
    await waitFor(() => expect(calls.some((c) => c.url === '/api/calendar-plans/plan1/rows/autofill')).toBe(true));
    const af = calls.find((c) => c.url === '/api/calendar-plans/plan1/rows/autofill')!.body;
    expect(af).toEqual({ type: 'Reel', postingDate: '2031-11-20', needsScript: true, needsShoot: true, needsContent: true });
    // Steps and automatic deadlines exactly as the Add Row form builds them.
    expect(within(panel).getByLabelText('Shoot deadline')).toHaveValue('2031-11-15');
    expect(within(panel).getByLabelText('Posting deadline')).toHaveValue('2031-11-20');
    await waitFor(() => expect(within(panel).getByLabelText('Script owner')).toHaveValue('p-writer'));

    // The Add Row form's deadline rule: a step after the publish date blocks saving.
    fireEvent.change(within(panel).getByLabelText('Edit deadline'), { target: { value: '2031-11-22' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Save row' }));
    expect(within(panel).getByText('Edit deadline is scheduled after posting date F.')).toBeInTheDocument();
    expect(gridCalls()).toHaveLength(0);

    fireEvent.change(within(panel).getByLabelText('Edit deadline'), { target: { value: '2031-11-17' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Save row' }));
    await waitFor(() => expect(gridCalls()).toHaveLength(1));
    const sent = gridCalls()[0].body.rows[0];
    expect(sent.rowId).toBeNull();
    // Only what the user set is sent; suggestions and automatic dates are recalculated by the same rules on save.
    expect(sent.cells).toMatchObject({ postingDate: '2031-11-20', topic: 'New reel', type: 'Reel', typeExact: true, deadlines: { Edit: '2031-11-17' } });
    expect(sent.cells.scriptOwnerId).toBeUndefined();
    expect(sent.cells.publishTime).toBeUndefined();
  });

  it('the shared checks are the Add Row form checks', () => {
    const steps = setStepDueDate(buildDefaultSteps('Reel', true, true, '2031-11-20', people), 'Script', '2031-11-16');
    const { errors } = validateRowSteps({ steps, postingDate: '2031-11-20', type: 'Reel', needsShoot: true, sourceVideoLink: '', members: people });
    // Script set after Shoot: the shared rule flags the step that comes out of order.
    expect(errors.Shoot).toBe('Shoot deadline must be later than or equal to preceding stage deadline.');
    const noShoot = validateRowSteps({ steps: buildDefaultSteps('Reel', false, false, '2031-11-20', people), postingDate: '2031-11-20', type: 'Reel', needsShoot: false, sourceVideoLink: '', members: people });
    expect(noShoot.errors.sourceVideoLink).toMatch(/Edit only needs a source video link/);
    const notDrive = validateRowSteps({ steps: buildDefaultSteps('Reel', false, false, '2031-11-20', people), postingDate: '2031-11-20', type: 'Reel', needsShoot: false, sourceVideoLink: 'http://vimeo.com/1', members: people });
    expect(notDrive.errors.sourceVideoLink).toMatch(/https link/);
    const zoho = validateRowSteps({ steps: buildDefaultSteps('Reel', false, false, '2031-11-20', people), postingDate: '2031-11-20', type: 'Reel', needsShoot: false, sourceVideoLink: 'https://zoho.link/abc', members: people });
    expect(zoho.errors.sourceVideoLink).toBeUndefined();
    const drive = validateRowSteps({ steps: buildDefaultSteps('Reel', false, false, '2031-11-20', people), postingDate: '2031-11-20', type: 'Reel', needsShoot: false, sourceVideoLink: 'https://drive.google.com/file/d/x', members: people });
    expect(drive.errors.sourceVideoLink).toBeUndefined();
  });

  it('a row typed straight into the grid saves once date, topic and type are filled', async () => {
    saveHandler = (body) => okResponse([{ clientKey: body.rows[0].clientKey, rowId: 'r3', status: 'saved', cellErrors: {}, warnings: [], ignoredCells: [], row: { ...staticRow, rowId: 'r3', topic: 'New post' } }]);
    await renderGrid();
    const date = screen.getByLabelText('Posting Date, row 3');
    fireEvent.change(date, { target: { value: '2031-11-20' } });
    fireEvent.blur(date);
    const topic = screen.getByLabelText('Topic, row 3');
    fireEvent.change(topic, { target: { value: 'New post' } });
    fireEvent.blur(topic);
    expect(gridCalls()).toHaveLength(0);
    fireEvent.change(screen.getByLabelText('Type, row 3'), { target: { value: 'Poster' } });
    await waitFor(() => expect(gridCalls()).toHaveLength(1));
    expect(gridCalls()[0].body.rows[0].cells).toMatchObject({ postingDate: '2031-11-20', topic: 'New post', type: 'Poster', typeExact: true });
  });
});

describe('6. Paste after the UI changes', () => {
  const pasteResult = (body: any) =>
    okResponse(
      body.rows.map((r: any, i: number) =>
        i === 0
          ? { clientKey: r.clientKey, rowId: null, status: body.dryRun ? 'valid' : 'saved', cellErrors: {}, warnings: [], ignoredCells: ['scriptStatus'], resolved: { postingDate: { input: '05/11/2031', value: '2031-11-05', byMonth: true }, type: { input: 'Poster', value: 'Static Post' } }, row: body.dryRun ? undefined : { ...staticRow, rowId: 'r9', topic: 'Pasted one' } }
          : { clientKey: r.clientKey, rowId: null, status: 'invalid', cellErrors: { editOwner: ['No active person is named exactly "Nobody".'] }, warnings: [], ignoredCells: [] }
      ),
      { dryRun: Boolean(body.dryRun) }
    );

  it('Paste from Excel is its own action: pasted rows go into the working copy (nothing saved to the plan yet)', async () => {
    saveHandler = pasteResult;
    await renderGrid();
    fireEvent.click(screen.getByRole('button', { name: 'Paste from Excel' }));
    const dlg = await screen.findByRole('dialog', { name: 'Paste from Excel' });
    expect(document.activeElement).toBe(within(dlg).getByLabelText('Excel rows'));
    fireEvent.change(within(dlg).getByLabelText('Excel rows'), {
      target: { value: 'Posting Date\tTopic\tType\tScript Status\r\n05/11/2031\tPasted one\tPoster\tDone\r\n20 Nov, 2031\tPasted two\tReel\t' },
    });
    fireEvent.click(within(dlg).getByRole('button', { name: 'Check rows' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText(/2 rows added to your working copy/)).toBeInTheDocument();
    expect(screen.getByDisplayValue('Pasted one')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Pasted two')).toBeInTheDocument();
    expect(gridCalls()).toHaveLength(0);
    // Saved to the working copy shortly after (autosave), with the cells as pasted.
    await waitFor(() => expect(calls.some((c) => c.url === '/api/calendar-plans/working-copy' && c.method === 'PUT')).toBe(true), { timeout: 3000 });
    const put = calls.filter((c) => c.url === '/api/calendar-plans/working-copy' && c.method === 'PUT').pop()!;
    expect(put.body.rows.map((r: any) => [r.origin, r.cells.topic])).toEqual([['paste', 'Pasted one'], ['paste', 'Pasted two']]);
    expect(put.body.rows[0].cells).toMatchObject({ postingDate: '05/11/2031', type: 'Poster', scriptStatus: 'Done' });
  });

  it('several Excel rows pasted on Topic are placed from that column', async () => {
    saveHandler = pasteResult;
    await renderGrid();
    await act(async () => {
      fireEvent.paste(screen.getByLabelText('Topic, row 3'), { clipboardData: { getData: () => 'Pasted one\tPoster\r\nPasted two\tReel' } });
    });
    await screen.findByRole('dialog', { name: 'Check pasted rows' });
    expect(gridCalls()[0].body.rows.map((r: any) => r.cells)).toEqual([{ topic: 'Pasted one', type: 'Poster' }, { topic: 'Pasted two', type: 'Reel' }]);
  });

  it('several rows pasted on a non-Excel column point to Paste from Excel', async () => {
    await renderGrid();
    await act(async () => {
      fireEvent.paste(screen.getByLabelText('Brief, row 1, Founder reel'), { clipboardData: { getData: () => 'a\tb\r\nc\td' } });
    });
    expect(screen.getByRole('alert')).toHaveTextContent(/use “Paste from Excel”/);
    expect(gridCalls()).toHaveLength(0);
  });
});

describe('Grid basics kept from PG-2', () => {
  it('shows a cell error on the cell, named for screen readers', async () => {
    saveHandler = (body) => okResponse([{ clientKey: body.rows[0].clientKey, rowId: 'r1', status: 'invalid', cellErrors: { topic: ['Topic is required.'] }, warnings: [], ignoredCells: [] }]);
    await renderGrid();
    const topic = screen.getByLabelText('Topic, row 1, Founder reel');
    fireEvent.change(topic, { target: { value: '' } });
    fireEvent.blur(topic);
    await waitFor(() => expect(screen.getByLabelText('Topic, row 1, Founder reel')).toHaveAttribute('aria-invalid', 'true'));
    expect(screen.getByLabelText('Topic, row 1, Founder reel')).toHaveAccessibleDescription(/Topic is required/);
  });

  it('a month with several plans asks for a choice and does not allow editing until one is chosen', async () => {
    const p = baseGrid().plans[0];
    await renderGrid({ plans: [p, { ...p, _id: 'plan2', code: 'PLAN-2031-11-002' }], plan: null, rows: [], selectionRequired: true });
    expect(screen.getByLabelText('Plan for this month')).toBeInTheDocument();
    expect(screen.queryByLabelText('Posting Date, row 1')).not.toBeInTheDocument();
  });

  it('owner options show load; an auto-picked owner shows its reason, and an over-limit pick a warning chip', async () => {
    workloadPeople = [
      { _id: 'p-editor', name: 'Ravi Editor', role: 'executive', jobRole: 'Video Editor', inProgress: 2, dueThisWeek: 5, limit: 4, band: 'Over', nextDue: null },
      { _id: 'p-writer', name: 'Asha Writer', role: 'executive', jobRole: 'Writer', inProgress: 0, dueThisWeek: 1, limit: 4, band: 'Available', nextDue: null },
    ];
    await renderGrid({
      rows: [{ ...reel, ownerSources: { ...reel.ownerSources, Edit: { owner: 'suggested', deadline: 'auto', reason: 'Fewest due this week (4), 2 in progress', warning: 'Over limit: Ravi has 5 due this week.' } } }, staticRow],
    });
    const select = screen.getByLabelText('Edit Owner, row 1, Founder reel');
    await waitFor(() => expect(within(select).getByRole('option', { name: /Ravi Editor/ }).textContent).toBe('Ravi Editor — 🔴 5 due this week · over limit'));
    // Over-limit people stay selectable.
    expect(within(select).getByRole('option', { name: /Ravi Editor/ })).not.toBeDisabled();
    // Closed, the cell shows only the band dot and the name (it fits the column).
    const closed = select.parentElement!.querySelector('[data-testid="owner-closed-label"]')!;
    expect(closed.textContent).toBe('🔴 Ravi Editor');
    expect(closed.textContent).not.toMatch(/due this week/);
    const cell = select.parentElement!.parentElement!;
    expect(within(cell).getByTestId('auto-chip')).toHaveAttribute('title', 'Suggested by autofill: Fewest due this week (4), 2 in progress. Pick a person to fix it.');
    expect(within(cell).getByTestId('over-limit-chip')).toHaveAttribute('title', 'Over limit: Ravi has 5 due this week.');
    workloadPeople = [];
  });

  it('owner picked from the list is sent by id; "Auto-assign" clears it back to autofill', async () => {
    saveHandler = (body) => okResponse([{ clientKey: body.rows[0].clientKey, rowId: 'r1', status: 'saved', cellErrors: {}, warnings: [], ignoredCells: [], row: reel }]);
    await renderGrid();
    fireEvent.change(screen.getByLabelText('Edit Owner, row 1, Founder reel'), { target: { value: 'p-editor' } });
    await waitFor(() => expect(gridCalls()).toHaveLength(1));
    expect(gridCalls()[0].body.rows[0]).toMatchObject({ rowId: 'r1', cells: { editOwnerId: 'p-editor' } });
    fireEvent.change(screen.getByLabelText('Edit Owner, row 1, Founder reel'), { target: { value: '' } });
    await waitFor(() => expect(gridCalls()).toHaveLength(2));
    expect(gridCalls()[1].body.rows[0].cells).toEqual({ editOwner: '' });
  });

  it('upload reads the file once into the working copy', async () => {
    await renderGrid();
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Upload an Excel or CSV plan file'), { target: { files: [new File(['x'], 'plan.xlsx')] } });
    });
    expect(await screen.findByDisplayValue('From file')).toBeInTheDocument();
    expect(screen.getByText(/1 row from plan\.xlsx added to your working copy/)).toBeInTheDocument();
    expect(calls.find((c) => c.url.startsWith('/api/calendar-plans/working-copy/upload'))!.body).toMatchObject({ calendar: 'sm', month: '2031-11', planId: 'plan1' });
    expect(calls.some((c) => c.url === '/api/calendar-plans/grid/upload')).toBe(false);
  });

  it('approved rows are locked: plain text, no inputs', async () => {
    await renderGrid({ rows: [approvedRow] });
    expect(screen.queryByLabelText('Topic, row 1, Approved reel')).not.toBeInTheDocument();
    expect(screen.getAllByText('Approved reel').length).toBeGreaterThan(0);
  });

  it('the row panel can submit a single draft row (the plan detail used to)', async () => {
    await renderGrid();
    fireEvent.click(screen.getByRole('button', { name: 'Row details: Founder reel' }));
    const panel = await screen.findByRole('dialog', { name: 'Founder reel' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Submit row' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/calendar-plans/plan1/rows/r1/submit' && c.method === 'POST')).toBe(true));
  });
});

describe('Delete a row', () => {
  const deleteCalls = () => calls.filter((c) => c.method === 'DELETE');
  beforeEach(() => {
    deleteAnswer = { editRequested: false };
  });

  it('each deletable row has a delete action; an approved row asks for a reason and sends a delete request', async () => {
    await renderGrid({ rows: [reel, { ...approvedRow, deletable: true }] });
    expect(screen.getByRole('button', { name: 'Delete row: Founder reel' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Delete row: Approved reel' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Ask to delete this approved post?' });
    expect(dialog).toHaveTextContent('12 Nov 2031: "Approved reel" is approved, so deleting it goes to the approver.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send delete request' }));
    expect(await within(dialog).findByText(/Give a reason of at least 10 characters/)).toBeInTheDocument();
    expect(deleteCalls()).toHaveLength(0);
    deleteAnswer = { editRequested: true, request: { status: 'pending', kind: 'delete' } };
    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: 'The campaign was cancelled' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send delete request' }));
    await waitFor(() => expect(deleteCalls()).toHaveLength(1));
    expect(deleteCalls()[0]).toMatchObject({ url: '/api/calendar-plans/plan1/rows/r3', body: { reason: 'The campaign was cancelled' } });
    // A request is not a success: the info notice says it went to the approver.
    expect(await screen.findByText(/Sent to the approver for approval: deleting "Approved reel"/)).toBeInTheDocument();
    expect(screen.queryByText('"Approved reel" deleted.')).not.toBeInTheDocument();
  });

  it('a draft row deleted at once: the success notice says it was deleted', async () => {
    await renderGrid({ rows: [reel] });
    fireEvent.click(screen.getByRole('button', { name: 'Delete row: Founder reel' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete this row?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete row' }));
    await waitFor(() => expect(deleteCalls()).toHaveLength(1));
    expect(await screen.findByText('"Founder reel" deleted.')).toBeInTheDocument();
    expect(screen.queryByText(/Sent to the approver for approval/)).not.toBeInTheDocument();
  });

  it('cancel deletes nothing', async () => {
    await renderGrid({ rows: [reel] });
    fireEvent.click(screen.getByRole('button', { name: 'Delete row: Founder reel' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete this row?' });
    expect(dialog).toHaveTextContent('12 Nov 2031: "Founder reel"');
    expect(dialog).not.toHaveTextContent(/None of its steps/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog', { name: 'Delete this row?' })).not.toBeInTheDocument();
    expect(deleteCalls()).toHaveLength(0);
  });

  it('a row whose steps have started: delete is switched off with the reason, in the grid and the panel', async () => {
    await renderGrid({ rows: [{ ...approvedRow, deletable: false, startedStages: ['Script'] }] });
    const off = screen.getByRole('button', { name: 'Delete row: Approved reel. Work has started — can’t delete' });
    expect(off).toBeDisabled();
    fireEvent.click(off);
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Row details: Approved reel' }));
    const panel = await screen.findByRole('dialog', { name: /Approved reel/ });
    expect(within(panel).getByRole('button', { name: 'Delete row' })).toBeDisabled();
    expect(within(panel).getByTestId('row-delete-blocked')).toHaveTextContent('Work has started — can’t delete');
    expect(deleteCalls()).toHaveLength(0);
  });

  it('the side panel of an approved, unstarted row offers the same delete request', async () => {
    await renderGrid({ rows: [{ ...approvedRow, deletable: true }] });
    fireEvent.click(screen.getByRole('button', { name: 'Row details: Approved reel' }));
    const panel = await screen.findByRole('dialog', { name: /Approved reel/ });
    expect(within(panel).queryByRole('button', { name: 'Save row' })).not.toBeInTheDocument();
    fireEvent.click(within(panel).getByRole('button', { name: 'Delete row' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Ask to delete this approved post?' });
    expect(dialog).toHaveTextContent(/every head is told an approved post was removed/);
    fireEvent.change(within(dialog).getByLabelText(/Reason/), { target: { value: 'The campaign was cancelled' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Send delete request' }));
    await waitFor(() => expect(deleteCalls()).toHaveLength(1));
    expect(deleteCalls()[0].url).toBe('/api/calendar-plans/plan1/rows/r3');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Approved reel/ })).not.toBeInTheDocument());
  });

  it('read-only viewers see no delete action', async () => {
    await renderGrid({ rows: [reel], permissions: { canEdit: false, canReview: false, readOnly: true } });
    expect(screen.queryByRole('button', { name: /^Delete row/ })).not.toBeInTheDocument();
  });
});

describe('Row workflows', () => {
  const editOnlyReel: GridRow = {
    ...reel, rowId: 'r5', topic: 'Edit only reel', workflow: 'edit_only', needsScript: false, needsShoot: false, stages: ['Edit', 'Post'],
    ownerIds: { Edit: 'p-editor', Post: 'p-poster' }, sourceVideoLink: 'https://drive.google.com/file/d/x',
  };
  const designOnly: GridRow = {
    ...staticRow, rowId: 'r6', topic: 'Design only post', workflow: 'design_only', needsContent: false, stages: ['Design', 'Post'],
    ownerIds: { Design: 'p-designer', Post: 'p-poster' },
  };

  it('the grid has a Workflow dropdown with the choices for the row type', async () => {
    saveHandler = (body) => okResponse([{ clientKey: body.rows[0].clientKey, rowId: 'r1', status: 'saved', cellErrors: {}, warnings: [], ignoredCells: [], row: editOnlyReel }]);
    await renderGrid({ rows: [{ ...reel, workflow: 'full' }, { ...staticRow, workflow: 'with_content' }, { ...staticRow, rowId: 'r7', topic: 'A story', type: 'Story', workflow: 'design_only' }] });
    const reelCell = screen.getByLabelText('Workflow, row 1, Founder reel');
    expect(reelCell).toHaveValue('full');
    expect(within(reelCell).getAllByRole('option').map((o) => o.textContent)).toEqual(['Full', 'Shoot + Edit', 'Edit only']);
    const staticCell = screen.getByLabelText('Workflow, row 2, Admissions post');
    expect(within(staticCell).getAllByRole('option').map((o) => o.textContent)).toEqual(['With content', 'Design only']);
    const storyCell = screen.getByLabelText('Workflow, row 3, A story');
    expect(within(storyCell).getAllByRole('option').map((o) => o.textContent)).toEqual(['With content', 'Design only']);
    fireEvent.change(reelCell, { target: { value: 'edit_only' } });
    await waitFor(() => expect(gridCalls()).toHaveLength(1));
    expect(gridCalls()[0].body.rows[0].cells).toEqual({ workflow: 'edit_only' });
  });

  it('an Edit only reel shows "Not needed" for Script and Shoot; a Design only row for Script / Content', async () => {
    await renderGrid({ rows: [editOnlyReel, designOnly] });
    expect(screen.queryByLabelText('Script / Content Owner, row 1, Edit only reel')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Shoot Owner, row 1, Edit only reel')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Edit Owner, row 1, Edit only reel')).toHaveValue('p-editor');
    expect(screen.queryByLabelText('Script / Content Owner, row 2, Design only post')).not.toBeInTheDocument();
    expect(screen.getAllByText(/workflow has no Script step/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/workflow has no Content step/).length).toBeGreaterThan(0);
  });

  it('a source link error shows on the Workflow cell', async () => {
    saveHandler = (body) =>
      okResponse([{ clientKey: body.rows[0].clientKey, rowId: 'r1', status: 'invalid', cellErrors: { sourceVideoLink: ['Edit only needs a source video link: a file uploaded here, or a Google Drive / Docs link.'] }, warnings: [], ignoredCells: [] }]);
    await renderGrid({ rows: [{ ...reel, workflow: 'full' }] });
    fireEvent.change(screen.getByLabelText('Workflow, row 1, Founder reel'), { target: { value: 'edit_only' } });
    const errs = await screen.findAllByText(/Edit only needs a source video link/);
    expect(errs.some((e) => e.closest('td'))).toBe(true);
  });

  it('approved rows show the workflow as text, with no dropdown', async () => {
    await renderGrid({ rows: [{ ...approvedRow, workflow: 'shoot_edit', stages: ['Shoot', 'Edit', 'Post'] }] });
    expect(screen.queryByLabelText('Workflow, row 1, Approved reel')).not.toBeInTheDocument();
    expect(screen.getByText('Shoot + Edit')).toBeInTheDocument();
  });

  it('the row panel: Workflow next to Type replaces the reel checkboxes; Edit only asks for a Drive link; Type resets it', async () => {
    autofillHandler = (body) => ({ stages: [] , body });
    await renderGrid();
    fireEvent.click(screen.getByRole('button', { name: 'Add row' }));
    const panel = await screen.findByRole('dialog', { name: 'New row' });
    expect(within(panel).queryByText(/Needs script|Needs shoot/)).not.toBeInTheDocument();
    fireEvent.change(within(panel).getByLabelText('Posting date'), { target: { value: '2031-11-20' } });
    fireEvent.change(within(panel).getByLabelText('Topic'), { target: { value: 'Cutdown' } });
    fireEvent.change(within(panel).getByLabelText('Type'), { target: { value: 'Reel' } });
    const wf = within(panel).getByLabelText('Workflow');
    expect(wf).toHaveValue('full');
    fireEvent.change(wf, { target: { value: 'edit_only' } });
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/autofill') && c.body.needsShoot === false)).toBe(true));
    const last = [...calls].reverse().find((c) => c.url.endsWith('/autofill'))!.body;
    expect(last).toMatchObject({ type: 'Reel', needsScript: false, needsShoot: false, needsContent: true });
    expect(within(panel).queryByLabelText('Script owner')).not.toBeInTheDocument();
    expect(within(panel).getByLabelText('Edit owner')).toBeInTheDocument();
    expect(within(panel).getByText('Not needed with this workflow: Script, Shoot.')).toBeInTheDocument();
    const source = within(panel).getByLabelText('Source video link (https link)');
    fireEvent.change(source, { target: { value: 'http://vimeo.com/1' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Save row' }));
    expect(within(panel).getByText(/Use a file uploaded here, or an https link/)).toBeInTheDocument();
    expect(gridCalls()).toHaveLength(0);
    fireEvent.change(source, { target: { value: 'https://drive.google.com/file/d/raw' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Save row' }));
    await waitFor(() => expect(gridCalls()).toHaveLength(1));
    expect(gridCalls()[0].body.rows[0].cells).toMatchObject({ type: 'Reel', workflow: 'edit_only', sourceVideoLink: 'https://drive.google.com/file/d/raw' });
    expect(gridCalls()[0].body.rows[0].cells.needsScript).toBeUndefined();
  });

  it('the row panel: changing Type resets Workflow to that type\'s default', async () => {
    await renderGrid({ rows: [editOnlyReel] });
    fireEvent.click(screen.getByRole('button', { name: 'Row details: Edit only reel' }));
    const panel = await screen.findByRole('dialog', { name: /Edit only reel/ });
    expect(within(panel).getByLabelText('Workflow')).toHaveValue('edit_only');
    fireEvent.change(within(panel).getByLabelText('Type'), { target: { value: 'Carousel Post' } });
    expect(within(panel).getByLabelText('Workflow')).toHaveValue('with_content');
    expect(within(panel).getByLabelText('Content owner')).toBeInTheDocument();
    fireEvent.change(within(panel).getByLabelText('Workflow'), { target: { value: 'design_only' } });
    expect(within(panel).queryByLabelText('Content owner')).not.toBeInTheDocument();
    fireEvent.change(within(panel).getByLabelText('Type'), { target: { value: 'Story' } });
    expect(within(panel).getByLabelText('Workflow')).toHaveValue('with_content');
  });

  it('the row panel of an approved row shows the workflow read-only', async () => {
    await renderGrid({ rows: [{ ...approvedRow, workflow: 'full' }] });
    fireEvent.click(screen.getByRole('button', { name: 'Row details: Approved reel' }));
    const panel = await screen.findByRole('dialog', { name: /Approved reel/ });
    expect(within(panel).getByLabelText('Workflow')).toBeDisabled();
  });
});
