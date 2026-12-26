// Phase RS: GET /api/submissions/:id carries the plan's name and who planned it (names only,
// read-only), under the same access rules as the rest of the response.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { connectDB } from '../src/config/db.js';
import { Person } from '../src/modules/people/model.js';
import { WorkItem } from '../src/modules/workItems/model.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { CalendarPlan } from '../src/modules/calendar/plan.model.js';
import { Submission } from '../src/modules/submissions/model.js';

const EMAIL = /@rs-plan-names-test\.com$/;
const TAG = 'RSPN';

describe('Review Studio: plan name and planner on a submission', () => {
  const P = {};
  const tokens = {};
  const make = (u) => jwt.sign({ userId: u._id.toString(), email: u.email, role: u.role }, env.JWT_SECRET, { expiresIn: '1h' });
  const get = (who, url) => request(app).get(url).set('Authorization', `Bearer ${tokens[who]}`);
  let plan;
  let version;
  let orphanVersion;

  const cleanup = async () => {
    const steps = (await WorkItem.find({ title: new RegExp(`^${TAG} `) }).select('_id').lean()).map((w) => w._id);
    await Submission.deleteMany({ workItemId: { $in: steps } });
    await WorkItem.deleteMany({ _id: { $in: steps } });
    await ContentPiece.deleteMany({ topic: new RegExp(`^${TAG} `) });
    await CalendarPlan.deleteMany({ title: new RegExp(`^${TAG} `) });
    await Person.deleteMany({ email: EMAIL });
  };

  const stepWithVersion = async (planId, label) => {
    const piece = await ContentPiece.create({
      planId, topic: `${TAG} ${label} piece`, contentType: 'Reel', pipeline: 'reel_a', calendar: 'sm',
      postingDate: new Date(Date.now() + 9 * 86400000), status: 'In Progress', rowStatus: 'approved', needsScript: false, needsShoot: false, needsContent: true,
    });
    const w = await WorkItem.create({
      title: `${TAG} ${label} Edit`, workType: 'Reel', stageKey: 'Edit', stageOrder: 1, status: 'Feedback', isLocked: false, reviewRequired: true,
      contentPieceId: piece._id, departmentId: new mongoose.Types.ObjectId(), calendar: 'sm', ownerId: P.owner._id,
      deadline: new Date(Date.now() + 3 * 86400000), dueDate: new Date(Date.now() + 3 * 86400000), submittedAt: new Date(),
      rounds: [{ roundNumber: 1, startedAt: new Date(Date.now() - 3600000), submittedAt: new Date() }],
    });
    return Submission.create({ workItemId: w._id, contentPieceId: piece._id, stageKey: 'Edit', version: 1, kind: 'link', status: 'submitted', submittedById: P.owner._id, submittedAt: new Date(), linkUrl: `https://drive.google.com/file/d/${TAG}-${label}` });
  };

  beforeAll(async () => {
    await connectDB();
    await cleanup();
    for (const [key, role, extra] of [
      ['planner', 'sm_manager'],
      ['creativeLead', 'creative_lead'],
      ['creativeHead', 'creative_head'],
      ['owner', 'executive', { jobRole: 'Video Editor', workPreferences: ['Edit'] }],
      ['stranger', 'executive', { jobRole: 'Video Editor', workPreferences: ['Edit'] }],
    ]) {
      P[key] = await Person.create({ name: `${TAG} ${key}`, email: `${key.toLowerCase()}@rs-plan-names-test.com`, role, status: 'active', phone: '+919999999999', ...(extra || {}) });
      tokens[key] = make(P[key]);
    }
    plan = await CalendarPlan.create({
      code: `${TAG}-${Date.now()}`, title: `${TAG} January plan`, calendar: 'sm', kind: 'monthly', createdById: P.planner._id,
      periodStart: new Date(), periodEnd: new Date(Date.now() + 30 * 86400000), status: 'approved',
    });
    version = await stepWithVersion(plan._id, 'main');
    orphanVersion = await stepWithVersion(new mongoose.Types.ObjectId(), 'orphan');
  }, 60000);
  afterAll(cleanup, 60000);

  it('a reviewer gets planName and plannedByName as plain strings, with no contact details', async () => {
    const res = await get('creativeLead', `/api/submissions/${version._id}`);
    expect(res.status).toBe(200);
    expect(res.body.data.planName).toBe(`${TAG} January plan`);
    expect(res.body.data.plannedByName).toBe(`${TAG} planner`);
    const raw = JSON.stringify({ planName: res.body.data.planName, plannedByName: res.body.data.plannedByName });
    expect(raw).not.toMatch(/@rs-plan-names-test\.com|\+919999999999/);
  });

  it('read-only roles and the step owner get the same names (the redacted response too)', async () => {
    for (const who of ['creativeHead', 'owner']) {
      const res = await get(who, `/api/submissions/${version._id}`);
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ planName: `${TAG} January plan`, plannedByName: `${TAG} planner` });
    }
  });

  it('a plan that no longer exists gives nulls, not an error', async () => {
    const res = await get('creativeLead', `/api/submissions/${orphanVersion._id}`);
    expect(res.status).toBe(200);
    expect(res.body.data.planName).toBeNull();
    expect(res.body.data.plannedByName).toBeNull();
  });

  it('access is unchanged: a worker who is not on the piece is refused and sees no plan names', async () => {
    const res = await get('stranger', `/api/submissions/${version._id}`);
    expect([403, 404]).toContain(res.status);
    expect(JSON.stringify(res.body)).not.toMatch(/January plan|RSPN planner/);
    const anonymous = await request(app).get(`/api/submissions/${version._id}`);
    expect(anonymous.status).toBe(401);
  });
});
