import '@testing-library/jest-dom';
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { TrackerTab } from '../../TrackerTab';
import * as authContext from '../../../../context/AuthContext';
import { toast, resetUiFeedback } from '../../../../lib/uiFeedback';

vi.mock('../../../../context/AuthContext', () => ({ useAuth: vi.fn() }));

const calls: string[] = [];
// What a Tracker write (reschedule, skip, assign) answers in a test.
let writeResponse: Record<string, unknown> = {};
const st = (stageKey: string, order: number, over: Record<string, unknown> = {}) => ({
  _id: `${stageKey}-${order}-${Math.random()}`, stageKey, stageOrder: order, status: 'Not Started', dueDate: '2026-11-20T00:00:00.000Z', isLocked: order > 1, isSkipped: false, revisions: 0, ...over,
});
const PIECES = [
  {
    _id: 'p1', topic: 'Founder story', postingDate: '2026-11-20T00:00:00.000Z', contentType: 'Reel', workflowLabel: 'Reel · Full', calendar: 'sm', priority: 'Urgent',
    needsScript: true, needsShoot: true, pipeline: 'reel_a', rowStatus: 'approved', planId: { _id: 'pl', code: 'PLAN-2026-11-001', title: 'Nov' },
    stages: [st('Script', 1, { status: 'Approved' }), st('Shoot', 2, { status: 'In Progress', isLocked: false, ownerId: { _id: 'u1', name: 'Ravi Shooter' } }), st('Edit', 3, { isLocked: false }), st('Post', 4)],
    pendingEdit: { status: 'pending', kind: 'edit' },
    hasOverdue: true, hasBlocked: false, hasNeedsOwner: false, hasWaitingApproval: false, turnaroundDays: null, waitingFormatted: '1d 1h', workTimeFormatted: '—', approvalWaitFormatted: '—', lateByFormatted: '1d', remarks: 'Shoot on Tuesday',
  },
  {
    _id: 'p2', topic: 'Campus walk cutdown', postingDate: '2026-11-22T00:00:00.000Z', contentType: 'Reel', workflowLabel: 'Reel · Edit only', calendar: 'sm',
    needsScript: false, needsShoot: false, pipeline: 'reel_c', rowStatus: 'approved', planId: { _id: 'pl', code: 'PLAN-2026-11-001', title: 'Nov' },
    stages: [st('Edit', 1, { status: 'Blocked', isLocked: false, ownerId: { _id: 'u2', name: 'Ravi Editor' } }), st('Post', 2)],
    hasOverdue: false, hasBlocked: true, hasNeedsOwner: false, hasWaitingApproval: false, turnaroundDays: 9,
  },
  {
    _id: 'p3', topic: 'Faculty spotlight (draft)', postingDate: '2026-11-29T00:00:00.000Z', contentType: 'Static Post', calendar: 'sm',
    needsScript: false, needsShoot: false, pipeline: 'design', rowStatus: 'draft', stages: [], hasOverdue: false, hasBlocked: false, hasNeedsOwner: false, hasWaitingApproval: false,
  },
];

vi.mock('../../../../lib/api', () => ({
  apiFetch: vi.fn(async (url: string) => {
    calls.push(url);
    if (/\/(reschedule|skip)$/.test(url) || url === '/api/content-pieces/assign') return { data: writeResponse };
    if (url === '/api/content-pieces/recommend-owners') return { data: RECS };
    if (url.startsWith('/api/content-pieces')) return { data: PIECES };
    return { data: [] };
  }),
}));

// Issue 2: the API sends each step's eligible owners (the one owner rule).
const RECS = [
  { workItemId: 'w-edit', stageKey: 'Edit', stageOrder: 1, currentOwner: { _id: 'u2', name: 'Ravi Editor', email: '' }, recommendedPerson: null, rationale: 'Needs owner', candidatePool: [],
    eligibleOwners: [{ _id: 'u5', name: 'Esha Editor' }] },
  { workItemId: 'w-post', stageKey: 'Post', stageOrder: 2, recommendedPerson: null, rationale: 'Needs owner', candidatePool: [],
    eligibleOwners: [{ _id: 'u9', name: 'Sam Poster' }] },
];

