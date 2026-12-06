// H1: Review Hub v2 (GET /api/review-hub/v2 and /v2/counts), the shared step label (B1) and the
// "a step waiting for review is never overdue" rule (B2) in the time labels, the R1 engine, My Work
// and the Review Studio queue. Part of the date run (TZ=UTC, TZ=Asia/Kolkata, CLOCK_SHIFT_DAYS=60):
// every date is relative to today (IST). Disposable test DB, synthetic people, steps and plans.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { formatShortDate, nowCounts, statusBucketOf, stepOverdueDays, stepStatusLabel, stepTimeLabels, submissionStatusLabel, stuckAt, rootCause } from '@mmp/shared';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { Person } from '../src/modules/people/model.js';
import { WorkItem } from '../src/modules/workItems/model.js';
import { Submission } from '../src/modules/submissions/model.js';
import { RevisionFlag } from '../src/modules/feedback/model.js';
import { PauseRequest } from '../src/modules/workItems/pauseRequest.model.js';
import { CalendarPlan } from '../src/modules/calendar/plan.model.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { evaluateSteps } from '../src/modules/workItems/timeLabels.js';
import { compareTodo, orderByPlanGroups, shortTitle, HISTORY_DAYS, PAGE_SIZE } from '../src/modules/reviewHub/v2.service.js';
import { dayKeyFromToday, dayFromToday } from './helpers/dates.js';

const TAG = `H1HUB${Math.round(Math.random() * 1e6)}`;
const EMAIL = new RegExp(`@${TAG.toLowerCase()}\\.test$`);
const P = {};
const S = {};
const PL = {};
const R = {};
const dept = new mongoose.Types.ObjectId();
const tok = (u) => jwt.sign({ userId: String(u._id), role: u.role, email: u.email }, env.JWT_SECRET, { expiresIn: '1h' });
const get = (who, url, q = {}) => request(app).get(url).query(q).set('Authorization', `Bearer ${tok(P[who])}`);
/** An IST moment on the day n days from today. */
const istAt = (n, hh = 12) => new Date(`${dayKeyFromToday(n)}T${String(hh).padStart(2, '0')}:00:00+05:30`);
const LONG = 'a very long step title that goes on and on about the open day reel for the alumni and their families and friends';

async function mkStep(key, { owner = 'exec', calendar = 'sm', status = 'Feedback', due = 3, priority = 'Normal', revisions = 0, versions = [], extra = {}, title } = {}) {
  const w = await WorkItem.create({
    title: `${TAG} ${title || key}`,
    workType: 'Reel', stageKey: 'Edit', stageOrder: 1, status, isLocked: false, reviewRequired: true,
    calendar, ownerId: P[owner]._id, departmentId: dept, priority,
    deadline: dayFromToday(due), startedAt: istAt(-10), revisions, ...extra,
  });
  let v = 0;
  for (const s of versions) {
    v += 1;
    await Submission.create({ workItemId: w._id, stageKey: 'Edit', version: v, kind: 'link', status: s.status, submittedById: P[owner]._id, submittedAt: s.at, reviewedAt: s.reviewedAt || null, linkUrl: `https://drive.google.com/file/d/${TAG}${v}` });
  }
  S[key] = w;
  return w;
}

const mkPlan = (key, { kind = 'monthly', calendar = 'sm', by = 'sm', extra = {} } = {}) =>
  CalendarPlan.create({
    code: `${TAG}-${key}`, title: `${TAG} plan ${key}`, kind, calendar,
    periodStart: kind === 'monthly' ? new Date(`${dayKeyFromToday(20).slice(0, 7)}-01T00:00:00Z`) : dayFromToday(0),
    periodEnd: dayFromToday(60), createdById: P[by]._id, submittedAt: istAt(-2), ...extra,
  }).then((p) => (PL[key] = p));
const mkRow = (key, plan, extra = {}) =>
  ContentPiece.create({
    planId: plan._id, topic: `${TAG} row ${key}`, contentType: 'Static Post', type: 'Static Post', pipeline: 'design', calendar: plan.calendar,
    rowStatus: 'approved', postingDate: dayFromToday(12), createdById: plan.createdById, ...extra,
  }).then((r) => (R[key] = r));
const pendingEdit = (by, extra = {}) => ({ status: 'pending', kind: 'edit', ops: [], reason: 'Client changed the date', source: 'grid', requestedById: P[by]._id, requestedAt: istAt(-1), version: 1, baseline: 'x', changes: [], ...extra });

const hub = (who, q = {}) => get(who, '/api/review-hub/v2', { q: TAG, ...q });
const counts = (who, q = {}) => get(who, '/api/review-hub/v2/counts', { q: TAG, ...q });
const titles = (res) => res.body.data.items.map((i) => i.title.replace(`${TAG} `, ''));

