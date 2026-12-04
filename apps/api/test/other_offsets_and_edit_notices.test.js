// (1) "Other" deliverables with chosen steps (customStages): each step uses its usual offset
//     (Script F-8, Shoot F-5, Content F-5, Edit F-2, Design F-2, Post F) with the same clamp rule
//     as the other types, also when approval fills a step that has no planned deadline.
// (2) An approved edit sends ONE notice per person: a deadline-only change only
//     stage_deadline_changed; details (with or without deadlines) only post_details_changed;
//     a new owner only stage_assigned. Disposable test DB, synthetic rows.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { getPipelineForContent, normalDeadlineKeys, autoDeadlineKeys, calculateStageDueDate, dateKeyOf, keyToStoredDate } from '@mmp/shared';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { connectDB } from '../src/config/db.js';
import { Person } from '../src/modules/people/model.js';
import { CalendarPlan } from '../src/modules/calendar/plan.model.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { WorkItem } from '../src/modules/workItems/model.js';
import { Notification } from '../src/modules/notifications/model.js';
import { generateStagesForApprovedRow } from '../src/modules/calendar/plan.service.js';
import { jobRoleFor } from './fixtures/jobRoles.js';

const EMAIL = /@other-offsets-test\.com$/;
const REASON = 'Client moved the dates again';

describe('"Other" with chosen steps: usual offsets and the clamp rule', () => {
  const info = (stages) => getPipelineForContent({ contentType: 'Other', customStages: stages });
  const F = '2034-05-20';

  it('every chosen step gets its usual offset', () => {
    expect(normalDeadlineKeys(F, info(['Script', 'Shoot', 'Edit', 'Post']))).toEqual({ Script: '2034-05-12', Shoot: '2034-05-15', Edit: '2034-05-18', Post: F });
    expect(normalDeadlineKeys(F, info(['Content', 'Design', 'Post']))).toEqual({ Content: '2034-05-15', Design: '2034-05-18', Post: F });
    expect(normalDeadlineKeys(F, info(['Content', 'Script', 'Shoot', 'Design', 'Edit', 'Post']))).toEqual({
      Content: '2034-05-15', Script: '2034-05-12', Shoot: '2034-05-15', Design: '2034-05-18', Edit: '2034-05-18', Post: F,
    });
    // No Post step (not posted): the others keep their offsets.
    expect(normalDeadlineKeys(F, info(['Shoot', 'Edit']))).toEqual({ Shoot: '2034-05-15', Edit: '2034-05-18' });
  });

  it('automatic deadlines use the same clamp rule as the other types', () => {
    const steps = info(['Script', 'Shoot', 'Edit', 'Post']);
    // Far enough: the usual offsets.
    expect(autoDeadlineKeys(F, steps, '2034-05-01')).toEqual({ Script: '2034-05-12', Shoot: '2034-05-15', Edit: '2034-05-18', Post: F });
    // Some offsets would be past: clamped to today, the rest kept.
    expect(autoDeadlineKeys(F, steps, '2034-05-14')).toEqual({ Script: '2034-05-14', Shoot: '2034-05-15', Edit: '2034-05-18', Post: F });
    // Fewer than 2 days before the publish day: every step on the publish day.
    expect(autoDeadlineKeys(F, steps, '2034-05-19')).toEqual({ Script: F, Shoot: F, Edit: F, Post: F });
  });

  it('calculateStageDueDate (no longer used by approval, which uses autoDeadlineKeys) keeps the usual offsets', () => {
    const steps = info(['Script', 'Shoot', 'Edit', 'Post']);
    const f = keyToStoredDate(F);
    const keys = Object.fromEntries(steps.stages.map((s) => [s, dateKeyOf(calculateStageDueDate(f, steps.pipeline, s, steps.hasPostStage))]));
    expect(keys).toEqual({ Script: '2034-05-12', Shoot: '2034-05-15', Edit: '2034-05-18', Post: F });
  });
});

