#!/usr/bin/env node
// Points the Telegram bot at this API's webhook (Phase TG1, production). Dry run by default:
// prints what it would set and the bot's current webhook (getWebhookInfo). With --confirm it
// calls setWebhook with url=<API_URL>/api/webhooks/telegram, the secret token, and
// allowed_updates ["message","callback_query"], then prints getWebhookInfo again.
//
//   node scripts/telegram-set-webhook.js --url https://api.example.com            (dry run)
//   node scripts/telegram-set-webhook.js --url https://api.example.com --confirm  (apply)
//
// Reads HACA_TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET from apps/api/.env or the environment;
// --url falls back to API_URL. Never prints the token or the secret.
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ALLOWED_UPDATES = ['message', 'callback_query'];

function argValue(argv, name) {
  const i = argv.indexOf(name);
  if (i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--')) return argv[i + 1];
  const eq = argv.find((a) => a.startsWith(`${name}=`));
  return eq ? eq.slice(name.length + 1) : undefined;
}

/** The webhook address for an API base URL (https only). Throws on anything else. */
export function webhookUrlFor(apiUrl) {
  let url;
  try {
    url = new URL(String(apiUrl || '').trim());
  } catch {
    throw new Error('Give the API address with --url https://… (or set API_URL).');
  }
  if (url.protocol !== 'https:') throw new Error('Telegram webhooks need an https address.');
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}/api/webhooks/telegram`;
}

/** Runs the script. Returns 0 on success, 1 on failure. `fetchImpl` and `log` are for tests. */
export async function run({ argv = process.argv.slice(2), env = process.env, fetchImpl = fetch, log = console.log } = {}) {
  const token = String(env.HACA_TELEGRAM_BOT_TOKEN || '').trim();
  const secret = String(env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  const confirm = argv.includes('--confirm');
  const clean = (text) => (token ? String(text).split(token).join('<token>') : String(text));
  try {
    if (!token) throw new Error('HACA_TELEGRAM_BOT_TOKEN is not set.');
    if (secret.length < 16 || !/^[A-Za-z0-9_-]+$/.test(secret)) {
      throw new Error('TELEGRAM_WEBHOOK_SECRET must be at least 16 characters of A-Z, a-z, 0-9, _ or -.');
    }
    const url = webhookUrlFor(argValue(argv, '--url') || env.API_URL);
    const call = async (method, body = {}) => {
      const res = await fetchImpl(`https://api.telegram.org/bot${token}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (!data?.ok) throw new Error(`${method} failed: ${data?.description || `HTTP ${res.status}`}`);
      return data.result;
    };
    const showInfo = async (label) => {
      const info = await call('getWebhookInfo');
      log(`${label}: url=${info.url || '(none)'} pending_updates=${info.pending_update_count ?? 0}${info.last_error_message ? ` last_error="${info.last_error_message}"` : ''}`);
    };

    log(`${confirm ? 'Setting' : 'Dry run. Would set'} webhook: url=${url} allowed_updates=${JSON.stringify(ALLOWED_UPDATES)} secret_token=(set, ${secret.length} characters)`);
    await showInfo('Current webhook');
    if (!confirm) {
      log('Nothing changed. Run again with --confirm to apply.');
      return 0;
    }
    await call('setWebhook', { url, secret_token: secret, allowed_updates: ALLOWED_UPDATES, drop_pending_updates: false });
    log('Webhook set.');
    await showInfo('Webhook now');
    return 0;
  } catch (err) {
    log(`Error: ${clean(err?.message || err)}`);
    return 1;
  }
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  dotenv.config({ path: path.resolve(__dirname, '../.env') });
  run().then((code) => process.exit(code));
}
