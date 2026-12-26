import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle, HelpCircle, RotateCcw, Star, X } from 'lucide-react';
import { RATING_TAGS, type CanonicalRevisionRootCause } from '@mmp/shared';
import { REWORK_CAUSE_MISSING, ReworkCauseSelect, type ReworkCauseValue } from '../../../components/ReworkCauseSelect';
import { RATING_LABELS, REVIEW_SHORTCUTS } from './reviewModel';
import { cardClass, panelClass } from './ReviewSections';

/**
 * Review Studio decision (Phase RS). Desktop: the "Your review" panel (rating, tags, feedback,
 * the comments, Request revision and Approve). Phone: a sticky bar; Approve opens a sheet with the
 * rating, tags and feedback, Request revision opens the root-cause sheet.
 * Rules unchanged: a 1–5 rating is required to approve; a revision needs one of the 7 root causes
 * and either a written note or at least one pinned comment. Keyboard: 1–5, A, R, C, [ and ].
 */

// Quality tags come from RATING_TAGS in @mmp/shared, the list the API validates against.
// (A local copy here offered tags the API rejects, so approving with a tag failed with a 400.)

// Revision requests use the 7 canonical root causes from @mmp/shared (no local list).
export type RootCause = CanonicalRevisionRootCause;

export const RATING_REQUIRED = 'Rating (1 to 5 stars) is strictly required to approve.';
export const REVISION_NOTE_REQUIRED = 'At least one anchored comment or a written revision note is required.';

export interface ReviewPanelProps {
  layout: 'desktop' | 'phone';
  /** The step owner, for "Feedback for <name>". */
  ownerName?: string;
  hasComments: boolean;
  commentCount: number;
  isSubmitting?: boolean;
  onApprove: (data: { rating: number; feedback?: string; tags?: string[]; shareToTeamChat?: boolean }) => Promise<void>;
  onRequestRevision: (data: { note: string; rootCause: RootCause }) => Promise<void>;
  /** The C shortcut. */
  onOpenCommentComposer?: () => void;
  onPrevItem?: () => void;
  onNextItem?: () => void;
  /** The comments thread (desktop panel only; the phone page places it itself). */
  comments?: React.ReactNode;
}

const Stars: React.FC<{ rating: number; onRate: (n: number) => void; size?: 'md' | 'lg' }> = ({ rating, onRate, size = 'md' }) => {
  const [hover, setHover] = useState(0);
  return (
    <div className="flex flex-wrap items-center gap-x-2" data-testid="review-rating">
      <div className="flex items-center" role="group" aria-label="Rating, required to approve">
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            type="button"
            onClick={() => onRate(star)}
            onMouseEnter={() => setHover(star)}
            onMouseLeave={() => setHover(0)}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full hover:bg-white"
            aria-label={`${star} star${star > 1 ? 's' : ''}`}
            aria-pressed={rating === star}
          >
            <Star
              aria-hidden="true"
              className={`${size === 'lg' ? 'w-7 h-7' : 'w-6 h-6'} ${(hover || rating) >= star ? 'text-amber-500 fill-amber-500' : 'text-ui-muted'}`}
            />
          </button>
        ))}
      </div>
      <span className={`text-sm ${rating ? 'font-semibold text-ui-ink' : 'text-ui-muted'}`} data-testid="rating-label">
        {rating ? RATING_LABELS[rating] : 'Required to approve'}
      </span>
    </div>
  );
};

const Tags: React.FC<{ selected: string[]; onToggle: (t: string) => void }> = ({ selected, onToggle }) => (
  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Tags (optional)">
    {RATING_TAGS.map((tag) => {
      const on = selected.includes(tag);
      return (
        <button
          key={tag}
          type="button"
          onClick={() => onToggle(tag)}
          aria-pressed={on}
          className={`text-sm min-h-[44px] px-3 rounded-full border transition-colors ${
            on ? 'bg-ui-ink border-transparent text-white font-medium' : 'bg-white/70 border-ui-line text-ui-text hover:bg-white'
          }`}
        >
          {tag}
        </button>
      );
    })}
  </div>
);

/** A centred dialog on desktop, a bottom sheet on the phone. */
const Sheet: React.FC<{ label: string; onClose: () => void; children: React.ReactNode }> = ({ label, onClose, children }) => (
  <div className="fixed inset-0 z-50 flex items-end lg:items-center justify-center ui-scrim lg:p-4" onClick={onClose}>
    <div
      role="dialog"
      aria-modal="true"
      aria-label={label}
      className="w-full lg:max-w-lg max-h-[90vh] overflow-y-auto bg-white rounded-t-2xl lg:rounded-2xl p-5 space-y-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))]"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold text-ui-ink">{label}</h3>
        <button type="button" onClick={onClose} aria-label="Cancel" className="ui-icon-btn">
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
      {children}
    </div>
  </div>
);