beforeAll(async () => {
  if (mongoose.connection.readyState === 0) await mongoose.connect(env.MONGODB_URI);
  for (const [k, role] of [['admin', 'admin'], ['cm', 'creative_lead'], ['gm', 'growth_lead'], ['head', 'creative_head'], ['prod', 'production_head'], ['sm', 'sm_manager'], ['exec', 'executive'], ['exec2', 'executive'], ['viewer', 'viewer']]) {
    P[k] = await Person.create({ name: `${TAG} ${k}`, email: `${k}@${TAG.toLowerCase()}.test`, role, status: 'active', departmentId: dept });
  }
  // Waiting for review.
  await mkStep('onTime', { due: -1, title: `onTime ${LONG}`, versions: [{ status: 'submitted', at: istAt(-1, 18) }] });
  await mkStep('late', { calendar: 'sales', due: -4, versions: [{ status: 'submitted', at: istAt(-2) }] });
  await mkStep('ads', { calendar: 'ads', due: 3, versions: [{ status: 'submitted', at: istAt(0, 9) }] });
  await mkStep('urgent', { due: 5, priority: 'Urgent', versions: [{ status: 'submitted', at: istAt(0, 9) }] });
  // A resubmission after changes: still waiting (B1: never "Changes requested").
  await mkStep('resubmitted', { due: 2, revisions: 1, versions: [{ status: 'changes_requested', at: istAt(-5), reviewedAt: istAt(-4) }, { status: 'submitted', at: istAt(0, 10) }] });
  // Sent back.
  await mkStep('sentBack', { due: 2, revisions: 1, versions: [{ status: 'changes_requested', at: istAt(-3), reviewedAt: istAt(-1) }] });
  await mkStep('rework', { status: 'In Progress', due: -3, revisions: 1, versions: [{ status: 'changes_requested', at: istAt(-5), reviewedAt: istAt(-4) }] });
  await mkStep('notSubmitted', { status: 'In Progress', due: -2 });
  await mkStep('smOwn', { owner: 'sm', due: 4, revisions: 1, versions: [{ status: 'changes_requested', at: istAt(-3), reviewedAt: istAt(-2) }] });
  // History: approved 2 days ago (in) and 40 days ago (out).
  await mkStep('histNew', { status: 'Approved', due: -3, versions: [{ status: 'approved', at: istAt(-4), reviewedAt: istAt(-2) }], extra: { approvedAt: istAt(-2) } });
  await mkStep('histOld', { status: 'Approved', due: -42, versions: [{ status: 'approved', at: istAt(-41), reviewedAt: istAt(-40) }], extra: { approvedAt: istAt(-40) } });
  for (let i = 0; i < 22; i++) {
    await mkStep(`histPage${i}`, { calendar: 'other', status: 'Approved', due: -5, versions: [{ status: 'approved', at: istAt(-6), reviewedAt: istAt(-3) }], extra: { approvedAt: istAt(-3) } });
  }
  // A pause request and a round-4 flag.
  await mkStep('paused', { status: 'In Progress', due: 6, owner: 'exec2' });
  await PauseRequest.create({ workItemId: S.paused._id, ownerId: P.exec2._id, reason: 'urgent_task', note: 'private note', requestedAt: istAt(-1) });
  await mkStep('flagged', { due: 8, revisions: 3, versions: [{ status: 'changes_requested', at: istAt(-6), reviewedAt: istAt(-5) }] });
  await RevisionFlag.create({ workItemId: S.flagged._id, ownerId: P.exec._id, revisionsCount: 3, isFlagged: true, flaggedAt: istAt(-2) });

  // Plans: monthly SM plan with submitted rows and requests; individual Sales plan with a move;
  // Ads plan (Growth Manager); a plan created by the Creative Manager (never their own).
  await mkPlan('smMonthly');
  await mkRow('sub1', PL.smMonthly, { rowStatus: 'submitted', postingDate: dayFromToday(15) });
  await mkRow('sub2', PL.smMonthly, { rowStatus: 'submitted', postingDate: dayFromToday(9) });
  await mkRow('edit', PL.smMonthly, { pendingEdit: pendingEdit('sm', { cells: { postingDate: dayKeyFromToday(7) } }) });
  await mkRow('del', PL.smMonthly, { pendingEdit: pendingEdit('sm', { kind: 'delete', reason: 'Client cancelled' }) });
  await mkRow('back', PL.smMonthly, { rowStatus: 'changes_requested', changeRequest: { message: 'Fix the topic', requestedById: P.cm._id, requestedAt: istAt(-1) } });
  await mkRow('editBack', PL.smMonthly, { pendingEdit: pendingEdit('sm', { status: 'changes_requested', comment: 'Pick another date', commentById: P.cm._id, commentAt: istAt(-1) }) });
  await mkPlan('salesInd', { kind: 'individual', calendar: 'sales', extra: { pendingMove: { status: 'pending', calendar: 'other', reason: 'Belongs to Other', requestedById: P.sm._id, requestedAt: istAt(-3), version: 1 } } });
  await mkRow('salesRow', PL.salesInd, { postingDate: dayFromToday(4) });
  await mkPlan('adsInd', { kind: 'individual', calendar: 'ads' });
  await mkRow('adsSub', PL.adsInd, { rowStatus: 'submitted', postingDate: dayFromToday(6) });
  await mkPlan('cmOwn', { by: 'cm' });
  await mkRow('cmOwnSub', PL.cmOwn, { rowStatus: 'submitted' });
}, 120000);

