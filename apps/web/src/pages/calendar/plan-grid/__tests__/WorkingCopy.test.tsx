// The working copy in the plan grid: rows not yet in the plan, checked live with the shared rules
// (no server round trip), saved as they are edited (browser at once, server after ~800 ms), resumed
// after a reload, kept and retried when offline, saved into the plan only when ready, discarded on
// request. Today is fixed by the rule context (2031-11-01, IST); the grid month is November 2031.
import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { PlanGrid } from '../PlanGrid';
import { ApiError } from '../../../../lib/api';
import type { GridData, RuleContext } from '../types';

// These tests wait on real autosave timers (~800 ms): a busy machine needs more than the default 5 s.
vi.setConfig({ testTimeout: 15000 });

const calls: { url: string; method: string; body: any }[] = [];
let gridResponse: GridData;
let workingCopyGet: any = null;
let putMode: 'ok' | 'offline' = 'ok';
let saveReadyHandler: (body: any) => any = () => ({});
let submitHandler: ((url: string) => any) | null = null;

vi.mock('../../../../context/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u-sm', role: 'sm_manager', name: 'Sana' }, hasPermission: () => true }) }));
vi.mock('../../../../lib/api', async () => {
  class ApiError extends Error {
    code: string;
    statusCode: number;
    details?: any;
    constructor(message: string, code = 'X', statusCode = 500, details?: any) {
      super(message);
      this.code = code;
      this.statusCode = statusCode;
      this.details = details;
    }
  }
  return {
    ApiError,
    apiFetch: vi.fn(async (url: string, opts: any = {}) => {
      const method = opts.method || 'GET';
      const body = opts.body instanceof FormData ? Object.fromEntries(opts.body.entries()) : opts.body ? JSON.parse(opts.body) : undefined;
      calls.push({ url, method, body });
      if (url.startsWith('/api/calendar-plans/grid?')) return { data: gridResponse };
      if (url.endsWith('/submit') && submitHandler) return submitHandler(url);
      if (url.startsWith('/api/calendar-plans/working-copy/save-ready')) return { data: saveReadyHandler(body) };
      if (url.startsWith('/api/calendar-plans/working-copy')) {
        if (method === 'GET') return { data: workingCopyGet };
        if (method === 'DELETE') return { data: { discarded: true } };
        if (putMode === 'offline') throw new TypeError('Failed to fetch');
        return { data: body.rows.length ? { version: (body.baseVersion || 0) + 1, fileName: '', planId: null, rows: body.rows } : null };
      }
      if (url === '/api/calendar-plans/grid/rows') return { data: { results: [] } };
      if (url === '/api/workload') return { data: { bands: {}, people: [], jobRoles: [], canEditLimit: false } };
      return { data: {} };
    }),
  };
});

const people = [
  { _id: 'p-writer', name: 'Asha Writer', role: 'executive', workPreferences: ['Script', 'Content'] },
  { _id: 'p-editor', name: 'Ravi Editor', role: 'executive', workPreferences: ['Edit'] },
  { _id: 'p-riya', name: 'Riya Krishnan', role: 'executive', workPreferences: ['Edit'] },
  { _id: 'p-designer', name: 'Dia Designer', role: 'executive', workPreferences: ['Design'] },
  { _id: 'p-sm', name: 'Sana SM', role: 'sm_manager', workPreferences: ['Post'] },
  { _id: 'p-shoot', name: 'Kiran Shoot', role: 'executive', workPreferences: ['Shoot'] },
];
const ruleContext: RuleContext = {
  today: '2031-11-01',
  people: Object.fromEntries(people.map((p) => [p._id, { name: p.name, status: 'active', role: p.role, jobRole: '', workPreferences: [] }])),
  ownable: { sm: { 'p-writer': ['Script', 'Content'], 'p-editor': ['Edit'], 'p-riya': ['Edit'], 'p-designer': ['Design'], 'p-sm': ['Post'], 'p-shoot': ['Shoot'] } },
  candidates: people.map((p) => ({ id: p._id, name: p.name, role: p.role, workPreferences: [], steps: [] })),
};
const grid = (over: Partial<GridData> = {}): GridData => ({
  calendar: 'sm',
  month: '2031-11',
  columns: [],
  displayColumns: [],
  types: ['Reel', 'Static Post', 'Carousel Post', 'Story', 'Poster'],
  plans: [{ _id: 'plan1', code: 'PLAN-2031-11-001', title: 'SM November 2031', status: 'Draft', rowCount: 0, periodStart: '2031-11-01', periodEnd: '2031-11-30', periodIssue: null }],
  selectionRequired: false,
  plan: { _id: 'plan1', code: 'PLAN-2031-11-001', title: 'SM November 2031', status: 'Draft', rowCount: 0, periodStart: '2031-11-01', periodEnd: '2031-11-30', periodIssue: null },
  rows: [],
  permissions: { canEdit: true, canReview: false, readOnly: false },
  people,
  ruleContext,
  ...over,
});

