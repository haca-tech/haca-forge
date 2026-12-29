import { ROLE_LABELS, type UserRole } from '@mmp/shared';
import React, { useState } from 'react';
import { Check, Clock, MapPin } from 'lucide-react';
import { ReviewComment } from './ImageViewer';
import { Avatar } from '../../../components/Avatar';
import { roleAccess } from '../../../lib/access';

/**
 * Review Studio comments (Phase RS): the thread on this step, a box to add a comment, and the
 * All / Unresolved / Resolved filter once there are comments. Pins, new comments and resolving are
 * the reviewers'; the step owner reads everything and replies.
 */
export interface ReviewCommentsProps {
  comments: ReviewComment[];
  activeCommentId?: string | null;
  onSelectComment: (commentId: string) => void;
  onResolveComment?: (commentId: string, resolved: boolean) => void;
  onAddGeneralComment?: (text: string) => void;
  /** Reply to a comment (threaded, text only). Given to the step owner and the reviewers. */
  onReplyComment?: (parentId: string, text: string) => void | Promise<void>;
  /** The step owner's id: their replies are labelled "Owner". */
  ownerId?: string;
  /** True when the viewer is the step owner ("my review" mode). */
  viewerIsOwner?: boolean;
  /** Comments saved by request-revision, labelled "Revision request" (owner view). */
  revisionRequestIds?: Set<string>;
  canComment?: boolean;
  /** id of the comment box, so the C shortcut can focus it. */
  inputId?: string;
}

