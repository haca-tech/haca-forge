import '@testing-library/jest-dom';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toEmbed } from '@mmp/shared';
import { PublishedPage } from '../PublishedPage';
import type { PublishedDetail, PublishedItem, PublishedList } from '../publishedKit';
import { EMBED_LOAD_TIMEOUT_MS, EmbedFrame, MEDIA_BOX_HEIGHT, instagramEmbedHeight } from '../EmbedFrame';
import { CARD_ASPECT, firstNameOf } from '../LiveCard';
import { GRID } from '../PublishedPage';
import { StepSubmitDialog } from '../../../components/StepSubmitDialog';
import { Layout } from '../../../components/Layout';
import { TrackerRow } from '../../calendar/tracker/TrackerRow';

// Published page: Posted and Handed over tabs, filters in the URL (one row, a sheet on a phone),
// equal cards with no live embeds, the list view, the side panel (?item=) with the preview on
// demand, copy actions, Edit live link, loading/error/empty states; the EmbedFrame rules, the
// posting dialog's preview line, the sidebar item and the Tracker pencil.

const calls: string[] = [];
let response: PublishedList;
let details: Record<string, PublishedDetail>;
let listGate: Promise<void> | null = null;
let listFailures = 0;
let mockUser: any = { _id: 'u1', role: 'creative_lead', name: 'Lead' };

vi.mock('../../../context/AuthContext', () => ({ useAuth: () => ({ user: mockUser, logout: vi.fn(), hasPermission: () => true }) }));
vi.mock('../../../lib/api', () => ({
  ApiError: class extends Error {},
  apiFetch: vi.fn(async (url: string, opts: any = {}) => {
    calls.push(opts.method && opts.method !== 'GET' ? `${opts.method} ${url} ${opts.body}` : url);
    if (url.includes('/live-link')) return { data: { liveUrl: JSON.parse(opts.body).liveUrl, changed: true } };
    if (url.startsWith('/api/published?')) {
      if (listGate) await listGate;
      if (listFailures > 0) {
        listFailures -= 1;
        throw new Error('Server unavailable');
      }
      return { data: response };
    }
    const m = /^\/api\/published\/([^/?]+)$/.exec(url);
    if (m) {
      if (!details[m[1]]) throw new Error('Not found');
      return { data: details[m[1]] };
    }
    return { data: [] };
  }),
}));

const item = (over: Partial<PublishedItem>): PublishedItem => ({
  id: 'p1',
  title: 'Campus reel',
  type: 'Reel',
  typeLabel: 'Reel',
  calendar: 'sm',
  calendarName: 'SM Calendar',
  date: '2034-03-16T05:00:00.000Z',
  plannedDate: '2034-03-20',
  onTime: true,
  liveUrl: 'https://www.instagram.com/reel/C8xYz12AbCd/',
  platform: 'instagram',
  thumbnailUrl: null,
  coverUrl: null,
  postedBy: null,
  canEditLiveLink: false,
  workId: 'w1',
  ...over,
});
const detailOf = (it: PublishedItem, over: Partial<PublishedDetail> = {}): PublishedDetail => ({
  ...it,
  tab: 'posted',
  caption: '',
  hashtags: '',
  credits: [
    { step: 'Edit', name: 'Ravi Editor' },
    { step: 'Post', name: 'Sam Manager' },
  ],
  preview: { source: 'live', embed: toEmbed(it.liveUrl) },
  finalOutput: null,
  liveLinkChanges: 0,
  ...over,
});

let location = '';
const LocationProbe = () => {
  const l = useLocation();
  location = l.search;
  return null;
};
let client: QueryClient;
const show = (url = '/published?month=2034-03') => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/published" element={<><PublishedPage /><LocationProbe /></>} />
          <Route path="/work/:id" element={<p>Work page</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
};
const writeText = vi.fn(async () => {});

beforeEach(() => {
  calls.length = 0;
  listGate = null;
  listFailures = 0;
  writeText.mockClear();
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  mockUser = { _id: 'u1', role: 'creative_lead', name: 'Lead' };
  const reel = item({});
  const short = item({ id: 'p2', title: 'Offer short', calendar: 'ads', calendarName: 'Ads Calendar', liveUrl: 'https://youtube.com/shorts/dQw4w9WgXcQ', platform: 'youtube', thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg', coverUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg' });
  const page = item({ id: 'p3', title: 'Partner page with a very long title that goes on and on well past two lines of the card', type: 'Static Post', typeLabel: 'Static Post', liveUrl: 'https://example.org/haca/post-1', platform: 'other', onTime: false, workId: null, coverUrl: '/uploads/2034/03/design-cover.png', postedBy: { name: 'Asha Varma', avatarUrl: '/uploads/avatars/asha.png' } });
  response = {
    tab: 'posted',
    items: [reel, short, page],
    total: 3,
    page: 1,
    pages: 1,
    counts: { posted: 3, handedOver: 2 },
    typeBreakdown: [
      { type: 'Reel', label: 'Reel', count: 2 },
      { type: 'Static Post', label: 'Static Post', count: 1 },
    ],
    types: [
      { type: 'Reel', label: 'Reel', count: 2 },
      { type: 'Static Post', label: 'Static Post', count: 1 },
    ],
  };
  details = {
    p1: detailOf(reel, { caption: 'Winter on campus', hashtags: '#haca', liveLinkChanges: 2 }),
    p2: detailOf(short),
    p3: detailOf(page, { preview: { source: 'live', embed: toEmbed(page.liveUrl) } }),
  };
});
afterEach(() => {
  vi.useRealTimers();
});

