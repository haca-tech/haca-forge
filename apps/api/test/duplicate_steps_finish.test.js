// Bug: duplicate workflow steps, finishing points.
// 1. With the one-step-per-stage index, POST and PATCH /api/work answer a duplicate step with a
//    clear 409 ("This work already has a <stage> step."); other duplicate errors are unchanged.
// 2. Nothing that runs later (the index sync script, the startup index build) drops the index,
//    although it is not declared in the schema.
// 3. A workflow change approved while another call is creating the row's steps is refused with a
//    friendly 409 STEPS_IN_PROGRESS, nothing is changed, and trying again works.
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { Person } from '../src/modules/people/model.js';
import { WorkItem, ONE_STEP_PER_STAGE_INDEX } from '../src/modules/workItems/model.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { CalendarPlan } from '../src/modules/calendar/plan.model.js';
import { Notification } from '../src/modules/notifications/model.js';
import { seedReferenceData } from '../src/modules/referenceData/service.js';
import { stepAlreadyExistsError } from '../src/modules/workItems/controller.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { stageClaimSettings, claimRowSteps, releaseRowSteps } from '../src/modules/calendar/plan.service.js';
import { syncIndexes } from '../scripts/sync-indexes.js';
import { jobRoleFor } from './fixtures/jobRoles.js';

const TAG = 'DUPFINISH';
const DOMAIN = '@dup-finish-test.com';
const EMAIL = /@dup-finish-test\.com$/;
const INDEX = ONE_STEP_PER_STAGE_INDEX.options.name;