afterAll(async () => {
  const steps = (await WorkItem.find({ title: new RegExp(`^${TAG} `) }).select('_id').lean()).map((w) => w._id);
  await Submission.deleteMany({ workItemId: { $in: steps } });
  await RevisionFlag.deleteMany({ workItemId: { $in: steps } });
  await PauseRequest.deleteMany({ workItemId: { $in: steps } });
  await WorkItem.deleteMany({ _id: { $in: steps } });
  const plans = Object.values(PL).map((p) => p._id);
  await ContentPiece.deleteMany({ planId: { $in: plans } });
  await CalendarPlan.deleteMany({ _id: { $in: plans } });
  await Person.deleteMany({ email: EMAIL });
}, 60000);

describe('B1: one shared step label', () => {
  it('stepStatusLabel follows the latest version, never the raw Feedback status', () => {
    expect(stepStatusLabel({ status: 'Feedback', latestSubmissionStatus: 'submitted', revisions: 0 })).toBe('Waiting for approval');
    expect(stepStatusLabel({ status: 'Feedback', latestSubmissionStatus: 'submitted', revisions: 2 })).toBe('Waiting for approval');
    expect(stepStatusLabel({ status: 'Feedback', latestSubmissionStatus: 'changes_requested', revisions: 1 })).toBe('Changes requested');
    expect(stepStatusLabel({ status: 'In Progress', latestSubmissionStatus: 'changes_requested', revisions: 1 })).toBe('Rework in progress');
    expect(stepStatusLabel({ status: 'Feedback', awaitingReview: true, revisions: 3 })).toBe('Waiting for approval');
    expect(stepStatusLabel({ status: 'Pending' })).toBe('Waiting for approval');
    expect(stepStatusLabel({ status: 'In Progress' })).toBe('In progress');
    expect(stepStatusLabel({ status: 'Not Started', isLocked: true })).toBe('Locked');
    expect(stepStatusLabel({ status: 'Approved' })).toBe('Approved');
    expect(submissionStatusLabel('submitted')).toBe('Waiting for approval');
    expect(submissionStatusLabel('changes_requested')).toBe('Changes requested');
    expect(submissionStatusLabel('approved')).toBe('Approved');
  });

  it('the old hub list and the step panel: waiting v1 and a resubmission say "Waiting for approval"', async () => {
    const res = await get('cm', '/api/review-hub', { tab: 'waiting', q: TAG });
    const byTitle = new Map(res.body.data.items.map((i) => [i.title.replace(`${TAG} `, ''), i]));
    expect(byTitle.get('resubmitted').statusLabel).toBe('Waiting for approval');
    expect([...byTitle.values()].every((i) => i.statusLabel === 'Waiting for approval')).toBe(true);
    for (const [key, label] of [['onTime', 'Waiting for approval'], ['resubmitted', 'Waiting for approval'], ['sentBack', 'Changes requested'], ['rework', 'Rework in progress']]) {
      const t = await get('cm', `/api/review-hub/steps/${S[key]._id}/timeline`);
      expect(t.body.data.step.statusLabel, key).toBe(label);
    }
  });

  it('v2 items carry the same label', async () => {
    const res = await hub('cm', { tab: 'sent_back' });
    const byTitle = new Map(res.body.data.items.map((i) => [i.title.replace(`${TAG} `, ''), i]));
    expect(byTitle.get('sentBack').statusLabel).toBe('Changes requested');
    expect(byTitle.get('rework').statusLabel).toBe('Rework in progress');
  });
});

