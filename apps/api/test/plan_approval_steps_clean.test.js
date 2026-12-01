// Approving plan rows creates their work steps. If the steps cannot be created, the approval fails
// cleanly: nothing is approved, no step or notice is left behind, and the rows wait for review.
// Also: the step generator takes the plan's calendar for a row without one (it used to read an
// undefined `plan`), and the on-open repair never breaks the plan page.
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { Person } from '../src/modules/people/model.js';
import { WorkItem } from '../src/modules/workItems/model.js';
import { Department } from '../src/modules/departments/model.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { CalendarPlan } from '../src/modules/calendar/plan.model.js';
import { Notification } from '../src/modules/notifications/model.js';
import { seedReferenceData } from '../src/modules/referenceData/service.js';
import { prepareStagesForRow, repairMissingStages } from '../src/modules/calendar/plan.service.js';
import { CALENDAR_KEYS } from '@mmp/shared';

const TAG = 'STEPSCLEAN';
const DOMAIN = '@steps-clean-test.com';
const EMAIL = /@steps-clean-test\.com$/;

describe('Plan approval creates steps or approves nothing', () => {
  const P = {};
  const as = (k) => ({ Authorization: `Bearer ${jwt.sign({ userId: String(P[k]._id), role: P[k].role, email: P[k].email }, env.JWT_SECRET, { expiresIn: '1h' })}` });
  const person = async (key, role, extra = {}) =>
    (P[key] = await Person.create({ name: `${TAG} ${key}`, email: `${key}${DOMAIN}`, role, status: 'active', ...extra }));
  let seq = 0;

  async function plan(n, { rowStatus = 'submitted', calendar = 'sm' } = {}) {
    seq += 1;
    const p = await CalendarPlan.create({ code: `${TAG}-${seq}-${Date.now()}`, title: `${TAG} plan ${seq}`, calendar, periodStart: new Date('2037-07-01'), periodEnd: new Date('2037-07-31'), createdById: P.sm._id });
    const rows = [];
    for (let i = 1; i <= n; i += 1) {
      rows.push(
        await ContentPiece.create({
          planId: p._id, topic: `${TAG} row ${seq}.${i}`, contentType: 'Static Post', type: 'Static Post', pipeline: 'design',
          postingDate: new Date(`2037-07-${String(10 + i).padStart(2, '0')}`), status: 'Not Started', calendar, rowStatus,
          createdById: P.sm._id, submittedById: P.sm._id, brief: 'Brief.',
          stagePlan: [{ stageKey: 'Content', ownerId: P.writer._id, ownerSource: 'manual', dueDate: new Date(`2037-07-${String(5 + i).padStart(2, '0')}`) }],
        })
      );
    }
    return { plan: p, rows };
  }
  const rowState = async (rows) => {
    const after = await ContentPiece.find({ _id: { $in: rows.map((r) => r._id) } }).lean();
    return after.map((r) => r.rowStatus);
  };
  const stepCount = (rows) => WorkItem.countDocuments({ contentPieceId: { $in: rows.map((r) => r._id) } });
  const stepNotices = (rows) => Notification.countDocuments({ type: 'stage_unlocked', 'metadata.contentPieceId': { $in: rows.map((r) => r._id) } });

  const cleanup = async () => {
    const people = (await Person.find({ email: EMAIL }).select('_id').lean()).map((p) => p._id);
    const plans = (await CalendarPlan.find({ title: new RegExp(`^${TAG}`) }).select('_id').lean()).map((p) => p._id);
    const pieces = (await ContentPiece.find({ planId: { $in: plans } }).select('_id').lean()).map((p) => p._id);
    await WorkItem.deleteMany({ contentPieceId: { $in: pieces } });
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
    await person('writer', 'executive', { jobRole: 'Writer', workPreferences: ['Content'] });
  }, 60000);
  afterAll(cleanup, 60000);
  afterEach(() => vi.restoreAllMocks());

  it('approving works as before: every row approved, its steps created, the first owner notified', async () => {
    const { plan: p, rows } = await plan(2);
    const res = await request(app).post(`/api/calendar-plans/${p._id}/review`).set(as('cl')).send({ action: 'approve_all' });
    expect(res.status).toBe(200);
    expect(await rowState(rows)).toEqual(['approved', 'approved']);
    expect(await stepCount(rows)).toBeGreaterThan(0);
    expect(await stepNotices(rows)).toBe(2);
  });

  it('no department to put the steps in: refused before any write, rows still waiting, nothing created', async () => {
    const { plan: p, rows } = await plan(2);
    vi.spyOn(Department, 'findOne').mockResolvedValue(null);
    const res = await request(app).post(`/api/calendar-plans/${p._id}/review`).set(as('cl')).send({ action: 'approve_all' });
    expect([res.status, res.body.error.code]).toEqual([500, 'STEPS_NOT_CREATED']);
    expect(res.body.error.message).toMatch(/^Nothing was approved\. The work steps for ".+" could not be created: no department is set up/);
    expect(await rowState(rows)).toEqual(['submitted', 'submitted']);
    expect(await stepCount(rows)).toBe(0);
    expect(await stepNotices(rows)).toBe(0);
    expect((await CalendarPlan.findById(p._id).lean()).approvedAt).toBeFalsy();
    expect(await Notification.countDocuments({ recipient: P.sm._id, type: 'plan_approved', 'metadata.planId': p._id })).toBe(0);
  });

  it('a step save fails half-way through the second row: every row goes back to waiting and no step or notice remains', async () => {
    const { plan: p, rows } = await plan(2);
    const realCreate = WorkItem.create.bind(WorkItem);
    let calls = 0;
    vi.spyOn(WorkItem, 'create').mockImplementation(async (doc) => {
      calls += 1;
      // Row 1 has its steps; the second step of row 2 fails.
      if (String(doc.contentPieceId) === String(rows[1]._id) && doc.stageOrder === 2) throw new Error('database write failed');
      return realCreate(doc);
    });
    const res = await request(app).post(`/api/calendar-plans/${p._id}/review`).set(as('cl')).send({ action: 'approve_all' });
    expect(calls).toBeGreaterThan(2);
    expect([res.status, res.body.error.code]).toEqual([500, 'STEPS_NOT_CREATED']);
    expect(res.body.error.message).toMatch(/Nothing was approved\..*database write failed.*The rows are still waiting for review\./);
    expect(await rowState(rows)).toEqual(['submitted', 'submitted']);
    expect(await stepCount(rows)).toBe(0);
    expect(await stepNotices(rows)).toBe(0);
    const pieces = await ContentPiece.find({ _id: { $in: rows.map((r) => r._id) } }).lean();
    expect(pieces.map((r) => Boolean(r.stagesGenerated))).toEqual([false, false]);
    expect((await CalendarPlan.findById(p._id).lean()).approvedAt).toBeFalsy();

    // Once the problem is gone the same approval succeeds.
    vi.restoreAllMocks();
    const again = await request(app).post(`/api/calendar-plans/${p._id}/review`).set(as('cl')).send({ action: 'approve_all' });
    expect(again.status).toBe(200);
    expect(await rowState(rows)).toEqual(['approved', 'approved']);
    expect(await stepNotices(rows)).toBe(2);
  });

  it('a row without its own calendar takes its plan\'s (the generator no longer reads an undefined `plan`)', async () => {
    const other = CALENDAR_KEYS.find((k) => k !== 'sm');
    const { rows } = await plan(1, { calendar: other });
    const row = (await ContentPiece.findById(rows[0]._id).lean());
    delete row.calendar;
    const { docs } = await prepareStagesForRow(row);
    expect(docs.length).toBeGreaterThan(0);
    expect(new Set(docs.map((d) => d.calendar))).toEqual(new Set([other]));
  });

  it('opening a plan whose approved rows cannot get steps still works; the repair reports the rows it could not fix', async () => {
    const { plan: p, rows } = await plan(1, { rowStatus: 'approved' });
    vi.spyOn(Department, 'findOne').mockResolvedValue(null);
    const res = await request(app).get(`/api/calendar-plans/${p._id}`).set(as('admin'));
    expect(res.status).toBe(200);
    const out = await repairMissingStages({ planId: p._id });
    expect(out.found).toBe(1);
    expect(out.repaired).toBe(0);
    expect(out.failed.map((f) => f.topic)).toEqual([rows[0].topic]);
    expect(await stepCount(rows)).toBe(0);
    vi.restoreAllMocks();
    // With departments back, the repair creates the steps.
    const fixed = await repairMissingStages({ planId: p._id });
    expect([fixed.repaired, fixed.failed.length]).toEqual([1, 0]);
    expect(await stepCount(rows)).toBeGreaterThan(0);
  });
});
