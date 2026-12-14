// Phase TG1: the Telegram bot for workers. Linking (one-time code, 10 minutes, workers only), the
// link cleared on suspension or role change, the webhook secret, private chats only, /mywork (own
// steps, grouped, locked left out), Start / Submit / Start rework / Mark as posted through the
// existing services, the delay reason for late work, and the three notices (ready, changes
// requested, approved) for linked owners only. The Telegram client is mocked: no network.
// Disposable test DB, synthetic records.
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';

vi.mock('../src/services/telegram/telegramClient.js', async (orig) => {
  const real = await orig();
  return {
    ...real,
    callApi: vi.fn(async () => null),
    sendMessage: vi.fn(async () => ({ message_id: 1 })),
    answerCallbackQuery: vi.fn(async () => true),
  };
});

const { default: mongoose } = await import('mongoose');
const { default: request } = await import('supertest');
const { default: jwt } = await import('jsonwebtoken');
const { app } = await import('../src/server.js');
const { env } = await import('../src/config/env.js');
const { connectDB } = await import('../src/config/db.js');
const { Person } = await import('../src/modules/people/model.js');
const { ContentPiece } = await import('../src/modules/calendar/contentPiece.model.js');
const { WorkItem } = await import('../src/modules/workItems/model.js');
const { Submission, Rating } = await import('../src/modules/submissions/model.js');
const { Notification } = await import('../src/modules/notifications/model.js');
const { ActivityEvent } = await import('../src/modules/activity/model.js').catch(() => ({ ActivityEvent: null }));
const client = await import('../src/services/telegram/telegramClient.js');
const { handleUpdate, MY_WORK_LIMIT } = await import('../src/services/telegram/telegramUpdateHandler.js');
const { telegramQueueIdle, setTelegramQueueOptionsForTests, acceptedTelegramJobs, clearAcceptedTelegramJobs } = await import('../src/services/telegram/telegramQueue.js');
const { resetTelegramNoticesForTests } = await import('../src/services/telegram/telegramNotify.js');
const { canUseUrlButtons, openUrlFor } = await import('../src/services/telegram/telegramSteps.js');
const { lastTelegramHandling } = await import('../src/modules/telegram/webhook.js');
const { changePersonAccess } = await import('../src/modules/accessConfig/personAccess.service.js');
const { setWorkspacesLockedForTests } = await import('../src/lib/workspaceLock.js');

const TAG = 'TG1BOT';
const DOMAIN = '@tg1-bot-test.com';
const EMAIL = /@tg1-bot-test\.com$/;
const LINK = 'https://drive.google.com/file/d/tg1-bot';
const LIVE = 'https://www.instagram.com/p/tg1bot123/';
const SECRET = 'test-only-telegram-webhook-secret';
const DAY = 864e5;
const oid = () => new mongoose.Types.ObjectId();