const Loc: React.FC = () => <div data-testid="loc">{useLocation().search}</div>;
const show = (path: string, role = 'sm_manager') => {
  (authContext.useAuth as any).mockReturnValue({ user: { role, name: 'User' }, hasPermission: () => true });
  return render(
    <MemoryRouter initialEntries={[path]}>
      <TrackerTab />
      <Loc />
    </MemoryRouter>
  );
};
const titles = () => screen.queryAllByTestId('tracker-row').map((r) => within(r).getAllByRole('button')[0].textContent);

beforeEach(() => {
  calls.length = 0;
});

describe('Content Flow Tracker', () => {
  it('assign dialog: each step offers only its eligible owners; an ineligible current owner is shown but cannot be picked', async () => {
    show('/calendar?tab=tracker');
    await waitFor(() => expect(titles()).toHaveLength(2));
    fireEvent.click(screen.getByRole('button', { name: /^Assign owners: Campus walk cutdown/ }));
    await waitFor(() => expect(screen.getAllByRole('combobox', { name: 'Assign owner' })).toHaveLength(2));
    const [editSel, postSel] = screen.getAllByRole('combobox', { name: 'Assign owner' }) as HTMLSelectElement[];
    const opts = (sel: HTMLSelectElement) => [...sel.options].map((o) => [o.value, o.textContent?.split(' ·')[0].trim(), o.disabled]);
    expect(opts(postSel)).toEqual([['', '— Needs Owner (Unassigned) —', false], ['u9', 'Sam Poster', false]]);
    expect(opts(editSel)).toEqual([['', '— Needs Owner (Unassigned) —', false], ['u2', 'Ravi Editor (cannot own this step)', true], ['u5', 'Esha Editor', false]]);
  });

  it('shows approved rows with a count; filters write to the URL and survive a refresh', async () => {
    const first = show('/calendar?tab=tracker');
    await waitFor(() => expect(titles()).toEqual(['Founder story', 'Campus walk cutdown']));
    expect(screen.getByTestId('tracker-count')).toHaveTextContent('2 posts');

    fireEvent.change(screen.getByLabelText('Workflow'), { target: { value: 'edit_only' } });
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'blocked' } });
    fireEvent.change(screen.getByLabelText('Month (publish date)'), { target: { value: '2026-11' } });
    await waitFor(() => expect(titles()).toEqual(['Campus walk cutdown']));
    const search = screen.getByTestId('loc').textContent!;
    expect(new URLSearchParams(search).get('workflow')).toBe('edit_only');
    expect(new URLSearchParams(search).get('status')).toBe('blocked');
    expect(new URLSearchParams(search).get('tab')).toBe('tracker');
    await waitFor(() => expect(calls.some((u) => u.includes('month=2026-11'))).toBe(true));
    expect(screen.getByRole('button', { name: 'Remove filter: Edit only' })).toBeInTheDocument();
    first.unmount();

    // "Refresh": the same URL brings back the same filters and rows.
    show(`/calendar${search}`);
    await waitFor(() => expect(titles()).toEqual(['Campus walk cutdown']));
    expect(screen.getByLabelText('Workflow')).toHaveValue('edit_only');
    expect(screen.getByLabelText('Status')).toHaveValue('blocked');
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    await waitFor(() => expect(titles()).toEqual(['Founder story', 'Campus walk cutdown']));
    expect(new URLSearchParams(screen.getByTestId('loc').textContent!).get('workflow')).toBeNull();
  });

  it('owner names: first name + last initial when first names clash among the rows shown; full name in the tooltip', async () => {
    show('/calendar?tab=tracker');
    await waitFor(() => expect(titles()).toHaveLength(2));
    const [founder, walk] = screen.getAllByTestId('tracker-row');
    const ownerButton = (scope: HTMLElement, name: string) => within(scope).getAllByTitle(name).find((e) => e.tagName === 'BUTTON')!;
    expect(ownerButton(founder, 'Ravi Shooter').textContent).toMatch(/Ravi S\.$/);
    expect(ownerButton(walk, 'Ravi Editor').textContent).toMatch(/Ravi E\.$/);
    // Only one Ravi shown: first name only.
    fireEvent.change(screen.getByLabelText('Workflow'), { target: { value: 'edit_only' } });
    await waitFor(() => expect(titles()).toEqual(['Campus walk cutdown']));
    const only = ownerButton(screen.getByTestId('tracker-row'), 'Ravi Editor');
    expect(only.textContent).toMatch(/Ravi$/);
    expect(only.textContent).not.toMatch(/Ravi E\./);
  });

  it('rows with no steps show only under "Not approved yet", labelled that way', async () => {
    show('/calendar?tab=tracker&status=not_approved');
    await waitFor(() => expect(titles()).toEqual(['Faculty spotlight (draft)']));
    expect(screen.getAllByText('Not approved yet').length).toBeGreaterThan(0);
  });

  it('the Profile "Needs owner" link applies the filter', async () => {
    show('/calendar?tab=tracker&needsOwner=true');
    await waitFor(() => expect(screen.getByLabelText('Status')).toHaveValue('needs_owner'));
    expect(screen.getByTestId('tracker-empty')).toBeInTheDocument();
  });

  it('a row: one date format, publish date, current state, and details on expand (Turnaround "—" or "N days")', async () => {
    show('/calendar?tab=tracker');
    await waitFor(() => expect(titles()).toHaveLength(2));
    const [founder, walk] = screen.getAllByTestId('tracker-row');
    expect(founder).toHaveTextContent('Publish date20 Nov');
    expect(within(founder).getByTestId('tracker-state')).toHaveTextContent('Shoot · In progress');
    expect(founder).toHaveTextContent('Due 20 Nov');
    expect(founder).not.toHaveTextContent(/\d+\/\d+\/\d{4}/);
    expect(within(founder).getByText('Urgent')).toBeInTheDocument();
    expect(within(founder).getByText('Reel · Full')).toBeInTheDocument();
    // Edit only: Script and Shoot are shown as not needed.
    expect(within(walk).getAllByText('Not needed')).toHaveLength(2);

    expect(within(founder).queryByTestId('tracker-details')).not.toBeInTheDocument();
    fireEvent.click(within(founder).getByRole('button', { name: 'Details' }));
    const details = within(founder).getByTestId('tracker-details');
    for (const label of ['Waiting', 'Work time', 'Approval wait', 'Late by', 'Approval', 'Posting owner', 'Turnaround', 'Remarks']) expect(details).toHaveTextContent(label);
    expect(details).toHaveTextContent('Waiting1d 1h');
    expect(details).toHaveTextContent('Turnaround—');
    expect(details).toHaveTextContent('RemarksShoot on Tuesday');
    fireEvent.click(within(walk).getByRole('button', { name: 'Details' }));
    expect(within(walk).getByTestId('tracker-details')).toHaveTextContent('Turnaround9 days');
  });

  it('roles: SM manager gets actions; executive sees the same rows with no actions', async () => {
    const sm = show('/calendar?tab=tracker');
    await waitFor(() => expect(titles()).toHaveLength(2));
    expect(screen.getAllByRole('button', { name: /^Assign owners:/ })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: /^Change publish date:/ })).toHaveLength(2);
    sm.unmount();
    show('/calendar?tab=tracker', 'creative_head');
    await waitFor(() => expect(titles()).toEqual(['Founder story', 'Campus walk cutdown']));
    expect(screen.queryByRole('button', { name: /^Assign owners:/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Change publish date:/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^More actions:/ })).not.toBeInTheDocument();
  });
});

