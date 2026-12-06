// Review Hub "Requests": pending edit, delete and move requests on plans (monthly and individual),
// who sees them and who decides; deciding from the list (requestVersion, 409 on a stale version);
// the count; the notification links (approver → the request in the Review Hub, SM Manager → the
// plan in the Plans tab); the grid with an individual plan's id.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { Person } from '../src/modules/people/model.js';
import { CalendarPlan } from '../src/modules/calendar/plan.model.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { Notification } from '../src/modules/notifications/model.js';
import { ActivityEvent } from '../src/modules/activity/model.js';
import { dayFromToday } from './helpers/dates.js';
import { planRequests } from '../src/modules/reviewHub/service.js';
import { WorkflowConfig } from '../src/modules/accessConfig/workflowConfig.model.js';
import { clearAccessCache, decisionCalendars } from '../src/lib/accessResolver.js';
import { defaultWorkflowConfig } from '@mmp/shared';

const salt = `hubreq-${Date.now()}-${Math.round(Math.random() * 1e6)}`;
const EMAIL = new RegExp(`${salt}@hubreq\\.test$`);
const P = {};
const tok = (u) => jwt.sign({ userId: String(u._id), role: u.role }, env.JWT_SECRET, { expiresIn: '1h' });
const as = (who) => ({ Authorization: `Bearer ${tok(P[who])}` });
const plans = {};
const rows = {};

const mkPlan = (key, kind, calendar) =>
  CalendarPlan.create({
    code: `HRQ-${key}-${salt}`, title: `HRQ ${key}`, kind, calendar,
    periodStart: kind === 'monthly' ? new Date(Date.UTC(2033, 2, 1)) : dayFromToday(0),
    periodEnd: kind === 'monthly' ? new Date(Date.UTC(2033, 2, 31)) : dayFromToday(30),
    createdById: P.sm._id, submittedAt: new Date(Date.now() - 86400000), approvedAt: new Date(),
  }).then((p) => (plans[key] = p));
const mkRow = (key, plan, extra = {}) =>
  ContentPiece.create({
    planId: plan._id, topic: `HRQ row ${key}`, contentType: 'Static Post', type: 'Static Post', pipeline: 'design', calendar: plan.calendar,
    rowStatus: 'approved', stagesGenerated: true, postingDate: plan.kind === 'monthly' ? new Date(Date.UTC(2033, 2, 15)) : dayFromToday(10),
    createdById: P.sm._id, ...extra,
  }).then((r) => (rows[key] = r));
/** A pending edit stored as the grid stores it (the before → after list included). */
const pendingEdit = (minutesAgo, extra = {}) => ({
  status: 'pending', kind: 'edit', ops: [], reason: 'Client changed the date', source: 'grid', requestedById: P.sm._id,
  requestedAt: new Date(Date.now() - minutesAgo * 60000), version: 1, baseline: 'x',
  changes: [
    { key: 'postingDate', label: 'Publish date', from: '15 Mar 2033', to: '18 Mar 2033' },
    { key: 'owner.Design', label: 'Design owner', from: 'Asha', to: 'Ravi' },
    { key: 'deadline.Design', label: 'Design deadline', from: '12 Mar 2033', to: '15 Mar 2033' },
  ],
  ...extra,
});
const list = (who) => request(app).get('/api/review-hub/requests').set(as(who));
const mine = (res) => (res.body.data?.items || []).filter((i) => i.plan.code.endsWith(salt));
const idsOf = (res) => mine(res).map((i) => i.id).sort();

