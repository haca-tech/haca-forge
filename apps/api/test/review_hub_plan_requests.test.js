// Plan requests (edit, delete and move on approved plans, monthly and individual) in the Review
// Hub's Calendar approvals tab: deciding them (requestVersion, 409 on a stale version), the count,
// the notification links (approver → review mode on the row, SM Manager → the plan), and the grid
// with an individual plan's id. H4: read from /api/review-hub/v2 (the old /requests list is gone).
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
/** This test's requests in the hub's Calendar approvals tab (searched by the plan codes' salt). */
const list = (who) => request(app).get('/api/review-hub/v2').query({ tab: 'calendar_approvals', q: salt }).set(as(who));
const countOf = (res) => res.body.data.tabs.find((t) => t.key === 'calendar_approvals').count;
const REQUEST_KINDS = new Set(['row_edit', 'row_delete', 'plan_move']);
const mine = (res) => (res.body.data?.items || []).filter((i) => REQUEST_KINDS.has(i.kind) && i.plan.code.endsWith(salt));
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

describe('Review Hub requests: who sees them (Calendar approvals tab)', () => {
  const cals = async (who) => [...new Set(mine(await list(who)).map((i) => i.calendar))].sort();
  it('Creative Manager: Sales, Academics and Other; Growth Manager: Ads; admin: every calendar', async () => {
    expect(await cals('cm')).toEqual(['academics_management', 'other', 'sales']);
    expect(await cals('gm')).toEqual(['ads']);
    expect(await cals('admin')).toEqual(['academics_management', 'ads', 'other', 'sales']);
    expect(mine(await list('cm')).every((i) => i.canAct)).toBe(true);
  });

  it('read-only heads see them with no actions', async () => {
    const items = mine(await list('head'));
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((i) => !i.canAct)).toBe(true);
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
    const before = countOf(await list('cm'));
    const item = mine(await list('cm')).find((i) => i.id === `row-${rows.acadEdit._id}`);
    expect(item).toMatchObject({ kind: 'row_edit', canAct: true });
    const requestVersion = (await ContentPiece.findById(rows.acadEdit._id).lean()).pendingEdit.version;
    const url = `/api/calendar-plans/${item.plan.id}/rows/${rows.acadEdit._id}/edit-request/decision`;
    expect((await request(app).post(url).set(as('cm')).send({ action: 'request_changes', comment: '  ', requestVersion })).status).toBe(400);
    const res = await request(app).post(url).set(as('cm')).send({ action: 'request_changes', comment: 'Keep the old date', requestVersion });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const after = await list('cm');
    expect(countOf(after)).toBe(before - 1);
    expect(idsOf(after)).not.toContain(`row-${rows.acadEdit._id}`);
    const n = await Notification.findOne({ recipient: P.sm._id, type: 'row_edit_changes_requested', 'metadata.contentPieceId': rows.acadEdit._id }).lean();
    expect(n.link).toBe(`/calendar?tab=plans&planId=${plans.acad._id}`);
  });

  it('approve a delete request on an individual Sales plan: applied; the SM Manager is sent to the plan in the Plans tab', async () => {
    const before = countOf(await list('cm'));
    const item = mine(await list('cm')).find((i) => i.id === `row-${rows.salesIndDel._id}`);
    expect(item).toMatchObject({ kind: 'row_delete', canAct: true });
    const requestVersion = (await ContentPiece.findById(rows.salesIndDel._id).lean()).pendingEdit.version;
    const res = await request(app).post(`/api/calendar-plans/${item.plan.id}/rows/${rows.salesIndDel._id}/edit-request/decision`).set(as('cm')).send({ action: 'approve', requestVersion });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(await ContentPiece.findById(rows.salesIndDel._id).lean()).toBeNull();
    expect(countOf(await list('cm'))).toBe(before - 1);
    const n = await Notification.findOne({ recipient: P.sm._id, type: 'row_edit_approved', 'metadata.contentPieceId': rows.salesIndDel._id }).lean();
    expect(n.link).toBe(`/calendar?tab=plans&planId=${plans.salesInd._id}`);
  });

  it('move request: stale version 409, then request changes on the version shown', async () => {
    const item = mine(await list('cm')).find((i) => i.kind === 'plan_move' && i.plan.id === String(plans.move._id));
    expect(item).toBeTruthy();
    const requestVersion = (await CalendarPlan.findById(plans.move._id).lean()).pendingMove.version;
    const url = `/api/calendar-plans/${plans.move._id}/move-request/decision`;
    const stale = await request(app).post(url).set(as('cm')).send({ action: 'approve', requestVersion: requestVersion + 1 });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('EDIT_REQUEST_CHANGED');
    const res = await request(app).post(url).set(as('cm')).send({ action: 'request_changes', comment: 'Stay on Sales', requestVersion });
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
