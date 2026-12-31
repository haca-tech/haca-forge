// The one-step-per-stage database rule, created by the app at startup (bug: duplicate workflow
// steps). Own throwaway database (marketing_portal_stepindex), dropped before and after, so the
// unique index never reaches the shared test database.
// Build: clean build, restart, two starts together, duplicates present, build refused, a different
// definition under the same name, startup never waits or fails; each status in the report and the
// Settings status route. With the rule active: plan approval, workflow change, skip step, repair and
// undo still work, and a duplicate step gets the clear 409.
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import request from 'supertest';

const DB = 'mongodb://127.0.0.1:27017/marketing_portal_stepindex';
process.env.MONGODB_URI = DB;
const { app } = await import('../src/server.js');
const { env } = await import('../src/config/env.js');
const { Person } = await import('../src/modules/people/model.js');
const { WorkItem, ONE_STEP_PER_STAGE_INDEX } = await import('../src/modules/workItems/model.js');
const { ContentPiece } = await import('../src/modules/calendar/contentPiece.model.js');
const { seedReferenceData } = await import('../src/modules/referenceData/service.js');
const idx = await import('../src/modules/workItems/stepStageIndex.js');
const { jobRoleFor } = await import('./fixtures/jobRoles.js');

const NAME = ONE_STEP_PER_STAGE_INDEX.options.name;
const BASE = '/api/admin/maintenance/duplicate-steps';
const { ObjectId } = mongoose.Types;
const P = {};
const as = (k) => ({ Authorization: `Bearer ${jwt.sign({ userId: String(P[k]._id), role: P[k].role, email: P[k].email }, env.JWT_SECRET, { expiresIn: '1h' })}` });
const quiet = () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() });
const coll = () => mongoose.connection.db.collection('workitems');
const indexes = async () => coll().indexes();
const ruleIndex = async () => (await indexes()).find((i) => i.name === NAME) || null;
const dropRule = () => coll().dropIndex(NAME).catch(() => {});
const reportIndex = async () => {
  const res = await request(app).get(`${BASE}?row=nothing-matches-this`).set(as('admin'));
  expect(res.status).toBe(200);
  return res.body.data.stepStageIndex;
};
let n = 0;
const step = (rowId, stageKey, extra = {}) => ({ _id: new ObjectId(), title: `IDX ${stageKey}`, workType: 'Reel', stageKey, stageOrder: 1, status: 'Not Started', isLocked: false, isSkipped: false, calendar: 'sm', contentPieceId: rowId, createdAt: new Date(Date.now() + (n += 1)), updatedAt: new Date(), ...extra });