describe('Phase TG1: Telegram bot for workers', () => {
  const P = {};
  const CHAT = {};
  let uid = 1000;
  let chatSeq = 7_100_000;
  const as = (k) => ({ Authorization: `Bearer ${jwt.sign({ userId: String(P[k]._id), role: P[k].role, email: P[k].email }, env.JWT_SECRET, { expiresIn: '1h' })}` });

  const sent = () => client.sendMessage.mock.calls.map(([chat, text, kb]) => ({ chat: String(chat), text: String(text), kb: kb || [] }));
  const sentTo = (k) => sent().filter((m) => m.chat === String(CHAT[k]));
  const lastTo = (k) => sentTo(k).at(-1);
  const buttons = (m) => (m?.kb || []).flat();
  const say = (k, text, chatType = 'private') =>
    handleUpdate({ update_id: ++uid, message: { message_id: uid, chat: { id: CHAT[k], type: chatType }, from: { id: CHAT[k] }, text } });
  const press = (k, data, chatType = 'private') =>
    handleUpdate({ update_id: ++uid, callback_query: { id: `cb${uid}`, from: { id: CHAT[k] }, data, message: { message_id: uid, chat: { id: CHAT[k], type: chatType } } } });
  const fresh = (id) => WorkItem.findById(id).lean();
  const latest = (id) => Submission.findOne({ workItemId: id, version: { $gt: 0 } }).sort({ version: -1 }).lean();
  const chatOf = async (k) => (await Person.findById(P[k]._id).select('+telegramChatId').lean())?.telegramChatId || null;

  const mkPerson = async (k, role, jobRole = '') => {
    P[k] = await Person.create({ name: `${TAG} ${k}`, email: `${k}${DOMAIN}`, role, status: 'active', jobRole, phone: '+910000000000' });
    CHAT[k] = ++chatSeq;
  };
  const mkPiece = (topic) =>
    ContentPiece.create({ planId: oid(), topic: `${TAG} ${topic}`, contentType: 'Reel', pipeline: 'reel_a', postingDate: new Date(Date.now() + 10 * DAY), status: 'In Progress', calendar: 'sm' });
  const mkStep = (piece, stageKey, stageOrder, owner, extra = {}) =>
    WorkItem.create({
      title: `${piece.topic} ${stageKey}`,
      workType: 'Reel',
      stageKey,
      stageOrder,
      status: 'Not Started',
      calendar: 'sm',
      ownerId: P[owner]._id,
      departmentId: oid(),
      contentPieceId: piece._id,
      deadline: new Date(Date.now() + 5 * DAY),
      reviewRequired: stageKey !== 'Post',
      isLocked: false,
      ...extra,
    });

  /** Links a worker's chat the real way: link code from the API, then /start <code>. */
  const link = async (k) => {
    const res = await request(app).post('/api/me/telegram/link-code').set(as(k));
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const code = new URL(res.body.data.url).searchParams.get('start');
    await say(k, `/start ${code}`);
    expect(await chatOf(k)).toBe(String(CHAT[k]));
    return code;
  };

  const cleanup = async () => {
    const people = (await Person.find({ email: EMAIL }).select('_id').lean()).map((p) => p._id);
    const pieces = (await ContentPiece.find({ topic: new RegExp(`^${TAG}`) }).select('_id').lean()).map((p) => p._id);
    const steps = (await WorkItem.find({ contentPieceId: { $in: pieces } }).select('_id').lean()).map((s) => s._id);
    await Rating.deleteMany({ workItemId: { $in: steps } });
    await Submission.deleteMany({ workItemId: { $in: steps } });
    if (ActivityEvent) await ActivityEvent.deleteMany({ entityId: { $in: [...steps, ...steps.map(String)] } });
    await WorkItem.deleteMany({ _id: { $in: steps } });
    await ContentPiece.deleteMany({ _id: { $in: pieces } });
    await Notification.deleteMany({ recipient: { $in: people } });
    await Person.deleteMany({ email: EMAIL });
  };

  beforeAll(async () => {
    await connectDB();
    await cleanup();
    await Person.syncIndexes();
    client.setTelegramEnabledForTests(true);
    setTelegramQueueOptionsForTests({ delayMs: 0, backoffMs: 1 });
    await mkPerson('admin', 'admin');
    await mkPerson('lead', 'creative_lead');
    await mkPerson('sm', 'sm_manager');
    await mkPerson('writer', 'executive', 'Writer');
    await mkPerson('shooter', 'executive', 'Cinematographer');
    await mkPerson('shooter2', 'executive', 'Cinematographer');
    await mkPerson('editor', 'executive', 'Video Editor');
    await mkPerson('allrounder', 'executive', 'All Rounder');
    await mkPerson('poster', 'executive', 'All Rounder');
    await mkPerson('busy', 'executive', 'Writer');
    await mkPerson('late', 'executive', 'Writer');
    await mkPerson('unlinked', 'executive', 'Writer');
    await mkPerson('leaver', 'executive', 'Writer');
    await mkPerson('mover', 'executive', 'Writer');
    await mkPerson('stranger', 'executive', 'Writer');
  }, 60000);

  afterAll(async () => {
    await telegramQueueIdle();
    client.setTelegramEnabledForTests(null);
    setTelegramQueueOptionsForTests(null);
    setWorkspacesLockedForTests(null);
    await cleanup();
  }, 60000);

  beforeEach(() => {
    client.sendMessage.mockClear();
    client.answerCallbackQuery.mockClear();
    resetTelegramNoticesForTests();
    clearAcceptedTelegramJobs();
  });

  // ------------------------------------------------------------------ 1–3 linking

  describe('linking', () => {
    it('1. a worker gets a t.me deep link; other roles get 403; the bot off gives 503', async () => {
      const res = await request(app).post('/api/me/telegram/link-code').set(as('writer'));
      expect(res.status).toBe(201);
      const url = new URL(res.body.data.url);
      expect(`${url.origin}${url.pathname}`).toBe('https://t.me/HacaTestBot');
      expect(url.searchParams.get('start')).toMatch(/^[A-Za-z0-9_-]{20,64}$/);
      const ttl = new Date(res.body.data.expiresAt).getTime() - Date.now();
      expect(ttl).toBeGreaterThan(9 * 60 * 1000);
      expect(ttl).toBeLessThanOrEqual(10 * 60 * 1000);
      // Stored hashed, never as given.
      const saved = await Person.findById(P.writer._id).select('+telegramLinkCode').lean();
      expect(saved.telegramLinkCode).toMatch(/^[0-9a-f]{64}$/);
      expect(saved.telegramLinkCode).not.toBe(url.searchParams.get('start'));

      for (const k of ['admin', 'lead', 'sm']) {
        const refused = await request(app).post('/api/me/telegram/link-code').set(as(k));
        expect([k, refused.status, refused.body.error.code]).toEqual([k, 403, 'FORBIDDEN_ROLE']);
      }
      expect((await request(app).post('/api/me/telegram/link-code')).status).toBe(401);

      client.setTelegramEnabledForTests(false);
      try {
        const off = await request(app).post('/api/me/telegram/link-code').set(as('writer'));
        expect([off.status, off.body.error.code]).toEqual([503, 'TELEGRAM_UNAVAILABLE']);
        expect((await request(app).get('/api/me/telegram').set(as('writer'))).body.data).toEqual({ eligible: true, available: false, connected: false });
      } finally {
        client.setTelegramEnabledForTests(true);
      }
      expect((await request(app).get('/api/me/telegram').set(as('lead'))).body.data).toEqual({ eligible: false, available: false, connected: false });
    });

    it('2. /start with a valid code links the chat once; a used, replaced, expired or made-up code does not', async () => {
      const code = await link('writer');
      expect(lastTo('writer').text).toBe(`✅ Connected to HACA Marketing OS as ${TAG} writer. Type /mywork anytime.`);
      expect((await request(app).get('/api/me/telegram').set(as('writer'))).body.data).toEqual({ eligible: true, available: true, connected: true });

      // One-time: the same code from another chat does nothing.
      CHAT.thief = ++chatSeq;
      await handleUpdate({ update_id: ++uid, message: { message_id: 1, chat: { id: CHAT.thief, type: 'private' }, text: `/start ${code}` } });
      expect(sent().at(-1).text).toMatch(/expired or was already used/);
      expect(await Person.countDocuments({ telegramChatId: String(CHAT.thief) })).toBe(0);

      // A newer code replaces the older one.
      const first = new URL((await request(app).post('/api/me/telegram/link-code').set(as('stranger'))).body.data.url).searchParams.get('start');
      await request(app).post('/api/me/telegram/link-code').set(as('stranger'));
      await say('stranger', `/start ${first}`);
      expect(await chatOf('stranger')).toBeNull();

      // Expired.
      const old = new URL((await request(app).post('/api/me/telegram/link-code').set(as('stranger'))).body.data.url).searchParams.get('start');
      await Person.updateOne({ _id: P.stranger._id }, { $set: { telegramLinkExpiresAt: new Date(Date.now() - 1000) } });
      await say('stranger', `/start ${old}`);
      expect(lastTo('stranger').text).toMatch(/expired or was already used/);
      expect(await chatOf('stranger')).toBeNull();

      // Made up.
      await say('stranger', '/start not-a-real-code');
      expect(await chatOf('stranger')).toBeNull();
      // Not linked: any other message asks to connect from the profile.
      await say('stranger', '/mywork');
      expect(lastTo('stranger').text).toMatch(/connect from your HACA profile/);

      // Disconnect.
      await link('stranger');
      expect((await request(app).delete('/api/me/telegram').set(as('stranger'))).status).toBe(200);
      expect(await chatOf('stranger')).toBeNull();
    });

    it('2b. linking a chat again moves it to the new person (one person per chat)', async () => {
      await link('stranger');
      const code = new URL((await request(app).post('/api/me/telegram/link-code').set(as('unlinked'))).body.data.url).searchParams.get('start');
      await handleUpdate({ update_id: ++uid, message: { message_id: 1, chat: { id: CHAT.stranger, type: 'private' }, text: `/start ${code}` } });
      expect(await chatOf('unlinked')).toBe(String(CHAT.stranger));
      expect(await chatOf('stranger')).toBeNull();
      await request(app).delete('/api/me/telegram').set(as('unlinked'));
      expect(await chatOf('unlinked')).toBeNull();
    });

    it('2c. after Disconnect the same chat links again with a new code, to the same or another worker', async () => {
      await link('editor');
      expect((await request(app).delete('/api/me/telegram').set(as('editor'))).status).toBe(200);
      const gone = await Person.findById(P.editor._id).select('+telegramChatId +telegramLinkCode +telegramLinkExpiresAt +telegramPending').lean();
      for (const field of ['telegramChatId', 'telegramLinkCode', 'telegramLinkExpiresAt', 'telegramPending']) expect(field in gone, field).toBe(false);
      expect((await request(app).get('/api/me/telegram').set(as('editor'))).body.data).toEqual({ eligible: true, available: true, connected: false });
      // Unlinked chat: the bot asks to connect.
      await say('editor', '/mywork');
      expect(lastTo('editor').text).toMatch(/connect from your HACA profile/);

      // Same worker, same chat, new code.
      await link('editor');
      expect((await request(app).get('/api/me/telegram').set(as('editor'))).body.data.connected).toBe(true);

      // Disconnect again; the same chat now links to another worker (the unique index allows it).
      await request(app).delete('/api/me/telegram').set(as('editor'));
      const code = new URL((await request(app).post('/api/me/telegram/link-code').set(as('stranger'))).body.data.url).searchParams.get('start');
      await handleUpdate({ update_id: ++uid, message: { message_id: 1, chat: { id: CHAT.editor, type: 'private' }, text: `/start ${code}` } });
      expect(await Person.findById(P.stranger._id).select('+telegramChatId').lean().then((p) => p.telegramChatId)).toBe(String(CHAT.editor));
      expect(await chatOf('editor')).toBeNull();
      expect(await Person.countDocuments({ telegramChatId: String(CHAT.editor) })).toBe(1);
      await request(app).delete('/api/me/telegram').set(as('stranger'));
    });

    it('2d. the unique chat index is in place and does not block linking a chat freed by Disconnect', async () => {
      const indexes = await Person.collection.indexes();
      const chatIndex = indexes.find((i) => i.key?.telegramChatId === 1);
      expect(chatIndex).toMatchObject({ unique: true, sparse: true });
      await link('editor');
      await request(app).delete('/api/me/telegram').set(as('editor'));
      // Many unlinked people at once: the sparse unique index ignores missing values.
      expect(await Person.countDocuments({ email: EMAIL, telegramChatId: { $exists: false } })).toBeGreaterThan(5);
      await link('editor');
      await request(app).delete('/api/me/telegram').set(as('editor'));
    });

    it('3. suspension and a role change away from worker clear the link; a calendar-limit change does not', async () => {
      await link('leaver');
      await link('mover');
      await changePersonAccess(P.leaver._id, { calendarScope: ['sm'] }, P.admin);
      expect(await chatOf('leaver')).toBe(String(CHAT.leaver));
      await changePersonAccess(P.leaver._id, { status: 'suspended' }, P.admin);
      expect(await chatOf('leaver')).toBeNull();
      await changePersonAccess(P.mover._id, { role: 'sm_manager' }, P.admin);
      expect(await chatOf('mover')).toBeNull();
      // A chat whose person is gone gets the connect message, nothing else.
      await say('leaver', '/mywork');
      expect(lastTo('leaver').text).toMatch(/connect from your HACA profile/);
    });
  });

  // ------------------------------------------------------------------ 4–5 transport

  describe('webhook and chat types', () => {
    it('4. the webhook refuses a missing or wrong secret (401) and accepts the right one', async () => {
      await link('writer');
      client.sendMessage.mockClear();
      const update = { update_id: ++uid, message: { message_id: 1, chat: { id: CHAT.writer, type: 'private' }, text: '/help' } };
      expect((await request(app).post('/api/webhooks/telegram').send(update)).status).toBe(401);
      expect((await request(app).post('/api/webhooks/telegram').set('X-Telegram-Bot-Api-Secret-Token', 'wrong').send(update)).status).toBe(401);
      expect((await request(app).post('/api/webhooks/telegram').set('X-Telegram-Bot-Api-Secret-Token', `${SECRET}x`).send(update)).status).toBe(401);
      await lastTelegramHandling();
      expect(sent()).toHaveLength(0);

      const ok = await request(app).post('/api/webhooks/telegram').set('X-Telegram-Bot-Api-Secret-Token', SECRET).send(update);
      expect([ok.status, ok.body]).toEqual([200, { ok: true }]);
      await lastTelegramHandling();
      expect(lastTo('writer').text).toMatch(/^Commands:/);
      // The same update delivered again is handled once.
      await request(app).post('/api/webhooks/telegram').set('X-Telegram-Bot-Api-Secret-Token', SECRET).send(update);
      await lastTelegramHandling();
      expect(sentTo('writer')).toHaveLength(1);
    });

    it('5. group and channel chats are ignored, also for a linked person', async () => {
      const piece = await mkPiece('group chat');
      const step = await mkStep(piece, 'Script', 1, 'writer');
      await say('writer', '/mywork', 'group');
      await say('writer', '/mywork', 'supergroup');
      await press('writer', `s:${step._id}`, 'group');
      await handleUpdate({ update_id: ++uid, channel_post: { chat: { id: CHAT.writer, type: 'channel' }, text: '/mywork' } });
      expect(sent()).toHaveLength(0);
      expect((await fresh(step._id)).status).toBe('Not Started');
    });
  });

  // ------------------------------------------------------------------ 6 /mywork

  describe('/mywork', () => {
    it("6. lists only the caller's steps, grouped, without locked steps, with the waiting count only", async () => {
      await link('allrounder');
      const a = await mkPiece('mywork A');
      const b = await mkPiece('mywork B');
      const c = await mkPiece('mywork C');
      const d = await mkPiece('mywork D');
      const ready = await mkStep(a, 'Script', 1, 'allrounder');
      const progress = await mkStep(b, 'Script', 1, 'allrounder', { status: 'In Progress', startedAt: new Date() });
      await mkStep(b, 'Shoot', 2, 'allrounder', { isLocked: true });
      const waiting = await mkStep(c, 'Script', 1, 'allrounder', { status: 'Feedback', startedAt: new Date() });
      await Submission.create({ workItemId: waiting._id, contentPieceId: c._id, stageKey: 'Script', version: 1, kind: 'link', status: 'submitted', submittedById: P.allrounder._id, submittedAt: new Date(), linkUrl: LINK });
      const changes = await mkStep(d, 'Script', 1, 'allrounder', { status: 'Feedback', startedAt: new Date(), revisions: 1 });
      await Submission.create({ workItemId: changes._id, contentPieceId: d._id, stageKey: 'Script', version: 1, kind: 'link', status: 'changes_requested', submittedById: P.allrounder._id, submittedAt: new Date(), linkUrl: LINK });
      const other = await mkPiece('mywork someone else');
      await mkStep(other, 'Script', 1, 'writer');

      await say('allrounder', '/mywork');
      const m = lastTo('allrounder');
      expect(m.text).toContain('▶ READY TO START');
      expect(m.text).toContain('⏳ IN PROGRESS');
      expect(m.text).toContain('✏️ CHANGES REQUESTED');
      expect(m.text).toContain('🕒 WAITING FOR APPROVAL: 1 step');
      const order = ['▶ READY TO START', `${TAG} mywork A – Script`, '⏳ IN PROGRESS', `${TAG} mywork B – Script`, '✏️ CHANGES REQUESTED', `${TAG} mywork D – Script`, '🕒 WAITING'].map((s) => m.text.indexOf(s));
      expect(order.every((v, i) => v >= 0 && (i === 0 || v > order[i - 1]))).toBe(true);
      expect(m.text).not.toContain('mywork C');
      expect(m.text).not.toContain('– Shoot');
      expect(m.text).not.toContain('someone else');
      expect(m.text).toMatch(/Due \d{1,2} [A-Z][a-z]{2} \d{4}/);
      expect(m.text).not.toMatch(/@|\+91|days? (late|left|ago)|hours?|rating|★|rank/i);

      const kb = buttons(m);
      expect(kb.find((b) => b.callback_data === `s:${ready._id}`)?.text).toBe('▶ Start 1');
      expect(kb.find((b) => b.callback_data === `u:${progress._id}`)?.text).toBe('✅ Submit 2');
      expect(kb.find((b) => b.callback_data === `s:${changes._id}`)?.text).toBe('▶ Start rework 3');
      expect(kb.some((b) => String(b.callback_data || '').includes(String(waiting._id)))).toBe(false);
      expect(kb.find((b) => b.text === '📂 Open 1')?.url).toBe(`https://portal.haca-forge.test/work/${ready._id}`);
      for (const b of kb) if (b.callback_data) expect(Buffer.byteLength(b.callback_data)).toBeLessThan(64);
    });

    it(`6b. shows at most ${MY_WORK_LIMIT} steps and says how many more there are`, async () => {
      await link('busy');
      for (let i = 0; i < 12; i++) await mkStep(await mkPiece(`busy ${String(i).padStart(2, '0')}`), 'Script', 1, 'busy');
      await say('busy', '/mywork');
      const m = lastTo('busy');
      expect((m.text.match(/^\d+\. /gm) || []).length).toBe(MY_WORK_LIMIT);
      expect(m.text).toContain('…and 2 more in the portal.');
      expect(m.kb.length).toBe(MY_WORK_LIMIT);
    });

    it('6c. nothing to do: a short line; local dev (localhost) gets links as text, not URL buttons', async () => {
      await link('stranger');
      await say('stranger', '/mywork');
      expect(lastTo('stranger').text).toBe('Nothing to start or submit right now.');
      const before = env.WEB_URL;
      env.WEB_URL = 'http://localhost:5173';
      try {
        expect(canUseUrlButtons()).toBe(false);
        expect(openUrlFor({ _id: 'abc', stageKey: 'Script' })).toBe('http://localhost:5173/work/abc');
      } finally {
        env.WEB_URL = before;
      }
      expect(canUseUrlButtons()).toBe(true);
    });
  });

  // ------------------------------------------------------------------ 7–13 Start and Submit

  describe('Start and Submit', () => {
    it('7. Start sets startedAt through the existing start, for the owner only', async () => {
      await link('writer');
      const step = await mkStep(await mkPiece('start'), 'Script', 1, 'writer');
      await press('writer', `s:${step._id}`);
      expect(client.answerCallbackQuery).toHaveBeenCalled();
      const after = await fresh(step._id);
      expect(after.status).toBe('In Progress');
      expect(after.startedAt).toBeTruthy();
      const m = lastTo('writer');
      expect(m.text).toMatch(/^▶ Started\. When your work is ready, press ✅ Submit here and paste its link\./);
      expect(buttons(m).map((b) => b.text)).toEqual(['✅ Submit', '📂 Open']);
      // Pressing Start again changes nothing.
      await press('writer', `s:${step._id}`);
      expect(lastTo('writer').text).toMatch(/is already started/);
      expect((await fresh(step._id)).startedAt).toEqual(after.startedAt);
    });

    it("8. Start and Submit on another worker's step are refused and change nothing", async () => {
      await link('writer');
      await link('stranger');
      const step = await mkStep(await mkPiece('not yours'), 'Script', 1, 'writer');
      await press('stranger', `s:${step._id}`);
      expect(lastTo('stranger').text).toBe('This step is no longer assigned to you.');
      await press('stranger', `u:${step._id}`);
      expect(lastTo('stranger').text).toBe('This step is no longer assigned to you.');
      await press('stranger', `s:${oid()}`);
      expect(lastTo('stranger').text).toBe('This step is no longer assigned to you.');
      const after = await fresh(step._id);
      expect([after.status, after.startedAt ?? null]).toEqual(['Not Started', null]);
      // Made-up callback data: the help text, nothing else.
      await press('stranger', 'x:anything');
      expect(lastTo('stranger').text).toMatch(/^Commands:/);
    });

    it('9. Submit with nothing to submit is refused and the step is unchanged', async () => {
      await link('writer');
      // Workspaces locked (today): the link is asked for; "none" is refused for a Script.
      const script = await mkStep(await mkPiece('empty locked'), 'Script', 1, 'writer', { status: 'In Progress', startedAt: new Date() });
      await press('writer', `u:${script._id}`);
      expect(lastTo('writer').text).toMatch(/^✅ Paste the Google Drive link for .* – Script\./);
      await say('writer', 'none');
      expect(lastTo('writer').text).toBe('Enter a link. Paste the link again, or /cancel.');
      await say('writer', 'not a link');
      expect(lastTo('writer').text).toMatch(/^Link 1: .* Paste the link again, or \/cancel\.$/);
      expect((await fresh(script._id)).status).toBe('In Progress');
      expect(await latest(script._id)).toBeNull();
      await say('writer', '/cancel');

      // Workspaces unlocked: the saved draft is submitted; with nothing saved, "Nothing saved yet".
      setWorkspacesLockedForTests(false);
      try {
        const empty = await mkStep(await mkPiece('empty unlocked'), 'Script', 1, 'writer', { status: 'In Progress', startedAt: new Date() });
        await press('writer', `u:${empty._id}`);
        const m = lastTo('writer');
        expect(m.text).toBe('Nothing saved yet. Finish in the workspace first.');
        expect(buttons(m)).toEqual([{ text: '📂 Open', url: `https://portal.haca-forge.test/work/${empty._id}/writing-studio` }]);
        expect((await fresh(empty._id)).status).toBe('In Progress');
        expect(await latest(empty._id)).toBeNull();
      } finally {
        setWorkspacesLockedForTests(null);
      }
    });

    it('10. Submit with output → Waiting for approval (link while locked; the saved draft when unlocked)', async () => {
      await link('writer');
      const step = await mkStep(await mkPiece('submit link'), 'Script', 1, 'writer', { status: 'In Progress', startedAt: new Date() });
      await press('writer', `u:${step._id}`);
      await say('writer', LINK);
      expect(lastTo('writer').text).toBe(`✅ Submitted for review.\n${TAG} submit link – Script`);
      const after = await fresh(step._id);
      const v1 = await latest(step._id);
      expect([after.status, v1.version, v1.status, v1.linkUrl]).toEqual(['Feedback', 1, 'submitted', LINK]);
      // Waiting for approval: Submit again says so and creates nothing.
      await press('writer', `u:${step._id}`);
      expect(lastTo('writer').text).toMatch(/is already waiting for approval\.$/);
      expect((await latest(step._id)).version).toBe(1);

      setWorkspacesLockedForTests(false);
      try {
        const drafted = await mkStep(await mkPiece('submit draft'), 'Script', 1, 'writer', { status: 'In Progress', startedAt: new Date() });
        await Submission.create({ workItemId: drafted._id, contentPieceId: drafted.contentPieceId, stageKey: 'Script', version: 0, kind: 'document', status: 'draft', document: { json: { type: 'doc' }, htmlSnapshot: '<p>Saved script</p>' } });
        await press('writer', `u:${drafted._id}`);
        expect(lastTo('writer').text).toMatch(/^✅ Submitted for review\./);
        const v = await latest(drafted._id);
        expect([(await fresh(drafted._id)).status, v.version, v.document.htmlSnapshot]).toEqual(['Feedback', 1, '<p>Saved script</p>']);
      } finally {
        setWorkspacesLockedForTests(null);
      }
    });

    it('11. after changes are requested: Start rework, then resubmit from Telegram', async () => {
      await link('writer');
      const step = await mkStep(await mkPiece('rework'), 'Script', 1, 'writer', { status: 'In Progress', startedAt: new Date() });
      await press('writer', `u:${step._id}`);
      await say('writer', LINK);
      const v1 = await latest(step._id);
      const back = await request(app).post(`/api/submissions/${v1._id}/request-revision`).set(as('admin')).send({ comment: 'Tighten the hook.', rootCause: 'Technical error' });
      expect(back.status, JSON.stringify(back.body)).toBe(200);
      await telegramQueueIdle();
      const notice = lastTo('writer');
      expect(notice.text).toBe(`✏️ Changes requested on ${TAG} rework – Script.`);
      expect(notice.text).not.toContain('Tighten');
      expect(buttons(notice).map((b) => b.text)).toEqual(['▶ Start rework', '📂 Open']);

      // Submit before Start rework: told to start the rework first; nothing created.
      await press('writer', `u:${step._id}`);
      expect(lastTo('writer').text).toMatch(/Press ▶ Start rework first, then submit\./);
      await press('writer', `s:${step._id}`);
      expect((await fresh(step._id)).status).toBe('In Progress');
      await press('writer', `u:${step._id}`);
      await say('writer', `${LINK}-v2`);
      expect(lastTo('writer').text).toMatch(/^✅ Submitted for review\./);
      const v2 = await latest(step._id);
      expect([v2.version, v2.status, v2.linkUrl, (await fresh(step._id)).status]).toEqual([2, 'submitted', `${LINK}-v2`, 'Feedback']);
    });

    it('12. Post: URL asked → an invalid URL is asked again → a live URL marks it Posted; an expired question does nothing', async () => {
      // Post steps belong to SM Managers under the owner rule; this one is made directly to test the flow.
      await link('poster');
      const piece = await mkPiece('post');
      const post = await mkStep(piece, 'Post', 1, 'poster');
      await press('poster', `s:${post._id}`);
      expect(lastTo('poster').text).toMatch(/^▶ Started\. When the post is live, press 📢 Mark as posted/);
      expect(buttons(lastTo('poster'))[0]).toEqual({ text: '📢 Mark as posted', callback_data: `u:${post._id}` });

      await press('poster', `u:${post._id}`);
      expect(lastTo('poster').text).toBe(`📢 Paste the live post URL for ${TAG} post – Post.\n(/cancel to stop)`);
      await say('poster', 'my post is up');
      expect(lastTo('poster').text).toMatch(/isn't a valid https link/);
      await say('poster', 'http://www.instagram.com/p/x/');
      expect(lastTo('poster').text).toMatch(/isn't a valid https link/);
      // A homepage is not a post link (the existing rule): asked again.
      await say('poster', 'https://www.instagram.com/');
      expect(lastTo('poster').text).toMatch(/^That link can't be used: .* Paste the live post URL again, or \/cancel\.$/);
      expect((await fresh(post._id)).status).toBe('In Progress');

      await say('poster', LIVE);
      expect(lastTo('poster').text).toBe(`📢 Marked as Posted ✓\n${TAG} post – Post`);
      const after = await fresh(post._id);
      expect([after.status, after.publishedUrl, Boolean(after.postedAt)]).toEqual(['Published', LIVE, true]);
      expect((await ContentPiece.findById(piece._id).lean()).liveUrl).toBe(LIVE);

      // Expired question: the text is ignored and the help is shown.
      const post2 = await mkStep(await mkPiece('post expired'), 'Post', 1, 'poster', { status: 'In Progress', startedAt: new Date() });
      await press('poster', `u:${post2._id}`);
      await Person.updateOne({ _id: P.poster._id }, { $set: { 'telegramPending.expiresAt': new Date(Date.now() - 1000) } });
      await say('poster', LIVE);
      expect(lastTo('poster').text).toMatch(/^Commands:/);
      expect((await fresh(post2._id)).status).toBe('In Progress');
      expect((await Person.findById(P.poster._id).select('+telegramPending').lean()).telegramPending).toBeUndefined();
    });

    it("13. All Rounder: starting one step leaves the other step's startedAt untouched", async () => {
      await link('allrounder');
      const one = await mkStep(await mkPiece('ar one'), 'Script', 1, 'allrounder');
      const two = await mkStep(await mkPiece('ar two'), 'Shoot', 1, 'allrounder');
      await press('allrounder', `s:${one._id}`);
      expect((await fresh(one._id)).startedAt).toBeTruthy();
      const other = await fresh(two._id);
      expect([other.status, other.startedAt ?? null]).toEqual(['Not Started', null]);
    });

    it('13b. late: the delay reason is asked in the chat (category button, then a note) and saved', async () => {
      await link('late');
      const step = await mkStep(await mkPiece('late'), 'Script', 1, 'late', { status: 'In Progress', startedAt: new Date(Date.now() - 6 * DAY), deadline: new Date(Date.now() - 3 * DAY) });
      await press('late', `u:${step._id}`);
      await say('late', LINK);
      let m = lastTo('late');
      expect(m.text).toBe('This is past its due date, so a delay reason is needed. Choose one:');
      expect(buttons(m)[0]).toEqual({ text: 'Delayed by previous step', callback_data: `r:${step._id}:0` });
      expect(await latest(step._id)).toBeNull();
      // Typing instead of choosing: the buttons again.
      await say('late', 'because');
      expect(lastTo('late').text).toBe('Choose a delay reason with the buttons, or /cancel.');
      await press('late', `r:${step._id}:2`);
      expect(lastTo('late').text).toBe('Technical issue. Now write a short note about the delay (at least 10 characters).');
      await say('late', 'short');
      expect(lastTo('late').text).toMatch(/at least 10 characters.*Send the note again, or \/cancel\./);
      expect(await latest(step._id)).toBeNull();
      await say('late', 'The laptop died mid-draft.');
      m = lastTo('late');
      expect(m.text).toMatch(/^✅ Submitted for review\./);
      const saved = await WorkItem.findById(step._id).select('+delayReasons').lean();
      expect(saved.status).toBe('Feedback');
      expect(saved.delayReasons.at(-1)).toMatchObject({ category: 'Technical issue', note: 'The laptop died mid-draft.' });
      // No day counts in any message.
      for (const msg of sentTo('late')) expect(msg.text).not.toMatch(/\d+\s*days?/i);
      // A reason button from an old question does nothing.
      await press('late', `r:${step._id}:1`);
      expect(lastTo('late').text).toBe(TEXT_EXPIRED);
    });
  });

  // ------------------------------------------------------------------ 14–15 notices

  describe('notices', () => {
    it('14. ready, changes requested and approved are queued only for linked owners', async () => {
      await link('writer');
      await link('shooter');
      const piece = await mkPiece('notices');
      const script = await mkStep(piece, 'Script', 1, 'writer', { status: 'In Progress', startedAt: new Date() });
      const shoot = await mkStep(piece, 'Shoot', 2, 'shooter', { isLocked: true });
      await mkStep(piece, 'Edit', 3, 'editor', { isLocked: true });
      await press('writer', `u:${script._id}`);
      await say('writer', LINK);
      client.sendMessage.mockClear();
      clearAcceptedTelegramJobs();

      const v1 = await latest(script._id);
      expect((await request(app).post(`/api/submissions/${v1._id}/approve`).set(as('admin')).send({ score: 4 })).status).toBe(200);
      await telegramQueueIdle();
      expect(lastTo('writer').text).toBe(`✅ ${TAG} notices – Script approved.`);
      const ready = lastTo('shooter');
      expect(ready.text).toMatch(new RegExp(`^🎬 ${TAG} notices – Shoot is ready for you\\. Due \\d{1,2} [A-Z][a-z]{2} \\d{4}\\.$`));
      expect(buttons(ready)).toEqual([
        { text: '▶ Start', callback_data: `s:${shoot._id}` },
        { text: '📂 Open', url: `https://portal.haca-forge.test/work/${shoot._id}` },
      ]);
      expect(acceptedTelegramJobs().map((j) => [j.data.notice, j.data.recipientId]).sort()).toEqual(
        [['approved', String(P.writer._id)], ['ready', String(P.shooter._id)]].sort()
      );
      expect(sent().map((m) => m.text).join('\n')).not.toMatch(/★|rating|4/);

      // The unlinked editor: the Shoot's approval unlocks Edit, and nothing is queued for them.
      await press('shooter', `s:${shoot._id}`);
      await press('shooter', `u:${shoot._id}`);
      await say('shooter', 'none');
      clearAcceptedTelegramJobs();
      const sv = await latest(shoot._id);
      expect((await request(app).post(`/api/submissions/${sv._id}/approve`).set(as('admin')).send({ score: 5 })).status).toBe(200);
      await telegramQueueIdle();
      expect(acceptedTelegramJobs().map((j) => j.data.notice)).toEqual(['approved']);
      expect(acceptedTelegramJobs().every((j) => j.data.recipientId === String(P.shooter._id))).toBe(true);
      expect(await Notification.countDocuments({ recipient: P.editor._id, type: 'stage_unlocked' })).toBe(1);

      // The bot off: no jobs at all.
      client.setTelegramEnabledForTests(false);
      try {
        clearAcceptedTelegramJobs();
        const p2 = await mkPiece('notices off');
        const s2 = await mkStep(p2, 'Script', 1, 'writer', { status: 'Feedback', startedAt: new Date() });
        const sub = await Submission.create({ workItemId: s2._id, contentPieceId: p2._id, stageKey: 'Script', version: 1, kind: 'link', status: 'submitted', submittedById: P.writer._id, submittedAt: new Date(), linkUrl: LINK });
        expect((await request(app).post(`/api/submissions/${sub._id}/approve`).set(as('admin')).send({ score: 4 })).status).toBe(200);
        expect(acceptedTelegramJobs()).toEqual([]);
      } finally {
        client.setTelegramEnabledForTests(true);
      }
    });

    it("14b. a failed send is retried (3 tries) and never fails the action that caused it", async () => {
      await link('writer');
      client.sendMessage.mockClear();
      const step = await mkStep(await mkPiece('retry'), 'Script', 1, 'writer', { status: 'Feedback', startedAt: new Date() });
      const sub = await Submission.create({ workItemId: step._id, contentPieceId: step.contentPieceId, stageKey: 'Script', version: 1, kind: 'link', status: 'submitted', submittedById: P.writer._id, submittedAt: new Date(), linkUrl: LINK });
      client.sendMessage.mockRejectedValueOnce(new Error('network down')).mockRejectedValueOnce(new Error('network down'));
      expect((await request(app).post(`/api/submissions/${sub._id}/approve`).set(as('admin')).send({ score: 4 })).status).toBe(200);
      await telegramQueueIdle();
      expect(sentTo('writer')).toHaveLength(3);
      client.sendMessage.mockClear();
      client.sendMessage.mockRejectedValue(new Error('still down'));
      try {
        const s2 = await mkStep(await mkPiece('retry 2'), 'Script', 1, 'writer', { status: 'Feedback', startedAt: new Date() });
        const sub2 = await Submission.create({ workItemId: s2._id, contentPieceId: s2.contentPieceId, stageKey: 'Script', version: 1, kind: 'link', status: 'submitted', submittedById: P.writer._id, submittedAt: new Date(), linkUrl: LINK });
        expect((await request(app).post(`/api/submissions/${sub2._id}/approve`).set(as('admin')).send({ score: 4 })).status).toBe(200);
        await telegramQueueIdle();
        expect(sentTo('writer')).toHaveLength(3);
        expect((await fresh(s2._id)).status).toBe('Approved');
      } finally {
        client.sendMessage.mockReset();
        client.sendMessage.mockResolvedValue({ message_id: 1 });
      }
    });

    it("15. reassigned: the old owner's buttons are refused; the new owner gets the ready notice", async () => {
      await link('shooter');
      await link('shooter2');
      client.sendMessage.mockClear();
      const step = await mkStep(await mkPiece('reassign'), 'Shoot', 1, 'shooter');
      const res = await request(app).patch(`/api/work-items/${step._id}`).set(as('admin')).send({ ownerId: String(P.shooter2._id) });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      await telegramQueueIdle();
      const ready = lastTo('shooter2');
      expect(ready.text).toMatch(new RegExp(`^🎬 ${TAG} reassign – Shoot is ready for you\\.`));
      expect(sentTo('shooter')).toHaveLength(0);
      await press('shooter', `s:${step._id}`);
      expect(lastTo('shooter').text).toBe('This step is no longer assigned to you.');
      expect((await fresh(step._id)).status).toBe('Not Started');
      await press('shooter2', `s:${step._id}`);
      expect((await fresh(step._id)).status).toBe('In Progress');
    });
  });
});

const TEXT_EXPIRED = 'That question has expired. Press the button again to start over.';
