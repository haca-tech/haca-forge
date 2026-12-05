import '@testing-library/jest-dom';
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';

// Phase 8 profile KPI views still in use: the Reviews tab's cards. (The worker cards, the old
// download and the old profile report print layout were removed in R6; the Report tab replaces them.)
import { ReviewerCards } from '../pages/team/ProfileKpiViews';
import { type ReviewerKpis } from '../pages/team/profileFigures';

const ch: ReviewerKpis = {
  cards: {
    reviews: 4, approvals: 3, changesRequested: 1,
    avgApprovalWait: { ms: 4.5 * 3600000, text: '4h 30m', basedOn: 4 },
    queue: { label: 'Oldest item in the team review queue', waiting: 2, oldestMs: 86400000, text: '1d', oldestSince: '2025-05-20' },
    planApprovals: 1, legacyApprovals: 1, legacyNote: '1 earlier approvals have no review record and are not counted.',
  },
  charts: { reviewsPerWeek: [], ratingsGiven: [], rootCausesUsed: [] },
};
afterEach(() => cleanup());

describe('Profile KPI cards', () => {
  it('Marketing Head cards: the queue label and the legacy note', () => {
    render(<ReviewerCards ch={ch} />);
    expect(screen.getByTestId('review-queue')).toHaveTextContent('Oldest item in the team review queue');
    expect(screen.getByTestId('review-legacy-note')).toHaveTextContent('1 earlier approvals have no review record and are not counted.');
  });
});
