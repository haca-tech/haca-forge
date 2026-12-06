import mongoose from 'mongoose';
import {
  CALENDAR_KEYS,
  HELP_TOPIC_LABELS,
  PAUSE_REASON_LABELS,
  normalizeRole,
  stepReviewState,
  stepStatusLabel,
} from '@mmp/shared';
import { WorkItem } from '../workItems/model.js';
import { Submission, Rating } from '../submissions/model.js';
import { RevisionFlag, FeedbackEntry } from '../feedback/model.js';
import { ActivityEvent } from '../activity/model.js';
import { PauseRequest } from '../workItems/pauseRequest.model.js';
import { HelpRequest } from '../workItems/helpRequest.model.js';
import { calendarOf, canDecideOn } from '../workItems/deciders.js';
import { outputItems } from '../workItems/handoff.js';
import * as access from '../../lib/accessResolver.js';
import { hasPermission, isOwnScope, isReadOnly } from '../../lib/roleAccess.js';

/**
 * Review Hub helpers kept after H4 removed the old inbox and request list: one step's review
 * timeline (the hub's ▸ timeline and Review Studio's owner view), the revisions label, and the
 * calendars where a user approves plans (used by the hub v2 and the dashboard). Read-only.
 */

const idOf = (v) => (v?._id || v || '').toString();
const userIdOf = (u) => idOf(u?._id || u?.userId || u?.id);

/** "1 revision" / "2 revisions". */
export const revisionsLabel = (n) => `${n || 0} ${n === 1 ? 'revision' : 'revisions'}`;

function notFound() {
  const e = new Error('Work item not found');
  e.statusCode = 404;
  e.code = 'NOT_FOUND';
  return e;
}

/**
 * One step's review story, oldest first, from the real records. Review text (messages,
 * notes, ratings, root causes) follows the Phase 3 rule: the owner and leadership only.
 * Workers see only their own steps here.
 */
