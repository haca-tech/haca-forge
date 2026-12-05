import '@testing-library/jest-dom';
import React from 'react';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { render, cleanup, waitFor, screen } from '@testing-library/react';

// D2 routes: /dashboard is the new page on /api/dashboard/v2; the old page is at /dashboard/legacy
// (same guard, no menu link) until D4. Landing rules are unchanged.
let currentRole = 'creative_lead';
vi.mock('../context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAuth: () => ({
    user: { _id: 'u1', id: 'u1', name: 'Test User', role: currentRole, permissions: [], profileCompletedAt: '2026-01-01' },
    isAuthenticated: true,
    isLoading: false,
    hasPermission: () => true,
    login: vi.fn(),
    logout: vi.fn(),
  }),
}));
vi.mock('../components/Layout', () => ({
  Layout: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
const apiCalls: string[] = [];
const count = (list: string) => ({ count: 0, list });
const emptyDashboard = {
  generatedAt: '2026-12-05T10:00:00.000Z',
  today: '2026-12-05',
  calendar: 'all',
  rightNow: { dueToday: count('due_today'), overdueNow: count('overdue_now'), waitingApproval: { ...count('waiting_approval'), oldestDays: null }, blockedOrPaused: count('blocked_or_paused'), postingToday: { ...count('posting_today'), completed: 0 } },
  attention: { items: [], total: 0, readOnly: false },
  board: { stages: [], total: 0 },
  comingUp: { from: '2026-12-06', to: '2026-12-08', steps: { items: [], total: 0 }, posts: { items: [], total: 0 } },
  justCompleted: { today: 0, yesterday: 0, items: [] },
  atLimit: 0,
};
vi.mock('../lib/api', () => ({
  apiFetch: vi.fn(async (url: string) => {
    apiCalls.push(String(url));
    if (url.startsWith('/api/dashboard/v2')) return { data: emptyDashboard };
    // The old page only needs to have asked; it handles a failed load itself.
    if (url.startsWith('/api/dashboard/overview')) throw new Error('not needed here');
    return { data: [], success: true };
  }),
  apiDownload: vi.fn(),
}));
vi.mock('../hooks/useSocket', () => ({
  useSocket: () => ({ isConnected: false, socket: null, on: vi.fn().mockReturnValue(() => {}), joinTask: vi.fn(), leaveTask: vi.fn(), emitTyping: vi.fn() }),
}));

import { App } from '../App';

const visit = (path: string) => {
  window.history.pushState({}, '', path);
  return render(<App />);
};

beforeAll(async () => {
  await Promise.all([import('../pages/dashboard/DashboardPage'), import('../pages/dashboard/TeamDashboardPage')]);
}, 30000);
beforeEach(() => {
  apiCalls.length = 0;
  currentRole = 'creative_lead';
});
afterEach(() => cleanup());

describe('dashboard routes (D2)', () => {
  it('/dashboard is the new page on /api/dashboard/v2', async () => {
    visit('/dashboard');
    await waitFor(() => expect(apiCalls.some((u) => u.startsWith('/api/dashboard/v2?calendar=all'))).toBe(true), { timeout: 5000 });
    expect(await screen.findByTestId('dashboard-v2')).toBeInTheDocument();
  });

  it('/dashboard/legacy still renders the old page on the old API', async () => {
    visit('/dashboard/legacy');
    await waitFor(() => expect(apiCalls.some((u) => u.startsWith('/api/dashboard/overview'))).toBe(true), { timeout: 5000 });
    expect(apiCalls.some((u) => u.startsWith('/api/dashboard/v2'))).toBe(false);
    expect(screen.queryByTestId('dashboard-v2')).toBeNull();
    expect(window.location.pathname).toBe('/dashboard/legacy');
  });

  it('leadership still lands on /dashboard', async () => {
    visit('/');
    await waitFor(() => expect(window.location.pathname).toBe('/dashboard'), { timeout: 5000 });
  });

  it('an Executive still lands on My Work, and /dashboard sends them there', async () => {
    currentRole = 'executive';
    visit('/');
    await waitFor(() => expect(window.location.pathname).toBe('/my-work'), { timeout: 5000 });
    cleanup();
    visit('/dashboard');
    await waitFor(() => expect(window.location.pathname).toBe('/my-work'), { timeout: 5000 });
    expect(apiCalls.some((u) => u.startsWith('/api/dashboard/v2'))).toBe(false);
  });
});
