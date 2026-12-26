import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { formatShortDate } from '@mmp/shared';
import { ReviewStudioPage } from '../ReviewStudioPage';

// Phase RS: the reworked Review Studio. One screen with the project, its workflow and the
// submission, then one decision. Desktop: two columns; phone: one column and a sticky bar.

const mockApiFetch = vi.fn();
vi.mock('../../../../lib/api', () => ({ apiFetch: (...args: any[]) => mockApiFetch(...args) }));
let mockUser: any = { id: 'lead-1', _id: 'lead-1', name: 'Creative Manager', role: 'creative_lead' };
vi.mock('../../../../context/AuthContext', () => ({ useAuth: () => ({ user: mockUser }) }));

const DRIVE = 'https://drive.google.com/file/d/shoot-footage/view';
const piece = {
  _id: 'p1', topic: 'Open day reel', contentType: 'Reel', calendar: 'sm', postingDate: '2026-12-20T12:30:00.000Z',
  programOrEvent: 'Open day', brief: 'Show the campus on open day.\nAudience: school leavers and parents.',
};
const steps = [
  { _id: 'w-script', title: 'Script', stageKey: 'Script', stageOrder: 1, status: 'Approved', ownerId: { _id: 'u-w', name: 'Wren Writer' }, deadline: '2026-12-02T12:00:00.000Z', approvedAt: '2026-12-05T12:00:00.000Z', approvedOutput: { version: 1, items: [{ url: 'https://docs.google.com/document/d/script' }], text: 'Hook: come see us' } },
  { _id: 'w-shoot', title: 'Shoot', stageKey: 'Shoot', stageOrder: 2, status: 'Feedback', ownerId: { _id: 'owner-1', name: 'Vic Videographer' }, deadline: '2026-12-08T12:00:00.000Z', approvedAt: null, approvedOutput: null },
  { _id: 'w-edit', title: 'Edit', stageKey: 'Edit', stageOrder: 3, status: 'Not Started', ownerId: { _id: 'u-e', name: 'Eli Editor' }, deadline: '2026-12-14T12:00:00.000Z', approvedAt: null, approvedOutput: null },
  { _id: 'w-post', title: 'Post', stageKey: 'Post', stageOrder: 4, status: 'Not Started', ownerId: { _id: 'u-p', name: 'Pat Poster' }, deadline: '2026-12-20T12:00:00.000Z', approvedAt: null, approvedOutput: null },
];
const version = (extra: any = {}) => ({
  _id: 's2', id: 's2', version: 2, kind: 'link', status: 'submitted', stageKey: 'Shoot', calendar: 'sm',
  submittedAt: '2026-12-10T09:15:00.000Z', linkUrl: DRIVE, files: [], notes: 'All takes on the drive',
  okShotCodes: 'A001_C004 A001_C007', shootDoneAt: '2026-12-09T15:00:00.000Z',
  submittedById: { _id: 'owner-1', name: 'Vic Videographer', jobRole: 'Videographer' },
  workItemId: { _id: 'w-shoot', title: 'Open day reel – Shoot', stageKey: 'Shoot', calendar: 'sm', deadline: '2026-12-08T12:00:00.000Z', ownerId: { _id: 'owner-1', name: 'Vic Videographer' } },
  contentPieceId: piece, planName: 'December plan', plannedByName: 'Sam Manager', comments: [], clipReview: false,
  ...extra,
});

let versions: any[] = [];
function serve(sub: any) {
  mockApiFetch.mockImplementation(async (url: string, opts?: any) => {
    if (opts?.method === 'POST') return { data: {} };
    if (url === '/api/submissions/review-queue') return [{ ...sub, waitingDays: 3 }];
    if (url.startsWith('/api/submissions?workItemId=')) return versions;
    if (url.startsWith('/api/submissions/s')) return { data: sub };
    if (url === '/api/content-pieces/p1') return { ...piece, workItems: steps };
    if (url.endsWith('/timeline')) return { data: { step: { _id: 'w-shoot', title: 'Shoot', stageKey: 'Shoot', status: 'Feedback', reviewState: 'awaiting_review', version: 2 }, mainAction: { kind: 'open_work_detail' }, events: [] } };
    if (url.endsWith('/delay-context')) return { data: {} };
    return { data: [] };
  });
}
const open = () =>
  render(
    <MemoryRouter initialEntries={['/feedback/review-studio']}>
      <ReviewStudioPage />
    </MemoryRouter>
  );
const ready = () => screen.findByTestId('review-workflow');

function phone(on: boolean) {
  (window as any).matchMedia = on
    ? (q: string) => ({ matches: !/min-width/.test(q), media: q, addEventListener: () => {}, removeEventListener: () => {} })
    : undefined;
}

beforeEach(() => {
  mockApiFetch.mockReset();
  mockUser = { id: 'lead-1', _id: 'lead-1', name: 'Creative Manager', role: 'creative_lead' };
  versions = [
    { _id: 's2', version: 2, status: 'submitted', submittedAt: '2026-12-10T09:15:00.000Z' },
    { _id: 's1', version: 1, status: 'changes_requested', submittedAt: '2026-12-07T09:15:00.000Z' },
  ];
  serve(version());
});
afterEach(() => phone(false));