export async function stepTimeline(workItemId, user) {
  if (!mongoose.isValidObjectId(workItemId)) throw notFound();
  const step = await WorkItem.findById(workItemId).select('+delayReasons').populate('ownerId', 'name').lean();
  if (!step) throw notFound();
  const role = normalizeRole(user?.role);
  const me = userIdOf(user);
  const isOwner = idOf(step.ownerId) === me;
  if (isOwnScope(user) && !isOwner) throw notFound();
  const privateOk = isOwner || hasPermission(user, 'review.read_all');

  const versions = await Submission.find({ workItemId: step._id, version: { $gt: 0 } })
    .sort({ version: 1 })
    .populate('submittedById', 'name')
    .populate('reviewedById', 'name')
    .lean();
  const latest = versions.at(-1) || null;
  const versionIds = versions.map((v) => v._id);
  const [ratings, revisionEvents, statusEvents, pauses, flag, entries, helps] = await Promise.all([
    Rating.find({ submissionId: { $in: versionIds } }).populate('raterId', 'name').lean(),
    ActivityEvent.find({ entityId: { $in: [...versionIds, ...versionIds.map(String)] }, action: 'submission.revision_requested' }).populate('actorId', 'name').lean(),
    ActivityEvent.find({ entityId: { $in: [step._id, String(step._id)] }, action: 'work_item.status_changed' }).populate('actorId', 'name').sort({ timestamp: 1 }).lean(),
    PauseRequest.find({ workItemId: step._id }).populate('ownerId', 'name').populate('decidedById', 'name').populate('resumedById', 'name').lean(),
    RevisionFlag.findOne({ workItemId: step._id }).populate('classifiedBy', 'name').lean(),
    FeedbackEntry.find({ workItemId: step._id }).populate('fromPersonId', 'name').sort({ createdAt: 1 }).lean(),
    HelpRequest.find({ workItemId: step._id }).populate('askerId', 'name').populate('helperId', 'name').populate('resolvedById', 'name').lean(),
  ]);

  const events = [];
  const add = (e) => e.at && events.push(e);
  const text = (v) => (privateOk ? v || '' : '');

  for (const v of versions) {
    const links = outputItems(v).map((i) => ({ url: i.url, kind: i.kind }));
    // noLink: a link version sent with no link (Shoot, Edit, Design verified in person).
    add({ kind: 'submitted', at: v.submittedAt, by: v.submittedById?.name || '', version: v.version, links, noLink: v.kind === 'link' && links.length === 0, note: text(v.notes) });
    if (v.status === 'changes_requested' && v.reviewedAt) {
      const ev = revisionEvents.find((e) => idOf(e.entityId) === String(v._id));
      // Shoot clip review and transitions leave the message on the status event instead.
      const st = !ev?.metadata?.comment
        ? statusEvents.filter((e) => e.toStatus === 'Feedback' && new Date(e.timestamp) >= new Date(v.submittedAt || 0)).at(0)
        : null;
      add({
        kind: 'changes_requested',
        at: v.reviewedAt,
        by: v.reviewedById?.name || ev?.actorId?.name || st?.actorId?.name || '',
        version: v.version,
        message: text(ev?.metadata?.comment || st?.metadata?.comment),
        rootCause: privateOk ? ev?.metadata?.rootCause || null : null,
      });
    }
    if (v.status === 'approved' && v.reviewedAt) {
      const r = ratings.find((x) => idOf(x.submissionId) === String(v._id));
      add({
        kind: 'approved',
        at: v.reviewedAt,
        by: v.reviewedById?.name || r?.raterId?.name || '',
        version: v.version,
        rating: privateOk && r ? r.score : null,
        message: text(r?.feedback),
      });
    }
  }

  // Rework starts: a round that follows a change request starts when the owner clicks Start rework.
  const rounds = Array.isArray(step.rounds) ? step.rounds : [];
  rounds.forEach((r, i) => {
    if (i > 0 && rounds[i - 1]?.decision === 'changes_requested' && r?.startedAt) {
      add({ kind: 'rework_started', at: r.startedAt, by: step.ownerId?.name || '', round: i + 1 });
    }
  });

  for (const e of statusEvents) {
    if (['Approved', 'Published'].includes(e.fromStatus) && ['Feedback', 'In Progress'].includes(e.toStatus)) {
      add({ kind: 'reopened', at: e.timestamp, by: e.actorId?.name || '', message: text(e.metadata?.comment) });
    }
  }

  for (const p of pauses) {
    const reason = `${PAUSE_REASON_LABELS[p.reason] || p.reason}`;
    add({ kind: 'pause_requested', at: p.requestedAt, by: p.ownerId?.name || '', reason, note: text(p.note), pauseUntil: p.pauseUntil || null });
    if (p.status === 'cancelled') add({ kind: 'pause_cancelled', at: p.cancelledAt, by: p.ownerId?.name || '', cancelReason: p.cancelReason || '' });
    if (p.decidedAt) add({ kind: p.status === 'rejected' ? 'pause_rejected' : 'pause_approved', at: p.decidedAt, by: p.decidedById?.name || '', message: text(p.decisionMessage) });
    if (p.resumedAt) add({ kind: 'pause_resumed', at: p.resumedAt, by: p.resumedById?.name || '' });
  }

  // Help requests: asked and resolved (the message follows the review-text rule).
  for (const h of helps) {
    add({ kind: 'help_requested', at: h.createdAt, by: h.askerId?.name || '', to: h.helperId?.name || '', topic: HELP_TOPIC_LABELS[h.topic] || h.topic, message: text(h.message), open: h.status === 'open' });
    if (h.resolvedAt) add({ kind: 'help_resolved', at: h.resolvedAt, by: h.resolvedById?.name || '', topic: HELP_TOPIC_LABELS[h.topic] || h.topic });
  }

  if (flag) {
    add({ kind: 'flagged', at: flag.flaggedAt, by: '', revisions: flag.revisionsCount });
    if (flag.classifiedAt) add({ kind: 'classified', at: flag.classifiedAt, by: flag.classifiedBy?.name || '', rootCause: privateOk ? flag.rootCause : null });
  }

  for (const fe of entries) {
    add({ kind: 'earlier_note', at: fe.createdAt, by: fe.fromPersonId?.name || '', round: fe.round, isResponse: Boolean(fe.isResponse), message: text(fe.text) });
  }

  // Oldest first; at the same moment, a submission comes before its decision.
  const ORDER = ['submitted', 'rework_started', 'pause_requested', 'pause_approved', 'pause_rejected', 'pause_cancelled', 'pause_resumed', 'help_requested', 'help_resolved', 'changes_requested', 'approved', 'flagged', 'classified', 'reopened', 'earlier_note'];
  events.sort((a, b) => new Date(a.at) - new Date(b.at) || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));

  const state = stepReviewState(step.status, latest?.status, step.revisions || 0);
  const cal = calendarOf(step);
  let mainAction = { kind: 'open_work_detail', href: `/work/${step._id}` };
  const readOnly = isReadOnly(user);
  if (!readOnly) {
    if (state === 'awaiting_review' && latest?.status === 'submitted' && (await canDecideOn(user, cal, { ownerId: step.ownerId }))) {
      mainAction = { kind: 'open_review_studio', href: `/feedback/review-studio?submissionId=${latest._id}` };
    } else if (flag && flag.isFlagged && !flag.rootCause && (await canDecideOn(user, cal, { permission: 'revision.classify', ownerId: step.ownerId }))) {
      mainAction = { kind: 'classify', flagId: String(flag._id) };
    } else if (isOwner && state === 'changes_requested') {
      mainAction = { kind: 'start_rework' };
    } else if (isOwner && state === 'rework_in_progress') {
      mainAction = { kind: 'resubmit' };
    }
  }

  return {
    step: {
      _id: String(step._id),
      title: step.title,
      stageKey: step.stageKey,
      type: step.workType,
      calendar: cal,
      owner: { _id: idOf(step.ownerId), name: step.ownerId?.name || '' },
      status: step.status,
      reviewState: state,
      statusLabel: stepStatusLabel({ status: step.status, latestSubmissionStatus: latest?.status, revisions: step.revisions, isLocked: step.isLocked, isSkipped: step.isSkipped }),
      version: latest?.version || null,
      dueDate: step.deadline || step.dueDate || null,
      revisions: step.revisions || 0,
      revisionsLabel: revisionsLabel(step.revisions || 0),
      publishedUrl: step.publishedUrl || '',
      openHelpCount: helps.filter((h) => h.status === 'open').length,
      // The latest delay reason (late submission or post), shown read-only.
      delayReason: (step.delayReasons || []).at(-1) || null,
    },
    mainAction,
    events,
  };
}

/** The calendars where this user approves plans (calendar.approve via the resolver, admin fallback included). */
export async function planApproverCalendars(user) {
  const out = [];
  for (const calendar of CALENDAR_KEYS) if (await access.can(user, 'calendar.approve', { calendar })) out.push(calendar);
  return out;
}
