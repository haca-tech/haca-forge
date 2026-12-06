// H4: Review Hub finish. Notification links per kind (work review → Review Studio, calendar items →
// review mode, sent-back plan rows and requests → the SM Manager's grid row (monthly) or the plan
// (individual), sent-back step → Work Detail, flags → the hub's Flagged tab); the Review Studio
// queue in the hub's Work reviews order (one shared sort); the retired list routes answer 404.
// Disposable test DB, synthetic people, steps and plans; every date relative to today.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { Person } from '../src/modules/people/model.js';
import { WorkItem } from '../src/modules/workItems/model.js';
import { Submission } from '../src/modules/submissions/model.js';
import { RevisionFlag } from '../src/modules/feedback/model.js';
import { CalendarPlan } from '../src/modules/calendar/plan.model.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { Notification } from '../src/modules/notifications/model.js';
import { ActivityEvent } from '../src/modules/activity/model.js';
import { planOwnerLink, planReviewLink } from '../src/modules/calendar/reviewLink.js';
import { compareTodo, reviewOrderFields } from '../src/modules/reviewHub/order.js';
import { compareTodo as hubCompare } from '../src/modules/reviewHub/v2.service.js';
import { dayKeyFromToday, dayFromToday } from './helpers/dates.js';
import { checkAndCreateRevisionFlag } from '../src/modules/feedback/service.js';

const TAG = `H4HUB${Math.round(Math.random() * 1e6)}`;
const EMAIL = new RegExp(`@${TAG.toLowerCase()}\\.test$`);
const MONTH = `${2050 + Math.floor(Math.random() * 40)}-0${1 + Math.floor(Math.random() * 9)}`;
const day = (d) => new Date(`${MONTH}-${String(d).padStart(2, '0')}T06:30:00.000Z`);
const P = {};
const S = {};
const PL = {};
const R = {};
const dept = new mongoose.Types.ObjectId();
const tok = (u) => `Bearer ${jwt.sign({ userId: String(u._id), role: u.role, email: u.email }, env.JWT_SECRET, { expiresIn: '1h' })}`;
const as = (who) => ({
  get: (url, q = {}) => request(app).get(url).query(q).set('Authorization', tok(P[who])),
  post: (url, body = {}) => request(app).post(url).set('Authorization', tok(P[who])).send(body),
});
const istAt = (n, hh = 12) => new Date(`${dayKeyFromToday(n)}T${String(hh).padStart(2, '0')}:00:00+05:30`);
const noteFor = (who, filter) => Notification.findOne({ recipient: P[who]._id, ...filter }).sort({ createdAt: -1 }).lean();

async function mkStep(key, { owner = 'exec', calendar = 'sm', status = 'Feedback', due = 3, priority = 'Normal', submittedAt = null, stageKey = 'Edit' } = {}) {
  const w = await WorkItem.create({
    title: `${TAG} ${key}`, workType: 'Reel', stageKey, stageOrder: 1, status, isLocked: false, reviewRequired: true,
    calendar, ownerId: P[owner]._id, departmentId: dept, priority, deadline: dayFromToday(due), dueDate: dayFromToday(due), startedAt: istAt(-10),
    rounds: [{ roundNumber: 1, startedAt: istAt(-10), intervals: [] }],
  });
  if (submittedAt) {
    await Submission.create({ workItemId: w._id, stageKey, version: 1, kind: 'link', status: 'submitted', submittedById: P[owner]._id, submittedAt, linkUrl: `https://drive.google.com/file/d/${TAG}${key}/view` });
  }
  S[key] = w;
  return w;
}
const mkPlan = (key, kind, calendar, extra = {}) =>
  CalendarPlan.create({
    code: `${TAG}-${key}`, title: `${TAG} plan ${key}`, kind, calendar, status: 'Submitted',
    periodStart: new Date(`${MONTH}-01T00:00:00.000Z`), periodEnd: day(28), createdById: P.sm._id, submittedAt: new Date(Date.now() - 86400000), ...extra,
  }).then((p) => (PL[key] = p));
const mkRow = (key, plan, extra = {}) =>
  ContentPiece.create({
    planId: plan._id, topic: `${TAG} row ${key}`, contentType: 'Static Post', type: 'Static Post', pipeline: 'design', calendar: plan.calendar,
    rowStatus: 'approved', stagesGenerated: true, postingDate: day(15), createdById: P.sm._id, ...extra,
  }).then((r) => (R[key] = r));