const store = new Map<string, string>();
beforeEach(() => {
  calls.length = 0;
  store.clear();
  workingCopyGet = null;
  putMode = 'ok';
  submitHandler = null;
  gridResponse = grid();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  });
  try {
    localStorage.setItem('planGrid.view', 'detailed');
  } catch {
    /* stubbed */
  }
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const renderGrid = async () => {
  render(<PlanGrid initialCalendar="sm" initialMonth="2031-11" initialPlanId="plan1" onClose={() => {}} />);
  await screen.findByRole('region', { name: 'Working copy' }).catch(() => undefined);
};
const paste = async (text: string) => {
  fireEvent.click(await screen.findByRole('button', { name: 'Paste from Excel' }));
  const dlg = await screen.findByRole('dialog', { name: 'Paste from Excel' });
  fireEvent.change(within(dlg).getByLabelText('Excel rows'), { target: { value: text } });
  fireEvent.click(within(dlg).getByRole('button', { name: 'Check rows' }));
  await screen.findByRole('region', { name: 'Working copy' });
};
const puts = () => calls.filter((c) => c.url === '/api/calendar-plans/working-copy' && c.method === 'PUT');
const summary = () => screen.getByTestId('wc-summary').textContent;

describe('Working copy: live checks', () => {
  it('rows are checked as they change, without the server; badges and the summary follow', async () => {
    await renderGrid();
    await paste('Posting Date\tTopic\tType\r\n28 Oct, 2031\tPast post\tStatic Post\r\n20 Nov, 2031\tGood post\tStatic Post');
    expect(summary()).toBe('1 ready · 1 needs fixes');
    expect(screen.getByText('The posting date is in the past.')).toBeInTheDocument();
    expect(screen.getAllByText('Needs fixes').length).toBeGreaterThan(0);
    // Fix the date: the error and the badge clear at once.
    const before = calls.length;
    await act(async () => {
      fireEvent.change(screen.getAllByLabelText(/^Posting Date, row 1/)[0], { target: { value: '2031-11-21' } });
      fireEvent.blur(screen.getAllByLabelText(/^Posting Date, row 1/)[0]);
    });
    await waitFor(() => expect(summary()).toBe('2 ready · 0 need fixes'));
    expect(screen.queryByText(/is in the past/)).not.toBeInTheDocument();
    expect(calls.slice(before).some((c) => c.url.includes('/grid/rows'))).toBe(false);
  });

  it('automatic deadlines are shown, never before today, and follow date, type and workflow changes', async () => {
    await renderGrid();
    await paste('Posting Date\tTopic\tType\r\n3 Nov, 2031\tSoon reel\tReel');
    // A full reel two days out: spread from today; a close date is allowed (no warning, no error).
    expect(summary()).toBe('1 ready · 0 need fixes');
    expect(screen.getByLabelText(/^Script \/ Content deadline, row 1.*automatic/i)).toHaveValue('2031-11-01');
    expect(screen.getAllByTestId('auto-deadline-chip').length).toBeGreaterThan(0);
    // Workflow change: the steps follow; Edit only no longer needs a source link.
    fireEvent.change(screen.getByLabelText(/^Workflow, row 1/i), { target: { value: 'edit_only' } });
    await waitFor(() => expect(screen.queryByLabelText(/^Script \/ Content deadline, row 1/i)).not.toBeInTheDocument());
    expect(summary()).toBe('1 ready · 0 need fixes');
    expect(screen.queryByText(/source video link/)).not.toBeInTheDocument();
  });

  it('a hand-picked owner is kept when the date changes; unknown names get clickable close matches', async () => {
    await renderGrid();
    await paste('Posting Date\tTopic\tType\tEdit Owner\r\n20 Nov, 2031\tNamed reel\tReel\tRiya K');
    expect(screen.getByText('Select the owner from the list.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Use Riya Krishnan' }));
    await waitFor(() => expect(screen.queryByText('Select the owner from the list.')).not.toBeInTheDocument());
    await act(async () => {
      fireEvent.change(screen.getAllByLabelText(/^Posting Date, row 1/)[0], { target: { value: '2031-11-25' } });
      fireEvent.blur(screen.getAllByLabelText(/^Posting Date, row 1/)[0]);
    });
    await waitFor(() => expect(screen.getByLabelText(/^Edit deadline, row 1.*automatic/i)).toHaveValue('2031-11-23'));
    expect((screen.getByLabelText(/^Edit owner, row 1/i) as HTMLSelectElement).value).toBe('p-riya');
  });
});