describe('Review Studio layout (desktop)', () => {
  it('header: the project title, then type, calendar, step and round chips; the time in the queue', async () => {
    open();
    await ready();
    expect(screen.getByRole('heading', { level: 1, name: 'Open day reel' })).toBeInTheDocument();
    const chips = within(screen.getByTestId('review-chips'));
    expect(chips.getByText('Reel')).toBeInTheDocument();
    expect(chips.getByText('SM Calendar')).toBeInTheDocument();
    expect(chips.getByText('Reviewing: Shoot')).toHaveClass('status-waiting');
    expect(chips.getByText('Round 2')).toBeInTheDocument();
    expect(screen.getByTestId('queue-days')).toHaveTextContent('In the queue for 3 days');
    expect(screen.getByTestId('queue-position')).toHaveTextContent('1 of 1');
  });

  it('project: plan, publish date, planner, program; the brief opens in place', async () => {
    open();
    await ready();
    const project = within(screen.getByTestId('review-project'));
    expect(project.getByText('December plan')).toBeInTheDocument();
    expect(project.getByText('Sam Manager')).toBeInTheDocument();
    expect(project.getByText(formatShortDate(piece.postingDate))).toBeInTheDocument();
    expect(project.getByText('Open day')).toBeInTheDocument();
    expect(project.getByText(/Show the campus on open day\./)).toBeInTheDocument();
    expect(project.queryByText(/school leavers/)).not.toBeInTheDocument();
    fireEvent.click(project.getByRole('button', { name: 'Show full brief' }));
    expect(project.getByTestId('full-brief')).toHaveTextContent(/school leavers and parents/);
  });

  it('workflow: every step with its owner and status, the current one highlighted, done steps open their output', async () => {
    open();
    await ready();
    const nodes = screen.getAllByTestId('workflow-step');
    expect(nodes.map((n) => n.getAttribute('data-state'))).toEqual(['done', 'review', 'todo', 'todo']);
    expect(nodes[0]).toHaveTextContent('Wren Writer');
    expect(nodes[0]).toHaveTextContent(formatShortDate(steps[0].approvedAt!));
    expect(nodes[1]).toHaveAttribute('aria-current', 'step');
    expect(nodes[1]).toHaveTextContent('Waiting for your review');
    expect(nodes[1]).toHaveTextContent(`Due${formatShortDate(steps[1].deadline)}`);
    expect(nodes[2]).toHaveTextContent('Starts after Shoot');
    expect(nodes[3]).toHaveTextContent(`Publish${formatShortDate(piece.postingDate)}`);
    fireEvent.click(within(nodes[0]).getByRole('button', { name: 'View approved script' }));
    const dialog = screen.getByRole('dialog', { name: /Approved Script/ });
    expect(within(dialog).getByRole('link')).toHaveAttribute('href', 'https://docs.google.com/document/d/script');
    expect(dialog).toHaveTextContent('Hook: come see us');
  });

  it('submission: who sent it and when, the link card, the Shoot fields and info line, earlier versions', async () => {
    open();
    await ready();
    const sub = within(screen.getByTestId('review-submission'));
    expect(sub.getByTestId('review-submitter')).toHaveTextContent('Submitted by Vic Videographer · Videographer');
    expect(sub.getByTestId('review-submitted-at')).toHaveTextContent('2 days after the due date');
    const card = within(sub.getByTestId('review-link-card'));
    expect(card.getByRole('link', { name: /^open$/i })).toHaveAttribute('href', DRIVE);
    expect(card.getByRole('button', { name: /copy link/i })).toBeInTheDocument();
    expect(card.getByText(/· drive\.google\.com$/)).toBeInTheDocument();
    const fields = sub.getByTestId('review-step-fields');
    expect(fields).toHaveTextContent('A001_C004 A001_C007');
    expect(fields).toHaveTextContent('All takes on the drive');
    expect(sub.getByTestId('review-info-line')).toHaveTextContent('Check the footage with the videographer before approving the shoot.');
    expect(sub.getByRole('combobox', { name: 'Earlier versions' })).toBeInTheDocument();
    expect(screen.getByTestId('review-timing')).toHaveTextContent('Shoot due');
    expect(screen.getByTestId('review-timing')).toHaveTextContent('Script was approved 3 days after its due date');
    expect(screen.getByTestId('review-timing').textContent).not.toMatch(/Wren|Vic/);
  });

  it('a single round says "only version" and has no dropdown', async () => {
    versions = [{ _id: 's2', version: 1, status: 'submitted', submittedAt: '2026-12-10T09:15:00.000Z' }];
    serve(version({ version: 1 }));
    open();
    await ready();
    expect(screen.getByText('Round 1 · only version')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Earlier versions' })).not.toBeInTheDocument();
  });

  it('your review: Approve waits for a rating; the old shortcut bar and tabs are gone; shortcuts still work', async () => {
    open();
    await ready();
    const panel = within(screen.getByTestId('review-panel'));
    expect(panel.getByLabelText('Feedback for Vic Videographer')).toBeInTheDocument();
    expect(panel.getByText('No comments yet.')).toBeInTheDocument();
    const approve = panel.getByRole('button', { name: /^approve$/i });
    expect(approve).toBeDisabled();
    expect(panel.getByTestId('rating-label')).toHaveTextContent('Required to approve');
    // No shortcut bar, no viewer switcher, no tabs, no role chip, no comment counter.
    expect(screen.queryByText('[A]')).not.toBeInTheDocument();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /document viewer|video player/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/^\d+ comments$/)).not.toBeInTheDocument();
    // "?" lists the shortcuts.
    fireEvent.click(panel.getByRole('button', { name: 'Keyboard shortcuts' }));
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toHaveTextContent('Request revision');
    // 4 then A approves with that rating.
    fireEvent.keyDown(window, { key: '4' });
    expect(panel.getByTestId('rating-label')).toHaveTextContent('Very good');
    expect(approve).not.toBeDisabled();
    fireEvent.keyDown(window, { key: 'a' });
    await waitFor(() =>
      expect(mockApiFetch).toHaveBeenCalledWith('/api/submissions/s2/approve', expect.objectContaining({ method: 'POST' }))
    );
    const body = JSON.parse(mockApiFetch.mock.calls.find((c) => c[0] === '/api/submissions/s2/approve')![1].body);
    expect(body.score).toBe(4);
  });

  it('request revision needs a root cause and a note (no pinned comments here)', async () => {
    open();
    await ready();
    fireEvent.click(within(screen.getByTestId('review-panel')).getByRole('button', { name: /request revision/i }));
    const dialog = within(screen.getByRole('dialog', { name: 'Request revision' }));
    const send = dialog.getByRole('button', { name: /send revision request/i });
    expect(send).toBeDisabled();
    fireEvent.change(dialog.getByLabelText(/^cause/i), { target: { value: 'Technical error' } });
    expect(send).toBeDisabled();
    fireEvent.change(dialog.getByPlaceholderText(/describe required changes/i), { target: { value: 'Reshoot the wide' } });
    expect(send).not.toBeDisabled();
    fireEvent.click(send);
    await waitFor(() =>
      expect(mockApiFetch).toHaveBeenCalledWith('/api/submissions/s2/request-revision', expect.objectContaining({ method: 'POST' }))
    );
  });

  it('a read-only role sees no review panel, and one line saying who reviews', async () => {
    mockUser = { id: 'ch-1', _id: 'ch-1', name: 'Creative Head', role: 'creative_head' };
    open();
    await ready();
    expect(screen.queryByTestId('review-panel')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^approve$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /request revision/i })).not.toBeInTheDocument();
    expect(screen.getByTestId('reviewer-line')).toHaveTextContent('The Creative Manager or an Admin reviews this step.');
    expect(screen.queryByTestId('review-info-line')).not.toBeInTheDocument();
  });

  it('a reviewer cannot decide on their own step', async () => {
    mockUser = { id: 'owner-1', _id: 'owner-1', name: 'Vic Videographer', role: 'creative_lead' };
    open();
    await ready();
    expect(screen.queryByTestId('review-panel')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^approve$/i })).not.toBeInTheDocument();
  });
});

