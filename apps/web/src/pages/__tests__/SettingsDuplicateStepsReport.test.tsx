// TEMPORARY (duplicate workflow steps repair, docs/PROGRESS.md): the admin-only
// "Download duplicate steps report" button in Settings. Remove with the button after the repair.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ROLE_KEYS } from '@mmp/shared';

vi.mock('../../lib/api', () => ({ apiFetch: vi.fn() }));
vi.mock('../../lib/uiFeedback', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  confirmDialog: vi.fn(),
}));

let mockUser: any = null;
vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ user: mockUser, refreshUser: vi.fn(), logout: vi.fn(), isAuthenticated: true, isLoading: false }),
}));

import { apiFetch } from '../../lib/api';
import { toast } from '../../lib/uiFeedback';
import { SettingsPage } from '../SettingsPage';

const LABEL = /Download duplicate steps report/i;
const URL_PATH = '/api/admin/maintenance/duplicate-steps';

function renderAs(role: string) {
  mockUser = { id: `u-${role}`, _id: `u-${role}`, name: `Test ${role}`, role, jobRole: role === 'executive' ? 'All Rounder' : '' };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Settings: duplicate steps report button (TEMPORARY)', () => {
  const createObjectURL = vi.fn((_blob: Blob) => 'blob:report');
  const revokeObjectURL = vi.fn();

  beforeEach(() => {
    vi.mocked(apiFetch).mockReset();
    vi.mocked(apiFetch).mockImplementation(async (endpoint: string) =>
      endpoint === URL_PATH ? { data: { database: 'db', duplicateStageRows: [{ rowId: 'r1' }] } } : { data: [] },
    );
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    createObjectURL.mockClear();
  });
  afterEach(() => vi.clearAllMocks());

  it.each(ROLE_KEYS.filter((r) => r !== 'admin'))('is hidden for %s', (role) => {
    renderAs(role);
    expect(screen.queryByRole('button', { name: LABEL })).not.toBeInTheDocument();
  });

  it('is shown to admins on every Settings tab, once', () => {
    renderAs('admin');
    expect(screen.getAllByRole('button', { name: LABEL })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /^Notifications$/i }));
    expect(screen.getAllByRole('button', { name: LABEL })).toHaveLength(1);
  });

  it('fetches the report and saves it as a JSON file', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    renderAs('admin');
    fireEvent.click(screen.getByRole('button', { name: LABEL }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(apiFetch).toHaveBeenCalledWith(URL_PATH);
    const blob = createObjectURL.mock.calls[0][0];
    expect(blob.type).toBe('application/json');
    const text = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(blob);
    });
    expect(JSON.parse(text)).toEqual({ database: 'db', duplicateStageRows: [{ rowId: 'r1' }] });
    const anchor = click.mock.instances[0] as unknown as HTMLAnchorElement;
    expect(anchor.download).toMatch(/^duplicate-steps-report-\d{4}-\d{2}-\d{2}\.json$/);
    click.mockRestore();
  });

  it('shows the server message when the download is refused', async () => {
    vi.mocked(apiFetch).mockImplementation(async (endpoint: string) => {
      if (endpoint === URL_PATH) throw new Error('Too many report downloads. Try again in a few minutes.');
      return { data: [] };
    });
    renderAs('admin');
    fireEvent.click(screen.getByRole('button', { name: LABEL }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Too many report downloads. Try again in a few minutes.'));
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: LABEL })).not.toBeDisabled();
  });
});
