import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PublishedPage } from '../PublishedPage';
import type { PublishedItem, PublishedList } from '../publishedKit';
import {
  IG_CROP,
  IG_MAX_LOADING,
  IG_ROOT_MARGIN,
  IG_TIMEOUT_MS,
  cropFor,
  instagramPreviewOf,
  instagramPreviewsAllowed,
  resetInstagramPreviewSlots,
} from '../InstagramPreview';

// Instagram previews on Published cards: parsing, loading only in view, at most 6 at once, never in
// the List view, Data Saver / 2G, the 8 s timeout, and the card's own click and Open post. All
// shortcodes here are made up.

let response: PublishedList;
vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ user: { _id: 'u1', role: 'sm_manager', name: 'SM' }, logout: vi.fn(), hasPermission: () => true }) }));
vi.mock('../../../lib/api', () => ({
  ApiError: class extends Error {},
  apiFetch: vi.fn(async (url: string) => {
    if (url.startsWith('/api/published?')) return { data: response };
    const m = /^\/api\/published\/([^/?]+)$/.exec(url);
    if (m) return { data: { ...response.items.find((i) => i.id === m[1]), tab: 'posted', caption: '', steps: [], preview: null } };
    return { data: [] };
  }),
}));

/** A controllable IntersectionObserver: tests decide which boxes are in view. */
const observers: Array<{ cb: IntersectionObserverCallback; els: Element[]; options?: IntersectionObserverInit }> = [];
class FakeIO {
  entry: { cb: IntersectionObserverCallback; els: Element[]; options?: IntersectionObserverInit };
  constructor(cb: IntersectionObserverCallback, options?: IntersectionObserverInit) {
    this.entry = { cb, els: [], options };
    observers.push(this.entry);
  }
  observe(el: Element) {
    this.entry.els.push(el);
  }
  disconnect() {
    this.entry.els = [];
  }
  unobserve() {}
  takeRecords() {
    return [];
  }
}
const bringIntoView = (els: Element[]) =>
  act(() => {
    for (const o of [...observers]) {
      const hit = o.els.filter((el) => els.includes(el));
      if (hit.length) o.cb(hit.map((target) => ({ target, isIntersecting: true }) as IntersectionObserverEntry), o as unknown as IntersectionObserver);
    }
  });

const item = (n: number, over: Partial<PublishedItem> = {}): PublishedItem => ({
  id: `ig${n}`,
  title: `Post ${n}`,
  type: n % 2 ? 'Reel' : 'Static Post',
  typeLabel: n % 2 ? 'Reel' : 'Static Post',
  calendar: 'sm',
  calendarName: 'SM Calendar',
  date: '2034-03-16T05:00:00.000Z',
  plannedDate: '2034-03-20',
  onTime: true,
  liveUrl: n % 2 ? `https://www.instagram.com/reel/FAKEreel${n}x/` : `https://www.instagram.com/p/FAKEpost${n}x/`,
  platform: 'instagram',
  thumbnailUrl: null,
  coverUrl: null,
  postedBy: null,
  canEditLiveLink: false,
  workId: null,
  ...over,
});
const listOf = (items: PublishedItem[]): PublishedList =>
  ({ tab: 'posted', items, total: items.length, page: 1, pages: 1, counts: { posted: items.length, handedOver: 0 }, typeBreakdown: [], types: [] }) as unknown as PublishedList;

let location = '';
const LocationProbe = () => {
  location = useLocation().search;
  return null;
};
const show = (url = '/published?month=2034-03') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/published" element={<><PublishedPage /><LocationProbe /></>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
const cards = () => screen.getAllByTestId('published-card');
const boxes = () => screen.getAllByTestId('instagram-preview');
const frames = () => document.querySelectorAll('iframe[data-testid="instagram-iframe"]');
const setConnection = (value: unknown) => Object.defineProperty(navigator, 'connection', { value, configurable: true });

beforeEach(() => {
  observers.length = 0;
  resetInstagramPreviewSlots();
  vi.stubGlobal('IntersectionObserver', FakeIO);
  setConnection(undefined);
  response = listOf([item(1), item(2)]);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  setConnection(undefined);
});

