// Admin emergency reassign of a started step: Admin only, reason required, started and
// unfinished steps only (not while a version waits for review), owner rule for the new owner.
// The step goes back to Not Started for the new owner; the old work stays as history.
// Disposable test DB, synthetic rows.
import { jobRoleFor } from './fixtures/jobRoles.js';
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
import { PauseRequest } from '../src/modules/workItems/pauseRequest.model.js';
import { Submission } from '../src/modules/submissions/model.js';
import { Notification } from '../src/modules/notifications/model.js';
import { ActivityEvent } from '../src/modules/activity/model.js';

const EMAIL = /@emergency-reassign-test\.com$/;
const REASON = 'Editor left the company today';

describe('Admin emergency reassign of a started step', () => {
  const P = {};
  const T = {};
  const as = (k) => ({ Authorization: `Bearer ${T[k]}` });
  let plan;
  let piece;
  const created = [];

  const cleanup = async () => {
    const ids = (await Person.find({ email: EMAIL }).select('_id').lean()).map((p) => p._id);
    const steps = (await WorkItem.find({ _id: { $in: created } }).select('_id').lean()).map((w) => w._id);
    await Submission.deleteMany({ workItemId: { $in: steps } });
    await PauseRequest.deleteMany({ workItemId: { $in: steps } });
    await ActivityEvent.deleteMany({ entityId: { $in: [...steps, ...steps.map(String)] } }).catch(() => {});
    await WorkItem.deleteMany({ _id: { $in: steps } });
    if (piece) await ContentPiece.deleteMany({ _id: piece._id });
    if (plan) await CalendarPlan.deleteMany({ _id: plan._id });
    await Notification.deleteMany({ recipient: { $in: ids } });
    await Person.deleteMany({ email: EMAIL });
  };

  const step = async (over = {}) => {
    const w = await WorkItem.create({
      title: 'ER Reel - Edit',
      workType: 'Reel',
      stageKey: 'Edit',
      stageOrder: 3,
      status: 'In Progress',
      calendar: 'sm',
      ownerId: P.editor._id,
      contentPieceId: piece._id,
      calendarPlanId: plan._id,
      departmentId: plan._id,
      deadline: new Date(Date.now() + 3 * 864e5),
      reviewRequired: true,
      isLocked: false,
      startedAt: new Date(Date.now() - 4 * 36e5),
      rounds: [{ roundNumber: 1, startedAt: new Date(Date.now() - 4 * 36e5), intervals: [] }],
      ...over,
    });
    created.push(w._id);
    return w;
  };
  const reassign = (who, id, body) => request(app).post(`/api/work-items/${id}/emergency-reassign`).set(as(who)).send(body);
  const notices = (who, type) => Notification.find({ recipient: P[who]._id, type }).lean();

  beforeAll(async () => {
    await connectDB();
    await cleanup();
    const mk = async (k, role, prefs = []) => {
      P[k] = await Person.create({ name: `ER ${k}`, email: `${k}@emergency-reassign-test.com`, role, status: 'active', workPreferences: prefs, jobRole: role === 'executive' ? jobRoleFor(prefs) : '' });
      T[k] = jwt.sign({ userId: String(P[k]._id), email: P[k].email, role }, env.JWT_SECRET, { expiresIn: '1h' });
    };
    await mk('admin', 'admin');
    await mk('sm', 'sm_manager');
    await mk('lead', 'creative_lead');
    await mk('editor', 'executive', ['Edit']);
    await mk('editor2', 'executive', ['Edit']);
    await mk('writer', 'executive', ['Script']);
    plan = await CalendarPlan.create({ code: 'ER-2033-01', title: 'ER plan', calendar: 'sm', kind: 'monthly', periodStart: new Date('2033-01-01'), periodEnd: new Date('2033-01-31'), createdById: P.sm._id });
    piece = await ContentPiece.create({
      planId: plan._id, topic: 'ER Reel', contentType: 'Reel', type: 'Reel', pipeline: 'reel_a', calendar: 'sm', postingDate: new Date('2033-01-20'), rowStatus: 'approved',
      stagePlan: [{ stageKey: 'Edit', ownerId: P.editor._id, dueDate: new Date('2033-01-18') }],
    });
  });
  afterAll(cleanup);

  it('Admin only: SM Manager and the lead get 403', async () => {
    const w = await step();
    for (const who of ['sm', 'lead', 'editor']) {
      const res = await reassign(who, w._id, { newOwnerId: String(P.editor2._id), reason: REASON });
      expect([403, 404], who).toContain(res.status);
    }
    expect(String((await WorkItem.findById(w._id).lean()).ownerId)).toBe(String(P.editor._id));
  });

  it('a reason of at least 10 characters is required (400)', async () => {
    const w = await step();
    for (const reason of [undefined, '', 'too short']) {
      const res = await reassign('admin', w._id, { newOwnerId: String(P.editor2._id), reason });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('REASON_REQUIRED');
    }
  });

  it('the new owner must pass the owner rule (400)', async () => {
    const w = await step();
    const res = await reassign('admin', w._id, { newOwnerId: String(P.writer._id), reason: REASON });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('OWNER_NOT_ELIGIBLE');
    expect((await reassign('admin', w._id, { newOwnerId: String(P.editor._id), reason: REASON })).body.error.code).toBe('OWNER_NOT_ELIGIBLE');
  });

  it('refused while a version waits for review (409) and for finished steps (409)', async () => {
    const waiting = await step({ status: 'Feedback' });
    await Submission.create({ workItemId: waiting._id, stageKey: 'Edit', version: 1, kind: 'document', status: 'submitted', submittedById: P.editor._id });
    const a = await reassign('admin', waiting._id, { newOwnerId: String(P.editor2._id), reason: REASON });
    expect([a.status, a.body.error.code]).toEqual([409, 'SUBMISSION_AWAITING_REVIEW']);
    const pending = await step({ status: 'Pending' });
    expect((await reassign('admin', pending._id, { newOwnerId: String(P.editor2._id), reason: REASON })).body.error.code).toBe('SUBMISSION_AWAITING_REVIEW');
    for (const status of ['Approved', 'Published']) {
      const done = await step({ status });
      const r = await reassign('admin', done._id, { newOwnerId: String(P.editor2._id), reason: REASON });
      expect([r.status, r.body.error.code]).toEqual([409, 'STEP_FINISHED']);
    }
    const notStarted = await step({ status: 'Not Started', startedAt: null, rounds: [] });
    expect((await reassign('admin', notStarted._id, { newOwnerId: String(P.editor2._id), reason: REASON })).body.error.code).toBe('STEP_NOT_STARTED');
  });

  it('Feedback with changes requested is allowed', async () => {
    const back = await step({ status: 'Feedback' });
    await Submission.create({ workItemId: back._id, stageKey: 'Edit', version: 1, kind: 'document', status: 'changes_requested', submittedById: P.editor._id });
    const res = await reassign('admin', back._id, { newOwnerId: String(P.editor2._id), reason: REASON });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(await Submission.countDocuments({ workItemId: back._id })).toBe(1);
  });

  it('success: new owner, back to Not Started with startedAt cleared, history kept, pending pause cancelled, everyone told', async () => {
    const w = await step({
      intervals: [{ kind: 'pending', startedAt: new Date(Date.now() - 2 * 36e5), endedAt: null }],
      pauseState: 'requested',
    });
    await PauseRequest.create({ workItemId: w._id, ownerId: P.editor._id, reason: 'other', note: 'Waiting on footage', status: 'pending' });
    const res = await reassign('admin', w._id, { newOwnerId: String(P.editor2._id), reason: REASON });
    expect(res.status, JSON.stringify(res.body)).toBe(200);

    const after = await WorkItem.findById(w._id).lean();
    expect(String(after.ownerId)).toBe(String(P.editor2._id));
    expect(after.status).toBe('Not Started');
    expect(after.startedAt).toBeNull();
    expect(after.rounds).toHaveLength(1);
    expect(after.rounds[0].endedAt).toBeTruthy();
    expect(after.intervals).toHaveLength(1);
    expect(after.intervals[0].endedAt).toBeTruthy();
    expect(after.pauseState).toBeNull();
    expect((await PauseRequest.findOne({ workItemId: w._id }).lean()).status).toBe('cancelled');
    // The row shows the new owner.
    expect(String((await ContentPiece.findById(piece._id).lean()).stagePlan.find((s) => s.stageKey === 'Edit').ownerId)).toBe(String(P.editor2._id));

    expect((await notices('editor', 'emergency_reassigned_away')).length).toBeGreaterThanOrEqual(1);
    expect((await notices('editor2', 'stage_assigned')).some((n) => /ER Reel - Edit/.test(n.message))).toBe(true);
    expect((await notices('sm', 'emergency_reassigned')).length).toBeGreaterThanOrEqual(1);
    expect((await notices('lead', 'emergency_reassigned')).length).toBeGreaterThanOrEqual(1);
    expect((await notices('admin', 'emergency_reassigned')).length).toBe(0);

    const ev = await ActivityEvent.findOne({ action: 'work_item.emergency_reassigned', entityId: { $in: [w._id, String(w._id)] } }).lean();
    expect(ev.metadata).toMatchObject({ actingAs: 'admin', reason: REASON, oldOwnerId: String(P.editor._id), newOwnerId: String(P.editor2._id), previousStatus: 'In Progress' });
    const hist = await request(app).get(`/api/calendar-plans/${plan._id}/rows/${piece._id}/history`).set(as('admin'));
    expect(hist.body.data.some((e) => e.action === 'emergency_reassign')).toBe(true);

    // The new owner's time starts at their own Start: a new round.
    const start = await request(app).post(`/api/work/${w._id}/transition`).set(as('editor2')).send({ toStatus: 'In Progress' });
    expect(start.status, JSON.stringify(start.body)).toBe(200);
    const started = await WorkItem.findById(w._id).lean();
    expect(started.startedAt).toBeTruthy();
    expect(started.rounds).toHaveLength(2);
  });

  it('a paused step: the approved pause ends with the reassign', async () => {
    const w = await step({ pauseState: 'paused', intervals: [{ kind: 'manual_pause', startedAt: new Date(Date.now() - 36e5), endedAt: null }] });
    await PauseRequest.create({ workItemId: w._id, ownerId: P.editor._id, reason: 'other', note: 'Urgent other work', status: 'approved' });
    const res = await reassign('admin', w._id, { newOwnerId: String(P.editor2._id), reason: REASON });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const after = await WorkItem.findById(w._id).lean();
    expect(after.pauseState).toBeNull();
    expect(after.intervals[0].endedAt).toBeTruthy();
    expect((await PauseRequest.findOne({ workItemId: w._id }).lean()).status).toBe('resumed');
  });
});
