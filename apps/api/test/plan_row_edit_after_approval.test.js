// Changing an approved plan row: only the SM Manager edits, and only by an edit request with a
// reason. Nothing on the row or its steps changes until the calendar's approver approves it; the
// approver can instead request changes (comment required) and the SM Manager resubmits or
// withdraws. Started work is locked for everyone. Approvers and Admin never edit rows (403), and
// the other screens that change a post (Tracker, Team reassign, delete, move calendar, Work PATCH)
// cannot get around the request.
// Disposable test DB, synthetic rows.
import { jobRoleFor } from './fixtures/jobRoles.js';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { istDateKey } from '@mmp/shared';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { connectDB } from '../src/config/db.js';
import { Person } from '../src/modules/people/model.js';
import { CalendarPlan } from '../src/modules/calendar/plan.model.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { WorkItem } from '../src/modules/workItems/model.js';
import { Notification } from '../src/modules/notifications/model.js';

const EMAIL = /@edit-approved-test\.com$/;
const CAL = 'other';
const MONTH = '2032-07';
const REASON = 'Client moved the shoot to next week';

describe('Edit requests on approved plan rows', () => {
  const people = {};
  const tokens = {};
  const make = (u) => jwt.sign({ userId: u._id.toString(), email: u.email, role: u.role }, env.JWT_SECRET, { expiresIn: '1h' });
  const as = (who) => ({ Authorization: `Bearer ${tokens[who]}` });
  const cleanup = async () => {
    const ids = (await Person.find({ email: EMAIL }).select('_id').lean()).map((p) => p._id);
    const plans = await CalendarPlan.find({ createdById: { $in: ids } }).select('_id').lean();
    const pids = plans.map((p) => p._id);
    await WorkItem.deleteMany({ calendarPlanId: { $in: pids } });
    await ContentPiece.deleteMany({ planId: { $in: pids } });
    await CalendarPlan.deleteMany({ _id: { $in: pids } });
    await Notification.deleteMany({ recipient: { $in: ids } });
    await Person.deleteMany({ email: EMAIL });
  };

  let planId;
  const rows = {};
  const save = (who, rowsIn, extra = {}) => request(app).post('/api/calendar-plans/grid/rows').set(as(who)).send({ calendar: CAL, month: MONTH, planId, rows: rowsIn, ...extra });
  // Sends the request version currently stored (what the approver sees), unless the test gives one.
  const decide = async (who, key, body) => {
    const requestVersion = body.requestVersion ?? (await ContentPiece.findById(rows[key]).lean())?.pendingEdit?.version ?? 1;
    return request(app).post(`/api/calendar-plans/${planId}/rows/${rows[key]}/edit-request/decision`).set(as(who)).send({ ...body, requestVersion });
  };
  const steps = async (key) => WorkItem.find({ contentPieceId: rows[key] }).sort({ stageOrder: 1 }).lean();
  const step = async (key, stageKey) => WorkItem.findOne({ contentPieceId: rows[key], stageKey }).lean();
  const piece = (key) => ContentPiece.findById(rows[key]).lean();
  const noticesFor = (who, type) => Notification.find({ recipient: people[who]._id, ...(type ? { type } : {}) }).lean();
  const snapshot = async (key) => (await steps(key)).map((s) => [s.stageKey, String(s.ownerId), istDateKey(s.dueDate), s.title, Boolean(s.isSkipped)]);
  const requestEdit = async (key, cells, reason = REASON) => {
    const res = await save('sm', [{ clientKey: 'r', rowId: rows[key], cells }], { reason });
    expect(res.status, JSON.stringify(res.body)).toBe(202);
    expect(res.body.data.results[0].cellErrors).toEqual({});
    expect(res.body.data.results[0].status).toBe('edit_requested');
    return res;
  };

  beforeAll(async () => {
    await connectDB();
    await cleanup();
    const mk = (key, name, role, workPreferences = []) =>
      Person.create({ name, email: `${key}@edit-approved-test.com`, role, status: 'active', workPreferences, jobRole: role === 'executive' ? jobRoleFor(workPreferences) : '' }).then((p) => {
        people[key] = p;
        tokens[key] = make(p);
      });
    await mk('sm', 'EA SM Manager', 'sm_manager');
    await mk('admin', 'EA Admin', 'admin');
    await mk('head', 'EA Creative Manager', 'creative_lead');
    await mk('writer', 'EA Writer', 'executive', ['Script', 'Content']);
    await mk('writer2', 'EA Second Writer', 'executive', ['Script', 'Content']);
    await mk('shooter', 'EA Shooter', 'executive', ['Shoot']);
    await mk('editor', 'EA Editor', 'executive', ['Edit']);
    await mk('editor2', 'EA Second Editor', 'executive', ['Edit']);
    await mk('editor3', 'EA Third Editor', 'executive', ['Edit']);
    await mk('poster', 'EA Poster', 'sm_manager');
    await mk('exec', 'EA Viewer', 'executive', ['Edit']);
    await mk('growth', 'EA Growth Manager', 'growth_lead');
    await mk('mhead', 'EA Marketing Head', 'creative_head');

    const owners = { scriptOwnerId: String(people.writer._id), shootOwnerId: String(people.shooter._id), editOwnerId: String(people.editor._id), postingOwnerId: String(people.poster._id) };
    const keys = ['reel', 'reel2', 'wf', 'stale', 'race', 'locked', 'tracker', 'team', 'del', 'cr'];
    const res = await request(app)
      .post('/api/calendar-plans/grid/rows')
      .set(as('sm'))
      .send({
        calendar: CAL,
        month: MONTH,
        rows: keys.map((k, i) => ({
          clientKey: k,
          cells: { postingDate: `2032-07-${String(18 + (i % 10)).padStart(2, '0')}`, topic: `EA ${k}`, type: 'Reel', typeExact: true, brief: `${k} brief`, ...owners, ...(k === 'team' ? { editOwnerId: String(people.editor2._id) } : {}) },
        })),
      });
    expect(res.status).toBe(201);
    for (const r of res.body.data.results) {
      expect(r.cellErrors, r.clientKey).toEqual({});
      rows[r.clientKey] = r.rowId;
    }
    planId = res.body.data.plan._id;
    expect((await request(app).post(`/api/calendar-plans/${planId}/submit`).set(as('sm'))).status).toBe(200);
    const approved = await request(app).post(`/api/calendar-plans/${planId}/review`).set(as('head')).send({ action: 'approve_selected', approvedRowIds: Object.values(rows) });
    expect(approved.status).toBe(200);
    expect((await steps('reel')).map((s) => s.stageKey)).toEqual(['Script', 'Shoot', 'Edit', 'Post']);
  });
  afterAll(cleanup);

  describe('approvers and Admin do not edit rows', () => {
    it('the grid: SM Manager edits, the approver reviews only', async () => {
      const sm = await request(app).get('/api/calendar-plans/grid').query({ calendar: CAL, month: MONTH }).set(as('sm'));
      expect(sm.body.data.permissions.canEdit).toBe(true);
      expect(sm.body.data.permissions.canEditApproved).toBeUndefined();
      expect(sm.body.data.rows.find((r) => r.rowId === rows.reel)).toMatchObject({ rowStatus: 'approved', editable: true, pendingEdit: null });
      const head = await request(app).get('/api/calendar-plans/grid').query({ calendar: CAL, month: MONTH }).set(as('head'));
      expect(head.status).toBe(200);
      expect(head.body.data.permissions).toMatchObject({ canEdit: false, canReview: true });
      const admin = await request(app).get('/api/calendar-plans/grid').query({ calendar: CAL, month: MONTH }).set(as('admin'));
      expect(admin.body.data.permissions.canEdit).toBe(false);
    });

    it('POST grid/rows and PATCH rows: 403 for approver and Admin on approved, draft and new rows', async () => {
      const draft = await save('sm', [{ clientKey: 'd', cells: { postingDate: '2032-07-29', topic: 'EA Draft', type: 'Poster' } }]);
      expect(draft.status).toBe(201);
      const draftId = draft.body.data.results[0].rowId;
      for (const who of ['head', 'admin', 'growth']) {
        expect((await save(who, [{ clientKey: 'a', rowId: rows.reel, cells: { remarks: 'x' } }], { reason: REASON })).status, who).toBe(403);
        expect((await save(who, [{ clientKey: 'a', rowId: draftId, cells: { remarks: 'x' } }])).status, who).toBe(403);
        expect((await save(who, [{ clientKey: 'n', cells: { postingDate: '2032-07-28', topic: 'EA New', type: 'Poster' } }])).status, who).toBe(403);
        expect((await request(app).patch(`/api/calendar-plans/${planId}/rows/${rows.reel}`).set(as(who)).send({ remarks: 'x', reason: REASON })).status, who).toBe(403);
        expect((await request(app).patch(`/api/calendar-plans/${planId}/rows/${draftId}`).set(as(who)).send({ remarks: 'x' })).status, who).toBe(403);
      }
      expect((await piece('reel')).remarks).toBe('');
      expect((await ContentPiece.findById(draftId).lean()).remarks).toBe('');
      // Team members do not see plan routes at all (404).
      expect([403, 404]).toContain((await save('exec', [{ clientKey: 'a', rowId: rows.reel, cells: { remarks: 'x' } }])).status);
      expect((await request(app).delete(`/api/calendar-plans/${planId}/rows/${draftId}`).set(as('sm'))).status).toBe(200);
    });

    it('reads still work for approver and Admin', async () => {
      for (const who of ['head', 'admin']) {
        expect((await request(app).get('/api/calendar-plans/owner-choices').query({ calendar: CAL }).set(as(who))).status, who).toBe(200);
        expect((await request(app).get(`/api/calendar-plans/${planId}/rows/${rows.reel}/history`).set(as(who))).status, who).toBe(200);
        expect((await request(app).get(`/api/calendar-plans/${planId}`).set(as(who))).status, who).toBe(200);
      }
    });
  });

  describe('the request cycle', () => {
    it('without a reason (or a short one): 400 REASON_REQUIRED, nothing stored', async () => {
      for (const reason of [undefined, '', 'too short']) {
        const res = await save('sm', [{ clientKey: 'a', rowId: rows.reel, cells: { topic: 'EA Reel renamed' } }], reason === undefined ? {} : { reason });
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('REASON_REQUIRED');
      }
      expect((await piece('reel')).pendingEdit).toBeNull();
    });

    it('with a reason: stored as pending, the row and its steps unchanged, the approver told', async () => {
      const before = await snapshot('reel');
      const res = await requestEdit('reel', { topic: 'EA Reel renamed', scriptOwnerId: String(people.writer2._id) });
      expect(res.body.data.counts.requested).toBe(1);
      const p = await piece('reel');
      expect(p).toMatchObject({ topic: 'EA reel', rowStatus: 'approved' });
      expect(p.pendingEdit).toMatchObject({ status: 'pending', kind: 'edit', reason: REASON });
      expect(p.pendingEdit.changes.map((c) => c.label)).toEqual(expect.arrayContaining(['Topic', 'Script owner']));
      expect(await snapshot('reel')).toEqual(before);
      const told = await noticesFor('head', 'row_edit_requested');
      expect(told.length).toBe(1);
      expect(told[0].message).toMatch(/EA SM Manager asked to change the approved post "EA reel"\. Reason: Client moved/);
      // The grid shows the request on the row.
      const grid = await request(app).get('/api/calendar-plans/grid').query({ calendar: CAL, month: MONTH }).set(as('head'));
      expect(grid.body.data.rows.find((r) => r.rowId === rows.reel).pendingEdit).toMatchObject({ status: 'pending', reason: REASON, requestedByName: 'EA SM Manager' });
    });

    it('request changes: comment required; then changes_requested and the SM Manager told', async () => {
      const none = await decide('head', 'reel', { action: 'request_changes' });
      expect(none.status).toBe(400);
      expect(none.body.error.code).toBe('COMMENT_REQUIRED');
      const res = await decide('head', 'reel', { action: 'request_changes', comment: 'Keep the writer, change only the topic.' });
      expect(res.status).toBe(200);
      expect((await piece('reel')).pendingEdit).toMatchObject({ status: 'changes_requested', comment: 'Keep the writer, change only the topic.' });
      const told = await noticesFor('sm', 'row_edit_changes_requested');
      expect(told.length).toBe(1);
      expect(told[0].message).toMatch(/Keep the writer/);
      // Not pending: it cannot be approved now.
      expect((await decide('head', 'reel', { action: 'approve' })).status).toBe(409);
    });

    it('the SM Manager resubmits: pending again, the approver told again, earlier changes kept', async () => {
      await requestEdit('reel', { scriptOwnerId: String(people.writer._id), brief: 'Sharper brief' }, 'Writer stays, brief updated as asked');
      const p = await piece('reel');
      expect(p.pendingEdit).toMatchObject({ status: 'pending', reason: 'Writer stays, brief updated as asked', comment: null });
      expect(p.pendingEdit.cells).toMatchObject({ topic: 'EA Reel renamed', brief: 'Sharper brief' });
      expect(p.pendingEdit.changes.map((c) => c.label)).toEqual(expect.arrayContaining(['Topic', 'Brief']));
      expect(p.pendingEdit.changes.map((c) => c.label)).not.toContain('Script owner');
      expect((await noticesFor('head', 'row_edit_requested')).length).toBe(2);
    });

    it('approve applies it through the existing code; the SM Manager is told; history has every step', async () => {
      const res = await decide('head', 'reel', { action: 'approve' });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const p = await piece('reel');
      expect(p).toMatchObject({ topic: 'EA Reel renamed', brief: 'Sharper brief', rowStatus: 'approved', pendingEdit: null });
      expect((await steps('reel')).map((s) => s.title)).toEqual(['EA Reel renamed - Script', 'EA Reel renamed - Shoot', 'EA Reel renamed - Edit', 'EA Reel renamed - Post']);
      expect((await noticesFor('writer', 'post_details_changed')).length).toBe(1);
      expect((await noticesFor('sm', 'row_edit_approved')).length).toBe(1);
      const hist = await request(app).get(`/api/calendar-plans/${planId}/rows/${rows.reel}/history`).set(as('sm'));
      const actions = hist.body.data.map((e) => e.action);
      expect(actions).toEqual(expect.arrayContaining(['edit_requested', 'edit_changes_requested', 'edit_resubmitted', 'edit_approved', 'edited_after_approval']));
      expect(hist.body.data.find((e) => e.action === 'edit_requested').reason).toBe(REASON);
      expect(hist.body.data.find((e) => e.action === 'edit_changes_requested').message).toMatch(/Keep the writer/);
    });

    it('an owner change approved: reassigned, the old owner told', async () => {
      await requestEdit('reel', { scriptOwnerId: String(people.writer2._id) });
      expect(String((await step('reel', 'Script')).ownerId)).toBe(String(people.writer._id));
      expect((await decide('head', 'reel', { action: 'approve' })).status).toBe(200);
      expect(String((await step('reel', 'Script')).ownerId)).toBe(String(people.writer2._id));
      expect((await noticesFor('writer2', 'stage_assigned')).length).toBe(1);
      expect((await noticesFor('writer', 'stage_reassigned_away')).length).toBe(1);
    });

    it('nobody decides a request they sent; Admin is the backup approver', async () => {
      await requestEdit('reel', { remarks: 'note for the shoot' });
      expect((await decide('sm', 'reel', { action: 'approve' })).status).toBe(403);
      expect((await decide('admin', 'reel', { action: 'approve' })).status).toBe(200);
      expect((await piece('reel')).remarks).toBe('note for the shoot');
    });

    it('withdraw: SM Manager only; clears the request and logs it', async () => {
      await requestEdit('reel', { remarks: 'second thought' });
      expect((await request(app).delete(`/api/calendar-plans/${planId}/rows/${rows.reel}/edit-request`).set(as('head'))).status).toBe(403);
      expect((await request(app).delete(`/api/calendar-plans/${planId}/rows/${rows.reel}/edit-request`).set(as('sm'))).status).toBe(200);
      expect((await piece('reel')).pendingEdit).toBeNull();
      expect((await piece('reel')).remarks).toBe('note for the shoot');
      const hist = await request(app).get(`/api/calendar-plans/${planId}/rows/${rows.reel}/history`).set(as('sm'));
      expect(hist.body.data.map((e) => e.action)).toContain('edit_withdrawn');
    });

    it('a stale request is refused (EDIT_REQUEST_STALE) and stays pending', async () => {
      await requestEdit('stale', { remarks: 'stale check' });
      // The post changed after the request (another approved change).
      await WorkItem.updateOne({ contentPieceId: rows.stale, stageKey: 'Edit' }, { $set: { ownerId: people.editor3._id } });
      const res = await decide('head', 'stale', { action: 'approve' });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('EDIT_REQUEST_STALE');
      expect((await piece('stale')).pendingEdit.status).toBe('pending');
      expect((await piece('stale')).remarks).toBe('');
    });

    it('a decision needs the request version; a stale version is 409 EDIT_REQUEST_CHANGED; every merge or resubmit bumps it', async () => {
      const url = `/api/calendar-plans/${planId}/rows/${rows.race}/edit-request/decision`;
      const first = await requestEdit('race', { remarks: 'first version' });
      const v1 = first.body.data.request.version;
      expect(first.body.data).toMatchObject({ editRequested: true });
      // Missing version: refused by the schema.
      expect((await request(app).post(url).set(as('head')).send({ action: 'approve' })).status).toBe(400);
      // The SM Manager changes the request while the approver has v1 open.
      const second = await requestEdit('race', { brief: 'second version' });
      const v2 = second.body.data.request.version;
      expect(v2).toBe(v1 + 1);
      expect((await piece('race')).pendingEdit.cells).toMatchObject({ remarks: 'first version', brief: 'second version' });
      const stale = await request(app).post(url).set(as('head')).send({ action: 'approve', requestVersion: v1 });
      expect(stale.status).toBe(409);
      expect(stale.body.error.code).toBe('EDIT_REQUEST_CHANGED');
      expect((await request(app).post(url).set(as('head')).send({ action: 'request_changes', comment: 'x', requestVersion: v1 })).body.error.code).toBe('EDIT_REQUEST_CHANGED');
      expect((await piece('race')).remarks).toBe('');
      // A resubmit after changes requested bumps it again; a withdrawn version is never reused.
      expect((await request(app).post(url).set(as('head')).send({ action: 'request_changes', comment: 'Shorter brief', requestVersion: v2 })).status).toBe(200);
      const third = await requestEdit('race', { brief: 'third version' });
      expect(third.body.data.request.version).toBe(v2 + 1);
      expect((await request(app).delete(`/api/calendar-plans/${planId}/rows/${rows.race}/edit-request`).set(as('sm'))).status).toBe(200);
      const fresh = await requestEdit('race', { remarks: 'after withdraw' });
      expect(fresh.body.data.request.version).toBe(v2 + 2);
      expect((await request(app).post(url).set(as('head')).send({ action: 'approve', requestVersion: v2 + 1 })).body.error.code).toBe('EDIT_REQUEST_CHANGED');
      expect((await request(app).delete(`/api/calendar-plans/${planId}/rows/${rows.race}/edit-request`).set(as('sm'))).status).toBe(200);
    });

    it('two approvals at once: exactly one applies', async () => {
      await requestEdit('race', { topic: 'EA race renamed' });
      const [a, b] = await Promise.all([decide('head', 'race', { action: 'approve' }), decide('admin', 'race', { action: 'approve' })]);
      expect([a.status, b.status].sort()).toEqual([200, 409]);
      expect((await piece('race')).topic).toBe('EA race renamed');
      expect((await noticesFor('sm', 'row_edit_approved')).filter((n) => /EA race/.test(n.message)).length).toBe(1);
    });

    it('Full → Shoot + Edit: the steps are replaced only after approval', async () => {
      await requestEdit('wf', { workflow: 'Shoot + Edit' });
      expect((await steps('wf')).map((s) => s.stageKey)).toEqual(['Script', 'Shoot', 'Edit', 'Post']);
      expect((await piece('wf')).needsScript).toBe(true);
      expect((await decide('head', 'wf', { action: 'approve' })).status).toBe(200);
      expect((await steps('wf')).map((s) => s.stageKey)).toEqual(['Shoot', 'Edit', 'Post']);
      expect(await piece('wf')).toMatchObject({ needsScript: false, needsShoot: true, rowStatus: 'approved' });
      expect((await noticesFor('writer', 'step_removed')).some((n) => /EA wf/.test(n.message))).toBe(true);
    });
  });

  describe('started work is locked for everyone', () => {
    const STARTED = [
      { status: 'In Progress', startedAt: new Date() },
      { status: 'Feedback', startedAt: new Date() },
      { status: 'Pending', startedAt: null },
      { status: 'Blocked', startedAt: null },
      { status: 'In Progress', startedAt: new Date(), pauseState: 'paused' },
    ];
    const NOT_STARTED = { status: 'Not Started', startedAt: null, pauseState: null };

    it('owner, deadline and workflow changes of a started step are refused at approval', async () => {
      const changes = [{ scriptOwnerId: String(people.writer2._id) }, { deadlines: { Script: '2032-07-05' } }, { workflow: 'Shoot + Edit' }];
      for (const set of STARTED) {
        for (const cells of changes) {
          await requestEdit('locked', cells);
          await WorkItem.updateOne({ contentPieceId: rows.locked, stageKey: 'Script' }, { $set: set });
          const before = await snapshot('locked');
          const res = await decide('head', 'locked', { action: 'approve' });
          expect(res.status, `${set.status} ${JSON.stringify(cells)}`).toBe(409);
          expect(res.body.error.code).toBe('EDIT_REQUEST_INVALID');
          expect(res.body.error.message).toMatch(/Script step has started|Work has started on this post/);
          expect(await snapshot('locked')).toEqual(before);
          expect((await piece('locked')).pendingEdit.status).toBe('pending');
          await WorkItem.updateOne({ contentPieceId: rows.locked, stageKey: 'Script' }, { $set: NOT_STARTED });
          expect((await request(app).delete(`/api/calendar-plans/${planId}/rows/${rows.locked}/edit-request`).set(as('sm'))).status).toBe(200);
        }
      }
    });

    it('a request that touches a started step is refused when it is sent', async () => {
      await WorkItem.updateOne({ contentPieceId: rows.locked, stageKey: 'Script' }, { $set: { status: 'In Progress', startedAt: new Date() } });
      const res = await save('sm', [{ clientKey: 'a', rowId: rows.locked, cells: { scriptOwnerId: String(people.writer2._id) } }], { reason: REASON });
      expect(res.body.data.results[0].status).toBe('invalid');
      expect(res.body.data.results[0].cellErrors.scriptOwner[0]).toMatch(/Script step has started, so its owner can't change/);
      const early = await save('sm', [{ clientKey: 'a', rowId: rows.locked, cells: { postingDate: '2032-07-02' } }], { reason: REASON });
      expect(early.body.data.results[0].cellErrors.postingDate[0]).toMatch(/publish date can't move before that/);
      expect((await piece('locked')).pendingEdit).toBeNull();
      // Unstarted steps of the same post can still change (by request).
      await requestEdit('locked', { editOwnerId: String(people.editor3._id) });
      expect((await decide('head', 'locked', { action: 'approve' })).status).toBe(200);
      expect(String((await step('locked', 'Edit')).ownerId)).toBe(String(people.editor3._id));
    });
  });

  describe('no bypass: other screens become requests (SM Manager) or 403 (approver, Admin)', () => {
    const cp = (who, path, body, method = 'patch') => request(app)[method](`/api/content-pieces/${rows.tracker}${path}`).set(as(who)).send(body);
    const withdraw = () => request(app).delete(`/api/calendar-plans/${planId}/rows/${rows.tracker}/edit-request`).set(as('sm'));
    const cases = [
      ['reassign', '/reassign', { stageKey: 'Edit', newOwnerId: () => String(people.editor3._id) }, 'Edit owner'],
      ['reschedule', '/reschedule', { postingDate: '2032-07-30' }, 'Publish date'],
      // The Shoot step moved to the Edit step's deadline (still in step order).
      ['deadline', '/deadline', { stageKey: 'Shoot', newDeadline: async () => istDateKey((await step('tracker', 'Edit')).dueDate) }, 'Shoot deadline'],
      ['skip', '/stages/Shoot/skip', { isSkipped: true }, 'Shoot step'],
    ];
    for (const [name, path, rawBody, label] of cases) {
      it(`${name}: SM Manager → request (steps untouched); approver and Admin → 403`, async () => {
        const body = {};
        for (const [k, v] of Object.entries(rawBody)) body[k] = typeof v === 'function' ? await v() : v;
        const before = await snapshot('tracker');
        const noReason = await cp('sm', path, body);
        expect(noReason.status).toBe(400);
        expect(noReason.body.error.code).toBe('REASON_REQUIRED');
        const res = await cp('sm', path, { ...body, reason: REASON });
        expect(res.status, JSON.stringify(res.body)).toBe(202);
        expect(res.body.data).toMatchObject({ editRequested: true, request: { status: 'pending', reason: REASON } });
        expect(await snapshot('tracker')).toEqual(before);
        const pe = (await ContentPiece.findById(rows.tracker).lean()).pendingEdit;
        expect(pe.status).toBe('pending');
        expect(pe.changes.map((c) => c.label)).toContain(label);
        for (const who of ['head', 'admin']) expect((await cp(who, path, { ...body, reason: REASON })).status, who).toBe(403);
        expect((await withdraw()).status).toBe(200);
      });
    }

    it('a skip approved: the step is skipped', async () => {
      expect((await cp('sm', '/stages/Script/skip', { isSkipped: true, reason: REASON })).status).toBe(202);
      expect((await step('tracker', 'Script')).isSkipped).toBe(false);
      expect((await decide('head', 'tracker', { action: 'approve' })).status).toBe(200);
      expect((await step('tracker', 'Script')).isSkipped).toBe(true);
    });

    it('assign (Tracker): changing an owner is a request; the approver gets 403', async () => {
      const edit = await step('tracker', 'Edit');
      const body = { assignments: [{ workItemId: String(edit._id), assigneeId: String(people.editor2._id), reason: REASON }] };
      expect((await request(app).post('/api/content-pieces/assign').set(as('head')).send(body)).status).toBe(403);
      const res = await request(app).post('/api/content-pieces/assign').set(as('sm')).send(body);
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ editRequested: true, request: { status: 'pending' }, assigned: [] });
      expect(String((await step('tracker', 'Edit')).ownerId)).toBe(String(edit.ownerId));
      expect((await withdraw()).status).toBe(200);
    });

    it('PATCH /api/work/:id: owner or deadline of an approved post step → 409 for SM Manager, 403 for Admin', async () => {
      const edit = await step('tracker', 'Edit');
      const sm = await request(app).patch(`/api/work/${edit._id}`).set(as('sm')).send({ ownerId: String(people.editor3._id) });
      expect(sm.status).toBe(409);
      expect(sm.body.error.code).toBe('USE_PLAN_EDIT_REQUEST');
      expect((await request(app).patch(`/api/work/${edit._id}`).set(as('admin')).send({ deadline: '2032-07-10' })).status).toBe(403);
      expect(String((await step('tracker', 'Edit')).ownerId)).toBe(String(edit.ownerId));
    });

    it('PATCH /api/work/:id on a standalone work item (no contentPieceId) keeps the previous behaviour', async () => {
      const loose = await WorkItem.create({
        title: 'EA Standalone task', workType: 'Reel', stageKey: 'Edit', status: 'In Progress', calendar: CAL, ownerId: people.editor3._id,
        departmentId: people.sm._id, deadline: new Date('2032-07-15'), estimatedEffortHrs: 1, startedAt: new Date(),
      });
      try {
        // The planner changes owner and deadline at once.
        const sm = await request(app).patch(`/api/work/${loose._id}`).set(as('sm')).send({ ownerId: String(people.editor2._id), deadline: '2032-07-16' });
        expect(sm.status, JSON.stringify(sm.body)).toBe(200);
        const after = await WorkItem.findById(loose._id).lean();
        expect(String(after.ownerId)).toBe(String(people.editor2._id));
        expect(istDateKey(after.deadline)).toBe('2032-07-16');
        // Admin too (the plan lock applies only to approved posts' steps).
        expect((await request(app).patch(`/api/work/${loose._id}`).set(as('admin')).send({ deadline: '2032-07-17' })).status).toBe(200);
        // The owner updates the deliverable link.
        const owner = await request(app).patch(`/api/work/${loose._id}`).set(as('editor2')).send({ deliverableUrl: 'https://zoho.link/standalone-cut' });
        expect(owner.status, JSON.stringify(owner.body)).toBe(200);
      } finally {
        await WorkItem.deleteOne({ _id: loose._id });
      }
    });

    it('team reassign: SM Manager → one request per post; approver and Admin → 403', async () => {
      const url = `/api/team/${people.editor2._id}/reassign`;
      const body = { targetPersonId: String(people.editor3._id) };
      for (const who of ['head', 'admin']) expect((await request(app).post(url).set(as(who)).send({ ...body, reason: REASON })).status, who).toBe(403);
      expect((await request(app).post(url).set(as('sm')).send(body)).status).toBe(400);
      const res = await request(app).post(url).set(as('sm')).send({ ...body, reason: REASON });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(res.body.data).toMatchObject({ editRequested: true, reassignedCount: 0 });
      expect(res.body.data.editRequests.map((r) => r.rowId)).toEqual([rows.team]);
      expect(String((await step('team', 'Edit')).ownerId)).toBe(String(people.editor2._id));
      expect((await piece('team')).pendingEdit.changes.map((c) => c.label)).toContain('Edit owner');
      expect((await decide('head', 'team', { action: 'approve' })).status).toBe(200);
      expect(String((await step('team', 'Edit')).ownerId)).toBe(String(people.editor3._id));
    });

    it('deleting an approved row: a request with a reason; approved → deleted and every head told', async () => {
      const url = `/api/calendar-plans/${planId}/rows/${rows.del}`;
      for (const who of ['head', 'admin']) expect((await request(app).delete(url).set(as(who)).send({ reason: REASON })).status, who).toBe(403);
      const noReason = await request(app).delete(url).set(as('sm'));
      expect(noReason.status).toBe(400);
      expect(noReason.body.error.code).toBe('REASON_REQUIRED');
      const res = await request(app).delete(url).set(as('sm')).send({ reason: 'Campaign cancelled by the client' });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ editRequested: true, request: { kind: 'delete', status: 'pending' } });
      expect((await piece('del')).pendingEdit).toMatchObject({ kind: 'delete', status: 'pending' });
      expect((await steps('del')).length).toBe(4);
      expect((await decide('head', 'del', { action: 'approve' })).status).toBe(200);
      expect(await piece('del')).toBeNull();
      expect((await steps('del')).length).toBe(0);
      // Every head but the approver who approved it.
      expect((await noticesFor('head', 'approved_post_deleted')).length).toBe(0);
      for (const who of ['growth', 'mhead', 'admin']) {
        const n = await noticesFor(who, 'approved_post_deleted');
        expect(n.length, who).toBe(1);
        expect(n[0].message).toMatch(/EA SM Manager \(approved by EA Creative Manager\) removed the approved post "EA del"/);
      }
    });

    it('no delete request while an edit request waits', async () => {
      await requestEdit('cr', { remarks: 'waiting edit' });
      const res = await request(app).delete(`/api/calendar-plans/${planId}/rows/${rows.cr}`).set(as('sm')).send({ reason: REASON });
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('EDIT_REQUEST_OPEN');
      expect(await piece('cr')).not.toBeNull();
    });

    it('a plan with approved rows (here also started work) is not deleted', async () => {
      const res = await request(app).delete(`/api/calendar-plans/${planId}`).set(as('sm'));
      expect(res.status).toBe(409);
      expect(['PLAN_HAS_APPROVED_ROWS', 'PLAN_HAS_STARTED_WORK']).toContain(res.body.error.code);
      expect((await request(app).delete(`/api/calendar-plans/${planId}`).set(as('admin'))).status).toBe(403);
    });

    it('moving a plan with approved rows: a request the source calendar\'s approver decides; the target\'s approvers are told', async () => {
      const url = `/api/calendar-plans/${planId}/calendar`;
      expect((await request(app).patch(url).set(as('head')).send({ calendar: 'ads', reason: REASON })).status).toBe(403);
      expect((await request(app).patch(url).set(as('admin')).send({ calendar: 'ads', reason: REASON })).status).toBe(403);
      expect((await request(app).patch(url).set(as('sm')).send({ calendar: 'ads' })).status).toBe(400);
      const res = await request(app).patch(url).set(as('sm')).send({ calendar: 'ads', reason: 'This campaign belongs to Ads' });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ editRequested: true, request: { status: 'pending', calendar: 'ads' } });
      const v = res.body.data.request.version;
      expect((await CalendarPlan.findById(planId).lean()).calendar).toBe(CAL);
      // Target calendar (Ads): the Marketing Growth Manager is told, for information only.
      const info = await noticesFor('growth', 'plan_move_requested');
      expect(info.length).toBe(1);
      expect(info[0].message).toMatch(/Its current approver decides/);
      expect((await noticesFor('head', 'plan_move_requested')).length).toBe(0);
      const dec = (who, body) => request(app).post(`/api/calendar-plans/${planId}/move-request/decision`).set(as(who)).send(body);
      // The target calendar's approver does not decide.
      const wrong = await dec('growth', { action: 'approve', requestVersion: v });
      expect(wrong.status).toBe(403);
      expect(wrong.body.error.code).toBe('WRONG_CALENDAR');
      expect((await dec('head', { action: 'approve' })).status).toBe(400);
      expect((await dec('head', { action: 'request_changes', requestVersion: v })).status).toBe(400);
      expect((await dec('head', { action: 'request_changes', comment: 'Not this month.', requestVersion: v + 1 })).body.error.code).toBe('EDIT_REQUEST_CHANGED');
      expect((await dec('head', { action: 'request_changes', comment: 'Not this month.', requestVersion: v })).status).toBe(200);
      expect((await CalendarPlan.findById(planId).lean()).pendingMove).toMatchObject({ status: 'changes_requested', comment: 'Not this month.' });
      expect((await request(app).delete(`/api/calendar-plans/${planId}/move-request`).set(as('sm'))).status).toBe(200);
      expect((await CalendarPlan.findById(planId).lean()).pendingMove).toBeNull();
    });

    it('upload and save-ready rows are SM Manager only (they only add rows)', async () => {
      const up = await request(app).post('/api/calendar-plans/grid/upload').set(as('admin')).field('calendar', CAL).field('month', MONTH).attach('file', Buffer.from('Date,Topic,Type\n2032-07-20,X,Poster\n'), 'p.csv');
      expect(up.status).toBe(403);
      const ready = await request(app).post('/api/calendar-plans/working-copy/save-ready').set(as('admin')).send({ calendar: CAL, month: MONTH });
      expect([403, 404, 409]).toContain(ready.status);
      expect(ready.status).not.toBe(200);
    });
  });

  describe('the Plans tab (PATCH a row) sends the same request', () => {
    it('needs a reason; with one the change waits for the approver', async () => {
      const url = `/api/calendar-plans/${planId}/rows/${rows.reel2}`;
      const none = await request(app).patch(url).set(as('sm')).send({ remarks: 'from the plans tab' });
      expect(none.status).toBe(400);
      expect(none.body.error.code).toBe('REASON_REQUIRED');
      const res = await request(app).patch(url).set(as('sm')).send({ remarks: 'from the plans tab', reason: REASON });
      expect(res.status).toBe(200);
      expect(await piece('reel2')).toMatchObject({ remarks: '', pendingEdit: expect.objectContaining({ status: 'pending', source: 'plans_tab' }) });
      expect((await decide('head', 'reel2', { action: 'approve' })).status).toBe(200);
      expect((await piece('reel2')).remarks).toBe('from the plans tab');
    });
  });
});
