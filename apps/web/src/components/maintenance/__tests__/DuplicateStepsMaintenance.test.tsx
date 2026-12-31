// TEMPORARY (duplicate workflow steps repair, docs/PROGRESS.md): the admin maintenance panel.
// Remove with the panel after the repair.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';

vi.mock('../../../lib/api', () => ({ apiFetch: vi.fn() }));
vi.mock('../../../lib/uiFeedback', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  confirmDialog: vi.fn(),
}));

import { apiFetch } from '../../../lib/api';
import { confirmDialog, toast } from '../../../lib/uiFeedback';
import { DuplicateStepsMaintenance, MAX_REPAIR_ROWS } from '../DuplicateStepsMaintenance';

const BASE = '/api/admin/maintenance/duplicate-steps';
let indexStatus: { status: string; reason: string | null } = { status: 'active', reason: null };
const id = (n: number) => n.toString(16).padStart(24, 'a');
const expectedFile = (n: number) => ({
  fromReport: '2026-12-31T10:08:34.065Z',
  items: Array.from({ length: n }, (_, i) => ({ batch: i < 3 ? 1 : 2, rowId: id(i + 1), topic: `Row ${i + 1}`, keep: [], remove: [] })),
});

const preview = {
  generatedAt: '2026-12-31T12:00:00.000Z',
  summary: { rows: 3, toRepair: 2, keep: 3, remove: 3, leftForYou: 1, nothingToDo: 0, differentFromReport: 1 },
  rows: [
    {
      rowId: id(1), topic: 'Data project presentation: student dashboard demo', publishDayIst: '2027-01-14', outcome: 'repair', fingerprint: 'fp1',
      keep: [{ stepId: 'k1', stage: 'Shoot', status: 'In Progress', owner: 'Asha', work: 'In Progress, started 2026-12-31 05:00:00Z' }],
      remove: [{ stepId: 'r1', stage: 'Shoot', status: 'Not Started', owner: 'Asha', work: 'untouched', reason: 'untouched copy; the other copy has work', keptStepId: 'k1' }],
      after: [{ stepId: 'k1', stage: 'Shoot', status: 'In Progress', isLocked: false }, { stepId: 'k2', stage: 'Edit', status: 'Not Started', isLocked: true }],
      progress: { done: 0, total: 3 },
      report: { compared: true, matches: true, differences: [] }, differentFromReport: false,
    },
    {
      rowId: id(2), topic: 'Admissions open: Python batch 11 January', publishDayIst: '2027-01-11', outcome: 'repair', fingerprint: 'fp2',
      keep: [{ stepId: 'k3', stage: 'Script', status: 'Not Started', owner: 'Ravi', work: 'In Progress' }, { stepId: 'k4', stage: 'Shoot', status: 'Not Started', owner: 'Ravi', work: 'untouched' }],
      remove: [{ stepId: 'r3', stage: 'Script', status: 'Not Started', owner: 'Ravi', work: 'untouched', reason: 'untouched copy; the other copy has work', keptStepId: 'k3' }, { stepId: 'r4', stage: 'Shoot', status: 'Not Started', owner: 'Ravi', work: 'untouched', reason: 'untouched copy; both untouched, the earlier one is kept', keptStepId: 'k4' }],
      after: [], progress: { done: 0, total: 4 },
      report: { compared: true, matches: false, differences: ['Script step k9 was to be kept; it is now removed (its copy has work since the report).'] }, differentFromReport: true,
    },
    {
      rowId: id(3), topic: 'Guest session highlights', outcome: 'more_than_one_copy_has_work', keep: [], remove: [], after: [],
      conflicts: [{ stage: 'Shoot', copies: [{ stepId: 'a', status: 'In Progress', work: 'In Progress' }, { stepId: 'b', status: 'In Progress', work: 'In Progress' }] }],
      report: { compared: true, matches: false, differences: ['More than one copy now has work: nothing will change in this row.'] }, differentFromReport: true,
    },
  ],
};
const repairResult = {
  backupId: 'b1',
  summary: { rows: 2, repaired: 2, stepsRemoved: 3, skipped: 0 },
  results: [
    { rowId: id(1), topic: 'Data project presentation: student dashboard demo', outcome: 'repaired', progress: { done: 0, total: 3 } },
    { rowId: id(2), topic: 'Admissions open: Python batch 11 January', outcome: 'repaired', progress: { done: 0, total: 4 } },
  ],
  stillPointingAtRemoved: [],
};

