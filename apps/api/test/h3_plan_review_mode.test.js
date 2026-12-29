// H3: plan review mode. GET /api/calendar-plans/:id/review (the plan's pending items, who asked,
// what changes and who decides each; monthly and individual plans), its "can decide" matching
// the decision routes, and the approver notices that open review mode on the right row.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { getCalendarDefinition, getStepStatusLabel } from '@mmp/shared';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { Person } from '../src/modules/people/model.js';
import { CalendarPlan } from '../src/modules/calendar/plan.model.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { WorkItem } from '../src/modules/workItems/model.js';
import { Notification } from '../src/modules/notifications/model.js';
import { ActivityEvent } from '../src/modules/activity/model.js';
import { seedReferenceData } from '../src/modules/referenceData/service.js';
import { stepStateLabel } from '../src/modules/calendar/planReview.service.js';
import { planReviewLink } from '../src/modules/calendar/reviewLink.js';

const salt = `h3rev${Date.now()}${Math.round(Math.random() * 1e4)}`;
const EMAIL = new RegExp(`@${salt}\\.test$`);
const P = {};
const PL = {};
const R = {};
const dept = new mongoose.Types.ObjectId();
const tok = (u) => ({ Authorization: `Bearer ${jwt.sign({ userId: String(u._id), role: u.role, email: u.email }, env.JWT_SECRET, { expiresIn: '1h' })}` });
const review = (who, planId) => request(app).get(`/api/calendar-plans/${planId}/review`).set(tok(P[who]));
// A month far ahead, unique to this run, so the grid holds only this test's plan.
const MONTH = `${2050 + Math.floor(Math.random() * 40)}-0${1 + Math.floor(Math.random() * 9)}`;
const day = (d) => new Date(`${MONTH}-${String(d).padStart(2, '0')}T06:30:00.000Z`);

const mkRow = (key, plan, extra = {}) =>
  ContentPiece.create({
    planId: plan._id, topic: `H3 row ${key}`, contentType: 'Static Post', type: 'Static Post', pipeline: 'design', calendar: plan.calendar,
    rowStatus: 'approved', stagesGenerated: true, postingDate: day(15), createdById: P.sm._id, ...extra,
  }).then((r) => (R[key] = r));
const pendingEdit = (kind, extra = {}) => ({
  status: 'pending', kind, ops: [], reason: kind === 'delete' ? 'Client cancelled this post' : 'Client moved the event',
  source: 'grid', requestedById: P.sm._id, requestedAt: new Date(Date.now() - 3600000), version: 1, baseline: 'x',
  changes: kind === 'delete' ? [] : [
    { key: 'postingDate', label: 'Publish date', from: '5 Apr', to: '9 Apr' },
    { key: 'owner.Design', label: 'Design owner', from: 'Asha', to: 'Ravi' },
    { key: 'deadline.Design', label: 'Design deadline', from: '3 Apr', to: '7 Apr' },
  ],
  ...extra,
});

