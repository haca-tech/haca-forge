import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { toast, resetUiFeedback } from '../../../lib/uiFeedback';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { TeamDirectoryPage } from '../TeamDirectoryPage';
import { WorkerProfilePage } from '../WorkerProfilePage';
import * as authContext from '../../../context/AuthContext';
import * as apiModule from '../../../lib/api';

vi.mock('../../../context/AuthContext', () => ({
  useAuth: vi.fn(),
}));

vi.mock('../../../lib/api', () => ({
  apiFetch: vi.fn(),
}));

describe('Team Directory and Worker Profile Frontend Suite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('1. Team Directory Page', () => {
    it('renders team directory with whitelist sorting and member cards', async () => {
      (authContext.useAuth as any).mockReturnValue({
        user: { _id: 'admin-1', role: 'admin', name: 'Admin User' },
      });

      (apiModule.apiFetch as any).mockResolvedValue({
        success: true,
        data: {
          items: [
            {
              _id: 'user-1',
              name: 'Test Writer One',
              preferredName: 'Alex',
              role: 'executive',
              jobRole: 'Writer',
              department: { _id: 'dept-1', name: 'SEO & Content' },
              status: 'active',
              workload: { inProgress: 2, dueThisWeek: 3, limit: 4, band: 'Busy', nextDue: '2026-11-05' },
              currentStep: {
                workItemId: 'work-1',
                title: 'Diwali Campaign Reel',
                stageKey: 'Content',
                status: 'In Progress',
                dueDate: '2026-11-05T00:00:00.000Z',
                isLate: false,
              },
              counts: {
                inProgress: 2,
                waitingApproval: 1,
                // An older API might still send a late count; the card must not show it.
                late: 3,
              },
            },
          ],
          pagination: { total: 1, page: 1, limit: 50, totalPages: 1 },
        },
      });

      render(
        <MemoryRouter initialEntries={['/team']}>
          <TeamDirectoryPage />
        </MemoryRouter>
      );

      expect(await screen.findByText('Team Directory')).toBeInTheDocument();
      expect(await screen.findByText('Alex (Test Writer One)')).toBeInTheDocument();
      // Workload in step counts with its band; no percentage.
      expect(screen.getByTestId('dir-workload')).toHaveTextContent('2 in progress · 3 due this week');
      expect(screen.getByTestId('dir-workload')).toHaveTextContent('Busy');
      expect(screen.queryByText(/\d+%/)).not.toBeInTheDocument();
      expect(screen.getByText('Diwali Campaign Reel')).toBeInTheDocument();
      expect(screen.getByText('2 in prog')).toBeInTheDocument();

      // Check sorting options strictly whitelist
      const sortSelect = screen.getByDisplayValue('Name (A – Z)');
      expect(sortSelect).toBeInTheDocument();
      const sortText = sortSelect.textContent || '';
      expect(sortText).toContain('Name');
      expect(sortText).toContain('Department');
      expect(sortText).toContain('Job Role');
      // Never sorted by load (workload is a planning tool, not a ranking).
      expect(sortText).not.toContain('Load');
      expect(sortText).not.toContain('Rating');
      expect(sortText).not.toContain('Speed');

      // No people filter on late work (late work is found by step, in the Tracker).
      expect(screen.queryByText(/Has Late Work/i)).not.toBeInTheDocument();
      // No late-step count on the card (it stays on the person's own profile).
      expect(screen.queryByText(/3 late/)).not.toBeInTheDocument();
      expect(screen.queryByTitle('Late Deliverables')).not.toBeInTheDocument();
      expect((apiModule.apiFetch as any).mock.calls.every(([url]: any[]) => !String(url).includes('hasLate'))).toBe(true);
    });
  });

  describe('2. Worker Profile Page', () => {
    const mockWorkerProfile = {
      _id: 'user-1',
      name: 'Test Writer One',
      preferredName: 'Alex',
      role: 'executive',
      jobRole: 'Writer',
      department: { _id: 'dept-1', name: 'SEO & Content' },
      status: 'active',
      createdAt: '2026-01-01T00:00:00.000Z',
      lastLoginAt: '2026-11-02T10:00:00.000Z',
      weeklyCapacityHours: 40,
      email: 'writer1@demo.haca.local',
      phone: '9000000011',
      whatsappNumber: '9000000011',
      languages: ['English', 'Hindi'],
      skills: ['Copywriting'],
      workPreferences: ['Content', 'Script'],
      kpis: {
        loadPct: 45,
        capacityBand: 'Healthy',
        inProgressCount: 2,
        waitingApprovalCount: 1,
        lateCount: 0,
        onTimeRate: 95,
        averageRating: null, // Less than 3 ratings
        ratingCount: 1,
      },
    };

    it('renders worker profile header; the old KPI strip is gone (R4: figures live on the Report tab)', async () => {
      (authContext.useAuth as any).mockReturnValue({
        user: { _id: 'head-1', role: 'creative_lead', name: 'Marketing Head' },
      });

      (apiModule.apiFetch as any).mockImplementation((url: string) => {
        if (url.includes('/overview')) {
          return Promise.resolve({
            success: true,
            data: { rightNow: [], nextUp: [], loadTrend: [] },
          });
        }
        return Promise.resolve({ success: true, data: mockWorkerProfile });
      });

      render(
        <MemoryRouter initialEntries={['/team/user-1']}>
          <Routes>
            <Route path="/team/:id" element={<WorkerProfilePage />} />
          </Routes>
        </MemoryRouter>
      );

      expect(await screen.findByText('Alex (Test Writer One)')).toBeInTheDocument();
      expect(screen.getByText('Writer')).toBeInTheDocument();
      expect(screen.getByText('SEO & Content')).toBeInTheDocument();
      // R4: no strip (on-time %, average rating); the person's figures and quality are on the Report tab.
      expect(screen.queryByText('95%')).not.toBeInTheDocument();
      expect(screen.queryByText('< 3 ratings')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Report' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Performance' })).not.toBeInTheDocument();
      expect(screen.getByText('writer1@demo.haca.local')).toBeInTheDocument();
    });

    it('renders transparency notice when worker views their own profile at /profile', async () => {
      (authContext.useAuth as any).mockReturnValue({
        user: { _id: 'user-1', role: 'executive', name: 'Test Writer One' },
      });

      (apiModule.apiFetch as any).mockImplementation((url: string) => {
        if (url.includes('/overview')) {
          return Promise.resolve({ success: true, data: { rightNow: [], nextUp: [], loadTrend: [] } });
        }
        return Promise.resolve({ success: true, data: mockWorkerProfile });
      });

      render(
        <MemoryRouter initialEntries={['/profile']}>
          <Routes>
            <Route path="/profile" element={<WorkerProfilePage />} />
          </Routes>
        </MemoryRouter>
      );

      expect(
        await screen.findByText(/Your work history, timings and ratings are visible to the Admin/i)
      ).toBeInTheDocument();
    });

    it('hides contact details when profile is viewed by executive role', async () => {
      (authContext.useAuth as any).mockReturnValue({
        user: { _id: 'exec-1', role: 'creative_head', name: 'Executive Viewer' },
      });

      const redactedProfile = {
        ...mockWorkerProfile,
        email: null,
        phone: null,
        whatsappNumber: null,
      };

      (apiModule.apiFetch as any).mockImplementation((url: string) => {
        if (url.includes('/overview')) {
          return Promise.resolve({ success: true, data: { rightNow: [], nextUp: [], loadTrend: [] } });
        }
        return Promise.resolve({ success: true, data: redactedProfile });
      });

      render(
        <MemoryRouter initialEntries={['/team/user-1']}>
          <Routes>
            <Route path="/team/:id" element={<WorkerProfilePage />} />
          </Routes>
        </MemoryRouter>
      );

      expect(await screen.findByText('Alex (Test Writer One)')).toBeInTheDocument();
      expect(screen.getByText('Contact details restricted')).toBeInTheDocument();
      expect(screen.queryByText('writer1@demo.haca.local')).not.toBeInTheDocument();
      expect(screen.queryByText('Reassign Steps')).not.toBeInTheDocument();
    });

    // Team reassign: one message per outcome (moved now = success; sent for approval = info).
    const outcomes: [string, Record<string, unknown>, { success?: RegExp; info?: RegExp[] }][] = [
      ['only moved now', { reassignedCount: 2, editRequested: false, editRequests: [], keptStarted: [] }, { success: /^2 steps moved now\.$/ }],
      ['only sent for approval', { reassignedCount: 0, editRequested: true, editRequests: [{ rowId: 'r1' }], keptStarted: [] }, { info: [/^Sent to the approver for approval: 1 approved post/] }],
      ['both, with started steps kept', { reassignedCount: 1, editRequested: true, editRequests: [{ rowId: 'r1' }, { rowId: 'r2' }], keptStarted: ['w9'] }, { success: /^1 step moved now\.$/, info: [/^Sent to the approver for approval: 2 approved posts/, /^1 started step stays with the current owner\.$/] }],
    ];
    for (const [label, answer, expected] of outcomes) {
      it(`team reassign, ${label}: one message per outcome`, async () => {
        resetUiFeedback();
        const success = vi.spyOn(toast, 'success');
        const info = vi.spyOn(toast, 'info');
        (authContext.useAuth as any).mockReturnValue({ user: { _id: 'sm-1', role: 'sm_manager', name: 'SM' } });
        (apiModule.apiFetch as any).mockImplementation((url: string, opts?: any) => {
          if (url.includes('/overview')) return Promise.resolve({ success: true, data: { rightNow: [], nextUp: [], loadTrend: [] } });
          if (url.startsWith('/api/team?')) return Promise.resolve({ success: true, data: { items: [{ _id: 'user-2', name: 'Second Writer', role: 'executive', status: 'active' }] } });
          if (url.endsWith('/reassign') && opts?.method === 'POST') return Promise.resolve({ success: true, data: answer });
          return Promise.resolve({ success: true, data: mockWorkerProfile });
        });
        render(
          <MemoryRouter initialEntries={['/team/user-1']}>
            <Routes>
              <Route path="/team/:id" element={<WorkerProfilePage />} />
            </Routes>
          </MemoryRouter>
        );
        fireEvent.click(await screen.findByRole('button', { name: 'Reassign Steps' }));
        const modal = await screen.findByRole('dialog', { name: 'Reassign Steps' });
        await waitFor(() => expect(within(modal).getAllByRole('option').length).toBeGreaterThan(1));
        fireEvent.change(within(modal).getByRole('combobox'), { target: { value: 'user-2' } });
        fireEvent.click(within(modal).getByRole('button', { name: 'Confirm Reassign' }));
        const ask = await screen.findByRole('dialog', { name: 'Reason for moving these steps' });
        fireEvent.change(within(ask).getByRole('textbox'), { target: { value: 'Writer is on leave this week' } });
        fireEvent.click(within(ask).getByRole('button', { name: 'Continue' }));
        await waitFor(() => expect(success.mock.calls.length + info.mock.calls.length).toBe((expected.success ? 1 : 0) + (expected.info?.length || 0)));
        if (expected.success) expect(String(success.mock.calls[0][0])).toMatch(expected.success);
        else expect(success).not.toHaveBeenCalled();
        (expected.info || []).forEach((re, i) => expect(String(info.mock.calls[i][0])).toMatch(re));
        if (!expected.info) expect(info).not.toHaveBeenCalled();
        success.mockRestore();
        info.mockRestore();
      });
    }
  });
});
