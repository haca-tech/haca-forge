import React, { useEffect, useRef, useState } from 'react';
import { INSTAGRAM_PREVIEW_ENABLED, isTrustedEmbedUrl, toEmbed } from '@mmp/shared';

/**
 * Instagram previews in the Published grid: Instagram's own embed page in an iframe, laid out at a
 * fixed 400 px, scaled and shifted so only the post's media fills the card's 4:5 media box (no
 * header, caption, likes or footer). Decorative only: no pointer events, out of the tab order and
 * hidden from screen readers; the card keeps its own title, alt text and actions.
 *
 * Loads only near the screen (IntersectionObserver, 200 px margin, plus loading="lazy"), at most
 * IG_MAX_LOADING at once, never with Data Saver or on 2G. The branded cover underneath stays until
 * the frame's load event, then the frame fades in (no fade with reduced motion); after
 * IG_TIMEOUT_MS without a load the frame is removed and the cover stays.
 */

/** Measured on the embed page at 400 px wide (docs/PROGRESS.md, Phase PC3). */
export const IG_CROP = {
  /** The width the embed is laid out at; the frame is tall enough for the media plus the header. */
  frameWidth: 400,
  frameHeight: 1000,
  /** Account name and "View profile" above the media. */
  header: 54,
  /** A photo post's media box (1:1). */
  postMedia: 400,
  /** A reel's media frame, holding a 9:16 video with black bars at the sides. */
  reelFrame: 500,
  reelVideoWidth: (500 * 9) / 16,
} as const;
export const IG_MAX_LOADING = 6;
export const IG_TIMEOUT_MS = 8000;
export const IG_ROOT_MARGIN = '200px';

export interface InstagramPreviewInfo {
  kind: 'post' | 'reel';
  /** Instagram's embed page for the post (the trusted shape toEmbed produces). */
  src: string;
}

/** /p/ is a post; /reel/, /reels/ and /tv/ are reels. Anything else (or not Instagram) is null. */
export function instagramPreviewOf(url: string | null | undefined): InstagramPreviewInfo | null {
  const embed = toEmbed(url);
  if (!embed.embedUrl || !isTrustedEmbedUrl(embed.embedUrl)) return null;
  if (embed.kind === 'instagram_post') return { kind: 'post', src: embed.embedUrl };
  if (embed.kind === 'instagram_reel') return { kind: 'reel', src: embed.embedUrl };
  return null;
}

/**
 * Scale and shift for a media box W x H. A post fills the box height and is cropped at the sides
 * (a 4:5 photo loses a little top and bottom). A reel is scaled to the video's width, so the
 * black bars go, and centred vertically.
 */
export function cropFor(kind: InstagramPreviewInfo['kind'], W: number, H: number): { scale: number; x: number; y: number } {
  const c = IG_CROP;
  if (kind === 'post') {
    const scale = H / c.postMedia;
    return { scale, x: -(c.frameWidth * scale - W) / 2, y: -c.header * scale };
  }
  const scale = W / c.reelVideoWidth;
  return { scale, x: -((c.frameWidth - c.reelVideoWidth) / 2) * scale, y: -(c.header + (c.reelFrame - H / scale) / 2) * scale };
}

interface NetworkInformationLike {
  saveData?: boolean;
  effectiveType?: string;
}

/** The flag is on, and the browser is not asking to save data or on a 2G connection. */
export function instagramPreviewsAllowed(): boolean {
  if (!INSTAGRAM_PREVIEW_ENABLED) return false;
  const connection = (typeof navigator !== 'undefined' ? (navigator as Navigator & { connection?: NetworkInformationLike }).connection : undefined) || {};
  if (connection.saveData) return false;
  if (connection.effectiveType === '2g' || connection.effectiveType === 'slow-2g') return false;
  return true;
}

/* At most IG_MAX_LOADING frames loading at once, page-wide; the rest wait their turn. */
let loading = 0;
const waiting: Array<() => void> = [];

/** Starts `start` when a slot is free. The returned release frees the slot (or leaves the queue); safe to call twice. */
function requestSlot(start: () => void): () => void {
  let state: 'waiting' | 'running' | 'done' = 'waiting';
  const run = () => {
    state = 'running';
    loading += 1;
    start();
  };
  if (loading < IG_MAX_LOADING) run();
  else waiting.push(run);
  return () => {
    if (state === 'waiting') {
      const i = waiting.indexOf(run);
      if (i >= 0) waiting.splice(i, 1);
    } else if (state === 'running') {
      loading -= 1;
      waiting.shift()?.();
    }
    state = 'done';
  };
}

/** Tests only: clear every slot and queued frame. */
export function resetInstagramPreviewSlots() {
  loading = 0;
  waiting.length = 0;
}

type Phase = 'waiting' | 'loading' | 'loaded' | 'failed';

export const InstagramPreview: React.FC<{ preview: InstagramPreviewInfo; onShown?: () => void }> = ({ preview, onShown }) => {
  const box = useRef<HTMLDivElement>(null);
  const release = useRef<() => void>(() => {});
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [inView, setInView] = useState(false);
  const [phase, setPhase] = useState<Phase>('waiting');
  const [size, setSize] = useState({ W: 0, H: 0 });

  // Near the screen yet? Without IntersectionObserver nothing loads (the cover stays).
  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          observer.disconnect();
          setInView(true);
        }
      },
      { rootMargin: IG_ROOT_MARGIN }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // In view: wait for a slot, then load with a deadline.
  useEffect(() => {
    if (!inView) return undefined;
    release.current = requestSlot(() => {
      setPhase('loading');
      timer.current = setTimeout(() => {
        setPhase((p) => (p === 'loading' ? 'failed' : p));
        release.current();
      }, IG_TIMEOUT_MS);
    });
    return () => {
      clearTimeout(timer.current);
      release.current();
    };
  }, [inView]);

  // The box size drives the scale.
  useEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const measure = () => setSize({ W: el.clientWidth, H: el.clientHeight });
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const crop = cropFor(preview.kind, size.W, size.H);
  const shown = phase === 'loaded';
  return (
    <div ref={box} className="absolute inset-0 overflow-hidden" data-testid="instagram-preview" data-state={phase} aria-hidden="true">
      {(phase === 'loading' || phase === 'loaded') && (
        <iframe
          src={preview.src}
          title=""
          aria-hidden="true"
          tabIndex={-1}
          loading="lazy"
          scrolling="no"
          sandbox="allow-scripts allow-same-origin"
          referrerPolicy="strict-origin-when-cross-origin"
          width={IG_CROP.frameWidth}
          height={IG_CROP.frameHeight}
          onLoad={() => {
            clearTimeout(timer.current);
            setPhase((p) => (p === 'loading' ? 'loaded' : p));
            release.current();
            onShown?.();
          }}
          className={`pointer-events-none absolute left-0 top-0 max-w-none origin-top-left border-0 motion-safe:transition-opacity motion-safe:duration-300 ${shown ? 'opacity-100' : 'opacity-0'}`}
          style={{ transform: `translate(${crop.x}px, ${crop.y}px) scale(${crop.scale})` }}
          data-testid="instagram-iframe"
        />
      )}
    </div>
  );
};