describe('Duplicate workflow steps: finishing points', () => {
  const P = {};
  const as = (k) => ({ Authorization: `Bearer ${jwt.sign({ userId: String(P[k]._id), role: P[k].role, email: P[k].email }, env.JWT_SECRET, { expiresIn: '1h' })}` });
  const person = async (key, role, extra = {}) =>
    (P[key] = await Person.create({ name: `${TAG} ${key}`, email: `${key}${DOMAIN}`, role, status: 'active', ...extra }));
  const indexNames = async () => (await WorkItem.collection.indexes()).map((i) => i.name);

  const cleanup = async () => {
    const people = (await Person.find({ email: EMAIL }).select('_id').lean()).map((p) => p._id);
    const plans = (await CalendarPlan.find({ $or: [{ title: new RegExp(`^${TAG}`) }, { createdById: { $in: people } }] }).select('_id').lean()).map((p) => p._id);
    const pieces = (await ContentPiece.find({ $or: [{ planId: { $in: plans } }, { topic: new RegExp(`^${TAG}`) }] }).select('_id').lean()).map((p) => p._id);
    await WorkItem.deleteMany({ $or: [{ contentPieceId: { $in: pieces } }, { title: new RegExp(`^${TAG}`) }] });
    await ContentPiece.deleteMany({ _id: { $in: pieces } });
    await CalendarPlan.deleteMany({ _id: { $in: plans } });
    await Notification.deleteMany({ recipient: { $in: people } });
    await Person.deleteMany({ email: EMAIL });
  };

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGODB_URI);
    await cleanup();
    await seedReferenceData();
    await person('admin', 'admin');
    await person('cl', 'creative_lead');
    await person('sm', 'sm_manager');
    for (const [key, prefs] of [['writer', ['Script', 'Content']], ['shooter', ['Shoot']], ['editor', ['Edit']]]) {
      await person(key, 'executive', { workPreferences: prefs, jobRole: jobRoleFor(prefs) });
    }
  }, 60000);
  afterAll(async () => {
    await WorkItem.collection.dropIndex(INDEX).catch(() => {});
    await cleanup();
  }, 60000);
  afterEach(() => vi.restoreAllMocks());

  describe('1. a duplicate step answers 409 with a clear message', () => {
    let row;
    let shoot;
    const base = { title: `${TAG} step`, workType: 'Reel', deadline: '2037-05-10T00:00:00.000Z' };
    beforeAll(async () => {
      await WorkItem.collection.createIndex(ONE_STEP_PER_STAGE_INDEX.key, ONE_STEP_PER_STAGE_INDEX.options);
      const plan = await CalendarPlan.create({ code: `${TAG}-${Date.now()}`, title: `${TAG} plan`, calendar: 'sm', periodStart: new Date('2037-05-01'), periodEnd: new Date('2037-05-31'), createdById: P.sm._id });
      // A row that is not approved, so its steps' places can be patched.
      row = await ContentPiece.create({ planId: plan._id, topic: `${TAG} row`, contentType: 'Reel', type: 'Reel', pipeline: 'reel_b', needsShoot: true, postingDate: new Date('2037-05-20'), status: 'Not Started', calendar: 'sm', rowStatus: 'draft', createdById: P.sm._id });
      const res = await request(app).post('/api/work').set(as('admin')).send({ ...base, contentPieceId: String(row._id), stageKey: 'Shoot', stageOrder: 1 });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      shoot = res.body.data;
    });
    afterAll(() => WorkItem.collection.dropIndex(INDEX).catch(() => {}));

    it('POST /api/work: a second Shoot step for the row is 409 STEP_ALREADY_EXISTS; nothing is added', async () => {
      const res = await request(app).post('/api/work').set(as('admin')).send({ ...base, contentPieceId: String(row._id), stageKey: 'Shoot', stageOrder: 1 });
      expect(res.status).toBe(409);
      expect(res.body.error).toMatchObject({ code: 'STEP_ALREADY_EXISTS', message: 'This work already has a Shoot step.' });
      expect(await WorkItem.countDocuments({ contentPieceId: row._id, stageKey: 'Shoot' })).toBe(1);
      // The same path under its other mount.
      const again = await request(app).post('/api/work-items').set(as('admin')).send({ ...base, contentPieceId: String(row._id), stageKey: 'Shoot', stageOrder: 1 });
      expect([again.status, again.body.error?.code]).toEqual([409, 'STEP_ALREADY_EXISTS']);
    });

    it('PATCH /api/work/:id: moving a step onto a stage the row already has is 409; the step is unchanged', async () => {
      const edit = await request(app).post('/api/work').set(as('admin')).send({ ...base, contentPieceId: String(row._id), stageKey: 'Edit', stageOrder: 2 });
      expect(edit.status).toBe(201);
      const res = await request(app).patch(`/api/work/${edit.body.data._id}`).set(as('admin')).send({ stageKey: 'Shoot' });
      expect(res.status).toBe(409);
      expect(res.body.error).toMatchObject({ code: 'STEP_ALREADY_EXISTS', message: 'This work already has a Shoot step.' });
      expect((await WorkItem.findById(edit.body.data._id).lean()).stageKey).toBe('Edit');
      expect(String(shoot._id)).toBeTruthy();
    });

    it('other duplicate errors behave as before (the general 409 DUPLICATE_KEY)', () => {
      const other = Object.assign(new Error('E11000 duplicate key error collection: marketing_portal_test.people index: email_1 dup key: { email: "a@b.c" }'), { code: 11000, keyPattern: { email: 1 }, keyValue: { email: 'a@b.c' } });
      expect(stepAlreadyExistsError(other, {})).toBeNull();
      expect(stepAlreadyExistsError(new Error('not a duplicate'), {})).toBeNull();
      // Same keys, but another index name: not this rule either.
      const sameKeys = Object.assign(new Error('E11000 duplicate key error collection: x.workitems index: something_else dup key: { }'), { code: 11000, keyPattern: { contentPieceId: 1, stageKey: 1 } });
      expect(stepAlreadyExistsError(sameKeys, {})).toBeNull();
      const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
      errorHandler(other, { method: 'POST', originalUrl: '/api/work' }, res, () => {});
      expect([res.statusCode, res.body.error.code, res.body.error.message]).toEqual([409, 'DUPLICATE_KEY', 'A record with this email already exists']);
    });
  });

  describe('2. nothing drops the index later', () => {
    it('the index sync script (with --confirm) and the startup index build leave one_step_per_stage in place', async () => {
      await WorkItem.collection.createIndex(ONE_STEP_PER_STAGE_INDEX.key, ONE_STEP_PER_STAGE_INDEX.options);
      const lines = [];
      await syncIndexes({ confirm: true, log: (l) => lines.push(l) });
      expect(await indexNames()).toContain(INDEX);
      expect(lines.some((l) => l.includes(`KEEP    workitems ${INDEX}`))).toBe(true);
      // What the app does on startup (autoIndex): build the schema's indexes, never drop.
      await WorkItem.createIndexes();
      await WorkItem.init();
      expect(await indexNames()).toContain(INDEX);
      await WorkItem.collection.dropIndex(INDEX);
    }, 60000);
  });

  describe('3. a workflow change while the row is busy: a friendly 409, nothing changed, retry works', () => {
    it('approving the edit request is refused while another call holds the row; after it finishes, approving again works', async () => {
      const MONTH = '2037-06';
      const owners = { scriptOwnerId: String(P.writer._id), shootOwnerId: String(P.shooter._id), editOwnerId: String(P.editor._id), postingOwnerId: String(P.sm._id) };
      const created = await request(app).post('/api/calendar-plans/grid/rows').set(as('sm')).send({
        calendar: 'sm', month: MONTH,
        rows: [{ clientKey: 'wf', cells: { postingDate: '2037-06-20', topic: `${TAG} busy row`, type: 'Reel', typeExact: true, brief: 'Brief.', ...owners } }],
      });
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      const rowId = created.body.data.results[0].rowId;
      const planId = created.body.data.plan._id;
      expect((await request(app).post(`/api/calendar-plans/${planId}/submit`).set(as('sm'))).status).toBe(200);
      expect((await request(app).post(`/api/calendar-plans/${planId}/review`).set(as('cl')).send({ action: 'approve_selected', approvedRowIds: [rowId] })).status).toBe(200);
      const asked = await request(app).post('/api/calendar-plans/grid/rows').set(as('sm')).send({ calendar: 'sm', month: MONTH, planId, rows: [{ clientKey: 'r', rowId, cells: { workflow: 'Shoot + Edit' } }], reason: 'The script is not needed any more' });
      expect(asked.status, JSON.stringify(asked.body)).toBe(202);
      const before = (await WorkItem.find({ contentPieceId: rowId }).sort({ stageOrder: 1 }).lean()).map((w) => String(w._id));
      const requestVersion = (await ContentPiece.findById(rowId).lean()).pendingEdit.version;
      const decide = () => request(app).post(`/api/calendar-plans/${planId}/rows/${rowId}/edit-request/decision`).set(as('cl')).send({ action: 'approve', requestVersion });

      // Another call (for example the repair when the plan opens) is creating this row's steps.
      const busy = await claimRowSteps(rowId);
      expect(busy).toBeTruthy();
      const saved = { ...stageClaimSettings };
      Object.assign(stageClaimSettings, { waitMs: 300, pollMs: 50 });
      let refused;
      try {
        refused = await decide();
      } finally {
        Object.assign(stageClaimSettings, saved);
      }
      expect(refused.status).toBe(409);
      expect(refused.body.error).toMatchObject({ code: 'STEPS_IN_PROGRESS', message: `The work steps for "${TAG} busy row" are still being created. Try again in a moment.` });
      // Nothing changed: same steps, the old workflow, the request still waiting.
      expect((await WorkItem.find({ contentPieceId: rowId }).sort({ stageOrder: 1 }).lean()).map((w) => String(w._id))).toEqual(before);
      expect(await ContentPiece.findById(rowId).lean()).toMatchObject({ needsScript: true, pendingEdit: { status: 'pending' } });

      // The other call finishes; trying again works.
      await releaseRowSteps(busy);
      const retry = await decide();
      expect(retry.status, JSON.stringify(retry.body)).toBe(200);
      expect((await WorkItem.find({ contentPieceId: rowId }).sort({ stageOrder: 1 }).lean()).map((w) => w.stageKey)).toEqual(['Shoot', 'Edit', 'Post']);
      expect(await ContentPiece.findById(rowId).lean()).toMatchObject({ needsScript: false, pendingEdit: null, stageRepairClaimedAt: null });
    });
  });
});