describe('one-step-per-stage database rule (built by the app)', () => {
  beforeAll(async () => {
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
    await mongoose.connect(DB);
    await mongoose.connection.db.dropDatabase();
    await seedReferenceData();
    await WorkItem.init(); // the schema's indexes, as at startup (the non-unique { contentPieceId, stageKey } among them)
    const person = async (key, role, extra = {}) => (P[key] = await Person.create({ name: `IDX ${key}`, email: `${key}@stepindex.invalid`, role, status: 'active', ...extra }));
    await person('admin', 'admin');
    await person('cl', 'creative_lead');
    await person('sm', 'sm_manager');
    for (const [key, prefs] of [['writer', ['Script', 'Content']], ['shooter', ['Shoot']], ['editor', ['Edit']]]) await person(key, 'executive', { workPreferences: prefs, jobRole: jobRoleFor(prefs) });
  }, 120000);

  afterAll(async () => {
    await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
  }, 120000);

  describe('building it', () => {
    it('clean build: active, with exactly the approved definition; the non-unique index on the same keys is unchanged', async () => {
      const plain = (await indexes()).find((i) => i.name === 'contentPieceId_1_stageKey_1');
      expect(plain).toBeTruthy();
      await coll().insertMany([step(new ObjectId(), 'Script'), step(new ObjectId(), 'Script')]);
      expect(await reportIndex()).toMatchObject({ status: 'not built', reason: expect.stringMatching(/not created yet/) });
      const log = quiet();
      expect(await idx.ensureStepStageIndex({ db: mongoose.connection.db, log })).toEqual({ status: 'active', reason: null });
      const built = await ruleIndex();
      expect(built).toMatchObject({ key: ONE_STEP_PER_STAGE_INDEX.key, unique: true, partialFilterExpression: ONE_STEP_PER_STAGE_INDEX.options.partialFilterExpression });
      expect(idx.hasApprovedDefinition(built)).toBe(true);
      expect((await indexes()).find((i) => i.name === 'contentPieceId_1_stageKey_1')).toEqual(plain);
      expect(log.info).toHaveBeenCalledWith(`Database rule ${NAME}: active.`);
      expect(await reportIndex()).toMatchObject({ name: NAME, status: 'active', reason: null });
    });

    it('restart: nothing changes, still active', async () => {
      const before = await indexes();
      expect((await idx.ensureStepStageIndex({ db: mongoose.connection.db, log: quiet() })).status).toBe('active');
      expect(await indexes()).toEqual(before);
    });

    it('two instances starting together: both report active, one index', async () => {
      await dropRule();
      const [a, b] = await Promise.all([mongoose.createConnection(DB).asPromise(), mongoose.createConnection(DB).asPromise()]);
      try {
        const results = await Promise.all([idx.ensureStepStageIndex({ db: a.db, log: quiet() }), idx.ensureStepStageIndex({ db: b.db, log: quiet() })]);
        expect(results.map((r) => r.status)).toEqual(['active', 'active']);
        expect((await indexes()).filter((i) => i.name === NAME)).toHaveLength(1);
      } finally {
        await a.close();
        await b.close();
      }
    });

    it('duplicates present: not built, a clear error logged, the app carries on', async () => {
      await dropRule();
      idx.resetStepStageIndexAttempt();
      const row = new ObjectId();
      const dups = [step(row, 'Edit'), step(row, 'Edit')];
      await coll().insertMany(dups);
      const log = quiet();
      const res = await idx.ensureStepStageIndex({ db: mongoose.connection.db, log });
      expect(res).toEqual({ status: 'not built', reason: '1 row stage(s) still have more than one step; repair them first' });
      expect(log.error).toHaveBeenCalledWith(`Database rule ${NAME}: not built (1 row stage(s) still have more than one step; repair them first).`);
      expect(await ruleIndex()).toBeNull();
      expect(await reportIndex()).toMatchObject({ status: 'not built', reason: '1 row stage(s) still have more than one step' });
      const status = await request(app).get(`${BASE}/index-status`).set(as('admin'));
      expect(status.body.data).toMatchObject({ status: 'not built' });
      expect((await request(app).get(`${BASE}/index-status`).set(as('cl'))).status).toBe(403);
      await coll().deleteMany({ _id: { $in: dups.map((d) => d._id) } });
    });

    it('build refused (for example Atlas permissions): failed with the reason, nothing thrown, nothing built', async () => {
      idx.resetStepStageIndexAttempt();
      const real = mongoose.connection.db;
      const refusing = {
        databaseName: real.databaseName,
        collection: (name) => {
          const c = real.collection(name);
          return Object.assign(Object.create(c), { createIndex: async () => { throw Object.assign(new Error('not authorized on marketing_portal_stepindex to execute command { createIndexes: "workitems" } mongodb+srv://user:secret@cluster0.example.net'), { code: 13, codeName: 'Unauthorized' }); } });
        },
      };
      const log = quiet();
      const res = await idx.ensureStepStageIndex({ db: refusing, log });
      expect(res.status).toBe('failed');
      expect(res.reason).toMatch(/^the database refused the build: not authorized/);
      expect(res.reason).not.toMatch(/secret|mongodb\+srv:\/\/user/);
      expect(log.error).toHaveBeenCalled();
      expect(await ruleIndex()).toBeNull();
      expect(await reportIndex()).toMatchObject({ status: 'failed', reason: res.reason });
    });

    it('an index with this name but a different definition: reported as failed, nothing changed', async () => {
      idx.resetStepStageIndexAttempt();
      await coll().createIndex({ contentPieceId: 1, stageKey: 1, stageOrder: 1 }, { name: NAME });
      const before = await indexes();
      const log = quiet();
      const res = await idx.ensureStepStageIndex({ db: mongoose.connection.db, log });
      expect(res.status).toBe('failed');
      expect(res.reason).toMatch(/exists with a different definition.*nothing was changed/);
      expect(await indexes()).toEqual(before);
      expect(await reportIndex()).toMatchObject({ status: 'failed', reason: expect.stringMatching(/different definition/) });
      await dropRule();
    });

    it('startup never waits for it and never fails because of it', async () => {
      const src = fs.readFileSync(path.resolve(__dirname, '../src/server.js'), 'utf8');
      const start = src.slice(src.indexOf('export async function startServer'), src.indexOf('function listenWithRetry'));
      expect(start).toMatch(/\n {2}startStepStageIndexBuild\(\);/);
      expect(start).not.toMatch(/await startStepStageIndexBuild/);
      // Whatever goes wrong (even a broken connection), the background build resolves and never rejects.
      const broken = { collection: () => { throw new Error('connection closed'); } };
      await expect(idx.startStepStageIndexBuild({ db: broken, log: quiet() })).resolves.toMatchObject({ status: 'failed' });
      expect(await idx.ensureStepStageIndex({ db: broken, log: quiet() })).toMatchObject({ status: 'failed', reason: expect.stringMatching(/could not check the index: connection closed/) });
    });
  });

  describe('with the rule active, the app still works', () => {
    const MONTH = '2037-06';
    let planId;
    let rowId;

    it('undo of a repair made before the rule: the row is skipped (copies cannot be put back), nothing changed', async () => {
      await dropRule();
      const row = { _id: new ObjectId() };
      await ContentPiece.collection.insertOne({ _id: row._id, planId: new ObjectId(), topic: 'IDX doubled', contentType: 'Static Post', needsContent: false, postingDate: new Date('2037-06-10'), status: 'In Progress', calendar: 'sm', rowStatus: 'approved', stagesGenerated: true, stageRepairClaimedAt: null });
      await coll().insertMany([step(row._id, 'Design'), step(row._id, 'Design'), step(row._id, 'Post', { stageOrder: 2, isLocked: true }), step(row._id, 'Post', { stageOrder: 2, isLocked: true })]);
      const pv = await request(app).post(`${BASE}/preview`).set(as('admin')).send({ rowIds: [String(row._id)] });
      const rp = await request(app).post(`${BASE}/repair`).set(as('admin')).send({ rowIds: [String(row._id)], fingerprints: { [String(row._id)]: pv.body.data.rows[0].fingerprint } });
      expect(rp.body.data.summary).toMatchObject({ repaired: 1, stepsRemoved: 2 });
      expect((await idx.ensureStepStageIndex({ db: mongoose.connection.db, log: quiet() })).status).toBe('active');

      const before = await WorkItem.find({ contentPieceId: row._id }).lean();
      const undo = await request(app).post(`${BASE}/backups/${rp.body.data.backupId}/restore`).set(as('admin')).send({ confirm: true });
      expect(undo.status).toBe(200);
      expect(undo.body.data.rows[0]).toMatchObject({ outcome: 'skipped_rule_active', restored: 0 });
      expect(await WorkItem.find({ contentPieceId: row._id }).lean()).toEqual(before);
      // Preview and repair still run: nothing to repair.
      const again = await request(app).post(`${BASE}/preview`).set(as('admin')).send({ rowIds: [String(row._id)] });
      expect(again.body.data.rows[0].outcome).toBe('nothing_to_repair');
      const rp2 = await request(app).post(`${BASE}/repair`).set(as('admin')).send({ rowIds: [String(row._id)], fingerprints: {} });
      expect(rp2.status).toBe(200);
      expect(rp2.body.data.summary.repaired).toBe(0);
    });

    it('plan approval creates one step per stage; opening the plan adds none', async () => {
      expect(await ruleIndex()).toBeTruthy();
      const owners = { scriptOwnerId: String(P.writer._id), shootOwnerId: String(P.shooter._id), editOwnerId: String(P.editor._id), postingOwnerId: String(P.sm._id) };
      const created = await request(app).post('/api/calendar-plans/grid/rows').set(as('sm')).send({ calendar: 'sm', month: MONTH, rows: [{ clientKey: 'a', cells: { postingDate: '2037-06-20', topic: 'IDX row', type: 'Reel', typeExact: true, brief: 'Brief.', ...owners } }] });
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      rowId = created.body.data.results[0].rowId;
      planId = created.body.data.plan._id;
      expect((await request(app).post(`/api/calendar-plans/${planId}/submit`).set(as('sm'))).status).toBe(200);
      const approved = await request(app).post(`/api/calendar-plans/${planId}/review`).set(as('cl')).send({ action: 'approve_selected', approvedRowIds: [rowId] });
      expect(approved.status, JSON.stringify(approved.body)).toBe(200);
      expect((await WorkItem.find({ contentPieceId: rowId }).sort({ stageOrder: 1 }).lean()).map((w) => w.stageKey)).toEqual(['Script', 'Shoot', 'Edit', 'Post']);
      expect((await request(app).get(`/api/calendar-plans/${planId}`).set(as('cl'))).status).toBe(200);
      expect(await WorkItem.countDocuments({ contentPieceId: rowId })).toBe(4);
    });

    const decideEdit = async () => {
      const requestVersion = (await ContentPiece.findById(rowId).lean()).pendingEdit.version;
      return request(app).post(`/api/calendar-plans/${planId}/rows/${rowId}/edit-request/decision`).set(as('cl')).send({ action: 'approve', requestVersion });
    };

    it('workflow change (approved edit request) replaces the steps without a clash', async () => {
      const asked = await request(app).post('/api/calendar-plans/grid/rows').set(as('sm')).send({ calendar: 'sm', month: MONTH, planId, rows: [{ clientKey: 'r', rowId, cells: { workflow: 'Shoot + Edit' } }], reason: 'The script is not needed any more' });
      expect(asked.status, JSON.stringify(asked.body)).toBe(202);
      const res = await decideEdit();
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect((await WorkItem.find({ contentPieceId: rowId }).sort({ stageOrder: 1 }).lean()).map((w) => w.stageKey)).toEqual(['Shoot', 'Edit', 'Post']);
    });

    it('skip step (approved edit request) works', async () => {
      const asked = await request(app).patch(`/api/content-pieces/${rowId}/stages/Edit/skip`).set(as('sm')).send({ isSkipped: true, reason: 'Edited in the shoot' });
      expect(asked.status, JSON.stringify(asked.body)).toBe(202);
      const res = await decideEdit();
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect((await WorkItem.findOne({ contentPieceId: rowId, stageKey: 'Edit' }).lean()).isSkipped).toBe(true);
      expect(await WorkItem.countDocuments({ contentPieceId: rowId })).toBe(3);
    });

    it('a duplicate step gets the clear 409 and nothing is added', async () => {
      const res = await request(app).post('/api/work').set(as('admin')).send({ title: 'IDX extra', workType: 'Reel', deadline: '2037-06-15T00:00:00.000Z', contentPieceId: rowId, stageKey: 'Shoot', stageOrder: 1 });
      expect(res.status).toBe(409);
      expect(res.body.error).toMatchObject({ code: 'STEP_ALREADY_EXISTS', message: 'This work already has a Shoot step.' });
      expect(await WorkItem.countDocuments({ contentPieceId: rowId, stageKey: 'Shoot' })).toBe(1);
      expect(await reportIndex()).toMatchObject({ status: 'active' });
    });
  });
});