beforeAll(async () => {
  if (mongoose.connection.readyState === 0) await mongoose.connect(env.MONGODB_URI);
  await seedReferenceData();
  for (const [k, role] of [['sm', 'sm_manager'], ['cm', 'creative_lead'], ['gm', 'growth_lead'], ['admin', 'admin'], ['head', 'creative_head'], ['worker', 'executive']]) {
    P[k] = await Person.create({ name: `H3 ${k}`, email: `${k}@${salt}.test`, role, status: 'active', departmentId: dept });
  }
  PL.mon = await CalendarPlan.create({
    code: `H3-MON-${salt}`, title: 'H3 monthly', kind: 'monthly', calendar: 'sm', periodStart: new Date(`${MONTH}-01T00:00:00.000Z`), periodEnd: day(28),
    createdById: P.sm._id, submittedAt: new Date(Date.now() - 2 * 86400000),
    pendingMove: { status: 'pending', calendar: 'sales', reason: 'This belongs to Sales', requestedById: P.sm._id, requestedAt: new Date(Date.now() - 7200000), version: 1 },
  });
  PL.ind = await CalendarPlan.create({
    code: `H3-IND-${salt}`, title: 'H3 individual', kind: 'individual', calendar: 'sales', periodStart: day(1), periodEnd: day(28),
    createdById: P.sm._id, submittedAt: new Date(Date.now() - 86400000),
  });
  await mkRow('edit', PL.mon, { postingDate: day(5), pendingEdit: pendingEdit('edit', { version: 2 }) });
  await mkRow('del', PL.mon, { postingDate: day(8), pendingEdit: pendingEdit('delete') });
  await mkRow('newA', PL.mon, { postingDate: day(10), rowStatus: 'submitted', stagesGenerated: false, submittedById: P.sm._id });
  await mkRow('newB', PL.mon, { postingDate: day(12), rowStatus: 'submitted', stagesGenerated: false, submittedById: P.sm._id });
  await mkRow('plain', PL.mon, { postingDate: day(20) });
  await mkRow('newC', PL.ind, { postingDate: day(11), rowStatus: 'submitted', stagesGenerated: false, submittedById: P.sm._id });
  // The delete row's steps: Design in progress, Post locked behind it.
  const step = (stageKey, stageOrder, status, isLocked) =>
    WorkItem.create({
      title: `H3 ${stageKey}`, workType: 'Static Post', stageKey, stageOrder, status, isLocked, reviewRequired: true,
      calendar: 'sm', ownerId: P.worker._id, departmentId: dept, priority: 'Normal', contentPieceId: R.del._id, deadline: day(6), dueDate: day(6),
    });
  await step('Design', 1, 'In Progress', false);
  await step('Post', 2, 'Not Started', true);
}, 60000);

afterAll(async () => {
  const people = (await Person.find({ email: EMAIL }).select('_id').lean()).map((p) => p._id);
  const plans = (await CalendarPlan.find({ $or: [{ _id: { $in: Object.values(PL).map((p) => p._id) } }, { createdById: { $in: people } }] }).select('_id').lean()).map((p) => p._id);
  const pieces = (await ContentPiece.find({ planId: { $in: plans } }).select('_id').lean()).map((p) => p._id);
  await WorkItem.deleteMany({ $or: [{ contentPieceId: { $in: pieces } }, { departmentId: dept }] });
  await ActivityEvent.deleteMany({ entityId: { $in: [...pieces, ...pieces.map(String), ...plans, ...plans.map(String)] } });
  await ContentPiece.deleteMany({ planId: { $in: plans } });
  await CalendarPlan.deleteMany({ _id: { $in: plans } });
  await Notification.deleteMany({ recipient: { $in: people } });
  await Person.deleteMany({ email: EMAIL });
}, 60000);

