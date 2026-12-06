// Rework tracking: every "Request changes" names its cause (400 ROOT_CAUSE_REQUIRED on every route,
// stored on the version); the reports engine counts reworks per step, work and person by the IST day
// of the decision, with causes in groups, "Not recorded" for older decisions, a reassigned step
// attributed to its owner at decision time, clip reshoots never counted; the needs-coaching note for
// leaders only; the CSV column; no ranking. Display only. Part of the date run (TZ and CLOCK_SHIFT_DAYS).
// Disposable test DB, synthetic people and works in a far-future month (decisions dated in it).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import {
  addDaysKey,
  keyToStoredDate,
  todayKey,
  periodRange,
  reworkCauseOf,
  reworkCauseGroupOf,
  reworkCoachingNote,
  reworkSummary,
  summarize,
  REWORK_CAUSES,
  CANONICAL_REVISION_ROOT_CAUSES,
} from '@mmp/shared';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { Person } from '../src/modules/people/model.js';
import { WorkItem } from '../src/modules/workItems/model.js';
import { Submission } from '../src/modules/submissions/model.js';
import { MediaItem } from '../src/modules/media/model.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { CalendarPlan } from '../src/modules/calendar/plan.model.js';
import { ActivityEvent } from '../src/modules/activity/model.js';

const TAG = `RWK${Math.round(Math.random() * 1e6)}`;
const EMAIL = new RegExp(`@${TAG.toLowerCase()}\\.test$`);
const YEAR = 2050 + Math.floor(Math.random() * 40);
const MM = String(2 + Math.floor(Math.random() * 9)).padStart(2, '0'); // Feb..Oct
const M = `${YEAR}-${MM}`;
const PREV_LAST = addDaysKey(`${M}-01`, -1);
const NEXT_FIRST = addDaysKey(`${M}-01`, 40).slice(0, 7) + '-01';
const LAST = addDaysKey(NEXT_FIRST, -1);
/** A moment of an IST day: 'YYYY-MM-DD', hh:mm IST. */
const ist = (key, hh = 12, mm = 0) => new Date(`${key}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+05:30`);
const d = (n) => `${M}-${String(n).padStart(2, '0')}`;

const P = {};
const W = {};
const PLANS = {};
const S = {};
const dept = new mongoose.Types.ObjectId();
const tok = (u) => `Bearer ${jwt.sign({ userId: String(u._id), role: u.role, email: u.email }, env.JWT_SECRET, { expiresIn: '1h' })}`;
const as = (who) => ({
  get: (url, q = {}) => request(app).get(url).query(q).set('Authorization', tok(P[who])),
  post: (url, body = {}) => request(app).post(url).set('Authorization', tok(P[who])).send(body),
});
const report = (who, q = {}) => as(who).get('/api/reports/v2', { period: 'month', date: d(15), limit: 200, ...q });

async function work(key, { calendar = 'sm', publish = d(20), topic } = {}) {
  W[key] = await ContentPiece.create({
    planId: PLANS[calendar]._id,
    topic: topic || `${TAG} ${key}`, contentType: 'Static Post', type: 'Static Post', pipeline: 'design', calendar, rowStatus: 'approved',
    hasPostStage: false, postingDate: keyToStoredDate(publish), status: 'In Progress', stagesGenerated: true,
  });
  return W[key];
}
/** A step and its versions: each { status, by (submitter), cause, comment, owner (at decision), at (decision Date), event } */
async function step(key, workKey, { stage = 'Design', order = 1, owner, status = 'Approved', skipped = false, versions = [] }) {
  const piece = W[workKey];
  const s = await WorkItem.create({
    title: `${TAG} ${key}`, workType: 'Static Post', stageKey: stage, stageOrder: order, status, isSkipped: skipped, isLocked: false, reviewRequired: true,
    contentPieceId: piece._id, calendar: piece.calendar, departmentId: dept, ownerId: P[owner]._id, deadline: keyToStoredDate(d(18)), dueDate: keyToStoredDate(d(18)),
    approvedAt: status === 'Approved' ? ist(d(19)) : null,
  });
  let v = 0;
  for (const ver of versions) {
    v += 1;
    const doc = {
      workItemId: s._id, contentPieceId: piece._id, stageKey: stage, version: v, kind: 'link', linkUrl: `https://drive.google.com/file/d/${TAG}${key}${v}/view`,
      status: ver.status, submittedById: P[ver.by || owner]._id, submittedAt: ist(d(2)), reviewedById: P[ver.reviewer || 'cm']._id, reviewedAt: ver.at,
      versionToken: `${TAG}-${key}-${v}`,
    };
    if (ver.status === 'changes_requested' && ver.cause !== undefined) {
      doc.changeRequest = { rootCause: ver.cause, comment: ver.comment || '', ownerId: P[ver.owner || owner]._id };
    }
    const saved = await Submission.collection.insertOne({ ...doc, createdAt: ver.at, updatedAt: ver.at });
    if (ver.event) {
      await ActivityEvent.create({ entityType: 'submission', entityId: saved.insertedId, actorId: P.cm._id, action: 'submission.revision_requested', metadata: ver.event });
    }
  }
  S[key] = s;
  return s;
}
const cr = (at, cause, extra = {}) => ({ status: 'changes_requested', at, cause, ...extra });
const ok = (at, extra = {}) => ({ status: 'approved', at, ...extra });

