// Bug: duplicate workflow steps (production, January 2027 SM plan, row 30 "Data project
// presentation: student dashboard demo": Shoot, Shoot, Edit, Edit, Post, Post).
// Creating a row's steps must be safe to repeat: whatever runs at the same time, a row ends with
// exactly one step per stage of its workflow. Every reel mode and design type is covered.
// The races are forced, not hoped for: the approval's first step insert is held while the other
// request runs to the end.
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
import { ActivityEvent } from '../src/modules/activity/model.js';
import { generateStagesForApprovedRow, prepareStagesForRow, claimRowSteps, stageClaimSettings, StepsInProgressError } from '../src/modules/calendar/plan.service.js';
import { getPipelineForContent } from '@mmp/shared';
import { jobRoleFor } from './fixtures/jobRoles.js';

const TAG = 'DUPSTEPS';
const DOMAIN = '@dup-steps-test.com';
const EMAIL = /@dup-steps-test\.com$/;

const MODES = [
  { name: 'Reel, Full', f: { contentType: 'Reel', type: 'Reel', pipeline: 'reel_a', needsScript: true, needsShoot: true } },
  { name: 'Reel, Shoot + Edit', f: { contentType: 'Reel', type: 'Reel', pipeline: 'reel_b', needsScript: false, needsShoot: true } },
  { name: 'Reel, Edit only', f: { contentType: 'Reel', type: 'Reel', pipeline: 'reel_c', needsScript: false, needsShoot: false } },
  { name: 'Static Post', f: { contentType: 'Static Post', type: 'Static Post', pipeline: 'design' } },
  { name: 'Static Post, design only', f: { contentType: 'Static Post', type: 'Static Post', pipeline: 'design', needsContent: false } },
  { name: 'Carousel Post', f: { contentType: 'Carousel Post', type: 'Carousel Post', pipeline: 'design' } },
  { name: 'Story', f: { contentType: 'Story', type: 'Story', pipeline: 'design' } },
  { name: 'Print Poster', f: { contentType: 'Poster', type: 'Poster', pipeline: 'design' } },
  { name: 'Other, custom steps', f: { contentType: 'Other', type: 'Other', pipeline: 'design', customStages: ['Design', 'Post'] } },
];

/** A one-shot hold on WorkItem.create: the first insert waits until release(). */
function holdFirstStepInsert() {
  const original = WorkItem.create.bind(WorkItem);
  let release;
  let markHeld;
  const gate = new Promise((r) => (release = r));
  const held = new Promise((r) => (markHeld = r));
  let used = false;
  vi.spyOn(WorkItem, 'create').mockImplementation(async (...args) => {
    if (!used) {
      used = true;
      markHeld();
      await gate;
    }
    return original(...args);
  });
  return { held, release: () => release() };
}

