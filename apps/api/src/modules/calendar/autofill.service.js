import {
  normalizeWorkType,
  isPostableWorkType,
  effectiveStepsFor,
  rowPipeline,
  autoDeadlineKeys,
  dateKeyOf,
  todayKey,
  keyToStoredDate,
  suggestOwners,
  plannedStepsOf,
} from '@mmp/shared';
import { Person } from '../people/model.js';
import { ownerCandidates } from '../workload/service.js';
import { stepTakingRoles } from '../../lib/roleAccess.js';
import { ownableStepsFor } from '../workItems/ownerRule.js';

/**
 * Load everything autofill reads from the database, once, however many rows are filled:
 * active workers and SM Managers with their open steps (step counts, no hours).
 *
 * Who can be suggested: the same people the owner dropdown offers for the step (the one owner
 * rule: active, job role for production steps, a poster on this calendar for Post), narrowed by
 * work preferences but never down to nobody. The pick itself is the shared rule
 * (@mmp/shared suggestOwners / pickOwner), the same one the browser runs live.
 */
export async function buildAutofillContext({ calendar = 'sm' } = {}) {
  const members = await Person.find({ role: { $in: stepTakingRoles() }, status: 'active' }).lean();
  const owners = await ownerCandidates(members);
  return {
    calendar,
    ownable: await ownableStepsFor(members, calendar),
    // workPreferences: the steps each person prefers (shown with the suggestion); eligibility is `ownable`.
    candidates: owners.map((c) => ({ ...c, member: c.person, workPreferences: effectiveStepsFor(c.person) })),
  };
}

const toObject = (m) => (m instanceof Map ? Object.fromEntries(m) : m || {});

/**
 * Suggest stage owners and deadlines for a row before saving.
 * Deadlines are the automatic ones (never before today, @mmp/shared autoDeadlineKeys).
 *
 * @param {Object} input
 * @param {string} input.type Deliverable type (Reel, Static Post, etc.)
 * @param {Date|string} input.postingDate Final posting date (F)
 * @param {Array} [input.currentPlanRows=[]] Other rows in the same plan (or run): their owners count
 * @param {Object} [input.context] From buildAutofillContext(); pass it when filling many rows
 * @returns {Promise<{ pipeline: string, hasPostStage: boolean, stages: Array, suggestedPostingOwner: Object|null }>}
 */
export async function autofillRowPlan({
  type,
  postingDate,
  needsScript = false,
  needsShoot = false,
  needsContent = true,
  customStages = null,
  currentPlanRows = [],
  context = null,
  calendar = 'sm',
  now = new Date(),
}) {
  const ctx = context || (await buildAutofillContext({ calendar }));
  // A context built elsewhere without the owner lists: work them out from its candidates.
  const ownable = toObject(ctx.ownable || (await ownableStepsFor(ctx.candidates.map((c) => c.member || c.person || c), ctx.calendar || calendar)));
  const normType = normalizeWorkType(type || 'Static Post');
  const today = todayKey(now);
  const postingKey = dateKeyOf(postingDate) || today;
  const info = rowPipeline(normType, { needsScript, needsShoot, needsContent, customStages });
  const due = autoDeadlineKeys(postingKey, info, today);

  // Preferences are read from the person (no preferences = every step the job role allows).
  const candidates = ctx.candidates.map((c) => {
    const member = c.member || c.person || {};
    return { ...c, role: member.role ?? c.role, workPreferences: member.workPreferences ?? c.workPreferences ?? [] };
  });
  const { suggestions, candidates: after } = suggestOwners({
    steps: info.stages.map((stageKey) => ({ stageKey, dueKey: due[stageKey] })),
    candidates,
    ownable,
    planned: plannedStepsOf(currentPlanRows),
    now,
  });

  const stages = suggestions.map((s) => ({
    stageKey: s.stageKey,
    ownerId: s.ownerId,
    ownerName: s.ownerName,
    dueDate: keyToStoredDate(due[s.stageKey]),
    ownerSource: 'suggested',
    dueDateSource: 'auto',
    reason: s.reason,
    overLimit: s.overLimit,
    warning: s.warning,
  }));

  // If postable, the posting owner is the Post step's owner (Post: posters only, by eligibility).
  let suggestedPostingOwner = null;
  if (isPostableWorkType(normType)) {
    const post = stages.find((s) => s.stageKey === 'Post');
    let pick = post?.ownerId ? post : null;
    if (!pick) {
      const again = suggestOwners({ steps: [{ stageKey: 'Post', dueKey: postingKey }], candidates: after, ownable, now }).suggestions[0];
      pick = again?.ownerId ? again : null;
    }
    if (pick) {
      const member = candidates.find((c) => c.id === pick.ownerId)?.member;
      suggestedPostingOwner = { _id: pick.ownerId, name: pick.ownerName, email: member?.email, reason: pick.reason, warning: pick.warning || null };
    }
  }

  return {
    pipeline: info.pipeline,
    hasPostStage: info.hasPostStage,
    stages,
    suggestedPostingOwner,
  };
}