const sum = (list, f = (x) => x.count) => list.reduce((n, x) => n + f(x), 0);
function invariants(data, label) {
  const r = data.summary.rework;
  expect(sum(r.byCause), `${label} byCause`).toBe(r.totalReworks);
  expect(sum(r.byCauseGroup), `${label} byCauseGroup`).toBe(r.totalReworks);
  expect(r.byCause.map((c) => c.cause), label).toEqual([...REWORK_CAUSES]);
  expect(r.byCauseGroup.map((g) => g.group), label).toEqual(['worker_side', 'not_worker_side', 'other', 'not_recorded']);
  expect(sum(data.works.items, (w) => w.reworks) + r.onOtherWorks, `${label} works + other`).toBe(r.totalReworks);
  expect(r.stepsSentBack, label).toBeLessThanOrEqual(r.totalReworks);
  expect(r.firstPassSteps, label).toBeLessThanOrEqual(r.reviewedSteps);
  if (r.reviewedSteps) expect(r.firstPassRate, label).toBe(Math.round((r.firstPassSteps / r.reviewedSteps) * 100));
  else expect(r.firstPassRate, label).toBeNull();
}

beforeAll(async () => {
  if (mongoose.connection.readyState === 0) await mongoose.connect(env.MONGODB_URI);
  for (const [k, role] of [['admin', 'admin'], ['cm', 'creative_lead'], ['viewer', 'viewer'], ['a', 'executive'], ['b', 'executive']]) {
    P[k] = await Person.create({ name: `${TAG} ${k}`, email: `${k}@${TAG.toLowerCase()}.test`, role, status: 'active', departmentId: dept });
  }
  for (const calendar of ['sm', 'ads']) {
    PLANS[calendar] = await CalendarPlan.create({
      code: `${TAG}-${calendar}`, title: `${TAG} plan ${calendar}`, calendar, kind: 'monthly', status: 'Approved',
      periodStart: keyToStoredDate(`${M}-01`), periodEnd: keyToStoredDate(LAST), createdById: P.admin._id, submittedAt: ist(PREV_LAST), approvedAt: ist(PREV_LAST),
    });
  }

  // W1 (SM, published in M): A's Script sent back twice, then approved; B's Edit approved first time;
  // a step reassigned from A to B: sent back while A owned it (counted for A), approved for B.
  await work('w1');
  await step('w1Script', 'w1', { stage: 'Script', order: 1, owner: 'a', versions: [cr(ist(d(5)), 'Technical error', { comment: 'Typo in the hook' }), cr(ist(d(10)), 'Brief unclear', { comment: 'Brief changed' }), ok(ist(d(12)))] });
  await step('w1Edit', 'w1', { stage: 'Edit', order: 3, owner: 'b', versions: [ok(ist(d(14)))] });
  await step('w1Moved', 'w1', { stage: 'Design', order: 2, owner: 'b', versions: [cr(ist(d(12)), 'Brand guideline deviation', { owner: 'a', by: 'a' }), ok(ist(d(13)), { by: 'b' })] });

  // W2 (SM, in M): older decisions with no cause saved on the version: one with nothing at all
  // ("Not recorded"), one whose activity event holds the cause (read from there), one legacy cause.
  await work('w2');
  await step('w2Old', 'w2', { owner: 'a', versions: [cr(ist(d(6))), cr(ist(d(7)), undefined, { event: { rootCause: 'Scope change', comment: 'Client changed the offer' } }), cr(ist(d(8)), undefined, { event: { rootCause: 'Visual defect' } }), ok(ist(d(9)))] });

  // W3 (Ads, in M): IST edges. 00:10 IST on the 1st is still the previous day in UTC: counted in M.
  // 23:50 IST on the last day (18:20 UTC, the same day): counted in M too, never in the next month.
  await work('w3', { calendar: 'ads' });
  await step('w3Edge', 'w3', { owner: 'b', status: 'Feedback', versions: [cr(ist(d(1), 0, 10), 'Approval delay'), cr(ist(LAST, 23, 50), 'Other')] });
  // 23:50 IST on the previous month's last day: not in M.
  await step('w3Before', 'w3', { stage: 'Content', order: 2, owner: 'b', status: 'Feedback', versions: [cr(ist(PREV_LAST, 23, 50), 'Scope change')] });

  // W4 (SM) published next month, a rework decided in M: counted in M (onOtherWorks), not in the table.
  await work('w4', { publish: NEXT_FIRST });
  await step('w4Early', 'w4', { owner: 'a', status: 'Feedback', versions: [cr(ist(d(20)), 'Technical error')] });

  // W5 (SM, in M): a skipped step sent back (never counted); a Shoot step with clips flagged for
  // reshoot but never sent back (reshoot flags are never reworks).
  await work('w5');
  await step('w5Skipped', 'w5', { owner: 'a', skipped: true, status: 'Not Started', versions: [cr(ist(d(4)), 'Technical error')] });
  const shoot = await step('w5Shoot', 'w5', { stage: 'Shoot', order: 2, owner: 'b', status: 'Pending', versions: [{ status: 'submitted', at: null }] });
  for (let i = 0; i < 3; i += 1) {
    await MediaItem.create({ stageItemId: shoot._id, uploadedBy: P.b._id, kind: 'video', url: `https://drive.google.com/file/d/${TAG}clip${i}/view`, title: `${TAG} clip ${i}`, take: 1, order: i, version: 1, status: 'reshoot_needed' });
  }
}, 120000);

