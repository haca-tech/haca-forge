import '@testing-library/jest-dom';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { formatShortDate } from '@mmp/shared';
import { ReviewStudioSidebar } from '../ReviewStudioSidebar';
import { ownerStatus } from '../OwnerReview';

// H1 (B1): Review Studio speaks the shared labels: plain version states and IST short dates, and
// the owner's header says "Waiting for approval" for a waiting step (never the raw value).
vi.mock('../../../../context/AuthContext', () => ({ useAuth: () => ({ user: { _id: 'u1', role: 'creative_lead', name: 'Lead' }, hasPermission: () => true }) }));

describe('Review Studio labels (H1)', () => {
  it('the version list shows plain states and IST short dates', () => {
    const versions = [
      { id: 'v2', versionNumber: 2, submittedAt: '2026-12-04T20:30:00.000Z', status: 'submitted', submittedBy: { name: 'Editor' } },
      { id: 'v1', versionNumber: 1, submittedAt: '2026-12-01T05:00:00.000Z', status: 'changes_requested', submittedBy: { name: 'Editor' } },
    ];
    render(<ReviewStudioSidebar versions={versions} activeVersionId="v2" onSelectVersion={() => {}} comments={[]} onSelectComment={() => {}} />);
    fireEvent.click(screen.getByRole('tab', { name: /Versions \(2\)/ }));
    const states = screen.getAllByTestId('version-status').map((el) => el.textContent);
    expect(states).toEqual(['Waiting for approval', 'Changes requested']);
    // 20:30 UTC on 4 Dec is 5 Dec in IST.
    expect(screen.getByText(new RegExp(`${formatShortDate('2026-12-04T20:30:00.000Z')} by`))).toBeInTheDocument();
    expect(formatShortDate('2026-12-04T20:30:00.000Z')).toMatch(/^5 Dec/);
    expect(screen.queryByText('changes_requested')).not.toBeInTheDocument();
    expect(screen.queryByText('submitted')).not.toBeInTheDocument();
  });

  it('the owner header: waiting, sent back, rework', () => {
    const t = (reviewState: string | null, status = 'Feedback') => ({ step: { _id: 'w', title: 'T', stageKey: 'Edit', status, reviewState, version: 1 }, events: [], mainAction: { kind: 'open_work_detail' } }) as any;
    expect(ownerStatus(t('awaiting_review')).label).toBe('Waiting for approval');
    expect(ownerStatus(t('changes_requested')).label).toBe('Changes requested');
    expect(ownerStatus(t('rework_in_progress', 'In Progress')).label).toBe('Rework in progress');
  });
});
