// Delay reasons for late submissions (display only). A step submitted (or a Post step posted)
// after its deadline (IST days) needs a reason; on time nothing is asked or stored. The upstream
// delay is worked out by the server. Workers see only their own reasons; read-only roles see them.
// Runs in the date run too (npm run test:dates), under TZ=UTC and TZ=Asia/Kolkata.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { DELAY_REASONS, isLateSubmission, lateDays, upstreamDelay, keyToStoredDate, todayKey, addDaysKey, calculateIndividualWorkMeasures } from '@mmp/shared';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { Person } from '../src/modules/people/model.js';
import { WorkItem } from '../src/modules/workItems/model.js';
import { Submission, Rating } from '../src/modules/submissions/model.js';
import { MediaItem } from '../src/modules/media/model.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { Notification } from '../src/modules/notifications/model.js';
import { ActivityEvent } from '../src/modules/activity/model.js';
import { setWorkspacesLockedForTests } from '../src/lib/workspaceLock.js';

// /submit and submit-clips are workspace routes: open them for this file.
setWorkspacesLockedForTests(false);

const tokenFor = (u) => jwt.sign({ userId: String(u._id), role: u.role }, env.JWT_SECRET, { expiresIn: '1h' });
const DRIVE = (name) => `https://drive.google.com/file/d/${name}/view`;
const LIVE = 'https://www.instagram.com/reel/delay-reason-live/';
const REASON = { category: 'Technical issue', note: 'The render farm was down all morning' };
const day = (offset) => keyToStoredDate(addDaysKey(todayKey(), offset));

describe(`The late rule: IST days (process TZ=${process.env.TZ || 'unset'})`, () => {
  const due = keyToStoredDate('2034-05-20');
  it('due today: 23:30 IST is not late', () => {
    const now = new Date('2034-05-20T18:00:00Z'); // 23:30 IST on 20 May
    expect(isLateSubmission(due, now)).toBe(false);
    expect(lateDays(due, now)).toBe(0);
  });
  it('00:30 IST the next day is late by 1 day', () => {
    const now = new Date('2034-05-20T19:00:00Z'); // 00:30 IST on 21 May
    expect(isLateSubmission(due, now)).toBe(true);
    expect(lateDays(due, now)).toBe(1);
  });
  it('early on the due day (before 05:30 IST) is not late either', () => {
    expect(isLateSubmission(due, new Date('2034-05-19T19:00:00Z'))).toBe(false); // 00:30 IST on 20 May
  });
  it('no deadline is never late', () => {
    expect(isLateSubmission(null, new Date())).toBe(false);
  });
  it('upstream: the previous step approved after its deadline (IST days)', () => {
    const prev = { stageKey: 'Script', deadline: due, approvedAt: new Date('2034-05-23T10:00:00Z'), ownerId: { name: 'Asha Writer' } };
    expect(upstreamDelay({}, prev)).toEqual({ stageKey: 'Script', ownerName: 'Asha Writer', daysLate: 3 });
    // Approved at 23:30 IST on the due day: on time.
    expect(upstreamDelay({}, { ...prev, approvedAt: new Date('2034-05-20T18:00:00Z') })).toBeNull();
    expect(upstreamDelay({}, { ...prev, approvedAt: null })).toBeNull();
    expect(upstreamDelay({}, null)).toBeNull();
  });
});

