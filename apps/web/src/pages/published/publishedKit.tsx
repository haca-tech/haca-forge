import React, { useState } from 'react';
import { BookOpen, CreditCard, FileText, Film, GalleryHorizontal, Image as ImageIcon, Package, Presentation, Printer, Smartphone, Award } from 'lucide-react';
import { formatShortDate, type EmbedInfo, type LivePlatform } from '@mmp/shared';

/** One card of GET /api/published. */
export interface PublishedItem {
  id: string;
  title: string;
  type: string;
  typeLabel: string;
  /** '' for a piece saved without a calendar ("No calendar"). */
  calendar: string;
  calendarName: string;
  /** Posted (Post step postedAt, else publishedAt) or handed over (final approval). */
  date: string | null;
  plannedDate: string | null;
  onTime: boolean;
  liveUrl: string;
  platform: LivePlatform | null;
  /** YouTube's public thumbnail, only for YouTube links. */
  thumbnailUrl: string | null;
  /**
   * The card picture: the approved Design output's first image, else the approved Edit output's,
   * else the YouTube thumbnail, else null (branded cover). Stored files come signed, and only to
   * someone who may open them.
   */
  coverUrl: string | null;
  /** Who posted it (the Post step owner) or handed it over (the final step owner). No contact details. */
  postedBy: { name: string; avatarUrl: string | null } | null;
  canEditLiveLink: boolean;
  workId: string | null;
}

export type PublishedTab = 'posted' | 'handed_over';

export interface PublishedList {
  tab: PublishedTab;
  items: PublishedItem[];
  total: number;
  page: number;
  pages: number;
  counts: { posted: number; handedOver: number };
  typeBreakdown: { type: string; label: string; count: number }[];
  types: { type: string; label: string; count: number }[];
}

/** GET /api/published/:id: the side panel. */
export interface PublishedDetail extends PublishedItem {
  tab: PublishedTab;
  caption: string;
  hashtags: string;
  credits: { step: string; name: string }[];
  preview: { source: 'live' | 'final'; embed: EmbedInfo; label?: string };
  finalOutput: { url: string; label: string } | null;
  liveLinkChanges: number;
}

export const PLATFORM_LABEL: Record<LivePlatform, string> = {
  instagram: 'Instagram',
  youtube: 'YouTube',
  linkedin: 'LinkedIn',
  facebook: 'Facebook',
  drive: 'Drive',
  x: 'X',
  other: 'Link',
};

export const STEP_LABEL: Record<string, string> = { Script: 'Script', Content: 'Content', Shoot: 'Shoot', Design: 'Design', Edit: 'Edit', Post: 'Posted by' };

/** "Reels 12 · Static posts 18": plural names for the summary line. */
const PLURAL: Record<string, string> = {
  Reel: 'Reels',
  'Static Post': 'Static posts',
  'Carousel Post': 'Carousels',
  Story: 'Stories',
  Poster: 'Print posters',
  Brochure: 'Brochures',
  Flyer: 'Flyers',
  Banner: 'Banners',
  Standee: 'Standees',
  Certificate: 'Certificates',
  'ID Card': 'ID cards',
  Presentation: 'Presentations',
  Newsletter: 'Newsletters',
};
export const typeCountText = (t: { type: string; label: string; count: number }) => `${t.count === 1 ? t.label : PLURAL[t.type] || t.label} ${t.count}`;

const TYPE_ICON: Record<string, React.ElementType> = {
  Reel: Film,
  'Static Post': ImageIcon,
  'Carousel Post': GalleryHorizontal,
  Story: Smartphone,
  Poster: Printer,
  Brochure: BookOpen,
  Flyer: FileText,
  Banner: Printer,
  Standee: Printer,
  Certificate: Award,
  'ID Card': CreditCard,
  Presentation: Presentation,
  Newsletter: FileText,
  Merchandise: Package,
};
export const typeIconOf = (type: string): React.ElementType => TYPE_ICON[type] || FileText;

