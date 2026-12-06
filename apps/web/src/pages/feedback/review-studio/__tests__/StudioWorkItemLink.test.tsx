import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ReviewStudioPage } from '../ReviewStudioPage';

// H4: work-review notices open Review Studio on that step (?workItemId=); a step no longer waiting
// shows its latest version instead of another item in the queue.
const mockApiFetch = vi.fn();
vi.mock('../../../../lib/api', () => ({ apiFetch: (...args: any[]) => mockApiFetch(...args) }));
vi.mock('../../../../context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'u-cl-1', _id: 'u-cl-1', name: 'Creative Manager', role: 'creative_lead' } }),
}));

const entry = (sub: string, step: string) => ({
  _id: sub, id: sub, submissionId: sub, version: 1, kind: 'link', stageKey: 'Edit', status: 'submitted', submittedAt: '2026-12-05T06:00:00.000Z', waitingDays: 1,
  workItemId: { _id: step, id: step, title: `Step ${step}`, stageKey: 'Edit', step: 'Edit', calendar: 'sm', ownerId: { _id: 'o1', id: 'o1', name: 'Owner' } },
});
const calls = () => mockApiFetch.mock.calls.map((c) => String(c[0]));
const open = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <ReviewStudioPage />
    </MemoryRouter>
  );

beforeEach(() => {
  mockApiFetch.mockReset();
  mockApiFetch.mockImplementation(async (url: string) => {
    if (url === '/api/submissions/review-queue') return [entry('sub-a', 'w-a'), entry('sub-b', 'w-b')];
    if (url.startsWith('/api/submissions?workItemId=')) return [entry('sub-old', 'w-gone')];
    return {};
  });
});

describe('Review Studio ?workItemId=', () => {
  it('opens that step\'s waiting version from the queue', async () => {
    open('/feedback/review-studio?workItemId=w-b');
    await waitFor(() => expect(calls().some((u) => u.startsWith('/api/submissions/sub-b'))).toBe(true));
    expect(calls().some((u) => u.startsWith('/api/submissions/sub-a'))).toBe(false);
  });

  it('a step no longer waiting: its latest version, not the first item of the queue', async () => {
    open('/feedback/review-studio?workItemId=w-gone');
    await waitFor(() => expect(calls()).toContain('/api/submissions?workItemId=w-gone'));
    await waitFor(() => expect(calls().some((u) => u.startsWith('/api/submissions/sub-old'))).toBe(true));
    expect(calls().some((u) => u.startsWith('/api/submissions/sub-a'))).toBe(false);
  });

  it('?submissionId= still opens that version', async () => {
    open('/feedback/review-studio?submissionId=sub-b');
    await waitFor(() => expect(calls().some((u) => u.startsWith('/api/submissions/sub-b'))).toBe(true));
  });
});