afterAll(async () => {
  const pieceIds = Object.values(W).map((w) => w._id);
  const stepIds = (await WorkItem.find({ contentPieceId: { $in: pieceIds } }).select('_id').lean()).map((s) => s._id);
  const subIds = (await Submission.find({ workItemId: { $in: stepIds } }).select('_id').lean()).map((s) => s._id);
  await ActivityEvent.deleteMany({ entityId: { $in: [...subIds, ...stepIds] } });
  await MediaItem.deleteMany({ stageItemId: { $in: stepIds } });
  await Submission.deleteMany({ workItemId: { $in: stepIds } });
  await WorkItem.deleteMany({ _id: { $in: stepIds } });
  await ContentPiece.deleteMany({ _id: { $in: pieceIds } });
  await CalendarPlan.deleteMany({ _id: { $in: Object.values(PLANS).map((p) => p._id) } });
  await Person.deleteMany({ email: EMAIL });
});

describe('the cause list and groups (engine)', () => {
  it('the engine lists the seven canonical causes, then Not recorded', () => {
    expect([...REWORK_CAUSES]).toEqual([...CANONICAL_REVISION_ROOT_CAUSES, 'Not recorded']);
  });

  it('worker side, not worker side, other, not recorded (old values read as their canonical cause)', () => {
    expect(CANONICAL_REVISION_ROOT_CAUSES.map((c) => [c, reworkCauseGroupOf(c)])).toEqual([
      ['Brief unclear', 'not_worker_side'],
      ['Creative direction unclear', 'not_worker_side'],
      ['Technical error', 'worker_side'],
      ['Brand guideline deviation', 'worker_side'],
      ['Scope change', 'not_worker_side'],
      ['Approval delay', 'not_worker_side'],
      ['Other', 'other'],
    ]);
    for (const none of [null, undefined, '', '  ', 'Something else']) {
      expect(reworkCauseOf(none)).toBe('Not recorded');
      expect(reworkCauseGroupOf(none)).toBe('not_recorded');
    }
    expect(['Brief ambiguity', 'Script change', 'Visual defect', 'Audio issue', 'TL approval delay'].map(reworkCauseOf)).toEqual([
      'Brief unclear',
      'Scope change',
      'Technical error',
      'Technical error',
      'Approval delay',
    ]);
  });

  // Pure engine: n reviewed steps of one person, `worker` of them sent back for a worker-side cause.
  const shape = (n, worker, { cause = 'Technical error', otherCause = null } = {}) => {
    const key = '2061-03-10';
    const rows = [{ id: 'r1', topic: 'Pure', contentType: 'Reel', calendar: 'sm', postingDate: keyToStoredDate(key), rowStatus: 'approved', hasPostStage: false }];
    const steps = Array.from({ length: n }, (_, i) => ({
      id: `s${i}`, rowId: 'r1', stageKey: 'Design', stageOrder: i, status: 'Approved', ownerId: 'p1', ownerName: 'One',
      approvedAt: ist(key),
      reworkRounds: i < worker ? [{ version: 1, decidedAt: ist(key), rootCause: cause, ownerId: 'p1' }] : otherCause ? [{ version: 1, decidedAt: ist(key), rootCause: otherCause, ownerId: 'p1' }] : [],
    }));
    return { rows, steps, filters: { period: periodRange('month', key), calendar: 'all', person: 'p1' } };
  };
  const note = (x) => reworkCoachingNote(x.rows, x.steps, x.filters);

  it('coaching: 4+ reviewed steps and under 50% first pass, worker-side causes only', () => {
    expect(note(shape(3, 3))).toBeNull(); // under 4 reviewed steps
    expect(note(shape(4, 2))).toBeNull(); // exactly 50%: not under
    expect(note(shape(4, 3))?.text).toBe('Worth a coaching conversation: 3 of 4 steps needed rework for worker-side reasons (Technical error ×3).');
    expect(note(shape(4, 0, { otherCause: 'Brief unclear' }))).toBeNull(); // not worker side
    expect(note(shape(4, 0, { otherCause: 'Not a cause' }))).toBeNull(); // Not recorded is never worker side
    expect(note({ ...shape(4, 4), filters: { ...shape(4, 4).filters, person: 'all' } })).toBeNull(); // never for everyone
  });

  it('first pass in the rework summary and the summary of summarize are the same figures', () => {
    const x = shape(5, 2);
    const own = reworkSummary(x.rows, x.steps, x.filters);
    expect([own.totalReworks, own.reviewedSteps, own.firstPassSteps, own.firstPassRate]).toEqual([2, 5, 3, 60]);
    expect(summarize(x.rows, x.steps, x.filters).summary.rework).toEqual(own);
  });
});