const cards = () => screen.getAllByTestId('published-card');

describe('Header, tabs and summary', () => {
  it('the shared page header, the two tabs with counts, and the type summary line', async () => {
    show();
    await screen.findByText('Campus reel');
    const h1 = screen.getByRole('heading', { level: 1, name: 'Published' });
    expect(h1.className).toContain('text-[28px] sm:text-[32px] leading-tight font-extrabold');
    expect(screen.getByText('What went live and what was handed over')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Posted\s*3/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: /Handed over\s*2/ })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByTestId('published-summary').textContent).toMatch(/^3 posted( · March 2034)? · Reels 2 · Static Post 1$/);
  });

  it('switching tab writes it to the URL, drops the type, and asks for that tab', async () => {
    show('/published?month=2034-03&type=Reel');
    await screen.findByText('Campus reel');
    fireEvent.click(screen.getByRole('tab', { name: /Handed over/ }));
    await waitFor(() => expect(location).toBe('?month=2034-03&tab=handed_over'));
    await waitFor(() => expect(calls.at(-1)).toBe('/api/published?tab=handed_over&month=2034-03&page=1'));
  });
});

describe('Filters live in the URL', () => {
  it('reads them from the URL into the API query and the controls', async () => {
    show('/published?month=2034-03&calendar=ads&type=Reel&q=offer&page=2');
    await screen.findByText('Campus reel');
    expect(calls.find((c) => c.startsWith('/api/published'))).toBe('/api/published?tab=posted&month=2034-03&calendar=ads&type=Reel&q=offer&page=2');
    const row = screen.getByTestId('filter-row');
    expect(within(row).getByLabelText('Calendar')).toHaveValue('ads');
    expect(within(row).getByLabelText('Type')).toHaveValue('Reel');
    expect(within(row).getByLabelText('Search topics')).toHaveValue('offer');
    expect(within(row).getByTestId('month-label')).toHaveTextContent('March 2034');
  });

  it('one compact row: month ‹ › and All, calendar (with "No calendar"), type (this tab only), search', async () => {
    show('/published?month=2034-03&page=2');
    await screen.findByText('Campus reel');
    const row = screen.getByTestId('filter-row');
    expect(row.className).toContain('hidden sm:flex');
    expect(Array.from((within(row).getByLabelText('Type') as HTMLSelectElement).options).map((o) => o.value)).toEqual(['', 'Reel', 'Static Post']);
    expect(Array.from((within(row).getByLabelText('Calendar') as HTMLSelectElement).options).map((o) => o.value)).toContain('none');
    fireEvent.change(within(row).getByLabelText('Calendar'), { target: { value: 'ads' } });
    await waitFor(() => expect(location).toBe('?month=2034-03&calendar=ads'));
    fireEvent.click(within(row).getByTestId('month-prev'));
    await waitFor(() => expect(location).toBe('?month=2034-02&calendar=ads'));
    fireEvent.click(within(row).getByTestId('month-all'));
    await waitFor(() => expect(location).toBe('?month=all&calendar=ads'));
    await waitFor(() => expect(calls.at(-1)).toBe('/api/published?tab=posted&month=all&calendar=ads&page=1'));
  });

  it('active filters show as removable chips; Clear filters keeps the month', async () => {
    show('/published?month=2034-03&calendar=ads&type=Reel&q=offer');
    await screen.findByText('Campus reel');
    const chips = screen.getByTestId('active-filters');
    expect(within(chips).getByRole('button', { name: 'Remove filter: Ads Calendar' })).toBeInTheDocument();
    fireEvent.click(within(chips).getByRole('button', { name: 'Remove filter: Ads Calendar' }));
    await waitFor(() => expect(location).toBe('?month=2034-03&type=Reel&q=offer'));
    fireEvent.click(within(screen.getByTestId('active-filters')).getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(location).toBe('?month=2034-03'));
  });

  it('search is written after a short pause', async () => {
    show();
    await screen.findByText('Campus reel');
    fireEvent.change(within(screen.getByTestId('filter-row')).getByLabelText('Search topics'), { target: { value: 'campus' } });
    await waitFor(() => expect(location).toContain('q=campus'));
  });

  it('on a phone a "Filters" button opens a bottom sheet with month, calendar and type', async () => {
    show();
    await screen.findByText('Campus reel');
    const open = screen.getByTestId('open-filters');
    expect(open.parentElement!.className).toContain('sm:hidden');
    fireEvent.click(open);
    const sheet = await screen.findByRole('dialog', { name: 'Filters' });
    fireEvent.change(within(sheet).getByLabelText('Calendar'), { target: { value: 'none' } });
    await waitFor(() => expect(location).toBe('?month=2034-03&calendar=none'));
    expect(within(sheet).getByTestId('month-label')).toHaveTextContent('March 2034');
    expect(screen.getByTestId('open-filters')).toHaveTextContent('Filters(1)');
    fireEvent.click(within(sheet).getByTestId('filters-done'));
    expect(screen.queryByRole('dialog', { name: 'Filters' })).not.toBeInTheDocument();
  });
});

