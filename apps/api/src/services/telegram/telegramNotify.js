// Telegram notices for linked workers (Phase TG1): a step is ready, changes were requested, a step
// was approved. Event-based only: they ride on the in-app notifications the existing code already
// creates (notifications/service.js#createNotification) and on owner changes (afterOwnerChange).
// No timers, reminders, ratings, elapsed time or other people's work.
import mongoose from 'mongoose';
import { Person } from '../../modules/people/model.js';
import { logger } from '../../lib/logger.js';
import { sendMessage, telegramEnabled } from './telegramClient.js';
import { canUseTelegram } from './telegramLink.js';
import { enqueueTelegram, registerTelegramJob } from './telegramQueue.js';
import { botActionsFor, buttonsFor, dueText, idOf, latestVersionStatus, loadStep, openLine, titleLine } from './telegramSteps.js';

/** In-app notification type → Telegram notice. Anything else sends nothing. */
export const NOTICE_FOR_TYPE = Object.freeze({
  stage_unlocked: 'ready',
  stage_assigned: 'ready',
  revision_requested: 'changes',
  submission_approved: 'approved',
});

/** The same notice for the same step and person is sent once in this window (unlock + assign together). */
const DEDUPE_MS = 60_000;
const recent = new Map();

function firstTime(key) {
  const now = Date.now();
  for (const [k, at] of recent) if (now - at > DEDUPE_MS) recent.delete(k);
  if (recent.has(key)) return false;
  recent.set(key, now);
  return true;
}

/** Tests only: forget the notices already sent. */
export function resetTelegramNoticesForTests() {
  recent.clear();
}

const OBJECT_ID = /[0-9a-f]{24}/i;
/** The step a notification is about: metadata.workItemId, else the id in its link (/my-work?id=…, /work/…). */
function stepIdOf({ metadata, link }) {
  const fromMeta = metadata?.workItemId ? String(metadata.workItemId) : '';
  if (mongoose.isValidObjectId(fromMeta)) return fromMeta;
  const m = /(?:[?&]id=|\/work\/)([0-9a-f]{24})/i.exec(String(link || '')) || OBJECT_ID.exec(String(link || ''));
  return m ? m[1] : null;
}

async function linkedWorker(personId) {
  if (!mongoose.isValidObjectId(String(personId))) return null;
  const person = await Person.findById(personId).select('+telegramChatId name role status').lean();
  return person?.telegramChatId && canUseTelegram(person) ? person : null;
}

async function queueNotice(notice, stepId, recipientId) {
  if (!notice || !stepId || !recipientId) return false;
  if (!(await linkedWorker(recipientId))) return false;
  if (!firstTime(`${notice}:${stepId}:${recipientId}`)) return false;
  enqueueTelegram('notice', { notice, stepId: String(stepId), recipientId: String(recipientId) });
  return true;
}

/**
 * Called by createNotification for every in-app notification. Queues a Telegram notice when the
 * type is one of the three and the recipient is a linked worker. Never throws.
 */
export async function telegramNoticeForNotification(notification) {
  try {
    if (!telegramEnabled()) return false;
    const notice = NOTICE_FOR_TYPE[notification?.type];
    if (!notice) return false;
    return await queueNotice(notice, stepIdOf(notification), idOf(notification.recipient));
  } catch (err) {
    logger.warn({ err: err.message }, '[Telegram] Could not queue a notice');
    return false;
  }
}

/** Steps that changed owner: the new owner gets the "ready" notice (the old owner gets nothing). Never throws. */
export async function telegramNoticeForOwnerChange(stepIds) {
  try {
    if (!telegramEnabled()) return 0;
    let queued = 0;
    for (const id of stepIds || []) {
      const step = await loadStep(String(id));
      if (step?.ownerId && (await queueNotice('ready', step._id, idOf(step.ownerId)))) queued += 1;
    }
    return queued;
  } catch (err) {
    logger.warn({ err: err.message }, '[Telegram] Could not queue owner-change notices');
    return 0;
  }
}

/**
 * The job: everything is read again when it runs, so a notice is sent only if it is still true
 * (the person is still linked and still owns the step; a ready step is still open and unlocked).
 */
async function sendNotice({ notice, stepId, recipientId }) {
  const person = await linkedWorker(recipientId);
  const step = await loadStep(stepId);
  if (!person || !step || idOf(step.ownerId) !== idOf(person)) return;
  const acts = botActionsFor(person, step, await latestVersionStatus(step._id));

  if (notice === 'ready') {
    if (step.isLocked || step.isSkipped || ['Approved', 'Published'].includes(step.status)) return;
    const due = dueText(step);
    await sendMessage(person.telegramChatId, `🎬 ${titleLine(step)} is ready for you.${due ? ` Due ${due}.` : ''}${openLine(step)}`, [buttonsFor(step, acts)]);
  } else if (notice === 'changes') {
    await sendMessage(person.telegramChatId, `✏️ Changes requested on ${titleLine(step)}.${openLine(step)}`, [buttonsFor(step, acts)]);
  } else if (notice === 'approved') {
    await sendMessage(person.telegramChatId, `✅ ${titleLine(step)} approved.`);
  }
}

registerTelegramJob('notice', sendNotice);
