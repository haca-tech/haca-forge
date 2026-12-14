// POST /api/webhooks/telegram (Phase TG1): Telegram's calls to the bot. No session: the request
// must carry X-Telegram-Bot-Api-Secret-Token equal to TELEGRAM_WEBHOOK_SECRET (compared in
// constant time), else 401. The answer is 200 at once; the update is handled after it.
import crypto from 'node:crypto';
import { env } from '../../config/env.js';
import { logger } from '../../lib/logger.js';
import { telegramEnabled } from '../../services/telegram/telegramClient.js';
import { handleUpdate } from '../../services/telegram/telegramUpdateHandler.js';

function sameSecret(given, expected) {
  const a = Buffer.from(String(given || ''));
  const b = Buffer.from(String(expected || ''));
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Refuses (401) unless the secret header matches. With no secret configured, every call is refused. */
export function verifyTelegramSecret(req, res, next) {
  const expected = String(env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  if (!expected || !sameSecret(req.get('X-Telegram-Bot-Api-Secret-Token'), expected)) {
    return res.status(401).json({ error: { code: 'INVALID_WEBHOOK_SECRET', message: 'Unauthorized.' } });
  }
  next();
}

/** Tests: the handling started by the last accepted call. */
let lastHandling = Promise.resolve();
export const lastTelegramHandling = () => lastHandling;

export function receiveTelegramUpdate(req, res) {
  res.status(200).json({ ok: true });
  if (!telegramEnabled()) return;
  const update = req.body && typeof req.body === 'object' ? req.body : null;
  lastHandling = new Promise((resolve) => setImmediate(resolve))
    .then(() => handleUpdate(update))
    .catch((err) => logger.error({ err: err?.message }, '[Telegram] Webhook update failed'));
}
