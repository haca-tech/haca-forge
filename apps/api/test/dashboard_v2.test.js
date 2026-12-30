// Dashboard v2 (D1): GET /api/dashboard/v2, /list and /me on the reports-engine scenario
// (test/helpers/reportScenario.js) plus a few rows of its own (relative to today, IST). Figures are
// checked against the engine at service level on our own rows (rows other test files leave behind
// cannot change them); access, routing and privacy over HTTP. Part of the date run (TZ=UTC,
// TZ=Asia/Kolkata, CLOCK_SHIFT_DAYS=60).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { completedBetween, formatShortDate, nowCounts, periodRange, stepNowState, stuckAtText, summarize } from '@mmp/shared';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { CalendarPlan } from '../src/modules/calendar/plan.model.js';
import { WorkItem } from '../src/modules/workItems/model.js';
import { Submission, SubmissionComment, Rating } from '../src/modules/submissions/model.js';
import { PauseRequest } from '../src/modules/workItems/pauseRequest.model.js';
import { AccessRequest } from '../src/modules/access/model.js';
import { Person } from '../src/modules/people/model.js';
import { loadEngineInput } from '../src/modules/reports/v2.service.js';
import { dashboardFrom, dashboardList, dashboardMe, loadFromPieces } from '../src/modules/reports/dashboardV2.service.js';
import { seedReportScenario, D, key, day, at } from './helpers/reportScenario.js';

const tokenFor = (u) => jwt.sign({ userId: String(u._id), role: u.role }, env.JWT_SECRET, { expiresIn: '1h' });
const ALL = Infinity;

