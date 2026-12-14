// Every Telegram update, from the webhook or from polling (Phase TG1). Private chats only; the
// chat must be linked to an active worker. Commands: /start <code>, /mywork, /cancel. Buttons:
// Start (also Start rework), Submit (asks for the link while the workspaces are locked), Mark as
// posted (asks for the live URL), and the delay reason when a submit is late. Every button press
// reloads the step and goes through the existing services, which check ownership and every rule
// again: nothing in the callback data is trusted. No elapsed time, countdowns, ratings, ranks or
// other people's work in any message.
import { DELAY_NOTE_MIN, DELAY_REASONS, stepAllowsManyLinks, stepRequiresLink } from '@mmp/shared';
import { Person } from '../../modules/people/model.js';
import { getMyWork } from '../../modules/workItems/service.js';
import { transitionWorkItem } from '../../modules/workItems/transition.service.js';
import { submitForApproval, submitStepLinks } from '../../modules/submissions/service.js';
import { workspacesLocked } from '../../lib/workspaceLock.js';
import { logger } from '../../lib/logger.js';
import { answerCallbackQuery, sendMessage, withoutToken } from './telegramClient.js';
import { canUseTelegram, linkChatWithCode, TELEGRAM_UNSET } from './telegramLink.js';
import { botActionsFor, buttonsFor, canUseUrlButtons, dueText, idOf, latestVersionStatus, loadStep, openLine, openUrlFor, titleLine } from './telegramSteps.js';

export const PENDING_TTL_MS = 15 * 60 * 1000;
export const MY_WORK_LIMIT = 10;

export const TEXT = Object.freeze({
  connect: 'Please connect from your HACA profile: open your profile in the portal and press Connect Telegram.',
  badCode: 'This connect link has expired or was already used. Open your HACA profile and press Connect Telegram again.',
  help: 'Commands:\n/mywork – your steps, with Start and Submit buttons\n/cancel – stop the current question',
  notYours: 'This step is no longer assigned to you.',
  failed: 'Something went wrong. Try again, or use the portal.',
  expired: 'That question has expired. Press the button again to start over.',
});

const STEP_ID = '([0-9a-f]{24})';
const CALLBACK = new RegExp(`^([su]):${STEP_ID}$`);
const REASON_CALLBACK = new RegExp(`^r:${STEP_ID}:(\\d)$`);

// Telegram may deliver an update twice (webhook retries): each update is handled once.
const seenUpdates = new Set();
function firstDelivery(updateId) {
  if (typeof updateId !== 'number') return true;
  if (seenUpdates.has(updateId)) return false;
  seenUpdates.add(updateId);
  if (seenUpdates.size > 1000) seenUpdates.delete(seenUpdates.values().next().value);
  return true;
}

/** The linked person for a chat, with the fields the bot needs, or null. */
async function personForChat(chatId) {
  return Person.findOne({ telegramChatId: String(chatId) }).select('+telegramChatId +telegramPending');
}

const asUser = (person) => {
  person.userId = String(person._id);
  return person;
};
const displayName = (person) => person.preferredName || person.name || 'there';

async function setPending(person, pending) {
  const next = { ...pending, expiresAt: new Date(Date.now() + PENDING_TTL_MS) };
  await Person.updateOne({ _id: person._id }, { $set: { telegramPending: next } });
  return next;
}
async function clearPending(person) {
  await Person.updateOne({ _id: person._id }, { $unset: { telegramPending: 1 } });
}
function pendingOf(person) {
  const p = person.telegramPending;
  if (!p || !p.kind) return null;
  const plain = typeof p.toObject === 'function' ? p.toObject() : { ...p };
  return { ...plain, stepId: String(plain.stepId) };
}

/** Handles one update. Never throws: a failure is logged and the person gets a short message. */
export async function handleUpdate(update) {
  try {
    if (!update || !firstDelivery(update.update_id)) return;
    if (update.callback_query) return await handleCallback(update.callback_query);
    if (update.message) return await handleMessage(update.message);
    // Anything else (edited messages, channel posts, group events) is ignored.
  } catch (err) {
    logger.error({ err: withoutToken(err?.message) }, '[Telegram] Update failed');
  }
}

// ---------------------------------------------------------------- messages