describe('GET /api/calendar-plans/:id/review: items per kind', () => {
  it('approver (Creative Manager, SM calendar): the plan, every pending item in order, all decidable', async () => {
    const res = await review('cm', PL.mon._id);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const d = res.body.data;
    expect(d.plan).toMatchObject({
      id: String(PL.mon._id), code: PL.mon.code, title: 'H3 monthly', kind: 'monthly', calendar: 'sm',
      calendarName: getCalendarDefinition('sm').name, month: MONTH, requester: 'H3 sm',
      link: `/calendar/plan-grid?calendar=sm&month=${MONTH}&plan=${PL.mon._id}`,
    });
    expect(d.hubLink).toBe('/feedback?tab=calendar_approvals');
    // The move first, then rows by posting date; approved rows with nothing pending are not items.
    expect(d.items.map((i) => [i.key, i.kind])).toEqual([
      ['move', 'move'],
      [String(R.edit._id), 'edit'],
      [String(R.del._id), 'delete'],
      [String(R.newA._id), 'new'],
      [String(R.newB._id), 'new'],
    ]);
    expect(d.items.every((i) => i.canDecide && i.blockedReason === null)).toBe(true);
    expect(d.viewer).toEqual({ readOnly: false, deciderRole: 'Creative Manager', canDecideAny: true });
    // Every row of the plan is listed (for the page), each with its steps.
    expect(d.rows.map((r) => r.rowId).sort()).toEqual(['edit', 'del', 'newA', 'newB', 'plain'].map((k) => String(R[k]._id)).sort());
    expect(d.rows.every((r) => Array.isArray(r.steps) && r.steps.length === r.stages.length)).toBe(true);
  });

  it('edit: who, when, reason, version and the before → after list', async () => {
    const it_ = (await review('cm', PL.mon._id)).body.data.items.find((i) => i.kind === 'edit');
    expect(it_).toMatchObject({ rowId: String(R.edit._id), title: 'H3 row edit', requestedBy: 'H3 sm', reason: 'Client moved the event', version: 2, move: null });
    expect(new Date(it_.requestedAt).toISOString()).toBe(it_.requestedAt);
    expect(it_.changes).toEqual([
      { key: 'postingDate', label: 'Publish date', from: '5 Apr', to: '9 Apr' },
      { key: 'owner.Design', label: 'Design owner', from: 'Asha', to: 'Ravi' },
      { key: 'deadline.Design', label: 'Design deadline', from: '3 Apr', to: '7 Apr' },
    ]);
  });

  it('delete: the row and its steps with their states', async () => {
    const d = (await review('cm', PL.mon._id)).body.data;
    expect(d.items.find((i) => i.kind === 'delete')).toMatchObject({ rowId: String(R.del._id), reason: 'Client cancelled this post', version: 1, changes: [] });
    const row = d.rows.find((r) => r.rowId === String(R.del._id));
    const byStage = Object.fromEntries(row.steps.map((s) => [s.stage, s]));
    expect(byStage.Design).toMatchObject({ status: 'In Progress', state: getStepStatusLabel('In Progress') });
    expect(byStage.Post).toMatchObject({ status: 'Locked', state: 'Locked' });
    for (const s of row.steps.filter((x) => !['Design', 'Post'].includes(x.stage))) expect(s.state).toBe('Not created yet');
  });

  it('move: from → to calendar, who, why, version', async () => {
    const m = (await review('cm', PL.mon._id)).body.data.items.find((i) => i.kind === 'move');
    expect(m).toMatchObject({
      rowId: null, title: 'H3 monthly', requestedBy: 'H3 sm', reason: 'This belongs to Sales', version: 1,
      move: { from: { calendar: 'sm', name: getCalendarDefinition('sm').name }, to: { calendar: 'sales', name: getCalendarDefinition('sales').name } },
    });
  });

  it('new rows: submitted by, when, "Submitted for approval"', async () => {
    const n = (await review('cm', PL.mon._id)).body.data.items.filter((i) => i.kind === 'new');
    expect(n.map((i) => i.title)).toEqual(['H3 row newA', 'H3 row newB']);
    for (const i of n) expect(i).toMatchObject({ requestedBy: 'H3 sm', reason: 'Submitted for approval', version: null, changes: [], move: null });
    expect(n.every((i) => i.requestedAt)).toBe(true);
  });

  it('an individual plan: the same shape, its own link', async () => {
    const res = await review('cm', PL.ind._id);
    expect(res.status).toBe(200);
    expect(res.body.data.plan).toMatchObject({ kind: 'individual', calendar: 'sales', link: `/calendar?tab=plans&planId=${PL.ind._id}` });
    expect(res.body.data.items.map((i) => [i.key, i.kind, i.canDecide])).toEqual([[String(R.newC._id), 'new', true]]);
  });

  it('step states in plain words', () => {
    expect(stepStateLabel('')).toBe('Not created yet');
    expect(stepStateLabel('Pending')).toBe('Waiting for approval');
    expect(stepStateLabel('Skipped')).toBe('Skipped');
    expect(stepStateLabel('Locked')).toBe('Locked');
    expect(stepStateLabel('Feedback')).toBe(getStepStatusLabel('Feedback'));
  });
});

