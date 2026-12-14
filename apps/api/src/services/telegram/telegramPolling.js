// Polling for local development (TELEGRAM_MODE=polling, Phase TG1): removes the webhook, then
// asks Telegram for updates (long poll, 30 s) and hands each to handleUpdate. Started once at
// API boot (startTelegramForBoot, right after the database connects) and stopped on shutdown.
// Use a separate bot for development: removing the webhook here stops a production bot that
// shares the same token from receiving updates.
import { env as appEnv } from '../../config/env.js';
import { logger } from '../../lib/logger.js';
import { callApi, telegramEnabled, withoutToken } from './telegramClient.js';
import { handleUpdate } from './telegramUpdateHandler.js';

const ALLOWED_UPDATES = ['message', 'callback_query'];
let running = false;
let controller = null;
let loop = null;

const pause = (ms) =>
  new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    controller?.signal.addEventListener('abort', () => {
      clearTimeout(t);
      resolve();
    }, { once: true });
  });

/**
 * Whether the API should poll at boot, and why not. Pure: reads the given settings only.
 * Never in tests; only with TELEGRAM_ENABLED=true, a token and TELEGRAM_MODE=polling.
 */
export function telegramBootDecision(settings = appEnv, nodeEnv = process.env.NODE_ENV) {
  if (nodeEnv === 'test') return { poll: false, reason: 'test environment' };
  if (settings.TELEGRAM_ENABLED !== 'true') return { poll: false, reason: 'TELEGRAM_ENABLED is not true' };
  if (!String(settings.HACA_TELEGRAM_BOT_TOKEN || '').trim()) return { poll: false, reason: 'HACA_TELEGRAM_BOT_TOKEN is not set' };
  if (settings.TELEGRAM_MODE !== 'polling') return { poll: false, reason: `TELEGRAM_MODE is ${settings.TELEGRAM_MODE || 'not set'} (webhook receives updates)` };
  return { poll: true, reason: null };
}

const cleanName = (value) => String(value || '').trim().replace(/^@/, '');

/** Tries getMe up to 3 times (5 s apart). Returns the bot's real username, or null. */
async function realBotUsername(signal) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const me = await callApi('getMe', {}, { signal });
      if (me?.username) return me.username;
      throw new Error('getMe returned no username');
    } catch (err) {
      if (signal.aborted) return null;
      logger.warn({ err: withoutToken(err?.message), attempt }, '[Telegram] getMe failed');
      if (attempt < 3) await new Promise((resolve) => {
        const t = setTimeout(resolve, 5000);
        signal.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
      });
    }
  }
  return null;
}

let booting = null;

/**
 * Called by the API at boot. Off: logs why and resolves false. On: asks Telegram who the token
 * belongs to (getMe) and polls only if that username is HACA_TELEGRAM_BOT_USERNAME (case-insensitive);
 * otherwise, or when Telegram cannot be reached, logs a warning and does not poll. One poller per
 * process: a second call while booting or running resolves false. Never logs the token.
 */
export function startTelegramForBoot(settings = appEnv, nodeEnv = process.env.NODE_ENV) {
  const { poll, reason } = telegramBootDecision(settings, nodeEnv);
  if (!poll) {
    logger.info(`telegram polling off reason=${reason}`);
    return Promise.resolve(false);
  }
  if (running || booting) return Promise.resolve(false);
  const abort = new AbortController();
  booting = { abort };
  return (async () => {
    try {
      const real = await realBotUsername(abort.signal);
      if (abort.signal.aborted) return false;
      if (!real) {
        logger.warn('telegram polling not started: getMe failed 3 times (check the token and the network; restart the API to try again)');
        return false;
      }
      const configured = cleanName(settings.HACA_TELEGRAM_BOT_USERNAME);
      if (configured.toLowerCase() !== real.toLowerCase()) {
        logger.warn(`telegram polling not started: the token belongs to @${real}, but HACA_TELEGRAM_BOT_USERNAME is ${configured ? `@${configured}` : 'not set'}`);
        return false;
      }
      const started = startTelegramPolling();
      if (started) logger.info(`telegram polling started bot=@${real}`);
      return started;
    } finally {
      booting = null;
    }
  })();
}

/** True while the polling loop runs. */
export const telegramPollingRunning = () => running;

/** Starts the loop. A second call while it runs does nothing (one poller per process). */
export function startTelegramPolling() {
  if (running || !telegramEnabled()) return false;
  running = true;
  controller = new AbortController();
  loop = (async () => {
    let offset = 0;
    try {
      await callApi('deleteWebhook', { drop_pending_updates: false }, { signal: controller.signal });
    } catch (err) {
      if (running) logger.warn({ err: withoutToken(err?.message) }, '[Telegram] Could not remove the webhook before polling');
    }
    while (running) {
      try {
        const updates = await callApi('getUpdates', { offset, timeout: 30, allowed_updates: ALLOWED_UPDATES }, { timeoutMs: 40_000, signal: controller.signal });
        // The bot was switched off while running (tests): wait instead of spinning.
        if (updates == null) await pause(1000);
        for (const update of updates || []) {
          offset = Math.max(offset, update.update_id + 1);
          await handleUpdate(update);
        }
      } catch (err) {
        if (!running) break;
        const conflict = err?.errorCode === 409;
        logger.warn(
          { err: withoutToken(err?.message) },
          conflict
            ? '[Telegram] Another process is polling with this token (409); trying again in 5 s'
            : '[Telegram] Polling failed; trying again in 5 s'
        );
        await pause(5000);
      }
    }
  })();
  return true;
}

/** Stops the loop: aborts the open request and waits for the loop to end. Safe to call twice. */
export async function stopTelegramPolling() {
  booting?.abort.abort();
  if (!running) return;
  running = false;
  controller?.abort();
  await loop?.catch(() => null);
  loop = null;
  controller = null;
  logger.info('telegram polling stopped');
}