describe('B2: a step waiting for review is never overdue', () => {
  it('time labels: waiting → no Overdue; rework past due → "Rework overdue"; not submitted → Overdue', async () => {
    const steps = await WorkItem.find({ _id: { $in: [S.onTime._id, S.late._id, S.rework._id, S.notSubmitted._id] } }).lean();
    const facts = await evaluateSteps(steps, { withElapsed: false });
    const kinds = (key) => facts.get(String(S[key]._id)).labels;
    expect(kinds('onTime').filter((l) => l.kind === 'overdue')).toEqual([]);
    expect(kinds('late').filter((l) => l.kind === 'overdue')).toEqual([]);
    expect(kinds('rework').find((l) => l.kind === 'overdue')).toMatchObject({ text: 'Rework overdue 3 days', days: 3 });
    expect(kinds('notSubmitted').find((l) => l.kind === 'overdue')).toMatchObject({ text: 'Overdue by 2 days', days: 2 });
    // The shared function on its own: the review state decides.
    const due = dayFromToday(-2);
    expect(stepTimeLabels({ status: 'Feedback', deadline: due }, { reviewState: 'awaiting_review' }).some((l) => l.kind === 'overdue')).toBe(false);
    expect(stepTimeLabels({ status: 'Feedback', deadline: due, awaitingReview: true }).some((l) => l.kind === 'overdue')).toBe(false);
    expect(stepTimeLabels({ status: 'Feedback', deadline: due }, { reviewState: 'changes_requested' })[0].text).toBe('Rework overdue 2 days');
  });

  it('v2: on its due date → on time; late → days late; waiting days counted; never overdue', async () => {
    const res = await hub('cm', { tab: 'work_reviews' });
    const it = (key) => res.body.data.items.find((i) => i.id === String(S[key]._id));
    expect(it('onTime')).toMatchObject({ kind: 'work_review', submittedState: 'on_time', submittedLabel: 'Submitted on time', daysLate: 0, waitingDays: 1, waitingLabel: 'Waiting 1 day for review', overdue: false, statusLabel: 'Waiting for approval' });
    expect(it('late')).toMatchObject({ submittedState: 'late', submittedLabel: 'Submitted 2 days late', daysLate: 2, waitingDays: 2, overdue: false });
    expect(it('urgent')).toMatchObject({ submittedState: 'on_time', waitingDays: 0, waitingLabel: 'Waiting since today for review' });
  });

  it('v2: a sent-back step past its due day is overdue ("Rework overdue"), split by sub-state', async () => {
    const res = await hub('cm', { tab: 'sent_back' });
    const it = (key) => res.body.data.items.find((i) => i.id === String(S[key]._id));
    expect(it('rework')).toMatchObject({ kind: 'sent_back', subState: 'rework', subStateLabel: 'Rework in progress', overdue: true, overdueDays: 3, overdueLabel: 'Rework overdue 3 days' });
    expect(it('sentBack')).toMatchObject({ subState: 'not_started', subStateLabel: 'Changes requested – not started', overdue: false });
  });

  it('R1 engine: a waiting step is never overdue; the row is "Waiting for approval"; the root cause stays the approval wait', () => {
    const now = istAt(0);
    const waiting = { id: 'a', stageKey: 'Edit', stageOrder: 1, status: 'Feedback', awaitingReview: true, deadline: dayFromToday(-3), firstSubmittedAt: istAt(-3), latestSubmittedAt: istAt(-3), ownerId: 'o', ownerName: 'Owner', approverNames: ['CM'] };
    expect(stepOverdueDays(waiting, now)).toBe(0);
    expect(stepOverdueDays({ ...waiting, awaitingReview: false, status: 'In Progress' }, now)).toBe(3);
    const row = { id: 'r', rowStatus: 'approved', postingDate: dayFromToday(5) };
    expect(statusBucketOf(row, [waiting], now)).toBe('waiting_approval');
    expect(statusBucketOf(row, [{ ...waiting, awaitingReview: false, status: 'In Progress' }], now)).toBe('overdue');
    expect(stuckAt([waiting], now)).toMatchObject({ state: 'waiting_approval', days: 3 });
    expect(rootCause([waiting], null, now).root).toMatchObject({ kind: 'approval_wait', days: 3 });
    // Dashboard v2 "right now": the waiting step counts under Waiting for approval, not Overdue now.
    const rows = [{ ...row, id: 'r1' }, { ...row, id: 'r2' }];
    const both = [{ ...waiting, rowId: 'r1' }, { ...waiting, id: 'b', rowId: 'r2', awaitingReview: false, status: 'In Progress' }];
    expect(nowCounts(rows, both, now)).toMatchObject({ overdueNow: 1, waitingApproval: { count: 1, oldestDays: 3 } });
  });

  it('My Work: a waiting step past due is not under Overdue; rework and not-submitted steps are', async () => {
    const res = await get('exec', '/api/work/my-work');
    const ids = (list) => list.map((i) => String(i._id));
    const d = res.body.data;
    expect(ids(d.overdue)).not.toContain(String(S.onTime._id));
    expect(ids(d.overdue)).not.toContain(String(S.late._id));
    expect(ids(d.upcoming)).toContain(String(S.onTime._id));
    expect(ids(d.overdue)).toContain(String(S.rework._id));
    expect(ids(d.overdue)).toContain(String(S.notSubmitted._id));
    const reworkCard = d.overdue.find((i) => String(i._id) === String(S.rework._id));
    expect(reworkCard.timeLabels.find((l) => l.kind === 'overdue').text).toBe('Rework overdue 3 days');
  });

  it('Review Studio queue: waiting days are IST calendar days', async () => {
    const res = await get('cm', '/api/submissions/review-queue');
    const row = (key) => res.body.data.find((s) => String(s.workItemId?._id || s.workItemId) === String(S[key]._id));
    expect(row('onTime').waitingDays).toBe(1); // sent yesterday 18:00 IST: 1 day, whatever the hour now
    expect(row('urgent').waitingDays).toBe(0);
    expect(row('late').waitingDays).toBe(2);
  });
});