describe(`Dashboard v2 (TZ=${process.env.TZ || 'unset'})`, () => {
  let S;
  const X = {}; // our extra rows
  const XS = {}; // and their steps
  const extra = { people: [], pieces: [], plans: [], access: [] };
  const get = (who, url) => request(app).get(url).set('Authorization', `Bearer ${tokenFor(typeof who === 'string' ? S.P[who] : who)}`);
  const sid = (name) => String((S.steps[name] || XS[name])._id);
  const wid = (name) => String((S.rows[name] || X[name])._id);
  const P = (k) => S.P[k];

  /** One extra row and its steps (offsets in days from today; stored like the scenario's). */
  async function row(name, { calendar = 'sm', contentType = 'Static Post', hasPostStage = true, publish = D, plan = 'sm' }, list) {
    const piece = await ContentPiece.create({
      planId: S.plans[plan]._id, topic: `Dash ${name} ${S.salt}`, contentType, pipeline: 'design', calendar, rowStatus: 'approved', hasPostStage,
      postingDate: day(publish), status: 'In Progress', stagesGenerated: true,
    });
    X[name] = piece;
    extra.pieces.push(piece._id);
    let order = 1;
    for (const s of list) {
      const isPost = s.stage === 'Post';
      const finished = s.status === 'Approved' || s.status === 'Published';
      const doc = await WorkItem.create({
        title: `Dash ${name} ${s.stage} ${S.salt}`, workType: contentType, stageKey: s.stage, stageOrder: order, status: s.status,
        isLocked: Boolean(s.locked), isSkipped: Boolean(s.skipped), reviewRequired: !isPost, contentPieceId: piece._id, calendar,
        departmentId: new mongoose.Types.ObjectId(), ownerId: s.owner ? (s.owner._id || P(s.owner)._id) : null, deadline: day(s.due), dueDate: day(s.due), estimatedEffortHrs: 1,
        unlockedAt: s.unlocked !== undefined ? at(s.unlocked) : null,
        startedAt: s.started !== undefined ? at(s.started) : null,
        submittedAt: s.submitted !== undefined ? at(s.submitted) : null,
        approvedAt: s.approved !== undefined ? at(s.approved) : null,
        postedAt: s.posted !== undefined ? at(s.posted) : null,
        revisions: s.revisions || 0,
      });
      await WorkItem.collection.updateOne({ _id: doc._id }, { $set: { createdAt: at(D - 28) } });
      if (s.submitted !== undefined && !isPost) {
        const status = s.awaiting ? 'submitted' : finished ? 'approved' : 'changes_requested';
        const reviewer = calendar === 'ads' ? P('lead2') : P('lead');
        const sub = await Submission.create({
          workItemId: doc._id, contentPieceId: piece._id, stageKey: s.stage, version: 1, kind: 'link', linkUrl: `https://drive.google.com/file/d/dash-${S.salt}-${name}/view`,
          status, submittedById: doc.ownerId, submittedAt: at(s.submitted),
          reviewedById: status === 'submitted' ? null : reviewer._id, reviewedAt: status === 'submitted' ? null : at(s.approved ?? s.reviewed ?? s.submitted),
        });
        XS[`${name}.${s.stage}.sub`] = sub;
      }
      XS[`${name}.${s.stage}`] = doc;
      order += 1;
    }
    return piece;
  }

  /** The engine input and the dashboard on our own rows only (service level). */
  async function ours(filter = () => true) {
    const ids = [...Object.values(S.rows), ...Object.values(X)].filter(filter).map((r) => r._id);
    const pieces = await ContentPiece.find({ _id: { $in: ids }, rowStatus: 'approved' }).lean();
    return loadFromPieces(pieces);
  }
  const ourIds = () => new Set([...Object.values(S.rows), ...Object.values(X)].map((r) => String(r._id)));
  const attentionOf = async (who, ctx) => (await dashboardFrom(ctx || (await ours()), P(who), { attentionMax: ALL })).attention;
  const ourItems = (att) =>
    att.items.filter((i) => (i.workId && ourIds().has(i.workId)) || (i.planId && [S.plans.sm, S.plans.ads].some((p) => String(p._id) === i.planId)) || extra.access.includes(String(i.ownerName)));

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGODB_URI);
    S = await seedReportScenario('dashv2');
    // Reviews: SM waiting (Creative Manager), one owned by the lead, one owned by admin.
    await row('X3-sm-waiting', {}, [{ stage: 'Design', owner: 'designer', status: 'Feedback', due: 2, started: -3, submitted: -2, awaiting: true }]);
    await row('X4-lead-own', {}, [{ stage: 'Design', owner: 'lead', status: 'Feedback', due: 2, started: -2, submitted: -1, awaiting: true }]);
    await row('X5-admin-own', {}, [{ stage: 'Design', owner: 'admin', status: 'Feedback', due: 2, started: -2, submitted: -1, awaiting: true }]);
    // The designer's own work: changes requested, overdue not started.
    await row('X1-changes', {}, [
      { stage: 'Design', owner: 'designer', status: 'Feedback', due: 1, started: -4, submitted: -3, reviewed: -1, revisions: 1 },
      { stage: 'Post', owner: 'sm', status: 'Not Started', due: 3, locked: true },
    ]);
    await row('X2-overdue', {}, [{ stage: 'Design', owner: 'designer', status: 'Not Started', due: -1, unlocked: -3 }]);
    // No owner.
    await row('X6-unowned', {}, [{ stage: 'Design', owner: null, status: 'Not Started', due: 4, unlocked: -1 }]);
    // Completed today / yesterday, an approved row whose Post is still open, a non-postable done today.
    await row('J1-today', {}, [
      { stage: 'Design', owner: 'designer', status: 'Approved', due: -1, started: -3, submitted: -2, approved: -1 },
      { stage: 'Post', owner: 'sm', status: 'Published', due: 0, unlocked: -1, posted: 0 },
    ]);
    await row('J2-yesterday', {}, [
      { stage: 'Design', owner: 'designer', status: 'Approved', due: -2, started: -4, submitted: -3, approved: -2 },
      { stage: 'Post', owner: 'sm', status: 'Published', due: -1, unlocked: -2, posted: -1 },
    ]);
    await row('J3-approved-not-posted', {}, [
      { stage: 'Design', owner: 'designer', status: 'Approved', due: 0, started: -2, submitted: -1, approved: 0 },
      { stage: 'Post', owner: 'sm', status: 'Not Started', due: 1, unlocked: 0 },
    ]);
    await row('J4-poster-today', { contentType: 'Poster', hasPostStage: false }, [
      { stage: 'Design', owner: 'designer', status: 'Approved', due: 0, started: -2, submitted: -1, approved: 0 },
    ]);
    // Posting in two days (coming up), not part of the engine-consistency rows.
    await row('C1-coming', { publish: 2 }, [
      { stage: 'Design', owner: 'designer', status: 'Approved', due: -1, started: -3, submitted: -2, approved: -1 },
      { stage: 'Post', owner: 'sm', status: 'Not Started', due: 2, unlocked: -1 },
    ]);

    // A rating on the designer's approved J4 Design (decided today), a message on X1's changes request.
    const j4sub = XS['J4-poster-today.Design.sub'];
    await Rating.create({ submissionId: j4sub._id, workItemId: j4sub.workItemId, contentPieceId: j4sub.contentPieceId, stageKey: 'Design', workerId: P('designer')._id, raterId: P('lead')._id, score: 4, feedback: 'Clean layout', tags: [] });
    await SubmissionComment.create({ submissionId: XS['X1-changes.Design.sub']._id, workItemId: XS['X1-changes.Design']._id, authorId: P('lead')._id, text: 'Fix the logo size', kind: 'revision_request' });

    // A pause request on R5 Shoot (SM, the video owner).
    await PauseRequest.create({ workItemId: S.steps['R5-skipped-script.Shoot']._id, ownerId: P('video')._id, reason: 'urgent_task', note: 'Private note about the pause', requestedAt: at(-1) });
    // Plan requests: an edit request on SM R9 by the SM Manager; a move request on the Ads plan; R8 submitted (SM).
    await ContentPiece.updateOne({ _id: S.rows['R9-not-started']._id }, { $set: { pendingEdit: { status: 'pending', kind: 'edit', reason: 'Change the topic', requestedById: P('sm')._id, requestedAt: at(-2), version: 1 } } });
    await CalendarPlan.updateOne({ _id: S.plans.ads._id }, { $set: { pendingMove: { status: 'pending', calendar: 'sm', reason: 'Belongs on SM', requestedById: P('sm')._id, requestedAt: at(-3), version: 1 } } });
    // The SM Manager's own request sent back: an edit request on R10 with changes requested.
    await ContentPiece.updateOne({ _id: S.rows['R10-other-content']._id }, { $set: { pendingEdit: { status: 'changes_requested', kind: 'edit', reason: 'Move the date', requestedById: P('sm')._id, requestedAt: at(-4), comment: 'Pick a weekday', commentById: P('lead')._id, commentAt: at(-2), version: 1 } } });
    // An access request (admin only).
    const ar = await AccessRequest.create({ name: `Dash applicant ${S.salt}`, email: `applicant.${S.salt}@rpt-scenario.test`, phone: '+919811111111', department: 'Marketing', jobRole: 'Designer', reason: 'Joining the team', requestedAt: at(-1) });
    extra.access.push(ar.name);
  }, 90000);

  afterAll(async () => {
    if (!S) return;
    const stepIds = Object.entries(XS).filter(([k]) => !k.endsWith('.sub')).map(([, v]) => v._id);
    await PauseRequest.deleteMany({ workItemId: S.steps['R5-skipped-script.Shoot']._id });
    await Rating.deleteMany({ workItemId: { $in: stepIds } });
    await SubmissionComment.deleteMany({ workItemId: { $in: stepIds } });
    await Submission.deleteMany({ workItemId: { $in: stepIds } });
    await WorkItem.deleteMany({ _id: { $in: stepIds } });
    await ContentPiece.deleteMany({ _id: { $in: extra.pieces } });
    await AccessRequest.deleteMany({ name: { $in: extra.access } });
    await S.cleanup();
  }, 60000);

  describe('the shared "now" helpers', () => {
    it('stepNowState follows the stuckAt order; stuckAtText reads plainly', () => {
      const base = { id: 's', rowId: 'r', stageKey: 'Design' };
      expect(stepNowState({ ...base, status: 'Approved' })).toBe('done');
      expect(stepNowState({ ...base, status: 'Blocked' })).toBe('blocked');
      expect(stepNowState({ ...base, status: 'In Progress', pauseState: 'paused' })).toBe('paused');
      expect(stepNowState({ ...base, status: 'Not Started', isLocked: true })).toBe('locked');
      expect(stepNowState({ ...base, status: 'Feedback', awaitingReview: true })).toBe('waiting_approval');
      expect(stepNowState({ ...base, status: 'Feedback' })).toBe('changes_requested');
      expect(stepNowState({ ...base, status: 'In Progress' })).toBe('in_progress');
      expect(stepNowState({ ...base, status: 'Not Started' })).toBe('not_started');
      expect(stuckAtText({ stepId: 's', stageKey: 'Shoot', ownerId: null, ownerName: null, state: 'blocked', days: 3, reason: 'Waiting for data' })).toBe('Shoot blocked 3 days: Waiting for data');
      expect(stuckAtText({ stepId: 's', stageKey: 'Design', ownerId: null, ownerName: null, state: 'waiting_approval', days: 1, approverNames: ['A'] })).toBe('Design waiting for approval 1 day (A)');
      expect(stuckAtText({ stepId: 's', stageKey: 'Script', ownerId: null, ownerName: null, state: 'in_progress_overdue', days: 4 })).toBe('Script 4 days overdue (in progress)');
    });

    it('an approved row is never done by itself; skipped steps are never counted', () => {
      const now = new Date();
      const row = { id: 'r', postingDate: key(0), rowStatus: 'approved' };
      const steps = [
        { id: 'a', rowId: 'r', stageKey: 'Script', stageOrder: 1, status: 'Not Started', isSkipped: true, deadline: key(-5) },
        { id: 'b', rowId: 'r', stageKey: 'Design', stageOrder: 2, status: 'Approved', approvedAt: at(0), deadline: key(0) },
        { id: 'c', rowId: 'r', stageKey: 'Post', stageOrder: 3, status: 'Not Started', deadline: key(0) },
      ];
      expect(completedBetween([row], steps, key(-1), key(0))).toEqual([]);
      expect(nowCounts([row], steps, now)).toMatchObject({ overdueNow: 0, dueToday: 1, postingToday: { count: 1, completed: 0 } });
    });
  });

  describe('consistency with the engine (service level, our rows)', () => {
    it('overdueNow equals the engine\'s overdue steps; skipped steps never appear', async () => {
      const ctx = await ours((r) => r !== X['C1-coming']);
      const pieces = await ContentPiece.find({ _id: { $in: ctx.rows.map((r) => r.id) } }).lean();
      const input = await loadEngineInput(pieces);
      const engine = summarize(input.rows, input.steps, { period: periodRange('year', key(D)), calendar: 'all', person: 'all' }, input.plans);
      const view = await dashboardFrom(ctx, P('admin'), { attentionMax: ALL });
      expect(view.rightNow.overdueNow.count).toBe(engine.summary.lateOverdueNow.overdueSteps);
      // R3 Shoot (2 days), R11 Script (4 days), X2 Design (1 day).
      expect(view.rightNow.overdueNow.count).toBe(3);
      const overdue = await dashboardList({ key: 'overdue_now' }, { ctx });
      expect(overdue.items.map((i) => i.stepId).sort()).toEqual([sid('R3-blocked.Shoot'), sid('R11-late-plan.Script'), sid('X2-overdue.Design')].sort());
      expect(overdue.items[0]).toMatchObject({ stepId: sid('R11-late-plan.Script'), overdueDays: 4 });
      // R5's skipped Script (due long ago) is nowhere.
      const skipped = sid('R5-skipped-script.Script');
      expect(JSON.stringify(view)).not.toContain(skipped);
      for (const k of ['due_today', 'overdue_now', 'waiting_approval', 'blocked_or_paused']) {
        expect(JSON.stringify(await dashboardList({ key: k }, { ctx }))).not.toContain(skipped);
      }
    });

    it('right now: waiting for approval with the oldest wait, blocked or paused, due today, posting today', async () => {
      const ctx = await ours();
      const view = await dashboardFrom(ctx, P('admin'), { attentionMax: ALL });
      // Waiting: R6 (3 days), X3 (2), X4 (1), X5 (1).
      expect(view.rightNow.waitingApproval).toEqual({ count: 4, oldestDays: 3, list: 'waiting_approval' });
      expect(view.rightNow.blockedOrPaused).toEqual({ count: 1, list: 'blocked_or_paused' });
      // Due today and unlocked: none (J3 Design is finished; J1's Post is published).
      expect(view.rightNow.dueToday).toEqual({ count: 0, list: 'due_today' });
      expect(view.rightNow.postingToday).toEqual({ count: 0, completed: 0, list: 'posting_today' });
      const waiting = await dashboardList({ key: 'waiting_approval' }, { ctx });
      expect(waiting.items[0]).toMatchObject({ stepId: sid('R6-waiting.Design'), waitDays: 3 });
    });

    it('just completed uses the engine\'s Completed rule (an approved step with its Post open is not done)', async () => {
      const view = await dashboardFrom(await ours(), P('admin'), { attentionMax: ALL });
      const ids = view.justCompleted.items.map((w) => w.workId);
      expect(ids).toContain(wid('J1-today'));
      expect(ids).toContain(wid('J2-yesterday'));
      expect(ids).toContain(wid('J4-poster-today'));
      expect(ids).not.toContain(wid('J3-approved-not-posted'));
      expect(view.justCompleted.items.find((w) => w.workId === wid('J1-today'))).toMatchObject({ day: 'today', completedDate: key(0) });
      expect(view.justCompleted.items.find((w) => w.workId === wid('J2-yesterday'))).toMatchObject({ day: 'yesterday', completedDate: key(-1) });
      expect(view.justCompleted).toMatchObject({ today: 2, yesterday: 1 });
    });

    it('board: unfinished, unlocked, live steps by stage; coming up in the next 3 IST days', async () => {
      const view = await dashboardFrom(await ours(), P('admin'), { attentionMax: ALL });
      expect(view.board.stages.map((s) => s.stage)).toEqual(['Script', 'Shoot', 'Content', 'Design', 'Edit', 'Post']);
      const stage = (k) => view.board.stages.find((s) => s.stage === k);
      expect(stage('Script').items.map((i) => i.stepId)).toEqual([sid('R11-late-plan.Script')]);
      expect(stage('Shoot').items.map((i) => i.stepId).sort()).toEqual([sid('R3-blocked.Shoot'), sid('R5-skipped-script.Shoot')].sort());
      expect(stage('Edit').count).toBe(0); // every Edit is locked
      const shoot = stage('Shoot').items.find((i) => i.stepId === sid('R3-blocked.Shoot'));
      expect(shoot).toMatchObject({ state: 'blocked', due: key(-2), started: key(-10), ownerName: P('video').name, topic: S.rows['R3-blocked'].topic });
      expect(stage('Post').items.map((i) => i.stepId).sort()).toEqual([sid('C1-coming.Post'), sid('J3-approved-not-posted.Post')].sort());
      expect(view.board.total).toBe(view.board.stages.reduce((n, s) => n + s.count, 0));
      expect(view.comingUp).toMatchObject({ from: key(1), to: key(3) });
      expect(view.comingUp.posts.items.map((p) => p.workId)).toEqual([wid('C1-coming')]);
      const coming = view.comingUp.steps.items.map((i) => i.stepId);
      expect(coming).toContain(sid('R5-skipped-script.Shoot')); // due +3
      expect(coming).toContain(sid('R11-late-plan.Shoot')); // locked, due +3
      expect(coming).toContain(sid('R6-waiting.Design')); // waiting for approval, due +2
      expect(coming).toContain(sid('J3-approved-not-posted.Post')); // due +1
    });
  });

  describe('attention: each viewer\'s own items', () => {
    const kinds = (att, kind) => ourItems(att).filter((i) => i.kind === kind);
    const reviewSteps = (att) => kinds(att, 'review').map((i) => i.stepId).sort();

    it('approval routing: the Creative Manager gets SM reviews, never Ads; the Growth Manager only Ads; admin all; nobody their own', async () => {
      const ctx = await ours();
      const lead = await attentionOf('lead', ctx);
      const lead2 = await attentionOf('lead2', ctx);
      const admin = await attentionOf('admin', ctx);
      expect(reviewSteps(lead)).toEqual([sid('X3-sm-waiting.Design'), sid('X5-admin-own.Design')].sort());
      expect(reviewSteps(lead2)).toEqual([sid('R6-waiting.Design')]);
      expect(reviewSteps(admin)).toEqual([sid('R6-waiting.Design'), sid('X3-sm-waiting.Design'), sid('X4-lead-own.Design')].sort());
      for (const att of [lead, lead2, admin]) expect(att.readOnly).toBe(false);
      const r6 = kinds(lead2, 'review')[0];
      expect(r6).toMatchObject({ workId: wid('R6-waiting'), stage: 'Design', ownerName: P('designer').name, days: 3, link: `/feedback?tab=waiting&step=${sid('R6-waiting.Design')}`, readOnly: false });
      expect(r6.reason).toMatch(/^Design waiting for approval 3 days/);
    });

    it('approvers: plan approvals, edit and move requests and pause requests on their calendars only', async () => {
      const ctx = await ours();
      const lead = await attentionOf('lead', ctx);
      const lead2 = await attentionOf('lead2', ctx);
      expect(kinds(lead, 'edit_request').map((i) => i.workId)).toEqual([wid('R9-not-started')]);
      expect(kinds(lead, 'edit_request')[0]).toMatchObject({ ownerName: P('sm').name, days: 2, link: `/feedback?request=row-${wid('R9-not-started')}` });
      expect(kinds(lead2, 'edit_request')).toEqual([]);
      expect(kinds(lead2, 'move_request').map((i) => i.planId)).toEqual([String(S.plans.ads._id)]);
      expect(kinds(lead, 'move_request')).toEqual([]);
      expect(kinds(lead, 'plan_approval').map((i) => i.planId)).toEqual([String(S.plans.sm._id)]);
      expect(kinds(lead2, 'plan_approval')).toEqual([]);
      expect(kinds(lead, 'pause_request').map((i) => i.stepId)).toEqual([sid('R5-skipped-script.Shoot')]);
      expect(kinds(lead, 'pause_request')[0].reason).not.toContain('Private note');
      expect(kinds(lead2, 'pause_request')).toEqual([]);
      // Approvers do not get the SM Manager's operational items.
      expect(kinds(lead, 'unowned_step')).toEqual([]);
      expect(kinds(lead, 'access_request')).toEqual([]);
    });

    it('SM Manager: steps with no owner, overdue steps, posts due today/tomorrow, own requests sent back; no reviews', async () => {
      const att = await attentionOf('sm');
      expect(att.readOnly).toBe(false);
      expect(kinds(att, 'review')).toEqual([]);
      expect(kinds(att, 'plan_approval')).toEqual([]);
      expect(kinds(att, 'unowned_step').map((i) => i.stepId)).toEqual([sid('X6-unowned.Design')]);
      // D3: the due date reads like every other date ("due 7 Dec", IST), never 'YYYY-MM-DD'.
      const unowned = kinds(att, 'unowned_step')[0].reason;
      expect(unowned).toBe(`Design has no owner (due ${formatShortDate(day(4))})`);
      expect(unowned).toMatch(/^Design has no owner \(due \d{1,2} [A-Z][a-z]{2}( \d{4})?\)$/);
      expect(unowned).not.toMatch(/\d{4}-\d{2}-\d{2}/);
      expect(kinds(att, 'overdue_step').map((i) => i.stepId).sort()).toEqual([sid('R3-blocked.Shoot'), sid('R11-late-plan.Script'), sid('X2-overdue.Design')].sort());
      expect(kinds(att, 'post_due').map((i) => i.stepId)).toEqual([sid('J3-approved-not-posted.Post')]);
      expect(kinds(att, 'post_due')[0].reason).toBe('Post due tomorrow');
      const back = kinds(att, 'request_sent_back');
      expect(back.map((i) => i.workId)).toEqual([wid('R10-other-content')]);
      expect(back[0].reason).toBe('Changes requested on your edit request: Pick a weekday');
      // Oldest / most urgent first.
      const days = att.items.map((i) => i.days);
      expect(days).toEqual([...days].sort((a, b) => b - a));
    });

    it('admin: everything above plus access requests (names only)', async () => {
      const att = await attentionOf('admin');
      expect(kinds(att, 'access_request').map((i) => i.ownerName)).toEqual(extra.access);
      expect(kinds(att, 'unowned_step').length).toBe(1);
      expect(kinds(att, 'edit_request').length).toBe(1);
      expect(kinds(att, 'move_request').length).toBe(1);
      expect(kinds(att, 'pause_request').length).toBe(1);
      expect(JSON.stringify(att)).not.toMatch(/applicant\.|@rpt-scenario|\+9198/);
    });

    it('read-only roles: the admin items minus access requests, every one flagged readOnly', async () => {
      const ctx = await ours();
      for (const who of ['viewer']) {
        const att = await attentionOf(who, ctx);
        expect(att.readOnly).toBe(true);
        expect(ourItems(att).length).toBeGreaterThan(0);
        expect(ourItems(att).every((i) => i.readOnly === true)).toBe(true);
        expect(kinds(att, 'access_request')).toEqual([]);
        expect(reviewSteps(att)).toEqual([sid('R6-waiting.Design'), sid('X3-sm-waiting.Design'), sid('X4-lead-own.Design'), sid('X5-admin-own.Design')].sort());
        expect(kinds(att, 'unowned_step').length).toBe(1);
        expect(kinds(att, 'pause_request').length).toBe(1);
        expect(kinds(att, 'request_sent_back')).toEqual([]);
      }
      const head = await Person.create({ name: `Dash head ${S.salt}`, email: `head.${S.salt}@rpt-scenario.test`, role: 'creative_head', status: 'active', phone: '+919800000001' });
      try {
        const att = (await dashboardFrom(ctx, head, { attentionMax: ALL })).attention;
        expect(att.readOnly).toBe(true);
        expect(kinds(att, 'access_request')).toEqual([]);
        expect(reviewSteps(att).length).toBe(4);
      } finally {
        await Person.deleteOne({ _id: head._id });
      }
    });

    it('at most 20 items plus the total', async () => {
      const view = await dashboardFrom(await ours(), P('admin'));
      expect(view.attention.items.length).toBeLessThanOrEqual(20);
      expect(view.attention.total).toBeGreaterThanOrEqual(view.attention.items.length);
    });
  });

  describe('HTTP: access and shape', () => {
    it('executive → 404 on /dashboard/v2 and /list; leadership 200; atLimit is a number only', async () => {
      expect((await get('writer', '/api/dashboard/v2')).status).toBe(404);
      expect((await get('writer', '/api/dashboard/v2/list?key=overdue_now')).status).toBe(404);
      for (const who of ['admin', 'lead', 'lead2', 'sm', 'viewer']) {
        const res = await get(who, '/api/dashboard/v2');
        expect(res.status, who).toBe(200);
        expect(Object.keys(res.body.data).sort()).toEqual(['atLimit', 'attention', 'board', 'calendar', 'carriedOver', 'comingUp', 'currentMonth', 'generatedAt', 'justCompleted', 'month', 'planned', 'plannedWork', 'rightNow', 'today']);
        expect(typeof res.body.data.atLimit).toBe('number');
        expect(JSON.stringify(res.body)).not.toMatch(/@rpt-scenario\.test|\+9198/);
      }
      // Our overdue steps are in the live list.
      const list = await get('admin', `/api/dashboard/v2/list?key=overdue_now&month=${key(D).slice(0, 7)}`);
      const ids = list.body.data.items.map((i) => i.stepId);
      for (const s of ['R3-blocked.Shoot', 'R11-late-plan.Script', 'X2-overdue.Design']) expect(ids).toContain(sid(s));
      expect(ids).not.toContain(sid('R5-skipped-script.Script'));
    });

    it('calendar filter and bad parameters', async () => {
      const ads = await get('admin', `/api/dashboard/v2/list?key=overdue_now&calendar=ads&month=${key(D).slice(0, 7)}`);
      expect(ads.status).toBe(200);
      expect(ads.body.data.items.every((i) => i.calendar === 'ads')).toBe(true);
      expect(ads.body.data.items.map((i) => i.stepId)).toContain(sid('R11-late-plan.Script'));
      expect(ads.body.data.items.map((i) => i.stepId)).not.toContain(sid('X2-overdue.Design'));
      expect((await get('admin', '/api/dashboard/v2?calendar=nope')).status).toBe(400);
      expect((await get('admin', '/api/dashboard/v2/list?key=nope')).status).toBe(400);
      expect((await request(app).get('/api/dashboard/v2')).status).toBe(401);
    });

    it('/me: workers and the SM Manager get their own; roles that take no steps 404', async () => {
      for (const who of ['writer', 'sm', 'admin']) expect((await get(who, '/api/dashboard/v2/me')).status, who).toBe(200);
      for (const who of ['viewer', 'lead', 'lead2']) expect((await get(who, '/api/dashboard/v2/me')).status, who).toBe(404);
    });
  });

  describe('/me', () => {
    it('to do next: overdue → changes requested → due soonest, with the action', async () => {
      const res = await get('designer', '/api/dashboard/v2/me');
      expect(res.status).toBe(200);
      const me = res.body.data;
      const ours = me.toDoNext.items.filter((i) => ourIds().has(i.workId));
      expect(ours.map((i) => [i.stepId, i.action])).toEqual([
        [sid('X2-overdue.Design'), 'start'],
        [sid('X1-changes.Design'), 'start_rework'],
        [sid('R9-not-started.Design'), 'start'],
      ]);
      expect(me.myDay).toMatchObject({ overdue: 1, changesRequested: 1, waitingApproval: 2 });
      expect(me.rightNow).toBeNull();
    });

    it('right now: the step in progress with its own start and due date', async () => {
      const me = (await get('video', '/api/dashboard/v2/me')).body.data;
      expect(me.rightNow).toMatchObject({ stepId: sid('R5-skipped-script.Shoot'), stage: 'Shoot', due: key(3), started: key(-3), alsoInProgress: 0 });
    });

    it('coming to me: own locked steps naming the earlier step, its owner and its due date', async () => {
      const me = (await get('editor', '/api/dashboard/v2/me')).body.data;
      const item = me.comingToMe.items.find((i) => i.stepId === sid('R3-blocked.Edit'));
      expect(item).toMatchObject({ stage: 'Edit', due: key(2), waitingOn: { stage: 'Shoot', ownerName: P('video').name, due: key(-2), done: false } });
      const r5 = me.comingToMe.items.find((i) => i.stepId === sid('R5-skipped-script.Edit'));
      expect(r5.waitingOn).toMatchObject({ stage: 'Shoot', due: key(3) });
    });

    it('recent feedback: approved with the rating, changes requested with the message; never an average', async () => {
      const me = (await get('designer', '/api/dashboard/v2/me')).body.data;
      expect(me.recentFeedback.length).toBeLessThanOrEqual(5);
      const changes = me.recentFeedback.find((f) => f.stepId === sid('X1-changes.Design'));
      expect(changes).toMatchObject({ decision: 'changes_requested', comment: 'Fix the logo size', rating: null, by: P('lead').name });
      const text = JSON.stringify(me);
      expect(text).not.toMatch(/average/i);
      const svc = await dashboardMe({}, P('designer'));
      expect(svc.recentFeedback.map((f) => f.at)).toEqual([...svc.recentFeedback.map((f) => f.at)].sort().reverse());
    });

    it('the rating shows on an approved decision, with its tags and feedback', async () => {
      const svc = await dashboardMe({}, P('designer'));
      const rated = svc.recentFeedback.find((f) => f.stepId === sid('J4-poster-today.Design'));
      expect(rated).toMatchObject({ decision: 'approved', rating: { score: 4, tags: [], feedback: 'Clean layout' }, by: P('lead').name, comment: null });
      expect(svc.recentFeedback.filter((f) => f.decision === 'approved' && f.stepId !== sid('J4-poster-today.Design')).every((f) => f.rating === null)).toBe(true);
    });

    it('my week equals the engine for person=self this week', async () => {
      const svc = await dashboardMe({}, P('designer'));
      const ids = [...Object.values(S.rows), ...Object.values(X)].map((r) => r._id);
      const pieces = await ContentPiece.find({ _id: { $in: ids } }).lean();
      const input = await loadEngineInput(pieces);
      const week = periodRange('week', key(0));
      const engine = summarize(input.rows, input.steps, { period: week, calendar: 'all', person: String(P('designer')._id) }, input.plans).summary;
      expect(svc.myWeek).toMatchObject({ completed: engine.completed, onTime: engine.onTime, late: engine.late, pending: engine.pending, period: { start: week.start, end: week.end } });
    });

    it('another person\'s data is never returned (a person parameter is ignored)', async () => {
      const me = (await get('designer', `/api/dashboard/v2/me?person=${P('video')._id}`)).body.data;
      const designerSteps = new Set((await WorkItem.find({ ownerId: P('designer')._id }).select('_id').lean()).map((s) => String(s._id)));
      for (const i of [...me.toDoNext.items, ...me.comingToMe.items, ...me.recentFeedback, ...(me.rightNow ? [me.rightNow] : [])]) expect(designerSteps.has(i.stepId)).toBe(true);
      expect(me.toDoNext.items.map((i) => i.stepId)).not.toContain(sid('R5-skipped-script.Shoot'));
      expect(JSON.stringify(me)).not.toMatch(/@rpt-scenario\.test|\+9198/);
    });
  });
});
