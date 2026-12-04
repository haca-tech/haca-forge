import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PlansTab } from '../PlansTab';
import { toast, resetUiFeedback } from '../../../lib/uiFeedback';
import * as authContext from '../../../context/AuthContext';
import * as apiModule from '../../../lib/api';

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

/**
 * Plans tab, SM Manager: deleting an approved row and moving a plan with approved rows ask for a
 * reason; the answer says whether a request was sent (info) or the change applied (success).
 */
const ROW = {
  _id: 'r1', topic: 'One-off poster', contentType: 'Static Post', type: 'Static Post', postingDate: '2031-11-12T00:00:00.000Z',
  rowStatus: 'approved', stagePlan: [], brief: 'Brief', pendingEdit: null,
};
const PLAN = {
  _id: 'p1', code: 'PLAN-2031-11-002', title: 'Individual work', kind: 'individual', calendar: 'sm', status: 'Approved',
  periodStart: '2031-11-12T00:00:00.000Z', periodEnd: '2031-11-12T23:59:59.999Z', createdAt: '2031-11-01T00:00:00.000Z', rowCount: 1,
  createdById: { _id: 'sm1', name: 'SM' }, rows: [ROW],
};
let writeAnswer: Record<string, unknown> = {};
const apiFetch = apiModule.apiFetch as unknown as ReturnType<typeof vi.fn>;
const writes = () => apiFetch.mock.calls.filter(([, o]: any[]) => o?.method && o.method !== 'GET');

const show = async () => {
  render(
    <MemoryRouter>
      <PlansTab selectedCalendar="all" />
    </MemoryRouter>
  );
  fireEvent.click(await screen.findByRole('button', { name: /Individual work/ }));
  await screen.findAllByText('One-off poster');
};
const giveReason = async (title: string) => {
  const dlg = await screen.findByRole('dialog', { name: title });
  fireEvent.change(within(dlg).getByRole('textbox'), { target: { value: 'The client cancelled this one' } });
  fireEvent.click(within(dlg).getByRole('button', { name: 'Send for approval' }));
};

describe('Plans tab: requests on approved rows', () => {
  let info: ReturnType<typeof vi.spyOn>;
  let success: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    resetUiFeedback();
    vi.clearAllMocks();
    info = vi.spyOn(toast, 'info');
    success = vi.spyOn(toast, 'success');
    (authContext.useAuth as any).mockReturnValue({ user: { _id: 'sm1', role: 'sm_manager', name: 'SM' }, hasPermission: () => true });
    apiFetch.mockImplementation(async (url: string, o?: any) => {
      if (o?.method && o.method !== 'GET') return { data: writeAnswer };
      if (url === '/api/calendar-plans' || url.startsWith('/api/calendar-plans?')) return { data: [PLAN] };
      if (url === '/api/calendar-plans/p1') return { data: PLAN };
      return { data: [] };
    });
  });

  for (const requested of [true, false]) {
    const outcome = requested ? 'request → info message' : 'applied → success message';

    it(`delete an approved row: ${outcome}`, async () => {
      writeAnswer = { editRequested: requested };
      await show();
      fireEvent.click(screen.getByRole('button', { name: 'Ask to delete this approved row' }));
      await giveReason('Reason to delete "One-off poster"');
      await waitFor(() => expect(writes().some(([u, o]: any[]) => u === '/api/calendar-plans/p1/rows/r1' && o.method === 'DELETE')).toBe(true));
      const [, opts] = writes().find(([u]: any[]) => u === '/api/calendar-plans/p1/rows/r1')!;
      expect(JSON.parse(opts.body)).toEqual({ reason: 'The client cancelled this one' });
      if (requested) {
        await waitFor(() => expect(info).toHaveBeenCalledWith(expect.stringContaining('Sent to the approver for approval')));
        expect(success).not.toHaveBeenCalled();
      } else {
        await waitFor(() => expect(success).toHaveBeenCalledWith('"One-off poster" deleted.'));
        expect(info).not.toHaveBeenCalled();
      }
    });

    it(`move a plan with approved rows: ${outcome}`, async () => {
      writeAnswer = { editRequested: requested };
      await show();
      const select = screen.getAllByRole('combobox').find((el) => (el as HTMLSelectElement).value === 'sm') as HTMLSelectElement;
      const other = [...select.options].find((o) => o.value !== 'sm')!.value;
      fireEvent.change(select, { target: { value: other } });
      await giveReason('Reason to move this approved plan');
      await waitFor(() => expect(writes().some(([u, o]: any[]) => u === '/api/calendar-plans/p1/calendar' && o.method === 'PATCH')).toBe(true));
      if (requested) {
        await waitFor(() => expect(info).toHaveBeenCalledWith(expect.stringContaining('Sent to the approver for approval')));
        expect(success).not.toHaveBeenCalled();
      } else {
        await waitFor(() => expect(success).toHaveBeenCalledWith('Plan moved to the other calendar.'));
        expect(info).not.toHaveBeenCalled();
      }
    });
  }

  it('shows the pending badge on an approved row with a request', async () => {
    PLAN.rows = [{ ...ROW, pendingEdit: { status: 'changes_requested', kind: 'edit' } as any }];
    try {
      await show();
      expect(screen.getAllByTestId('pending-edit-badge')[0]).toHaveTextContent('Edit changes requested');
    } finally {
      PLAN.rows = [ROW];
    }
  });
});

describe('Plans tab: a link to one plan', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (authContext.useAuth as any).mockReturnValue({ user: { _id: 'sm1', role: 'sm_manager', name: 'SM' }, hasPermission: () => true });
    apiFetch.mockImplementation(async (url: string) => {
      if (url === '/api/calendar-plans' || url.startsWith('/api/calendar-plans?')) return { data: [PLAN] };
      if (url === '/api/calendar-plans/p1') return { data: PLAN };
      return { data: [] };
    });
  });

  it('?planId= opens that plan (notices back to the SM Manager)', async () => {
    render(
      <MemoryRouter initialEntries={['/calendar?tab=plans&planId=p1']}>
        <PlansTab selectedCalendar="all" />
      </MemoryRouter>
    );
    expect(await screen.findByRole('heading', { level: 2, name: 'Individual work' })).toBeInTheDocument();
    expect(apiFetch).toHaveBeenCalledWith('/api/calendar-plans/p1');
  });
});
