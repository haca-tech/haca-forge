import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Layout } from '../Layout';
import { REVIEW_COUNTS_CHANGED, isDecisionWrite, notifyReviewCountsChanged } from '../../lib/reviewCountsEvents';
import { REVIEW_COUNTS_DEBOUNCE_MS, REVIEW_COUNTS_INTERVAL_MS, REVIEW_HUB_COUNTS_KEY } from '../../lib/reviewHubCounts';
import { PLAN_REQUESTS_CHANGED } from '../../lib/planRequests';

/**
 * H4: the Review Hub menu badge is the /v2/counts total for this person. Hidden at 0 and for
 * read-only roles; shown on the collapsed rail; read again on a socket notification:new, every
 * 60 s, and after any decision (apiFetch signals it; the hub and review mode too). Phase PERF: not
 * on window focus (fresh for 30 s).
 */

let mockUser: any = null;
vi.mock('../../context/AuthContext', () => ({ useAuth: () => ({ user: mockUser, logout: vi.fn() }) }));

const counts = { total: 0, readOnly: false };
const apiFetch = vi.fn(async (url: string, _opts?: unknown) => {
  if (url === '/api/review-hub/v2/counts') return { data: { ...counts } };
  return { data: [] };
});
vi.mock('../../lib/api', () => ({ apiFetch: (url: string, opts?: unknown) => apiFetch(url, opts as any) }));

const socketHandlers: Record<string, Array<() => void>> = {};
vi.mock('../../hooks/useSocket', () => ({
  useSocket: () => ({
    isConnected: true,
    on: (event: string, handler: () => void) => {
      (socketHandlers[event] ||= []).push(handler);
      return () => {
        socketHandlers[event] = (socketHandlers[event] || []).filter((h) => h !== handler);
      };
    },
    emit: vi.fn(),
    joinChannel: vi.fn(),
    leaveChannel: vi.fn(),
    emitTyping: vi.fn(),
    emitRead: vi.fn(),
    socket: null,
  }),
}));

const NOTE = { _id: 'n1', title: 'Review requested', message: 'A version is waiting', type: 'submission_ready', link: '/feedback' };
const countCalls = () => apiFetch.mock.calls.filter(([u]) => u === '/api/review-hub/v2/counts').length;
const ROLE_USERS: Record<string, any> = {};
const as = (role: string) => {
  mockUser = ROLE_USERS[role] || { _id: `${role}-1`, name: role, email: `${role}@haca.test`, role };
};

function show(path = '/dashboard') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const utils = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Layout>
          <div>Page</div>
        </Layout>
      </MemoryRouter>
    </QueryClientProvider>
  );
  return { ...utils, client };
}
const rail = () => screen.queryByTestId('rail-badge-feedback');

beforeEach(() => {
  apiFetch.mockClear();
  counts.total = 0;
  counts.readOnly = false;
  for (const k of Object.keys(socketHandlers)) delete socketHandlers[k];
});
afterEach(() => {
  vi.useRealTimers();
});

describe('Review Hub badge: per role', () => {
  for (const role of ['creative_lead', 'growth_lead', 'admin', 'sm_manager', 'executive']) {
    it(`${role}: the /v2/counts total, on the collapsed rail too`, async () => {
      as(role);
      counts.total = 4;
      show();
      await waitFor(() => expect(rail()).toHaveTextContent('4'));
      expect(rail()).toHaveAccessibleName('4 to do');
      // The rail (icon-only, collapsed) holds the number; hovering only widens it.
      expect(rail()!.className).toContain('absolute');
      expect(countCalls()).toBe(1);
    });
  }

  it('hidden at 0', async () => {
    as('creative_lead');
    show();
    await waitFor(() => expect(countCalls()).toBe(1));
    expect(rail()).not.toBeInTheDocument();
  });

  for (const role of ['creative_head', 'production_head']) {
    it(`hidden for the read-only ${role}, even with a total`, async () => {
      as(role);
      counts.total = 9;
      counts.readOnly = true;
      show();
      await waitFor(() => expect(countCalls()).toBe(1));
      expect(rail()).not.toBeInTheDocument();
    });
  }

  it('a viewer without the Review Hub: no request at all', async () => {
    as('viewer');
    counts.total = 3;
    show();
    await new Promise((r) => setTimeout(r, 50));
    expect(countCalls()).toBe(0);
    expect(rail()).not.toBeInTheDocument();
  });

  it('one shared query key (no duplicate fetchers)', async () => {
    as('creative_lead');
    counts.total = 2;
    const { client } = show();
    await waitFor(() => expect(rail()).toHaveTextContent('2'));
    expect(client.getQueryCache().findAll({ queryKey: REVIEW_HUB_COUNTS_KEY })).toHaveLength(1);
    expect(client.getQueryData(REVIEW_HUB_COUNTS_KEY)).toEqual({ total: 2, readOnly: false });
  });
});