describe('GET /api/calendar-plans/:id/review: who decides', () => {
  it('not this calendar\'s approver (Marketing Growth Manager on SM): every item, no decision, "Only the Creative Manager"', async () => {
    const d = (await review('gm', PL.mon._id)).body.data;
    expect(d.items).toHaveLength(5);
    expect(d.items.every((i) => i.canDecide === false && i.blockedReason === 'Only the Creative Manager can decide this.')).toBe(true);
    expect(d.viewer).toMatchObject({ readOnly: false, canDecideAny: false, deciderRole: 'Creative Manager' });
    // An Ads plan names the Marketing Growth Manager.
    const ads = await CalendarPlan.create({ code: `H3-ADS-${salt}`, title: 'H3 ads', kind: 'individual', calendar: 'ads', periodStart: day(1), periodEnd: day(28), createdById: P.sm._id });
    PL.ads = ads;
    await mkRow('adsNew', ads, { rowStatus: 'submitted', stagesGenerated: false, submittedById: P.sm._id });
    const a = (await review('cm', ads._id)).body.data;
    expect(a.viewer.deciderRole).toBe('Marketing Growth Manager');
    expect(a.items[0]).toMatchObject({ canDecide: false, blockedReason: 'Only the Marketing Growth Manager can decide this.' });
    expect((await review('gm', ads._id)).body.data.items[0].canDecide).toBe(true);
  });

  it('Phase PR: plan.submittedAt (ISO, or null before a submit); the plan keys are exactly these; same for every role that can read it', async () => {
    const d = (await review('cm', PL.mon._id)).body.data;
    expect(Object.keys(d.plan).sort()).toEqual(['calendar', 'calendarName', 'code', 'id', 'kind', 'link', 'month', 'requester', 'status', 'submittedAt', 'title']);
    expect(d.plan.submittedAt).toBe(PL.mon.submittedAt.toISOString());
    expect(Object.keys(d).sort()).toEqual(['hubLink', 'items', 'plan', 'rows', 'viewer']);
    for (const who of ['head', 'sm', 'admin']) expect((await review(who, PL.mon._id)).body.data.plan.submittedAt, who).toBe(PL.mon.submittedAt.toISOString());
    const draft = await CalendarPlan.create({ code: `H3-DRAFT-${salt}`, title: 'H3 draft', kind: 'monthly', calendar: 'sm', periodStart: new Date(`${MONTH}-01T00:00:00.000Z`), periodEnd: day(28), createdById: P.sm._id });
    try {
      expect((await review('cm', draft._id)).body.data.plan.submittedAt).toBeNull();
    } finally {
      await CalendarPlan.deleteOne({ _id: draft._id });
    }
    // Workers still get 403 and nothing else.
    const worker = await review('worker', PL.mon._id);
    expect(worker.status).toBe(403);
    expect(JSON.stringify(worker.body)).not.toMatch(/submittedAt/);
  });

  it('the SM Manager (planner): no decision, the approver named', async () => {
    const d = (await review('sm', PL.mon._id)).body.data;
    expect(d.items.every((i) => !i.canDecide && i.blockedReason === 'Only the Creative Manager can decide this.')).toBe(true);
  });

  it('read-only head: no decision and no "only" line', async () => {
    const d = (await review('head', PL.mon._id)).body.data;
    expect(d.viewer).toMatchObject({ readOnly: true, canDecideAny: false });
    expect(d.items.every((i) => i.canDecide === false && i.blockedReason === null)).toBe(true);
  });

  it('admin decides every item', async () => {
    expect((await review('admin', PL.mon._id)).body.data.items.every((i) => i.canDecide)).toBe(true);
  });

  it('one\'s own request or row: no decision, "only another Creative Manager"', async () => {
    await ContentPiece.updateOne({ _id: R.edit._id }, { $set: { 'pendingEdit.requestedById': P.cm._id } });
    await ContentPiece.updateOne({ _id: R.newB._id }, { $set: { submittedById: P.cm._id } });
    try {
      const items = (await review('cm', PL.mon._id)).body.data.items;
      const own = 'You made this request, so only another Creative Manager can decide it.';
      expect(items.find((i) => i.key === String(R.edit._id))).toMatchObject({ canDecide: false, blockedReason: own });
      expect(items.find((i) => i.key === String(R.newB._id))).toMatchObject({ canDecide: false, blockedReason: own });
      expect(items.find((i) => i.key === String(R.newA._id)).canDecide).toBe(true);
      // The decision route refuses the same item.
      const d = await request(app).post(`/api/calendar-plans/${PL.mon._id}/rows/${R.edit._id}/edit-request/decision`).set(tok(P.cm)).send({ action: 'approve', requestVersion: 2 });
      expect(d.status).toBe(403);
    } finally {
      await ContentPiece.updateOne({ _id: R.edit._id }, { $set: { 'pendingEdit.requestedById': P.sm._id } });
      await ContentPiece.updateOne({ _id: R.newB._id }, { $set: { submittedById: P.sm._id } });
    }
  });

  it('the decision routes agree: refused where canDecide is false, stale version 409', async () => {
    const gm = await request(app).post(`/api/calendar-plans/${PL.mon._id}/move-request/decision`).set(tok(P.gm)).send({ action: 'approve', requestVersion: 1 });
    expect(gm.status).toBe(403);
    const stale = await request(app).post(`/api/calendar-plans/${PL.mon._id}/rows/${R.edit._id}/edit-request/decision`).set(tok(P.cm)).send({ action: 'approve', requestVersion: 1 });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('EDIT_REQUEST_CHANGED');
  });

  it('after a decision the item leaves the list', async () => {
    const res = await request(app).post(`/api/calendar-plans/${PL.mon._id}/review`).set(tok(P.cm)).send({ action: 'approve_selected', approvedRowIds: [String(R.newA._id)] });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const keys = (await review('cm', PL.mon._id)).body.data.items.map((i) => i.key);
    expect(keys).not.toContain(String(R.newA._id));
    expect(keys).toContain(String(R.newB._id));
  });

  it('guards: a worker 403, unknown or malformed id 404, no data leaked', async () => {
    const w = await review('worker', PL.mon._id);
    expect(w.status).toBe(403);
    expect(JSON.stringify(w.body)).not.toContain(salt);
    expect((await review('cm', new mongoose.Types.ObjectId())).status).toBe(404);
    expect((await review('cm', 'not-an-id')).status).toBe(404);
  });
});

