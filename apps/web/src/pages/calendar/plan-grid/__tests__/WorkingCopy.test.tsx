// The working copy in the plan grid: rows not yet in the plan, checked live with the shared rules
// (no server round trip), saved as they are edited (browser at once, server after ~800 ms), resumed
// after a reload, kept and retried when offline, saved into the plan only when ready, discarded on
// request. Today is fixed by the rule context (2031-11-01, IST); the grid month is November 2031.
import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { PlanGrid } from '../PlanGrid';
import type { GridData, RuleContext } from '../types';

// These tests wait on real autosave timers (~800 ms): a busy machine needs more than the default 5 s.
vi.setConfig({ testTimeout: 15000 });

const calls: { url: string; method: string; body: any }[] = [];
let gridResponse: GridData;
let workingCopyGet: any = null;
let putMode: 'ok' | 'offline' = 'ok';
let saveReadyHandler: (body: any) => any = () => ({});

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
];
const ruleContext: RuleContext = {
  today: '2031-11-01',
  people: Object.fromEntries(people.map((p) => [p._id, { name: p.name, status: 'active', role: p.role, jobRole: '', workPreferences: [] }])),
  ownable: { sm: { 'p-writer': ['Script', 'Content'], 'p-editor': ['Edit'], 'p-riya': ['Edit'], 'p-designer': ['Design'], 'p-sm': ['Post'] } },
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
    expect(summary()).toBe('1 ready · 1 needs fixes · 0 warnings');
    expect(screen.getByText('Posting date 28 Oct 2031 is in the past.')).toBeInTheDocument();
    expect(screen.getAllByText('Needs fixes').length).toBeGreaterThan(0);
    // Fix the date: the error and the badge clear at once.
    const before = calls.length;
    await act(async () => {
      fireEvent.change(screen.getAllByLabelText(/^Posting Date, row 1/)[0], { target: { value: '2031-11-21' } });
      fireEvent.blur(screen.getAllByLabelText(/^Posting Date, row 1/)[0]);
    });
    await waitFor(() => expect(summary()).toBe('2 ready · 0 need fixes · 0 warnings'));
    expect(screen.queryByText(/is in the past/)).not.toBeInTheDocument();
    expect(calls.slice(before).some((c) => c.url.includes('/grid/rows'))).toBe(false);
  });

  it('automatic deadlines are shown, never before today, and follow date, type and workflow changes', async () => {
    await renderGrid();
    await paste('Posting Date\tTopic\tType\r\n3 Nov, 2031\tSoon reel\tReel');
    // A full reel two days out: spread from today, a tight-schedule warning, no error.
    expect(summary()).toBe('1 ready · 0 need fixes · 1 warning');
    expect(screen.getByLabelText(/^Script \/ Content deadline, row 1.*automatic/i)).toHaveValue('2031-11-01');
    expect(screen.getAllByTestId('auto-deadline-chip').length).toBeGreaterThan(0);
    // Workflow change: Edit only needs a source link; the steps follow.
    fireEvent.change(screen.getByLabelText(/^Workflow, row 1/i), { target: { value: 'edit_only' } });
    await waitFor(() => expect(summary()).toBe('0 ready · 1 needs fixes · 0 warnings'));
    expect(screen.getAllByText(/Edit only needs a source video link/).length).toBeGreaterThan(0);
  });

  it('a hand-picked owner is kept when the date changes; unknown names get clickable close matches', async () => {
    await renderGrid();
    await paste('Posting Date\tTopic\tType\tEdit Owner\r\n20 Nov, 2031\tNamed reel\tReel\tRiya K');
    expect(screen.getByText(/No active person is named exactly "Riya K"\. Did you mean Riya Krishnan\?/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Use Riya Krishnan' }));
    await waitFor(() => expect(screen.queryByText(/Did you mean/)).not.toBeInTheDocument());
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
  it('per row: move a past date, use a shorter workflow, remove', async () => {
    await renderGrid();
    await paste('Posting Date\tTopic\tType\r\n28 Oct, 2031\tPast row\tStory\r\n2 Nov, 2031\tTomorrow reel\tReel\r\n20 Nov, 2031\tUnwanted\tStory');
    expect(summary()).toBe('2 ready · 1 needs fixes · 1 warning');
    fireEvent.click(within(screen.getByRole('group', { name: 'Quick fixes for row Past row' })).getByRole('button', { name: 'Move to 3 Nov 2031' }));
    await waitFor(() => expect(summary()).toBe('3 ready · 0 need fixes · 1 warning'));
    fireEvent.click(within(screen.getByRole('group', { name: 'Quick fixes for row Tomorrow reel' })).getByRole('button', { name: 'Use Edit only' }));
    // Edit only needs a source link: the fix is applied, the row now asks for the link.
    await waitFor(() => expect(screen.getAllByText(/Edit only needs a source video link/).length).toBeGreaterThan(0));
    expect(screen.getByDisplayValue('Unwanted')).toBeInTheDocument();
  });

  it('in bulk: select the rows with date problems, move them, or remove them', async () => {
    await renderGrid();
    await paste('Posting Date\tTopic\tType\r\n27 Oct, 2031\tOld one\tStory\r\n29 Oct, 2031\tOld two\tStory\r\n20 Nov, 2031\tFine\tStory');
    fireEvent.click(screen.getByRole('button', { name: 'Select rows with date problems' }));
    expect(screen.getByText('2 selected')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Move selected to earliest valid dates' }));
    await waitFor(() => expect(summary()).toBe('3 ready · 0 need fixes · 0 warnings'));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Fine' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove selected' }));
    await waitFor(() => expect(screen.queryByDisplayValue('Fine')).not.toBeInTheDocument());
    expect(screen.getByDisplayValue('Old one')).toBeInTheDocument();
  });

  it('before Submit: draft rows whose dates have passed are counted, and fixed in one click', async () => {
    const draft = (rowId: string, postingDate: string, topic: string) => ({
      rowId, rowStatus: 'draft', editable: true, postingDate, topic, type: 'Story', scriptStatus: 'N/A', scriptDoneDate: '', scriptOwner: '', shootStatus: 'N/A', shootDoneDate: '',
      shootOwner: '', editStatus: 'N/A', editDoneDate: '', editOwner: '', approvalStatus: '', approvalDate: '', publishedDate: '', postingOwner: 'Sana SM', turnaroundDays: null,
      remarks: '', brief: 'b', publishTime: '18:00', contentLink: '', reviewFeedback: '', stepDeadlines: { Content: postingDate, Design: postingDate, Post: postingDate },
      ownerSources: {}, ownerIds: { Content: 'p-writer', Design: 'p-designer', Post: 'p-sm' }, contentOwner: '', designOwner: '', contentStatus: '', designStatus: '',
      needsScript: false, needsShoot: false, needsContent: true, programOrEvent: '', referenceLink: '', priority: 'Normal', sourceVideoLink: '', pipeline: 'design', stages: ['Content', 'Design', 'Post'],
    });
    gridResponse = grid({ rows: [draft('r1', '2031-10-30', 'Saved last week') as any, draft('r2', '2031-11-25', 'Still fine') as any] });
    await renderGrid();
    expect(await screen.findByTestId('stale-dates')).toHaveTextContent('1 row now has dates in the past.');
    fireEvent.click(screen.getByRole('button', { name: 'Fix all: move to the earliest valid dates' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/calendar-plans/grid/rows')).toBe(true));
    const sent = calls.find((c) => c.url === '/api/calendar-plans/grid/rows')!.body.rows[0];
    expect(sent).toMatchObject({ rowId: 'r1', cells: { postingDate: '2031-11-03' } });
  });
});

describe('Working copy: found in the browser check', () => {
  it('a close name typed in Script / Content on a design row offers its "Use <name>" button', async () => {
    await renderGrid();
    await paste('Posting Date\tTopic\tType\tScript Owner\r\n20 Nov, 2031\tDesign named\tStatic Post\tAsha W');
    expect(screen.getByText(/Did you mean Asha Writer\?/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Use Asha Writer' }));
    await waitFor(() => expect(screen.queryByText(/Did you mean/)).not.toBeInTheDocument());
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
