// Linking a worker's portal account to their Telegram chat (Phase TG1). Workers only (role key
// "executive", the brief's team_member). The profile page asks for a one-time code; the bot gets
// it as "/start <code>" and saves the chat. Codes are stored hashed and work once, for 10 minutes.
import crypto from 'node:crypto';
import { isWorker } from '@mmp/shared';
import { env } from '../../config/env.js';
import { Person } from '../../modules/people/model.js';
import { logger } from '../../lib/logger.js';
import { telegramEnabled } from './telegramClient.js';

export const LINK_CODE_TTL_MS = 10 * 60 * 1000;

/** Every Telegram field, for $unset. Unset, never null: the chat id index is sparse. */
export const TELEGRAM_UNSET = Object.freeze({ telegramChatId: 1, telegramLinkCode: 1, telegramLinkExpiresAt: 1, telegramPending: 1 });

const hashCode = (code) => crypto.createHash('sha256').update(String(code)).digest('hex');
const idOf = (user) => String(user?._id || user?.id || user?.userId || '');

function fail(statusCode, code, message) {
  return Object.assign(new Error(message), { statusCode, code });
}

/** True when this person may use the bot: an active worker. */
export function canUseTelegram(person) {
  return Boolean(person) && isWorker(person.role) && person.status === 'active';
}

function botUsername() {
  return String(env.HACA_TELEGRAM_BOT_USERNAME || '').trim().replace(/^@/, '');
}

/** Whether the profile page offers Telegram, and whether this person is connected. */
export async function getTelegramStatus(user) {
  const person = await Person.findById(idOf(user)).select('+telegramChatId role status').lean();
  const worker = canUseTelegram(person);
  return {
    eligible: worker,
    available: worker && telegramEnabled() && Boolean(botUsername()),
    connected: worker && Boolean(person?.telegramChatId),
  };
}

/** A new one-time code (any earlier one stops working) and its t.me deep link. Workers only (403). */
export async function createLinkCode(user) {
  const person = await Person.findById(idOf(user)).select('role status').lean();
  if (!canUseTelegram(person)) throw fail(403, 'FORBIDDEN_ROLE', 'Telegram is available to team members only.');
  if (!telegramEnabled() || !botUsername()) throw fail(503, 'TELEGRAM_UNAVAILABLE', 'Telegram is not set up yet. Ask an admin.');
  const code = crypto.randomBytes(18).toString('base64url');
  const expiresAt = new Date(Date.now() + LINK_CODE_TTL_MS);
  await Person.updateOne({ _id: person._id }, { $set: { telegramLinkCode: hashCode(code), telegramLinkExpiresAt: expiresAt } });
  return { url: `https://t.me/${botUsername()}?start=${code}`, expiresAt };
}

/** Disconnects this person's Telegram (any role, so a leftover link can always be removed). */
export async function unlinkTelegram(user) {
  await Person.updateOne({ _id: idOf(user) }, { $unset: TELEGRAM_UNSET });
  return { connected: false };
}

/**
 * "/start <code>" from a private chat. A valid, unexpired code links the chat to its worker (taking
 * the chat from anyone it was linked to before) and is used up. Returns the person, or null.
 */
export async function linkChatWithCode(code, chatId) {
  const clean = String(code || '').trim();
  if (!clean || clean.length > 64) return null;
  const hash = hashCode(clean);
  const person = await Person.findOne({ telegramLinkCode: hash, telegramLinkExpiresAt: { $gt: new Date() } })
    .select('name preferredName role status')
    .lean();
  if (!canUseTelegram(person)) return null;
  // Used up here, once: a second /start with the same code finds nothing to clear.
  const used = await Person.updateOne({ _id: person._id, telegramLinkCode: hash }, { $unset: { telegramLinkCode: 1, telegramLinkExpiresAt: 1 } });
  if (!used.modifiedCount) return null;
  const chat = String(chatId);
  await Person.updateMany({ telegramChatId: chat, _id: { $ne: person._id } }, { $unset: TELEGRAM_UNSET });
  await Person.updateOne({ _id: person._id }, { $set: { telegramChatId: chat }, $unset: { telegramPending: 1 } });
  logger.info({ personId: String(person._id) }, '[Telegram] Chat linked');
  return person;
}

/**
 * After a role or status change: anyone who is no longer an active worker loses the link.
 * Never fails the change that called it.
 */
export async function clearTelegramUnlessWorker(personId, { role, status }, { session } = {}) {
  if (isWorker(role) && status === 'active') return false;
  try {
    // In the caller's transaction when there is one (a write outside it would wait on its lock).
    const res = await Person.updateOne({ _id: personId, telegramChatId: { $exists: true } }, { $unset: TELEGRAM_UNSET }, { session });
    return res.modifiedCount > 0;
  } catch (err) {
    logger.warn({ err: err.message, personId: String(personId) }, '[Telegram] Could not clear the link after an access change');
    return false;
  }
}
