// Telegram Bot API client (Phase TG1): native fetch, no SDK. Does nothing, and logs that it did
// nothing, unless the bot is on (TELEGRAM_ENABLED=true with a token). Never logs the token: it
// is part of every request URL, so any error text is cleaned before it is logged or thrown.
import { env } from '../../config/env.js';
import { logger } from '../../lib/logger.js';

const API_BASE = 'https://api.telegram.org';
const DEFAULT_TIMEOUT_MS = 10_000;

let testEnabled = null;

/** True when the bot is switched on and has a token. Tests switch it with setTelegramEnabledForTests. */
export function telegramEnabled() {
  if (testEnabled !== null) return testEnabled;
  return env.TELEGRAM_ENABLED === 'true' && Boolean(String(env.HACA_TELEGRAM_BOT_TOKEN || '').trim());
}

/** Tests only: turn the bot on or off (null returns to the settings). The client itself is mocked there. */
export function setTelegramEnabledForTests(value) {
  if (process.env.NODE_ENV !== 'test') throw new Error('Telegram can only be switched on this way in tests');
  testEnabled = value;
}

/** Anything shaped like a bot token (digits:secret), whichever bot it belongs to. */
const TOKEN_SHAPE = /\d{5,}:[A-Za-z0-9_-]{30,}/g;

/** The text with the bot token (the configured one, and anything shaped like one) taken out. */
export function withoutToken(text) {
  const token = String(env.HACA_TELEGRAM_BOT_TOKEN || '').trim();
  const s = String(text ?? '');
  return (token ? s.split(token).join('<token>') : s).replace(TOKEN_SHAPE, '<token>');
}

export class TelegramApiError extends Error {
  constructor(method, description, errorCode) {
    super(`Telegram ${method} failed: ${withoutToken(description)}`);
    this.name = 'TelegramApiError';
    this.method = method;
    this.errorCode = errorCode ?? null;
  }
}

/**
 * Calls a Bot API method with a JSON body. Returns the method's `result`. Throws TelegramApiError
 * when Telegram answers ok:false or the request fails. Returns null (and sends nothing) when the
 * bot is off. Tests never reach the network, whatever the settings.
 */
export async function callApi(method, body = {}, { timeoutMs = DEFAULT_TIMEOUT_MS, signal } = {}) {
  if (!telegramEnabled()) {
    logger.debug({ method }, '[Telegram] Bot is off; nothing sent');
    return null;
  }
  if (process.env.NODE_ENV === 'test') {
    throw new TelegramApiError(method, 'the real Telegram API is never called in tests', null);
  }
  const token = String(env.HACA_TELEGRAM_BOT_TOKEN).trim();
  const signals = [AbortSignal.timeout(timeoutMs), signal].filter(Boolean);
  let res;
  try {
    res = await fetch(`${API_BASE}/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: signals.length > 1 ? AbortSignal.any(signals) : signals[0],
    });
  } catch (err) {
    throw new TelegramApiError(method, err?.name === 'AbortError' || err?.name === 'TimeoutError' ? 'request aborted or timed out' : err?.message || 'request failed', null);
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    // Not JSON: reported below with the HTTP status.
  }
  if (!res.ok || !data?.ok) {
    throw new TelegramApiError(method, data?.description || `HTTP ${res.status}`, data?.error_code ?? res.status);
  }
  return data.result;
}

/**
 * Sends a plain-text message (no parse mode, so names and topics need no escaping).
 * `inlineKeyboard`: rows of buttons, each { text, callback_data } or { text, url }.
 */
export async function sendMessage(chatId, text, inlineKeyboard) {
  const body = { chat_id: chatId, text, disable_web_page_preview: true };
  const rows = (inlineKeyboard || []).filter((row) => Array.isArray(row) && row.length);
  if (rows.length) body.reply_markup = { inline_keyboard: rows };
  return callApi('sendMessage', body);
}

/** Ends the button's loading state, with an optional short toast. */
export async function answerCallbackQuery(callbackQueryId, text) {
  return callApi('answerCallbackQuery', { callback_query_id: callbackQueryId, ...(text ? { text } : {}) });
}