describe('Working copy: never lose edits', () => {
  it('edits are saved to the server about 800 ms after the last change', async () => {
    await renderGrid();
    await paste('Posting Date\tTopic\tType\r\n20 Nov, 2031\tSaved soon\tStory');
    await waitFor(() => expect(puts().length).toBe(1), { timeout: 3000 });
    expect(puts()[0].body).toMatchObject({ calendar: 'sm', month: '2031-11', rows: [{ origin: 'paste', cells: { topic: 'Saved soon' } }] });
    await waitFor(() => expect(screen.getByTestId('wc-save-state')).toHaveTextContent('Saved'));
  });

  it('a reload resumes the working copy (unsent browser changes win over the server copy)', async () => {
    store.set('haca.workingCopy.u-sm.sm.2031-11', JSON.stringify({ rows: [{ key: 'k1', cells: { postingDate: '2031-11-20', topic: 'Kept on device', type: 'Story' }, origin: 'upload' }], baseVersion: 3, pending: true, fileName: 'plan.xlsx', at: Date.now() }));
    workingCopyGet = { version: 3, fileName: 'plan.xlsx', planId: 'plan1', rows: [] };
    await renderGrid();
    expect(await screen.findByDisplayValue('Kept on device')).toBeInTheDocument();
    await waitFor(() => expect(puts().length).toBeGreaterThan(0));
    expect(puts()[0].body).toMatchObject({ baseVersion: 3, rows: [{ key: 'k1' }] });
  });

  it('a server copy is resumed after navigation', async () => {
    workingCopyGet = { version: 2, fileName: 'plan.xlsx', planId: 'plan1', rows: [{ key: 'k2', cells: { postingDate: '2031-11-22', topic: 'From the server copy', type: 'Story' }, origin: 'upload' }] };
    await renderGrid();
    expect(await screen.findByDisplayValue('From the server copy')).toBeInTheDocument();
    expect(screen.getByText(/Working copy · plan\.xlsx/)).toBeInTheDocument();
  });

  it('offline: kept on this device with a banner, and sent when the connection returns', async () => {
    putMode = 'offline';
    await renderGrid();
    await paste('Posting Date\tTopic\tType\r\n20 Nov, 2031\tOffline row\tStory');
    await waitFor(() => expect(screen.getByTestId('wc-save-state')).toHaveTextContent('Offline'), { timeout: 3000 });
    expect(screen.getByText(/kept on this device and will be saved when the connection returns/)).toBeInTheDocument();
    expect(JSON.parse(store.get('haca.workingCopy.u-sm.sm.2031-11')!)).toMatchObject({ pending: true, rows: [{ cells: { topic: 'Offline row' } }] });
    putMode = 'ok';
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });
    await waitFor(() => expect(screen.getByTestId('wc-save-state')).toHaveTextContent('Saved'), { timeout: 3000 });
    expect(JSON.parse(store.get('haca.workingCopy.u-sm.sm.2031-11')!).pending).toBe(false);
  });

  it('discard asks first, then removes only the working copy', async () => {
    await renderGrid();
    await paste('Posting Date\tTopic\tType\r\n20 Nov, 2031\tThrow away\tStory');
    fireEvent.click(screen.getByRole('button', { name: 'Discard upload' }));
    const dlg = await screen.findByRole('alertdialog', { name: 'Discard the working copy?' });
    fireEvent.click(within(dlg).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url.startsWith('/api/calendar-plans/working-copy'))).toBe(true));
    expect(screen.queryByDisplayValue('Throw away')).not.toBeInTheDocument();
  });
});

