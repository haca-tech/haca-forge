// SC1: a Shoot version keeps its OK shot codes and shoot done time. Validation, who reads them, and
// that they change nothing else. Disposable test DB, synthetic rows.
import { jobRoleFor } from './fixtures/jobRoles.js';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { connectDB } from '../src/config/db.js';
import { Person } from '../src/modules/people/model.js';
import { CalendarPlan } from '../src/modules/calendar/plan.model.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { WorkItem } from '../src/modules/workItems/model.js';
import { Submission } from '../src/modules/submissions/model.js';
import { Notification } from '../src/modules/notifications/model.js';
import { MediaItem } from '../src/modules/media/model.js';
import { setWorkspacesLockedForTests } from '../src/lib/workspaceLock.js';

const EMAIL = /@shoot-details-test\.com$/;
const CAL = 'sm';
const MONTH = '2033-04';
const LINK = 'https://drive.google.com/file/d/shoot-details-test';

describe('Shoot details: OK shot codes and shoot done time', () => {
  const P = {};
  const T = {};
  const as = (k) => ({ Authorization: `Bearer ${T[k]}` });
  const rows = {};
  let planId;

  const cleanup = async () => {
    const ids = (await Person.find({ email: EMAIL }).select('_id').lean()).map((p) => p._id);
    const plans = (await CalendarPlan.find({ createdById: { $in: ids } }).select('_id').lean()).map((p) => p._id);
    const steps = (await WorkItem.find({ calendarPlanId: { $in: plans } }).select('_id').lean()).map((w) => w._id);
    await MediaItem.deleteMany({ stageItemId: { $in: steps } });
    await Submission.deleteMany({ workItemId: { $in: steps } });
    await WorkItem.deleteMany({ _id: { $in: steps } });
    await ContentPiece.deleteMany({ planId: { $in: plans } });
    await CalendarPlan.deleteMany({ _id: { $in: plans } });
    await Notification.deleteMany({ recipient: { $in: ids } });
    await Person.deleteMany({ email: EMAIL });
  };
  const step = (key, stageKey) => WorkItem.findOne({ contentPieceId: rows[key], stageKey }).lean();
  const start = (who, id) => request(app).post(`/api/work/${id}/transition`).set(as(who)).send({ toStatus: 'In Progress' });
  const submit = (who, id, body) => request(app).post(`/api/work-items/${id}/submit-link`).set(as(who)).send(body);
  const latest = (id) => Submission.findOne({ workItemId: id, version: { $gt: 0 } }).sort({ version: -1 }).lean();
  const approve = (subId) => request(app).post(`/api/submissions/${subId}/approve`).set(as('lead')).send({ score: 4 });

  beforeAll(async () => {
    await connectDB();
    await cleanup();
    const mk = async (k, role, prefs = []) => {
      P[k] = await Person.create({ name: `SD ${k}`, email: `${k}@shoot-details-test.com`, role, status: 'active', workPreferences: prefs, jobRole: role === 'executive' ? jobRoleFor(prefs) : '' });
      T[k] = jwt.sign({ userId: String(P[k]._id), email: P[k].email, role }, env.JWT_SECRET, { expiresIn: '1h' });
    };
    await mk('sm', 'sm_manager');
    await mk('lead', 'creative_lead');
    await mk('writer', 'executive', ['Script', 'Content']);
    await mk('shooter', 'executive', ['Shoot']);
    await mk('editor', 'executive', ['Edit']);
    await mk('designer', 'executive', ['Design']);
    await mk('other', 'executive', ['Shoot']);

    const reelOwners = { scriptOwnerId: String(P.writer._id), shootOwnerId: String(P.shooter._id), editOwnerId: String(P.editor._id), postingOwnerId: String(P.sm._id) };
    const res = await request(app).post('/api/calendar-plans/grid/rows').set(as('sm')).send({
      calendar: CAL,
      month: MONTH,
      rows: [
        { clientKey: 'reel', cells: { postingDate: '2033-04-25', topic: 'SD reel', type: 'Reel', typeExact: true, brief: 'Reel brief', ...reelOwners } },
        { clientKey: 'reel2', cells: { postingDate: '2033-04-28', topic: 'SD reel two', type: 'Reel', typeExact: true, brief: 'Reel brief', ...reelOwners } },
        { clientKey: 'design', cells: { postingDate: '2033-04-26', topic: 'SD design', type: 'Static Post', typeExact: true, workflow: 'Design only', brief: 'Design brief', designOwnerId: String(P.designer._id), postingOwnerId: String(P.sm._id) } },
        { clientKey: 'content', cells: { postingDate: '2033-04-27', topic: 'SD content', type: 'Static Post', typeExact: true, brief: 'Content brief', contentOwnerId: String(P.writer._id), designOwnerId: String(P.designer._id), postingOwnerId: String(P.sm._id) } },
      ],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    for (const r of res.body.data.results) {
      expect(r.cellErrors, r.clientKey).toEqual({});
      rows[r.clientKey] = r.rowId;
    }
    planId = res.body.data.plan._id;
    expect((await request(app).post(`/api/calendar-plans/${planId}/submit`).set(as('sm'))).status).toBe(200);
    expect((await request(app).post(`/api/calendar-plans/${planId}/review`).set(as('lead')).send({ action: 'approve_all' })).status).toBe(200);
  });
  afterAll(cleanup);

  const ago = (minutes) => new Date(Date.now() - minutes * 60000);
  const approveScript = async (key) => {
    const script = await step(key, 'Script');
    expect((await start('writer', script._id)).status).toBe(200);
    expect((await submit('writer', script._id, { links: [LINK] })).status).toBe(201);
    expect((await approve((await latest(script._id))._id)).status).toBe(200);
  };
  const startedShoot = async (key, minutesAgo) => {
    const shoot = await step(key, 'Shoot');
    expect((await start('shooter', shoot._id)).status).toBe(200);
    await WorkItem.updateOne({ _id: shoot._id }, { $set: { startedAt: ago(minutesAgo) } });
    return shoot._id;
  };
  let shootId;

  it('other steps refuse the Shoot fields, on every submit route (400), and save nothing', async () => {
    const script = await step('reel', 'Script');
    expect((await start('writer', script._id)).status).toBe(200);
    for (const extra of [{ okShotCodes: 'A001_C004' }, { shootDoneAt: ago(1).toISOString() }]) {
      const viaLink = await submit('writer', script._id, { links: [LINK], ...extra });
      expect([viaLink.status, viaLink.body.error.code]).toEqual([400, 'SHOOT_FIELDS_ONLY']);
      const viaStudio = await request(app).post(`/api/work/${script._id}/submit`).set(as('writer')).send({ document: { htmlSnapshot: '<p>Text</p>' }, ...extra });
      expect([viaStudio.status, viaStudio.body.error.code]).toEqual([400, 'SHOOT_FIELDS_ONLY']);
      const viaRoot = await request(app).post('/api/submissions').set(as('writer')).send({ workItemId: script._id, linkUrl: LINK, ...extra });
      expect([viaRoot.status, viaRoot.body.error.code]).toEqual([400, 'SHOOT_FIELDS_ONLY']);
    }
    expect(await latest(script._id)).toBeNull();
    expect((await submit('writer', script._id, { links: [LINK] })).status).toBe(201);
    const v = await latest(script._id);
    expect(v).not.toHaveProperty('okShotCodes');
    expect(v).not.toHaveProperty('shootDoneAt');
    expect((await approve(v._id)).status).toBe(200);
    await approveScript('reel2');
    shootId = await startedShoot('reel', 180);
  });

  it('a shoot done time in the future, before the step was started, or not a date: 400', async () => {
    const future = await submit('shooter', shootId, { shootDoneAt: new Date(Date.now() + 3600000).toISOString() });
    expect([future.status, future.body.error.code]).toEqual([400, 'INVALID_SHOOT_DONE_AT']);
    expect(future.body.error.message).toMatch(/future/);
    const early = await submit('shooter', shootId, { shootDoneAt: ago(240).toISOString() });
    expect([early.status, early.body.error.code]).toEqual([400, 'INVALID_SHOOT_DONE_AT']);
    expect(early.body.error.message).toMatch(/started/);
    expect((await submit('shooter', shootId, { shootDoneAt: 'yesterday' })).status).toBe(400);
    expect(await latest(shootId)).toBeNull();
  });

  it('more than 2000 characters, or an unknown field: 400', async () => {
    const long = await submit('shooter', shootId, { okShotCodes: 'A'.repeat(2001) });
    expect([long.status, long.body.error.code]).toEqual([400, 'VALIDATION_ERROR']);
    const unknown = await submit('shooter', shootId, { shotNotes: 'x' });
    expect([unknown.status, unknown.body.error.code]).toEqual([400, 'VALIDATION_ERROR']);
    expect(await latest(shootId)).toBeNull();
  });

  it('saves the codes (trimmed, line breaks kept) and the given time with the version', async () => {
    const doneAt = ago(60).toISOString();
    const res = await submit('shooter', shootId, { okShotCodes: '  A001_C004\nA001_C007  ', shootDoneAt: doneAt });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const v = await latest(shootId);
    expect(v.okShotCodes).toBe('A001_C004\nA001_C007');
    expect(v.shootDoneAt.toISOString()).toBe(doneAt);
    // The lead reads both in Review Studio.
    const read = await request(app).get(`/api/submissions/${v._id}`).set(as('lead'));
    expect(read.body.data || read.body).toMatchObject({ okShotCodes: 'A001_C004\nA001_C007', shootDoneAt: doneAt });
  });

  it('each round keeps its own; with no time given, it is the moment of the submission', async () => {
    const v1 = await latest(shootId);
    const back = await request(app).post(`/api/submissions/${v1._id}/request-revision`).set(as('lead')).send({ comment: 'Reshoot the intro', rootCause: 'Technical error' });
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect((await start('shooter', shootId)).status).toBe(200);
    const before = Date.now();
    expect((await submit('shooter', shootId, { okShotCodes: 'A002_C001' })).status).toBe(201);
    const v2 = await latest(shootId);
    expect(v2).toMatchObject({ version: 2, okShotCodes: 'A002_C001' });
    expect(v2.shootDoneAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(v2.shootDoneAt.getTime()).toBeLessThanOrEqual(Date.now());
    expect((await Submission.findById(v1._id).lean()).okShotCodes).toBe('A001_C004\nA001_C007');
  });

  it('the editor of the same piece reads the approved version; before approval, and for anyone else, nothing', async () => {
    const v2 = await latest(shootId);
    const edit = await step('reel', 'Edit');
    const early = await request(app).get(`/api/work/${edit._id}`).set(as('editor'));
    expect(JSON.stringify(early.body)).not.toContain('A002_C001');
    expect((await request(app).get(`/api/submissions/${v2._id}`).set(as('editor'))).status).toBe(403);

    expect((await approve(v2._id)).status).toBe(200);
    const detail = await request(app).get(`/api/work/${edit._id}`).set(as('editor'));
    const entry = detail.body.data.handoff.find((e) => e.stageKey === 'Shoot');
    expect(entry).toMatchObject({ version: 2, okShotCodes: 'A002_C001', shootDoneAt: v2.shootDoneAt.toISOString() });
    expect((await request(app).get(`/api/submissions/${v2._id}`).set(as('editor'))).status).toBe(200);

    for (const url of [`/api/work/${edit._id}`, `/api/work/${shootId}`, `/api/submissions/${v2._id}`]) {
      const res = await request(app).get(url).set(as('other'));
      expect([url, res.status]).toEqual([url, 404]);
      expect(JSON.stringify(res.body)).not.toContain('A002_C001');
    }
  });

  it('the workspace routes save the details too: POST /api/submissions and submit-clips', async () => {
    const id = await startedShoot('reel2', 120);
    const doneAt = ago(30).toISOString();
    const root = await request(app).post('/api/submissions').set(as('shooter')).send({ workItemId: id, linkUrl: LINK, okShotCodes: 'B001', shootDoneAt: doneAt });
    expect(root.status, JSON.stringify(root.body)).toBe(201);
    const v1 = await latest(id);
    expect([v1.okShotCodes, v1.shootDoneAt.toISOString()]).toEqual(['B001', doneAt]);
    const back = await request(app).post(`/api/submissions/${v1._id}/request-revision`).set(as('lead')).send({ comment: 'Add a wide shot', rootCause: 'Technical error' });
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect((await start('shooter', id)).status).toBe(200);
    await MediaItem.create({ stageItemId: id, uploaderId: P.shooter._id, kind: 'video', url: LINK, title: 'Wide', status: 'uploaded' });
    setWorkspacesLockedForTests(false);
    try {
      const send = (body) => request(app).post(`/api/work/${id}/submit-clips`).set(as('shooter')).send(body);
      expect((await send({ extra: 1 })).status).toBe(400);
      expect((await send({ shootDoneAt: ago(500).toISOString() })).body.error.code).toBe('INVALID_SHOOT_DONE_AT');
      const ok = await send({ okShotCodes: 'B002' });
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    } finally {
      setWorkspacesLockedForTests(null);
    }
    const v2 = await latest(id);
    expect(v2).toMatchObject({ version: 2, okShotCodes: 'B002' });
    expect(v2.shootDoneAt).toBeInstanceOf(Date);
  });

  it('display only: moving the time changes no other value on the step, and no other API code reads it', async () => {
    const v = await latest(shootId);
    const read = async () => {
      const { data } = (await request(app).get(`/api/work/${shootId}`).set(as('lead'))).body;
      const report = (await request(app).get(`/api/work/${shootId}/delay-context`).set(as('lead'))).body;
      return JSON.parse(JSON.stringify({ data, report }, (k, value) => (['shootDoneAt', 'updatedAt'].includes(k) ? undefined : value)));
    };
    const before = await read();
    await Submission.updateOne({ _id: v._id }, { $set: { shootDoneAt: new Date('2020-01-01T00:00:00Z') } });
    expect(await read()).toEqual(before);

    const root = path.resolve(import.meta.dirname, '../src');
    const readers = fs.readdirSync(root, { recursive: true }).map(String).filter((f) => f.endsWith('.js') && fs.readFileSync(path.join(root, f), 'utf8').includes('shootDoneAt')).map((f) => f.replaceAll('\\', '/')).sort();
    expect(readers).toEqual([
      'modules/media/service.js',
      'modules/submissions/controller.js',
      'modules/submissions/model.js',
      'modules/submissions/service.js',
      'modules/submissions/shootDetails.js',
      'modules/workItems/handoff.js',
    ]);
  });
});