describe('Routing: who sees which items', () => {
  const ids = (res) => res.body.data.items.map((i) => i.id);
  it('Creative Manager: no Ads items, never their own plan', async () => {
    const reviews = await hub('cm', { tab: 'work_reviews' });
    expect(ids(reviews)).not.toContain(String(S.ads._id));
    expect(titles(reviews)).toEqual(expect.arrayContaining(['late', 'urgent', 'resubmitted']));
    const plans = await hub('cm', { tab: 'calendar_approvals' });
    expect(ids(plans)).not.toContain(`plan-${PL.adsInd._id}`);
    expect(ids(plans)).not.toContain(`plan-${PL.cmOwn._id}`);
    expect(ids(plans)).toEqual(expect.arrayContaining([`plan-${PL.smMonthly._id}`, `row-${R.edit._id}`, `row-${R.del._id}`, `move-${PL.salesInd._id}`]));
  });

  it('Growth Manager: Ads only', async () => {
    const reviews = await hub('gm', { tab: 'work_reviews' });
    expect(ids(reviews)).toEqual([String(S.ads._id)]);
    const plans = await hub('gm', { tab: 'calendar_approvals' });
    expect(ids(plans)).toEqual([`plan-${PL.adsInd._id}`]);
    expect((await hub('gm', { tab: 'pauses' })).body.data.items).toEqual([]);
    expect((await hub('gm', { tab: 'flags' })).body.data.items).toEqual([]);
  });

  it('admin: every calendar, including the Creative Manager\'s own plan', async () => {
    expect(ids(await hub('admin', { tab: 'work_reviews' }))).toEqual(expect.arrayContaining([String(S.ads._id), String(S.late._id), String(S.onTime._id)]));
    expect(ids(await hub('admin', { tab: 'calendar_approvals' }))).toEqual(expect.arrayContaining([`plan-${PL.adsInd._id}`, `plan-${PL.cmOwn._id}`, `plan-${PL.smMonthly._id}`]));
  });

  it('nobody sees their own work or requests as something to decide', async () => {
    // The SM Manager's own step is followed by the Creative Manager, and is the SM Manager's own to act on.
    expect(ids(await hub('cm', { tab: 'sent_back' }))).toContain(String(S.smOwn._id));
    expect(ids(await hub('sm', { tab: 'my_steps_sent_back' }))).toEqual([String(S.smOwn._id)]);
    // The Executive sees only their own steps.
    const mine = await hub('exec', { tab: 'needs_my_action' });
    expect(ids(mine)).not.toContain(String(S.smOwn._id));
    expect(ids(mine)).toEqual(expect.arrayContaining([String(S.sentBack._id), String(S.rework._id)]));
    expect(ids(await hub('exec2', { tab: 'needs_my_action' }))).toEqual([]);
  });

  it('pauses and flags are decided in the hub (link null); read-only heads see them without actions', async () => {
    const pauses = await hub('cm', { tab: 'pauses' });
    expect(pauses.body.data.items).toHaveLength(1);
    expect(pauses.body.data.items[0]).toMatchObject({ kind: 'pause', owner: `${TAG} exec2`, reason: 'Pause requested: Urgent task', canAct: true, link: null, waitingDays: 1 });
    expect(JSON.stringify(pauses.body.data)).not.toContain('private note');
    const flags = await hub('cm', { tab: 'flags' });
    expect(flags.body.data.items[0]).toMatchObject({ kind: 'flag', canAct: true, link: null, waitingDays: 2 });
    for (const who of ['head', 'prod']) {
      const res = await hub(who, { tab: 'pauses' });
      expect(res.body.data.readOnly).toBe(true);
      expect(res.body.data.items.every((i) => i.canAct === false)).toBe(true);
    }
  });
});

