import '@testing-library/jest-dom';
import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClientProvider, focusManager } from '@tanstack/react-query';

/**
 * Phase PERF:
 * - the Tracker reads 50 steps a page, "Load more" adds the next, and the filter counts are the server's totals;
 * - with the app's query settings a window focus sends at most one request;
 * - the standalone shell is the screen height minus the bottom inset (no 34px scroll);
 * - new avatars are cropped to 256×256.
 */

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { _id: 'me-1', id: 'me-1', name: 'Asha', role: 'creative_lead', status: 'active', permissions: [] }, hasPermission: () => true }),
}));
vi.mock('../hooks/useSocket', () => ({
  useSocket: () => ({ isConnected: true, on: () => () => {}, emit: vi.fn(), socket: null }),
}));

const row = (i: number) => ({
  _id: `w${i}`, title: `Tracker step ${i}`, workType: 'Reel', status: 'In Progress', priority: 'Normal', stageKey: 'Edit', stageOrder: 3,
  revisions: 0, deadline: new Date(Date.now() + 86400000).toISOString(), estimatedEffortHrs: 1, timeLabels: [], isOverdue: false,
  ownerId: { _id: 'o1', name: 'Hrishi' }, departmentId: { _id: 'd1', name: 'Creative', code: 'CR' },
});
const COUNTS = { all: 73, overdue: 4, done_late: 2, blocked: 1 };
const apiFetch = vi.fn(async (url: string, _init?: unknown) => {
  if (url.startsWith('/api/work?')) {
    const q = new URLSearchParams(url.split('?')[1]);
    const page = Number(q.get('page'));
    const limit = Number(q.get('limit'));
    const from = (page - 1) * limit;
    const data = Array.from({ length: Math.max(0, Math.min(limit, 73 - from)) }, (_, k) => row(from + k + 1));
    return { data, meta: { page, limit, total: 73, hasMore: from + data.length < 73, counts: COUNTS } };
  }
  if (url === '/api/my-work') return { data: { overdue: [], today: [], thisWeek: [], upcoming: [], completed: [], stats: { activeCount: 0, overdueCount: 0, todayCount: 0, completedCount: 0, avgRevisions: 0 } } };
  if (url.startsWith('/api/review-hub/v2/counts')) return { data: { tabs: [], total: 0 } };
  if (url === '/api/chat/channels') return { channels: [] };
  if (url.startsWith('/api/dashboard/v2/me')) return { data: null };
  return { data: [] };
});
vi.mock('../lib/api', () => ({ apiFetch: (url: string, init?: unknown) => apiFetch(url, init as any) }));

import { WorkListPage } from '../pages/work/WorkListPage';
import { MyWorkPage } from '../pages/work/MyWorkPage';
import { useHeaderChat } from '../lib/chatChannels';
import { useReviewHubBadge } from '../lib/reviewHubCounts';
import { createAppQueryClient } from '../lib/queryClient';
import { AVATAR_OUTPUT_PX } from '../components/AvatarCropModal';

const show = (ui: React.ReactElement) =>
  render(
    <QueryClientProvider client={createAppQueryClient()}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );

beforeEach(() => {
  apiFetch.mockClear();
});

describe('Phase PERF: Tracker pages', () => {
  it('shows 50 steps, the server totals on the filters, and Load more adds the rest', async () => {
    show(<WorkListPage />);
    expect(await screen.findAllByText('Tracker step 50')).not.toHaveLength(0);
    expect(screen.queryByText('Tracker step 51')).not.toBeInTheDocument();
    expect(apiFetch.mock.calls[0][0]).toMatch(/[?&]page=1&limit=50$/);
    expect(screen.getByTestId('work-count-all')).toHaveTextContent('73');
    expect(screen.getByTestId('work-count-overdue')).toHaveTextContent('4');
    expect(screen.getByTestId('work-count-done_late')).toHaveTextContent('2');
    expect(screen.getByTestId('work-count-blocked')).toHaveTextContent('1');
    expect(screen.getByText(/Showing 50 of 73/)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('work-load-more'));
    expect(await screen.findAllByText('Tracker step 73')).not.toHaveLength(0);
    expect(apiFetch.mock.calls.at(-1)?.[0]).toMatch(/[?&]page=2&limit=50$/);
    expect(screen.getByText(/Showing 73 of 73/)).toBeInTheDocument();
    expect(screen.queryByTestId('work-load-more')).not.toBeInTheDocument();
  });
});

describe('Phase PERF: window focus', () => {
  const Header: React.FC = () => {
    useHeaderChat(true, 'me-1');
    useReviewHubBadge(true);
    return null;
  };
  it('a focus event sends at most one request (header lists and My Work)', async () => {
    show(
      <>
        <Header />
        <MyWorkPage />
      </>
    );
    await waitFor(() => expect(apiFetch.mock.calls.map(([u]) => u)).toEqual(expect.arrayContaining(['/api/my-work', '/api/chat/channels'])));
    await new Promise((r) => setTimeout(r, 300));
    const before = apiFetch.mock.calls.length;
    // Every cached list is stale by now (61 s later), so only the focus settings keep it quiet.
    const realNow = Date.now.bind(Date);
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => realNow() + 61_000);
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
      window.dispatchEvent(new Event('focus'));
      document.dispatchEvent(new Event('visibilitychange'));
      await new Promise((r) => setTimeout(r, 400));
    });
    clock.mockRestore();
    expect(apiFetch.mock.calls.length - before).toBeLessThanOrEqual(1);
    focusManager.setFocused(undefined);
  });
});

describe('Phase PERF: standalone shell height and avatars', () => {
  const src = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');
  it('the shell is the screen height minus the bottom inset, so the body padding adds no scroll', () => {
    const css = src('index.css');
    const rule = css.slice(css.indexOf('.shell-min-h {'), css.indexOf('}', css.indexOf('.shell-min-h {')));
    expect(rule).toContain('min-height: calc(100dvh - env(safe-area-inset-bottom))');
    expect(rule).toContain('min-height: calc(100vh - env(safe-area-inset-bottom))');
    expect(css).toMatch(/padding-bottom:\s*env\(safe-area-inset-bottom\)/);
    const layout = src('components/Layout.tsx');
    expect(layout).toMatch(/className="shell-min-h [^"]*" data-testid="app-shell"/);
    const auth = src('components/auth/AuthShell.tsx');
    expect(auth).not.toContain('min-h-screen');
  });
  it('new avatars are cropped to 256×256', () => {
    expect(AVATAR_OUTPUT_PX).toBe(256);
  });
});
