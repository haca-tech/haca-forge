// "Create new calendar" in the Creative Calendar header: the plan grid on the filtered calendar (else
// SM) and the first month from this one (India time) with no monthly plan. Opening it creates nothing.
import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation, useNavigate } from 'react-router-dom';
import { CalendarPage } from '../CalendarPage';
import { nextFreeMonth } from '../PlanGridPage';

let role = 'sm_manager';
let plans: Array<Record<string, unknown>> = [];
let plansFail = false;
const calls: { url: string; method: string }[] = [];

vi.mock('../../../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u1', role, name: 'Sam' }, hasPermission: () => role === 'sm_manager' }),
}));
vi.mock('../../../lib/api', () => ({
  apiFetch: vi.fn(async (url: string, opts: { method?: string } = {}) => {
    calls.push({ url, method: opts.method || 'GET' });
    if (url === '/api/calendar-plans?kind=monthly') {
      if (plansFail) throw new Error('offline');
      return { data: plans };
    }
    return { data: [] };
  }),
}));

/** The plan grid route, standing in for the real page: shows where it was opened, and can go back. */
const GridStandIn = () => {
  const loc = useLocation();
  const navigate = useNavigate();
  return (
    <div>
      <p data-testid="grid-url">{`${loc.pathname}${loc.search}`}</p>
      <button type="button" onClick={() => navigate(-1)}>
        Back
      </button>
    </div>
  );
};
const show = (entry = '/calendar') =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/calendar" element={<CalendarPage />} />
        <Route path="/calendar/plan-grid" element={<GridStandIn />} />
      </Routes>
    </MemoryRouter>
  );
const monthly = (calendar: string | null, month: string, over: Record<string, unknown> = {}) => ({ _id: `${calendar}-${month}`, kind: 'monthly', calendar, periodStart: `${month}-01T00:00:00.000Z`, status: 'Draft', ...over });
const gridUrl = async () => (await screen.findByTestId('grid-url')).textContent;

beforeEach(() => {
  role = 'sm_manager';
  plans = [];
  plansFail = false;
  calls.length = 0;
  // 1 March 2027, 01:00 in India (still 28 February in UTC): the current month is March.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2027-02-28T19:30:00.000Z'));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('nextFreeMonth', () => {
  it('starts at the given month and skips months with a monthly plan for that calendar, across the year end', () => {
    expect(nextFreeMonth([], 'sm', '2027-03')).toBe('2027-03');
    expect(nextFreeMonth([monthly('sm', '2027-11'), monthly('sm', '2027-12')], 'sm', '2027-11')).toBe('2028-01');
  });
  it('individual plans, cancelled plans and other calendars do not count; no calendar means SM', () => {
    const list = [
      monthly('sm', '2027-03', { kind: 'individual' }),
      monthly('sm', '2027-03', { status: 'Cancelled' }),
      monthly('ads', '2027-03'),
    ];
    expect(nextFreeMonth(list, 'sm', '2027-03')).toBe('2027-03');
    expect(nextFreeMonth([monthly(null, '2027-03')], 'sm', '2027-03')).toBe('2027-04');
    expect(nextFreeMonth([monthly(null, '2027-03')], 'ads', '2027-03')).toBe('2027-03');
  });
});

describe('Create new calendar (Creative Calendar header)', () => {
  it('shows for the SM Manager next to "Add individual work", with the same style and size', async () => {
    show();
    const create = await screen.findByRole('button', { name: 'Create new calendar' });
    const individual = screen.getByRole('button', { name: 'Add individual work' });
    expect(create.className).toBe(individual.className);
    expect(create).toHaveClass('ui-btn', 'ui-btn-primary', 'h-11');
    expect(create.parentElement).toBe(individual.parentElement);
  });

  it('is hidden, like "Add individual work", for users who cannot create plans', async () => {
    role = 'executive';
    show();
    await screen.findByRole('heading', { name: 'Creative Calendar' });
    expect(screen.queryByRole('button', { name: 'Create new calendar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add individual work' })).not.toBeInTheDocument();
  });

  it('opens the plan grid on SM Calendar and this month (India time) when nothing is planned', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Create new calendar' }));
    expect(await gridUrl()).toBe('/calendar/plan-grid?calendar=sm&month=2027-03');
  });

  it('uses the calendar chosen in the filter', async () => {
    show('/calendar?calendar=ads');
    fireEvent.click(await screen.findByRole('button', { name: 'Create new calendar' }));
    expect(await gridUrl()).toBe('/calendar/plan-grid?calendar=ads&month=2027-03');
  });

  it('this month already has a plan: the next free month opens (individual work does not count)', async () => {
    plans = [monthly('sm', '2027-03'), monthly('sm', '2027-04'), monthly('sm', '2027-05', { kind: 'individual' }), monthly('ads', '2027-05')];
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Create new calendar' }));
    expect(await gridUrl()).toBe('/calendar/plan-grid?calendar=sm&month=2027-05');
  });

  it('the plan list cannot be read: the grid still opens, on this month', async () => {
    plansFail = true;
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Create new calendar' }));
    expect(await gridUrl()).toBe('/calendar/plan-grid?calendar=sm&month=2027-03');
  });

  it('click, then go back: nothing was created (no write to the API)', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Create new calendar' }));
    await gridUrl();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('button', { name: 'Create new calendar' })).toBeInTheDocument();
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([]);
    expect(calls.filter((c) => c.url.startsWith('/api/calendar-plans') && c.method === 'POST')).toEqual([]);
  });

  it('"Add individual work" still opens the individual work form in the Plans tab', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Add individual work' }));
    await waitFor(() => expect(screen.getByText(/Step 1: Which calendar is this for\?/)).toBeInTheDocument());
    expect(screen.queryByTestId('grid-url')).not.toBeInTheDocument();
  });
});