describe('Request changes requires a cause (400 ROOT_CAUSE_REQUIRED), stored on the version', () => {
  let live;
  beforeAll(async () => {
    live = await work('live', { publish: todayKey() });
  });
  const waiting = async (key, stage = 'Edit') => {
    const s = await WorkItem.create({
      title: `${TAG} ${key}`, workType: 'Reel', stageKey: stage, stageOrder: 1, status: 'Pending', isLocked: false, reviewRequired: true,
      contentPieceId: live._id, calendar: 'sm', departmentId: dept, ownerId: P.a._id, deadline: keyToStoredDate(addDaysKey(todayKey(), 3)),
      rounds: [{ roundNumber: 1, startedAt: new Date(Date.now() - 3600000), submittedAt: new Date(), intervals: [] }],
    });
    const sub = await Submission.create({ workItemId: s._id, contentPieceId: live._id, stageKey: stage, version: 1, kind: 'link', status: 'submitted', submittedById: P.a._id, submittedAt: new Date(), linkUrl: `https://drive.google.com/file/d/${TAG}${key}/view` });
    return { s, sub };
  };

  it('Review Studio / Work Detail (request-revision): 400 without a cause, nothing written', async () => {
    const { s, sub } = await waiting('rrNo');
    const res = await as('cm').post(`/api/submissions/${sub._id}/request-revision`, { comment: 'Please fix the colours' });
    expect([res.status, res.body.error?.code]).toEqual([400, 'ROOT_CAUSE_REQUIRED']);
    const after = await Submission.findById(sub._id).lean();
    expect(after.status).toBe('submitted');
    expect(after.changeRequest ?? null).toBeNull();
    expect((await WorkItem.findById(s._id).lean()).revisions || 0).toBe(0);
  });

  it('an old (non-canonical) cause is refused too', async () => {
    const { sub } = await waiting('rrLegacy');
    const res = await as('cm').post(`/api/submissions/${sub._id}/request-revision`, { comment: 'Fix', rootCause: 'Visual defect' });
    expect(res.status).toBe(400);
    expect((await Submission.findById(sub._id).lean()).status).toBe('submitted');
  });

  it('with a cause: the cause, note and owner at that moment are saved on the version', async () => {
    const { s, sub } = await waiting('rrYes');
    const res = await as('cm').post(`/api/submissions/${sub._id}/request-revision`, { comment: 'The logo is off-brand', rootCause: 'Brand guideline deviation' });
    expect(res.status).toBe(200);
    const after = await Submission.findById(sub._id).lean();
    expect(after.status).toBe('changes_requested');
    expect(after.changeRequest).toEqual({ rootCause: 'Brand guideline deviation', comment: 'The logo is off-brand', ownerId: P.a._id });
    // Round 4 classification and the rest of the decision are unchanged: the step is sent back once.
    expect((await WorkItem.findById(s._id).lean()).revisions).toBe(1);
    // The work detail shows the round with its cause and group.
    const detail = await as('admin').get(`/api/reports/v2/works/${live._id}`);
    const st = detail.body.data.steps.find((x) => x.id === String(s._id));
    expect(st.reworks).toBe(1);
    expect(st.reworkRounds[0]).toMatchObject({ version: 1, cause: 'Brand guideline deviation', causeGroup: 'worker_side', causeGroupLabel: 'Worker side', comment: 'The logo is off-brand', ownerId: String(P.a._id), reviewerName: P.cm.name, date: todayKey() });
  });

  it('Shoot review sending the step back: 400 without a cause; with one, one rework (not one per clip)', async () => {
    const { s } = await waiting('shootRw', 'Shoot');
    for (let i = 0; i < 2; i += 1) {
      await MediaItem.create({ stageItemId: s._id, uploadedBy: P.a._id, kind: 'video', url: `https://drive.google.com/file/d/${TAG}sr${i}/view`, title: `${TAG} sr ${i}`, take: 1, order: i, version: 1, status: 'reshoot_needed' });
    }
    const no = await as('admin').post(`/api/work/${s._id}/shoot-review`, { note: 'Reshoot both' });
    expect([no.status, no.body.error?.code]).toEqual([400, 'ROOT_CAUSE_REQUIRED']);
    expect((await Submission.findOne({ workItemId: s._id }).lean()).status).toBe('submitted');
    const yes = await as('admin').post(`/api/work/${s._id}/shoot-review`, { note: 'Reshoot both', rootCause: 'Technical error' });
    expect(yes.status).toBe(200);
    const sub = await Submission.findOne({ workItemId: s._id }).lean();
    expect(sub.changeRequest).toMatchObject({ rootCause: 'Technical error', comment: 'Reshoot both' });
    const detail = await as('admin').get(`/api/reports/v2/works/${live._id}`);
    expect(detail.body.data.steps.find((x) => x.id === String(s._id)).reworks).toBe(1);
  });

  it('the retired Feedback route makes no decision at all (410)', async () => {
    const { s } = await waiting('fbOld');
    const res = await as('cm').post(`/api/feedback/work-item/${s._id}`, { roundStatus: 'Revision Required', text: 'x', isResponse: false });
    expect(res.status).toBe(410);
  });

  it('counted today (IST) in the current week, whatever the clock (CLOCK_SHIFT_DAYS)', async () => {
    const r = await report('admin', { period: 'week', date: todayKey(), calendar: 'sm' });
    expect(r.status).toBe(200);
    const mine = r.body.data.works.items.find((w) => w.id === String(live._id));
    expect(mine?.reworks).toBe(2);
    invariants(r.body.data, 'this week');
  });
});

