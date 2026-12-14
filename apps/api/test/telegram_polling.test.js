// Phase TG1 fix: polling starts exactly once at API boot with TELEGRAM_ENABLED=true and
// TELEGRAM_MODE=polling, logs why when it does not, never in tests, and stops cleanly (the open
// getUpdates is aborted, the loop ends, it can start again after a reload). The client is mocked.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

vi.mock('../src/services/telegram/telegramClient.js', async (orig) => {
  const real = await orig();
  return { ...real, callApi: vi.fn() };
});
vi.mock('../src/lib/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));

const client = await import('../src/services/telegram/telegramClient.js');
const { logger } = await import('../src/lib/logger.js');
const polling = await import('../src/services/telegram/telegramPolling.js');

const TOKEN = '123456:boot-test-token-not-real-abcdefghijkl';
const ON = { TELEGRAM_ENABLED: 'true', TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_MODE: 'polling', TELEGRAM_BOT_USERNAME: 'HacaOpsBot' };
const logs = () => logger.info.mock.calls.map((c) => String(c.at(-1)));
const methods = () => client.callApi.mock.calls.map((c) => c[0]);

/** getUpdates that waits until aborted, like a real 30 s long poll. */
function longPoll() {
  client.callApi.mockImplementation((method, _body, opts = {}) => {
    if (method !== 'getUpdates') return Promise.resolve(true);
    return new Promise((_resolve, reject) => {
      opts.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true });
    });
  });
}

describe('Telegram polling at boot', () => {
  beforeEach(() => {
    client.callApi.mockReset();
    logger.info.mockClear();
    logger.warn.mockClear();
    client.setTelegramEnabledForTests(true);
  });
  afterEach(async () => {
    await polling.stopTelegramPolling();
    client.setTelegramEnabledForTests(null);
  });

  it('the boot decision: polls only with enabled + token + polling, never in tests', () => {
    expect(polling.telegramBootDecision(ON, 'development')).toEqual({ poll: true, reason: null });
    expect(polling.telegramBootDecision(ON, 'production')).toEqual({ poll: true, reason: null });
    expect(polling.telegramBootDecision(ON, 'test')).toEqual({ poll: false, reason: 'test environment' });
    expect(polling.telegramBootDecision({ ...ON, TELEGRAM_ENABLED: 'false' }, 'development').reason).toBe('TELEGRAM_ENABLED is not true');
    expect(polling.telegramBootDecision({ ...ON, TELEGRAM_BOT_TOKEN: ' ' }, 'development').reason).toBe('TELEGRAM_BOT_TOKEN is not set');
    expect(polling.telegramBootDecision({ ...ON, TELEGRAM_MODE: 'webhook' }, 'development').reason).toMatch(/^TELEGRAM_MODE is webhook/);
  });

  it('enabled + polling: starts once and logs the bot name, never the token', async () => {
    longPoll();
    expect(polling.startTelegramForBoot(ON, 'development')).toBe(true);
    // A boot retry or a second call does not start a second poller.
    expect(polling.startTelegramForBoot(ON, 'development')).toBe(false);
    expect(polling.startTelegramPolling()).toBe(false);
    await vi.waitFor(() => expect(methods()).toEqual(['deleteWebhook', 'getUpdates']));
    expect(polling.telegramPollingRunning()).toBe(true);
    expect(logs()).toContain('telegram polling started bot=@HacaOpsBot');
    expect(logs().filter((l) => l.startsWith('telegram polling started'))).toHaveLength(1);
    const everything = JSON.stringify([logger.info.mock.calls, logger.warn.mock.calls]);
    expect(everything).not.toContain(TOKEN);
  });

  it('disabled, webhook mode or a test environment: no poller, and the reason is logged', () => {
    expect(polling.startTelegramForBoot({ ...ON, TELEGRAM_ENABLED: 'false' }, 'development')).toBe(false);
    expect(polling.startTelegramForBoot({ ...ON, TELEGRAM_MODE: 'webhook' }, 'development')).toBe(false);
    expect(polling.startTelegramForBoot(ON, 'test')).toBe(false);
    expect(polling.telegramPollingRunning()).toBe(false);
    expect(client.callApi).not.toHaveBeenCalled();
    expect(logs()).toEqual([
      'telegram polling off reason=TELEGRAM_ENABLED is not true',
      'telegram polling off reason=TELEGRAM_MODE is webhook (webhook receives updates)',
      'telegram polling off reason=test environment',
    ]);
  });

  it('shutdown stops the loop: the open request is aborted, no more calls, and a reload starts one new loop', async () => {
    longPoll();
    polling.startTelegramForBoot(ON, 'development');
    await vi.waitFor(() => expect(methods()).toContain('getUpdates'));
    const signal = client.callApi.mock.calls.find((c) => c[0] === 'getUpdates')[2].signal;
    await polling.stopTelegramPolling();
    expect(signal.aborted).toBe(true);
    expect(polling.telegramPollingRunning()).toBe(false);
    expect(logs()).toContain('telegram polling stopped');
    const calls = client.callApi.mock.calls.length;
    await new Promise((r) => setTimeout(r, 50));
    expect(client.callApi.mock.calls.length).toBe(calls);
    expect(logger.warn).not.toHaveBeenCalled();
    // Stopping twice is harmless; a reload starts exactly one new loop.
    await polling.stopTelegramPolling();
    expect(polling.startTelegramForBoot(ON, 'development')).toBe(true);
    await vi.waitFor(() => expect(methods().filter((m) => m === 'deleteWebhook')).toHaveLength(2));
    expect(polling.telegramPollingRunning()).toBe(true);
  });

  it('updates are handed on and the offset moves past them; a 409 is logged as another poller', async () => {
    let n = 0;
    const offsets = [];
    client.callApi.mockImplementation(async (method, body, opts = {}) => {
      if (method !== 'getUpdates') return true;
      offsets.push(body.offset);
      n += 1;
      if (n === 1) return [{ update_id: 41 }, { update_id: 42 }];
      if (n === 2) throw Object.assign(new client.TelegramApiError('getUpdates', 'Conflict: terminated by other getUpdates request', 409));
      return new Promise((_r, reject) => opts.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
    });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      polling.startTelegramForBoot(ON, 'development');
      await vi.waitFor(() => expect(n).toBe(2));
      expect(String(logger.warn.mock.calls.at(-1).at(-1))).toMatch(/Another process is polling with this token \(409\)/);
      await vi.advanceTimersByTimeAsync(5000);
      await vi.waitFor(() => expect(n).toBe(3));
    } finally {
      vi.useRealTimers();
    }
    expect(offsets).toEqual([0, 43, 43]);
  });
});