export const ReviewComments: React.FC<ReviewCommentsProps> = ({
  comments,
  activeCommentId,
  onSelectComment,
  onResolveComment,
  onAddGeneralComment,
  onReplyComment,
  ownerId,
  viewerIsOwner = false,
  revisionRequestIds,
  canComment = true,
  inputId = 'review-comment-input',
}) => {
  const [generalCommentText, setGeneralCommentText] = useState('');
  const [threadFilter, setThreadFilter] = useState<'all' | 'open' | 'resolved'>('all');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [sendingReply, setSendingReply] = useState<string | null>(null);

  // Threads: first comments, each with its replies (oldest first).
  const authorIdOf = (c: ReviewComment) => (typeof c.author === 'object' ? String(c.author?.id || '') : '');
  const roots = comments.filter((c) => !c.parentId);
  const repliesOf = (id: string) =>
    comments.filter((c) => c.parentId === id).sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  const shownRoots = roots.filter((c) => (threadFilter === 'all' ? true : threadFilter === 'open' ? !c.resolved : Boolean(c.resolved)));
  const isOwnerAuthor = (c: ReviewComment) => Boolean(ownerId && authorIdOf(c) === String(ownerId));
  const roleLabel = (c: ReviewComment) => {
    if (isOwnerAuthor(c)) return 'Owner';
    const role = typeof c.author === 'object' ? c.author?.role : undefined;
    if (!role) return '';
    return ROLE_LABELS[role as UserRole] || (roleAccess(role).can('review.decide') ? 'Lead' : role);
  };
  const sendReply = async (rootId: string) => {
    const text = (replyDrafts[rootId] || '').trim();
    if (!text || !onReplyComment) return;
    setSendingReply(rootId);
    try {
      await onReplyComment(rootId, text);
      setReplyDrafts((d) => ({ ...d, [rootId]: '' }));
    } finally {
      setSendingReply(null);
    }
  };

  const formatTimecode = (seconds?: number) => {
    if (seconds === undefined || isNaN(seconds)) return '0:00';
    const m = Math.floor(seconds / 60);
    const s = Math.floor(seconds % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  const handleAddComment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!generalCommentText.trim()) return;
    onAddGeneralComment?.(generalCommentText.trim());
    setGeneralCommentText('');
  };

  return (
    <div className="space-y-3 text-ui-text" data-testid="review-comments">
      {roots.length > 0 && (
        <div className="ui-tabs" role="group" aria-label="Show comments">
          {(['all', 'open', 'resolved'] as const).map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={threadFilter === f}
              onClick={() => setThreadFilter(f)}
              className={`ui-tab ${threadFilter === f ? 'is-active' : ''}`}
            >
              {f === 'all'
                ? `All (${roots.length})`
                : f === 'open'
                  ? `Unresolved (${roots.filter((c) => !c.resolved).length})`
                  : `Resolved (${roots.filter((c) => c.resolved).length})`}
            </button>
          ))}
        </div>
      )}

      <div className="space-y-2">
        {shownRoots.length === 0 ? (
          <p className="text-sm text-ui-muted py-2" data-testid="comments-empty">
            {roots.length === 0 ? (viewerIsOwner ? 'No comments from the reviewer yet.' : 'No comments yet.') : 'No comments here.'}
          </p>
        ) : (
          shownRoots.map((comment) => {
            const idx = roots.indexOf(comment);
            const isSelected = activeCommentId === comment.id;
            const replies = repliesOf(comment.id);
            const last = replies[replies.length - 1];
            // For the reviewer: an open comment whose latest reply is the owner's.
            const newReply = !viewerIsOwner && !comment.resolved && Boolean(last && isOwnerAuthor(last));
            return (
              <div
                key={comment.id}
                id={`comment-${comment.id}`}
                data-testid="review-thread"
                className={`rounded-xl border transition-colors ${
                  isSelected
                    ? 'bg-white border-ui-ink outline outline-1 outline-ui-ink'
                    : 'bg-white/60 border-ui-line hover:bg-white'
                }`}
              >
                <button
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => onSelectComment(comment.id)}
                  className="block w-full text-left p-3 rounded-xl"
                >
                  <span className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="w-7 h-7 lg:w-5 lg:h-5 rounded-full bg-ui-ink text-sm lg:text-[10px] font-bold text-white flex items-center justify-center shrink-0">
                        {idx + 1}
                      </span>
                      <Avatar
                        url={typeof comment.author === 'object' ? (comment.author as any)?.avatarUrl : null}
                        name={typeof comment.author === 'string' ? comment.author : comment.author?.name || 'Reviewer'}
                        userId={typeof comment.author === 'object' ? (comment.author as any)?._id : undefined}
                        size="xs"
                      />
                      <span className="text-sm lg:text-xs font-semibold text-ui-ink truncate">
                        {typeof comment.author === 'string' ? comment.author : comment.author?.name || 'Reviewer'}
                      </span>
                      {roleLabel(comment) && (
                        <span className="text-sm lg:text-[11px] px-1.5 py-0.5 rounded-full font-medium bg-ui-inset text-ui-text border border-ui-line shrink-0">
                          {roleLabel(comment)}
                        </span>
                      )}
                      {newReply && (
                        <span className="status-chip status-waiting text-sm lg:text-[11px] shrink-0" data-testid="new-reply-badge">
                          New reply
                        </span>
                      )}
                    </span>
                    <span className="text-sm lg:text-[11px] text-ui-muted shrink-0">
                      {new Date(comment.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </span>

                  {/* Anchor badge */}
                  {comment.anchor && (
                    <span className="block mb-2">
                      {comment.anchor.type === 'timecode' && (
                        <span className="inline-flex items-center gap-1 text-sm lg:text-[11px] font-mono px-2 py-0.5 rounded status-chip status-waiting">
                          <Clock className="w-3 h-3" aria-hidden="true" />
                          {formatTimecode(comment.anchor.timecode)}
                        </span>
                      )}
                      {comment.anchor.type === 'point' && comment.anchor.coordinates && (
                        <span className="inline-flex items-center gap-1 text-sm lg:text-[11px] font-mono px-2 py-0.5 rounded status-chip status-in-progress">
                          <MapPin className="w-3 h-3" aria-hidden="true" />
                          Pin ({comment.anchor.coordinates.x}%, {comment.anchor.coordinates.y}%)
                        </span>
                      )}
                      {comment.anchor.type === 'text' && comment.anchor.text && (
                        <span className="block text-sm lg:text-[11px] italic text-ui-muted border-l-2 border-ui-ink pl-2 line-clamp-2 my-1">
                          &ldquo;{comment.anchor.text}&rdquo;
                        </span>
                      )}
                    </span>
                  )}

                  {revisionRequestIds?.has(comment.id) && (
                    <span className="inline-block mb-1.5 status-chip status-changes text-sm lg:text-[11px]" data-testid="revision-request-label">
                      Revision request
                    </span>
                  )}
                  <span className="block text-xs text-ui-text whitespace-pre-wrap break-words">{comment.content}</span>
                  {comment.resolved && !onResolveComment && (
                    <span className="inline-flex items-center gap-1 mt-1.5 status-chip status-approved text-sm lg:text-[11px]">
                      <Check className="w-3 h-3" aria-hidden="true" /> Resolved
                    </span>
                  )}
                </button>

                {replies.length > 0 && (
                  <ul className="mx-3 mb-2 pl-3 border-l-2 border-ui-line space-y-2" aria-label="Replies">
                    {replies.map((r) => (
                      <li key={r.id} data-testid="review-reply" className="text-sm lg:text-xs">
                        <span className="flex items-center gap-1.5">
                          <span className="font-semibold text-ui-ink">
                            {typeof r.author === 'string' ? r.author : r.author?.name || 'Reviewer'}
                          </span>
                          {roleLabel(r) && <span className="text-sm lg:text-[11px] text-ui-muted">{roleLabel(r)}</span>}
                          <span className="text-sm lg:text-[11px] text-ui-muted ml-auto">
                            {new Date(r.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </span>
                        <span className="block text-ui-text whitespace-pre-wrap break-words">{r.content}</span>
                      </li>
                    ))}
                  </ul>
                )}

                {onReplyComment && (
                  <form
                    className="mx-3 mb-3 flex items-end gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      sendReply(comment.id);
                    }}
                  >
                    <label htmlFor={`reply-${comment.id}`} className="sr-only">
                      Reply to comment {idx + 1}
                    </label>
                    <textarea
                      id={`reply-${comment.id}`}
                      rows={1}
                      value={replyDrafts[comment.id] || ''}
                      onChange={(e) => setReplyDrafts((d) => ({ ...d, [comment.id]: e.target.value }))}
                      placeholder="Reply…"
                      className="ui-input ui-textarea w-full min-h-[44px] text-xs"
                    />
                    <button
                      type="submit"
                      disabled={!(replyDrafts[comment.id] || '').trim() || sendingReply === comment.id}
                      className="ui-btn ui-btn-secondary h-11 shrink-0"
                    >
                      {sendingReply === comment.id ? 'Sending…' : 'Reply'}
                    </button>
                  </form>
                )}

                {onResolveComment && (
                  <div className="mx-3 pt-1 pb-1 border-t border-ui-line flex justify-end">
                    <button
                      type="button"
                      aria-pressed={Boolean(comment.resolved)}
                      onClick={(e) => {
                        e.stopPropagation();
                        onResolveComment(comment.id, !comment.resolved);
                      }}
                      className={`text-[13px] font-medium flex items-center gap-1 min-h-[44px] px-3 rounded-full ${
                        comment.resolved ? 'status-chip status-approved' : 'text-ui-muted hover:text-ui-ink'
                      }`}
                    >
                      <Check className="w-3 h-3" aria-hidden="true" />
                      {comment.resolved ? 'Resolved' : 'Mark as resolved'}
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {canComment && (
        <form onSubmit={handleAddComment} className="space-y-2">
          <textarea
            id={inputId}
            value={generalCommentText}
            onChange={(e) => setGeneralCommentText(e.target.value)}
            placeholder="Add a comment"
            aria-label="Comment on this deliverable"
            rows={2}
            className="ui-input ui-textarea w-full text-base lg:text-sm"
          />
          <div className="flex justify-end">
            <button type="submit" disabled={!generalCommentText.trim()} className="ui-btn ui-btn-secondary h-11">
              Post Comment
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
