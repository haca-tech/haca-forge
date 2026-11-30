// Gap 6: an Executive without a worker job role can own no step. Approving or inviting one shows a
// warning the admin confirms; Team Directory flags such people.
import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { WORKER_ROLE } from '@mmp/shared';
import { cannotOwnSteps } from '../../../components/StepOwnerWarning';

const apiFetch = vi.fn();
vi.mock('../../../lib/api', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a), ApiError: class extends Error {} }));

import { InviteUserDialog } from '../InviteUserDialog';
import { AccessRequestsPage } from '../../admin/AccessRequestsPage';

describe('cannotOwnSteps', () => {
  it('is true for an Executive without a worker job role only', () => {
    expect(cannotOwnSteps(WORKER_ROLE, '')).toBe(true);
    expect(cannotOwnSteps(WORKER_ROLE, 'Creative Manager (TL)')).toBe(true);
    expect(cannotOwnSteps(WORKER_ROLE, 'Social Media Manager')).toBe(true);
    expect(cannotOwnSteps(WORKER_ROLE, 'Video Editor')).toBe(false);
    expect(cannotOwnSteps('sm_manager', '')).toBe(false);
    expect(cannotOwnSteps('creative_lead', '')).toBe(false);
  });
});

describe('Invite: the warning must be confirmed', () => {
  beforeEach(() => apiFetch.mockReset());

  it('an Executive with no job role: warning, blocked until "Invite anyway"; a worker job role clears it', async () => {
    apiFetch.mockResolvedValue({ data: { _id: 'n1' } });
    render(<InviteUserDialog onClose={vi.fn()} onInvited={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'No Role' } });
    fireEvent.change(screen.getByLabelText('Registered email'), { target: { value: 'no.role@example.com' } });
    expect(screen.getByTestId('step-owner-warning')).toHaveTextContent('This Executive can’t own any step.');
    fireEvent.click(screen.getByRole('button', { name: /Send invite|Invite|Create/ }));
    expect(await screen.findByText(/tick “Invite anyway”/)).toBeInTheDocument();
    expect(apiFetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Invite anyway' }));
    fireEvent.click(screen.getByRole('button', { name: /Send invite|Invite|Create/ }));
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(1));

    fireEvent.change(screen.getByLabelText('Job role (optional)'), { target: { value: 'Video Editor' } });
    expect(screen.queryByTestId('step-owner-warning')).not.toBeInTheDocument();
  });
});

describe('Approve an access request: the warning must be confirmed', () => {
  beforeEach(() => apiFetch.mockReset());

  it('a leadership title for an Executive: warning; Confirm stays disabled until "Approve anyway"', async () => {
    apiFetch.mockImplementation(async (url: string) => {
      if (String(url).startsWith('/admin/access-requests?') || String(url) === '/admin/access-requests') {
        return {
          data: [
            { _id: 'req1', name: 'Tina Lead', email: 'tina@example.com', phone: '', department: 'Design', jobRole: 'Creative Manager (TL)', requestedRole: WORKER_ROLE, reason: 'Joining', status: 'pending', createdAt: '2031-11-01T00:00:00Z' },
          ],
        };
      }
      return { data: [] };
    });
    render(<AccessRequestsPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Approve/ }));
    expect(await screen.findByTestId('step-owner-warning')).toHaveTextContent('“Creative Manager (TL)”');
    const confirm = screen.getByRole('button', { name: 'Confirm' });
    expect(confirm).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Approve anyway' }));
    expect(confirm).not.toBeDisabled();
    fireEvent.change(screen.getByLabelText('Job role'), { target: { value: 'Writer' } });
    expect(screen.queryByTestId('step-owner-warning')).not.toBeInTheDocument();
  });
});