describe('Approver notices open review mode (H3)', () => {
  it('the link builder: monthly → plan grid, individual → Plans tab, review=<row|move>', () => {
    expect(planReviewLink(PL.mon, 'r1')).toBe(`/calendar/plan-grid?calendar=sm&month=${MONTH}&plan=${PL.mon._id}&review=r1`);
    expect(planReviewLink(PL.ind, 'move')).toBe(`/calendar?tab=plans&planId=${PL.ind._id}&review=move`);
    expect(planReviewLink(PL.ind)).toBe(`/calendar?tab=plans&planId=${PL.ind._id}`);
  });

  it('plan submitted → its first waiting row; row resubmitted → that row', async () => {
    const saved = await request(app).post('/api/calendar-plans/grid/rows').set(tok(P.sm)).send({
      calendar: 'other', month: MONTH,
      rows: [
        { clientKey: 'b', cells: { postingDate: `${MONTH}-22`, topic: `H3 late ${salt}`, type: 'Static Post', brief: 'Second row.' } },
        { clientKey: 'a', cells: { postingDate: `${MONTH}-18`, topic: `H3 early ${salt}`, type: 'Static Post', brief: 'First row.' } },
      ],
    });
    expect(saved.status, JSON.stringify(saved.body?.error || {})).toBe(201);
    const plan = await CalendarPlan.findById(saved.body.data.plan._id).lean();
    PL.sub = plan;
    const early = saved.body.data.results.find((r) => r.clientKey === 'a').rowId;
    const late = saved.body.data.results.find((r) => r.clientKey === 'b').rowId;
    expect((await request(app).post(`/api/calendar-plans/${plan._id}/submit`).set(tok(P.sm))).status).toBe(200);
    const sub = await Notification.findOne({ recipient: P.cm._id, type: 'plan_submitted', 'metadata.planId': plan._id }).lean();
    expect(sub.link).toBe(`/calendar/plan-grid?calendar=other&month=${MONTH}&plan=${plan._id}&review=${early}`);

    const back = await request(app).post(`/api/calendar-plans/${plan._id}/review`).set(tok(P.cm)).send({ action: 'request_changes', changes: [{ rowId: late, comment: 'Give it a clearer topic.' }] });
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    const again = await request(app).post(`/api/calendar-plans/${plan._id}/rows/${late}/submit`).set(tok(P.sm));
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    const re = await Notification.findOne({ recipient: P.cm._id, type: 'plan_submitted', 'metadata.rowId': new mongoose.Types.ObjectId(late) }).lean();
    expect(re.link).toBe(`/calendar/plan-grid?calendar=other&month=${MONTH}&plan=${plan._id}&review=${late}`);
  });
});