describe('Review Studio layout (phone)', () => {
  beforeEach(() => phone(true));

  it('the sticky bar; Approve opens a sheet with the rating; sections collapse; the workflow is a list', async () => {
    open();
    await ready();
    expect(screen.queryByTestId('review-panel')).not.toBeInTheDocument();
    const bar = screen.getByTestId('review-phone-bar');
    expect(bar).toHaveClass('fixed', 'bottom-0');
    // Submission first, then Project, Workflow and Comments.
    const order = ['review-submission', 'review-project', 'review-workflow', 'review-comments-card'].map((id) => screen.getByTestId(id));
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    // Project collapses and opens again.
    const toggle = within(screen.getByTestId('review-project')).getByRole('button', { name: /project/i });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('December plan')).not.toBeInTheDocument();
    // The workflow is a vertical list.
    expect(screen.getByTestId('review-workflow').querySelector('ol')).toHaveClass('flex-col');
    // Approve opens the sheet; Confirm waits for a rating.
    fireEvent.click(within(bar).getByRole('button', { name: /^approve$/i }));
    const sheet = within(screen.getByRole('dialog', { name: 'Approve' }));
    expect(sheet.getByRole('button', { name: /confirm approval/i })).toBeDisabled();
    fireEvent.click(sheet.getByLabelText('5 stars'));
    expect(sheet.getByRole('button', { name: /confirm approval/i })).not.toBeDisabled();
    expect(screen.getByText('In the queue for 3 days')).toBeInTheDocument();
  });
});