const pendingEdit = (kind) => ({
  status: 'pending', kind, ops: [], reason: 'Client asked', source: 'grid', requestedById: P.sm._id,
  requestedAt: new Date(Date.now() - 3600000), version: 1, baseline: 'x', changes: [],
});

beforeAll(async () => {
  if (mongoose.connection.readyState === 0) await mongoose.connect(env.MONGODB_URI);
  for (const [k, role] of [['admin', 'admin'], ['cm', 'creative_lead'], ['sm', 'sm_manager'], ['exec', 'executive']]) {
    P[k] = await Person.create({ name: `${TAG} ${k}`, email: `${k}@${TAG.toLowerCase()}.test`, role, status: 'active', departmentId: dept });
  }
  // Work reviews in different shapes: Urgent, long waiting, due soon, due later, same-day ties.
  await mkStep('urgentNew', { priority: 'Urgent', due: 9, submittedAt: istAt(0, 9) });
  await mkStep('waitLong', { due: 9, submittedAt: istAt(-4) });
  await mkStep('waitMidDueSoon', { due: 1, submittedAt: istAt(-2) });
  await mkStep('waitMidDueLate', { due: 6, submittedAt: istAt(-2) });
  await mkStep('todayA', { due: 5, submittedAt: istAt(0, 8) });
  await mkStep('todayB', { due: 5, submittedAt: istAt(0, 11) });
  await mkStep('overdueDue', { due: -3, submittedAt: istAt(-1) });

  // Plans: a monthly SM plan and an individual Sales plan, each with a waiting row and requests.
  await mkPlan('mon', 'monthly', 'sm');
  await mkPlan('ind', 'individual', 'sales');
  await mkRow('monNew', PL.mon, { rowStatus: 'submitted', stagesGenerated: false, submittedById: P.sm._id, postingDate: day(10) });
  await mkRow('monEdit', PL.mon, { pendingEdit: pendingEdit('edit'), postingDate: day(12) });
  await mkRow('monDel', PL.mon, { pendingEdit: pendingEdit('delete'), postingDate: day(14) });
  await mkRow('indNew', PL.ind, { rowStatus: 'submitted', stagesGenerated: false, submittedById: P.sm._id, postingDate: day(11) });
  await mkRow('indEdit', PL.ind, { pendingEdit: pendingEdit('edit'), postingDate: day(13) });
  await mkRow('indDel', PL.ind, { pendingEdit: pendingEdit('delete'), postingDate: day(16) });
}, 120000);

afterAll(async () => {
  const steps = (await WorkItem.find({ title: new RegExp(`^${TAG} `) }).select('_id').lean()).map((w) => w._id);
  const people = (await Person.find({ email: EMAIL }).select('_id').lean()).map((p) => p._id);
  const plans = Object.values(PL).map((p) => p._id);
  const rows = (await ContentPiece.find({ planId: { $in: plans } }).select('_id').lean()).map((r) => r._id);
  await Submission.deleteMany({ workItemId: { $in: steps } });
  await RevisionFlag.deleteMany({ workItemId: { $in: steps } });
  await WorkItem.deleteMany({ $or: [{ _id: { $in: steps } }, { contentPieceId: { $in: rows } }] });
  await ActivityEvent.deleteMany({ entityId: { $in: [...plans, ...plans.map(String), ...rows, ...rows.map(String), ...steps, ...steps.map(String)] } });
  await ContentPiece.deleteMany({ planId: { $in: plans } });
  await CalendarPlan.deleteMany({ _id: { $in: plans } });
  await Notification.deleteMany({ recipient: { $in: people } });
  await Person.deleteMany({ email: EMAIL });
}, 60000);

describe('Review Studio queue = the hub\'s Work reviews order', () => {
  const mine = (titles) => titles.filter((t) => t.startsWith(`${TAG} `)).map((t) => t.replace(`${TAG} `, ''));

  it('the same steps come in the same order, from one shared sort', async () => {
    const hub = await as('cm').get('/api/review-hub/v2', { tab: 'work_reviews', q: TAG });
    expect(hub.status).toBe(200);
    const hubOrder = mine(hub.body.data.items.map((i) => i.title));
    const studio = await as('cm').get('/api/submissions/review-queue');
    expect(studio.status).toBe(200);
    const list = Array.isArray(studio.body) ? studio.body : studio.body.data;
    const studioOrder = mine(list.map((s) => s.workItemId.title));
    expect(hubOrder).toHaveLength(7);
    expect(studioOrder).toEqual(hubOrder);
    // Urgent first, then the longest wait, then due soonest; same-day ties by the time sent.
    expect(hubOrder).toEqual(['urgentNew', 'waitLong', 'waitMidDueSoon', 'waitMidDueLate', 'overdueDue', 'todayA', 'todayB']);
  });

  it('the hub re-exports the one sort; the sort fields match the hub item', () => {
    expect(hubCompare).toBe(compareTodo);
    const f = reviewOrderFields({ _id: 'w1', priority: 'urgent', deadline: dayFromToday(2) }, istAt(-3), new Date());
    expect(f).toMatchObject({ id: 'w1', overdue: false, priority: 'Urgent', waitingDays: 3, dueDate: dayKeyFromToday(2) });
  });
});