export const ReviewPanel: React.FC<ReviewPanelProps> = ({
  layout,
  ownerName,
  hasComments,
  commentCount,
  isSubmitting = false,
  onApprove,
  onRequestRevision,
  onOpenCommentComposer,
  onPrevItem,
  onNextItem,
  comments,
}) => {
  const [rating, setRating] = useState(0);
  const [feedback, setFeedback] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [shareToTeamChat, setShareToTeamChat] = useState(false);
  // No cause is chosen for the reviewer: they pick one every time (rework tracking).
  const [rootCause, setRootCause] = useState<ReworkCauseValue>('');
  const [revisionNote, setRevisionNote] = useState('');
  const [sheet, setSheet] = useState<null | 'approve' | 'revision'>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const ratingRef = useRef(rating);
  ratingRef.current = rating;

  const feedbackLabel = `Feedback for ${ownerName || 'the owner'}`;

  const approve = async () => {
    if (ratingRef.current < 1 || ratingRef.current > 5) {
      setErrorMsg(RATING_REQUIRED);
      return;
    }
    setErrorMsg(null);
    await onApprove({
      rating: ratingRef.current,
      feedback: feedback.trim() || undefined,
      tags: tags.length ? tags : undefined,
      shareToTeamChat,
    });
  };

  const sendRevision = async () => {
    if (!hasComments && !revisionNote.trim()) {
      setErrorMsg(REVISION_NOTE_REQUIRED);
      return;
    }
    if (!rootCause) {
      setErrorMsg(REWORK_CAUSE_MISSING);
      return;
    }
    setErrorMsg(null);
    await onRequestRevision({ note: revisionNote.trim(), rootCause });
  };

  const openRevision = () => {
    setErrorMsg(null);
    setSheet('revision');
  };

  // Keyboard shortcuts (not while typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        if (ratingRef.current > 0) void approve();
        else if (layout === 'phone') setSheet('approve');
        else setErrorMsg(RATING_REQUIRED);
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        openRevision();
      } else if (['1', '2', '3', '4', '5'].includes(e.key)) {
        e.preventDefault();
        setRating(Number(e.key));
        ratingRef.current = Number(e.key);
        setErrorMsg(null);
      } else if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        onOpenCommentComposer?.();
      } else if (e.key === '[') {
        e.preventDefault();
        onPrevItem?.();
      } else if (e.key === ']') {
        e.preventDefault();
        onNextItem?.();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onOpenCommentComposer, onPrevItem, onNextItem, layout, feedback, tags, shareToTeamChat]);

  const rate = (n: number) => {
    setRating(n);
    ratingRef.current = n;
    setErrorMsg(null);
  };
  const toggleTag = (t: string) => setTags((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]));

  const error = errorMsg ? (
    <p role="alert" className="text-sm status-tint status-changes px-3 py-2 rounded-ui-control">
      {errorMsg}
    </p>
  ) : null;

  const approveFields = (
    <>
      <div className="space-y-1">
        <p className="text-sm font-semibold text-ui-ink">Rating</p>
        <Stars rating={rating} onRate={rate} size={layout === 'phone' ? 'lg' : 'md'} />
      </div>
      <div className="space-y-1.5">
        <p className="text-sm font-semibold text-ui-ink">
          Tags <span className="font-normal text-ui-muted">(optional)</span>
        </p>
        <Tags selected={tags} onToggle={toggleTag} />
      </div>
      <div className="space-y-1.5">
        <label htmlFor={`review-feedback-${layout}`} className="text-sm font-semibold text-ui-ink block">
          {feedbackLabel}
        </label>
        <textarea
          id={`review-feedback-${layout}`}
          value={feedback}
          onChange={(e) => setFeedback(e.target.value)}
          rows={3}
          className="ui-input ui-textarea w-full text-base lg:text-sm"
        />
      </div>
      <label className="flex items-center gap-2 min-h-[44px] text-sm text-ui-text cursor-pointer select-none">
        <input type="checkbox" checked={shareToTeamChat} onChange={(e) => setShareToTeamChat(e.target.checked)} className="w-4 h-4 accent-ui-ink" />
        Also share to Team chat
      </label>
    </>
  );

  const revisionSheet = sheet === 'revision' && (
    <Sheet label="Request revision" onClose={() => setSheet(null)}>
      {error}
      <div className="[&_select]:text-base lg:[&_select]:text-sm">
        <ReworkCauseSelect id="decision-root-cause" value={rootCause} onChange={setRootCause} />
      </div>
      <textarea
        value={revisionNote}
        onChange={(e) => setRevisionNote(e.target.value)}
        placeholder="Describe required changes or revision notes..."
        aria-label="Revision notes"
        rows={3}
        className="ui-input ui-textarea w-full text-base lg:text-sm"
      />
      <p className="text-sm text-ui-muted">
        {commentCount > 0
          ? `${commentCount} pinned comment${commentCount > 1 ? 's' : ''} will go with this request.`
          : 'No pinned comments yet, so a written note is required.'}
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" onClick={() => setSheet(null)} className="ui-btn ui-btn-secondary h-12 lg:h-11">
          Cancel
        </button>
        <button
          type="button"
          disabled={isSubmitting || !rootCause || (!hasComments && !revisionNote.trim())}
          onClick={sendRevision}
          className="ui-btn ui-btn-primary h-12 lg:h-11 gap-1.5"
        >
          <RotateCcw className="w-4 h-4" aria-hidden="true" />
          {isSubmitting ? 'Submitting...' : 'Send Revision Request'}
        </button>
      </div>
    </Sheet>
  );

  if (layout === 'phone') {
    return (
      <>
        <div
          className="fixed bottom-0 inset-x-0 z-40 bg-ui-card border-t border-ui-line shadow-ui-panel px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] grid grid-cols-2 gap-3"
          data-testid="review-phone-bar"
        >
          <button type="button" onClick={openRevision} className="ui-btn ui-btn-secondary h-12 justify-center gap-1.5">
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            Request Revision
          </button>
          <button
            type="button"
            onClick={() => {
              setErrorMsg(null);
              setSheet('approve');
            }}
            className="ui-btn ui-btn-primary h-12 justify-center gap-1.5"
          >
            <CheckCircle className="w-4 h-4" aria-hidden="true" />
            Approve
          </button>
        </div>
        {sheet === 'approve' && (
          <Sheet label="Approve" onClose={() => setSheet(null)}>
            {error}
            {approveFields}
            <button type="button" disabled={isSubmitting || rating === 0} onClick={approve} className="ui-btn ui-btn-primary h-12 w-full justify-center gap-1.5">
              <CheckCircle className="w-4 h-4" aria-hidden="true" />
              {isSubmitting ? 'Approving...' : 'Confirm approval'}
            </button>
          </Sheet>
        )}
        {revisionSheet}
      </>
    );
  }

  return (
    <section className={`${cardClass} flex flex-col max-h-[calc(100vh-11rem)]`} aria-label="Your review" data-testid="review-panel">
      <div className="flex items-center px-4 min-h-[52px] border-b border-ui-line">
        <h2 className="text-[15px] font-semibold text-ui-ink">Your review</h2>
      </div>
      <div className="p-4 space-y-4 flex-1 min-h-0 overflow-y-auto">
        {sheet === null && error}
        <div className={`${panelClass} p-3 space-y-4`}>{approveFields}</div>
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-ui-ink">Comments</h3>
          {comments}
        </div>
      </div>
      <div className="px-4 py-3 border-t border-ui-line flex items-center gap-2 rounded-b-2xl">
        <div className="relative">
          <button
            type="button"
            onClick={() => setShowShortcuts((s) => !s)}
            aria-expanded={showShortcuts}
            aria-label="Keyboard shortcuts"
            className="ui-icon-btn"
          >
            <HelpCircle className="w-4 h-4" aria-hidden="true" />
          </button>
          {showShortcuts && (
            <div role="dialog" aria-label="Keyboard shortcuts" className="absolute bottom-full left-0 mb-2 w-60 bg-white rounded-ui-card shadow-ui-panel border border-ui-line p-3 z-10">
              <ul className="space-y-1.5 text-sm">
                {REVIEW_SHORTCUTS.map(([key, what]) => (
                  <li key={key} className="flex items-center gap-2">
                    <kbd className="min-w-[2rem] text-center px-1.5 py-0.5 rounded bg-ui-card border border-ui-line font-mono text-xs text-ui-ink">{key}</kbd>
                    <span className="text-ui-text">{what}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
        <button type="button" onClick={openRevision} className="ui-btn ui-btn-secondary h-11 gap-1.5 ml-auto">
          <RotateCcw className="w-4 h-4" aria-hidden="true" />
          Request Revision
        </button>
        <button type="button" disabled={isSubmitting || rating === 0} onClick={approve} className="ui-btn ui-btn-primary h-11 gap-1.5">
          <CheckCircle className="w-4 h-4" aria-hidden="true" />
          {isSubmitting ? 'Approving...' : 'Approve'}
        </button>
      </div>
      {revisionSheet}
    </section>
  );
};