describe('Grid: live cards', () => {
  it('no frames; 1 full-width column on a phone, then 2 / 3 / 4 / 5 columns of at most 280px, 16px apart; every card is 3:4 on every screen, whatever the type', async () => {
    show();
    await screen.findByText('Campus reel');
    expect(document.querySelectorAll('iframe')).toHaveLength(0);
    const grid = screen.getByTestId('published-grid').className.split(/\s+/);
    // 390 (phone): 1; ≥640: 2; ≥1024: 3; ≥1280: 4; ≥1440: 5.
    for (const k of [
      'grid-cols-1',
      'sm:grid-cols-[repeat(2,minmax(0,280px))]',
      'lg:grid-cols-[repeat(3,minmax(0,280px))]',
      'xl:grid-cols-[repeat(4,minmax(0,280px))]',
      'min-[1440px]:grid-cols-[repeat(5,minmax(0,280px))]',
      'gap-4',
    ])
      expect(grid, k).toContain(k);
    expect(grid.filter((k) => k.includes('grid-cols-'))).toHaveLength(5);
    expect(GRID.split(/\s+/)).toEqual(expect.arrayContaining(grid.filter((k) => k.includes('grid-cols-'))));
    // Cards stretch to the row (no items-start), so footers and buttons line up.
    expect(grid).not.toContain('items-start');
    const [reel, short, page] = cards();
    expect(cards()).toHaveLength(3);
    for (const c of cards()) {
      const k = c.className.split(/\s+/);
      // Below 640px the card takes the full width (inside the page gutter); 280px at most from 640px.
      expect(k).not.toContain('max-w-[280px]');
      for (const want of ['rounded-ui-card', 'border', 'border-ui-line', 'bg-ui-card', 'shadow-ui-card', 'overflow-hidden', 'w-full', 'sm:max-w-[280px]', 'motion-safe:[@media(hover:hover)_and_(pointer:fine)]:hover:-translate-y-0.5']) expect(k, want).toContain(want);
      expect(c.className).not.toMatch(/shadow-\[0_14px/);
    }
    // Reel, short and post alike: 3:4 with no breakpoint override, so rows line up.
    expect(CARD_ASPECT).toBe('aspect-[3/4]');
    for (const c of [reel, short, page]) {
      const media = within(c).getByTestId('card-media').className;
      expect(media).toContain('aspect-[3/4]');
      expect(media.match(/aspect-/g)).toHaveLength(1);
    }
    expect(within(page).getByTestId('card-image').className).toContain('object-cover');
    // The title: 14px semibold, two lines at most.
    expect(page.querySelector('h2')!.className).toContain('text-sm font-semibold');
    expect(page.querySelector('h2')!.className).toContain('line-clamp-2');
  });

  it('the text is in a white footer under the picture, never over it; the chips stay on the picture', async () => {
    show();
    await screen.findByText('Campus reel');
    for (const c of cards()) {
      const media = within(c).getByTestId('card-media');
      const footer = within(c).getByTestId('card-footer');
      expect(footer.className).toContain('bg-ui-card');
      expect(media.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(media).not.toContainElement(footer);
      expect(footer).toContainElement(c.querySelector('h2'));
      expect(footer).toContainElement(within(c).getByTestId('card-meta'));
      expect(media).toContainElement(within(c).getByTestId('type-chip'));
      expect(within(c).getByTestId('type-chip').className).toContain('text-xs');
      expect(within(c).queryByTestId('card-overlay')).not.toBeInTheDocument();
      expect(c.innerHTML).not.toMatch(/linear-gradient/);
    }
    const page = cards()[2];
    expect(within(page).getByTestId('card-footer')).toContainElement(within(page).getByTestId('posted-by'));
    const open = within(page).getByTestId('open-post');
    expect(within(page).getByTestId('card-footer')).toContainElement(open);
    // A small outline button: 44px on touch, 36px with a fine pointer.
    for (const k of ['h-11', '[@media(pointer:fine)]:h-9', 'border']) expect(open.className.split(/\s+/)).toContain(k);
  });

  it('the picture is coverUrl (alt = title, lazy); a card without one shows the branded cover', async () => {
    show();
    await screen.findByText('Campus reel');
    const [reel, short, page] = cards();
    const img = within(short).getByTestId('card-image');
    expect(img).toHaveAttribute('src', 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
    expect(img).toHaveAttribute('alt', 'Offer short');
    expect(img).toHaveAttribute('loading', 'lazy');
    expect(img.className).toContain('object-cover');
    expect(short).toHaveAttribute('data-media', 'image');
    expect(within(short).queryByTestId('branded-cover')).not.toBeInTheDocument();
    // An Instagram link: the preview is on its way; the branded cover shows until it loads.
    expect(reel).toHaveAttribute('data-media', 'instagram');
    const cover = within(reel).getByTestId('branded-cover');
    expect(cover.className).toContain('bg-[#18181B]');
    expect(cover).toHaveTextContent('Reel');
    expect(cover.querySelector('svg.opacity-\\[0\\.08\\]')).not.toBeNull();
    // The stored Design picture (signed by the API) is used as sent.
    expect(within(page).getByTestId('card-image')).toHaveAttribute('src', '/uploads/2034/03/design-cover.png');
    // A picture that fails to load falls back to the cover.
    fireEvent.error(img);
    expect(within(short).getByTestId('branded-cover')).toBeInTheDocument();
    expect(short).toHaveAttribute('data-media', 'cover');
  });

  it('a stored cover that fails to load falls back to the YouTube thumbnail, then to the branded cover', async () => {
    const yt = 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg';
    response = { ...response, items: [item({ id: 'y1', title: 'Edited short', liveUrl: 'https://youtube.com/shorts/dQw4w9WgXcQ', platform: 'youtube', thumbnailUrl: yt, coverUrl: '/uploads/2034/03/edit-frame.png' })], total: 1 };
    show();
    await screen.findByText('Edited short');
    const [c] = cards();
    expect(within(c).getByTestId('card-image')).toHaveAttribute('src', '/uploads/2034/03/edit-frame.png');
    fireEvent.error(within(c).getByTestId('card-image'));
    expect(within(c).getByTestId('card-image')).toHaveAttribute('src', yt);
    fireEvent.error(within(c).getByTestId('card-image'));
    expect(within(c).getByTestId('branded-cover')).toBeInTheDocument();
  });

  it('posted by: the avatar and first name in the footer, read as "Posted by"; none when unknown', async () => {
    show();
    await screen.findByText('Campus reel');
    const [reel, , page] = cards();
    const by = within(page).getByTestId('posted-by');
    expect(within(page).getByTestId('card-footer')).toContainElement(by);
    expect(by).toHaveTextContent(/Posted by Asha$/);
    expect(by.querySelector('.sr-only')).toHaveTextContent('Posted by');
    expect(by.querySelector('img')).toHaveAttribute('src', '/uploads/avatars/asha.png');
    expect(by.querySelector('[aria-hidden="true"]')).toContainElement(by.querySelector('img'));
    expect(by).not.toHaveTextContent('Varma');
    expect(within(reel).queryByTestId('posted-by')).not.toBeInTheDocument();
    expect(firstNameOf('  Asha  Varma ')).toBe('Asha');
  });

  it('type chip and the platform chip from the live URL; one meta line; Open post in a new tab', async () => {
    show();
    await screen.findByText('Campus reel');
    const [reel, short, page] = cards();
    expect(within(reel).getByTestId('type-chip')).toHaveTextContent('Reel');
    expect(within(reel).getByTestId('platform-chip')).toHaveTextContent('Instagram');
    expect(within(short).getByTestId('platform-chip')).toHaveTextContent('YouTube');
    expect(within(page).getByTestId('platform-chip')).toHaveTextContent('Link');
    expect(within(reel).getByTestId('card-meta')).toHaveTextContent('SM Calendar · Posted 16 Mar 2034');
    expect(reel.innerHTML).not.toMatch(/status-(chip|not-started|in-progress)/);
    const open = within(reel).getByTestId('open-post');
    expect(open).toHaveTextContent('Open post');
    expect(open).toHaveAttribute('href', 'https://www.instagram.com/reel/C8xYz12AbCd/');
    expect(open).toHaveAttribute('target', '_blank');
    expect(open.getAttribute('rel')).toContain('noopener');
    // One action per card: no menu, no second button.
    expect(within(reel).queryByTestId('item-menu')).not.toBeInTheDocument();
    expect(within(reel).queryByTestId('view-details')).not.toBeInTheDocument();
  });

  it('a handed-over item without a URL: "Handed over <date>", View details opens the panel, no platform chip', async () => {
    const poster = item({ id: 'h1', title: 'Admissions poster', type: 'Poster', typeLabel: 'Print Poster', calendar: '', calendarName: 'No calendar', liveUrl: '', platform: null, date: '2034-03-09T04:30:00.000Z', postedBy: { name: 'Ravi', avatarUrl: null } });
    response = { ...response, tab: 'handed_over', items: [poster], total: 1, typeBreakdown: [{ type: 'Poster', label: 'Print Poster', count: 1 }], types: [{ type: 'Poster', label: 'Print Poster', count: 1 }] };
    show('/published?month=2034-03&tab=handed_over');
    await screen.findByText('Admissions poster');
    const [c] = cards();
    expect(within(c).getByTestId('card-meta')).toHaveTextContent('No calendar · Handed over 9 Mar 2034');
    expect(within(c).queryByTestId('open-post')).not.toBeInTheDocument();
    expect(within(c).queryByTestId('platform-chip')).not.toBeInTheDocument();
    expect(within(c).getByTestId('branded-cover')).toHaveTextContent('Print Poster');
    expect(within(c).getByTestId('posted-by')).toHaveTextContent(/Handed over by Ravi$/);
    fireEvent.click(within(c).getByTestId('view-details'));
    await waitFor(() => expect(location).toContain('item=h1'));
    expect(screen.getByTestId('published-summary').textContent).toMatch(/^1 handed over( · March 2034)? · Print Poster 1$/);
  });

  it('clicking the card (outside the button) opens the details', async () => {
    show();
    await screen.findByText('Campus reel');
    fireEvent.click(within(cards()[0]).getByTestId('card-open'));
    await waitFor(() => expect(location).toBe('?month=2034-03&item=p1'));
  });

  it('no views, likes or other stats anywhere on the cards', async () => {
    show();
    await screen.findByText('Campus reel');
    for (const c of cards()) expect(c.textContent || '').not.toMatch(/\b(views?|likes?|comments?|shares?|reach|impressions?)\b/i);
  });

  it('hover: a 2px lift, pointer devices only, under motion-safe (reduced motion: no transform); no image zoom', async () => {
    show();
    await screen.findByText('Campus reel');
    const [, short] = cards();
    const moving = (cls: string) => cls.split(/\s+/).filter((k) => /translate|scale/.test(k));
    const cardMoves = moving(short.className);
    const imageMoves = moving(within(short).getByTestId('card-image').className);
    expect(cardMoves).toEqual(['motion-safe:[@media(hover:hover)_and_(pointer:fine)]:hover:-translate-y-0.5']);
    expect(imageMoves).toEqual([]);
    expect(short.className).toContain('duration-200');
    // A keyboard focus ring on the card and on the button.
    expect(short.className).toContain('focus-within:ring-2');
    expect(within(short).getByTestId('open-post').className).toContain('focus-visible:ring-2');
  });
});

describe('List view', () => {
  it('Grid | List in the URL; rows with a 48px picture, title, type, calendar, date, platform and Open live', async () => {
    show();
    await screen.findByText('Campus reel');
    fireEvent.click(screen.getByTestId('view-list'));
    await waitFor(() => expect(location).toBe('?month=2034-03&view=list'));
    const rows = await screen.findAllByTestId('published-row');
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).getByTestId('thumb').className).toContain('w-12');
    expect(rows[0]).toHaveTextContent('Campus reel');
    expect(rows[0]).toHaveTextContent('SM Calendar');
    expect(rows[0]).toHaveTextContent('Instagram');
    expect(within(rows[0]).getByTestId('item-date')).toHaveTextContent('Posted 16 Mar 2034 · on time');
    expect(within(rows[0]).getByTestId('open-live')).toHaveAttribute('href', 'https://www.instagram.com/reel/C8xYz12AbCd/');
    expect(document.querySelectorAll('iframe')).toHaveLength(0);
    fireEvent.click(screen.getByTestId('view-grid'));
    await waitFor(() => expect(location).toBe('?month=2034-03'));
  });

  it('the ⋯ menu on a row: Copy link, Edit live link only when the item allows it, Open work', async () => {
    response.items = response.items.map((i) => (i.id === 'p1' ? { ...i, canEditLiveLink: true } : i));
    show('/published?month=2034-03&view=list');
    const rows = await screen.findAllByTestId('published-row');
    const [reel, short] = rows;
    fireEvent.click(within(reel).getByTestId('item-menu'));
    const menu = within(reel).getByRole('menu');
    expect(within(menu).getAllByRole('menuitem').map((m) => m.textContent)).toEqual(['Copy link', 'Edit live link', 'Open work']);
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Copy link' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('https://www.instagram.com/reel/C8xYz12AbCd/'));
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(within(short).getByTestId('item-menu'));
    expect(within(within(short).getByRole('menu')).queryByRole('menuitem', { name: 'Edit live link' })).not.toBeInTheDocument();
  });

  it('a read-only viewer still gets Copy link in the row menu', async () => {
    mockUser = { _id: 'u1', role: 'viewer', name: 'Viewer' };
    show('/published?month=2034-03&view=list');
    const rows = await screen.findAllByTestId('published-row');
    fireEvent.click(within(rows[0]).getByTestId('item-menu'));
    const names = within(screen.getByRole('menu')).getAllByRole('menuitem').map((m) => m.textContent);
    expect(names).toContain('Copy link');
  });
});

describe('Side panel', () => {
  it('opens from a card into ?item=, shows details at once, and closes with Close (back to the list URL)', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Details: Campus reel' }));
    await waitFor(() => expect(location).toBe('?month=2034-03&item=p1'));
    const panel = await screen.findByRole('dialog', { name: 'Campus reel' });
    await within(panel).findByTestId('panel-dates');
    expect(within(panel).getByTestId('panel-dates')).toHaveTextContent('Planned20 Mar 2034');
    expect(within(panel).getByTestId('panel-dates')).toHaveTextContent('Posted16 Mar 2034 · on time');
    expect(within(panel).getByTestId('panel-caption')).toHaveTextContent('Winter on campus');
    expect(within(panel).getByTestId('panel-caption')).toHaveTextContent('#haca');
    expect(within(panel).getByTestId('panel-credits')).toHaveTextContent('Edit: Ravi Editor');
    expect(within(panel).getByTestId('panel-credits')).toHaveTextContent('Posted by: Sam Manager');
    expect(within(panel).getByTestId('panel-link-changes')).toHaveTextContent('Live link changed 2 times');
    expect(within(panel).getByTestId('panel-open-original')).toHaveAttribute('href', 'https://www.instagram.com/reel/C8xYz12AbCd/');
    fireEvent.click(within(panel).getByTestId('panel-close'));
    await waitFor(() => expect(screen.queryByTestId('published-panel')).not.toBeInTheDocument());
    await waitFor(() => expect(location).toBe('?month=2034-03'));
  });

  it('a shared link (?item=) opens it; Escape closes and removes the parameter', async () => {
    show('/published?month=2034-03&item=p2');
    const panel = await screen.findByRole('dialog', { name: 'Offer short' });
    expect(panel).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(location).toBe('?month=2034-03'));
    expect(screen.queryByTestId('published-panel')).not.toBeInTheDocument();
  });

  it('the preview loads only on "Load preview"; the link card shows if it does not load', async () => {
    show('/published?month=2034-03&item=p1');
    const panel = await screen.findByRole('dialog', { name: 'Campus reel' });
    const load = await within(panel).findByTestId('load-preview');
    expect(document.querySelectorAll('iframe')).toHaveLength(0);
    expect(within(panel).getByTestId('thumb')).toBeInTheDocument();
    vi.useFakeTimers();
    fireEvent.click(load);
    const frame = document.querySelector('iframe')!;
    expect(frame).toHaveAttribute('src', 'https://www.instagram.com/reel/C8xYz12AbCd/embed');
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox');
    act(() => {
      vi.advanceTimersByTime(EMBED_LOAD_TIMEOUT_MS + 10);
    });
    expect(document.querySelector('iframe')).toBeNull();
    expect(within(panel).getByTestId('link-card')).toHaveTextContent('The post could not be shown here.');
    // The live link and Open original stay.
    expect(within(panel).getByTestId('panel-open-original')).toBeInTheDocument();
  });

  it('no "Load preview" for a link that does not embed; the final design shows as a link when allowed', async () => {
    details.p3 = { ...details.p3, finalOutput: { url: 'https://drive.google.com/file/d/1FinalDesignAbCdEf/view', label: 'Final design' } };
    show('/published?month=2034-03&item=p3');
    const panel = await screen.findByRole('dialog', { name: /Partner page/ });
    await within(panel).findByTestId('panel-dates');
    expect(within(panel).queryByTestId('load-preview')).not.toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: /Final design/ })).toHaveAttribute('href', 'https://drive.google.com/file/d/1FinalDesignAbCdEf/view');
    expect(within(panel).getByTestId('panel-dates')).toHaveTextContent('late');
  });

  it('a final Drive asset loads on demand with its label and Drive note', async () => {
    details.p3 = {
      ...details.p3,
      preview: { source: 'final', label: 'Final design', embed: { ...toEmbed('https://drive.google.com/file/d/1FinalDesignAbCdEf/view'), aspect: '4:5' } },
    };
    show('/published?month=2034-03&item=p3');
    const panel = await screen.findByRole('dialog', { name: /Partner page/ });
    const load = await within(panel).findByTestId('load-preview');
    expect(within(panel).getByText(/Final design: Google Drive file · Plays only if the file is shared with you/)).toBeInTheDocument();
    fireEvent.click(load);
    expect(document.querySelector('iframe')).toHaveAttribute('src', 'https://drive.google.com/file/d/1FinalDesignAbCdEf/preview');
    expect(within(panel).getByTestId('preview-caption')).toHaveTextContent('Final design');
    expect(within(panel).getByTestId('drive-note')).toBeInTheDocument();
  });

  it('copy the live link and the caption', async () => {
    show('/published?month=2034-03&item=p1');
    const panel = await screen.findByRole('dialog', { name: 'Campus reel' });
    fireEvent.click(await within(panel).findByTestId('copy-live-link'));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('https://www.instagram.com/reel/C8xYz12AbCd/'));
    await waitFor(() => expect(within(panel).getByTestId('copy-live-link')).toHaveTextContent('Copied'));
    fireEvent.click(within(panel).getByTestId('copy-caption'));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Winter on campus\n\n#haca'));
  });

  it('an unavailable item says so, with no retry', async () => {
    show('/published?month=2034-03&item=gone');
    const panel = await screen.findByRole('dialog', { name: 'Not available' });
    expect(within(panel).getByTestId('panel-error')).toHaveTextContent('This item is not available.');
    expect(within(panel).queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('Open work for roles that may open the work page', async () => {
    show('/published?month=2034-03&item=p1');
    const panel = await screen.findByRole('dialog', { name: 'Campus reel' });
    expect(await within(panel).findByTestId('panel-open-work')).toHaveAttribute('href', '/work/w1');
  });
});

describe('Edit live link: only with the permission', () => {
  for (const [role, canEdit] of [['sm_manager', true], ['admin', true], ['creative_lead', false], ['growth_lead', false], ['creative_head', false], ['production_head', false], ['executive', false], ['viewer', false]] as const) {
    it(`${role} ${canEdit ? 'sees it' : 'does not'} in the panel and the menu`, async () => {
      mockUser = { _id: 'u1', role, name: 'User' };
      // The API sets canEditLiveLink from publish.edit_live_link; the page follows it.
      response.items = response.items.map((i) => ({ ...i, canEditLiveLink: canEdit }));
      details.p1 = { ...details.p1, canEditLiveLink: canEdit };
      show('/published?month=2034-03&item=p1');
      const panel = await screen.findByRole('dialog', { name: 'Campus reel' });
      await within(panel).findByTestId('panel-dates');
      expect(Boolean(within(panel).queryByTestId('panel-edit-live-link'))).toBe(canEdit);
    });
  }

  it('the dialog applies the posting rule, saves, and reloads the list and the panel', async () => {
    mockUser = { _id: 'u1', role: 'sm_manager', name: 'Sam' };
    details.p1 = { ...details.p1, canEditLiveLink: true };
    show('/published?month=2034-03&item=p1');
    const panel = await screen.findByRole('dialog', { name: 'Campus reel' });
    fireEvent.click(await within(panel).findByTestId('panel-edit-live-link'));
    const dlg = await screen.findByRole('dialog', { name: 'Edit live link' });
    const input = within(dlg).getByLabelText('Live post link');
    expect(input).toHaveValue('https://www.instagram.com/reel/C8xYz12AbCd/');
    fireEvent.change(input, { target: { value: 'https://www.instagram.com/' } });
    fireEvent.click(within(dlg).getByRole('button', { name: 'Save link' }));
    expect(within(dlg).getByText('Paste the link to the post itself, not the site homepage.')).toBeInTheDocument();
    expect(calls.some((c) => c.startsWith('PUT'))).toBe(false);
    fireEvent.change(input, { target: { value: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view' } });
    expect(within(dlg).getByTestId('embed-preview')).toHaveTextContent('Google Drive file detected');
    const lists = calls.filter((c) => c.startsWith('/api/published?')).length;
    const panels = calls.filter((c) => c === '/api/published/p1').length;
    fireEvent.click(within(dlg).getByRole('button', { name: 'Save link' }));
    await waitFor(() => expect(calls).toContain('PUT /api/published/p1/live-link {"liveUrl":"https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view"}'));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit live link' })).not.toBeInTheDocument());
    await waitFor(() => expect(calls.filter((c) => c.startsWith('/api/published?')).length).toBe(lists + 1));
    await waitFor(() => expect(calls.filter((c) => c === '/api/published/p1').length).toBe(panels + 1));
  });
});

describe('Loading, error and empty states', () => {
  it('skeleton cards while the first page loads', async () => {
    let release!: () => void;
    listGate = new Promise((r) => (release = r));
    show();
    expect(await screen.findByTestId('published-skeleton')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByTestId('published-summary')).toHaveTextContent('Loading…');
    await act(async () => release());
    await screen.findByText('Campus reel');
    expect(screen.queryByTestId('published-skeleton')).not.toBeInTheDocument();
  });

  it('an error with Retry', async () => {
    listFailures = 1;
    show();
    const alert = await screen.findByTestId('published-error');
    expect(alert).toHaveTextContent('Server unavailable');
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    await screen.findByText('Campus reel');
    expect(screen.queryByTestId('published-error')).not.toBeInTheDocument();
  });

  it('empty by cause: the month, the tab, a search (with Clear filters), other filters', async () => {
    response = { ...response, items: [], total: 0, typeBreakdown: [], counts: { posted: 0, handedOver: 0 } };
    const { unmount } = show();
    expect(await screen.findByTestId('published-empty')).toHaveTextContent('Nothing posted in March 2034');
    unmount();
    const second = show('/published?month=2034-03&tab=handed_over');
    expect(await screen.findByTestId('published-empty')).toHaveTextContent('Nothing handed over in March 2034');
    second.unmount();
    const third = show('/published?month=all&q=abc');
    const empty = await screen.findByTestId('published-empty');
    expect(empty).toHaveTextContent('No results for "abc"');
    fireEvent.click(within(empty).getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(location).toBe('?month=all'));
    third.unmount();
    show('/published?month=2034-03&calendar=ads');
    expect(await screen.findByTestId('published-empty')).toHaveTextContent('Nothing matches these filters');
  });
});

describe('Phone layout (360px)', () => {
  it('one column, no fixed widths in the page, 44px targets, the filter row hidden for the sheet', async () => {
    show();
    await screen.findByText('Campus reel');
    const page = screen.getByTestId('published-page');
    expect(page.className).toContain('min-w-0');
    expect(screen.getByTestId('published-grid').className).toMatch(/^grid grid-cols-1 /);
    for (const c of cards()) expect(c.className.split(/\s+/)).not.toContain('max-w-[280px]');
    // The one button on a card is 44px tall on touch and always visible (no hover needed); 3:4 media on a phone.
    for (const c of cards()) {
      const action = within(c).queryByTestId('open-post') || within(c).getByTestId('view-details');
      expect(action.className).toContain('h-11');
      expect(action.className).not.toMatch(/opacity-0|hidden/);
      expect(within(c).getByTestId('card-media').className).toMatch(/^relative w-full .*aspect-\[3\/4\]$/);
    }
    expect(screen.getByTestId('open-filters').className).toContain('h-11');
    // The panel is full screen on a phone.
    fireEvent.click(screen.getByRole('button', { name: 'Details: Campus reel' }));
    const panel = await screen.findByRole('dialog', { name: 'Campus reel' });
    expect(panel.className).toContain('w-full');
    expect(panel.parentElement!.className).toContain('w-full sm:max-w-xl');
  });
});

describe('EmbedFrame (side panel preview)', () => {
  it('never frames a URL toEmbed did not produce', () => {
    render(<EmbedFrame embed={{ kind: 'youtube', embedUrl: 'https://evil.com/embed/dQw4w9WgXcQ', aspect: '16:9', label: 'YouTube video' }} liveUrl="https://evil.com/x" title="X" />);
    expect(document.querySelector('iframe')).toBeNull();
    expect(screen.getByTestId('link-card')).toBeInTheDocument();
  });

  it('a javascript: live link gets no clickable href', () => {
    render(<EmbedFrame embed={{ kind: 'link', label: 'Link' }} liveUrl="javascript:alert(1)" title="X" />);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByText('No link to open.')).toBeInTheDocument();
  });

  it('one fixed box; players at their aspect ratio, sandboxed, never scrolling', () => {
    render(<EmbedFrame embed={toEmbed('https://youtube.com/shorts/dQw4w9WgXcQ')} liveUrl="https://youtube.com/shorts/dQw4w9WgXcQ" title="Short" />);
    expect(screen.getByTestId('media-box').className).toContain(MEDIA_BOX_HEIGHT);
    const frame = document.querySelector('iframe')!;
    expect(frame.getAttribute('scrolling')).toBe('no');
    expect(frame.getAttribute('sandbox')).toContain('allow-presentation');
    expect(frame.parentElement).toHaveStyle({ aspectRatio: '0.5625' });
  });

  it('Instagram is sized to its full embed height for the box width, and follows the height Instagram reports', () => {
    expect(instagramEmbedHeight(400)).toBe(54 + 500 + 212);
    expect(instagramEmbedHeight(900)).toBe(instagramEmbedHeight(540));
    render(<EmbedFrame embed={toEmbed('https://www.instagram.com/p/C8xYz12AbCd/')} liveUrl="https://www.instagram.com/p/C8xYz12AbCd/" title="Post" />);
    const frame = document.querySelector('iframe')!;
    expect(frame.style.height).toBe(`${instagramEmbedHeight(360)}px`);
    act(() => {
      window.dispatchEvent(new MessageEvent('message', { origin: 'https://evil.example', data: JSON.stringify({ type: 'MEASURE', details: { height: 999 } }) }));
    });
    expect(frame.style.height).toBe(`${instagramEmbedHeight(360)}px`);
    act(() => {
      window.dispatchEvent(new MessageEvent('message', { origin: 'https://www.instagram.com', source: frame.contentWindow, data: JSON.stringify({ type: 'MEASURE', details: { height: 812 } }) }));
    });
    expect(frame.style.height).toBe('812px');
  });

  it('shows the link card after the time limit; a loaded embed stays', () => {
    vi.useFakeTimers();
    const embed = toEmbed('https://www.instagram.com/p/C8xYz12AbCd/');
    const { unmount } = render(<EmbedFrame embed={embed} liveUrl="https://www.instagram.com/p/C8xYz12AbCd/" title="Private post" />);
    expect(document.querySelector('iframe')).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(EMBED_LOAD_TIMEOUT_MS + 10);
    });
    expect(document.querySelector('iframe')).toBeNull();
    expect(screen.getByTestId('link-card')).toHaveTextContent('The post could not be shown here.');
    unmount();
    render(<EmbedFrame embed={embed} liveUrl="https://www.instagram.com/p/C8xYz12AbCd/" title="Public post" />);
    fireEvent.load(document.querySelector('iframe')!);
    act(() => {
      vi.advanceTimersByTime(EMBED_LOAD_TIMEOUT_MS + 10);
    });
    expect(document.querySelector('iframe')).not.toBeNull();
  });
});

describe('Posting dialog: homepage refused, preview line', () => {
  const dialog = () =>
    render(<StepSubmitDialog step={{ _id: 'w1', title: 'Post', stageKey: 'Post' }} onClose={vi.fn()} onDone={vi.fn()} />);

  it('says whether the link will embed once it is valid', () => {
    dialog();
    const input = screen.getByLabelText('Live post link');
    fireEvent.change(input, { target: { value: 'https://www.instagram.com/reel/C8xYz12AbCd/' } });
    expect(screen.getByTestId('embed-preview')).toHaveTextContent('Instagram reel detected');
    fireEvent.change(input, { target: { value: 'https://youtube.com/shorts/dQw4w9WgXcQ' } });
    expect(screen.getByTestId('embed-preview')).toHaveTextContent('YouTube Short detected');
    fireEvent.change(input, { target: { value: 'https://example.org/haca/post-1' } });
    expect(screen.getByTestId('embed-preview')).toHaveTextContent('Will show as a link');
    fireEvent.change(input, { target: { value: 'not a link' } });
    expect(screen.queryByTestId('embed-preview')).not.toBeInTheDocument();
  });

  it('refuses a site homepage with the message, and sends nothing', async () => {
    dialog();
    fireEvent.change(screen.getByLabelText('Live post link'), { target: { value: 'https://www.instagram.com/' } });
    expect(screen.queryByTestId('embed-preview')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Mark as posted' }));
    expect(await screen.findByText('Paste the link to the post itself, not the site homepage.')).toBeInTheDocument();
    expect(calls.some((c) => c.startsWith('POST'))).toBe(false);
  });
});

describe('Sidebar item "Published", right after Creative Calendar', () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  for (const role of ['admin', 'creative_head', 'production_head', 'creative_lead', 'growth_lead', 'sm_manager', 'executive']) {
    it(role, () => {
      mockUser = { _id: 'u1', role, name: 'User' };
      render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={['/published']}>
            <Layout>
              <div>content</div>
            </Layout>
          </MemoryRouter>
        </QueryClientProvider>
      );
      const links = screen.getAllByRole('link', { name: /Published/ });
      expect(links.some((l) => l.getAttribute('href') === '/published')).toBe(true);
      // Order in the link list: Creative Calendar, then Published.
      const hrefs = screen.getAllByRole('link').map((l) => l.getAttribute('href'));
      const cal = hrefs.indexOf('/calendar');
      expect(hrefs[cal + 1]).toBe('/published');
    });
  }
});

describe('Tracker row: Edit live link', () => {
  const base = { _id: 'pc1', topic: 'Tracker piece', contentType: 'Reel', postingDate: '2034-03-16T00:00:00.000Z', liveUrl: 'https://www.instagram.com/', stages: [] } as any;
  it('shows the pencil only when the page passes the action (SM Manager and admin)', () => {
    const onEdit = vi.fn();
    const props = { piece: base, canAssign: false, canManageSteps: false, onOpenTimeline: vi.fn(), onAssign: vi.fn(), onChangeDate: vi.fn(), onToggleSkip: vi.fn(), onOpenPerson: vi.fn() };
    const { unmount } = render(<ul><TrackerRow {...props} onEditLiveLink={onEdit} /></ul>);
    fireEvent.click(screen.getByRole('button', { name: 'Edit live link: Tracker piece' }));
    expect(onEdit).toHaveBeenCalledWith(base);
    unmount();
    render(<ul><TrackerRow {...props} /></ul>);
    expect(screen.queryByRole('button', { name: /Edit live link/ })).not.toBeInTheDocument();
  });
});
