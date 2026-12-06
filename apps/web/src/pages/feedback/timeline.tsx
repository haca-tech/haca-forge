import React from 'react';
import { CheckCircle2, Clock, ExternalLink, Flag, HelpCircle, PauseCircle, PlayCircle, RotateCcw, Send, StickyNote } from 'lucide-react';
import { NO_LINK_SUBMITTED_TEXT } from '../../lib/stepLinks';

/**
 * A step's review timeline, as GET /api/review-hub/steps/:id/timeline returns it, in plain words.
 * Used by the Review Hub (the ▸ timeline) and Review Studio (owner view). Moved here from the old
 * hub page when it was removed (H4).
 */

export interface TimelineEvent {
  kind: string;
  at: string;
  by?: string;
  version?: number;
  links?: Array<{ url: string; kind: string }>;
  /** A link version sent with no link (Shoot, Edit, Design verified in person). */
  noLink?: boolean;
  note?: string;
  message?: string;
  rootCause?: string | null;
  rating?: number | null;
  reason?: string;
  pauseUntil?: string | null;
  cancelReason?: string;
  round?: number;
  revisions?: number;
  isResponse?: boolean;
  /** Help requests: whom it was sent to, and its topic. */
  to?: string;
  topic?: string;
  open?: boolean;
}

/** "3h ago", "2d ago", "just now". */
export function timeAgo(value: string | null | undefined, now = Date.now()): string {
  if (!value) return '';
  const ms = now - new Date(value).getTime();
  if (ms < 60000) return 'just now';
  const m = Math.floor(ms / 60000);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

/** One timeline line: what happened, who, and the text when this viewer may read it. */
export function describe(e: TimelineEvent): { icon: React.ComponentType<{ className?: string }>; title: string; body?: string; extra?: React.ReactNode } {
  const by = e.by ? ` by ${e.by}` : '';
  switch (e.kind) {
    case 'submitted':
      return {
        icon: Send,
        title: `Version ${e.version} submitted${by}`,
        body: e.note,
        extra: e.noLink ? (
          <span className="text-xs text-ui-muted italic" data-testid="history-no-link">{NO_LINK_SUBMITTED_TEXT}</span>
        ) : e.links?.length ? (
          <ul className="space-y-0.5">
            {e.links.map((l) => (
              <li key={l.url}>
                <a href={l.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-ui-ink underline underline-offset-2 break-all">
                  Open link <ExternalLink className="w-3 h-3" aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
        ) : null,
      };
    case 'changes_requested':
      return { icon: RotateCcw, title: `Changes requested${by} (version ${e.version})`, body: e.message, extra: e.rootCause ? <p className="text-xs text-ui-muted">Root cause: {e.rootCause}</p> : null };
    case 'rework_started':
      return { icon: PlayCircle, title: `Rework started${by}` };
    case 'approved':
      return {
        icon: CheckCircle2,
        title: `Approved${by} (version ${e.version})`,
        body: e.message,
        extra: e.rating ? <p className="text-xs text-ui-ink" aria-label={`Rated ${e.rating} out of 5`}>{'★'.repeat(e.rating)}{'☆'.repeat(5 - e.rating)}</p> : null,
      };
    case 'reopened':
      return { icon: RotateCcw, title: `Reopened${by}`, body: e.message };
    case 'pause_requested':
      return { icon: PauseCircle, title: `Pause requested${by}: ${e.reason || ''}`, body: e.note, extra: e.pauseUntil ? <p className="text-xs text-ui-muted">Until {e.pauseUntil}</p> : null };
    case 'pause_approved':
      return { icon: PauseCircle, title: `Pause approved${by}`, body: e.message };
    case 'pause_rejected':
      return { icon: PauseCircle, title: `Pause not approved${by}`, body: e.message };
    case 'pause_cancelled':
      return { icon: PauseCircle, title: e.cancelReason === 'cancelled_on_submit' ? 'Pause request withdrawn (step submitted)' : e.cancelReason === 'reassigned' ? 'Pause request cancelled (step reassigned)' : 'Pause request cancelled' };
    case 'pause_resumed':
      return { icon: PlayCircle, title: `Resumed${by}` };
    case 'help_requested':
      return { icon: HelpCircle, title: `Help requested${by}${e.to ? ` from ${e.to}` : ''}: ${e.topic || ''}${e.open ? ' (open)' : ''}`, body: e.message };
    case 'help_resolved':
      return { icon: CheckCircle2, title: `Help request resolved${by}${e.topic ? `: ${e.topic}` : ''}` };
    case 'flagged':
      return { icon: Flag, title: `Flagged: reached round 4 (${e.revisions} change requests)` };
    case 'classified':
      return { icon: Flag, title: `Root cause classified${by}`, body: e.rootCause || undefined };
    case 'earlier_note':
      return { icon: StickyNote, title: `Earlier note${by}${e.round ? ` (round ${e.round})` : ''}`, body: e.message };
    default:
      return { icon: Clock, title: e.kind };
  }
}
