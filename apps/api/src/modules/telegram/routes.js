// Telegram bot routes (Phase TG1). The webhook has no session (its secret header is the check);
// the /api/me/telegram routes act on the signed-in person only, and linking is for workers only.
import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { createLinkCode, getTelegramStatus, unlinkTelegram } from '../../services/telegram/telegramLink.js';
import { receiveTelegramUpdate, verifyTelegramSecret } from './webhook.js';

const wrap = (fn, status = 200) => async (req, res, next) => {
  try {
    res.status(status).json({ success: true, data: await fn(req) });
  } catch (err) {
    next(err);
  }
};

export const telegramWebhookRouter = Router();
telegramWebhookRouter.post('/', verifyTelegramSecret, receiveTelegramUpdate);

export const telegramMeRouter = Router();
telegramMeRouter.use(authenticate);
// Whether the profile shows the Telegram row, and whether this person is connected.
telegramMeRouter.get('/', wrap((req) => getTelegramStatus(req.user)));
// A one-time t.me link (10 minutes). Workers only: other roles get 403.
telegramMeRouter.post('/link-code', wrap((req) => createLinkCode(req.user), 201));
telegramMeRouter.delete('/', wrap((req) => unlinkTelegram(req.user)));
