import '@testing-library/jest-dom';
import React from 'react';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { render, cleanup, waitFor } from '@testing-library/react';

// R5 print routes, and (R6) the old report addresses now redirecting to the current pages.
let currentRole = 'admin';
vi.mock('../context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAuth: () => ({
    user: { _id: 'u1', id: 'u1', name: 'Test User', role: currentRole, permissions: [] },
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
vi.mock('../lib/api', () => ({
  apiFetch: vi.fn(async (url: string) => {
    apiCalls.push(String(url));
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
  await Promise.all([import('../pages/reports/ReportPrintView'), import('../pages/reports/ReportsOverviewPage'), import('../pages/reports/ReportWorkPanel')]);
}, 30000);
beforeEach(() => {
  apiCalls.length = 0;
  currentRole = 'admin';
  window.print = vi.fn() as unknown as typeof window.print;
});
afterEach(() => cleanup());

describe('print routes', () => {
  it('/reports/print is the new view on the export', async () => {
    visit('/reports/print?period=week&date=2026-12-02&calendar=sm&autoprint=0');
    await waitFor(() => expect(apiCalls.some((u) => u.startsWith('/api/reports/v2/export?period=week&date=2026-12-02&calendar=sm'))).toBe(true), { timeout: 5000 });
  });
  it('/team/:id/report is the person print view on the export (person from the route)', async () => {
    visit('/team/507f1f77bcf86cd799439011/report?period=month&date=2026-11-15&autoprint=0');
    await waitFor(() => expect(apiCalls.some((u) => u.startsWith('/api/reports/v2/export?') && u.includes('person=507f1f77bcf86cd799439011'))).toBe(true), { timeout: 5000 });
  });
  it('an Executive cannot open a profile print view (team.profile.report): no export request', async () => {
    currentRole = 'executive';
    visit('/team/u1/report?autoprint=0');
    await new Promise((r) => setTimeout(r, 300));
    expect(apiCalls.some((u) => u.startsWith('/api/reports/v2/export'))).toBe(false);
  });
});

describe('old report addresses redirect (R6)', () => {
  const noOldApi = () => {
    expect(apiCalls.some((u) => /^\/api\/reports\/(overview|overdue|production|quality|projects)/.test(u))).toBe(false);
    expect(apiCalls.some((u) => /^\/api\/team\/[^/]+\/(report|performance)/.test(u))).toBe(false);
  };
  it('/reports/legacy goes to /reports', async () => {
    visit('/reports/legacy?report=overview&month=2026-11');
    await waitFor(() => expect(window.location.pathname).toBe('/reports'));
    await waitFor(() => expect(apiCalls.some((u) => u.startsWith('/api/reports/v2?'))).toBe(true), { timeout: 5000 });
    noOldApi();
  });
  it('/reports/legacy/print goes to /reports', async () => {
    visit('/reports/legacy/print?report=overview&month=2026-11&autoprint=0');
    await waitFor(() => expect(window.location.pathname).toBe('/reports'));
    await waitFor(() => expect(apiCalls.some((u) => u.startsWith('/api/reports/v2?'))).toBe(true), { timeout: 5000 });
    expect(window.print).not.toHaveBeenCalled();
    noOldApi();
  });
  it('/reports/projects/:id opens that work in the Reports work panel', async () => {
    visit('/reports/projects/507f1f77bcf86cd799439022');
    await waitFor(() => expect(window.location.pathname).toBe('/reports'));
    expect(new URLSearchParams(window.location.search).get('work')).toBe('507f1f77bcf86cd799439022');
    await waitFor(() => expect(apiCalls).toContain('/api/reports/v2/works/507f1f77bcf86cd799439022'), { timeout: 5000 });
    noOldApi();
  });
  it('/team/:id/report/legacy goes to the current person report', async () => {
    visit('/team/507f1f77bcf86cd799439011/report/legacy?period=month&autoprint=0');
    await waitFor(() => expect(window.location.pathname).toBe('/team/507f1f77bcf86cd799439011/report'));
    noOldApi();
  });
});
