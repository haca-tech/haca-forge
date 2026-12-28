import React, { useState } from 'react';
import { Avatar } from '../../components/Avatar';
import { InstagramPreview, instagramPreviewOf, instagramPreviewsAllowed } from './InstagramPreview';
import { ExternalLink, Facebook, HardDrive, Instagram, Link2, Linkedin, Youtube } from 'lucide-react';
import type { LivePlatform } from '@mmp/shared';
import { safeHref } from './EmbedFrame';
import { PLATFORM_LABEL, dateLine, typeIconOf, type PublishedItem, type PublishedTab } from './publishedKit';

/**
 * The Published grid card ("live card"): the picture fills the card, with the type and platform on
 * top and the title, one meta line, who posted it and one action over a dark gradient at the bottom.
 * The picture, in order: the list's stored cover (the approved Design image, then the approved Edit
 * image), then for an Instagram link Instagram's own post image (InstagramPreview, over the branded
 * cover until it loads), then YouTube's thumbnail, then the branded cover. A stored picture that
 * fails to load moves on to the next. Every card is 4:5 on every screen, cropped with object-fit: cover, so rows line
 * up. No stats: the page has no views or likes and shows none.
 * Clicking the card opens the details panel; the button opens the live post, or the details when
 * there is no live link (handed-over work). Hover (pointer devices only): a 4px lift, a stronger
 * shadow and a 1.03 image zoom; the movement is under motion-safe, so reduced motion gets none.
 */

/** Every card, every type, every screen size. */
export const CARD_ASPECT = 'aspect-[4/5]';

/** The first word of a name ("Asha Varma" → "Asha"). */
export const firstNameOf = (name: string) => name.trim().split(/\s+/)[0] || name;

const PLATFORM_ICON: Record<LivePlatform, React.ElementType> = {
  instagram: Instagram,
  youtube: Youtube,
  linkedin: Linkedin,
  facebook: Facebook,
  drive: HardDrive,
  x: Link2,
  other: Link2,
};

/** The Tile H mark's seven tiles (from brand/mark.svg), repeated as a faint pattern. */
const TilePattern: React.FC<{ id: string }> = ({ id }) => (
  <svg className="absolute inset-0 h-full w-full opacity-[0.08]" aria-hidden="true" focusable="false">
    <defs>
      <pattern id={id} width="48" height="48" patternUnits="userSpaceOnUse">
        <g fill="#FFFFFF">
          <rect x="6" y="6" width="10" height="10" rx="2.5" />
          <rect x="6" y="19" width="10" height="10" rx="2.5" />
          <rect x="6" y="32" width="10" height="10" rx="2.5" />
          <rect x="19" y="19" width="10" height="10" rx="2.5" />
          <rect x="32" y="6" width="10" height="10" rx="2.5" />
          <rect x="32" y="19" width="10" height="10" rx="2.5" />
          <rect x="32" y="32" width="10" height="10" rx="2.5" />
        </g>
      </pattern>
    </defs>
    <rect width="100%" height="100%" fill={`url(#${id})`} />
  </svg>
);

/** No picture: a neutral dark cover with the type icon and name, the same size as a picture. */
const BrandedCover: React.FC<{ item: PublishedItem }> = ({ item }) => {
  const Icon = typeIconOf(item.type);
  return (
    <div className="absolute inset-0 bg-[#18181B]" data-testid="branded-cover">
      <TilePattern id={`tiles-${item.id}`} />
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-4 pb-32 text-white">
        <Icon className="h-10 w-10" aria-hidden="true" />
        <span className="text-sm font-semibold text-center line-clamp-2">{item.typeLabel || item.type}</span>
      </div>
    </div>
  );
};

const chipClass = 'inline-flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-1 text-xs font-semibold text-ui-ink shadow-sm';