/** "Posted 5 Dec · on time" / "Handed over 5 Dec · late". */
export function dateLine(item: Pick<PublishedItem, 'date' | 'onTime'>, tab: PublishedTab): { text: string; late: boolean } {
  const verb = tab === 'posted' ? 'Posted' : 'Handed over';
  const when = item.date ? `${verb} ${formatShortDate(item.date)}` : verb;
  return { text: when, late: !item.onTime };
}

/** The calendar dot (the shared calendar identity colours) and name. */
export const CalendarMark: React.FC<{ calendar: string; name: string; className?: string }> = ({ calendar, name, className = '' }) => (
  <span className={`inline-flex items-center gap-1.5 min-w-0 max-w-full ${className}`} title={name}>
    <span className={`cal-dot ${calendar ? `cal-${calendar}` : 'cal-other'}`} aria-hidden="true" />
    <span className="truncate">{name}</span>
  </span>
);

/** Neutral label chip (never a status colour). */
export const NeutralChip: React.FC<{ children: React.ReactNode; className?: string; testId?: string }> = ({ children, className = '', testId }) => (
  <span
    className={`inline-flex items-center gap-1.5 min-w-0 max-w-full rounded-full border border-ui-line bg-ui-card px-2 py-0.5 text-[11px] font-semibold text-ui-text ${className}`}
    data-testid={testId}
  >
    {children}
  </span>
);

/**
 * The card picture: a fixed 4:5 frame, never blank and never a frame of the live site. A YouTube
 * link shows YouTube's public thumbnail; everything else (or a thumbnail that fails to load) shows
 * a placeholder with the type icon and name, the calendar dot and the platform badge.
 */
export const Thumb: React.FC<{ item: PublishedItem; size?: 'card' | 'row' | 'panel' }> = ({ item, size = 'card' }) => {
  const [broken, setBroken] = useState(false);
  const Icon = typeIconOf(item.type);
  const showImage = Boolean(item.thumbnailUrl) && !broken;
  const frame =
    size === 'row'
      ? 'w-12 h-[60px] rounded-ui-inner'
      : size === 'panel'
        ? 'w-full max-w-[320px] mx-auto aspect-[4/5] rounded-ui-card'
        : 'w-full aspect-[4/5] rounded-t-ui-card';
  return (
    <div
      className={`relative isolate overflow-hidden shrink-0 bg-gradient-to-br from-white/80 to-ui-ink/[0.06] border-ui-line ${size === 'card' ? 'border-b' : 'border'} ${frame}`}
      data-testid="thumb"
      data-kind={showImage ? 'image' : 'placeholder'}
    >
      {/* The placeholder is always there, so the frame is never blank while a thumbnail loads. */}
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-2 text-ui-muted" data-testid="thumb-placeholder">
        <Icon className={size === 'row' ? 'w-5 h-5' : 'w-9 h-9'} aria-hidden="true" />
        {size !== 'row' && <span className="text-xs font-semibold text-ui-text text-center line-clamp-2">{item.typeLabel || item.type}</span>}
      </div>
      {showImage && (
        <img src={item.thumbnailUrl!} alt="" loading="lazy" decoding="async" className="absolute inset-0 w-full h-full object-cover" onError={() => setBroken(true)} />
      )}
      {size !== 'row' && (
        <>
          <span className={`absolute top-2.5 left-2.5 cal-dot w-2.5 h-2.5 ring-2 ring-white ${item.calendar ? `cal-${item.calendar}` : 'cal-other'}`} aria-hidden="true" />
          {item.platform && (
            <span className="absolute bottom-2.5 left-2.5 rounded-full bg-ui-card border border-ui-line px-2 py-0.5 text-[11px] font-semibold text-ui-ink" data-testid="platform-badge">
              {PLATFORM_LABEL[item.platform]}
            </span>
          )}
        </>
      )}
    </div>
  );
};

/** Copy to the clipboard; returns false when the browser refuses. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
