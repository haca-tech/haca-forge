import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { StepSubmitDialog } from '../../../components/StepSubmitDialog';
import { WorkDetailPage } from '../../work/WorkDetailPage';
import { ReviewStudioPage } from '../review-studio/ReviewStudioPage';
import { FeedbackPage } from '../FeedbackPage';
import * as authContext from '../../../context/AuthContext';
import * as apiModule from '../../../lib/api';

vi.mock('../../../context/AuthContext', async (orig) => ({ ...(await orig<typeof import('../../../context/AuthContext')>()), useAuth: vi.fn() }));
vi.mock('../../../lib/api', () => ({ apiFetch: vi.fn() }));
vi.mock('../../../hooks/useSocket', () => ({ useSocket: () => ({ on: () => () => {}, emit: vi.fn() }) }));

/**
 * Shoot, Edit and Design are submitted without a link ("<Step> done – Submit"); the approver sees
 * an in-person warning and the no-link text, and no screen shows a blank or broken link.
 */
const apiFetch = apiModule.apiFetch as unknown as ReturnType<typeof vi.fn>;
const useAuth = authContext.useAuth as unknown as ReturnType<typeof vi.fn>;
const signIn = (role: string, _id: string) => useAuth.mockReturnValue({ user: { _id, id: _id, role, name: role }, hasPermission: () => true });
const WARNINGS: Record<string, string> = {
  Shoot: 'Make sure the shot videos are verified manually by meeting the cinematographer directly.',
  Edit: 'Make sure the edited video is verified manually by meeting the editor directly.',
  Design: 'Make sure the designs are verified manually by meeting the designer directly.',
};

beforeEach(() => {
  vi.clearAllMocks();
  apiFetch.mockResolvedValue({ data: {} });
});

