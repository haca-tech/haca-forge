// Phase TG1: scripts/telegram-set-webhook.js. Dry run by default (reads getWebhookInfo, sets
// nothing); --confirm calls setWebhook with the webhook URL, secret and allowed updates. Never
// prints the token or the secret. A fake fetch: no network.
import { describe, it, expect } from 'vitest';
import { run, webhookUrlFor, ALLOWED_UPDATES } from '../scripts/telegram-set-webhook.js';

const TOKEN = '123456:test-token-value-not-real-abcdefghijk';
const SECRET = 'test_secret_value_0123456789';

function fakeTelegram() {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const method = url.split('/').pop();
    calls.push({ url, method, body: JSON.parse(init.body) });
    const result = method === 'getWebhookInfo' ? { url: '', pending_update_count: 0 } : true;
    return { status: 200, json: async () => ({ ok: true, result }) };
  };
  return { calls, fetchImpl };
}

describe('telegram-set-webhook script', () => {
  it('builds the webhook URL from an https API address only', () => {
    expect(webhookUrlFor('https://api.example.com')).toBe('https://api.example.com/api/webhooks/telegram');
    expect(webhookUrlFor('https://api.example.com/')).toBe('https://api.example.com/api/webhooks/telegram');
    expect(() => webhookUrlFor('http://api.example.com')).toThrow(/https/);
    expect(() => webhookUrlFor('')).toThrow(/--url/);
  });

  it('dry run: reads the current webhook, sets nothing, prints neither token nor secret', async () => {
    const { calls, fetchImpl } = fakeTelegram();
    const lines = [];
    const code = await run({ argv: ['--url', 'https://api.example.com'], env: { HACA_TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_WEBHOOK_SECRET: SECRET }, fetchImpl, log: (l) => lines.push(l) });
    expect(code).toBe(0);
    expect(calls.map((c) => c.method)).toEqual(['getWebhookInfo']);
    expect(lines.join('\n')).toMatch(/Dry run/);
    expect(lines.join('\n')).not.toContain(TOKEN);
    expect(lines.join('\n')).not.toContain(SECRET);
  });

  it('--confirm sets the webhook with the secret and allowed updates', async () => {
    const { calls, fetchImpl } = fakeTelegram();
    const lines = [];
    const code = await run({ argv: ['--url=https://api.example.com', '--confirm'], env: { HACA_TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_WEBHOOK_SECRET: SECRET }, fetchImpl, log: (l) => lines.push(l) });
    expect(code).toBe(0);
    expect(calls.map((c) => c.method)).toEqual(['getWebhookInfo', 'setWebhook', 'getWebhookInfo']);
    expect(calls[1].body).toEqual({ url: 'https://api.example.com/api/webhooks/telegram', secret_token: SECRET, allowed_updates: ALLOWED_UPDATES, drop_pending_updates: false });
    expect(lines.join('\n')).not.toContain(TOKEN);
    expect(lines.join('\n')).not.toContain(SECRET);
  });

  it('refuses without a token, with a weak secret, or without a URL', async () => {
    const { calls, fetchImpl } = fakeTelegram();
    const log = () => {};
    expect(await run({ argv: ['--url', 'https://a.example.com'], env: { TELEGRAM_WEBHOOK_SECRET: SECRET }, fetchImpl, log })).toBe(1);
    expect(await run({ argv: ['--url', 'https://a.example.com'], env: { HACA_TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_WEBHOOK_SECRET: 'short' }, fetchImpl, log })).toBe(1);
    expect(await run({ argv: [], env: { HACA_TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_WEBHOOK_SECRET: SECRET }, fetchImpl, log })).toBe(1);
    expect(calls).toHaveLength(0);
  });
});