describe('Delay reasons on every submit path', () => {
  const salt = `dly-${Date.now()}-${Math.round(Math.random() * 1e6)}`;
  const people = {};
  const pieces = [];
  const dept = new mongoose.Types.ObjectId();
  const make = (key, role) => Person.create({ name: `Dly ${key} Person`, email: `${key}.${salt}@dly.test`, role, status: 'active' }).then((p) => (people[key] = p));

  /** One piece; each step: [stageKey, owner, status, deadlineOffsetDays, extra]. */
  async function piece(contentType, stages) {
    const p = await ContentPiece.create({ planId: new mongoose.Types.ObjectId(), topic: `Dly ${contentType} ${salt}`, contentType, pipeline: contentType === 'Reel' ? 'reel_a' : 'design', postingDate: day(5), status: 'In Progress' });
    pieces.push(p._id);
    const out = {};
    let order = 1;
    for (const [stageKey, owner, status = 'In Progress', offset = -2, extra = {}] of stages) {
      out[stageKey] = await WorkItem.create({
        title: `Dly ${stageKey} ${salt}`, workType: contentType, stageKey, stageOrder: order, status, isLocked: false,
        reviewRequired: stageKey !== 'Post', contentPieceId: p._id, departmentId: dept, ownerId: people[owner]._id,
        deadline: day(offset), estimatedEffortHrs: 1,
        startedAt: status === 'Not Started' ? null : new Date(Date.now() - 3600000),
        rounds: status === 'Not Started' ? [] : [{ roundNumber: 1, startedAt: new Date(Date.now() - 3600000), intervals: [] }],
        ...extra,
      });
      order += 1;
    }
    return out;
  }
  const one = async (stageKey, owner, offset = -2) => (await piece(stageKey === 'Design' ? 'Carousel Post' : 'Reel', [[stageKey, owner, 'In Progress', offset]]))[stageKey];

  const as = (who) => ({
    post: (url, body) => request(app).post(url).set('Authorization', `Bearer ${tokenFor(people[who])}`).send(body),
    get: (url) => request(app).get(url).set('Authorization', `Bearer ${tokenFor(people[who])}`),
  });
  const reasonsOf = async (w) => (await WorkItem.findById(w._id).select('+delayReasons').lean()).delayReasons || [];
  const versions = (w) => Submission.countDocuments({ workItemId: w._id, version: { $gt: 0 } });
  const latest = (w) => Submission.findOne({ workItemId: w._id, version: { $gt: 0 } }).sort({ version: -1 });
  const clip = (w) => MediaItem.create({ stageItemId: w._id, uploadedBy: people.shooter._id, kind: 'video', url: DRIVE(`clip-${w._id}`), title: 'Dly clip', take: 1, order: 0, version: 1, status: 'uploaded' });

  // The four paths, each called with an optional delay reason.
  const PATHS = {
    'submit-link': { owner: 'editor', stage: 'Edit', ok: 201, call: (w, delayReason) => as('editor').post(`/api/work/${w._id}/submit-link`, { links: [DRIVE('cut')], delayReason }) },
    submit: { owner: 'editor', stage: 'Edit', ok: 201, call: (w, delayReason) => as('editor').post(`/api/work/${w._id}/submit`, { kind: 'video', linkUrl: DRIVE('cut'), delayReason }) },
    'submit-clips': { owner: 'shooter', stage: 'Shoot', ok: 200, prep: clip, call: (w, delayReason) => as('shooter').post(`/api/work/${w._id}/submit-clips`, { delayReason }) },
    'mark as posted': { owner: 'poster', stage: 'Post', ok: 200, call: (w, delayReason) => as('poster').post(`/api/work/${w._id}/transition`, { toStatus: 'Published', publishedUrl: LIVE, delayReason }) },
  };
  const stepFor = async (path, offset = -2) => {
    const w = await one(PATHS[path].stage, PATHS[path].owner, offset);
    if (PATHS[path].prep) await PATHS[path].prep(w);
    return w;
  };

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(env.MONGODB_URI);
    for (const [k, r] of [['writer', 'executive'], ['shooter', 'executive'], ['editor', 'executive'], ['poster', 'executive'], ['outsider', 'executive'], ['head', 'creative_lead'], ['sm', 'sm_manager'], ['exec', 'creative_head'], ['admin', 'admin']]) await make(k, r);
  });

  afterAll(async () => {
    const ids = (await WorkItem.find({ contentPieceId: { $in: pieces } }).select('_id').lean()).map((w) => w._id);
    const subs = (await Submission.find({ workItemId: { $in: ids } }).select('_id').lean()).map((s) => s._id);
    await ActivityEvent.deleteMany({ entityId: { $in: [...ids, ...subs, ...ids.map(String), ...subs.map(String)] } });
    await Rating.deleteMany({ workItemId: { $in: ids } });
    await MediaItem.deleteMany({ stageItemId: { $in: ids } });
    await Submission.deleteMany({ workItemId: { $in: ids } });
    await mongoose.connection.db.collection('revisionflags').deleteMany({ workItemId: { $in: ids } });
    await Notification.deleteMany({ recipient: { $in: Object.values(people).map((p) => p._id) } });
    await WorkItem.deleteMany({ _id: { $in: ids } });
    await ContentPiece.deleteMany({ _id: { $in: pieces } });
    await Person.deleteMany({ email: new RegExp(salt) });
  });

  for (const path of Object.keys(PATHS)) {
    describe(path, () => {
      it('late with no reason: 400 DELAY_REASON_REQUIRED, nothing saved', async () => {
        const w = await stepFor(path);
        const res = await PATHS[path].call(w);
        expect(res.status, JSON.stringify(res.body)).toBe(400);
        expect(res.body.error?.code).toBe('DELAY_REASON_REQUIRED');
        expect(res.body.error?.details?.daysLate ?? 2).toBe(2);
        const step = await WorkItem.findById(w._id).lean();
        expect(step.status).toBe('In Progress');
        expect(await versions(w)).toBe(0);
        expect(await reasonsOf(w)).toEqual([]);
      });

      it('a short note or an unknown category is refused', async () => {
        const w = await stepFor(path);
        const short = await PATHS[path].call(w, { category: 'Technical issue', note: 'too short' });
        expect(short.status).toBe(400);
        expect(short.body.error?.code).toBe('DELAY_REASON_REQUIRED');
        const bad = await PATHS[path].call(w, { category: 'Bad luck', note: 'A long enough note about it' });
        expect(bad.status).toBe(400);
        expect(bad.body.error?.code).toBe('DELAY_REASON_INVALID');
        expect(await reasonsOf(w)).toEqual([]);
      });

      it('a valid reason is stored with daysLate, the submitter and the time; one event; no notification', async () => {
        const w = await stepFor(path);
        const owner = PATHS[path].owner;
        const notesBefore = await Notification.countDocuments({ type: /delay/i });
        const res = await PATHS[path].call(w, { ...REASON, note: `  ${REASON.note}  ` });
        expect(res.status, JSON.stringify(res.body)).toBe(PATHS[path].ok);
        const [r, ...more] = await reasonsOf(w);
        expect(more).toEqual([]);
        expect(r.category).toBe(REASON.category);
        expect(r.note).toBe(REASON.note);
        expect(r.daysLate).toBe(2);
        // The fixture step is created today, after its deadline: it reached its owner 2 days late.
        expect(r.upstream).toEqual({ kind: 'arrived_late', daysLate: 2 });
        expect(String(r.submittedById)).toBe(String(people[owner]._id));
        expect(r.at).toBeTruthy();
        expect(r.kind).toBe(path === 'mark as posted' ? 'post' : 'submission');
        if (path !== 'mark as posted') expect(r.version).toBe((await latest(w)).version);
        const events = await ActivityEvent.find({ entityId: { $in: [w._id, String(w._id)] }, action: 'delay_reason_given' }).lean();
        expect(events).toHaveLength(1);
        expect(events[0].metadata.category).toBe(REASON.category);
        expect(await Notification.countDocuments({ type: /delay/i })).toBe(notesBefore);
      });

      it('on time: any reason sent is ignored and nothing is stored', async () => {
        const w = await stepFor(path, 0); // due today
        const res = await PATHS[path].call(w, REASON);
        expect(res.status, JSON.stringify(res.body)).toBe(PATHS[path].ok);
        expect(await reasonsOf(w)).toEqual([]);
        expect(await ActivityEvent.countDocuments({ entityId: { $in: [w._id, String(w._id)] }, action: 'delay_reason_given' })).toBe(0);
        const w2 = await stepFor(path, 3); // and before it
        expect((await PATHS[path].call(w2)).status).toBe(PATHS[path].ok);
      });
    });
  }

  it('the old transition submit (workspaces open) needs a reason too', async () => {
    const w = await one('Edit', 'editor');
    const res = await as('editor').post(`/api/work/${w._id}/transition`, { toStatus: 'Feedback', deliverableUrl: DRIVE('cut') });
    expect(res.status).toBe(400);
    expect(res.body.error?.code).toBe('DELAY_REASON_REQUIRED');
    const ok = await as('editor').post(`/api/work/${w._id}/transition`, { toStatus: 'Feedback', deliverableUrl: DRIVE('cut'), delayReason: REASON });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect((await reasonsOf(w)).map((r) => r.version)).toEqual([1]);
  });

  it('upstream: Script approved 3 days late is worked out by the server, ignoring the client', async () => {
    const flow = await piece('Reel', [
      ['Script', 'writer', 'Approved', -6, { approvedAt: new Date(day(-3).getTime() + 10 * 3600000) }],
      ['Shoot', 'shooter', 'In Progress', -1],
    ]);
    const ctx = await as('shooter').get(`/api/work/${flow.Shoot._id}/delay-context`);
    expect(ctx.status).toBe(200);
    expect(ctx.body.data).toMatchObject({ late: true, daysLate: 1, upstream: { stageKey: 'Script', ownerName: people.writer.name, daysLate: 3 }, lastReason: null });

    const forged = { stageKey: 'Content', ownerName: 'Someone else', daysLate: 30 };
    const res = await as('shooter').post(`/api/work/${flow.Shoot._id}/submit-link`, { links: [DRIVE('footage')], delayReason: { category: 'Delayed by previous step', note: 'The script came three days late', upstream: forged } });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const [r] = await reasonsOf(flow.Shoot);
    expect(r.category).toBe('Delayed by previous step');
    expect(r.upstream).toEqual({ stageKey: 'Script', ownerName: people.writer.name, daysLate: 3 });
  });

  it('a resubmit needs a reason again; the dialog context offers the last one; history keeps both', async () => {
    const w = await one('Edit', 'editor');
    expect((await as('editor').post(`/api/work/${w._id}/submit-link`, { links: [DRIVE('v1')], delayReason: REASON })).status).toBe(201);
    const v1 = await latest(w);
    expect((await as('head').post(`/api/submissions/${v1._id}/request-revision`, { comment: 'Trim the intro', rootCause: 'Brief unclear' })).status).toBe(200);
    expect((await as('editor').post(`/api/work/${w._id}/transition`, { toStatus: 'In Progress' })).status).toBe(200);

    const ctx = await as('editor').get(`/api/work/${w._id}/delay-context`);
    expect(ctx.body.data.lastReason).toEqual({ category: REASON.category, note: REASON.note });

    const again = await as('editor').post(`/api/work/${w._id}/submit-link`, { links: [DRIVE('v2')] });
    expect(again.status).toBe(400);
    expect(again.body.error?.code).toBe('DELAY_REASON_REQUIRED');
    const second = { category: 'Other urgent work', note: 'Two urgent posts came in first' };
    expect((await as('editor').post(`/api/work/${w._id}/submit-link`, { links: [DRIVE('v2')], delayReason: second })).status).toBe(201);
    const list = await reasonsOf(w);
    expect(list.map((r) => [r.version, r.category])).toEqual([[1, REASON.category], [2, second.category]]);
  });

  describe('Where reasons are shown, and to whom', () => {
    let flow;
    beforeAll(async () => {
      flow = await piece('Reel', [['Shoot', 'shooter', 'In Progress', -2], ['Edit', 'editor', 'Not Started', 3]]);
      expect((await as('shooter').post(`/api/work/${flow.Shoot._id}/submit-link`, { links: [DRIVE('footage')], delayReason: REASON })).status).toBe(201);
    });

    it('Review Studio: the version carries its reason (lead, read-only head, owner)', async () => {
      const sub = await latest(flow.Shoot);
      for (const who of ['head', 'exec', 'shooter']) {
        const res = await as(who).get(`/api/submissions/${sub._id}`);
        expect(res.status, who).toBe(200);
        expect(res.body.data.delayReason, who).toMatchObject({ category: REASON.category, note: REASON.note, daysLate: 2, version: 1 });
      }
    });

    it('Review Hub step panel and Work Detail show the latest reason', async () => {
      const hub = await as('head').get(`/api/review-hub/steps/${flow.Shoot._id}/timeline`);
      expect(hub.status).toBe(200);
      expect(hub.body.data.step.delayReason).toMatchObject({ category: REASON.category, note: REASON.note });
      // The owner sees it there too; another worker gets the usual 404.
      expect((await as('shooter').get(`/api/review-hub/steps/${flow.Shoot._id}/timeline`)).body.data.step.delayReason.note).toBe(REASON.note);
      expect((await as('editor').get(`/api/review-hub/steps/${flow.Shoot._id}/timeline`)).status).toBe(404);
      for (const who of ['head', 'exec', 'sm', 'shooter', 'admin']) {
        const res = await as(who).get(`/api/work/${flow.Shoot._id}`);
        expect(res.status, who).toBe(200);
        expect(res.body.data.delayReasons?.at(-1)?.note, who).toBe(REASON.note);
      }
    });

    it("a worker never sees another person's reason (Work Detail, piece stages, versions, Tracker, activity, context)", async () => {
      // The editor is on the piece (a later step).
      const detail = await as('editor').get(`/api/work/${flow.Shoot._id}`);
      expect(detail.status).toBe(200);
      expect(detail.body.data.delayReasons).toBeUndefined();
      const own = await as('editor').get(`/api/work/${flow.Edit._id}`);
      for (const s of own.body.data.pieceStages || []) expect(s.delayReasons, s.stageKey).toBeUndefined();
      const tracker = await as('editor').get('/api/content-pieces');
      const row = (tracker.body.data || []).find((p) => String(p._id) === String(flow.Shoot.contentPieceId));
      for (const s of row?.stages || []) expect(s.delayReasons, s.stageKey).toBeUndefined();
      const activity = await as('editor').get(`/api/work/${flow.Shoot._id}/activity`);
      for (const e of (activity.body.data || []).filter((x) => x.action === 'delay_reason_given')) expect(e.metadata).toEqual({});
      expect((await as('editor').get(`/api/work/${flow.Shoot._id}/delay-context`)).status).toBe(404);
      // An outsider gets the usual 404.
      expect((await as('outsider').get(`/api/work/${flow.Shoot._id}`)).status).toBe(404);
      expect((await as('outsider').get(`/api/work/${flow.Shoot._id}/delay-context`)).status).toBe(404);
      // Leadership's Tracker shows it.
      const smTracker = await as('sm').get('/api/content-pieces');
      const smRow = (smTracker.body.data || []).find((p) => String(p._id) === String(flow.Shoot.contentPieceId));
      expect(smRow.stages.find((s) => s.stageKey === 'Shoot').delayReasons.at(-1).category).toBe(REASON.category);
    });

    it('worker profile Work tab: the person and leadership see it; another worker gets 404', async () => {
      for (const who of ['shooter', 'head', 'exec']) {
        const res = await as(who).get(`/api/team/${people.shooter._id}/work`);
        expect(res.status, who).toBe(200);
        const item = res.body.data.items.find((i) => String(i._id) === String(flow.Shoot._id));
        expect(item.delayReason, who).toMatchObject({ category: REASON.category, note: REASON.note });
      }
      expect((await as('editor').get(`/api/team/${people.shooter._id}/work`)).status).toBe(404);
    });

    it('Overdue report: "Delay reason" and "Upstream delay" on the done-late rows', async () => {
      await WorkItem.updateOne({ _id: flow.Shoot._id }, { $set: { status: 'Approved', approvedAt: new Date() } });
      // The report's month is the piece's publish month.
      const month = addDaysKey(todayKey(), 5).slice(0, 7);
      const res = await as('head').get(`/api/reports/overdue?month=${month}`);
      expect(res.status).toBe(200);
      const row = res.body.data.doneLate.find((r) => String(r.stepId) === String(flow.Shoot._id));
      expect(row).toBeTruthy();
      expect(row.delayReason).toBe(`${REASON.category}: ${REASON.note}`);
      expect(row.upstreamDelay).toBe('Reached the owner 2 days after its deadline');
      // Workers have no report access.
      expect((await as('shooter').get(`/api/reports/overdue?month=${month}`)).status).toBe(403);
    });

    it('performance measures are the same with or without a reason', async () => {
      const step = await WorkItem.findById(flow.Shoot._id).lean();
      const withReason = await WorkItem.findById(flow.Shoot._id).select('+delayReasons').lean();
      expect(withReason.delayReasons.length).toBeGreaterThan(0);
      const now = new Date();
      expect(calculateIndividualWorkMeasures(withReason, now)).toEqual(calculateIndividualWorkMeasures(step, now));
    });
  });

  it('DELAY_REASONS is the fixed list', () => {
    expect(DELAY_REASONS).toEqual(['Delayed by previous step', 'Brief unclear', 'Technical issue', 'Leave / personal', 'Other urgent work', 'Other']);
  });
});