describe('Owner submit dialog', () => {
  for (const stageKey of ['Shoot', 'Edit', 'Design']) {
    it(`${stageKey}: "${stageKey} done – Submit", the link is optional, and an empty submit sends no link`, async () => {
      const onDone = vi.fn();
      render(<StepSubmitDialog step={{ _id: 'w1', title: 'Reel', stageKey }} onClose={vi.fn()} onDone={onDone} />);
      const dialog = screen.getByTestId('step-submit-dialog');
      expect(within(dialog).getByRole('heading', { name: `${stageKey} done` })).toBeInTheDocument();
      expect(within(dialog).getByLabelText(stageKey === 'Design' ? 'Link 1 (optional)' : 'Link (optional)')).toBeInTheDocument();
      fireEvent.click(within(dialog).getByRole('button', { name: `${stageKey} done – Submit` }));
      await waitFor(() => expect(onDone).toHaveBeenCalled());
      const [url, opts] = apiFetch.mock.calls.find(([u]: any[]) => String(u).endsWith('/submit-link'))!;
      expect(url).toBe('/api/work/w1/submit-link');
      expect(JSON.parse(opts.body)).toEqual({ links: [] });
    });
  }

  it('Shoot: a link that is typed must still be valid', async () => {
    render(<StepSubmitDialog step={{ _id: 'w1', stageKey: 'Shoot' }} onClose={vi.fn()} onDone={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Link (optional)'), { target: { value: 'not a link' } });
    fireEvent.click(screen.getByRole('button', { name: 'Shoot done – Submit' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('valid https link');
    expect(apiFetch.mock.calls.filter(([u]: any[]) => String(u).endsWith('/submit-link'))).toHaveLength(0);
  });

  it('Script and Content keep the required link and the old labels', async () => {
    for (const stageKey of ['Script', 'Content']) {
      const { unmount } = render(<StepSubmitDialog step={{ _id: 'w1', stageKey }} onClose={vi.fn()} onDone={vi.fn()} />);
      expect(screen.getByRole('heading', { name: 'Submit link' })).toBeInTheDocument();
      expect(screen.getByLabelText('Link')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Submit for approval' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('Enter a link.');
      unmount();
    }
    expect(apiFetch.mock.calls.filter(([u]: any[]) => String(u).endsWith('/submit-link'))).toHaveLength(0);
  });
});

describe('Work Detail', () => {
  const item = (extra: any) => ({
    _id: 'w1', title: 'Spring reel', workType: 'Reel', deadline: new Date().toISOString(), status: 'Feedback', revisions: 0, reviewRequired: true, calendar: 'sm',
    stageKey: 'Edit', contentPieceId: 'cp1', ownerId: { _id: 'owner-1', name: 'Owner', role: 'executive' }, ...extra,
  });
  const show = (data: any) => {
    apiFetch.mockImplementation(async (url: string) => (url === '/api/work/w1' ? { data } : { data: [] }));
    render(
      <MemoryRouter initialEntries={['/work/w1']}>
        <Routes><Route path="/work/:id" element={<WorkDetailPage />} /></Routes>
      </MemoryRouter>
    );
  };
  const waiting = { _id: 's1', kind: 'link', status: 'submitted', version: 1, files: [], fileUrl: '', linkUrl: '' };

  for (const stageKey of ['Shoot', 'Edit', 'Design']) {
    it(`approver, ${stageKey} with no link: the in-person warning above the decision, and the no-link text`, async () => {
      signIn('creative_lead', 'lead-1');
      show(item({ stageKey, latestSubmission: waiting }));
      const warnings = await screen.findAllByTestId('in-person-warning');
      expect(warnings[0]).toHaveTextContent(WARNINGS[stageKey]);
      expect(screen.getAllByRole('button', { name: /Approve Deliverable/ }).length).toBeGreaterThan(0);
      expect(screen.getByTestId('no-link-note')).toHaveTextContent('Submitted without a link — verify in person');
    });
  }

  it('approver, Script: no in-person warning', async () => {
    signIn('creative_lead', 'lead-1');
    show(item({ stageKey: 'Script', latestSubmission: { ...waiting, fileUrl: 'https://drive.google.com/x', linkUrl: 'https://drive.google.com/x', files: [{ url: 'https://drive.google.com/x' }] } }));
    expect((await screen.findAllByRole('button', { name: /Approve Deliverable/ })).length).toBeGreaterThan(0);
    expect(screen.queryByTestId('in-person-warning')).not.toBeInTheDocument();
  });

  it('readers: approved output, earlier steps and handover say "No link — verified in person"', async () => {
    signIn('executive', 'owner-1');
    show(item({
      stageKey: 'Design', status: 'Approved',
      latestSubmission: { ...waiting, status: 'approved' },
      approvedOutput: { version: 2, items: [] },
      handoff: [{ workItemId: 'a', stageKey: 'Shoot', ownerName: 'Shooter', version: 1, items: [], clips: [] }],
      handover: { approvedAt: new Date().toISOString(), version: 2, items: [] },
    }));
    expect(await screen.findByTestId('earlier-links-Shoot-empty')).toHaveTextContent('No link — verified in person');
    fireEvent.click(screen.getByRole('button', { name: /Links and files/ }));
    expect(await screen.findByTestId('approved-output-no-link')).toHaveTextContent('No link — verified in person');
    expect(screen.getByTestId('handover-files-empty')).toHaveTextContent('No link — verified in person');
    expect(screen.queryByTestId('approved-output-none')).not.toBeInTheDocument();
    expect(screen.queryAllByRole('link', { name: '' })).toHaveLength(0);
  });
});

describe('Review Studio', () => {
  const version = (stageKey: string, extra: any = {}) => ({
    id: 's1', _id: 's1', version: 1, kind: 'link', status: 'submitted', calendar: 'sm', files: [], fileUrl: '', linkUrl: '', notes: 'Footage on the studio drive',
    workItemId: { _id: 'w1', title: `Open day reel – ${stageKey}`, stageKey, calendar: 'sm', ownerId: { _id: 'owner-1', name: 'Owner' } },
    comments: [],
    ...extra,
  });
  const open = (sub: any) => {
    apiFetch.mockImplementation(async (url: string) => {
      if (url === '/api/submissions/review-queue') return [sub];
      if (url.startsWith('/api/submissions?workItemId=w1')) return [sub];
      if (url.includes('/api/submissions/s1')) return sub;
      return [];
    });
    render(
      <MemoryRouter initialEntries={['/feedback/review-studio?submissionId=s1']}>
        <Routes><Route path="/feedback/review-studio" element={<ReviewStudioPage />} /></Routes>
      </MemoryRouter>
    );
  };

  for (const stageKey of ['Shoot', 'Edit', 'Design']) {
    it(`${stageKey} with no link: warning above Approve / Request changes, and the no-link text instead of a blank viewer`, async () => {
      signIn('creative_lead', 'lead-1');
      open(version(stageKey));
      expect(await screen.findByTestId('in-person-warning')).toHaveTextContent(WARNINGS[stageKey]);
      expect(screen.getByTestId('no-link-version')).toHaveTextContent('Submitted without a link — verify in person');
      expect(screen.getByRole('button', { name: /approve/i })).toBeInTheDocument();
    });
  }

  it('a Script link version: no warning, the link is shown', async () => {
    signIn('creative_lead', 'lead-1');
    open(version('Script', { files: [{ url: 'https://drive.google.com/file/d/script' }], fileUrl: 'https://drive.google.com/file/d/script', linkUrl: 'https://drive.google.com/file/d/script' }));
    expect((await screen.findAllByText(/drive\.google\.com\/file\/d\/script/)).length).toBeGreaterThan(0);
    expect(screen.queryByTestId('in-person-warning')).not.toBeInTheDocument();
    expect(screen.queryByTestId('no-link-version')).not.toBeInTheDocument();
  });
});

describe('Review Hub history', () => {
  it('a version sent without a link says so', async () => {
    signIn('creative_lead', 'creative_lead-1');
    const timeline = {
      step: { _id: 'w1', title: 'Open day reel – Shoot', stageKey: 'Shoot', type: 'Reel', calendar: 'sm', owner: { _id: 'o1', name: 'Shooter' }, status: 'Feedback', reviewState: 'awaiting_review', statusLabel: 'Waiting for review', version: 1, revisions: 0, revisionsLabel: '' },
      mainAction: { kind: 'open_review_studio', href: '/feedback/review-studio?submissionId=s1' },
      events: [{ kind: 'submitted', at: new Date().toISOString(), by: 'Shooter', version: 1, links: [], noLink: true }],
    };
    apiFetch.mockImplementation(async (url: string) => {
      if (url.startsWith('/api/review-hub/steps/')) return { data: timeline };
      if (url.startsWith('/api/review-hub')) return { data: { viewer: 'lead', tab: 'waiting', tabs: [{ key: 'waiting', label: 'Waiting', count: 1 }], items: [] } };
      return { data: [] };
    });
    render(<MemoryRouter initialEntries={['/feedback?step=w1']}><FeedbackPage /></MemoryRouter>);
    expect(await screen.findByTestId('history-no-link')).toHaveTextContent('Submitted without a link — verify in person');
  });
});