describe('Working copy: save ready rows', () => {
  it('only ready rows are sent; rows with errors stay', async () => {
    await renderGrid();
    await paste('Posting Date\tTopic\tType\r\n20 Nov, 2031\tReady one\tStory\r\n28 Oct, 2031\tBroken one\tStory');
    saveReadyHandler = (body) => ({
      result: {
        calendar: 'sm', month: '2031-11', dryRun: false, planCreated: false, plan: gridResponse.plan, paste: null,
        counts: { total: 1, saved: 1, valid: 0, invalid: 0, locked: 0 },
        results: [{ clientKey: body.keys[0], rowId: 'r-new', status: 'saved', cellErrors: {}, warnings: [], ignoredCells: [] }],
        warnings: [],
      },
      workingCopy: { version: 5, fileName: '', planId: 'plan1', rows: [{ key: 'left', cells: { postingDate: '28 Oct, 2031', topic: 'Broken one', type: 'Story' }, origin: 'paste' }] },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 ready row to plan' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/calendar-plans/working-copy/save-ready')).toBe(true));
    const sent = calls.find((c) => c.url === '/api/calendar-plans/working-copy/save-ready')!.body;
    expect(sent.keys).toHaveLength(1);
    expect(await screen.findByText(/1 row saved to the plan as drafts/)).toBeInTheDocument();
    expect(await screen.findByDisplayValue('Broken one')).toBeInTheDocument();
  });
});