describe('Tabs and counts per role', () => {
  const tabKeys = (res) => res.body.data.tabs.map((t) => t.key);
  it('each role gets its tabs; the viewer gets 403 (unchanged)', async () => {
    const approver = ['work_reviews', 'calendar_approvals', 'pauses', 'flags', 'sent_back', 'history'];
    for (const who of ['cm', 'gm', 'admin', 'head', 'prod']) expect(tabKeys(await hub(who)), who).toEqual(approver);
    expect(tabKeys(await hub('sm'))).toEqual(['sent_back_to_me', 'waiting_for_approver', 'my_steps_sent_back', 'history']);
    expect(tabKeys(await hub('exec'))).toEqual(['needs_my_action', 'waiting', 'history']);
    expect((await hub('viewer')).status).toBe(403);
    expect((await counts('viewer')).status).toBe(403);
    expect((await hub('cm')).body.data.tabs.map((t) => t.group)).toEqual(['todo', 'todo', 'todo', 'todo', 'follow', 'follow']);
  });

  it('counts equal list totals, on /v2 and /v2/counts, for every role and tab', async () => {
    for (const who of ['cm', 'gm', 'admin', 'head', 'sm', 'exec']) {
      const c = (await counts(who)).body.data;
      for (const t of c.tabs) {
        const res = await hub(who, { tab: t.key });
        expect(res.body.data.itemsTotal, `${who} ${t.key}`).toBe(t.count);
        expect(res.body.data.tabs.find((x) => x.key === t.key).count, `${who} ${t.key}`).toBe(t.count);
      }
    }
  });

  it('total = what this person must act on; read-only roles 0', async () => {
    const c = async (who) => (await counts(who)).body.data;
    const cm = await c('cm');
    expect(cm.total).toBe(cm.counts.work_reviews + cm.counts.calendar_approvals + cm.counts.pauses + cm.counts.flags);
    expect(cm.counts).toMatchObject({ work_reviews: 4, calendar_approvals: 4, pauses: 1, flags: 1 });
    expect((await c('gm')).total).toBe(2);
    const sm = await c('sm');
    expect(sm.counts).toMatchObject({ sent_back_to_me: 2, waiting_for_approver: 5, my_steps_sent_back: 1 });
    expect(sm.total).toBe(3);
    const exec = await c('exec');
    expect(exec.counts).toMatchObject({ needs_my_action: 3, waiting: 5 });
    expect(exec.total).toBe(3);
    for (const who of ['head', 'prod']) {
      const ro = await c(who);
      expect(ro.total, who).toBe(0);
      expect(ro.counts.work_reviews, who).toBeGreaterThan(0);
    }
  });

  it('the SM Manager: sent back with the approver\'s comment; own requests waiting with wait days', async () => {
    const back = (await hub('sm', { tab: 'sent_back_to_me' })).body.data.items;
    expect(back.find((i) => i.id === `rowstatus-${R.back._id}`)).toMatchObject({ kind: 'sent_back', requestType: 'plan_row', comment: 'Fix the topic', canAct: true });
    expect(back.find((i) => i.id === `row-${R.editBack._id}`)).toMatchObject({ kind: 'sent_back', requestType: 'edit', comment: 'Pick another date', reason: 'Changes requested on your edit request: Pick another date' });
    const waiting = (await hub('sm', { tab: 'waiting_for_approver' })).body.data.items;
    expect(waiting.map((i) => i.requestType).sort()).toEqual(['delete', 'edit', 'move', 'plan_rows', 'plan_rows']);
    expect(waiting.find((i) => i.requestType === 'move')).toMatchObject({ kind: 'my_request', waitingDays: 3, canAct: false });
  });
});

