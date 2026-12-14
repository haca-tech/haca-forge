// Polling for local development (TELEGRAM_MODE=polling, Phase TG1): removes the webhook, then
// asks Telegram for updates (long poll, 30 s) and hands each to handleUpdate. Stopped on shutdown.
// Use a separate bot for development: removing the webhook here stops a production bot that
// shares the same token from receiving updates.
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

export function startTelegramPolling() {
  if (running || !telegramEnabled()) return false;
  running = true;
  controller = new AbortController();
  loop = (async () => {
    let offset = 0;
    try {
      await callApi('deleteWebhook', { drop_pending_updates: false }, { signal: controller.signal });
      logger.info('[Telegram] Polling for updates (TELEGRAM_MODE=polling)');
    } catch (err) {
      logger.warn({ err: withoutToken(err?.message) }, '[Telegram] Could not remove the webhook before polling');
    }
    while (running) {
      try {
        const updates = await callApi('getUpdates', { offset, timeout: 30, allowed_updates: ALLOWED_UPDATES }, { timeoutMs: 40_000, signal: controller.signal });
        for (const update of updates || []) {
          offset = Math.max(offset, update.update_id + 1);
          await handleUpdate(update);
        }
      } catch (err) {
        if (!running) break;
        logger.warn({ err: withoutToken(err?.message) }, '[Telegram] Polling failed; trying again in 5 s');
        await pause(5000);
      }
    }
  })();
  return true;
}

export async function stopTelegramPolling() {
  if (!running) return;
  running = false;
  controller?.abort();
  await loop?.catch(() => null);
  loop = null;
  logger.info('[Telegram] Polling stopped');
}
