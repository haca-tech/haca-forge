/**
 * Delay reasons for late submissions (display only).
 *
 * A step submitted (or a Post step posted) after its deadline (IST days, shared isLateSubmission)
 * needs a delay reason from the person submitting: a category (DELAY_REASONS) and a note. When the
 * previous step was itself approved late, that is recorded with it (upstreamDelay, worked out here,
 * never taken from the request). On time, any delayReason sent is ignored and nothing is stored.
 *
 * Stored on the step (WorkItem.delayReasons, one entry per late version or post) with an
 * ActivityEvent "delay_reason_given". No notifications, and never used in ratings, rankings or
 * performance figures.
 */
import { DELAY_REASONS, delayReasonSchema, isLateSubmission, lateDays, upstreamDelay, arrivedLateDelay, dateKeyOf, isWorker } from '@mmp/shared';
import { WorkItem } from './model.js';
import { logActivity } from '../activity/service.js';

function fail(statusCode, code, message, details) {
  return Object.assign(new Error(message), { statusCode, code, ...(details ? { details } : {}) });
}
const idOf = (v) => String(v?._id || v || '');
const userIdOf = (u) => String(u?._id || u?.id || u?.userId || '');

/** The step before this one on its post (not skipped), with its owner's name, or null. */
export async function previousStepOf(step) {
  if (!step?.contentPieceId) return null;
  return WorkItem.findOne({
    contentPieceId: step.contentPieceId,
    stageOrder: { $lt: step.stageOrder || 0 },
    isSkipped: { $ne: true },
  })
    .sort({ stageOrder: -1 })
    .select('stageKey stageOrder deadline dueDate approvedAt ownerId')
    .populate('ownerId', 'name')
    .lean();
}

/**
 * The upstream delay of this step, worked out from stored data only:
 * - the previous step was approved after its own deadline ({ stageKey, ownerName, daysLate }); else
 * - the step reached its owner after its deadline ({ kind: 'arrived_late', daysLate }): unlocked,
 *   or created when it is the first step, on a later IST date than its deadline.
 */
export async function upstreamOf(step) {
  const previous = await previousStepOf(step);
  const fromPrevious = upstreamDelay(step, previous);
  if (fromPrevious) return fromPrevious;
  const availableAt = step.unlockedAt || (!previous ? step.createdAt : null);
  return arrivedLateDelay(step.deadline || step.dueDate, availableAt);
}

/**
 * Before a submission is saved: null when it is on time (nothing is asked or stored); otherwise
 * the checked reason to store after the save. Throws 400 DELAY_REASON_REQUIRED (missing, or the
 * note is too short) or 400 DELAY_REASON_INVALID (a category not in DELAY_REASONS).
 */
export async function checkDelayReason(step, raw, now = new Date()) {
  const deadline = step.deadline || step.dueDate;
  if (!isLateSubmission(deadline, now)) return null;
  const daysLate = lateDays(deadline, now);
  const when = `${daysLate} ${daysLate === 1 ? 'day' : 'days'} after the deadline`;
  if (!raw || typeof raw !== 'object' || !raw.category) {
    throw fail(400, 'DELAY_REASON_REQUIRED', `This is ${when}. Give a delay reason: a category and a short note.`, { daysLate });
  }
  if (!DELAY_REASONS.includes(raw.category)) {
    throw fail(400, 'DELAY_REASON_INVALID', `Choose a delay reason from the list: ${DELAY_REASONS.join(', ')}.`, { field: 'delayReason.category' });
  }
  const parsed = delayReasonSchema.safeParse(raw);
  if (!parsed.success) {
    throw fail(400, 'DELAY_REASON_REQUIRED', parsed.error.issues[0]?.message || 'Write a short note about the delay.', { field: 'delayReason.note', daysLate });
  }
  return { category: parsed.data.category, note: parsed.data.note, daysLate, upstream: await upstreamOf(step) };
}

/** After the submission was saved: the reason on the step, and the event. */
export async function recordDelayReason(stepId, reason, user, { version = null, kind = 'submission' } = {}) {
  if (!reason) return null;
  const entry = {
    version,
    kind,
    category: reason.category,
    note: reason.note,
    daysLate: reason.daysLate,
    upstream: reason.upstream || null,
    submittedById: userIdOf(user) || null,
    at: new Date(),
  };
  await WorkItem.updateOne({ _id: stepId }, { $push: { delayReasons: entry } });
  await logActivity({ entityType: 'work_item', entityId: stepId, actor: user, action: 'delay_reason_given', metadata: { ...entry } }).catch(() => {});
  return entry;
}

/** The latest reason of a step, or null. */
export const latestDelayReason = (step) => {
  const list = Array.isArray(step?.delayReasons) ? step.delayReasons : [];
  return list.length ? list[list.length - 1] : null;
};

/**
 * For the submit dialog (the step's owner or an Admin): is a submission now late, by how many IST
 * days, the upstream delay, and the last reason given (to pre-fill a resubmit).
 */
export async function delayContext(stepId, user) {
  const step = await WorkItem.findById(stepId).select('ownerId deadline dueDate contentPieceId stageOrder stageKey unlockedAt createdAt +delayReasons').lean();
  // A worker sees only the reasons on their own steps (the same 404 as everywhere else).
  if (!step || (isWorker(user?.role) && idOf(step.ownerId) !== userIdOf(user))) throw fail(404, 'NOT_FOUND', 'Not found');
  const now = new Date();
  const deadline = step.deadline || step.dueDate;
  const last = latestDelayReason(step);
  return {
    deadline: dateKeyOf(deadline),
    late: isLateSubmission(deadline, now),
    daysLate: lateDays(deadline, now),
    upstream: await upstreamOf(step),
    lastReason: last ? { category: last.category, note: last.note } : null,
  };
}

/** Workers never see another person's reasons: drop them from steps they do not own. */
export function withoutOthersDelayReasons(step, userId) {
  if (!step || typeof step !== 'object') return step;
  const owner = idOf(step.ownerId);
  if (owner && owner === String(userId || '')) return step;
  if (!('delayReasons' in step)) return step;
  const { delayReasons, ...rest } = step;
  return rest;
}
