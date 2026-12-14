// Phase TG1 fix: polling starts exactly once at API boot with TELEGRAM_ENABLED=true and
// TELEGRAM_MODE=polling, only when getMe says the token belongs to HACA_TELEGRAM_BOT_USERNAME, logs
// the real username (or why not), never in tests, and stops cleanly (the open getUpdates is
// aborted, the loop ends, it can start again after a reload). The client is mocked.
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
const ON = { TELEGRAM_ENABLED: 'true', HACA_TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_MODE: 'polling', HACA_TELEGRAM_BOT_USERNAME: 'HacaOpsBot' };
const logs = () => logger.info.mock.calls.map((c) => String(c.at(-1)));
const methods = () => client.callApi.mock.calls.map((c) => c[0]);

/** getMe answers `username`; getUpdates waits until aborted, like a real 30 s long poll. */
function longPoll(username = 'HacaOpsBot') {
  client.callApi.mockImplementation((method, _body, opts = {}) => {
    if (method === 'getMe') return Promise.resolve({ id: 1, is_bot: true, username });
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
    expect(polling.telegramBootDecision({ ...ON, HACA_TELEGRAM_BOT_TOKEN: ' ' }, 'development').reason).toBe('HACA_TELEGRAM_BOT_TOKEN is not set');
    expect(polling.telegramBootDecision({ ...ON, TELEGRAM_MODE: 'webhook' }, 'development').reason).toMatch(/^TELEGRAM_MODE is webhook/);
  });

  it('enabled + polling: getMe first, then starts once and logs the real username, never the token', async () => {
    longPoll('HacaOpsBot');
    const first = polling.startTelegramForBoot({ ...ON, HACA_TELEGRAM_BOT_USERNAME: '@hacaopsbot' }, 'development');
    // A boot retry while getMe is in flight does not start a second poller.
    expect(await polling.startTelegramForBoot(ON, 'development')).toBe(false);
    expect(await first).toBe(true);
    expect(await polling.startTelegramForBoot(ON, 'development')).toBe(false);
    expect(polling.startTelegramPolling()).toBe(false);
    await vi.waitFor(() => expect(methods()).toEqual(['getMe', 'deleteWebhook', 'getUpdates']));
    expect(polling.telegramPollingRunning()).toBe(true);
    expect(logs()).toContain('telegram polling started bot=@HacaOpsBot');
    expect(logs().filter((l) => l.startsWith('telegram polling started'))).toHaveLength(1);
    const everything = JSON.stringify([logger.info.mock.calls, logger.warn.mock.calls]);
    expect(everything).not.toContain(TOKEN);
  });

  it('getMe names a different bot (or none is configured): a warning, no poller', async () => {
    longPoll('SomeOtherBot');
    expect(await polling.startTelegramForBoot(ON, 'development')).toBe(false);
    expect(await polling.startTelegramForBoot({ ...ON, HACA_TELEGRAM_BOT_USERNAME: '' }, 'development')).toBe(false);
    expect(polling.telegramPollingRunning()).toBe(false);
    expect(methods()).toEqual(['getMe', 'getMe']);
    expect(logger.warn.mock.calls.map((c) => String(c.at(-1)))).toEqual([
      'telegram polling not started: the token belongs to @SomeOtherBot, but HACA_TELEGRAM_BOT_USERNAME is @HacaOpsBot',
      'telegram polling not started: the token belongs to @SomeOtherBot, but HACA_TELEGRAM_BOT_USERNAME is not set',
    ]);
    expect(logs().some((l) => l.startsWith('telegram polling started'))).toBe(false);
  });

  it('getMe fails 3 times: a warning, no poller; the token never appears in the logs', async () => {
    client.callApi.mockRejectedValue(new client.TelegramApiError('getMe', `Unauthorized for bot${TOKEN}`, 401));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const result = polling.startTelegramForBoot(ON, 'development');
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await result).toBe(false);
    } finally {
      vi.useRealTimers();
    }
    expect(methods()).toEqual(['getMe', 'getMe', 'getMe']);
    expect(String(logger.warn.mock.calls.at(-1).at(-1))).toMatch(/^telegram polling not started: getMe failed 3 times/);
    expect(polling.telegramPollingRunning()).toBe(false);
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain(TOKEN);
  });

  it('shutdown during getMe: nothing starts', async () => {
    let answer;
    client.callApi.mockImplementation((method) => (method === 'getMe' ? new Promise((r) => (answer = r)) : Promise.resolve(true)));
    const result = polling.startTelegramForBoot(ON, 'development');
    await vi.waitFor(() => expect(answer).toBeTypeOf('function'));
    await polling.stopTelegramPolling();
    answer({ username: 'HacaOpsBot' });
    expect(await result).toBe(false);
    expect(methods()).toEqual(['getMe']);
  });

  it('disabled, webhook mode or a test environment: no poller, and the reason is logged', async () => {
    expect(await polling.startTelegramForBoot({ ...ON, TELEGRAM_ENABLED: 'false' }, 'development')).toBe(false);
    expect(await polling.startTelegramForBoot({ ...ON, TELEGRAM_MODE: 'webhook' }, 'development')).toBe(false);
    expect(await polling.startTelegramForBoot(ON, 'test')).toBe(false);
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
    await polling.startTelegramForBoot(ON, 'development');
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
    expect(await polling.startTelegramForBoot(ON, 'development')).toBe(true);
    await vi.waitFor(() => expect(methods().filter((m) => m === 'deleteWebhook')).toHaveLength(2));
    expect(polling.telegramPollingRunning()).toBe(true);
  });

  it('updates are handed on and the offset moves past them; a 409 is logged as another poller', async () => {
    let n = 0;
    const offsets = [];
    client.callApi.mockImplementation(async (method, body, opts = {}) => {
      if (method === 'getMe') return { username: 'HacaOpsBot' };
      if (method !== 'getUpdates') return true;
      offsets.push(body.offset);
      n += 1;
      if (n === 1) return [{ update_id: 41 }, { update_id: 42 }];
      if (n === 2) throw Object.assign(new client.TelegramApiError('getUpdates', 'Conflict: terminated by other getUpdates request', 409));
      return new Promise((_r, reject) => opts.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
    });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      expect(await polling.startTelegramForBoot(ON, 'development')).toBe(true);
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
