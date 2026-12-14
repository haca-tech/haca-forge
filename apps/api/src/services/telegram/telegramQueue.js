// The "telegram" job queue (Phase TG1). The brief asked for BullMQ, but this API runs without
// Redis or BullMQ (lib/queue.js is a stub and email is sent directly) and the phase adds no
// dependencies, so this is a small in-process queue with the same behaviour: each job is tried
// up to 3 times with exponential backoff, failures are logged and never reach the caller.
// Jobs live in memory: a restart drops the few not yet sent (they are notices, not records).
import { logger } from '../../lib/logger.js';
import { withoutToken } from './telegramClient.js';

export const TELEGRAM_QUEUE = 'telegram';

const DEFAULTS = { attempts: 3, backoffMs: 2000, delayMs: 500 };
let options = { ...DEFAULTS };
const handlers = new Map();
const pending = new Set();
/** Tests: every job accepted, in order (name and data). */
const accepted = [];

/** The function that runs jobs of this name. */
export function registerTelegramJob(name, handler) {
  handlers.set(name, handler);
}

/**
 * Queues a job. The first try waits a moment (delayMs), so the database writes of the request that
 * queued it are finished; failed tries wait backoffMs, then twice that. Returns at once.
 */
export function enqueueTelegram(name, data) {
  accepted.push({ name, data });
  const run = (attempt) =>
    new Promise((resolve) => {
      const wait = attempt === 1 ? options.delayMs : options.backoffMs * 2 ** (attempt - 2);
      setTimeout(async () => {
        const handler = handlers.get(name);
        try {
          if (!handler) throw new Error(`No handler for job ${name}`);
          await handler(data);
          resolve();
        } catch (err) {
          if (attempt < options.attempts) {
            logger.warn({ queue: TELEGRAM_QUEUE, job: name, attempt, err: withoutToken(err?.message) }, '[Telegram] Job failed; retrying');
            resolve(run(attempt + 1));
          } else {
            logger.error({ queue: TELEGRAM_QUEUE, job: name, attempts: attempt, err: withoutToken(err?.message) }, '[Telegram] Job failed; giving up');
            resolve();
          }
        }
      }, wait).unref?.();
    });
  const job = run(1).finally(() => pending.delete(job));
  pending.add(job);
}

/** Resolves when every queued job has finished (tests, and a clean shutdown). */
export async function telegramQueueIdle() {
  while (pending.size) await Promise.all([...pending]);
}

/** Tests only: shorter waits, and the list of accepted jobs. */
export function setTelegramQueueOptionsForTests(next) {
  if (process.env.NODE_ENV !== 'test') throw new Error('Queue options can only be changed in tests');
  options = next ? { ...options, ...next } : { ...DEFAULTS };
}
export function acceptedTelegramJobs() {
  return accepted;
}
export function clearAcceptedTelegramJobs() {
  accepted.length = 0;
}
