import '@testing-library/jest-dom';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { formatShortDate } from '@mmp/shared';
import { SubmissionCard } from '../ReviewSections';
import { ownerStatus } from '../OwnerReview';

// H1 (B1): Review Studio speaks the shared labels: plain version states and IST short dates, and
// the owner's header says "Waiting for approval" for a waiting step (never the raw value).
vi.mock('../../../../context/AuthContext', () => ({ useAuth: () => ({ user: { _id: 'u1', role: 'creative_lead', name: 'Lead' }, hasPermission: () => true }) }));

describe('Review Studio labels (H1)', () => {
  it('the earlier-versions list shows plain states and IST short dates', () => {
    const versions = [
      { id: 'v2', versionNumber: 2, submittedAt: '2026-12-04T20:30:00.000Z', status: 'submitted' },
      { id: 'v1', versionNumber: 1, submittedAt: '2026-12-01T05:00:00.000Z', status: 'changes_requested' },
    ];
    render(
      <SubmissionCard round={2} versions={versions} activeVersionId="v2" onSelectVersion={() => {}} submitterName="Editor">
        <div />
      </SubmissionCard>
    );
    const options = Array.from((screen.getByRole('combobox', { name: 'Earlier versions' }) as HTMLSelectElement).options).map((o) => o.textContent);
    // 20:30 UTC on 4 Dec is 5 Dec in IST.
    expect(formatShortDate('2026-12-04T20:30:00.000Z')).toMatch(/^5 Dec/);
    expect(options).toEqual([
      `Round 2 · ${formatShortDate('2026-12-04T20:30:00.000Z')} · Waiting for approval`,
      `Round 1 · ${formatShortDate('2026-12-01T05:00:00.000Z')} · Changes requested`,
    ]);
    expect(document.body.textContent).not.toMatch(/changes_requested|\bsubmitted\b/);
  });

  it('the owner header: waiting, sent back, rework', () => {
    const t = (reviewState: string | null, status = 'Feedback') => ({ step: { _id: 'w', title: 'T', stageKey: 'Edit', status, reviewState, version: 1 }, events: [], mainAction: { kind: 'open_work_detail' } }) as any;
    expect(ownerStatus(t('awaiting_review')).label).toBe('Waiting for approval');
    expect(ownerStatus(t('changes_requested')).label).toBe('Changes requested');
    expect(ownerStatus(t('rework_in_progress', 'In Progress')).label).toBe('Rework in progress');
  });
});
