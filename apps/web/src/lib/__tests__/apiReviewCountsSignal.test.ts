import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { REVIEW_COUNTS_CHANGED } from '../reviewCountsEvents';

// H4: after a successful decision (any write to a review, work or calendar route) apiFetch tells the
// Review Hub menu badge to read its count again. Reads, failures and unrelated writes do not.
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('apiFetch: the review-counts signal', () => {
  let heard: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    vi.resetModules();
    heard = vi.fn();
    window.addEventListener(REVIEW_COUNTS_CHANGED, heard);
  });
  afterEach(() => {
    window.removeEventListener(REVIEW_COUNTS_CHANGED, heard);
    vi.unstubAllGlobals();
  });

  it('a decision in Review Studio, the hub, plan review mode or Work Detail signals once', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(200, { data: {} })));
    const { apiFetch } = await import('../api');
    for (const url of ['/api/submissions/s1/approve', '/api/work/w9/pause-request/decide', '/api/calendar-plans/p1/rows/r1/edit-request/decision', '/api/work/w1/transition']) {
      heard.mockClear();
      await apiFetch(url, { method: 'POST', body: '{}' });
      expect(heard, url).toHaveBeenCalledTimes(1);
    }
  });

  it('a read, a failed decision and a chat message do not', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (String(url).includes('fail') ? json(409, { error: { code: 'X', message: 'No' } }) : json(200, { data: {} }))));
    const { apiFetch } = await import('../api');
    await apiFetch('/api/review-hub/v2/counts');
    await apiFetch('/api/chat/channels/c1/messages', { method: 'POST', body: '{}' });
    await expect(apiFetch('/api/submissions/fail/approve', { method: 'POST', body: '{}' })).rejects.toThrow('No');
    expect(heard).not.toHaveBeenCalled();
  });
});
