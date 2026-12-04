// Who sees what on a work item (workers' privacy; review text).
import { WorkItem } from './model.js';
import {
  approvedOutputOf,
  canSeePrivateReview,
  canSeeStepOutput,
  getParticipation,
  isTeamMember,
  userIdOf,
} from './access.js';
import { hasPermission } from '../../lib/roleAccess.js';

/** What every participant may see of a step they do not own: pipeline status. */
const PIPELINE_FIELDS = [
  '_id', 'title', 'workType', 'stageKey', 'stageOrder', 'status', 'isLocked', 'isSkipped', 'deadline', 'dueDate',
  'priority', 'contentPieceId', 'calendar', 'departmentId', 'ownerId', 'reviewRequired', 'createdAt', 'updatedAt', 'pieceStages',
];
/** Added when that step's approved output is visible to them. */
const OUTPUT_FIELDS = ['deliverableUrl', 'publishedUrl', 'contentLink', 'assetsLink', 'description', 'brief', 'previousStage', 'approvedOutput'];
const STAGE_OUTPUT_FIELDS = ['deliverableUrl', 'publishedUrl', 'revisions'];
const pick = (source, keys) => Object.fromEntries(keys.filter((k) => source[k] !== undefined).map((k) => [k, source[k]]));
// Steps can arrive as Mongoose documents, whose own keys are internals rather than fields.
const plainOf = (source) => (typeof source?.toJSON === 'function' ? source.toJSON() : source);
const omit = (source, keys) => Object.fromEntries(Object.entries(plainOf(source)).filter(([k]) => !keys.includes(k)));

function scrubStages(stages, participation) {
  return (stages || []).map((stage) => {
    const seen = canSeeStepOutput(stage, participation) ? plainOf(stage) : omit(stage, STAGE_OUTPUT_FIELDS);
    // Delay reasons: a worker sees only those on their own steps.
    return String(stage?.ownerId?._id || stage?.ownerId || '') === participation.userId ? seen : omit(seen, ['delayReasons']);
  });
}

/** Script text and approved clips attached to Shoot and Edit steps, for a executive (worker). */
async function scrubEarlierOutputs(result, participation) {
  const stages = result.pieceStages || [];
  if (result.scriptContent !== undefined || result.scriptShotList !== undefined) {
    const script = stages.find((s) => s.stageKey === 'Script');
    const output = script && canSeeStepOutput(script, participation) ? await approvedOutputOf(script) : null;
    delete result.scriptContent;
    delete result.scriptShotList;
    if (output?.document?.metadata?.shotList) result.scriptShotList = output.document.metadata.shotList;
    if (output?.document?.htmlSnapshot || output?.document?.plainText) {
      result.scriptContent = output.document.htmlSnapshot || output.document.plainText;
    }
  }
  if (result.approvedClips) {
    const shoot = stages.find((s) => s.stageKey === 'Shoot');
    if (!shoot || !canSeeStepOutput(shoot, participation)) delete result.approvedClips;
  }
  // Handed-over outputs follow the same rule: earlier finished steps this person may see.
  if (Array.isArray(result.handoff)) {
    result.handoff = result.handoff.filter((entry) =>
      canSeeStepOutput({ ownerId: entry.ownerId, stageOrder: entry.stageOrder, status: entry.status }, participation)
    );
  }
  delete result.handover;
  if (result.previousStage) {
    const previous = stages.find((s) => s.stageOrder === result.stageOrder - 1);
    if (!previous || !canSeeStepOutput(previous, participation)) {
      result.previousStage = omit(result.previousStage, ['deliverableUrl', 'publishedUrl']);
    }
  }
}

/**
 * Review text on a step: the reviewer's note when it was sent back, and the rating's message,
 * tags and edit log (the score stays). Kept from roles that see all work but hold no
 * review.read_all (the Viewer).
 */
function withoutReviewText(item) {
  const result = { ...plainOf(item) };
  delete result.latestFeedback;
  if (result.rating) {
    const { feedback, tags, editedLog, ...rest } = result.rating;
    result.rating = rest;
  }
  if (result.latestSubmission?.comments) result.latestSubmission = omit(result.latestSubmission, ['comments']);
  return result;
}

/** Applies who-sees-what to a work item before it is sent. Leadership sees it unchanged. */
export async function applyWorkItemViewerRules(item, user) {
  // Everyone but a worker sees the item unchanged; review text needs review.read_all (Phase 12b).
  if (!isTeamMember(user)) return canSeePrivateReview(user, item) ? item : withoutReviewText(item);

  const participation = await getParticipation(item, user);
  const stages = scrubStages(item.pieceStages, participation);

  if (participation.isOwner) {
    const result = { ...item, pieceStages: stages };
    await scrubEarlierOutputs(result, participation);
    return result;
  }

  // A participant looking at someone else's step.
  const visible = canSeeStepOutput(item, participation);
  const result = pick(item, visible ? [...PIPELINE_FIELDS, ...OUTPUT_FIELDS] : PIPELINE_FIELDS);
  result.pieceStages = stages;
  if (visible) {
    const output = await approvedOutputOf(item);
    if (output) result.latestSubmission = omit(output.toObject(), ['comments']);
    await scrubEarlierOutputs(result, participation);
  } else {
    delete result.previousStage;
  }
  return result;
}

const PRIVATE_ACTIVITY_KEYS = ['text', 'comment', 'note', 'notes', 'feedback', 'blockerNote', 'blockerReason', 'tags', 'deliverableUrl', 'publishedUrl', 'rootCause'];

/** Activity keeps who did what and when; review text and outputs stay private. */
export function sanitizeActivities(activities, user, workItem) {
  if (workItem ? canSeePrivateReview(user, workItem) : hasPermission(user, 'review.read_all')) return activities;
  const worker = isTeamMember(user);
  return (activities || []).map((event) => {
    const plain = event?.toObject ? event.toObject() : event;
    // A delay reason: read-only roles see it; a worker only on their own step (never here).
    if (plain.action === 'delay_reason_given') return worker ? { ...plain, metadata: {} } : plain;
    return { ...plain, metadata: plain.metadata ? omit(plain.metadata, PRIVATE_ACTIVITY_KEYS) : plain.metadata };
  });
}

/**
 * Which versions of a step this executive (worker) may see: all of their own step's versions,
 * otherwise only the approved output of a visible earlier step.
 */
export async function visibleVersionsFilter(workItem, user) {
  const participation = await getParticipation(workItem, user);
  if (participation.isOwner) return null;
  if (!canSeeStepOutput(workItem, participation)) return [];
  const output = await approvedOutputOf(workItem);
  return output ? [String(output._id)] : [];
}

/** Every version a executive (worker) may see across a content piece. */
export async function visibleVersionIdsInPiece(pieceId, user) {
  const steps = await WorkItem.find({ contentPieceId: pieceId }).select('ownerId contentPieceId stageOrder status').lean();
  const ids = [];
  let ownStepIds = [];
  for (const step of steps) {
    if (String(step.ownerId) === userIdOf(user)) {
      ownStepIds.push(step._id);
      continue;
    }
    const allowed = await visibleVersionsFilter(step, user);
    if (allowed) ids.push(...allowed);
  }
  return { ownStepIds, ids };
}