beforeAll(async () => {
  if (mongoose.connection.readyState === 0) await mongoose.connect(env.MONGODB_URI);
  for (const [k, role] of [['sm', 'sm_manager'], ['cm', 'creative_lead'], ['gm', 'growth_lead'], ['admin', 'admin'], ['head', 'creative_head'], ['prod', 'production_head'], ['worker', 'executive']]) {
    P[k] = await Person.create({ name: `HRQ ${k}`, email: `${k}.${salt}@hubreq.test`, role, status: 'active' });
  }
  await mkPlan('salesInd', 'individual', 'sales');
  await mkPlan('salesMon', 'monthly', 'sales');
  await mkPlan('acad', 'individual', 'academics_management');
  await mkPlan('other', 'monthly', 'other');
  await mkPlan('ads', 'individual', 'ads');
  await mkPlan('move', 'individual', 'sales');
  await mkRow('salesIndDel', plans.salesInd);
  await mkRow('salesMonDel', plans.salesMon);
  await mkRow('acadEdit', plans.acad, { pendingEdit: pendingEdit(50) });
  await mkRow('otherEdit', plans.other, { pendingEdit: pendingEdit(40) });
  await mkRow('adsEdit', plans.ads, { pendingEdit: pendingEdit(30) });
  await mkRow('moveRow', plans.move);
  await CalendarPlan.updateOne({ _id: plans.move._id }, { $set: { pendingMove: { status: 'pending', calendar: 'other', reason: 'Belongs to Other', requestedById: P.sm._id, requestedAt: new Date(Date.now() - 20 * 60000), version: 1 } } });
  // Real requests through the API (the SM Manager deletes approved posts): individual and monthly.
  for (const [planKey, rowKey] of [['salesInd', 'salesIndDel'], ['salesMon', 'salesMonDel']]) {
    const res = await request(app).delete(`/api/calendar-plans/${plans[planKey]._id}/rows/${rows[rowKey]._id}`).set(as('sm')).send({ reason: 'Client cancelled this post' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  }
}, 60000);

afterAll(async () => {
  const pids = Object.values(plans).map((p) => p._id);
  const people = (await Person.find({ email: EMAIL }).select('_id').lean()).map((p) => p._id);
  await ActivityEvent.deleteMany({ entityId: { $in: [...pids, ...pids.map(String)] } });
  await ContentPiece.deleteMany({ planId: { $in: pids } });
  await CalendarPlan.deleteMany({ _id: { $in: pids } });
  await Notification.deleteMany({ recipient: { $in: people } });
  await Person.deleteMany({ email: EMAIL });
});

describe('Review Hub requests: who sees them', () => {
  const row = (k) => `row-${rows[k]._id}`;

  it('Creative Manager: Sales, Academics and Other requests (monthly and individual), oldest first, with actions', async () => {
    const res = await list('cm');
    expect(res.status).toBe(200);
    expect(idsOf(res)).toEqual([row('acadEdit'), row('otherEdit'), row('salesIndDel'), row('salesMonDel'), `move-${plans.move._id}`].sort());
    const items = mine(res);
    expect(items.every((i) => i.canDecide)).toBe(true);
    expect(res.body.data.canAct).toBe(true);
    // Oldest first: academics (50 min), other (40), move (20), then the two deletes sent just now.
    expect(items.slice(0, 3).map((i) => i.id)).toEqual([row('acadEdit'), row('otherEdit'), `move-${plans.move._id}`]);
    const all = res.body.data.items.map((i) => new Date(i.requestedAt || 0).getTime());
    expect([...all].sort((a, b) => a - b)).toEqual(all);
    expect(res.body.data.count).toBe(res.body.data.items.length);

    const del = items.find((i) => i.id === row('salesIndDel'));
    expect(del).toMatchObject({
      type: 'delete', calendar: 'sales', calendarName: 'Sales Calendar', reason: 'Client cancelled this post', requestVersion: 1,
      plan: { _id: String(plans.salesInd._id), code: plans.salesInd.code, title: 'HRQ salesInd', kind: 'individual' },
      row: { _id: String(rows.salesIndDel._id), topic: 'HRQ row salesIndDel' },
      requestedBy: { _id: String(P.sm._id), name: 'HRQ sm' },
    });
    expect(del.row.postingDate).toBeTruthy();
    expect(del.requestedAt).toBeTruthy();
    expect(items.find((i) => i.id === row('salesMonDel')).plan.kind).toBe('monthly');
    const edit = items.find((i) => i.id === row('acadEdit'));
    expect(edit.type).toBe('edit');
    expect(edit.changes.map((c) => c.label)).toEqual(['Publish date', 'Design owner', 'Design deadline']);
    const move = items.find((i) => i.type === 'move');
    expect(move).toMatchObject({ toCalendar: 'other', row: null, reason: 'Belongs to Other' });
  });

  it('Marketing Growth Manager: only Ads', async () => {
    const res = await list('gm');
    expect(res.status).toBe(200);
    expect(idsOf(res)).toEqual([row('adsEdit')]);
    expect(mine(res)[0].canDecide).toBe(true);
    expect(res.body.data.items.every((i) => i.calendar === 'ads')).toBe(true);
  });

  it('admin: every calendar', async () => {
    const res = await list('admin');
    expect(res.status).toBe(200);
    expect(idsOf(res)).toEqual([row('acadEdit'), row('adsEdit'), row('otherEdit'), row('salesIndDel'), row('salesMonDel'), `move-${plans.move._id}`].sort());
  });

  it('SM Manager: sees the requests, never with actions (their own)', async () => {
    const res = await list('sm');
    expect(res.status).toBe(200);
    expect(res.body.data.canAct).toBe(false);
    expect(mine(res).length).toBe(6);
    expect(res.body.data.items.every((i) => i.canDecide === false)).toBe(true);
    // Deciding is refused too.
    const d = await request(app).post(`/api/calendar-plans/${plans.acad._id}/rows/${rows.acadEdit._id}/edit-request/decision`).set(as('sm')).send({ action: 'approve', requestVersion: 1 });
    expect(d.status).toBe(403);
  });

  it('read-only heads: the list without actions', async () => {
    for (const who of ['head', 'prod']) {
      const res = await list(who);
      expect(res.status, who).toBe(200);
      expect(res.body.data.canAct, who).toBe(false);
      expect(mine(res).length, who).toBe(6);
      expect(res.body.data.items.every((i) => i.canDecide === false), who).toBe(true);
    }
  });

  it('a worker gets 404 with no request data', async () => {
    const res = await list('worker');
    expect(res.status).toBe(404);
    expect(res.body.data).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain(salt);
  });

  // Service level (planRequests, apps/api/src/modules/reviewHub/service.js), not only the route.
  it('service: an executive (worker) gets nothing: planRequests rejects with 404 NOT_FOUND', async () => {
    const worker = (await Person.findById(P.worker._id).lean());
    await expect(planRequests(worker)).rejects.toMatchObject({ statusCode: 404, code: 'NOT_FOUND' });
  });

  it('service: the SM Manager gets no decidable item (canAct false, every canDecide false)', async () => {
    const sm = await Person.findById(P.sm._id).lean();
    const out = await planRequests(sm);
    expect(out.canAct).toBe(false);
    expect(out.items.filter((i) => i.plan.code.endsWith(salt)).length).toBeGreaterThan(0);
    expect(out.items.filter((i) => i.canDecide)).toEqual([]);
    expect(out.count).toBe(out.items.length);
  });

  it('the SM Manager is refused a move decision too', async () => {
    const d = await request(app).post(`/api/calendar-plans/${plans.move._id}/move-request/decision`).set(as('sm')).send({ action: 'approve', requestVersion: 1 });
    expect(d.status).toBe(403);
    expect((await CalendarPlan.findById(plans.move._id).lean()).pendingMove.status).toBe('pending');
  });

  it('an approver never sees their own request', async () => {
    await ContentPiece.updateOne({ _id: rows.otherEdit._id }, { $set: { 'pendingEdit.requestedById': P.cm._id } });
    try {
      expect(idsOf(await list('cm'))).not.toContain(row('otherEdit'));
      expect(idsOf(await list('admin'))).toContain(row('otherEdit'));
    } finally {
      await ContentPiece.updateOne({ _id: rows.otherEdit._id }, { $set: { 'pendingEdit.requestedById': P.sm._id } });
    }
  });
});

describe('Review Hub "Plan approvals" count: plan-approver calendars', () => {
  // Ads: the Creative Manager reviews steps but does not approve plans; the Marketing Growth
  // Manager approves plans but does not review steps. The count must follow plan approval.
  const planCount = async (who, calendar) => {
    const res = await request(app).get('/api/review-hub').query({ calendar }).set(as(who));
    expect(res.status).toBe(200);
    return res.body.data.tabs.find((t) => t.key === 'plans').count;
  };
  let saved;
  beforeAll(async () => {
    saved = await WorkflowConfig.findOne({ calendar: 'ads' }).lean();
    const base = defaultWorkflowConfig('ads');
    await WorkflowConfig.deleteMany({ calendar: 'ads' });
    await WorkflowConfig.create({ ...base, reviewers: { roles: ['creative_lead'], userIds: [] }, planApprovers: { roles: ['growth_lead'], userIds: [] }, version: 1 });
    clearAccessCache();
  });
  afterAll(async () => {
    await WorkflowConfig.deleteMany({ calendar: 'ads' });
    if (saved) await WorkflowConfig.collection.insertOne(saved);
    clearAccessCache();
  });

  it('the setup splits reviewers and plan approvers on Ads', async () => {
    expect(await decisionCalendars(await Person.findById(P.cm._id).lean())).toContain('ads');
    expect(await decisionCalendars(await Person.findById(P.gm._id).lean())).not.toContain('ads');
  });

  it('counts a waiting Ads plan for its plan approver, not for a reviewer who does not approve plans', async () => {
    expect(await planCount('gm', 'ads')).toBeGreaterThanOrEqual(1);
    expect(await planCount('cm', 'ads')).toBe(0);
  });

  it('matches the Requests section for the same viewer', async () => {
    const gmReq = (await list('gm')).body.data.items.filter((i) => i.calendar === 'ads');
    expect(gmReq.map((i) => i.id)).toContain(`row-${rows.adsEdit._id}`);
    expect((await list('cm')).body.data.items.filter((i) => i.calendar === 'ads')).toEqual([]);
  });
});

describe('Review Hub requests: notification links', () => {
  it('approver notices open review mode on the row (H3): individual plan view, monthly plan grid', async () => {
    const notes = await Notification.find({ recipient: P.cm._id, type: 'row_edit_requested' }).lean();
    const links = notes.map((n) => n.link).sort();
    expect(links).toEqual([
      `/calendar?tab=plans&planId=${plans.salesInd._id}&review=${rows.salesIndDel._id}`,
      `/calendar/plan-grid?calendar=sales&month=2033-03&plan=${plans.salesMon._id}&review=${rows.salesMonDel._id}`,
    ].sort());
    // Every link opens a request that the list holds.
    const ids = idsOf(await list('cm'));
    for (const l of links) expect(ids).toContain(`row-${l.split('review=')[1]}`);
  });

  it('a move request notice opens review mode on the move', async () => {
    const plan = await CalendarPlan.create({
      code: `HRQ-mv2-${salt}`, title: 'HRQ mv2', kind: 'individual', calendar: 'sales', periodStart: dayFromToday(0), periodEnd: dayFromToday(30),
      createdById: P.sm._id, submittedAt: new Date(Date.now() - 86400000), approvedAt: new Date(),
    });
    plans.mv2 = plan;
    await mkRow('mv2row', plan);
    const res = await request(app).patch(`/api/calendar-plans/${plan._id}/calendar`).set(as('sm')).send({ calendar: 'other', reason: 'It belongs to the Other calendar' });
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    const n = await Notification.findOne({ recipient: P.cm._id, 'metadata.kind': 'move', 'metadata.planId': plan._id }).lean();
    expect(n?.link).toBe(`/calendar?tab=plans&planId=${plan._id}&review=move`);
    await CalendarPlan.updateOne({ _id: plan._id }, { $set: { pendingMove: null } });
  });
});

describe('Review Hub requests: deciding from the list', () => {
  it('a stale requestVersion is refused with 409 EDIT_REQUEST_CHANGED and nothing changes', async () => {
    const res = await request(app).post(`/api/calendar-plans/${plans.acad._id}/rows/${rows.acadEdit._id}/edit-request/decision`).set(as('cm')).send({ action: 'request_changes', comment: 'Keep the old date', requestVersion: 2 });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EDIT_REQUEST_CHANGED');
    expect((await ContentPiece.findById(rows.acadEdit._id).lean()).pendingEdit.status).toBe('pending');
  });

  it('request changes: comment required; the SM Manager is sent to the plan in the Plans tab; the count drops', async () => {
    const before = (await list('cm')).body.data.count;
    const item = mine(await list('cm')).find((i) => i.id === `row-${rows.acadEdit._id}`);
    const url = `/api/calendar-plans/${item.plan._id}/rows/${item.row._id}/edit-request/decision`;
    expect((await request(app).post(url).set(as('cm')).send({ action: 'request_changes', comment: '  ', requestVersion: item.requestVersion })).status).toBe(400);
    const res = await request(app).post(url).set(as('cm')).send({ action: 'request_changes', comment: 'Keep the old date', requestVersion: item.requestVersion });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const after = await list('cm');
    expect(after.body.data.count).toBe(before - 1);
    expect(idsOf(after)).not.toContain(`row-${rows.acadEdit._id}`);
    const n = await Notification.findOne({ recipient: P.sm._id, type: 'row_edit_changes_requested', 'metadata.contentPieceId': rows.acadEdit._id }).lean();
    expect(n.link).toBe(`/calendar?tab=plans&planId=${plans.acad._id}`);
  });

  it('approve a delete request on an individual Sales plan: applied; the SM Manager is sent to the plan in the Plans tab', async () => {
    const before = (await list('cm')).body.data.count;
    const item = mine(await list('cm')).find((i) => i.id === `row-${rows.salesIndDel._id}`);
    const res = await request(app).post(`/api/calendar-plans/${item.plan._id}/rows/${item.row._id}/edit-request/decision`).set(as('cm')).send({ action: 'approve', requestVersion: item.requestVersion });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(await ContentPiece.findById(rows.salesIndDel._id).lean()).toBeNull();
    expect((await list('cm')).body.data.count).toBe(before - 1);
    const n = await Notification.findOne({ recipient: P.sm._id, type: 'row_edit_approved', 'metadata.contentPieceId': rows.salesIndDel._id }).lean();
    expect(n.link).toBe(`/calendar?tab=plans&planId=${plans.salesInd._id}`);
  });

  it('move request: stale version 409, then request changes on the version shown', async () => {
    const item = mine(await list('cm')).find((i) => i.type === 'move' && i.plan._id === String(plans.move._id));
    const url = `/api/calendar-plans/${plans.move._id}/move-request/decision`;
    const stale = await request(app).post(url).set(as('cm')).send({ action: 'approve', requestVersion: item.requestVersion + 1 });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('EDIT_REQUEST_CHANGED');
    const res = await request(app).post(url).set(as('cm')).send({ action: 'request_changes', comment: 'Stay on Sales', requestVersion: item.requestVersion });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(idsOf(await list('cm'))).not.toContain(`move-${plans.move._id}`);
  });
});

describe('Plan grid with an individual plan', () => {
  it('the grid still refuses an individual plan id (the web opens the Plans tab instead)', async () => {
    const res = await request(app).get('/api/calendar-plans/grid').query({ calendar: 'sales', month: '2033-03', planId: String(plans.salesInd._id) }).set(as('cm'));
    expect(res.status).toBe(404);
    // The web reads the plan's kind to redirect.
    const plan = await request(app).get(`/api/calendar-plans/${plans.salesInd._id}`).set(as('cm'));
    expect(plan.status).toBe(200);
    expect(plan.body.data.kind).toBe('individual');
  });
});
