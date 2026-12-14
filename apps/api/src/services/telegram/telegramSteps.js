// What the bot shows for a step and which buttons it gets (Phase TG1). The buttons come from the
// same rules as the portal (getAvailableActions, stepReviewState); every button press is checked
// again by the existing services, so nothing here decides who may do what on its own.
import mongoose from 'mongoose';
import { getAvailableActions, stepReviewState, dateKeyOf, formatDayKey } from '@mmp/shared';
import { env } from '../../config/env.js';
import { WorkItem } from '../../modules/workItems/model.js';
import { Submission } from '../../modules/submissions/model.js';
import { workspacesLocked } from '../../lib/workspaceLock.js';

const WORKSPACE_PATH = { Content: 'writing-studio', Script: 'writing-studio', Shoot: 'shoot', Edit: 'edit', Design: 'design', Post: 'post' };

export const idOf = (value) => String(value?._id || value?.id || value?.userId || value || '');

export const stepLabel = (step) => step?.stageKey || 'Step';
export const topicOf = (step) => step?.contentPieceId?.topic || step?.title || 'Untitled';
export const titleLine = (step) => `${topicOf(step)} – ${stepLabel(step)}`;

/** "14 Dec 2026", or '' with no deadline. */
export function dueText(step) {
  const key = dateKeyOf(step?.deadline || step?.dueDate);
  return key ? formatDayKey(key) : '';
}

/** The portal page for a step: its workspace, or Work Detail while the workspaces are locked. */
export function openUrlFor(step) {
  const base = String(env.WEB_URL || env.FRONTEND_URL || '').replace(/\/+$/, '');
  const id = idOf(step);
  const workspace = WORKSPACE_PATH[step?.stageKey];
  return workspace && !workspacesLocked() ? `${base}/work/${id}/${workspace}` : `${base}/work/${id}`;
}

/** Telegram refuses URL buttons to local addresses: local dev gets the link as text instead. */
export function canUseUrlButtons() {
  try {
    const { hostname } = new URL(String(env.WEB_URL || env.FRONTEND_URL || ''));
    return !/^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(hostname) && hostname.includes('.');
  } catch {
    return false;
  }
}

/** A step with its piece's topic, for messages. Null when the id is not a step. */
export async function loadStep(stepId) {
  if (!mongoose.isValidObjectId(stepId)) return null;
  return WorkItem.findById(stepId).populate('contentPieceId', 'topic').lean();
}

export async function latestVersionStatus(stepId) {
  const latest = await Submission.findOne({ workItemId: stepId, version: { $gt: 0 } }).sort({ version: -1 }).select('status').lean();
  return latest?.status || null;
}

/**
 * The bot's actions on a step for this person: start (also Start rework after changes were
 * requested), submit (a review step that is not waiting on a reviewer), post (a Post step).
 * `state` is the portal's review state: awaiting_review, changes_requested, rework_in_progress or null.
 */
export function botActionsFor(person, step, latestStatus) {
  const none = { owner: false, start: false, submit: false, post: false, state: null };
  if (!person || !step) return none;
  const owner = idOf(person) === idOf(step.ownerId);
  if (!owner) return none;
  const { actions } = getAvailableActions(person, step);
  const state = stepReviewState(step.status, latestStatus, step.revisions || 0);
  const workable = !step.isLocked && !step.isSkipped && step.pauseState !== 'paused';
  return {
    owner,
    state,
    start: actions.includes('start') || (state === 'changes_requested' && workable),
    submit: actions.includes('submit_for_approval') && step.stageKey !== 'Post' && state !== 'awaiting_review' && state !== 'changes_requested',
    post: actions.includes('mark_as_posted'),
  };
}

/** One row of buttons for a step. `n` numbers the labels in a list ("▶ Start 2"). */
export function buttonsFor(step, acts, { n = null, withOpen = true } = {}) {
  const id = idOf(step);
  const tag = n ? ` ${n}` : '';
  const row = [];
  if (acts.start) row.push({ text: `▶ ${acts.state === 'changes_requested' ? 'Start rework' : 'Start'}${tag}`, callback_data: `s:${id}` });
  if (acts.submit) row.push({ text: `✅ Submit${tag}`, callback_data: `u:${id}` });
  if (acts.post) row.push({ text: `📢 Mark as posted${tag}`, callback_data: `u:${id}` });
  if (withOpen && canUseUrlButtons()) row.push({ text: `📂 Open${tag}`, url: openUrlFor(step) });
  return row;
}

/** The Open link as a line of text, when URL buttons cannot be used (local dev). */
export function openLine(step) {
  return canUseUrlButtons() ? '' : `\nOpen: ${openUrlFor(step)}`;
}
