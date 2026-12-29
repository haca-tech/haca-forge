import React, { useState } from 'react';
import { Avatar } from '../../components/Avatar';
import { InstagramPreview, instagramPreviewOf, instagramPreviewsAllowed } from './InstagramPreview';
import { ExternalLink, Facebook, HardDrive, Instagram, Link2, Linkedin, Youtube } from 'lucide-react';
import type { LivePlatform } from '@mmp/shared';
import { safeHref } from './EmbedFrame';
import { PLATFORM_LABEL, dateLine, typeIconOf, type PublishedItem, type PublishedTab } from './publishedKit';

/**
 * The Published grid card (Phase PC4: a smaller, standard card). A fixed 3:4 media box on top, so
 * rows line up, with the type and platform chips on it; a plain white footer underneath with the
 * title, one meta line, who posted it and one action. No text over the picture.
 * The picture, in order: the list's stored cover (the approved Design image, then the approved Edit
 * image), then for an Instagram link Instagram's own embed shown in full and scaled to fit
 * (InstagramPreview, over the branded cover until it loads), then YouTube's thumbnail, then the
 * branded cover. Pictures fill the box (object-fit: cover); a stored picture that fails to load
 * moves on to the next. No stats: the page has no views or likes and shows none.
 * Once an Instagram preview has loaded, its own header shows the account, so the type and platform
 * chips leave the picture and the type starts the meta line ("Reel · SM Calendar · Posted 21 Dec").
 * Clicking the card opens the details panel; the button opens the live post, or the details when
 * there is no live link (handed-over work). Hover (pointer devices only): a 2 px lift, none with
 * reduced motion.
 */

/** Every card, every type, every screen size. */
export const CARD_ASPECT = 'aspect-[3/4]';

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
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-4 text-white">
        <Icon className="h-10 w-10" aria-hidden="true" />
        <span className="text-sm font-semibold text-center line-clamp-2">{item.typeLabel || item.type}</span>
      </div>
    </div>
  );
};

const chipClass = 'inline-flex items-center gap-1 rounded-full bg-ui-card px-2 py-0.5 text-xs font-semibold text-ui-ink';

export const LiveCard: React.FC<{ item: PublishedItem; tab: PublishedTab; onOpen: () => void }> = ({ item, tab, onOpen }) => {
  // The pictures to try in order; a failed one moves on to the next, then to the branded cover.
  const sources = [item.coverUrl, item.thumbnailUrl].filter((u, i, all): u is string => Boolean(u) && all.indexOf(u) === i);
  const [failed, setFailed] = useState(0);
  const image = sources[failed] ?? null;
  // Instagram links never have a YouTube thumbnail, so the preview sits after the stored cover.
  const [instagram] = useState(() => (instagramPreviewsAllowed() ? instagramPreviewOf(item.liveUrl) : null));
  const media = image ? 'image' : instagram ? 'instagram' : 'cover';
  // The Instagram frame has loaded (shown over the cover).
  const [instagramShown, setInstagramShown] = useState(false);
  const showChips = !(media === 'instagram' && instagramShown);
  const by = item.postedBy;
  const href = tab === 'posted' ? safeHref(item.liveUrl) : null;
  const PlatformIcon = item.platform ? PLATFORM_ICON[item.platform] : null;
  const meta = `${showChips ? '' : `${item.typeLabel || item.type} · `}${item.calendarName} · ${dateLine(item, tab).text}`;
  // A small outline button: 36 px tall with a fine pointer, 44 px on touch.
  const actionClass =
    'pointer-events-auto relative z-30 inline-flex h-11 [@media(pointer:fine)]:h-9 shrink-0 items-center gap-1 rounded-full border border-ui-line-mid bg-ui-card px-3 text-[13px] font-semibold text-ui-ink hover:bg-ui-card-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ui-ink focus-visible:ring-offset-2';
  return (
    <li
      className="group relative isolate flex w-full sm:max-w-[280px] min-w-0 flex-col overflow-hidden rounded-ui-card border border-ui-line bg-ui-card shadow-ui-card transition-transform duration-200 ease-out motion-safe:[@media(hover:hover)_and_(pointer:fine)]:hover:-translate-y-0.5 focus-within:ring-2 focus-within:ring-ui-ink focus-within:ring-offset-2"
      data-testid="published-card"
      data-media={media}
    >
      <div className={`relative w-full shrink-0 overflow-hidden bg-[#18181B] ${CARD_ASPECT}`} data-testid="card-media">
        {image ? (
          <img
            key={image}
            src={image}
            alt={item.title}
            loading="lazy"
            decoding="async"
            onError={() => setFailed((n) => n + 1)}
            className="absolute inset-0 h-full w-full object-cover"
            data-testid="card-image"
          />
        ) : (
          <>
            <BrandedCover item={item} />
            {instagram && <InstagramPreview preview={instagram} onShown={() => setInstagramShown(true)} />}
          </>
        )}
        {showChips && (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between gap-2 p-2" data-testid="card-chips">
          <span className={chipClass} data-testid="type-chip">
            {item.typeLabel || item.type}
          </span>
          {item.platform && PlatformIcon && (
            <span className={chipClass} data-testid="platform-chip">
              <PlatformIcon className="h-3 w-3" aria-hidden="true" />
              {PLATFORM_LABEL[item.platform]}
            </span>
          )}
        </div>
        )}
      </div>

      {/* The whole card opens the details; the action button sits above it. */}
      <button
        type="button"
        onClick={onOpen}
        className="absolute inset-0 z-10 rounded-ui-card focus-visible:outline-none"
        aria-label={`Details: ${item.title}`}
        data-testid="card-open"
      />

      <div className="pointer-events-none relative z-20 flex flex-1 flex-col gap-1 bg-ui-card p-3" data-testid="card-footer">
        <h2 className="text-sm font-semibold leading-snug text-ui-ink break-words line-clamp-2" title={item.title}>
          {item.title}
        </h2>
        <p className="min-w-0 text-xs leading-4 text-ui-muted truncate" data-testid="card-meta">
          {meta}
        </p>
        <div className="mt-auto flex items-center justify-between gap-2 pt-2">
          {by ? (
            <span className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-ui-text" data-testid="posted-by">
              <span aria-hidden="true" className="inline-flex">
                <Avatar url={by.avatarUrl} name={by.name} size="sm" />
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
              Open post <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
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
