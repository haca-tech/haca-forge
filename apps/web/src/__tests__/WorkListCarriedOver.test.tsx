import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';

/**
 * Phase DM: the Dashboard's carried-over line opens /work?carriedOver=YYYY-MM (and its calendar).
 * The Work list passes the filter to GET /api/work, shows it, and Clear removes it.
 */

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { _id: 'me-1', id: 'me-1', name: 'Asha', role: 'creative_lead', status: 'active', permissions: [] }, hasPermission: () => true }),
}));
vi.mock('../hooks/useSocket', () => ({
  useSocket: () => ({ isConnected: true, on: () => () => {}, emit: vi.fn(), socket: null }),
}));

const apiFetch = vi.fn(async (url: string, _init?: unknown) => {
  if (url.startsWith('/api/work?')) {
    const q = new URLSearchParams(url.split('?')[1]);
    const carried = q.get('carriedOver');
    const data = carried
      ? [{ _id: 'c1', title: 'Carried design', workType: 'Reel', status: 'Not Started', priority: 'Normal', stageKey: 'Design', revisions: 0, deadline: '2026-12-18T00:00:00.000Z', estimatedEffortHrs: 1, timeLabels: [] }]
      : [];
    return { data, meta: { page: 1, limit: 50, total: data.length, hasMore: false, counts: { all: data.length, overdue: 0, done_late: 0, blocked: 0 } } };
  }
  return { data: [] };
});
vi.mock('../lib/api', () => ({ apiFetch: (url: string, init?: unknown) => apiFetch(url, init as any) }));

import { WorkListPage } from '../pages/work/WorkListPage';
import { createAppQueryClient } from '../lib/queryClient';

const Probe = () => {
  const loc = useLocation();
  return <div data-testid="location">{`${loc.pathname}${loc.search}`}</div>;
};
const show = (path: string) =>
  render(
    <QueryClientProvider client={createAppQueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/work" element={<WorkListPage />} />
        </Routes>
        <Probe />
      </MemoryRouter>
    </QueryClientProvider>
  );
const workCalls = () => apiFetch.mock.calls.map(([u]) => u).filter((u) => u.startsWith('/api/work?'));

beforeEach(() => {
  apiFetch.mockClear();
});

describe('Phase DM: Work list carried-over filter', () => {
  it('passes ?carriedOver= and its calendar to the API, shows the filter, and Clear removes both', async () => {
    show('/work?carriedOver=2027-01&calendar=ads');
    expect(await screen.findAllByText('Carried design')).not.toHaveLength(0);
    const q = new URLSearchParams(workCalls()[0].split('?')[1]);
    expect([q.get('carriedOver'), q.get('calendar')]).toEqual(['2027-01', 'ads']);
    expect(screen.getByTestId('work-filter-carried-over')).toHaveTextContent('Unfinished from earlier months');
    fireEvent.click(screen.getByTestId('work-filter-carried-over-clear'));
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent(/^\/work$/));
    expect(screen.queryByTestId('work-filter-carried-over')).not.toBeInTheDocument();
    await waitFor(() => expect(workCalls().at(-1)).not.toMatch(/carriedOver/));
  });

  it('a plain visit or a bad month sends no filter', async () => {
    show('/work?carriedOver=nope&calendar=ads');
    await waitFor(() => expect(workCalls().length).toBeGreaterThan(0));
    expect(workCalls()[0]).not.toMatch(/carriedOver|calendar=/);
    expect(screen.queryByTestId('work-filter-carried-over')).not.toBeInTheDocument();
  });
});
