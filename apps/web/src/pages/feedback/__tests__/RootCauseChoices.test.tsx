import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { CANONICAL_REVISION_ROOT_CAUSES } from '@mmp/shared';
import { ReviewPanel } from '../review-studio/ReviewPanel';
import { WorkDetailPage } from '../../work/WorkDetailPage';
import { IssuesBlockersPage } from '../../issues/IssuesBlockersPage';
import * as authContext from '../../../context/AuthContext';
import * as apiModule from '../../../lib/api';

vi.mock('../../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../../lib/api', () => ({ apiFetch: vi.fn() }));

const apiFetch = apiModule.apiFetch as unknown as ReturnType<typeof vi.fn>;
const useAuth = authContext.useAuth as unknown as ReturnType<typeof vi.fn>;
const CANONICAL = [...CANONICAL_REVISION_ROOT_CAUSES];
const optionValues = (select: HTMLElement) => Array.from(select.querySelectorAll('option')).map((o) => o.value);
const now = new Date().toISOString();

const workItem = {
  _id: 'w1',
  title: 'Root cause test item',
  workType: 'Reel',
  deadline: now,
  status: 'Feedback',
  revisions: 4,
  reviewRequired: true,
  ownerId: { _id: 'owner-1', name: 'Sample Owner', email: 'o@example.invalid', role: 'executive' },
};

beforeEach(() => {
  vi.clearAllMocks();
  useAuth.mockReturnValue({ user: { _id: 'head-1', role: 'creative_lead', name: 'Head' }, hasPermission: () => true });
});

describe('Revision root causes: only the 7 canonical values are offered', () => {
  it('Review Studio revision dialog', () => {
    render(<ReviewPanel layout="desktop" hasComments commentCount={1} onApprove={vi.fn()} onRequestRevision={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /request revision/i }));
    // Rework tracking: nothing chosen until the reviewer picks a cause; the 7 causes, in groups.
    const select = screen.getByLabelText(/^cause/i);
    expect(optionValues(select)).toEqual(['', ...CANONICAL.filter((c) => ['Technical error', 'Brand guideline deviation'].includes(c)), ...CANONICAL.filter((c) => !['Technical error', 'Brand guideline deviation', 'Other'].includes(c)), 'Other']);
    expect((select as HTMLSelectElement).value).toBe('');
    expect(Array.from(select.querySelectorAll('optgroup')).map((g) => g.label)).toEqual(['Worker side', 'Not worker side', 'Other']);
  });

  it('Work Detail Request Rework', async () => {
    apiFetch.mockImplementation((url: string) => {
      if (url === '/api/work/w1') {
        return Promise.resolve({ data: { ...workItem, status: 'Pending', stageKey: 'Content', latestSubmission: { _id: 's1', status: 'submitted', version: 1 } } });
      }
      return Promise.resolve({ data: [] });
    });
    render(
      <MemoryRouter initialEntries={['/work/w1']}>
        <Routes>
          <Route path="/work/:id" element={<WorkDetailPage />} />
        </Routes>
      </MemoryRouter>
    );
    fireEvent.click((await screen.findAllByRole('button', { name: 'Request Rework' }))[0]);
    const dialog = screen.getByRole('dialog', { name: 'Request Rework' });
    const select = within(dialog).getByLabelText(/^cause/i);
    expect([...optionValues(select)].sort()).toEqual(['', ...CANONICAL].sort());
    expect((select as HTMLSelectElement).value).toBe('');
    // Send stays off until a cause is chosen.
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Fix the hook' } });
    expect(within(dialog).getByRole('button', { name: 'Request Rework' })).toBeDisabled();
    fireEvent.change(select, { target: { value: 'Scope change' } });
    expect(within(dialog).getByRole('button', { name: 'Request Rework' })).not.toBeDisabled();
  });

  it('Issues & Blockers Classify Root Cause', async () => {
    apiFetch.mockImplementation((url: string) => {
      if (url === '/api/revisions/flags') return Promise.resolve({ data: [{ _id: 'f1', workItemId: workItem, ownerId: workItem.ownerId, revisionsCount: 4, baselineAvg: 1.5, isFlagged: true, flaggedAt: now, rootCause: null }] });
      return Promise.resolve({ data: [] });
    });
    render(<MemoryRouter><IssuesBlockersPage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: /Revision Flags/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Classify Root Cause/ }));
    const select = screen.getAllByRole('combobox').find((el) => optionValues(el).includes('Brief unclear'))!;
    expect(optionValues(select)).toEqual(CANONICAL);
  });
});

describe('Legacy root causes stay readable', () => {
  it('Issues & Blockers renders a flag saved with a legacy cause', async () => {
    apiFetch.mockImplementation((url: string) => {
      if (url === '/api/revisions/flags') return Promise.resolve({ data: [{ _id: 'f2', workItemId: workItem, ownerId: workItem.ownerId, revisionsCount: 5, baselineAvg: 1.5, isFlagged: true, flaggedAt: now, rootCause: 'Visual defect', classifiedBy: { name: 'Earlier Lead' } }] });
      return Promise.resolve({ data: [] });
    });
    render(<MemoryRouter><IssuesBlockersPage /></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: /Revision Flags/ }));
    expect(await screen.findByText('Visual defect')).toBeInTheDocument();
    expect(apiFetch.mock.calls.every(([, opts]: any[]) => !opts || !opts.method || opts.method === 'GET')).toBe(true);
  });
});