export const LiveCard: React.FC<{ item: PublishedItem; tab: PublishedTab; onOpen: () => void }> = ({ item, tab, onOpen }) => {
  // The pictures to try in order; a failed one moves on to the next, then to the branded cover.
  const sources = [item.coverUrl, item.thumbnailUrl].filter((u, i, all): u is string => Boolean(u) && all.indexOf(u) === i);
  const [failed, setFailed] = useState(0);
  const image = sources[failed] ?? null;
  // Instagram links never have a YouTube thumbnail, so the preview sits after the stored cover.
  const [instagram] = useState(() => (instagramPreviewsAllowed() ? instagramPreviewOf(item.liveUrl) : null));
  const media = image ? 'image' : instagram ? 'instagram' : 'cover';
  const by = item.postedBy;
  const href = tab === 'posted' ? safeHref(item.liveUrl) : null;
  const PlatformIcon = item.platform ? PLATFORM_ICON[item.platform] : null;
  const meta = `${item.calendarName} · ${dateLine(item, tab).text}`;
  const actionClass =
    'pointer-events-auto relative z-30 inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-white px-4 text-sm font-semibold text-ui-ink shadow-sm hover:bg-white/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-black';
  return (
    <li
      className={`group relative isolate min-w-0 overflow-hidden rounded-2xl border border-ui-line bg-[#18181B] shadow-[0_1px_2px_rgba(11,11,13,0.06)] transition-[transform,box-shadow] duration-200 ease-out [@media(hover:hover)_and_(pointer:fine)]:hover:shadow-[0_14px_30px_rgba(11,11,13,0.18)] motion-safe:[@media(hover:hover)_and_(pointer:fine)]:hover:-translate-y-1 focus-within:ring-2 focus-within:ring-ui-ink focus-within:ring-offset-2`}
      data-testid="published-card"
      data-media={media}
    >
      <div className={`relative w-full ${CARD_ASPECT}`} data-testid="card-media">
        {image ? (
          <img
            key={image}
            src={image}
            alt={item.title}
            loading="lazy"
            decoding="async"
            onError={() => setFailed((n) => n + 1)}
            className={`absolute inset-0 h-full w-full object-cover transition-transform duration-200 ease-out motion-safe:[@media(hover:hover)_and_(pointer:fine)]:group-hover:scale-[1.03]`}
            data-testid="card-image"
          />
        ) : (
          <>
            <BrandedCover item={item} />
            {instagram && <InstagramPreview preview={instagram} />}
          </>
        )}
      </div>

      {/* The whole card opens the details; the action button sits above it. */}
      <button
        type="button"
        onClick={onOpen}
        className="absolute inset-0 z-10 rounded-2xl focus-visible:outline-none"
        aria-label={`Details: ${item.title}`}
        data-testid="card-open"
      />

      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between gap-2 p-3">
        <span className={chipClass} data-testid="type-chip">
          {item.typeLabel || item.type}
        </span>
        {item.platform && PlatformIcon && (
          <span className={chipClass} data-testid="platform-chip">
            <PlatformIcon className="h-3.5 w-3.5" aria-hidden="true" />
            {PLATFORM_LABEL[item.platform]}
          </span>
        )}
      </div>

      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col gap-1 px-4 pb-4 pt-16 text-white bg-[linear-gradient(to_bottom,rgba(0,0,0,0)_0%,rgba(0,0,0,0.35)_15%,rgba(0,0,0,0.6)_32%,rgba(0,0,0,0.72)_100%)]"
        data-testid="card-overlay"
      >
        <h2 className="text-base font-semibold leading-snug break-words line-clamp-2" title={item.title}>
          {item.title}
        </h2>
        <p className="min-w-0 text-[13px] leading-5 text-white/90 truncate" data-testid="card-meta">
          {meta}
        </p>
        <div className="mt-2 flex items-center justify-between gap-2">
          {by ? (
            <span className="flex min-w-0 items-center gap-2 text-[13px] font-medium text-white" data-testid="posted-by">
              <span aria-hidden="true" className="inline-flex">
                <Avatar url={by.avatarUrl} name={by.name} size="sm" className="ring-2 ring-white/70" />
              </span>
              <span className="truncate">
                <span className="sr-only">{tab === 'posted' ? 'Posted by ' : 'Handed over by '}</span>
                {firstNameOf(by.name)}
              </span>
            </span>
          ) : (
            <span />
          )}
          {href ? (
            <a href={href} target="_blank" rel="noopener noreferrer" className={actionClass} data-testid="open-post">
              Open post <ExternalLink className="h-4 w-4" aria-hidden="true" />
              <span className="sr-only">(opens in a new tab): {item.title}</span>
            </a>
          ) : (
            <button type="button" onClick={onOpen} className={actionClass} data-testid="view-details">
              View details
              <span className="sr-only">: {item.title}</span>
            </button>
          )}
        </div>
      </div>
    </li>
  );
};
