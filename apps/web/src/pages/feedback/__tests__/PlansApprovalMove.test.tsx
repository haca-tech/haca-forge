import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PlansApprovalTab } from '../PlansApprovalTab';
import * as authContext from '../../../context/AuthContext';
import * as apiModule from '../../../lib/api';

// "Plan approvals" tab, move request block: it reads pendingMove as the API stores and sends it
// (calendar = target, requestedById, requestedAt, reason, version), not fields the API never sends.
vi.mock('../../../context/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../../../lib/api', () => ({ apiFetch: vi.fn() }));

const apiFetch = apiModule.apiFetch as unknown as ReturnType<typeof vi.fn>;
const useAuth = authContext.useAuth as unknown as ReturnType<typeof vi.fn>;

const planWith = (pendingMove: Record<string, unknown>) => ({
  _id: 'p1', code: 'PLAN-2026-12-002', title: 'Sales week', kind: 'individual', calendar: 'sales', status: 'Approved',
  periodStart: '2026-12-01T00:00:00.000Z', periodEnd: '2026-12-31T00:00:00.000Z', createdAt: '2026-11-20T00:00:00.000Z', submittedAt: '2026-11-21T00:00:00.000Z',
  createdById: { _id: 'sm1', name: 'Sam Manager', email: 'sm@x.test' }, rowCount: 1, submittedRowCount: 0, approvedRowCount: 1, pendingEditRowCount: 0,
  // Exactly the stored shape (plan.model.js pendingMove); no fromCalendar / toCalendar / requestedByName.
  pendingMove: { status: 'pending', calendar: 'other', reason: 'It belongs to Other', requestedById: 'sm1', requestedAt: '2026-12-03T10:00:00.000Z', comment: null, commentById: null, commentAt: null, version: 3, ...pendingMove },
  rows: [],
});

let plan: ReturnType<typeof planWith>;
const posts: Array<[string, any]> = [];
beforeEach(() => {
  vi.clearAllMocks();
  posts.length = 0;
  useAuth.mockReturnValue({ user: { _id: 'cm1', role: 'creative_lead', name: 'CM' }, hasPermission: () => true });
  apiFetch.mockImplementation(async (url: string, opts?: { method?: string; body?: string }) => {
    if (opts?.method === 'POST') {
      posts.push([url, JSON.parse(opts.body || '{}')]);
      return { data: {} };
    }
    if (url === '/api/calendar-plans') return { data: [plan] };
    if (url === '/api/calendar-plans/p1') return { data: plan };
    return { data: [] };
  });
});
const show = () => render(<MemoryRouter><PlansApprovalTab /></MemoryRouter>);

describe('Plan approvals tab: move request block', () => {
  it('shows source → target calendar names, the requester and when, from the fields the API sends', async () => {
    plan = planWith({});
    show();
    expect(await screen.findByText('Calendar Move Request (Sales Calendar → Other)')).toBeInTheDocument();
    expect(screen.getByText(/Requested by Sam Manager ·/)).toBeInTheDocument();
    expect(screen.getByText('It belongs to Other')).toBeInTheDocument();
    expect(screen.queryByText(/undefined/)).not.toBeInTheDocument();
  });

  it('a requester other than the plan creator is shown as "SM Manager"', async () => {
    plan = planWith({ requestedById: 'sm2' });
    show();
    expect(await screen.findByText(/Requested by SM Manager/)).toBeInTheDocument();
  });

  it('decides on the version the API sent', async () => {
    plan = planWith({});
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Approve Move' }));
    await waitFor(() => expect(posts).toEqual([['/api/calendar-plans/p1/move-request/decision', { action: 'approve', requestVersion: 3 }]]));
  });
});
