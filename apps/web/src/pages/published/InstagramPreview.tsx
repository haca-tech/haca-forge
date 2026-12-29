import React, { useEffect, useRef, useState } from 'react';
import { INSTAGRAM_PREVIEW_ENABLED, isTrustedEmbedUrl, toEmbed } from '@mmp/shared';

/**
 * Instagram previews in the Published grid: Instagram's own embed page in an iframe, laid out at a
 * fixed 400 px and shown in full (header, media and footer; Phase PC4: no crop), scaled down to fit
 * the card's media box (contain) and centred on a neutral #F4F4F5 background. The frame's height is
 * the measured default for its kind until the embed page reports its own height (Instagram's
 * "MEASURE" message to the parent page; only from www.instagram.com and only from this frame).
 * Decorative only: no pointer events, out of the tab order and hidden from screen readers; the card
 * keeps its own title, alt text and actions.
 *
 * Loads only near the screen (IntersectionObserver, 200 px margin, plus loading="lazy"), at most
 * IG_MAX_LOADING at once, never with Data Saver or on 2G. The branded cover underneath stays until
 * the frame's load event, then the frame fades in (no fade with reduced motion); after
 * IG_TIMEOUT_MS without a load the frame is removed and the cover stays.
 */

/**
 * The embed page at 400 px wide (measured, docs/PROGRESS.md, Phase PC3): a 54 px header, the media
 * (a 1:1 photo post 400 px; a reel's 400 x 500 frame) and about 154 px of footer.
 */
export const IG_FRAME = {
  width: 400,
  /** Default full heights until the page reports its own. */
  postHeight: 54 + 400 + 154,
  reelHeight: 54 + 500 + 154,
  /** A reported height is used only within these bounds. */
  minHeight: 300,
  maxHeight: 1400,
} as const;
/** Behind the scaled frame (the space left at its sides or above and below). */
export const IG_BACKGROUND = '#F4F4F5';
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

/** The default full height of a kind's embed page at IG_FRAME.width. */
export const frameHeightOf = (kind: InstagramPreviewInfo['kind']) => (kind === 'reel' ? IG_FRAME.reelHeight : IG_FRAME.postHeight);

/**
 * Contain: the whole frameW x frameH frame scaled to fit a W x H box (never enlarged past the
 * box, never cut), with its scaled size. The caller centres it.
 */
export function fitFor(frameW: number, frameH: number, W: number, H: number): { scale: number; width: number; height: number } {
  if (!(W > 0 && H > 0 && frameW > 0 && frameH > 0)) return { scale: 0, width: 0, height: 0 };
  const scale = Math.min(W / frameW, H / frameH);
  return { scale, width: frameW * scale, height: frameH * scale };
}

/** The height in Instagram's MEASURE message (a JSON string or an object), or null. */
export function measuredHeightOf(data: unknown): number | null {
  let msg: unknown = data;
  if (typeof data === 'string') {
    try {
      msg = JSON.parse(data);
    } catch {
      return null;
    }
  }
  const m = msg as { type?: unknown; details?: { height?: unknown } } | null;
  if (!m || m.type !== 'MEASURE') return null;
  const h = Number(m.details?.height);
  if (!Number.isFinite(h)) return null;
  return Math.min(IG_FRAME.maxHeight, Math.max(IG_FRAME.minHeight, Math.round(h)));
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
  const frame = useRef<HTMLIFrameElement>(null);
  const [frameHeight, setFrameHeight] = useState<number>(frameHeightOf(preview.kind));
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

  // The embed page reports its full height; only this frame's messages from Instagram count.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== 'https://www.instagram.com' || !frame.current || e.source !== frame.current.contentWindow) return;
      const h = measuredHeightOf(e.data);
      if (h) setFrameHeight(h);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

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

  const fit = fitFor(IG_FRAME.width, frameHeight, size.W, size.H);
  const shown = phase === 'loaded';
  return (
    <div
      ref={box}
      className="absolute inset-0 flex items-center justify-center overflow-hidden"
      style={shown ? { backgroundColor: IG_BACKGROUND } : undefined}
      data-testid="instagram-preview"
      data-state={phase}
      aria-hidden="true"
    >
      {(phase === 'loading' || phase === 'loaded') && (
        // The scaled frame's own box, centred; the frame inside is scaled from its top-left corner.
        <div className="relative shrink-0 overflow-hidden" style={{ width: fit.width, height: fit.height }} data-testid="instagram-fit">
        <iframe
          ref={frame}
          src={preview.src}
          title=""
          aria-hidden="true"
          tabIndex={-1}
          loading="lazy"
          scrolling="no"
          sandbox="allow-scripts allow-same-origin"
          referrerPolicy="strict-origin-when-cross-origin"
          width={IG_FRAME.width}
          height={frameHeight}
          onLoad={() => {
            clearTimeout(timer.current);
            setPhase((p) => (p === 'loading' ? 'loaded' : p));
            release.current();
            onShown?.();
          }}
          className={`pointer-events-none absolute left-0 top-0 max-w-none origin-top-left border-0 motion-safe:transition-opacity motion-safe:duration-300 ${shown ? 'opacity-100' : 'opacity-0'}`}
          style={{ transform: `scale(${fit.scale})` }}
          data-testid="instagram-iframe"
        />
        </div>
      )}
    </div>
  );
};