describe('Order, history, titles', () => {
  it('to-do order: overdue or Urgent first, then longest waiting, then due soonest', async () => {
    const res = await hub('cm', { tab: 'work_reviews' });
    expect(titles(res).map((t) => t.split(' ')[0])).toEqual(['urgent', 'late', 'onTime', 'resubmitted']);
    const a = { id: 'a', overdue: false, priority: 'Normal', waitingDays: 1, dueDate: '2030-01-05', at: null };
    expect([{ ...a, id: 'b', dueDate: '2030-01-03' }, a, { ...a, id: 'c', overdue: true, waitingDays: 0 }, { ...a, id: 'd', waitingDays: 4 }].sort(compareTodo).map((x) => x.id)).toEqual(['c', 'd', 'b', 'a']);
  });

  it('calendar approvals: a plan\'s items stay together, groups ordered by their most urgent item', async () => {
    const res = await hub('cm', { tab: 'calendar_approvals' });
    const planIds = res.body.data.items.map((i) => i.plan.id);
    const smAt = planIds.map((p, i) => (p === String(PL.smMonthly._id) ? i : -1)).filter((i) => i >= 0);
    expect(smAt).toEqual([smAt[0], smAt[0] + 1, smAt[0] + 2]);
    // The Sales move has waited 3 days, longer than anything in the SM plan (2 days): first.
    expect(res.body.data.items[0].kind).toBe('plan_move');
    const grouped = orderByPlanGroups([
      { id: 'x1', plan: { id: 'X' }, overdue: false, priority: 'Normal', waitingDays: 0, dueDate: null, at: null },
      { id: 'y1', plan: { id: 'Y' }, overdue: false, priority: 'Normal', waitingDays: 1, dueDate: null, at: null },
      { id: 'x2', plan: { id: 'X' }, overdue: false, priority: 'Urgent', waitingDays: 0, dueDate: null, at: null },
    ]);
    expect(grouped.map((g) => g.id)).toEqual(['x2', 'x1', 'y1']);
  });

  it('plan items: earliest posting date involved as the due date, never overdue', async () => {
    const res = await hub('cm', { tab: 'calendar_approvals' });
    const it = (id) => res.body.data.items.find((i) => i.id === id);
    expect(it(`plan-${PL.smMonthly._id}`)).toMatchObject({ kind: 'plan_rows', dueDate: dayKeyFromToday(9), reason: '2 rows waiting for plan approval', overdue: false, requester: `${TAG} sm`, waitingDays: 2 });
    expect(it(`row-${R.edit._id}`)).toMatchObject({ kind: 'row_edit', dueDate: dayKeyFromToday(7), reason: 'Edit requested: Client changed the date' });
    expect(it(`row-${R.del._id}`)).toMatchObject({ kind: 'row_delete', reason: 'Delete requested: Client cancelled' });
    expect(it(`move-${PL.salesInd._id}`)).toMatchObject({ kind: 'plan_move', dueDate: dayKeyFromToday(4), reason: 'Move to Other requested: Belongs to Other' });
    expect(it(`row-${R.edit._id}`).dueLabel).toBe(formatShortDate(dayFromToday(7)));
    expect(res.body.data.items.every((i) => i.overdue === false)).toBe(true);
  });

  it(`history: only the last ${HISTORY_DAYS} days, newest first, ${PAGE_SIZE} a page`, async () => {
    const p1 = (await hub('cm', { tab: 'history' })).body.data;
    expect(p1.itemsTotal).toBe(23); // histNew + 22 (histOld is 40 days old)
    expect(p1.items).toHaveLength(PAGE_SIZE);
    expect(p1.pages).toBe(2);
    expect(p1.items[0].id).toBe(String(S.histNew._id));
    const p2 = (await hub('cm', { tab: 'history', page: 2 })).body.data;
    expect(p2.items).toHaveLength(3);
    expect([...p1.items, ...p2.items].map((i) => i.id)).not.toContain(String(S.histOld._id));
    expect((await hub('cm', { tab: 'history', page: 0 })).status).toBe(400);
    expect((await hub('cm', { calendar: 'nope' })).status).toBe(400);
  });

  it('shortTitle ≤ 90 characters; the full title is kept', async () => {
    const res = await hub('cm', { tab: 'work_reviews' });
    const it = res.body.data.items.find((i) => i.id === String(S.onTime._id));
    expect(it.title).toBe(`${TAG} onTime ${LONG}`);
    expect(it.shortTitle.length).toBeLessThanOrEqual(90);
    expect(it.shortTitle.endsWith('…')).toBe(true);
    expect(shortTitle('short')).toBe('short');
    for (const i of res.body.data.items) expect(i.shortTitle.length).toBeLessThanOrEqual(90);
  });

  it('plain words only: no raw status values in any text', async () => {
    for (const who of ['cm', 'sm', 'exec']) {
      const c = (await counts(who)).body.data;
      for (const t of c.tabs) {
        const items = (await hub(who, { tab: t.key })).body.data.items;
        for (const i of items) {
          for (const f of ['reason', 'statusLabel', 'submittedLabel', 'waitingLabel', 'overdueLabel', 'subStateLabel', 'dueLabel']) {
            expect(String(i[f]), `${who} ${t.key} ${f}`).not.toMatch(/changes_requested|awaiting_review|rework_in_progress|In Progress|Feedback|_/);
          }
        }
      }
    }
  });
});