describe('Quick fixes in the grid', () => {
  it('per row: move a past date; a close date has no fixes (it is allowed)', async () => {
    await renderGrid();
    await paste('Posting Date\tTopic\tType\r\n28 Oct, 2031\tPast row\tStory\r\n2 Nov, 2031\tTomorrow reel\tReel\r\n20 Nov, 2031\tUnwanted\tStory');
    expect(summary()).toBe('2 ready · 1 needs fixes');
    expect(screen.queryByRole('group', { name: 'Quick fixes for row Tomorrow reel' })).not.toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('group', { name: 'Quick fixes for row Past row' })).getByRole('button', { name: 'Move to 3 Nov 2031' }));
    await waitFor(() => expect(summary()).toBe('3 ready · 0 need fixes'));
    expect(screen.getByDisplayValue('Unwanted')).toBeInTheDocument();
  });

  it('in bulk: select the rows with date problems, move them, or remove them', async () => {
    await renderGrid();
    await paste('Posting Date\tTopic\tType\r\n27 Oct, 2031\tOld one\tStory\r\n29 Oct, 2031\tOld two\tStory\r\n20 Nov, 2031\tFine\tStory');
    fireEvent.click(screen.getByRole('button', { name: 'Select rows with date problems' }));
    expect(screen.getByText('2 selected')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Move selected to earliest valid dates' }));
    await waitFor(() => expect(summary()).toBe('3 ready · 0 need fixes'));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Fine' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove selected' }));
    await waitFor(() => expect(screen.queryByDisplayValue('Fine')).not.toBeInTheDocument());
    expect(screen.getByDisplayValue('Old one')).toBeInTheDocument();
  });

  it('before Submit: a draft row whose date has passed shows the message on its cell, and its fix', async () => {
    const draft = (rowId: string, postingDate: string, topic: string) => ({
      rowId, rowStatus: 'draft', editable: true, postingDate, topic, type: 'Story', scriptStatus: 'N/A', scriptDoneDate: '', scriptOwner: '', shootStatus: 'N/A', shootDoneDate: '',
      shootOwner: '', editStatus: 'N/A', editDoneDate: '', editOwner: '', approvalStatus: '', approvalDate: '', publishedDate: '', postingOwner: 'Sana SM', turnaroundDays: null,
      remarks: '', brief: 'b', publishTime: '18:00', contentLink: '', reviewFeedback: '', stepDeadlines: { Content: postingDate, Design: postingDate, Post: postingDate },
      ownerSources: {}, ownerIds: { Content: 'p-writer', Design: 'p-designer', Post: 'p-sm' }, contentOwner: '', designOwner: '', contentStatus: '', designStatus: '',
      needsScript: false, needsShoot: false, needsContent: true, programOrEvent: '', referenceLink: '', priority: 'Normal', sourceVideoLink: '', pipeline: 'design', stages: ['Content', 'Design', 'Post'],
    });
    gridResponse = grid({ rows: [draft('r1', '2031-10-30', 'Saved last week') as any, draft('r2', '2031-11-25', 'Still fine') as any] });
    await renderGrid();
    // Checked again when the grid opens: the message is on the Posting Date cell, the row is marked.
    const cell = await screen.findByLabelText(/^Posting Date, row 1, Saved last week/);
    expect(cell).toHaveAttribute('aria-invalid', 'true');
    expect(document.getElementById(cell.getAttribute('aria-describedby')!)).toHaveTextContent('The posting date is in the past.');
    expect(screen.getByRole('rowheader', { name: /Saved last week.*Needs fixes/ })).toBeInTheDocument();
    expect(screen.getByRole('rowheader', { name: /Still fine/ }).textContent).not.toMatch(/Needs fixes/);
    // The problem list names the row and column.
    expect(within(screen.getByTestId('problem-list')).getByRole('button', { name: 'Row 1 · Posting Date: The posting date is in the past.' })).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole('group', { name: 'Quick fixes for row Saved last week' })).getByRole('button', { name: 'Move to 3 Nov 2031' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/calendar-plans/grid/rows')).toBe(true));
    const sent = calls.find((c) => c.url === '/api/calendar-plans/grid/rows')!.body.rows[0];
    expect(sent).toMatchObject({ rowId: 'r1', cells: { postingDate: '2031-11-03' } });
  });
});

