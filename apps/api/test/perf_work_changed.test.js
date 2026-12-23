import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { Person } from '../src/modules/people/model.js';
import { WorkItem } from '../src/modules/workItems/model.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { CalendarPlan } from '../src/modules/calendar/plan.model.js';
import { Submission } from '../src/modules/submissions/model.js';
import { Notification } from '../src/modules/notifications/model.js';
import { seedReferenceData } from '../src/modules/referenceData/service.js';
import { getSocketServer, setSocketServer } from '../src/lib/socketHub.js';
import { workChangedRecipients } from '../src/lib/workEvents.js';

/**
 * Phase PERF: a successful write that changes steps or pieces sends `work:changed`
 * { workItemIds, pieceIds } to the people who may see them: the step owners on the piece and
 * the roles that see all work, within their calendars. Never to a worker with no step on the piece.
 */

const TAG = 'PERFWC';
const EMAIL = /@perf-wc\.test$/;
const DOCS = (name) => `https://docs.google.com/document/d/${name}/edit`;

describe('Phase PERF: work:changed live updates', () => {
  const P = {};
  const sent = [];
  let realIo;
  const fakeIo = {
    to: (room) => ({ emit: (event, payload) => sent.push({ room, event, payload }) }),
    in: () => ({ disconnectSockets() {}, socketsLeave() {} }),
    emit() {},
  };
  const as = (k) => `Bearer ${jwt.sign({ userId: String(P[k]._id), role: P[k].role, email: P[k].email }, env.JWT_SECRET, { expiresIn: '1h' })}`;
  const person = async (key, role, extra = {}) =>
    (P[key] = await Person.create({ name: `${TAG} ${key}`, email: `${key}@perf-wc.test`, role, status: 'active', ...extra }));
  const roomOf = (k) => `user:${P[k]._id}`;
  /** Rooms that got work:changed, once the response's finish handler has run. */
  const received = async (expectAny = true) => {
    for (let i = 0; i < 40 && expectAny && !sent.some((s) => s.event === 'work:changed'); i += 1) await new Promise((r) => setTimeout(r, 25));
    await new Promise((r) => setTimeout(r, 50));
    return sent.filter((s) => s.event === 'work:changed');
  };

  const cleanup = async () => {
    const plans = (await CalendarPlan.find({ title: new RegExp(`^${TAG}`) }).select('_id').lean()).map((p) => p._id);
    const pieces = (await ContentPiece.find({ $or: [{ planId: { $in: plans } }, { topic: new RegExp(`^${TAG}`) }] }).select('_id').lean()).map((p) => p._id);
    const steps = (await WorkItem.find({ contentPieceId: { $in: pieces } }).select('_id').lean()).map((s) => s._id);
    const people = (await Person.find({ email: EMAIL }).select('_id').lean()).map((p) => p._id);
    await Submission.deleteMany({ workItemId: { $in: steps } });
    await WorkItem.deleteMany({ _id: { $in: steps } });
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
    await person('head', 'creative_head');
    await person('adsHead', 'creative_head', { calendarScope: ['ads'] });
    await person('writer', 'executive', { jobRole: 'Writer', workPreferences: ['Content'] });
    await person('outsider', 'executive', { jobRole: 'Writer', workPreferences: ['Content'] });
    await person('gone', 'creative_lead', { status: 'suspended' });
    realIo = getSocketServer();
    setSocketServer(fakeIo);
  }, 60000);
  afterAll(async () => {
    setSocketServer(realIo);
    await cleanup();
  }, 60000);
  beforeEach(() => {
    sent.length = 0;
  });

  it('(a) plan approval: the writer who now has a step hears of it; the unrelated worker does not', async () => {
    const plan = await CalendarPlan.create({ code: `${TAG}-${Date.now()}`, title: `${TAG} plan`, calendar: 'sm', periodStart: new Date('2037-07-01'), periodEnd: new Date('2037-07-31'), createdById: P.sm._id });
    const row = await ContentPiece.create({
      planId: plan._id, topic: `${TAG} row`, contentType: 'Static Post', type: 'Static Post', pipeline: 'design',
      postingDate: new Date('2037-07-15'), status: 'Not Started', calendar: 'sm', rowStatus: 'submitted',
      createdById: P.sm._id, submittedById: P.sm._id, brief: 'Brief.',
      stagePlan: [{ stageKey: 'Content', ownerId: P.writer._id, ownerSource: 'manual', dueDate: new Date('2037-07-10') }],
    });
    const res = await request(app).post(`/api/calendar-plans/${plan._id}/review`).set('Authorization', as('cl')).send({ action: 'approve_all' });
    expect(res.status).toBe(200);
    const events = await received();
    const rooms = new Set(events.map((e) => e.room));
    expect(rooms.has(roomOf('writer'))).toBe(true);
    expect(rooms.has(roomOf('outsider'))).toBe(false);
    for (const k of ['admin', 'cl', 'sm', 'head']) expect(rooms.has(roomOf(k)), k).toBe(true);
    expect(rooms.has(roomOf('adsHead')), 'another calendar').toBe(false);
    expect(rooms.has(roomOf('gone')), 'suspended').toBe(false);
    const toWriter = events.find((e) => e.room === roomOf('writer')).payload;
    expect(toWriter.pieceIds).toContain(String(row._id));
    const steps = await WorkItem.find({ contentPieceId: row._id }).select('_id').lean();
    expect(steps.length).toBeGreaterThan(0);
    for (const s of steps) expect(toWriter.workItemIds).toContain(String(s._id));
    expect(Object.keys(toWriter).sort()).toEqual(['pieceIds', 'workItemIds']);
  });

  it('(b) a submit reaches the reviewers with the step id; (c) a worker with no step on the piece gets nothing', async () => {
    const piece = await ContentPiece.create({ planId: new mongoose.Types.ObjectId(), topic: `${TAG} submit`, contentType: 'Static Post', pipeline: 'design', postingDate: new Date(Date.now() + 9 * 86400000), status: 'In Progress', calendar: 'sm' });
    const step = await WorkItem.create({
      title: `${TAG} Content`, workType: 'Static Post', stageKey: 'Content', stageOrder: 1, status: 'In Progress', isLocked: false, reviewRequired: true,
      contentPieceId: piece._id, departmentId: new mongoose.Types.ObjectId(), ownerId: P.writer._id, deadline: new Date(Date.now() + 9 * 86400000),
      estimatedEffortHrs: 1, startedAt: new Date(Date.now() - 3600000), rounds: [{ roundNumber: 1, startedAt: new Date(Date.now() - 3600000), intervals: [] }],
    });
    sent.length = 0;
    const res = await request(app).post(`/api/work/${step._id}/submit-link`).set('Authorization', as('writer')).send({ links: [DOCS('perf-wc')], note: '' });
    expect(res.status).toBeLessThan(300);
    const events = await received();
    const rooms = new Set(events.map((e) => e.room));
    for (const k of ['writer', 'cl', 'head', 'sm', 'admin']) expect(rooms.has(roomOf(k)), k).toBe(true);
    expect(rooms.has(roomOf('outsider'))).toBe(false);
    expect(events.find((e) => e.room === roomOf('cl')).payload.workItemIds).toContain(String(step._id));
  });

  it('reads and refused writes send nothing', async () => {
    const r1 = await request(app).get('/api/my-work').set('Authorization', as('writer'));
    expect(r1.status).toBe(200);
    const step = await WorkItem.findOne({ ownerId: P.writer._id }).lean();
    const r2 = await request(app).patch(`/api/work/${step._id}`).set('Authorization', as('outsider')).send({ title: 'nope' });
    expect(r2.status).toBeGreaterThanOrEqual(400);
    expect(await received(false)).toEqual([]);
  });

  it('recipients: owners on the piece, leadership within calendar scope, never an outsider', async () => {
    const piece = await ContentPiece.create({ planId: new mongoose.Types.ObjectId(), topic: `${TAG} ads`, contentType: 'Static Post', pipeline: 'design', postingDate: new Date(Date.now() + 9 * 86400000), status: 'In Progress', calendar: 'ads' });
    const step = await WorkItem.create({
      title: `${TAG} ads Content`, workType: 'Static Post', stageKey: 'Content', stageOrder: 1, status: 'Not Started', calendar: 'ads',
      contentPieceId: piece._id, departmentId: new mongoose.Types.ObjectId(), ownerId: P.writer._id, deadline: new Date(Date.now() + 9 * 86400000), estimatedEffortHrs: 1,
    });
    const ids = new Set((await workChangedRecipients({ workItemIds: [String(step._id)] })).map((p) => String(p._id)));
    expect(ids.has(String(P.writer._id))).toBe(true);
    expect(ids.has(String(P.adsHead._id))).toBe(true);
    expect(ids.has(String(P.admin._id))).toBe(true);
    expect(ids.has(String(P.outsider._id))).toBe(false);
    expect(ids.has(String(P.gone._id))).toBe(false);
  });
});