describe('Tracker actions on approved posts: a reason first; a request is not a success', () => {
  let info: ReturnType<typeof vi.spyOn>;
  let success: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    resetUiFeedback();
    writeResponse = {};
    info = vi.spyOn(toast, 'info');
    success = vi.spyOn(toast, 'success');
  });
  const giveReason = async (title: string) => {
    const dlg = await screen.findByRole('dialog', { name: title });
    fireEvent.change(within(dlg).getByRole('textbox'), { target: { value: 'The client moved the launch' } });
    fireEvent.click(within(dlg).getByRole('button', { name: 'Send for approval' }));
  };

  it('shows the same pending badge as the grid after a refetch', async () => {
    show('/calendar?tab=tracker');
    await waitFor(() => expect(titles()).toHaveLength(2));
    const row = screen.getAllByTestId('tracker-row')[0];
    expect(within(row).getByTestId('pending-edit-badge')).toHaveTextContent('Edit waiting for approval');
    expect(within(screen.getAllByTestId('tracker-row')[1]).queryByTestId('pending-edit-badge')).not.toBeInTheDocument();
  });

  for (const requested of [true, false]) {
    const outcome = requested ? 'request → info message' : 'applied → success message';

    it(`reschedule: ${outcome}`, async () => {
      writeResponse = { editRequested: requested };
      show('/calendar?tab=tracker');
      await waitFor(() => expect(titles()).toHaveLength(2));
      fireEvent.click(screen.getByRole('button', { name: 'Change publish date: Founder story' }));
      const dlg = await screen.findByRole('dialog', { name: 'Change publish date' });
      fireEvent.change(dlg.querySelector('input[type="date"]')!, { target: { value: '2026-11-25' } });
      fireEvent.click(within(dlg).getByRole('button', { name: 'Update Date' }));
      await giveReason('Reason for the new publish date');
      await waitFor(() => expect(calls.some((u) => u.endsWith('/p1/reschedule'))).toBe(true));
      if (requested) {
        await waitFor(() => expect(info).toHaveBeenCalledWith(expect.stringContaining('Sent to the approver for approval')));
        expect(success).not.toHaveBeenCalled();
      } else {
        await waitFor(() => expect(success).toHaveBeenCalledWith('Publish date changed.'));
        expect(info).not.toHaveBeenCalled();
      }
    });

    it(`skip a step: ${outcome}`, async () => {
      writeResponse = { editRequested: requested };
      show('/calendar?tab=tracker');
      await waitFor(() => expect(titles()).toHaveLength(2));
      fireEvent.click(screen.getByRole('button', { name: 'More actions: Founder story' }));
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Skip Edit step' }));
      await giveReason('Reason to skip this step');
      if (requested) {
        await waitFor(() => expect(info).toHaveBeenCalledWith(expect.stringContaining('Sent to the approver for approval')));
        expect(success).not.toHaveBeenCalled();
      } else {
        await waitFor(() => expect(success).toHaveBeenCalledWith('Step skipped.'));
        expect(info).not.toHaveBeenCalled();
      }
    });

    it(`assign owners: ${outcome}`, async () => {
      writeResponse = requested ? { editRequested: true, assigned: [], requests: [{}] } : { editRequested: false, assigned: [{}], requests: [] };
      show('/calendar?tab=tracker');
      await waitFor(() => expect(titles()).toHaveLength(2));
      fireEvent.click(screen.getByRole('button', { name: /^Assign owners: Campus walk cutdown/ }));
      await waitFor(() => expect(screen.getAllByRole('combobox', { name: 'Assign owner' })).toHaveLength(2));
      fireEvent.change(screen.getAllByRole('combobox', { name: 'Assign owner' })[0], { target: { value: 'u5' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save Stage Assignments' }));
      await giveReason('Reason for these owner changes');
      if (requested) {
        await waitFor(() => expect(info).toHaveBeenCalledWith(expect.stringContaining('Sent to the approver for approval')));
        expect(success).not.toHaveBeenCalled();
      } else {
        await waitFor(() => expect(success).toHaveBeenCalledWith('1 owner assigned.'));
        expect(info).not.toHaveBeenCalled();
      }
    });
  }
});