describe('Instagram links: shortcode parsing', () => {
  it('/p/ is a post; /reel/, /reels/ and /tv/ are reels, with query strings and a username prefix', () => {
    expect(instagramPreviewOf('https://www.instagram.com/p/FAKEcode01/?igsh=abc')).toEqual({ kind: 'post', src: 'https://www.instagram.com/p/FAKEcode01/embed' });
    expect(instagramPreviewOf('https://instagram.com/reel/FAKEcode02?utm_source=x')).toEqual({ kind: 'reel', src: 'https://www.instagram.com/reel/FAKEcode02/embed' });
    expect(instagramPreviewOf('https://www.instagram.com/reels/FAKEcode03/')).toEqual({ kind: 'reel', src: 'https://www.instagram.com/reel/FAKEcode03/embed' });
    expect(instagramPreviewOf('https://www.instagram.com/tv/FAKEcode04/')).toEqual({ kind: 'reel', src: 'https://www.instagram.com/tv/FAKEcode04/embed' });
    expect(instagramPreviewOf('https://www.instagram.com/haca.official/p/FAKEcode05/')).toEqual({ kind: 'post', src: 'https://www.instagram.com/p/FAKEcode05/embed' });
  });

  it('anything else gets no preview: other hosts, look-alikes, profiles, http, junk', () => {
    for (const url of [
      'https://youtube.com/shorts/dQw4w9WgXcQ',
      'https://www.linkedin.com/posts/x',
      'https://drive.google.com/file/d/1FakeDriveFile/view',
      'https://instagram.com.evil.com/p/FAKEcode01/',
      'https://www.instagram.com/haca.official/',
      'http://www.instagram.com/p/FAKEcode01/',
      '',
      null,
      undefined,
    ]) {
      expect(instagramPreviewOf(url as string), String(url)).toBeNull();
    }
  });

  it('the crop: a post fills the box height (sides cropped); a reel is scaled to the video width (bars cropped)', () => {
    const W = 324;
    const H = 405;
    const post = cropFor('post', W, H);
    expect(post.scale).toBeCloseTo(H / IG_CROP.postMedia);
    expect(post.y).toBeCloseTo(-IG_CROP.header * post.scale); // the header is above the box
    expect(post.x).toBeCloseTo(-(IG_CROP.frameWidth * post.scale - W) / 2); // centred
    const reel = cropFor('reel', W, H);
    expect(reel.scale * IG_CROP.reelVideoWidth).toBeCloseTo(W); // the video fills the width
    expect(reel.x).toBeCloseTo(-((IG_CROP.frameWidth - IG_CROP.reelVideoWidth) / 2) * reel.scale);
    // The media frame covers the box top to bottom.
    expect(reel.y + IG_CROP.header * reel.scale).toBeLessThanOrEqual(0);
    expect(reel.y + (IG_CROP.header + IG_CROP.reelFrame) * reel.scale).toBeGreaterThanOrEqual(H);
  });
});

