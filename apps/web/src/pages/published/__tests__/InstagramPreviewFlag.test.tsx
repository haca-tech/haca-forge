import '@testing-library/jest-dom';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PublishedPage } from '../PublishedPage';
import { instagramPreviewsAllowed } from '../InstagramPreview';

// INSTAGRAM_PREVIEW_ENABLED = false turns Instagram previews off everywhere. Made-up shortcodes.

vi.mock('@mmp/shared', async (original) => ({ ...(await original<typeof import('@mmp/shared')>()), INSTAGRAM_PREVIEW_ENABLED: false }));
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ user: { _id: 'u1', role: 'sm_manager', name: 'SM' }, logout: vi.fn(), hasPermission: () => true }) }));
const item = (id: string, liveUrl: string) => ({
  id, title: `Post ${id}`, type: 'Reel', typeLabel: 'Reel', calendar: 'sm', calendarName: 'SM Calendar', date: '2034-03-16T05:00:00.000Z',
  plannedDate: '2034-03-20', onTime: true, liveUrl, platform: 'instagram', thumbnailUrl: null, coverUrl: null, postedBy: null, canEditLiveLink: false, workId: null,
});
vi.mock('../../../lib/api', () => ({
  ApiError: class extends Error {},
  apiFetch: vi.fn(async () => ({
    data: {
      tab: 'posted', total: 2, page: 1, pages: 1, counts: { posted: 2, handedOver: 0 }, typeBreakdown: [], types: [],
      items: [item('a', 'https://www.instagram.com/reel/FAKEreelAAx/'), item('b', 'https://www.instagram.com/p/FAKEpostBBx/')],
    },
  })),
}));

describe('INSTAGRAM_PREVIEW_ENABLED off', () => {
  it('no previews and no frames anywhere; the cards show the branded cover', async () => {
    class EveryBoxInView {
      constructor(private cb: IntersectionObserverCallback) {}
      observe(target: Element) {
        this.cb([{ target, isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
      }
      disconnect() {}
      unobserve() {}
      takeRecords() {
        return [];
      }
    }
    vi.stubGlobal('IntersectionObserver', EveryBoxInView);
    expect(instagramPreviewsAllowed()).toBe(false);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/published?month=2034-03']}>
          <PublishedPage />
        </MemoryRouter>
      </QueryClientProvider>
    );
    await screen.findByText('Post a');
    expect(screen.queryAllByTestId('instagram-preview')).toHaveLength(0);
    expect(document.querySelectorAll('iframe')).toHaveLength(0);
    expect(screen.getAllByTestId('published-card').map((c) => c.getAttribute('data-media'))).toEqual(['cover', 'cover']);
    vi.unstubAllGlobals();
  });
});