async function loadFile(data: unknown) {
  const input = screen.getByLabelText(/Expected result file/i);
  fireEvent.change(input, { target: { files: [new File([JSON.stringify(data)], 'expected-repair.json', { type: 'application/json' })] } });
  await screen.findByText(/expected-repair\.json/);
}

describe('DuplicateStepsMaintenance (TEMPORARY)', () => {
  const createObjectURL = vi.fn((_blob: Blob) => 'blob:x');
  beforeEach(() => {
    vi.clearAllMocks();
    indexStatus = { status: 'active', reason: null };
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    vi.mocked(apiFetch).mockImplementation(async (endpoint: string) => {
      if (endpoint === `${BASE}/index-status`) return { data: indexStatus };
      if (endpoint === `${BASE}/preview`) return { data: preview };
      if (endpoint === `${BASE}/repair`) return { data: repairResult };
      if (endpoint === `${BASE}/backups/b1/restore`) return { data: { restored: 3, rows: [
        { rowId: id(1), topic: 'Data project presentation: student dashboard demo', outcome: 'restored', reasons: [], restored: 3 },
        { rowId: id(2), topic: 'Admissions open: Python batch 11 January', outcome: 'skipped_changed', reasons: ['The Script step changed (status, updatedAt).'], restored: 0 },
      ] } };
      if (endpoint === `${BASE}/backups/b1`) return { data: { kind: 'repair-duplicate-steps-backup' } };
      return { data: {} };
    });
  });

  it('Preview shows each row topic, kept and removed steps (stage, status, owner), and marks rows different from report', async () => {
    render(<DuplicateStepsMaintenance />);
    expect(screen.getByRole('button', { name: /^Preview$/ })).toBeDisabled();
    await loadFile(expectedFile(3));
    fireEvent.click(screen.getByRole('button', { name: /^Preview$/ }));
    await screen.findByText('Data project presentation: student dashboard demo');
    const [body] = vi.mocked(apiFetch).mock.calls.filter((c) => c[0] === `${BASE}/preview`).map((c) => JSON.parse(String((c[1] as RequestInit).body)));
    expect(body.rowIds).toEqual([id(1), id(2), id(3)]);
    expect(body.expected.fromReport).toBe('2026-12-31T10:08:34.065Z');

    const rows = screen.getAllByTestId('preview-row');
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).getByText('Matches report')).toBeInTheDocument();
    expect(within(rows[0]).getByText(/Shoot · In Progress · Asha/)).toBeInTheDocument();
    expect(within(rows[0]).getByText(/Shoot · Not Started · Asha · untouched copy; the other copy has work/)).toBeInTheDocument();
    expect(within(rows[0]).getByText(/After: Shoot In Progress, Edit locked; 0 of 3 done/)).toBeInTheDocument();
    expect(within(rows[1]).getByText('Different from report')).toBeInTheDocument();
    expect(within(rows[1]).getByText(/was to be kept; it is now removed/)).toBeInTheDocument();
    expect(within(rows[2]).getByText(/Both copies have work: left for you/)).toBeInTheDocument();
    expect(screen.getByText(/different from report 1/)).toBeInTheDocument();
  });

  it('Preview can be downloaded as JSON', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    render(<DuplicateStepsMaintenance />);
    await loadFile(expectedFile(3));
    fireEvent.click(screen.getByRole('button', { name: /^Preview$/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Download preview \(JSON\)/ }));
    const blob = createObjectURL.mock.calls.at(-1)![0];
    const text = await new Promise<string>((resolve) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.readAsText(blob); });
    expect(JSON.parse(text)).toEqual(preview);
    expect((click.mock.instances.at(-1) as unknown as HTMLAnchorElement).download).toMatch(/^duplicate-steps-preview-\d{4}-\d{2}-\d{2}\.json$/);
    click.mockRestore();
  });

  it(`more than ${MAX_REPAIR_ROWS} rows: a batch must be chosen; "All" is refused`, async () => {
    render(<DuplicateStepsMaintenance />);
    await loadFile(expectedFile(30));
    expect(screen.getByText('3 selected')).toBeInTheDocument(); // batch 1 chosen
    fireEvent.change(screen.getByLabelText('Batch'), { target: { value: 'all' } });
    expect(screen.getByRole('alert')).toHaveTextContent(`At most ${MAX_REPAIR_ROWS} rows at a time`);
    expect(screen.getByRole('button', { name: /^Preview$/ })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Batch'), { target: { value: '2' } });
    expect(screen.getByText('27 selected')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Preview$/ })).toBeDisabled();
  });

  it('Repair asks first, sends only the rows to repair with their Preview fingerprints, shows the result by topic; Undo restores', async () => {
    render(<DuplicateStepsMaintenance />);
    await loadFile(expectedFile(3));
    fireEvent.click(screen.getByRole('button', { name: /^Preview$/ }));
    const repairBtn = await screen.findByRole('button', { name: 'Repair 2 rows' });

    vi.mocked(confirmDialog).mockResolvedValueOnce(false);
    fireEvent.click(repairBtn);
    await waitFor(() => expect(confirmDialog).toHaveBeenCalledTimes(1));
    expect(vi.mocked(apiFetch).mock.calls.some((c) => c[0] === `${BASE}/repair`)).toBe(false);
    expect(String(vi.mocked(confirmDialog).mock.calls[0][0].message)).toMatch(/3 duplicate steps will be removed.*1 row is different from the report/);

    vi.mocked(confirmDialog).mockResolvedValueOnce(true);
    fireEvent.click(repairBtn);
    await screen.findByText(/Repaired 2 of 2 rows; 3 steps removed; 0 skipped\. Nothing points at a removed step\./);
    const call = vi.mocked(apiFetch).mock.calls.find((c) => c[0] === `${BASE}/repair`)!;
    expect(JSON.parse(String((call[1] as RequestInit).body))).toEqual({ rowIds: [id(1), id(2)], fingerprints: { [id(1)]: 'fp1', [id(2)]: 'fp2' } });
    expect(screen.getByText('Admissions open: Python batch 11 January')).toBeInTheDocument();

    vi.mocked(confirmDialog).mockResolvedValueOnce(true);
    fireEvent.click(screen.getByRole('button', { name: /Undo this repair/ }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Undone: 1 row(s) restored, 1 skipped.'));
    const undoList = screen.getByLabelText('Undo result');
    expect(within(undoList).getByText(/it changed after the repair\. The Script step changed \(status, updatedAt\)\./)).toBeInTheDocument();
    expect(within(undoList).getByText('Admissions open: Python batch 11 January')).toBeInTheDocument();
    const undo = vi.mocked(apiFetch).mock.calls.find((c) => c[0] === `${BASE}/backups/b1/restore`)!;
    expect(JSON.parse(String((undo[1] as RequestInit).body))).toEqual({ confirm: true });
  });

  it('a file without row ids is refused', async () => {
    render(<DuplicateStepsMaintenance />);
    fireEvent.change(screen.getByLabelText(/Expected result file/i), { target: { files: [new File(['{"rows": 3}'], 'x.json')] } });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/not an expected-result file/)));
    expect(screen.getByRole('button', { name: /^Preview$/ })).toBeDisabled();
  });

  it.each([
    [{ status: 'active', reason: null }, 'Active', null],
    [{ status: 'not built', reason: '2 row stage(s) still have more than one step' }, 'Not built', '2 row stage(s) still have more than one step'],
    [{ status: 'failed', reason: 'the database refused the build: not authorized' }, 'Failed', 'the database refused the build: not authorized'],
  ])('shows the database rule status %#', async (status, label, reason) => {
    indexStatus = status;
    render(<DuplicateStepsMaintenance />);
    const box = screen.getByLabelText('Database rule');
    expect(await within(box).findByText(label)).toBeInTheDocument();
    if (reason) expect(within(box).getByText(reason)).toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledWith(`${BASE}/index-status`);
    indexStatus = { status: 'active', reason: null };
    fireEvent.click(within(box).getByRole('button', { name: 'Check again' }));
    expect(await within(box).findByText('Active')).toBeInTheDocument();
  });
});
