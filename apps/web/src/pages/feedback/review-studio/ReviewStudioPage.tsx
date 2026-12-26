import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { apiFetch } from '../../../lib/api';
import { useAuth } from '../../../context/AuthContext';
import { useSocket } from '../../../hooks/useSocket';
import { ChevronLeft, ChevronRight, ArrowLeft, CheckCircle, Share2 } from 'lucide-react';

import { DocumentViewer, DocumentCommentAnchor } from './DocumentViewer';
import { VideoPlayerViewer } from './VideoPlayerViewer';
import { ImageViewer, ImageCommentAnchor, ReviewComment } from './ImageViewer';
import { NO_LINK_SUBMITTED_TEXT, isNoLinkVersion } from '../../../lib/stepLinks';
import { ReviewComments } from './ReviewComments';
import { OwnerReviewBar, OwnerReviewHeader, revisionRequestComments, useOwnerTimeline } from './OwnerReview';
import { ReviewPanel, type RootCause } from './ReviewPanel';
import { LinkCard, ProjectCard, ReviewCard, ReviewHeader, SubmissionCard, TimingLine, WorkflowCard } from './ReviewSections';
import { daysBetween, idOf, queueLine, reviewerLine, timingLine, useIsDesktop, workflowSteps } from './reviewModel';
import { ShootReviewView } from '../../work/workspaces/ShootReviewView';
import { ShareToChatModal } from '../../chat/ShareToChatModal';
import { isAppUploadPath } from '@mmp/shared';
import { assetKind, type AssetItem } from '../../../components/AssetLinks';
import { toast } from '../../../lib/uiFeedback';
import { roleAccess, useAccess } from '../../../lib/access';

import { DataLoader } from '../../../components/DataLoader';
interface ReviewQueueItem {
  id: string;
  versionNumber: number;
  submittedAt: string;
  waitingDays: number;
  fileUrl?: string;
  contentUrl?: string;
  thumbnailUrl?: string;
  textContent?: string;
  metadata?: Record<string, any>;
  notes?: string;
  workItemId?: {
    id: string;
    title: string;
    stageKey?: string;
    step?: string;
    ownerId?: {
      id: string;
      name: string;
      role?: string;
    };
  };
  contentPieceId?: {
    id: string;
    title: string;
    brief?: {
      title?: string;
      description?: string;
      channel?: string;
      targetAudience?: string;
      hookIdea?: string;
      tone?: string;
      references?: string[];
    };
  };
}