describe('Review Hub badge: updates', () => {
  const start = async () => {
    as('creative_lead');
    counts.total = 3;
    show();
    await waitFor(() => expect(rail()).toHaveTextContent('3'));
    counts.total = 1;
  };

  it('after a decision anywhere (the signal apiFetch sends)', async () => {
    await start();
    act(() => notifyReviewCountsChanged());
    await waitFor(() => expect(rail()).toHaveTextContent('1'));
  });

  it('after a decision in the hub or plan review mode (their own signal is the same event)', async () => {
    await start();
    expect(PLAN_REQUESTS_CHANGED).toBe(REVIEW_COUNTS_CHANGED);
    act(() => {
      window.dispatchEvent(new Event(PLAN_REQUESTS_CHANGED));
    });
    await waitFor(() => expect(rail()).toHaveTextContent('1'));
  });

  it('to 0: the badge goes away', async () => {
    await start();
    counts.total = 0;
    act(() => notifyReviewCountsChanged());
    await waitFor(() => expect(rail()).not.toBeInTheDocument());
  });

  it('after a socket notification:new', async () => {
    await start();
    expect(socketHandlers['notification:new']?.length).toBeGreaterThan(0);
    act(() => socketHandlers['notification:new'].forEach((h) => (h as any)(NOTE)));
    await waitFor(() => expect(rail()).toHaveTextContent('1'));
  });

  it('window focus does not read again (Phase PERF)', async () => {
    await start();
    const before = countCalls();
    act(() => {
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await new Promise((r) => setTimeout(r, REVIEW_COUNTS_DEBOUNCE_MS + 100));
    expect(countCalls()).toBe(before);
  });

  it('every 60 seconds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await start();
    const before = countCalls();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(REVIEW_COUNTS_INTERVAL_MS + 10);
    });
    await waitFor(() => expect(countCalls()).toBeGreaterThan(before));
    await waitFor(() => expect(rail()).toHaveTextContent('1'));
  });

  it('a burst of signals is one read', async () => {
    await start();
    const before = countCalls();
    act(() => {
      notifyReviewCountsChanged();
      notifyReviewCountsChanged();
      socketHandlers['notification:new'].forEach((h) => (h as any)(NOTE));
    });
    await waitFor(() => expect(rail()).toHaveTextContent('1'));
    await new Promise((r) => setTimeout(r, REVIEW_COUNTS_DEBOUNCE_MS * 3));
    expect(countCalls()).toBe(before + 1);
  });
});

describe('Which writes count as a decision', () => {
  it('the decision routes of the hub, Review Studio, plan review mode and Work Detail', () => {
    for (const url of [
      '/api/work/w9/pause-request/decide',
      '/api/revisions/flags/f1/classify',
      '/api/submissions/s1/approve',
      '/api/submissions/s1/request-revision',
      '/api/calendar-plans/p1/review',
      '/api/calendar-plans/p1/rows/r1/edit-request/decision',
      '/api/calendar-plans/p1/move-request/decision',
      '/api/work/w1/transition',
    ]) {
      expect(isDecisionWrite(url, 'POST'), url).toBe(true);
    }
    expect(isDecisionWrite('/api/work/w1', 'PATCH')).toBe(true);
  });

  it('reads and unrelated writes do not', () => {
    expect(isDecisionWrite('/api/submissions/s1/approve', 'GET')).toBe(false);
    expect(isDecisionWrite('/api/submissions/s1/approve')).toBe(false);
    for (const url of ['/api/auth/login', '/api/notifications/read-all', '/api/chat/channels/c1/messages', '/api/me/presence']) {
      expect(isDecisionWrite(url, 'POST'), url).toBe(false);
    }
  });
});