describe('Instagram previews on the grid', () => {
  it('mounts an iframe only once the card is in view (200 px margin); decorative and unclickable', async () => {
    show();
    await screen.findByText('Post 1');
    expect(frames()).toHaveLength(0);
    expect(cards().map((c) => c.getAttribute('data-media'))).toEqual(['instagram', 'instagram']);
    // The branded cover shows until a frame loads.
    for (const c of cards()) expect(within(c).getByTestId('branded-cover')).toBeInTheDocument();
    expect(observers.every((o) => o.options?.rootMargin === IG_ROOT_MARGIN)).toBe(true);
    bringIntoView([boxes()[0]]);
    expect(frames()).toHaveLength(1);
    const f = frames()[0] as HTMLIFrameElement;
    expect(f.getAttribute('src')).toBe('https://www.instagram.com/reel/FAKEreel1x/embed');
    expect(f).toHaveAttribute('loading', 'lazy');
    expect(f).toHaveAttribute('tabindex', '-1');
    expect(f).toHaveAttribute('aria-hidden', 'true');
    expect(f).toHaveAttribute('width', String(IG_CROP.frameWidth));
    expect(f.className).toContain('pointer-events-none');
    expect(f.className).toContain('opacity-0'); // not shown before its load event
    fireEvent.load(f);
    expect(f.className).toContain('opacity-100');
    expect(f.className).toContain('motion-safe:transition-opacity'); // no fade with reduced motion
    // The card keeps its own name and image text.
    expect(within(cards()[0]).getByRole('button', { name: 'Details: Post 1' })).toBeInTheDocument();
  });

  it('never more than 6 loading at once; a load frees a slot for the next', async () => {
    response = listOf(Array.from({ length: 9 }, (_, i) => item(i + 1)));
    show();
    await screen.findByText('Post 9');
    bringIntoView(boxes());
    expect(frames()).toHaveLength(IG_MAX_LOADING);
    expect(boxes().filter((b) => b.dataset.state === 'waiting')).toHaveLength(3);
    fireEvent.load(frames()[0]);
    expect(frames()).toHaveLength(7);
    fireEvent.load(frames()[1]);
    fireEvent.load(frames()[2]);
    expect(frames()).toHaveLength(9);
    expect(boxes().filter((b) => b.dataset.state === 'loading')).toHaveLength(IG_MAX_LOADING);
  });

  it('no frames in the List view', async () => {
    show('/published?month=2034-03&view=list');
    await screen.findByText('Post 1');
    expect(screen.queryAllByTestId('instagram-preview')).toHaveLength(0);
    bringIntoView([...document.querySelectorAll('*')]);
    expect(frames()).toHaveLength(0);
  });

  it('Data Saver, 2G and slow-2G: no previews, the branded cover', async () => {
    for (const connection of [{ saveData: true }, { effectiveType: '2g' }, { effectiveType: 'slow-2g' }]) {
      setConnection(connection);
      expect(instagramPreviewsAllowed()).toBe(false);
    }
    setConnection({ saveData: false, effectiveType: '4g' });
    expect(instagramPreviewsAllowed()).toBe(true);
    setConnection({ saveData: true });
    show();
    await screen.findByText('Post 1');
    expect(screen.queryAllByTestId('instagram-preview')).toHaveLength(0);
    expect(cards().map((c) => c.getAttribute('data-media'))).toEqual(['cover', 'cover']);
  });

  it('a stored cover comes first: no frame for an item that has one', async () => {
    response = listOf([item(1, { coverUrl: '/uploads/2034/03/design-cover.png' }), item(2)]);
    show();
    await screen.findByText('Post 1');
    const [withCover, without] = cards();
    expect(withCover).toHaveAttribute('data-media', 'image');
    expect(within(withCover).queryByTestId('instagram-preview')).not.toBeInTheDocument();
    expect(without).toHaveAttribute('data-media', 'instagram');
    // A stored cover that fails to load moves on to the Instagram preview.
    fireEvent.error(within(withCover).getByTestId('card-image'));
    expect(within(withCover).getByTestId('instagram-preview')).toBeInTheDocument();
  });

  it('no load within 8 s: the frame goes, the branded cover stays, and the slot is free', async () => {
    response = listOf(Array.from({ length: 7 }, (_, i) => item(i + 1)));
    show();
    await screen.findByText('Post 7');
    vi.useFakeTimers();
    bringIntoView(boxes());
    expect(frames()).toHaveLength(IG_MAX_LOADING);
    act(() => {
      vi.advanceTimersByTime(IG_TIMEOUT_MS - 1);
    });
    expect(frames()).toHaveLength(IG_MAX_LOADING);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    // The first six timed out; the seventh got a slot.
    expect(boxes().filter((b) => b.dataset.state === 'failed')).toHaveLength(6);
    expect(frames()).toHaveLength(1);
    expect(within(cards()[0]).getByTestId('branded-cover')).toBeInTheDocument();
    // A frame that loaded is not removed at the deadline.
    fireEvent.load(frames()[0]);
    act(() => {
      vi.advanceTimersByTime(IG_TIMEOUT_MS * 2);
    });
    expect(frames()).toHaveLength(1);
    expect(boxes()[6].dataset.state).toBe('loaded');
  });

  it('the card click and Open post still work over a preview', async () => {
    show();
    await screen.findByText('Post 1');
    bringIntoView(boxes());
    fireEvent.load(frames()[0]);
    const [card] = cards();
    const open = within(card).getByTestId('open-post');
    expect(open).toHaveAttribute('href', 'https://www.instagram.com/reel/FAKEreel1x/');
    expect(open).toHaveAttribute('target', '_blank');
    fireEvent.click(within(card).getByTestId('card-open'));
    await waitFor(() => expect(location).toContain('item=ig1'));
  });
});