describe('Counting (reports engine)', () => {
  it('per step: every decision, oldest first, cause and group, reviewer, the owner at decision time', async () => {
    const res = await as('admin').get(`/api/reports/v2/works/${W.w1._id}`);
    expect(res.status).toBe(200);
    const by = (k) => res.body.data.steps.find((x) => x.id === String(S[k]._id));
    expect(by('w1Script').reworks).toBe(2);
    expect(by('w1Script').reworkRounds.map((r) => [r.date, r.version, r.cause, r.causeGroup, r.comment, r.reviewerName])).toEqual([
      [d(5), 1, 'Technical error', 'worker_side', 'Typo in the hook', P.cm.name],
      [d(10), 2, 'Brief unclear', 'not_worker_side', 'Brief changed', P.cm.name],
    ]);
    expect(by('w1Edit').reworks).toBe(0);
    // Reassigned: sent back while A owned it, the step is B's now.
    expect(by('w1Moved').ownerId).toBe(String(P.b._id));
    expect(by('w1Moved').reworkRounds[0]).toMatchObject({ ownerId: String(P.a._id), ownerName: P.a.name, cause: 'Brand guideline deviation' });
    expect(res.body.data.totalReworks).toBe(3);
    expect(res.body.data.work.reworks).toBe(3);
  });

  it('older decisions: "Not recorded", or the cause from their activity event (old values mapped)', async () => {
    const res = await as('admin').get(`/api/reports/v2/works/${W.w2._id}`);
    const rounds = res.body.data.steps[0].reworkRounds;
    expect(rounds.map((r) => [r.cause, r.causeGroup])).toEqual([
      ['Not recorded', 'not_recorded'],
      ['Scope change', 'not_worker_side'],
      ['Technical error', 'worker_side'],
    ]);
    expect(rounds[1].comment).toBe('Client changed the offer');
  });

  it('the month: totals, causes, groups, other-period works, skipped steps and reshoots never counted', async () => {
    const res = await report('admin');
    expect(res.status).toBe(200);
    const r = res.body.data.summary.rework;
    // w1: 3, w2: 3, w3: 2 (both IST edges in M; the previous month's 23:50 not), w4: 1 (published
    // next month), skipped and reshoot clips: 0.
    expect(r.totalReworks).toBe(9);
    expect(r.onOtherWorks).toBe(1);
    expect(r.stepsSentBack).toBe(5);
    const cause = Object.fromEntries(r.byCause.map((c) => [c.cause, c.count]));
    expect(cause).toMatchObject({ 'Technical error': 3, 'Brand guideline deviation': 1, 'Brief unclear': 1, 'Scope change': 1, 'Approval delay': 1, Other: 1, 'Not recorded': 1 });
    const group = Object.fromEntries(r.byCauseGroup.map((g) => [g.group, g.count]));
    expect(group).toEqual({ worker_side: 4, not_worker_side: 3, other: 1, not_recorded: 1 });
    const works = Object.fromEntries(res.body.data.works.items.map((w) => [w.id, w.reworks]));
    expect(works[String(W.w1._id)]).toBe(3);
    expect(works[String(W.w3._id)]).toBe(2);
    expect(works[String(W.w5._id)]).toBe(0);
    expect(works[String(W.w4._id)]).toBeUndefined();
    // First pass over reviewed (approved) steps: w1Script no, w1Edit yes, w1Moved no, w2Old no.
    expect([r.reviewedSteps, r.firstPassSteps, r.firstPassRate]).toEqual([4, 1, 25]);
    invariants(res.body.data, 'month');
  });

  it('the IST edges: the previous month has the 23:50 decision, the next month none of these', async () => {
    const prev = await report('admin', { date: PREV_LAST, calendar: 'ads' });
    expect(prev.body.data.summary.rework.totalReworks).toBe(1);
    expect(prev.body.data.summary.rework.onOtherWorks).toBe(1);
    const next = await report('admin', { date: NEXT_FIRST, calendar: 'ads' });
    expect(next.body.data.summary.rework.totalReworks).toBe(0);
  });

  it('the person filter: their own reworks (owner at decision time); the sum over people is the total', async () => {
    const all = (await report('admin')).body.data.summary.rework;
    const a = (await report('admin', { person: String(P.a._id) })).body.data;
    const b = (await report('admin', { person: String(P.b._id) })).body.data;
    // A: w1Script 2, w1Moved 1 (reassigned), w2Old 3, w4Early 1. B: w3Edge 2.
    expect(a.summary.rework.totalReworks).toBe(7);
    expect(b.summary.rework.totalReworks).toBe(2);
    expect(a.summary.rework.totalReworks + b.summary.rework.totalReworks).toBe(all.totalReworks);
    // B's reviewed steps: w1Edit (first pass), w1Moved (sent back while A had it: not first pass).
    expect([b.summary.rework.reviewedSteps, b.summary.rework.firstPassSteps]).toEqual([2, 1]);
    // The profile quality block uses the same first pass.
    expect([b.quality.firstPassRate, b.quality.firstPassCount, b.quality.firstPassBase]).toEqual([b.summary.rework.firstPassRate, 1, 2]);
    expect(a.quality.firstPassRate).toBe(a.summary.rework.firstPassRate);
    // "View details": the person's rounds, newest first, with the work.
    expect(a.reworkDetails.map((x) => [x.date, x.stageKey])).toEqual([
      [d(20), 'Design'],
      [d(12), 'Design'],
      [d(10), 'Script'],
      [d(8), 'Design'],
      [d(7), 'Design'],
      [d(6), 'Design'],
      [d(5), 'Script'],
    ]);
    expect(a.reworkDetails[1].topic).toBe(W.w1.topic);
  });

  it('invariants for week, month and year × calendar × person', async () => {
    for (const period of ['week', 'month', 'year']) {
      for (const calendar of ['all', 'sm', 'ads']) {
        const totals = [];
        for (const person of ['all', String(P.a._id), String(P.b._id)]) {
          const res = await report('admin', { period, calendar, person, date: d(12) });
          expect(res.status).toBe(200);
          invariants(res.body.data, `${period} ${calendar} ${person}`);
          totals.push(res.body.data.summary.rework.totalReworks);
        }
        if (calendar !== 'all') continue;
        expect(totals[1] + totals[2], `${period} people add up`).toBe(totals[0]);
      }
      const byCal = [];
      for (const calendar of ['all', 'sm', 'ads']) byCal.push((await report('admin', { period, calendar, date: d(12) })).body.data.summary.rework.totalReworks);
      expect(byCal[1] + byCal[2], `${period} calendars add up`).toBe(byCal[0]);
    }
    // The year is the sum of its months (only this test's decisions fall in this far-future year).
    const year = (await report('admin', { period: 'year', date: d(12) })).body.data.summary.rework.totalReworks;
    let months = 0;
    for (let m = 1; m <= 12; m += 1) months += (await report('admin', { date: `${YEAR}-${String(m).padStart(2, '0')}-15` })).body.data.summary.rework.totalReworks;
    expect(months).toBe(year);
  });

  it('the works table: "Has rework" filter and the Reworks sort', async () => {
    const has = (await report('admin', { rework: 'has' })).body.data.works.items;
    expect(has.length).toBeGreaterThan(0);
    expect(has.every((w) => w.reworks > 0)).toBe(true);
    expect(has.map((w) => w.id)).not.toContain(String(W.w5._id));
    const sorted = (await report('admin', { sort: 'reworks' })).body.data.works.items.map((w) => w.reworks);
    expect(sorted).toEqual([...sorted].sort((x, y) => y - x));
    expect((await report('admin', { rework: 'some' })).status).toBe(400);
  });
});