async function handleMessage(message) {
  const chat = message.chat;
  if (!chat || chat.type !== 'private') return;
  const text = String(message.text || '').trim();
  const [command, ...args] = text.split(/\s+/);
  const cmd = command?.startsWith('/') ? command.toLowerCase().replace(/@\w+$/, '') : '';

  if (cmd === '/start' && args[0]) {
    const person = await linkChatWithCode(args[0], chat.id);
    if (!person) return sendMessage(chat.id, TEXT.badCode);
    return sendMessage(chat.id, `✅ Connected to HACA Marketing OS as ${displayName(person)}. Type /mywork anytime.`);
  }

  const person = await personForChat(chat.id);
  if (!person) return sendMessage(chat.id, TEXT.connect);
  if (!canUseTelegram(person)) {
    // No longer an active worker: the link goes (also cleared when access changes).
    await Person.updateOne({ _id: person._id }, { $unset: TELEGRAM_UNSET });
    return sendMessage(chat.id, TEXT.connect);
  }
  asUser(person);

  if (cmd === '/mywork') {
    await clearPending(person);
    return sendMyWork(person, chat.id);
  }
  if (cmd === '/cancel') {
    await clearPending(person);
    return sendMessage(chat.id, 'Cancelled.');
  }
  if (cmd) return sendMessage(chat.id, TEXT.help);

  const pending = pendingOf(person);
  if (!pending) return sendMessage(chat.id, TEXT.help);
  if (!pending.expiresAt || new Date(pending.expiresAt) <= new Date()) {
    await clearPending(person);
    return sendMessage(chat.id, TEXT.help);
  }
  return answerPending(person, chat.id, pending, text);
}