describe('Notification links (new notices)', () => {
  it('work review: a submitted version opens Review Studio on that version', async () => {
    const w = await mkStep('submitNow', { status: 'In Progress', due: 4, stageKey: 'Shoot' });
    const res = await as('exec').post(`/api/work/${w._id}/submit-link`, { links: [`https://drive.google.com/file/d/${TAG}shoot/view`], note: 'Shot today' });
    expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
    const latest = await Submission.findOne({ workItemId: w._id }).sort({ version: -1 }).lean();
    const notes = await Notification.find({ recipient: P.cm._id, type: { $in: ['submission_ready', 'approval_requested'] }, 'metadata.workItemId': w._id }).lean();
    expect(notes.length).toBeGreaterThan(0);
    for (const n of notes) {
      expect([`/feedback/review-studio?submissionId=${latest._id}`, `/feedback/review-studio?workItemId=${w._id}`]).toContain(n.link);
    }
  });

  it('sent-back step: the owner opens Work Detail', async () => {
    const sub = await Submission.findOne({ workItemId: S.todayB._id }).lean();
    const res = await as('cm').post(`/api/submissions/${sub._id}/request-revision`, { comment: 'Tighten the ending', rootCause: 'Brief unclear' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((await noteFor('exec', { type: 'revision_requested', 'metadata.workItemId': S.todayB._id })).link).toBe(`/work/${S.todayB._id}`);
  });

  it('round 4 flag: the hub Flagged tab on that step', async () => {
    const w = await mkStep('flagged', { status: 'In Progress', due: 4 });
    await WorkItem.updateOne({ _id: w._id }, { $set: { revisions: 3, rounds: [] } });
    await checkAndCreateRevisionFlag((await WorkItem.findById(w._id)).toObject());
    expect((await noteFor('cm', { type: 'revision.flagged', 'metadata.workItemId': w._id }))?.link).toBe(`/feedback?tab=flags&step=${w._id}`);
  });

  it('calendar items open review mode for every kind, monthly and individual', () => {
    const mon = { ...PL.mon.toObject() };
    const ind = { ...PL.ind.toObject() };
    expect(planReviewLink(mon, 'r1')).toBe(`/calendar/plan-grid?calendar=sm&month=${MONTH}&plan=${PL.mon._id}&review=r1`);
    expect(planReviewLink(mon, 'move')).toBe(`/calendar/plan-grid?calendar=sm&month=${MONTH}&plan=${PL.mon._id}&review=move`);
    expect(planReviewLink(ind, 'r1')).toBe(`/calendar?tab=plans&planId=${PL.ind._id}&review=r1`);
    expect(planReviewLink(ind, 'move')).toBe(`/calendar?tab=plans&planId=${PL.ind._id}&review=move`);
  });

  it('the hub item links for new rows, edit, delete and move are review mode links', async () => {
    await CalendarPlan.updateOne({ _id: PL.ind._id }, { $set: { pendingMove: { status: 'pending', calendar: 'other', reason: 'Belongs to Other', requestedById: P.sm._id, requestedAt: new Date(Date.now() - 600000), version: 1 } } });
    const res = await as('cm').get('/api/review-hub/v2', { tab: 'calendar_approvals', q: TAG });
    const byId = new Map(res.body.data.items.map((i) => [i.id, i]));
    expect(byId.get(`row-${R.monEdit._id}`).link).toBe(planReviewLink(PL.mon, String(R.monEdit._id)));
    expect(byId.get(`row-${R.monDel._id}`).link).toBe(planReviewLink(PL.mon, String(R.monDel._id)));
    expect(byId.get(`row-${R.indEdit._id}`).link).toBe(planReviewLink(PL.ind, String(R.indEdit._id)));
    expect(byId.get(`row-${R.indDel._id}`).link).toBe(planReviewLink(PL.ind, String(R.indDel._id)));
    expect(byId.get(`move-${PL.ind._id}`).link).toBe(planReviewLink(PL.ind, 'move'));
    const newRows = res.body.data.items.filter((i) => i.kind === 'plan_rows');
    expect(newRows.map((i) => i.link).sort()).toEqual([planReviewLink(PL.mon, String(R.monNew._id)), planReviewLink(PL.ind, String(R.indNew._id))].sort());
  });

  it('sent-back request (edit): the SM Manager opens the grid row (monthly) or the plan (individual)', async () => {
    for (const [plan, row] of [[PL.mon, R.monEdit], [PL.ind, R.indEdit]]) {
      const res = await as('cm').post(`/api/calendar-plans/${plan._id}/rows/${row._id}/edit-request/decision`, { action: 'request_changes', comment: 'Keep the old date', requestVersion: 1 });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const n = await noteFor('sm', { type: 'row_edit_changes_requested', 'metadata.contentPieceId': row._id });
      expect(n.link).toBe(plan.kind === 'monthly' ? `/calendar/plan-grid?calendar=sm&month=${MONTH}&plan=${plan._id}&row=${row._id}` : `/calendar?tab=plans&planId=${plan._id}`);
    }
  });

  it('decided delete request: the plan (the row is gone)', async () => {
    // A real delete request (the grid's baseline), then approved.
    const row = await mkRow('monDelReal', PL.mon, { postingDate: day(18) });
    const asked = await request(app).delete(`/api/calendar-plans/${PL.mon._id}/rows/${row._id}`).set('Authorization', tok(P.sm)).send({ reason: 'Client cancelled this post' });
    expect(asked.status, JSON.stringify(asked.body)).toBe(200);
    const version = (await ContentPiece.findById(row._id).lean()).pendingEdit.version;
    const res = await as('cm').post(`/api/calendar-plans/${PL.mon._id}/rows/${row._id}/edit-request/decision`, { action: 'approve', requestVersion: version });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const n = await noteFor('sm', { type: 'row_edit_approved', 'metadata.contentPieceId': row._id });
    expect(n.link).toBe(`/calendar/plan-grid?calendar=sm&month=${MONTH}&plan=${PL.mon._id}`);
  });

  it('sent-back move request: the plan', async () => {
    const res = await as('cm').post(`/api/calendar-plans/${PL.ind._id}/move-request/decision`, { action: 'request_changes', comment: 'Stay on Sales', requestVersion: 1 });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const n = await noteFor('sm', { type: 'row_edit_changes_requested', 'metadata.planId': PL.ind._id, 'metadata.kind': 'move' });
    expect(n.link).toBe(`/calendar?tab=plans&planId=${PL.ind._id}`);
  });

  it('sent-back new row: the grid row (monthly) or the plan (individual)', async () => {
    for (const [plan, row] of [[PL.mon, R.monNew], [PL.ind, R.indNew]]) {
      const res = await as('cm').post(`/api/calendar-plans/${plan._id}/review`, { action: 'request_changes', changes: [{ rowId: String(row._id), comment: 'Give it a clearer topic.' }] });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const n = await noteFor('sm', { type: 'plan_changes_requested', 'metadata.planId': plan._id });
      expect(n.link).toBe(plan.kind === 'monthly' ? `/calendar/plan-grid?calendar=sm&month=${MONTH}&plan=${plan._id}&row=${row._id}` : `/calendar?tab=plans&planId=${plan._id}`);
    }
  });

  it('planOwnerLink: monthly with and without a row, individual', () => {
    expect(planOwnerLink(PL.mon, 'r9')).toBe(`/calendar/plan-grid?calendar=sm&month=${MONTH}&plan=${PL.mon._id}&row=r9`);
    expect(planOwnerLink(PL.mon)).toBe(`/calendar/plan-grid?calendar=sm&month=${MONTH}&plan=${PL.mon._id}`);
    expect(planOwnerLink(PL.ind, 'r9')).toBe(`/calendar?tab=plans&planId=${PL.ind._id}`);
  });
});

describe('Retired routes', () => {
  it('GET /api/review-hub and /api/review-hub/requests: 404; v2, counts and the timeline stay', async () => {
    for (const who of ['cm', 'admin', 'sm']) {
      expect((await as(who).get('/api/review-hub')).status, who).toBe(404);
      expect((await as(who).get('/api/review-hub/requests')).status, who).toBe(404);
      expect((await as(who).get('/api/review-hub/v2/counts')).status, who).toBe(200);
    }
    expect((await as('cm').get('/api/review-hub/v2')).status).toBe(200);
    expect((await as('cm').get(`/api/review-hub/steps/${S.waitLong._id}/timeline`)).status).toBe(200);
  });
});