describe('Links', () => {
  it('per kind and plan kind', async () => {
    const reviews = (await hub('cm', { tab: 'work_reviews' })).body.data.items;
    const latest = await Submission.findOne({ workItemId: S.onTime._id }).sort({ version: -1 }).lean();
    expect(reviews.find((i) => i.id === String(S.onTime._id)).link).toBe(`/feedback/review-studio?submissionId=${latest._id}`);
    const plans = (await hub('cm', { tab: 'calendar_approvals' })).body.data.items;
    const month = dayKeyFromToday(20).slice(0, 7);
    expect(plans.find((i) => i.id === `row-${R.edit._id}`).link).toBe(`/calendar/plan-grid?calendar=sm&month=${month}&plan=${PL.smMonthly._id}&review=${R.edit._id}`);
    expect(plans.find((i) => i.id === `plan-${PL.smMonthly._id}`).link).toBe(`/calendar/plan-grid?calendar=sm&month=${month}&plan=${PL.smMonthly._id}&review=${R.sub2._id}`);
    expect(plans.find((i) => i.id === `move-${PL.salesInd._id}`).link).toBe(`/calendar?tab=plans&planId=${PL.salesInd._id}&review=move`);
    expect((await hub('gm', { tab: 'calendar_approvals' })).body.data.items[0].link).toBe(`/calendar?tab=plans&planId=${PL.adsInd._id}&review=${R.adsSub._id}`);
    expect((await hub('exec', { tab: 'needs_my_action' })).body.data.items.find((i) => i.id === String(S.rework._id)).link).toBe(`/work/${S.rework._id}`);
    expect((await hub('sm', { tab: 'sent_back_to_me' })).body.data.items.find((i) => i.id === `rowstatus-${R.back._id}`).link).toBe(`/calendar/plan-grid?calendar=sm&month=${month}&plan=${PL.smMonthly._id}&review=${R.back._id}`);
  });
});

describe('H2 fields: stepId, version, submittedAt, rowCount on every kind', () => {
  const find = async (who, tab, id) => (await hub(who, { tab })).body.data.items.find((i) => i.id === id);
  const iso = (d) => new Date(d).toISOString();

  it('work_review: the step, its latest version and when it was sent', async () => {
    expect(await find('cm', 'work_reviews', String(S.onTime._id))).toMatchObject({ stepId: String(S.onTime._id), version: 1, submittedAt: iso(istAt(-1, 18)), rowCount: null });
    expect(await find('cm', 'work_reviews', String(S.resubmitted._id))).toMatchObject({ stepId: String(S.resubmitted._id), version: 2, submittedAt: iso(istAt(0, 10)) });
  });

  it('sent_back (approver, worker, SM Manager) and history', async () => {
    expect(await find('cm', 'sent_back', String(S.rework._id))).toMatchObject({ stepId: String(S.rework._id), version: 1, submittedAt: iso(istAt(-5)), rowCount: null });
    expect(await find('exec', 'needs_my_action', String(S.sentBack._id))).toMatchObject({ stepId: String(S.sentBack._id), version: 1, submittedAt: iso(istAt(-3)) });
    expect(await find('sm', 'my_steps_sent_back', String(S.smOwn._id))).toMatchObject({ stepId: String(S.smOwn._id), version: 1 });
    expect(await find('cm', 'history', String(S.histNew._id))).toMatchObject({ stepId: String(S.histNew._id), version: 1, submittedAt: iso(istAt(-4)) });
    expect(await find('exec', 'waiting', String(S.late._id))).toMatchObject({ stepId: String(S.late._id), version: 1, submittedAt: iso(istAt(-2)) });
  });

  it('pause and flag: the step behind them (their own id stays the request or flag id)', async () => {
    const pause = (await hub('cm', { tab: 'pauses' })).body.data.items[0];
    expect(pause).toMatchObject({ kind: 'pause', stepId: String(S.paused._id), version: null, submittedAt: null, rowCount: null });
    expect(pause.id).not.toBe(String(S.paused._id));
    const flag = (await hub('cm', { tab: 'flags' })).body.data.items[0];
    expect(flag).toMatchObject({ kind: 'flag', stepId: String(S.flagged._id), version: 1, submittedAt: iso(istAt(-6)) });
    expect(flag.id).not.toBe(String(S.flagged._id));
  });

  it('plan items: rowCount on plan rows (approver and the SM Manager\'s own), nothing step-based', async () => {
    expect(await find('cm', 'calendar_approvals', `plan-${PL.smMonthly._id}`)).toMatchObject({ kind: 'plan_rows', rowCount: 2, stepId: null, version: null, submittedAt: null });
    expect(await find('gm', 'calendar_approvals', `plan-${PL.adsInd._id}`)).toMatchObject({ rowCount: 1 });
    expect(await find('sm', 'waiting_for_approver', `plan-${PL.smMonthly._id}`)).toMatchObject({ kind: 'my_request', requestType: 'plan_rows', rowCount: 2 });
    expect(await find('sm', 'waiting_for_approver', `plan-${PL.adsInd._id}`)).toMatchObject({ rowCount: 1 });
    for (const id of [`row-${R.edit._id}`, `row-${R.del._id}`, `move-${PL.salesInd._id}`]) {
      expect(await find('cm', 'calendar_approvals', id), id).toMatchObject({ rowCount: null, stepId: null, version: null });
    }
    expect(await find('sm', 'waiting_for_approver', `move-${PL.salesInd._id}`)).toMatchObject({ rowCount: null });
    expect(await find('sm', 'sent_back_to_me', `rowstatus-${R.back._id}`)).toMatchObject({ rowCount: null, stepId: null });
  });
});