describe('Privacy and the needs-coaching note', () => {
  it('a report viewer without review.read_all sees causes, not the reviewer notes', async () => {
    const res = await as('viewer').get(`/api/reports/v2/works/${W.w1._id}`);
    expect(res.status).toBe(200);
    const rounds = res.body.data.steps.flatMap((s) => s.reworkRounds);
    expect(rounds.length).toBe(3);
    expect(rounds.every((r) => r.cause && r.comment === null)).toBe(true);
  });

  it('a worker (own scope) reads cause and note on their own rounds only', async () => {
    const res = await as('b').get(`/api/reports/v2/works/${W.w1._id}`);
    expect(res.status).toBe(200);
    const script = res.body.data.steps.find((s) => s.id === String(S.w1Script._id));
    expect(script.reworks).toBe(2);
    expect(script.reworkRounds.every((r) => r.cause === null && r.comment === null)).toBe(true);
    const own = await as('a').get('/api/reports/v2', { period: 'month', date: d(15), person: String(P.a._id) });
    expect(own.status).toBe(200);
    expect(own.body.data.reworkDetails[0].cause).toBe('Technical error');
  });

  // Four more reviewed steps of A in M: three sent back for worker-side reasons, one for a brief.
  describe('coaching', () => {
    beforeAll(async () => {
      await work('coach', { publish: d(22) });
      await step('c1', 'coach', { order: 1, owner: 'a', versions: [cr(ist(d(15)), 'Technical error'), ok(ist(d(16)))] });
      await step('c2', 'coach', { order: 2, stage: 'Content', owner: 'a', versions: [cr(ist(d(15)), 'Technical error'), cr(ist(d(16)), 'Brand guideline deviation'), ok(ist(d(17)))] });
      await step('c3', 'coach', { order: 3, stage: 'Edit', owner: 'a', versions: [cr(ist(d(15)), 'Technical error'), ok(ist(d(16)))] });
      await step('c4', 'coach', { order: 4, stage: 'Shoot', owner: 'a', versions: [cr(ist(d(15)), 'Brief unclear'), ok(ist(d(16)))] });
    });

    it('a leader (team.profile.view) on someone else: the note, not stored, not in a file', async () => {
      const res = await report('admin', { person: String(P.a._id) });
      // A's reviewed steps in M: w1Script, w2Old, c1, c2, c3, c4 (6). With a worker-side rework by A:
      // w1Script, w2Old (an old "Visual defect", read as Technical error), c1, c2, c3 (5); c4's cause
      // (Brief unclear) is not worker side. First pass without worker-side rework: 1 of 6 < 50%.
      const note = res.body.data.coaching;
      expect(note).toBeTruthy();
      expect(note.reviewedSteps).toBe(6);
      expect(note.workerSideSteps).toBe(5);
      expect(note.text).toBe('Worth a coaching conversation: 5 of 6 steps needed rework for worker-side reasons (Technical error ×5, Brand guideline deviation ×1).');
      const csv = await as('admin').get('/api/reports/v2/export').query({ period: 'month', date: d(15), person: String(P.a._id) });
      expect(csv.status).toBe(200);
      expect(JSON.stringify(csv.body)).not.toMatch(/coaching conversation/);
    });

    it('never to the worker, never for everyone, never to a role without team.profile.view', async () => {
      const self = await as('a').get('/api/reports/v2', { period: 'month', date: d(15), person: String(P.a._id) });
      expect(self.status).toBe(200);
      expect(self.body.data.coaching).toBeUndefined();
      expect(JSON.stringify(self.body)).not.toMatch(/coaching conversation/);
      const all = await report('admin');
      expect(all.body.data.coaching).toBeUndefined();
      const viewer = await report('viewer', { person: String(P.a._id) });
      expect(viewer.status).toBe(200);
      expect(viewer.body.data.coaching).toBeUndefined();
    });

    it('not shown under 4 reviewed steps, or at 50% first pass or more (worker-side causes only)', async () => {
      // B: 2 reviewed steps.
      expect((await report('admin', { person: String(P.b._id) })).body.data.coaching).toBeNull();
      // A on Ads: no steps of A there.
      expect((await report('admin', { person: String(P.a._id), calendar: 'ads' })).body.data.coaching).toBeNull();
    });
  });
});