describe('Approved edit notices: one per person per edit', () => {
  const P = {};
  const T = {};
  const as = (k) => ({ Authorization: `Bearer ${T[k]}` });
  let planId;
  const rows = {};
  const cleanup = async () => {
    const ids = (await Person.find({ email: EMAIL }).select('_id').lean()).map((p) => p._id);
    const plans = (await CalendarPlan.find({ createdById: { $in: ids } }).select('_id').lean()).map((p) => p._id);
    await WorkItem.deleteMany({ calendarPlanId: { $in: plans } });
    await WorkItem.deleteMany({ contentPieceId: { $in: (await ContentPiece.find({ planId: { $in: plans } }).select('_id').lean()).map((r) => r._id) } });
    await ContentPiece.deleteMany({ planId: { $in: plans } });
    await CalendarPlan.deleteMany({ _id: { $in: plans } });
    await Notification.deleteMany({ recipient: { $in: ids } });
    await Person.deleteMany({ email: EMAIL });
  };
  const notices = (who, since) => Notification.find({ recipient: P[who]._id, createdAt: { $gte: since } }).lean();
  // An edit request on the row, approved by the lead; returns the moment just before approval.
  const requestAndApprove = async (key, cells) => {
    const res = await request(app).post('/api/calendar-plans/grid/rows').set(as('sm')).send({ calendar: 'sm', month: '2034-06', planId, reason: REASON, rows: [{ clientKey: 'r', rowId: rows[key], cells }] });
    expect(res.status, JSON.stringify(res.body)).toBe(202);
    const requestVersion = res.body.data.request.version;
    const since = new Date();
    const ok = await request(app).post(`/api/calendar-plans/${planId}/rows/${rows[key]}/edit-request/decision`).set(as('lead')).send({ action: 'approve', requestVersion });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    return since;
  };

  beforeAll(async () => {
    await connectDB();
    await cleanup();
    const mk = async (k, role, prefs = []) => {
      P[k] = await Person.create({ name: `OO ${k}`, email: `${k}@other-offsets-test.com`, role, status: 'active', workPreferences: prefs, jobRole: role === 'executive' ? jobRoleFor(prefs) : '' });
      T[k] = jwt.sign({ userId: String(P[k]._id), email: P[k].email, role }, env.JWT_SECRET, { expiresIn: '1h' });
    };
    await mk('sm', 'sm_manager');
    await mk('lead', 'creative_lead');
    await mk('writer', 'executive', ['Script']);
    await mk('shooter', 'executive', ['Shoot']);
    await mk('shooter2', 'executive', ['Shoot']);
    await mk('editor', 'executive', ['Edit']);
    const owners = { scriptOwnerId: String(P.writer._id), shootOwnerId: String(P.shooter._id), editOwnerId: String(P.editor._id), postingOwnerId: String(P.sm._id) };
    const res = await request(app).post('/api/calendar-plans/grid/rows').set(as('sm')).send({
      calendar: 'sm',
      month: '2034-06',
      rows: ['a', 'b', 'c'].map((k, i) => ({ clientKey: k, cells: { postingDate: `2034-06-${20 + i}`, topic: `OO reel ${k}`, type: 'Reel', typeExact: true, brief: 'b', ...owners } })),
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    for (const r of res.body.data.results) rows[r.clientKey] = r.rowId;
    planId = res.body.data.plan._id;
    expect((await request(app).post(`/api/calendar-plans/${planId}/submit`).set(as('sm'))).status).toBe(200);
    expect((await request(app).post(`/api/calendar-plans/${planId}/review`).set(as('lead')).send({ action: 'approve_all' })).status).toBe(200);
  });
  afterAll(cleanup);

  it('a deadline-only change: the owner gets only stage_deadline_changed, nobody else is told', async () => {
    const since = await requestAndApprove('a', { deadlines: { Shoot: '2034-06-16' } });
    const shooter = await notices('shooter', since);
    expect(shooter.map((n) => n.type)).toEqual(['stage_deadline_changed']);
    expect(shooter[0].message).toMatch(/Shoot .*changed to 16 Jun 2034/);
    expect((await notices('writer', since)).length).toBe(0);
    expect((await notices('editor', since)).length).toBe(0);
    expect(dateKeyOf((await WorkItem.findOne({ contentPieceId: rows.a, stageKey: 'Shoot' }).lean()).deadline)).toBe('2034-06-16');
  });

  it('details and a deadline: one post_details_changed per person, naming the new deadline', async () => {
    const since = await requestAndApprove('b', { topic: 'OO reel b renamed', deadlines: { Edit: '2034-06-20' } });
    const editor = await notices('editor', since);
    expect(editor.map((n) => n.type)).toEqual(['post_details_changed']);
    expect(editor[0].message).toMatch(/topic; new deadline: Edit 20 Jun 2034/);
    for (const who of ['writer', 'shooter']) {
      const n = await notices(who, since);
      expect(n.map((x) => x.type), who).toEqual(['post_details_changed']);
    }
  });

  it('a new owner with a new deadline on the same step: only stage_assigned; the old owner only stage_reassigned_away', async () => {
    const since = await requestAndApprove('c', { shootOwnerId: String(P.shooter2._id), deadlines: { Shoot: '2034-06-18' } });
    expect((await notices('shooter2', since)).map((n) => n.type)).toEqual(['stage_assigned']);
    expect((await notices('shooter', since)).map((n) => n.type)).toEqual(['stage_reassigned_away']);
    expect((await notices('writer', since)).length).toBe(0);
  });

  it('approval of an "Other" row with chosen steps and no planned deadlines uses the usual offsets', async () => {
    const piece = await ContentPiece.create({
      planId, topic: 'OO other', contentType: 'Other', type: 'Other', pipeline: 'design', calendar: 'sm', rowStatus: 'approved',
      postingDate: keyToStoredDate('2034-06-25'), customStages: ['Script', 'Shoot', 'Edit', 'Post'], stagePlan: [],
      postingOwnerId: P.sm._id, createdById: P.sm._id,
    });
    const steps = await generateStagesForApprovedRow(piece, { _id: P.sm._id, role: 'sm_manager', name: 'SM' });
    expect(Object.fromEntries(steps.map((s) => [s.stageKey, dateKeyOf(s.deadline)]))).toEqual({ Script: '2034-06-17', Shoot: '2034-06-20', Edit: '2034-06-23', Post: '2034-06-25' });
  });
});