describe('Working copy: found in the browser check', () => {
  it('a close name typed in Script / Content on a design row offers its "Use <name>" button', async () => {
    await renderGrid();
    await paste('Posting Date\tTopic\tType\tScript Owner\r\n20 Nov, 2031\tDesign named\tStatic Post\tAsha W');
    expect(screen.getByText('Select the owner from the list.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Use Asha Writer' }));
    await waitFor(() => expect(screen.queryByText('Select the owner from the list.')).not.toBeInTheDocument());
  });

  it('a grid load that answers after the working copy joined never drops it (no empty autosave)', async () => {
    workingCopyGet = { version: 4, fileName: 'plan.xlsx', planId: 'plan1', rows: [{ key: 'keep-me', cells: { postingDate: '2031-11-20', topic: 'Must survive', type: 'Story' }, origin: 'upload' }] };
    const api = (await import('../../../../lib/api')).apiFetch as unknown as ReturnType<typeof vi.fn>;
    const original = api.getMockImplementation()!;
    let gridCalls = 0;
    // The second grid answer (React StrictMode runs the first load twice in development) comes late.
    api.mockImplementation(async (url: string, opts: any = {}) => {
      if (url.startsWith('/api/calendar-plans/grid?') && ++gridCalls === 2) await new Promise((r) => setTimeout(r, 400));
      return original(url, opts);
    });
    const React = await import('react');
    render(
      <React.StrictMode>
        <PlanGrid initialCalendar="sm" initialMonth="2031-11" initialPlanId="plan1" onClose={() => {}} />
      </React.StrictMode>
    );
    expect(await screen.findByDisplayValue('Must survive')).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 1800)); // past the late grid answer and the autosave delay
    expect(screen.getByDisplayValue('Must survive')).toBeInTheDocument();
    expect(puts().every((p) => p.body.rows.length > 0)).toBe(true);
    api.mockImplementation(original);
  });
});