describe('Duplicate workflow steps: one step per stage, whatever runs at the same time', () => {
  const P = {};
  const as = (k) => ({ Authorization: `Bearer ${jwt.sign({ userId: String(P[k]._id), role: P[k].role, email: P[k].email }, env.JWT_SECRET, { expiresIn: '1h' })}` });
  const person = async (key, role, extra = {}) =>
    (P[key] = await Person.create({ name: `${TAG} ${key}`, email: `${key}${DOMAIN}`, role, status: 'active', ...extra }));
  let seq = 0;

  async function planWithRow(mode, { rowStatus = 'submitted', rows = 1 } = {}) {
    seq += 1;
    const plan = await CalendarPlan.create({ code: `${TAG}-${seq}-${Date.now()}`, title: `${TAG} plan ${seq}`, calendar: 'sm', periodStart: new Date('2037-01-01'), periodEnd: new Date('2037-01-31'), createdById: P.sm._id });
    const made = [];
    for (let i = 1; i <= rows; i += 1) {
      made.push(
        await ContentPiece.create({
          planId: plan._id, topic: `${TAG} ${mode.name} ${seq}.${i}`, ...mode.f,
          postingDate: new Date(`2037-01-${String(17 + i).padStart(2, '0')}`), status: 'Not Started', calendar: 'sm', rowStatus,
          createdById: P.sm._id, submittedById: P.sm._id, brief: 'Brief.',
        })
      );
    }
    return { plan, row: made[0], rows: made };
  }
  const expectedStages = (mode) => getPipelineForContent(mode.f).stages;
  /** The stage keys of a row's steps, in step order. */
  const stagesOf = async (rowId) => (await WorkItem.find({ contentPieceId: rowId }).sort({ stageOrder: 1, createdAt: 1 }).select('stageKey').lean()).map((w) => w.stageKey);
  const review = (planId, body, who = 'cl') => request(app).post(`/api/calendar-plans/${planId}/review`).set(as(who)).send(body);

  const cleanup = async () => {
    const people = (await Person.find({ email: EMAIL }).select('_id').lean()).map((p) => p._id);
    const plans = (await CalendarPlan.find({ title: new RegExp(`^${TAG}`) }).select('_id').lean()).map((p) => p._id);
    const pieces = (await ContentPiece.find({ planId: { $in: plans } }).select('_id').lean()).map((p) => p._id);
    await WorkItem.deleteMany({ contentPieceId: { $in: pieces } });
    await ContentPiece.deleteMany({ _id: { $in: pieces } });
    await CalendarPlan.deleteMany({ _id: { $in: plans } });
    await Notification.deleteMany({ recipient: { $in: people } });
    await ActivityEvent.deleteMany({ entityType: 'content_piece', entityId: { $in: pieces } });
    await Person.deleteMany({ email: EMAIL });
  };
  const dropStageIndex = () => WorkItem.collection.dropIndex(ONE_STEP_PER_STAGE_INDEX.options.name).catch(() => {});

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGODB_URI);
    // The lock alone must hold: the first release goes out without the unique index.
    await dropStageIndex();
    await cleanup();
    await seedReferenceData();
    await person('cl', 'creative_lead');
    await person('cl2', 'creative_lead');
    await person('sm', 'sm_manager');
    for (const [key, prefs] of [['writer', ['Script', 'Content']], ['shooter', ['Shoot']], ['editor', ['Edit']]]) {
      await person(key, 'executive', { workPreferences: prefs, jobRole: jobRoleFor(prefs) });
    }
  }, 60000);
  afterAll(async () => {
    await dropStageIndex();
    await cleanup();
  }, 60000);
  afterEach(() => vi.restoreAllMocks());

  describe.each(MODES)('$name', (mode) => {
    it('the plan is opened while the approval is creating the steps (the production case)', async () => {
      const { plan, row } = await planWithRow(mode);
      const hold = holdFirstStepInsert();
      const approval = review(plan._id, { action: 'approve_selected', approvedRowIds: [String(row._id)] }).then((r) => r);
      await hold.held; // the row is approved; its first step is about to be written
      const opened = await request(app).get(`/api/calendar-plans/${plan._id}`).set(as('sm'));
      expect(opened.status).toBe(200);
      hold.release();
      expect((await approval).status).toBe(200);
      expect(await stagesOf(row._id)).toEqual(expectedStages(mode));
    });

    it('two step creations for the same approved row at the same moment', async () => {
      const { row } = await planWithRow(mode, { rowStatus: 'approved' });
      const a = await ContentPiece.findById(row._id);
      const b = await ContentPiece.findById(row._id);
      await Promise.allSettled([generateStagesForApprovedRow(a, P.cl), generateStagesForApprovedRow(b, P.cl)]);
      expect(await stagesOf(row._id)).toEqual(expectedStages(mode));
    });

    it('two approvals of the same row at the same moment', async () => {
      const { plan, row } = await planWithRow(mode);
      const body = { action: 'approve_selected', approvedRowIds: [String(row._id)] };
      const results = await Promise.all([review(plan._id, body, 'cl'), review(plan._id, body, 'cl2')]);
      expect(results.filter((r) => r.status === 200)).toHaveLength(1);
      expect(await stagesOf(row._id)).toEqual(expectedStages(mode));
      expect(await ActivityEvent.countDocuments({ entityType: 'content_piece', entityId: row._id, action: 'row.approved' })).toBe(1);
    });

    it('the same approval sent again (a retry)', async () => {
      const { plan, row } = await planWithRow(mode);
      const body = { action: 'approve_selected', approvedRowIds: [String(row._id)] };
      expect((await review(plan._id, body)).status).toBe(200);
      await review(plan._id, body);
      expect(await stagesOf(row._id)).toEqual(expectedStages(mode));
    });

    it('row approval and whole-plan approval together', async () => {
      const { plan, row } = await planWithRow(mode);
      const results = await Promise.all([
        review(plan._id, { action: 'approve_selected', approvedRowIds: [String(row._id)] }, 'cl'),
        review(plan._id, { action: 'approve_all' }, 'cl2'),
      ]);
      expect(results.filter((r) => r.status === 200)).toHaveLength(1);
      expect(await stagesOf(row._id)).toEqual(expectedStages(mode));
    });
  });

  it('a whole-plan approval of many rows while the plan is opened: every row gets one set', async () => {
    const mode = MODES[1]; // Reel, Shoot + Edit (the production row)
    const { plan, rows } = await planWithRow(mode, { rows: 4 });
    const hold = holdFirstStepInsert();
    const approval = review(plan._id, { action: 'approve_all' }).then((r) => r);
    await hold.held; // every row is approved; the first row's first step is about to be written
    expect((await request(app).get(`/api/calendar-plans/${plan._id}`).set(as('sm'))).status).toBe(200);
    hold.release();
    expect((await approval).status).toBe(200);
    for (const r of rows) expect(await stagesOf(r._id)).toEqual(expectedStages(mode));
  });

  // ---- Claim behaviour (no unique index in the database) ----

  /** An approved Reel, Shoot + Edit row (the production row), with a Shoot owner. */
  async function approvedReel() {
    const mode = MODES[1];
    const { plan, row } = await planWithRow(mode, { rowStatus: 'approved' });
    await ContentPiece.updateOne({ _id: row._id }, { $set: { stagePlan: [{ stageKey: 'Shoot', ownerId: P.shooter._id, ownerSource: 'manual', dueDate: new Date('2037-01-10') }] } });
    return { plan, row, mode };
  }

  it('crash after the first step, then the plan is opened: the repair adds only the missing stages and keeps the first step', async () => {
    const { plan, row, mode } = await approvedReel();
    // A crash part way: the claim was left behind (now expired) and only Shoot was written.
    const [shoot] = await (async () => {
      const piece = await ContentPiece.findById(row._id);
      const { docs } = await prepareStagesForRow(piece);
      return [await WorkItem.create(docs[0])];
    })();
    await WorkItem.updateOne({ _id: shoot._id }, { $set: { status: 'In Progress', startedAt: new Date('2026-12-31T04:48:00Z') } });
    await ContentPiece.updateOne({ _id: row._id }, { $set: { stageRepairClaimedAt: new Date(Date.now() - stageClaimSettings.ttlMs - 1000) } });

    expect((await request(app).get(`/api/calendar-plans/${plan._id}`).set(as('sm'))).status).toBe(200);
    const steps = await WorkItem.find({ contentPieceId: row._id }).sort({ stageOrder: 1 }).lean();
    expect(steps.map((w) => w.stageKey)).toEqual(expectedStages(mode));
    expect(String(steps[0]._id)).toBe(String(shoot._id));
    expect(steps[0].startedAt.toISOString()).toBe('2026-12-31T04:48:00.000Z');
    expect(steps.slice(1).every((w) => w.isLocked)).toBe(true);
    expect(await ContentPiece.findById(row._id).lean()).toMatchObject({ stagesGenerated: true, stageRepairClaimedAt: null });
    // Nobody was told twice: the first step already existed, so no new "ready to start" notice.
    expect(await Notification.countDocuments({ type: 'stage_unlocked', 'metadata.contentPieceId': row._id })).toBe(0);
  });

  it('an older row with some steps, no claim and no "steps created" flag is left exactly as it is', async () => {
    const { plan, row } = await approvedReel();
    const { docs } = await prepareStagesForRow(await ContentPiece.findById(row._id));
    const shoot = await WorkItem.create(docs[0]);
    expect((await request(app).get(`/api/calendar-plans/${plan._id}`).set(as('sm'))).status).toBe(200);
    expect((await WorkItem.find({ contentPieceId: row._id }).lean()).map((w) => String(w._id))).toEqual([String(shoot._id)]);
  });

  it('an unexpired claim: the plan page skips the row, a direct call says "still being created", nothing is written', async () => {
    const { plan, row } = await approvedReel();
    await ContentPiece.updateOne({ _id: row._id }, { $set: { stageRepairClaimedAt: new Date() } });
    expect((await request(app).get(`/api/calendar-plans/${plan._id}`).set(as('sm'))).status).toBe(200);
    expect(await WorkItem.countDocuments({ contentPieceId: row._id })).toBe(0);
    const saved = { ...stageClaimSettings };
    Object.assign(stageClaimSettings, { waitMs: 300, pollMs: 50 });
    try {
      await expect(generateStagesForApprovedRow(row._id, P.cl)).rejects.toBeInstanceOf(StepsInProgressError);
    } finally {
      Object.assign(stageClaimSettings, saved);
    }
    expect(await WorkItem.countDocuments({ contentPieceId: row._id })).toBe(0);
  });

  it('an expired claim (a crashed call) is taken over by the next repair', async () => {
    const { plan, row, mode } = await approvedReel();
    await ContentPiece.updateOne({ _id: row._id }, { $set: { stageRepairClaimedAt: new Date(Date.now() - stageClaimSettings.ttlMs - 1000) } });
    expect((await request(app).get(`/api/calendar-plans/${plan._id}`).set(as('sm'))).status).toBe(200);
    expect(await stagesOf(row._id)).toEqual(expectedStages(mode));
    expect((await ContentPiece.findById(row._id).lean()).stageRepairClaimedAt).toBeNull();
  });

  it('a slow but running creation keeps its claim past the expiry time (it is renewed before every step)', async () => {
    const { row, mode } = await approvedReel();
    const saved = { ...stageClaimSettings };
    Object.assign(stageClaimSettings, { ttlMs: 300 });
    const original = WorkItem.create.bind(WorkItem);
    vi.spyOn(WorkItem, 'create').mockImplementation(async (...a) => {
      await new Promise((r) => setTimeout(r, 200)); // each step write is slow
      return original(...a);
    });
    try {
      const running = generateStagesForApprovedRow(row._id, P.cl);
      const tries = [];
      for (let i = 0; i < 4; i += 1) {
        await new Promise((r) => setTimeout(r, 150)); // up to 600 ms: well past a 300 ms claim without renewal
        tries.push(await claimRowSteps(row._id));
      }
      expect(tries.every((c) => c === null)).toBe(true);
      expect(await running).toHaveLength(expectedStages(mode).length);
    } finally {
      Object.assign(stageClaimSettings, saved);
    }
    expect(await stagesOf(row._id)).toEqual(expectedStages(mode));
    expect((await ContentPiece.findById(row._id).lean()).stageRepairClaimedAt).toBeNull();
  });

  it('notices are sent once: the first step owner is told once although the plan was opened during the approval', async () => {
    const { plan, row } = await planWithRow(MODES[1]);
    await ContentPiece.updateOne({ _id: row._id }, { $set: { stagePlan: [{ stageKey: 'Shoot', ownerId: P.shooter._id, ownerSource: 'manual', dueDate: new Date('2037-01-10') }] } });
    const hold = holdFirstStepInsert();
    const approval = review(plan._id, { action: 'approve_selected', approvedRowIds: [String(row._id)] }).then((r) => r);
    await hold.held;
    expect((await request(app).get(`/api/calendar-plans/${plan._id}`).set(as('sm'))).status).toBe(200);
    hold.release();
    expect((await approval).status).toBe(200);
    expect(await Notification.countDocuments({ type: 'stage_unlocked', recipient: P.shooter._id, 'metadata.contentPieceId': row._id })).toBe(1);
    expect(await ActivityEvent.countDocuments({ entityType: 'content_piece', entityId: row._id, action: 'row.approved' })).toBe(1);
  });

  it('a stale copy of the row saved after the steps were created does not undo the flag or the claim', async () => {
    const { plan, row } = await planWithRow(MODES[1]);
    const stale = await ContentPiece.findById(row._id); // loaded before the approval
    expect((await review(plan._id, { action: 'approve_selected', approvedRowIds: [String(row._id)] })).status).toBe(200);
    stale.remarks = 'edited from an old copy';
    await stale.save();
    expect(await ContentPiece.findById(row._id).lean()).toMatchObject({ stagesGenerated: true, stageRepairClaimedAt: null, remarks: 'edited from an old copy' });
    // Opening the plan finds nothing to repair.
    expect((await request(app).get(`/api/calendar-plans/${plan._id}`).set(as('sm'))).status).toBe(200);
    expect(await stagesOf(row._id)).toEqual(expectedStages(MODES[1]));
  });

  it('a workflow change of an approved row while the plan is opened: one set of the new workflow', async () => {
    const MONTH = '2037-03';
    const owners = { scriptOwnerId: String(P.writer._id), shootOwnerId: String(P.shooter._id), editOwnerId: String(P.editor._id), postingOwnerId: String(P.sm._id) };
    const created = await request(app).post('/api/calendar-plans/grid/rows').set(as('sm')).send({
      calendar: 'sm', month: MONTH,
      rows: [{ clientKey: 'wf', cells: { postingDate: '2037-03-20', topic: `${TAG} workflow change`, type: 'Reel', typeExact: true, brief: 'Brief.', ...owners } }],
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const rowId = created.body.data.results[0].rowId;
    const planId = created.body.data.plan._id;
    await CalendarPlan.updateOne({ _id: planId }, { $set: { title: `${TAG} grid plan` } });
    expect((await request(app).post(`/api/calendar-plans/${planId}/submit`).set(as('sm'))).status).toBe(200);
    expect((await review(planId, { action: 'approve_selected', approvedRowIds: [rowId] })).status).toBe(200);
    expect(await stagesOf(rowId)).toEqual(['Script', 'Shoot', 'Edit', 'Post']);

    const asked = await request(app).post('/api/calendar-plans/grid/rows').set(as('sm')).send({ calendar: 'sm', month: MONTH, planId, rows: [{ clientKey: 'r', rowId, cells: { workflow: 'Shoot + Edit' } }], reason: 'The script is not needed any more' });
    expect(asked.status, JSON.stringify(asked.body)).toBe(202);
    const requestVersion = (await ContentPiece.findById(rowId).lean()).pendingEdit?.version ?? 1;

    // Hold the decision right after the old steps are removed (the row reads "no steps"), before
    // the new ones are written: the gap a plan opened at that moment could fill with its own set.
    const original = ContentPiece.updateOne.bind(ContentPiece);
    let release;
    let markHeld;
    const gate = new Promise((r) => (release = r));
    const held = new Promise((r) => (markHeld = r));
    let used = false;
    vi.spyOn(ContentPiece, 'updateOne').mockImplementation(async (filter, update, ...rest) => {
      const res = await original(filter, update, ...rest);
      if (!used && update?.$set?.stagesGenerated === false) {
        used = true;
        markHeld();
        await gate;
      }
      return res;
    });
    const editorNoticesBefore = await Notification.countDocuments({ recipient: P.editor._id, type: 'step_removed' });
    const decision = request(app).post(`/api/calendar-plans/${planId}/rows/${rowId}/edit-request/decision`).set(as('cl')).send({ action: 'approve', requestVersion }).then((r) => r);
    await held;
    expect((await request(app).get(`/api/calendar-plans/${planId}`).set(as('sm'))).status).toBe(200);
    release();
    expect((await decision).status).toBe(200);
    expect(await stagesOf(rowId)).toEqual(['Shoot', 'Edit', 'Post']);
    // The edit created the new steps itself, so its notices are right: the editor (on both
    // workflows) is not told a step was removed; the writer (old workflow only) is.
    expect(await Notification.countDocuments({ recipient: P.editor._id, type: 'step_removed' })).toBe(editorNoticesBefore);
    expect(await Notification.countDocuments({ recipient: P.writer._id, type: 'step_removed', 'metadata.contentPieceId': new mongoose.Types.ObjectId(rowId) })).toBe(1);
  });

  // ---- The unique index (prepared; built only after the data repair) ----
  describe('with the one-step-per-stage index', () => {
    beforeAll(async () => {
      await WorkItem.collection.createIndex(ONE_STEP_PER_STAGE_INDEX.key, ONE_STEP_PER_STAGE_INDEX.options);
    });
    afterAll(dropStageIndex);

    it('the database refuses a second step of the same stage for a row, and not for steps without a row', async () => {
      const { row } = await planWithRow(MODES[1], { rowStatus: 'approved' });
      await generateStagesForApprovedRow(row._id, P.cl);
      const shoot = await WorkItem.findOne({ contentPieceId: row._id, stageKey: 'Shoot' }).lean();
      const { _id, ...copy } = shoot;
      await expect(WorkItem.collection.insertOne(copy)).rejects.toMatchObject({ code: 11000 });
      const loose = { title: `${TAG} manual`, workType: 'Reel', departmentId: shoot.departmentId, deadline: new Date('2037-01-10') };
      await WorkItem.collection.insertMany([{ ...loose }, { ...loose }]);
      await WorkItem.deleteMany({ title: `${TAG} manual` });
    });

    it('when the index refuses a write, the call removes only the step ids it created itself', async () => {
      const { row } = await planWithRow(MODES[1], { rowStatus: 'approved' });
      const piece = await ContentPiece.findById(row._id);
      const { docs } = await prepareStagesForRow(piece);
      const original = WorkItem.create.bind(WorkItem);
      let foreignId = null;
      vi.spyOn(WorkItem, 'create').mockImplementation(async (...a) => {
        if (!foreignId) {
          // Another writer (outside the claim) puts in the Post step first.
          foreignId = (await WorkItem.collection.insertOne({ ...docs[2], createdAt: new Date(), updatedAt: new Date() })).insertedId;
        }
        return original(...a);
      });
      await expect(generateStagesForApprovedRow(row._id, P.cl)).rejects.toBeInstanceOf(StepsInProgressError);
      const left = await WorkItem.find({ contentPieceId: row._id }).lean();
      expect(left.map((w) => String(w._id))).toEqual([String(foreignId)]);
      expect(await ContentPiece.findById(row._id).lean()).toMatchObject({ stagesGenerated: false, stageRepairClaimedAt: null });
    });
  });
});
