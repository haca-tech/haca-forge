import '@testing-library/jest-dom';
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes, Link } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

/**
 * Phase PERF: live updates and caching.
 * (a) the writer's open My Work shows a new step after plan approval, with no refresh;
 * (b) the reviewer's open Review Hub shows a new submission, with no refresh;
 * - the event refreshes only the matching queries (a step's detail only when it is named);
 * - the header's chat list is read once, not on every route change, and refreshes on a chat event.
 */

let role = 'executive';
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { _id: 'me-1', id: 'me-1', name: 'Asha', role, status: 'active', permissions: [] }, hasPermission: () => true, logout: vi.fn() }),
}));

const handlers: Record<string, Array<(...args: any[]) => void>> = {};
const fire = (event: string, payload?: unknown) => act(() => (handlers[event] || []).forEach((h) => h(payload)));
vi.mock('../hooks/useSocket', () => ({
  useSocket: () => ({
    isConnected: true,
    on: (event: string, cb: (...args: any[]) => void) => {
      (handlers[event] ||= []).push(cb);
      return () => {
        handlers[event] = (handlers[event] || []).filter((h) => h !== cb);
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

const state = { approved: false, submitted: false };
const step = (id: string, topic: string) => ({
  _id: id, title: `${topic} – Script`, workType: 'Reel', stageKey: 'Script', stageOrder: 1, status: 'Not Started', priority: 'Normal',
  revisions: 0, isLocked: false, ownerId: 'me-1', contentPieceId: { _id: `p-${id}`, topic }, deadline: new Date(Date.now() + 3 * 86400000).toISOString(),
});
const hubItem = {
  kind: 'work_review', id: 'w9', stepId: 'w9', version: 1, submittedAt: '2026-12-05T06:00:00.000Z', rowCount: null,
  title: 'Founders day reel – Edit', shortTitle: 'Founders day reel – Edit', calendar: 'sm', calendarName: 'SM Calendar', step: 'Edit', type: 'Reel',
  owner: 'Hrishi', requester: null, reason: 'Version 1 submitted on time.', comment: null, dueDate: '2026-12-07', dueLabel: '7 Dec', priority: 'Normal',
  statusLabel: 'Waiting for approval', submittedState: 'on_time', submittedLabel: 'Submitted on time', daysLate: 0, waitingDays: 0, waitingLabel: '',
  overdue: false, overdueDays: 0, overdueLabel: '', subState: null, subStateLabel: '', requestType: null, plan: null, canAct: true,
  link: '/feedback/review-studio?submissionId=s9', at: '2026-12-05T06:00:00.000Z',
};
const TABS = [{ key: 'work_reviews', label: 'Work reviews', group: 'todo', count: 0 }];

const apiFetch = vi.fn(async (url: string, _init?: unknown) => {
  if (url === '/api/my-work') {
    const today = state.approved ? [step('s1', 'Open day reel')] : [];
    return { data: { overdue: [], today, thisWeek: [], upcoming: [], completed: [], stats: { activeCount: today.length, overdueCount: 0, todayCount: today.length, completedCount: 0, avgRevisions: 0 } } };
  }
  if (url.startsWith('/api/review-hub/v2/counts')) return { data: { tabs: TABS, total: state.submitted ? 1 : 0 } };
  if (url.startsWith('/api/review-hub/v2')) {
    const items = state.submitted ? [hubItem] : [];
    return { data: { viewer: 'approver', readOnly: false, tab: 'work_reviews', tabs: TABS, total: items.length, items, page: 1, pages: 1, itemsTotal: items.length } };
  }
  if (url === '/api/chat/channels') return { channels: [{ _id: 'team', type: 'team', membersCount: 3, unreadCount: state.submitted ? 2 : 0 }] };
  if (url.startsWith('/api/chat/channels/')) return { members: [] };
  if (url.startsWith('/api/dashboard/v2/me')) return { data: null };
  return { data: [] };
});
vi.mock('../lib/api', () => ({ apiFetch: (url: string, init?: unknown) => apiFetch(url, init as any) }));

import { MyWorkPage } from '../pages/work/MyWorkPage';
import { ReviewHubPage } from '../pages/feedback/ReviewHubPage';
import { useWorkChangedSync, invalidateForWorkChanged, workKeys } from '../lib/workQueries';
import { useHeaderChat } from '../lib/chatChannels';

const Sync: React.FC = () => {
  useWorkChangedSync();
  return null;
};
const calls = (prefix: string) => apiFetch.mock.calls.filter(([u]) => String(u) === prefix || String(u).startsWith(`${prefix}?`)).length;

function show(ui: React.ReactElement, path = '/') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Sync />
        {ui}
      </MemoryRouter>
    </QueryClientProvider>
  );
  return client;
}

beforeEach(() => {
  apiFetch.mockClear();
  state.approved = false;
  state.submitted = false;
  role = 'executive';
  for (const k of Object.keys(handlers)) delete handlers[k];
});

describe('Phase PERF: live updates without a refresh', () => {
  it('(a) the writer’s open My Work shows the new step after plan approval', async () => {
    show(<MyWorkPage />);
    await waitFor(() => expect(calls('/api/my-work')).toBe(1));
    expect(screen.queryByText(/Open day reel/)).not.toBeInTheDocument();
    state.approved = true;
    fire('work:changed', { workItemIds: ['s1'], pieceIds: ['p-s1'] });
    expect(await screen.findAllByText(/Open day reel/)).not.toHaveLength(0);
    expect(calls('/api/my-work')).toBe(2);
  });

  it('(b) the reviewer’s open Review Hub shows the new submission', async () => {
    role = 'creative_lead';
    show(<Routes><Route path="/feedback" element={<ReviewHubPage />} /></Routes>, '/feedback');
    await waitFor(() => expect(calls('/api/review-hub/v2')).toBeGreaterThanOrEqual(1));
    expect(screen.queryByText('Founders day reel – Edit')).not.toBeInTheDocument();
    state.submitted = true;
    fire('work:changed', { workItemIds: ['w9'], pieceIds: ['p9'] });
    expect(await screen.findByText('Founders day reel – Edit')).toBeInTheDocument();
  });

  it('refreshes only the matching queries: a step’s detail only when it is named', async () => {
    const client = new QueryClient();
    client.setQueryData(workKeys.detail('a'), { item: 1 });
    client.setQueryData(workKeys.detail('b'), { item: 2 });
    client.setQueryData(['published', 'list'], { rows: [] });
    invalidateForWorkChanged(client, { workItemIds: ['a'], pieceIds: [] });
    expect(client.getQueryState(workKeys.detail('a'))?.isInvalidated).toBe(true);
    expect(client.getQueryState(workKeys.detail('b'))?.isInvalidated).toBe(false);
    expect(client.getQueryState(['published', 'list'])?.isInvalidated).toBe(false);
  });

  it('a return visit shows the cached list at once (no loader, one background read at most)', async () => {
    const Nav: React.FC = () => (
      <>
        <Link to="/my-work">mine</Link>
        <Link to="/elsewhere">away</Link>
        <Routes>
          <Route path="/my-work" element={<MyWorkPage />} />
          <Route path="/elsewhere" element={<div>Elsewhere</div>} />
        </Routes>
      </>
    );
    state.approved = true;
    show(<Nav />, '/my-work');
    expect(await screen.findAllByText(/Open day reel/)).not.toHaveLength(0);
    fireEvent.click(screen.getByText('away'));
    await screen.findByText('Elsewhere');
    fireEvent.click(screen.getByText('mine'));
    // Shown straight from the cache, before any new read could answer.
    expect(screen.getAllByText(/Open day reel/).length).toBeGreaterThan(0);
    expect(calls('/api/my-work')).toBe(1);
  });
});

describe('Phase PERF: header chat list', () => {
  const Header: React.FC = () => {
    const chat = useHeaderChat(true, 'me-1');
    return <div data-testid="unread">{chat.unread}</div>;
  };
  const App: React.FC = () => (
    <>
      <Header />
      <Link to="/a">a</Link>
      <Link to="/b">b</Link>
      <Routes>
        <Route path="/a" element={<div>Page A</div>} />
        <Route path="/b" element={<div>Page B</div>} />
      </Routes>
    </>
  );

  it('is read once, not on every route change, and refreshes on a chat notification', async () => {
    show(<App />, '/a');
    await waitFor(() => expect(calls('/api/chat/channels')).toBe(1));
    fireEvent.click(screen.getByText('b'));
    await screen.findByText('Page B');
    fireEvent.click(screen.getByText('a'));
    await screen.findByText('Page A');
    expect(calls('/api/chat/channels')).toBe(1);
    state.submitted = true;
    fire('notification:new', { type: 'submission_ready' });
    await new Promise((r) => setTimeout(r, 400));
    expect(calls('/api/chat/channels')).toBe(1);
    fire('notification:new', { type: 'chat_message' });
    await waitFor(() => expect(screen.getByTestId('unread')).toHaveTextContent('2'));
    expect(calls('/api/chat/channels')).toBe(2);
  });
});