describe('CSV and no ranking', () => {
  it('the CSV has a Reworks column with each work\'s reworks in the period', async () => {
    const res = await as('admin').get('/api/reports/v2/export').query({ period: 'month', date: d(15), calendar: 'sm', format: 'csv' }).buffer(true).parse((r, cb) => {
      const chunks = [];
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.status).toBe(200);
    const lines = res.body.toString('utf8').slice(1).split('\r\n');
    const header = lines[0].split(',');
    expect(header.at(-1)).toBe('Reworks');
    const w1 = lines.find((l) => l.startsWith(`${TAG} w1,`));
    expect(w1.split(',').at(-1)).toBe('3');
  });

  it('no ranking, no per-person figures for everyone', async () => {
    const BAD_KEY = /^(rank|ranking|rankings|leaderboard|percentile|position|topPerformers?|bottomPerformers?|vsTeam|teamAverage|comparedTo|byPerson|perPerson|byOwner|byWorker|people(Count|Totals?))$/i;
    const bad = [];
    const walk = (v, where) => {
      if (Array.isArray(v)) return v.forEach((x, i) => walk(x, `${where}[${i}]`));
      if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { if (BAD_KEY.test(k)) bad.push(`${where}.${k}`); walk(x, `${where}.${k}`); }
    };
    for (const q of [{}, { sort: 'reworks' }, { rework: 'has' }, { period: 'year' }, { person: String(P.a._id) }]) {
      const res = await report('admin', q);
      walk(res.body, JSON.stringify(q));
      if (!q.person) {
        expect(res.body.data.reworkDetails).toBeUndefined();
        expect(res.body.data.coaching).toBeUndefined();
        // The people list is names only.
        expect(res.body.data.people.every((p) => Object.keys(p).sort().join() === 'id,name')).toBe(true);
      }
      // The rework card has no names in it.
      expect(JSON.stringify(res.body.data.summary.rework)).not.toMatch(new RegExp(TAG));
    }
    expect(bad).toEqual([]);
  });
});