/** A reply to the bot's question: the link(s), the live post URL, or the delay note. */
async function answerPending(person, chatId, pending, text) {
  if (pending.kind === 'link') {
    // The links in the reply (one per line or space); a reply with no link is checked as given.
    const urls = text.split(/\s+/).filter((t) => /^https?:\/\//i.test(t));
    const links = /^(none|no link|no|-)$/i.test(text) ? [] : urls.length ? urls : [text];
    return runAction(person, chatId, { ...pending, links });
  }
  if (pending.kind === 'post') {
    if (!isHttpsUrl(text)) {
      return sendMessage(chatId, "That isn't a valid https link. Paste the live post URL (it starts with https://), or /cancel.");
    }
    return runAction(person, chatId, { ...pending, publishedUrl: text });
  }
  if (pending.kind === 'reason') {
    return sendMessage(chatId, 'Choose a delay reason with the buttons, or /cancel.', reasonKeyboard(pending.stepId));
  }
  if (pending.kind === 'reason_note') {
    return runAction(person, chatId, pending, { category: pending.category, note: text });
  }
  await clearPending(person);
  return sendMessage(chatId, TEXT.help);
}

function isHttpsUrl(text) {
  try {
    const url = new URL(text);
    return url.protocol === 'https:' && Boolean(url.hostname) && !/\s/.test(text);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- /mywork

/** The caller's own open steps, grouped; locked steps are left out; waiting for approval as a count. */
export async function buildMyWork(person) {
  const data = await getMyWork(person);
  const open = [...data.overdue, ...data.today, ...data.thisWeek, ...data.upcoming].filter((s) => !s.isLocked && !s.isSkipped);
  const groups = { ready: [], progress: [], changes: [] };
  let waiting = 0;
  for (const step of open) {
    const acts = botActionsFor(person, step, step.latestSubmissionStatus);
    if (!acts.owner) continue;
    if (acts.state === 'awaiting_review') waiting += 1;
    else if (acts.state === 'changes_requested' || acts.state === 'rework_in_progress') groups.changes.push({ step, acts });
    else if (step.status === 'Not Started') groups.ready.push({ step, acts });
    else groups.progress.push({ step, acts });
  }
  return { groups, waiting };
}

async function sendMyWork(person, chatId) {
  const { groups, waiting } = await buildMyWork(person);
  const sections = [
    ['▶ READY TO START', groups.ready],
    ['⏳ IN PROGRESS', groups.progress],
    ['✏️ CHANGES REQUESTED', groups.changes],
  ];
  const total = groups.ready.length + groups.progress.length + groups.changes.length;
  const lines = [];
  const keyboard = [];
  let n = 0;
  for (const [heading, items] of sections) {
    const shown = items.slice(0, Math.max(0, MY_WORK_LIMIT - n));
    if (!shown.length) continue;
    lines.push('', heading);
    for (const { step, acts } of shown) {
      n += 1;
      const due = dueText(step);
      lines.push(`${n}. ${titleLine(step)}${due ? `\n   Due ${due}` : ''}`);
      const row = buttonsFor(step, acts, { n });
      if (row.length) keyboard.push(row);
    }
  }
  if (total > n) lines.push('', `…and ${total - n} more in the portal.`);
  if (waiting) lines.push('', `🕒 WAITING FOR APPROVAL: ${waiting} ${waiting === 1 ? 'step' : 'steps'}`);
  const head = total ? 'Your work' : 'Nothing to start or submit right now.';
  const portal = canUseUrlButtons() ? '' : `\n\nPortal: ${String(openUrlFor({ _id: '' })).replace(/\/work\/?$/, '/my-work')}`;
  return sendMessage(chatId, `${head}${lines.length ? `\n${lines.join('\n')}` : ''}${portal}`, keyboard);
}

// ---------------------------------------------------------------- buttons

async function handleCallback(cb) {
  const chat = cb.message?.chat;
  const done = (text) => answerCallbackQuery(cb.id, text).catch(() => null);
  if (!chat || chat.type !== 'private') return done();
  const person = await personForChat(chat.id);
  if (!person || !canUseTelegram(person)) {
    await done();
    return sendMessage(chat.id, TEXT.connect);
  }
  asUser(person);
  const data = String(cb.data || '');
  const action = CALLBACK.exec(data);
  const reason = REASON_CALLBACK.exec(data);
  await done();
  if (action) return action[1] === 's' ? startStep(person, chat.id, action[2]) : submitStep(person, chat.id, action[2]);
  if (reason) return chooseReason(person, chat.id, reason[1], Number(reason[2]));
  return sendMessage(chat.id, TEXT.help);
}

async function stepFor(person, stepId) {
  const step = await loadStep(stepId);
  if (!step) return { step: null, acts: botActionsFor(person, null) };
  return { step, acts: botActionsFor(person, step, await latestVersionStatus(step._id)) };
}

async function startStep(person, chatId, stepId) {
  const { step, acts } = await stepFor(person, stepId);
  if (!acts.owner) return sendMessage(chatId, TEXT.notYours);
  if (!acts.start) {
    const already = step.status === 'In Progress' ? `${titleLine(step)} is already started.` : `${titleLine(step)} can't be started right now.`;
    return sendMessage(chatId, `${already}${openLine(step)}`, [buttonsFor(step, acts)]);
  }
  try {
    // The existing start: Not Started → In Progress (sets startedAt), or Start rework after changes.
    await transitionWorkItem(stepId, { toStatus: 'In Progress' }, person);
  } catch (err) {
    return replyWithError(person, chatId, step, err);
  }
  await clearPending(person);
  const after = await stepFor(person, stepId);
  const text = after.step.stageKey === 'Post'
    ? '▶ Started. When the post is live, press 📢 Mark as posted here and paste its link.'
    : workspacesLocked()
      ? '▶ Started. When your work is ready, press ✅ Submit here and paste its link.'
      : "▶ Started. Submit here when you've saved your work in the workspace.";
  return sendMessage(chatId, `${text}${openLine(after.step)}`, [buttonsFor(after.step, after.acts)]);
}

async function submitStep(person, chatId, stepId) {
  const { step, acts } = await stepFor(person, stepId);
  if (!acts.owner) return sendMessage(chatId, TEXT.notYours);
  const title = titleLine(step);
  if (acts.post) {
    await setPending(person, { kind: 'post', action: 'post', stepId: step._id });
    return sendMessage(chatId, `📢 Paste the live post URL for ${title}.\n(/cancel to stop)`);
  }
  if (acts.submit) {
    if (!workspacesLocked()) return runAction(person, chatId, { action: 'draft', stepId: String(step._id) });
    await setPending(person, { kind: 'link', action: 'link', stepId: step._id });
    const many = stepAllowsManyLinks(step.stageKey) ? ' You can paste more than one, one per line.' : '';
    const optional = stepRequiresLink(step.stageKey) ? '' : ' If the approver checks it in person, reply "none".';
    return sendMessage(chatId, `✅ Paste the Google Drive link for ${title}.${many}${optional}\n(/cancel to stop)`);
  }
  if (acts.state === 'changes_requested') {
    return sendMessage(chatId, `Changes were requested on ${title}. Press ▶ Start rework first, then submit.${openLine(step)}`, [buttonsFor(step, acts)]);
  }
  if (acts.state === 'awaiting_review') return sendMessage(chatId, `${title} is already waiting for approval.`);
  if (acts.start) return sendMessage(chatId, `Start ${title} first.`, [buttonsFor(step, acts)]);
  return sendMessage(chatId, `${title} can't be submitted right now.${openLine(step)}`, [buttonsFor(step, acts)]);
}

function reasonKeyboard(stepId) {
  const buttons = DELAY_REASONS.map((label, i) => ({ text: label, callback_data: `r:${stepId}:${i}` }));
  const rows = [];
  for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2));
  return rows;
}

async function chooseReason(person, chatId, stepId, index) {
  const pending = pendingOf(person);
  const category = DELAY_REASONS[index];
  if (!pending || pending.kind !== 'reason' || pending.stepId !== stepId || !category || new Date(pending.expiresAt) <= new Date()) {
    await clearPending(person);
    return sendMessage(chatId, TEXT.expired);
  }
  await setPending(person, { ...pending, kind: 'reason_note', category });
  return sendMessage(chatId, `${category}. Now write a short note about the delay (at least ${DELAY_NOTE_MIN} characters).`);
}

// ---------------------------------------------------------------- the existing services

const LINK_ERRORS = new Set(['LINK_REQUIRED', 'INVALID_OUTPUT_URL', 'ONE_LINK_ONLY', 'INVALID_URL', 'VALIDATION_ERROR']);
const POST_URL_ERRORS = new Set(['INVALID_LIVE_URL', 'LIVE_URL_REQUIRED']);

/**
 * Submits (link or saved draft) or posts through the existing service, with the delay reason when
 * one was given. A late answer without a reason starts the reason questions; a bad link or URL
 * asks again; anything else ends the question with the service's own message.
 */
async function runAction(person, chatId, pending, delayReason) {
  const stepId = pending.stepId;
  try {
    if (pending.action === 'post') {
      await transitionWorkItem(stepId, { toStatus: 'Published', publishedUrl: pending.publishedUrl, delayReason }, person);
    } else if (pending.action === 'draft') {
      await submitForApproval(stepId, { delayReason }, person);
    } else {
      await submitStepLinks(stepId, { links: pending.links || [], delayReason }, person);
    }
  } catch (err) {
    const code = err?.code;
    if (code === 'DELAY_REASON_REQUIRED' || code === 'DELAY_REASON_INVALID') {
      if (delayReason?.category && err?.details?.field === 'delayReason.note') {
        await setPending(person, { ...pending, kind: 'reason_note', category: delayReason.category });
        return sendMessage(chatId, `${err.message} Send the note again, or /cancel.`);
      }
      await setPending(person, { ...pending, kind: 'reason' });
      return sendMessage(chatId, 'This is past its due date, so a delay reason is needed. Choose one:', reasonKeyboard(stepId));
    }
    if (pending.action === 'link' && LINK_ERRORS.has(code)) {
      await setPending(person, { ...pending, kind: 'link' });
      return sendMessage(chatId, `${err.message} Paste the link again, or /cancel.`);
    }
    if (pending.action === 'post' && POST_URL_ERRORS.has(code)) {
      await setPending(person, { ...pending, kind: 'post' });
      return sendMessage(chatId, `That link can't be used: ${err.message} Paste the live post URL again, or /cancel.`);
    }
    await clearPending(person);
    const step = await loadStep(stepId);
    if (pending.action === 'draft' && code === 'EMPTY_SUBMISSION') {
      return sendMessage(chatId, `Nothing saved yet. Finish in the workspace first.${openLine(step)}`, openKeyboard(step));
    }
    return replyWithError(person, chatId, step, err);
  }
  await clearPending(person);
  const step = await loadStep(stepId);
  return sendMessage(chatId, pending.action === 'post' ? `📢 Marked as Posted ✓\n${titleLine(step)}` : `✅ Submitted for review.\n${titleLine(step)}`);
}

/** The service's own message for a refusal (4xx); ownership refusals get the one fixed answer. */
async function replyWithError(person, chatId, step, err) {
  const status = err?.statusCode || err?.status || 500;
  if (!step || idOf(step.ownerId) !== idOf(person) || status === 404) {
    return sendMessage(chatId, TEXT.notYours);
  }
  if (status >= 500) {
    logger.error({ err: withoutToken(err?.message), stepId: idOf(step) }, '[Telegram] Action failed');
    return sendMessage(chatId, TEXT.failed);
  }
  return sendMessage(chatId, `${err.message}${openLine(step)}`, openKeyboard(step));
}

const openKeyboard = (step) => (canUseUrlButtons() ? [[{ text: '📂 Open', url: openUrlFor(step) }]] : undefined);

export const _forTests = { isHttpsUrl, reasonKeyboard };