describe('Creation rules on screen: a red row always shows why', () => {
  const draft = (rowId: string, postingDate: string, topic: string, over: Record<string, unknown> = {}) => ({
    rowId, rowStatus: 'draft', editable: true, postingDate, topic, type: 'Story', scriptStatus: 'N/A', scriptDoneDate: '', scriptOwner: '', shootStatus: 'N/A', shootDoneDate: '',
    shootOwner: '', editStatus: 'N/A', editDoneDate: '', editOwner: '', approvalStatus: '', approvalDate: '', publishedDate: '', postingOwner: 'Sana SM', turnaroundDays: null,
    remarks: '', brief: 'b', publishTime: '18:00', contentLink: '', reviewFeedback: '', stepDeadlines: { Content: postingDate, Design: postingDate, Post: postingDate },
    ownerSources: {}, ownerIds: { Content: 'p-writer', Design: 'p-designer', Post: 'p-sm' }, contentOwner: '', designOwner: '', contentStatus: '', designStatus: '',
    needsScript: false, needsShoot: false, needsContent: true, programOrEvent: '', referenceLink: '', priority: 'Normal', sourceVideoLink: '', pipeline: 'design', stages: ['Content', 'Design', 'Post'],
    ...over,
  });
  /** Every row marked "Needs fixes" has at least one message visible on it, in this view. */
  const everyRedRowShowsWhy = () => {
    for (const rh of screen.getAllByRole('rowheader')) {
      const tr = rh.closest('tr')!;
      const red = within(tr).queryAllByText('Needs fixes').length > 0 || /Needs fixes/.test(rh.textContent || '');
      const shown = tr.textContent!.includes('⚠');
      expect({ row: rh.textContent, red, shown: red ? shown : true }).toEqual({ row: rh.textContent, red, shown: true });
    }
  };

  it('Simple view: owner and deadline problems show in the Team & deadlines cell, unsaved rows too; fixing clears the red at once', async () => {
    store.set('planGrid.view', 'simple');
    await renderGrid();
    await paste('Posting Date\tTopic\tType\tEdit Owner\tScript Deadline\r\n20 Nov, 2031\tNamed reel\tReel\tNobody Known\t2031-10-20\r\n21 Nov, 2031\tFine reel\tReel\t\t');
    expect(summary()).toBe('1 ready · 1 needs fixes');
    const team = screen.getAllByText(/Select the owner from the list\. The Script deadline is in the past\./);
    expect(team.length).toBe(1);
    everyRedRowShowsWhy();
    // Detailed view: the same messages under their own cells.
    fireEvent.click(screen.getByRole('button', { name: /Detailed/ }));
    expect(await screen.findByText('Select the owner from the list.')).toBeInTheDocument();
    expect(screen.getByText('The Script deadline is in the past.')).toBeInTheDocument();
    everyRedRowShowsWhy();
    // Fix the deadline cell: that message goes at once; the owner one stays until fixed.
    await act(async () => {
      const cell = screen.getByLabelText(/^Script \/ Content Deadline, row 1/);
      fireEvent.change(cell, { target: { value: '2031-11-10' } });
      fireEvent.blur(cell);
    });
    await waitFor(() => expect(screen.queryByText('The Script deadline is in the past.')).not.toBeInTheDocument());
    fireEvent.change(screen.getByLabelText(/^Edit Owner, row 1/), { target: { value: 'p-riya' } });
    await waitFor(() => expect(summary()).toBe('2 ready · 0 need fixes'));
    expect(screen.queryAllByText('Needs fixes').filter((el) => el.classList.contains('status-chip'))).toHaveLength(0);
    expect(screen.queryByText(/⚠/)).not.toBeInTheDocument();
  });

  it('a failed submit lists each problem with its row and column; selecting one goes to the cell', async () => {
    gridResponse = grid({ rows: [draft('r1', '2031-11-20', 'Fine one') as any, draft('r2', '2031-11-22', 'Server says no') as any] });
    submitHandler = () => {
      throw new ApiError('Cannot submit plan: …', 'PLAN_SUBMISSION_BLOCKED', 400, {
        problems: [{ rowId: 'r2', topic: 'Server says no', field: 'stages.Design.ownerId', cell: 'designOwner', message: 'Dia Designer is not an active worker. Select someone else.' }],
      });
    };
    await renderGrid();
    await screen.findByLabelText(/^Posting Date, row 2, Server says no/);
    fireEvent.click(screen.getByRole('button', { name: /Submit for review/ }));
    expect(await screen.findByText(/Not sent: 1 problem needs fixing/)).toBeInTheDocument();
    const item = within(screen.getByTestId('problem-list')).getByRole('button', { name: 'Row 2 · Design owner: Dia Designer is not an active worker. Select someone else.' });
    // The message is also under the cell, and the row is marked.
    expect(screen.getByLabelText(/^Design Owner, row 2/)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('rowheader', { name: /Server says no.*Needs fixes/ })).toBeInTheDocument();
    everyRedRowShowsWhy();
    fireEvent.click(item);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText(/^Design Owner, row 2/)));
  });

  it('after a page reload, the empty new-row line never shares a restored row\'s messages', async () => {
    // A fresh page load starts the line counter again; rows kept from an earlier visit carry keys
    // like "new-1", which must not match the empty line made on this load.
    vi.resetModules();
    const { PlanGrid: FreshGrid } = await import('../PlanGrid');
    workingCopyGet = { version: 2, fileName: '', planId: 'plan1', rows: [1, 2, 3].map((n) => ({ key: `new-${n}`, cells: { postingDate: '2031-10-20', topic: '', type: '' }, origin: 'typed' })) };
    render(<FreshGrid initialCalendar="sm" initialMonth="2031-11" initialPlanId="plan1" onClose={() => {}} />);
    await screen.findByRole('region', { name: 'Working copy' });
    await waitFor(() => expect(summary()).toBe('0 ready · 3 need fixes'));
    expect(screen.getAllByText('The posting date is in the past.')).toHaveLength(3);
    expect(screen.getAllByText('Enter a topic.')).toHaveLength(3);
    everyRedRowShowsWhy();
  });

  it('a draft row opened later is checked again (no old status kept)', async () => {
    gridResponse = grid({ rows: [draft('r1', '2031-11-20', 'Fine one') as any] });
    await renderGrid();
    await screen.findByLabelText(/^Posting Date, row 1, Fine one/);
    expect(screen.queryByText('Needs fixes')).not.toBeInTheDocument();
    expect(screen.queryByTestId('problem-list')).not.toBeInTheDocument();
  });
});