/** Every output URL on a submission: files first, then fileUrl and linkUrl, without duplicates. */
function submissionUrls(sub: any): string[] {
  const urls: string[] = [];
  const add = (u: unknown) => {
    if (typeof u === 'string' && u.trim() && !urls.includes(u.trim())) urls.push(u.trim());
  };
  for (const f of Array.isArray(sub?.files) ? sub.files : []) add(typeof f === 'string' ? f : f?.url);
  add(sub?.fileUrl);
  add(sub?.linkUrl);
  return urls;
}
/** Files uploaded here: these can be previewed and pinned. */
const uploadUrls = (sub: any) => submissionUrls(sub).filter((u) => isAppUploadPath(u));
/** Drive links (and older external links): opened in a new tab. */
const externalLinks = (sub: any): AssetItem[] =>
  submissionUrls(sub)
    .filter((u) => !isAppUploadPath(u) && /^https?:\/\//i.test(u))
    .map((u) => ({ url: u, kind: assetKind(u) }));
const hasDocumentText = (sub: any) =>
  Boolean(
    (typeof sub?.textContent === 'string' && sub.textContent.trim()) ||
      (typeof sub?.document?.htmlSnapshot === 'string' && sub.document.htmlSnapshot.replace(/<[^>]+>/g, '').trim())
  );

export const ReviewStudioPage: React.FC = () => {
  const { user } = useAuth();
  const access = useAccess();
  const { on } = useSocket();
  const navigate = useNavigate();
  const { id: pathWorkItemId } = useParams<{ id: string }>();
  const [searchParams] = useSearchParams();
  // H4: notices open a step here with ?workItemId= (the route form /feedback/review/:id still works).
  const queryWorkItemId = searchParams.get('workItemId') || '';
  const routeWorkItemId = pathWorkItemId || queryWorkItemId || undefined;

  // Review Queue state
  const [queue, setQueue] = useState<ReviewQueueItem[]>([]);
  const [queueIndex, setQueueIndex] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  // Shown when a decision was refused because the version is stale or already decided.
  const [staleNotice, setStaleNotice] = useState<string | null>(null);
  // Remounts the decision controls after a refresh, so a rating or note never carries over.
  const [decisionResetKey, setDecisionResetKey] = useState(0);

  // Active submission details
  const [activeSubmission, setActiveSubmission] = useState<any | null>(null);
  // Every step of the piece (GET /api/content-pieces/:id), for the Workflow card.
  const [pieceSteps, setPieceSteps] = useState<any[]>([]);
  const [versionList, setVersionList] = useState<any[]>([]);
  const [comments, setComments] = useState<ReviewComment[]>([]);
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null);

  // The viewer is chosen from the submission (no switcher).
  const [viewerType, setViewerType] = useState<'document' | 'video' | 'image' | 'link'>('document');
  const isDesktop = useIsDesktop();
  const [isDiffMode, setIsDiffMode] = useState<boolean>(false);
  const [diffBaseText, setDiffBaseText] = useState<string>('');
  const [isSubmittingDecision, setIsSubmittingDecision] = useState<boolean>(false);
  const [showShareModal, setShowShareModal] = useState<boolean>(false);

  // Load Review Queue
  const fetchReviewQueue = useCallback(async () => {
    try {
      setLoading(true);
      setErrorMsg(null);
      if (access.isOwnScope) {
        // "My review": the step owner opens their own step; the review queue is the reviewers'.
        if (routeWorkItemId) fetchSubmissionByWorkItem(routeWorkItemId);
        else {
          setErrorMsg('Open "View review" from My Work or Work Detail.');
          setLoading(false);
        }
        return;
      }
      const res = await apiFetch<any>('/api/submissions/review-queue');
      const items: ReviewQueueItem[] = Array.isArray(res) ? res : (res?.data || []);
      setQueue(items);

      if (items.length > 0) {
        // If a specific workItemId was passed in route or query param
        const querySubmissionId = searchParams.get('submissionId');
        let initialIndex = 0;

        if (querySubmissionId) {
          const foundIdx = items.findIndex((i) => (i.id || (i as any)._id) === querySubmissionId);
          if (foundIdx !== -1) initialIndex = foundIdx;
        } else if (routeWorkItemId) {
          const foundIdx = items.findIndex((i) => {
            const wId =
              i.workItemId?.id ||
              (i.workItemId as any)?._id ||
              (typeof i.workItemId === 'string' ? i.workItemId : '');
            return wId === routeWorkItemId;
          });
          if (foundIdx !== -1) initialIndex = foundIdx;
          else if (queryWorkItemId) {
            // A notice for a step that is no longer waiting: show that step's latest version.
            fetchSubmissionByWorkItem(queryWorkItemId);
            return;
          }
        }

        setQueueIndex(initialIndex);
        const subId = items[initialIndex].id || (items[initialIndex] as any)._id;
        loadSubmissionDetails(subId);
      } else if (routeWorkItemId) {
        // Fallback: If not in review-queue (e.g. already approved or draft), fetch directly by workItemId
        fetchSubmissionByWorkItem(routeWorkItemId);
      } else {
        setActiveSubmission(null);
        setLoading(false);
      }
    } catch (err: any) {
      console.error('Error fetching review queue:', err);
      setErrorMsg(err?.message || 'Failed to load review queue');
      setLoading(false);
    }
  }, [routeWorkItemId, queryWorkItemId, searchParams, user?.role]);

  useEffect(() => {
    fetchReviewQueue();
  }, [fetchReviewQueue]);

  // Fetch submission directly by workItemId fallback
  const fetchSubmissionByWorkItem = async (workItemId: string) => {
    try {
      setLoading(true);
      const rawSubs = await apiFetch<any>(`/api/submissions?workItemId=${workItemId}`);
      const subs = Array.isArray(rawSubs) ? rawSubs : (rawSubs?.data || []);
      if (subs && subs.length > 0) {
        // latest submission
        const latest = subs[0];
        setActiveSubmission(latest);
        loadSubmissionDetails(latest.id || latest._id);
      } else {
        setErrorMsg('No submissions found for this work item.');
        setLoading(false);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to load submission');
      setLoading(false);
    }
  };

  // Load complete details for a single submission
  const loadSubmissionDetails = async (submissionId: string) => {
    try {
      setLoading(true);
      const rawSub = await apiFetch<any>(`/api/submissions/${submissionId}`);
      const sub = rawSub?.data || rawSub;
      setActiveSubmission(sub);

      // Comments
      let rawComments = sub.comments || [];
      const workId = sub.workItemId?._id || sub.workItemId?.id || sub.workItemId;

      if (!rawComments.length && workId) {
        try {
          const fetchedWorkComments = await apiFetch<any>(`/api/work-items/${workId}/comments`);
          const commentsData = Array.isArray(fetchedWorkComments)
            ? fetchedWorkComments
            : (fetchedWorkComments?.data || []);
          if (Array.isArray(commentsData) && commentsData.length > 0) {
            rawComments = commentsData;
          }
        } catch {
          // Fallback to submission comments
          try {
            const fetchedSubComments = await apiFetch<any>(`/api/submissions/${submissionId}/comments`);
            const subCommentsData = Array.isArray(fetchedSubComments)
              ? fetchedSubComments
              : (fetchedSubComments?.data || []);
            if (Array.isArray(subCommentsData) && subCommentsData.length > 0) {
              rawComments = subCommentsData;
            }
          } catch {
            // ignore
          }
        }
      }

      setComments(
        rawComments.map((c: any) => ({
          id: c._id || c.id,
          author: {
            id: c.authorId?._id || c.authorId?.id || c.authorId || 'anon',
            name: c.authorId?.name || (typeof c.authorName === 'string' ? c.authorName : 'Reviewer'),
            avatar: c.authorId?.avatar,
            role: c.authorId?.role || c.authorRole,
          },
          content: c.content || c.text || '',
          parentId: c.parentId ? String(c.parentId?._id || c.parentId) : null,
          kind: c.kind || null,
          createdAt: c.createdAt,
          anchor: {
            ...c.anchor,
            timecode: c.anchor?.timecode ?? c.anchor?.seconds,
          },
          resolved: !!c.resolved,
        }))
      );

      // Fetch all versions for this work item
      if (workId) {
        const rawVersions = await apiFetch<any>(`/api/submissions?workItemId=${workId}`);
        const allVersions = Array.isArray(rawVersions) ? rawVersions : (rawVersions?.data || []);
        const formattedVersions = (allVersions || []).map((v: any) => ({
          id: v._id || v.id,
          versionNumber: v.versionNumber || v.version || 1,
          submittedAt: v.submittedAt,
          status: v.status,
          submittedBy: v.submittedBy,
        }));
        setVersionList(formattedVersions);

        // If there's an earlier version, grab its text for diffing
        if (formattedVersions.length > 1) {
          const currentVersion = sub.versionNumber || sub.version || 1;
          const prevVer = formattedVersions.find((v: any) => v.versionNumber === currentVersion - 1);
          if (prevVer) {
            const prevSub = await apiFetch<any>(`/api/submissions/${prevVer.id}`);
            if (prevSub?.textContent) {
              setDiffBaseText(prevSub.textContent);
            }
          }
        }

        // Fetch earlier outputs from the parent content piece
        const contentPieceId = sub.contentPieceId?._id || sub.contentPieceId?.id || sub.contentPieceId;
        setPieceSteps([]);
        if (contentPieceId) {
          try {
            const piece = await apiFetch<any>(`/api/content-pieces/${contentPieceId}`);
            // Every step with its owner, status, dates and (finished) approved output.
            setPieceSteps(Array.isArray(piece?.workItems) ? piece.workItems : []);
          } catch {
            // non-critical
          }
        }
      }

      // Automatically determine the optimal viewer type
      detectViewerType(sub);
      setLoading(false);
    } catch (err: any) {
      console.error('Error loading submission details:', err);
      setErrorMsg(err?.message || 'Failed to load submission');
      setLoading(false);
    }
  };

  const detectViewerType = (sub: any) => {
    const firstFile = Array.isArray(sub.files) && sub.files.length > 0 ? sub.files[0] : null;
    const uploads = uploadUrls(sub);
    // A submission with only Drive / external links (no document text, nothing uploaded)
    // opens in the link viewer. With document text, the document stays in view and the
    // links are listed beside it.
    if (uploads.length === 0 && !hasDocumentText(sub) && externalLinks(sub).length > 0) {
      setViewerType('link');
      return;
    }
    const url = (uploads[0] || '').toLowerCase();
    const mediaType = (
      sub.metadata?.mediaType ||
      sub.metadata?.fileType ||
      sub.deliverableType ||
      sub.kind ||
      firstFile?.mimeType ||
      ''
    ).toLowerCase();

    if (
      url.endsWith('.mp4') ||
      url.endsWith('.mov') ||
      url.endsWith('.webm') ||
      mediaType.includes('video')
    ) {
      setViewerType('video');
    } else if (
      url.endsWith('.png') ||
      url.endsWith('.jpg') ||
      url.endsWith('.jpeg') ||
      url.endsWith('.webp') ||
      url.endsWith('.gif') ||
      mediaType.includes('image') ||
      (sub.metadata?.carouselSlides && sub.metadata.carouselSlides.length > 0)
    ) {
      setViewerType('image');
    } else if (sub.contentUrl && (sub.contentUrl.startsWith('http://') || sub.contentUrl.startsWith('https://')) && !sub.textContent) {
      setViewerType('link');
    } else {
      setViewerType('document');
    }
  };

  // Auto-advance to next item
  const handleNextItem = useCallback(() => {
    if (queue.length === 0) return;
    const nextIdx = (queueIndex + 1) % queue.length;
    setQueueIndex(nextIdx);
    loadSubmissionDetails(queue[nextIdx].id);
  }, [queue, queueIndex]);

  const handlePrevItem = useCallback(() => {
    if (queue.length === 0) return;
    const prevIdx = (queueIndex - 1 + queue.length) % queue.length;
    setQueueIndex(prevIdx);
    loadSubmissionDetails(queue[prevIdx].id);
  }, [queue, queueIndex]);

  // Real-time live comments via socket
  useEffect(() => {
    const cleanup = on('comment:new', (incoming: any) => {
      const incomingWorkId = String(incoming.workItemId?._id || incoming.workItemId || '');
      const incomingSubId = String(incoming.submissionId?._id || incoming.submissionId || '');
      const currentWorkId = String(
        activeSubmission?.workItemId?._id ||
          activeSubmission?.workItemId?.id ||
          activeSubmission?.workItemId ||
          ''
      );
      const currentSubId = String(activeSubmission?._id || activeSubmission?.id || '');

      if (
        (incomingWorkId && currentWorkId && incomingWorkId === currentWorkId) ||
        (incomingSubId && currentSubId && incomingSubId === currentSubId)
      ) {
        setComments((prev) => {
          const commentId = incoming._id || incoming.id;
          if (prev.some((c) => c.id === commentId)) return prev;

          const formattedComment: ReviewComment = {
            id: commentId,
            author: {
              id: incoming.authorId?._id || incoming.authorId?.id || incoming.authorId || 'anon',
              name:
                incoming.authorId?.name ||
                (typeof incoming.authorName === 'string' ? incoming.authorName : 'Reviewer'),
              avatar: incoming.authorId?.avatar,
              role: incoming.authorId?.role || incoming.authorRole,
            },
            content: incoming.content || incoming.text || '',
            parentId: incoming.parentId ? String(incoming.parentId?._id || incoming.parentId) : null,
            kind: incoming.kind || null,
            createdAt: incoming.createdAt || new Date().toISOString(),
            anchor: {
              ...incoming.anchor,
              timecode: incoming.anchor?.timecode ?? incoming.anchor?.seconds,
            },
            resolved: !!incoming.resolved,
          };
          return [...prev, formattedComment];
        });
      }
    });

    return cleanup;
  }, [on, activeSubmission]);

  // Comment Actions
  const handleAddTextComment = async (anchor: DocumentCommentAnchor, text: string) => {
    if (!activeSubmission) return;
    try {
      const res = await apiFetch<any>(`/api/submissions/${activeSubmission._id || activeSubmission.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({
          text,
          content: text,
          anchor: {
            type: 'text',
            range: {
              text: anchor.text,
            },
          },
        }),
      });
      const created = res?.data || res;
      // Append to comments
      const newComment: ReviewComment = {
        id: created._id || created.id,
        author: {
          id: user?.id || 'me',
          name: user?.name || 'Reviewer',
          role: user?.role,
        },
        content: text,
        createdAt: new Date().toISOString(),
        anchor: {
          type: 'text',
          text: anchor.text,
        },
      };
      setComments((prev) => [...prev, newComment]);
      setActiveCommentId(newComment.id);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to add comment');
    }
  };

  const handleAddVideoComment = async (timecode: number, text: string) => {
    if (!activeSubmission) return;
    try {
      const res = await apiFetch<any>(`/api/submissions/${activeSubmission._id || activeSubmission.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({
          text,
          content: text,
          anchor: {
            type: 'time',
            seconds: timecode,
            timecode,
          },
        }),
      });
      const created = res?.data || res;
      const newComment: ReviewComment = {
        id: created._id || created.id,
        author: {
          id: user?.id || 'me',
          name: user?.name || 'Reviewer',
          role: user?.role,
        },
        content: text,
        createdAt: new Date().toISOString(),
        anchor: {
          type: 'timecode',
          timecode,
        },
      };
      setComments((prev) => [...prev, newComment]);
      setActiveCommentId(newComment.id);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to add video comment');
    }
  };

  const handleAddPointComment = async (coords: ImageCommentAnchor, text: string) => {
    if (!activeSubmission) return;
    try {
      const res = await apiFetch<any>(`/api/submissions/${activeSubmission._id || activeSubmission.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({
          text,
          content: text,
          anchor: {
            type: 'point',
            x: coords.x,
            y: coords.y,
          },
        }),
      });
      const created = res?.data || res;
      const newComment: ReviewComment = {
        id: created._id || created.id,
        author: {
          id: user?.id || 'me',
          name: user?.name || 'Reviewer',
          role: user?.role,
        },
        content: text,
        createdAt: new Date().toISOString(),
        anchor: {
          type: 'point',
          coordinates: coords,
        },
      };
      setComments((prev) => [...prev, newComment]);
      setActiveCommentId(newComment.id);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to add point comment');
    }
  };

  const handleAddGeneralComment = async (text: string) => {
    if (!activeSubmission) return;
    try {
      const res = await apiFetch<any>(`/api/submissions/${activeSubmission._id || activeSubmission.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ text, content: text }),
      });
      const created = res?.data || res;
      const newComment: ReviewComment = {
        id: created._id || created.id,
        author: {
          id: user?.id || 'me',
          name: user?.name || 'Reviewer',
          role: user?.role,
        },
        content: text,
        createdAt: new Date().toISOString(),
      };
      setComments((prev) => [...prev, newComment]);
      setActiveCommentId(newComment.id);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to add general comment');
    }
  };

  // A threaded reply (text only): the step owner and the reviewers.
  const handleReplyComment = async (parentId: string, text: string) => {
    if (!activeSubmission) return;
    try {
      const res = await apiFetch<any>(`/api/submissions/${activeSubmission._id || activeSubmission.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ text, content: text, parentId }),
      });
      const created = res?.data || res;
      setComments((prev) =>
        prev.some((c) => c.id === (created._id || created.id))
          ? prev
          : [
              ...prev,
              {
                id: created._id || created.id,
                author: { id: user?.id || (user as any)?._id || 'me', name: user?.name || 'Me', role: user?.role },
                content: text,
                parentId: String(created.parentId || parentId),
                createdAt: created.createdAt || new Date().toISOString(),
              },
            ]
      );
    } catch (err: any) {
      toast.error(err?.message || 'Failed to send the reply');
    }
  };

  const handleResolveComment = async (commentId: string, resolved: boolean) => {
    if (!activeSubmission) return;
    try {
      await apiFetch(
        `/api/submissions/comments/${commentId}/resolve`,
        {
          method: 'POST',
          body: JSON.stringify({ resolved }),
        }
      );
      setComments((prev) =>
        prev.map((c) => (c.id === commentId ? { ...c, resolved } : c))
      );
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update comment status');
    }
  };

  // Decision Handlers
  const handleApprove = async (data: {
    rating: number;
    feedback?: string;
    tags?: string[];
    shareToTeamChat?: boolean;
  }) => {
    if (!activeSubmission) return;
    try {
      setIsSubmittingDecision(true);
      await apiFetch(`/api/submissions/${activeSubmission._id || activeSubmission.id}/approve`, {
        method: 'POST',
        body: JSON.stringify({
          score: data.rating,
          feedback: data.feedback || '',
          tags: data.tags || [],
          alsoShareToTeamChat: !!data.shareToTeamChat,
        }),
      });

      // Remove from current queue and advance
      const subId = activeSubmission._id || activeSubmission.id;
      const remaining = queue.filter((item) => (item.id || (item as any)._id) !== subId);
      setQueue(remaining);

      if (remaining.length > 0) {
        const nextIndex = queueIndex >= remaining.length ? 0 : queueIndex;
        setQueueIndex(nextIndex);
        const nextSubId = remaining[nextIndex].id || (remaining[nextIndex] as any)._id;
        await loadSubmissionDetails(nextSubId);
      } else {
        setActiveSubmission(null);
      }
    } catch (err: any) {
      if (err?.statusCode === 409) await handleStaleDecision(err.message);
      else toast.error(err?.message || 'Approval failed');
    } finally {
      setIsSubmittingDecision(false);
    }
  };

  /** A 409 means this version can no longer be decided: say why, and reload the queue. */
  const handleStaleDecision = (message: string) => {
    setStaleNotice(`${message} The review queue has been refreshed.`);
    setDecisionResetKey((key) => key + 1);
    return fetchReviewQueue();
  };

  const handleRequestRevision = async (data: { note: string; rootCause: RootCause }) => {
    if (!activeSubmission) return;
    try {
      setIsSubmittingDecision(true);
      await apiFetch(`/api/submissions/${activeSubmission._id || activeSubmission.id}/request-revision`, {
        method: 'POST',
        body: JSON.stringify({
          comment: data.note,
          feedback: data.note,
          rootCause: data.rootCause,
        }),
      });

      // Remove from current queue and advance
      const subId = activeSubmission._id || activeSubmission.id;
      const remaining = queue.filter((item) => (item.id || (item as any)._id) !== subId);
      setQueue(remaining);

      if (remaining.length > 0) {
        const nextIndex = queueIndex >= remaining.length ? 0 : queueIndex;
        setQueueIndex(nextIndex);
        const nextSubId = remaining[nextIndex].id || (remaining[nextIndex] as any)._id;
        await loadSubmissionDetails(nextSubId);
      } else {
        setActiveSubmission(null);
      }
    } catch (err: any) {
      if (err?.statusCode === 409) await handleStaleDecision(err.message);
      else toast.error(err?.message || 'Request revision failed');
    } finally {
      setIsSubmittingDecision(false);
    }
  };

  const currentQueueItem = queue[queueIndex];

  // Clip review is for a Shoot version that has clips (the API says so with clipReview).
  // A Shoot submitted with a link is reviewed like any other step, with the decision bar.
  const onShootStep = Boolean(
    activeSubmission && (
      activeSubmission.stageKey === 'Shoot' ||
      activeSubmission.workItemId?.stageKey === 'Shoot' ||
      activeSubmission.workItemId?.step === 'Shoot' ||
      currentQueueItem?.workItemId?.stageKey === 'Shoot' ||
      currentQueueItem?.workItemId?.step === 'Shoot'
    )
  );
  // A Shoot, Edit or Design version sent with no link: nothing to open, verified in person.
  const activeStageKey = activeSubmission?.stageKey || activeSubmission?.workItemId?.stageKey || null;
  const noLinkVersion = Boolean(activeSubmission && isNoLinkVersion(activeSubmission) && !hasDocumentText(activeSubmission));
  const isShootStage = Boolean(
    activeSubmission &&
      (typeof activeSubmission.clipReview === 'boolean'
        ? activeSubmission.clipReview
        : onShootStep && activeSubmission.kind !== 'link')
  );

  const shootStageItemId =
    activeSubmission?.workItemId?._id ||
    activeSubmission?.workItemId?.id ||
    (typeof activeSubmission?.workItemId === 'string' ? activeSubmission?.workItemId : '') ||
    (currentQueueItem?.workItemId as any)?._id ||
    currentQueueItem?.workItemId?.id ||
    (typeof currentQueueItem?.workItemId === 'string' ? currentQueueItem?.workItemId : '') ||
    routeWorkItemId ||
    '';

  // Images for image viewer
  const imageGallery = useMemo(() => {
    if (!activeSubmission) return [];
    // Only files uploaded here render as images; Drive links are listed beside the viewer.
    return uploadUrls(activeSubmission);
  }, [activeSubmission]);

  const currentUserId = (user?._id || user?.id || (user as any)?.userId)?.toString();
  const isApproved = activeSubmission?.status === 'approved';
  const ownerId = (
    activeSubmission?.submittedBy?._id ||
    activeSubmission?.submittedBy?.id ||
    activeSubmission?.submittedBy ||
    activeSubmission?.workItemId?.ownerId?._id ||
    activeSubmission?.workItemId?.ownerId?.id ||
    activeSubmission?.workItemId?.ownerId
  )?.toString();
  const isOwner = Boolean(ownerId && ownerId === currentUserId);
  // Same reviewer rule as the API: the lead of the step's calendar (Marketing Growth Manager for Ads,
  // Creative Manager otherwise) and admin decide, never on their own work (Phase 13).
  const isDecisionRole = access.can('review.decide');
  const stepCalendar = activeSubmission?.calendar || activeSubmission?.workItemId?.calendar || 'sm';
  const canDecide = access.can('review.decide', { calendar: stepCalendar }) && !isOwner;
  // Pins, new comments and resolving are the reviewers'; the owner reads everything and replies.
  const canComment = isDecisionRole && !isOwner;
  const canReply = canComment || isOwner;
  const ownerMode = isOwner && !canDecide;
  const ownerWorkItemId = String(activeSubmission?.workItemId?._id || activeSubmission?.workItemId?.id || activeSubmission?.workItemId || '') || null;
  const ownerTimeline = useOwnerTimeline(ownerWorkItemId, ownerMode);
  const reloadOwnerView = () => {
    ownerTimeline.refresh();
    if (ownerWorkItemId) fetchSubmissionByWorkItem(ownerWorkItemId);
  };
  // Viewers number and pin only the first comment of each thread.
  const threadRoots = comments.filter((c) => !c.parentId);
  // Owner view: the comments request-revision saved, labelled in the thread and linked from the bar.
  const revisionRequests = ownerMode ? revisionRequestComments(ownerTimeline.data, comments) : null;
  const revisionComments = revisionRequests?.byEvent ?? new Map<string, string>();
  const revisionRequestIds = revisionRequests?.ids ?? new Set<string>();
  const showComment = (commentId: string) => {
    setActiveCommentId(commentId);
    document.getElementById(`comment-${commentId}`)?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  };
  const canSeePins = roleAccess(String(user?.role || '')).can('review.read_all') || isOwner;
  const isPrivileged = access.can('chat.share_asset');
  const canShare = Boolean(isApproved && (isPrivileged || isOwner) && !access.isReadOnly);

  const shareAssetType: 'finalCut' | 'designImages' | 'document' =
    viewerType === 'video' ? 'finalCut' :
    viewerType === 'image' ? 'designImages' :
    'document';

  // ── Page data (display only) ──────────────────────────────────────────────────────────────
  const piece: any = activeSubmission && typeof activeSubmission.contentPieceId === 'object' ? activeSubmission.contentPieceId : null;
  const workItem: any = activeSubmission && typeof activeSubmission.workItemId === 'object' ? activeSubmission.workItemId : null;
  const steps = useMemo(() => workflowSteps(pieceSteps), [pieceSteps]);
  const currentStepId = idOf(activeSubmission?.workItemId) || shootStageItemId;
  const stepName = activeStageKey || workItem?.step || currentQueueItem?.workItemId?.step || currentQueueItem?.workItemId?.stageKey || 'Step';
  const round = Number(activeSubmission?.versionNumber || activeSubmission?.version || 1);
  const due = workItem?.deadline || workItem?.dueDate || null;
  const currentIdx = steps.findIndex((st) => st.id === currentStepId);
  const previousStep = currentIdx > 0 ? steps.slice(0, currentIdx).reverse().find((st) => !st.isSkipped) || null : null;
  const queueDays = currentQueueItem && idOf(currentQueueItem) === idOf(activeSubmission)
    ? Number(currentQueueItem.waitingDays) || 0
    : activeSubmission?.submittedAt
      ? Math.max(0, daysBetween(new Date().toISOString(), activeSubmission.submittedAt))
      : 0;
  const queueText = activeSubmission ? queueLine(queueDays) : null;
  const submitter: any = (activeSubmission?.submittedById && typeof activeSubmission.submittedById === 'object' ? activeSubmission.submittedById : null)
    || (activeSubmission?.submittedBy && typeof activeSubmission.submittedBy === 'object' ? activeSubmission.submittedBy : null)
    || workItem?.ownerId
    || null;
  const ownerName = workItem?.ownerId?.name || submitter?.name || '';
  const links = activeSubmission ? externalLinks(activeSubmission) : [];
  const timing = activeSubmission ? timingLine({ stepName, due, submittedAt: activeSubmission.submittedAt, previous: previousStep }) : '';
  const decides = Boolean(activeSubmission && !isShootStage && canDecide);
  const readOnlyView = Boolean(activeSubmission && !canDecide && !ownerMode);
  const focusComment = useCallback(() => document.getElementById('review-comment-input')?.focus(), []);

  const commentsNode = activeSubmission ? (
    <ReviewComments
      comments={comments}
      activeCommentId={activeCommentId}
      onSelectComment={setActiveCommentId}
      onResolveComment={canComment ? handleResolveComment : undefined}
      onAddGeneralComment={handleAddGeneralComment}
      onReplyComment={canReply ? handleReplyComment : undefined}
      ownerId={ownerId}
      viewerIsOwner={ownerMode}
      revisionRequestIds={ownerMode ? revisionRequestIds : undefined}
      canComment={canComment}
    />
  ) : null;

  // The work itself: the link card(s), or the existing viewer for media and documents.
  const viewer = activeSubmission ? (
    <div className="space-y-3">
      {noLinkVersion && (
        <p className="rounded-ui-card border border-ui-line bg-white px-4 py-3 text-sm font-semibold text-ui-ink" data-testid="no-link-version">
          {NO_LINK_SUBMITTED_TEXT}
        </p>
      )}
      {links.map((l) => (
        <LinkCard key={l.url} url={l.url} label={workItem?.title || stepName} />
      ))}
      {viewerType === 'document' && !noLinkVersion && hasDocumentText(activeSubmission) && (
        <div className="h-[60vh] lg:h-[520px]">
          <DocumentViewer
            title={workItem?.title || 'Deliverable Document'}
            content={activeSubmission.textContent || activeSubmission.document?.htmlSnapshot || ''}
            versionNumber={round}
            comments={threadRoots}
            activeCommentId={activeCommentId}
            onSelectComment={setActiveCommentId}
            onAddTextComment={canComment ? handleAddTextComment : undefined}
            isDiffMode={isDiffMode}
            diffBaseContent={diffBaseText}
          />
        </div>
      )}
      {viewerType === 'video' && (
        <div className="h-[60vh] lg:h-[520px]">
          <VideoPlayerViewer
            src={uploadUrls(activeSubmission)[0] || ''}
            title={workItem?.title || 'Video Deliverable'}
            comments={threadRoots}
            activeCommentId={activeCommentId}
            onSelectComment={setActiveCommentId}
            onAddVideoComment={canComment ? handleAddVideoComment : undefined}
          />
        </div>
      )}
      {viewerType === 'image' && (
        <div className="h-[60vh] lg:h-[520px]">
          <ImageViewer
            images={imageGallery}
            comments={threadRoots}
            activeCommentId={activeCommentId}
            onSelectComment={setActiveCommentId}
            onAddPointComment={canComment ? handleAddPointComment : undefined}
          />
        </div>
      )}
    </div>
  ) : null;

  const submissionCard = activeSubmission ? (
    <SubmissionCard
      round={round}
      versions={versionList}
      activeVersionId={activeSubmission._id || activeSubmission.id}
      onSelectVersion={loadSubmissionDetails}
      submitterName={submitter?.name || 'Unknown'}
      submitterRole={submitter?.jobRole || null}
      submitterAvatar={submitter?.avatarUrl || null}
      submitterId={idOf(submitter)}
      submittedAt={activeSubmission.submittedAt}
      due={due}
      stageKey={activeStageKey}
      okShotCodes={activeSubmission.okShotCodes}
      shootDoneAt={activeSubmission.shootDoneAt}
      notes={activeSubmission.notes}
      showInfoLine={canDecide}
      compare={
        viewerType === 'document' && versionList.length > 1 && hasDocumentText(activeSubmission) ? (
          <button type="button" aria-pressed={isDiffMode} onClick={() => setIsDiffMode(!isDiffMode)} className={`ui-btn h-11 ${isDiffMode ? 'ui-btn-primary' : 'ui-btn-secondary'}`}>
            Compare with previous round
          </button>
        ) : undefined
      }
    >
      {viewer}
    </SubmissionCard>
  ) : null;

  const projectCard = (collapsible: boolean) => (
    <ProjectCard
      planName={activeSubmission?.planName}
      plannedByName={activeSubmission?.plannedByName}
      postingDate={piece?.postingDate}
      programOrEvent={piece?.programOrEvent}
      brief={typeof piece?.brief === 'string' ? piece.brief : null}
      collapsible={collapsible}
    />
  );
  const workflowCard = (collapsible: boolean) => (
    <WorkflowCard steps={steps} currentId={currentStepId} postingDate={piece?.postingDate} layout={isDesktop ? 'row' : 'list'} collapsible={collapsible} />
  );

  return (
    <div className="flex flex-col h-screen w-full bg-ui-canvas text-ui-ink overflow-hidden font-sans">
      {/* Top bar: Back · Review queue · Prev / n of N / Next · time in the queue */}
      <header className="min-h-[56px] bg-ui-card/90 backdrop-blur-md border-b border-ui-line px-2 sm:px-4 py-1.5 flex items-center gap-2 z-30 flex-shrink-0">
        <button type="button" onClick={() => navigate(-1)} className="ui-icon-btn" aria-label="Back">
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        </button>
        <span className="text-sm font-semibold text-ui-ink">{isDesktop ? 'Review queue' : 'Review'}</span>
        {queue.length > 0 && (
          <div className="flex items-center gap-0.5 ml-auto lg:ml-3">
            <button type="button" onClick={handlePrevItem} className="ui-icon-btn border-transparent bg-transparent" aria-label="Previous submission">
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            <span className="text-sm text-ui-text px-1 tabular-nums" data-testid="queue-position">
              {queueIndex + 1} of {queue.length}
            </span>
            <button type="button" onClick={handleNextItem} className="ui-icon-btn border-transparent bg-transparent" aria-label="Next submission">
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}
        {queueText && isDesktop && <span className="ml-auto text-sm text-ui-muted" data-testid="queue-days">{queueText}</span>}
      </header>

      {ownerMode && activeSubmission && (
        <OwnerReviewHeader
          timeline={ownerTimeline.data}
          versions={versionList}
          activeVersionId={activeSubmission._id || activeSubmission.id}
          onSelectVersion={loadSubmissionDetails}
        />
      )}

      {staleNotice && (
        <div role="alert" className="status-tint status-waiting px-4 py-2.5 flex items-center justify-between gap-3 text-sm flex-shrink-0">
          <span>{staleNotice}</span>
          <button type="button" onClick={() => setStaleNotice(null)} className="font-semibold underline underline-offset-2 shrink-0 min-h-[44px] px-2">
            Dismiss
          </button>
        </div>
      )}

      <div className="flex-1 overflow-y-auto overflow-x-hidden">
        {loading ? (
          <div className="h-full flex items-center justify-center">
            <DataLoader label="Loading" />
          </div>
        ) : !activeSubmission ? (
          <div className="h-full flex flex-col items-center justify-center p-8 text-center">
            <div className="w-16 h-16 rounded-full status-tint status-approved flex items-center justify-center mb-4">
              <CheckCircle className="w-8 h-8" aria-hidden="true" />
            </div>
            <h3 className="text-xl font-bold text-ui-ink mb-2">{errorMsg ? 'Notice' : 'All Caught Up!'}</h3>
            <p className="text-sm text-ui-muted max-w-sm mb-6">
              {errorMsg || 'There are no submissions waiting for review in the approval queue.'}
            </p>
            <button type="button" onClick={() => navigate('/feedback')} className="ui-btn ui-btn-primary h-11">
              Back to Feedback Dashboard
            </button>
          </div>
        ) : (
          <div className={`max-w-[1440px] mx-auto px-3 sm:px-4 lg:px-6 pt-4 ${decides && !isDesktop ? 'pb-36' : 'pb-8'} space-y-4`}>
            <ReviewHeader
              title={piece?.topic || workItem?.title || currentQueueItem?.workItemId?.title || 'Review'}
              contentType={piece?.contentType}
              calendar={piece?.calendar || stepCalendar}
              stepName={stepName}
              round={round}
              queueText={isDesktop ? null : queueText}
              actions={
                canShare ? (
                  <button type="button" onClick={() => setShowShareModal(true)} data-testid="review-share-to-chat-btn" className="ui-btn ui-btn-secondary h-11 gap-1.5">
                    <Share2 className="w-4 h-4" aria-hidden="true" />
                    Share to chat
                  </button>
                ) : undefined
              }
              note={
                readOnlyView ? (
                  <span className="text-sm text-ui-muted lg:ml-2" data-testid="reviewer-line">
                    {reviewerLine(piece?.calendar || stepCalendar)}
                  </span>
                ) : null
              }
            />

            {isShootStage ? (
              <>
                {projectCard(!isDesktop)}
                {workflowCard(!isDesktop)}
                <div className="glass-card overflow-hidden h-[80vh] min-h-[560px]">
                  <ShootReviewView
                    key={`${shootStageItemId}-${decisionResetKey}`}
                    stageItemId={shootStageItemId}
                    workItemTitle={workItem?.title || currentQueueItem?.workItemId?.title || 'Shoot Footage Review'}
                    hideHeader={true}
                    onStaleDecision={handleStaleDecision}
                    readOnly={!canDecide}
                    canSeeThreads={canSeePins}
                    onFinishReview={async () => {
                      const subId = activeSubmission._id || activeSubmission.id;
                      const remaining = queue.filter((item) => (item.id || (item as any)._id) !== subId);
                      setQueue(remaining);
                      if (remaining.length > 0) {
                        const nextIndex = queueIndex >= remaining.length ? 0 : queueIndex;
                        setQueueIndex(nextIndex);
                        const nextSubId = remaining[nextIndex].id || (remaining[nextIndex] as any)._id;
                        await loadSubmissionDetails(nextSubId);
                      } else {
                        setActiveSubmission(null);
                      }
                    }}
                    onClose={() => navigate('/feedback')}
                  />
                </div>
                <TimingLine text={timing} />
              </>
            ) : isDesktop ? (
              <div className={decides ? 'grid grid-cols-[minmax(0,1fr)_400px] gap-5 items-start' : 'space-y-4'}>
                <div className="space-y-4 min-w-0">
                  {projectCard(false)}
                  {workflowCard(false)}
                  {submissionCard}
                  <TimingLine text={timing} />
                  {!decides && <ReviewCard title="Comments" testId="review-comments-card">{commentsNode}</ReviewCard>}
                </div>
                {decides && (
                  <div className="sticky top-4">
                    <ReviewPanel
                      key={`${activeSubmission._id || activeSubmission.id}-${decisionResetKey}`}
                      layout="desktop"
                      ownerName={ownerName}
                      hasComments={comments.length > 0}
                      commentCount={comments.length}
                      isSubmitting={isSubmittingDecision}
                      onApprove={handleApprove}
                      onRequestRevision={handleRequestRevision}
                      onOpenCommentComposer={focusComment}
                      onPrevItem={handlePrevItem}
                      onNextItem={handleNextItem}
                      comments={commentsNode}
                    />
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                {submissionCard}
                {projectCard(true)}
                {workflowCard(true)}
                <ReviewCard title="Comments" testId="review-comments-card">{commentsNode}</ReviewCard>
                <TimingLine text={timing} />
              </div>
            )}
          </div>
        )}
      </div>

      {ownerMode && activeSubmission && <OwnerReviewBar timeline={ownerTimeline.data} onChanged={reloadOwnerView} revisionComments={revisionComments} onShowComment={showComment} />}

      {decides && !isDesktop && activeSubmission && (
        <ReviewPanel
          key={`${activeSubmission._id || activeSubmission.id}-${decisionResetKey}`}
          layout="phone"
          ownerName={ownerName}
          hasComments={comments.length > 0}
          commentCount={comments.length}
          isSubmitting={isSubmittingDecision}
          onApprove={handleApprove}
          onRequestRevision={handleRequestRevision}
          onOpenCommentComposer={focusComment}
          onPrevItem={handlePrevItem}
          onNextItem={handleNextItem}
        />
      )}

      {showShareModal && activeSubmission && (
        <ShareToChatModal
          assetId={activeSubmission._id || activeSubmission.id || ''}
          assetType={shareAssetType}
          contentPieceId={
            (activeSubmission.contentPieceId as any)?._id ||
            (activeSubmission.contentPieceId as any)?.id ||
            activeSubmission.contentPieceId ||
            ''
          }
          contentPieceTitle={activeSubmission.contentPieceId?.title || piece?.topic || workItem?.title || 'Deliverable'}
          stageKey={workItem?.stageKey || workItem?.step || 'Review'}
          title={workItem?.title || 'Deliverable'}
          thumbnailUrl={activeSubmission.thumbnailUrl || activeSubmission.fileUrl}
          onClose={() => setShowShareModal(false)}
        />
      )}
    </div>
  );
};
