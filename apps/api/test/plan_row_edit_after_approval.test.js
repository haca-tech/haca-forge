// Editing a plan row after approval: the row stays approved and its steps follow the edit.
// Owners and deadlines change through the Tracker rules (people are told), a posting date move
// shifts the steps not started, finished steps are history, and the type or workflow can change
// only before any step starts. Approvers of the calendar may edit approved rows, never others.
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
const DRIVE = 'https://zoho.link/edit-approved-footage';

describe('Editing a plan row after approval', () => {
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
  const save = (who, rowsIn) => request(app).post('/api/calendar-plans/grid/rows').set(as(who)).send({ calendar: CAL, month: MONTH, planId, rows: rowsIn });
  const steps = async (key) => WorkItem.find({ contentPieceId: rows[key] }).sort({ stageOrder: 1 }).lean();
  const step = async (key, stageKey) => WorkItem.findOne({ contentPieceId: rows[key], stageKey }).lean();
  const noticesFor = (who, type) => Notification.find({ recipient: people[who]._id, ...(type ? { type } : {}) }).lean();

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
    await mk('designer', 'EA Designer', 'executive', ['Design']);
    await mk('poster', 'EA Poster', 'sm_manager');
    await mk('exec', 'EA Viewer', 'executive', ['Edit']);
    await mk('growth', 'EA Growth Manager', 'growth_lead');
    await mk('mhead', 'EA Marketing Head', 'creative_head');

    const owners = { scriptOwnerId: String(people.writer._id), shootOwnerId: String(people.shooter._id), editOwnerId: String(people.editor._id), postingOwnerId: String(people.poster._id) };
    const res = await request(app)
      .post('/api/calendar-plans/grid/rows')
      .set(as('sm'))
      .send({
        calendar: CAL,
        month: MONTH,
        rows: [
          { clientKey: 'reel', cells: { postingDate: '2032-07-20', topic: 'EA Reel', type: 'Reel', typeExact: true, brief: 'Reel brief', ...owners } },
          { clientKey: 'reel2', cells: { postingDate: '2032-07-22', topic: 'EA Second reel', type: 'Reel', typeExact: true, brief: 'Second brief', ...owners } },
          { clientKey: 'fresh', cells: { postingDate: '2032-07-24', topic: 'EA Fresh reel', type: 'Reel', typeExact: true, brief: 'Fresh brief', ...owners } },
        ],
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

  it('the grid offers approved rows for editing to planners and approvers, not to viewers', async () => {
    const sm = await request(app).get('/api/calendar-plans/grid').query({ calendar: CAL, month: MONTH }).set(as('sm'));
    expect(sm.body.data.permissions).toMatchObject({ canEdit: true, canEditApproved: true });
    expect(sm.body.data.rows.find((r) => r.rowId === rows.reel)).toMatchObject({ rowStatus: 'approved', editable: true });
    const head = await request(app).get('/api/calendar-plans/grid').query({ calendar: CAL, month: MONTH }).set(as('head'));
    expect(head.body.data.permissions).toMatchObject({ canEdit: false, canEditApproved: true });
    expect(head.body.data.people.length).toBeGreaterThan(0);
  });

  it('a content edit renames the steps, keeps owners and deadlines, and tells the owners', async () => {
    const before = await steps('reel');
    const res = await save('sm', [{ clientKey: 'a', rowId: rows.reel, cells: { topic: 'EA Reel renamed', brief: 'New brief' } }]);
    expect(res.status).toBe(201);
    expect(res.body.data.results[0]).toMatchObject({ status: 'saved', cellErrors: {} });
    const piece = await ContentPiece.findById(rows.reel).lean();
    expect(piece).toMatchObject({ rowStatus: 'approved', topic: 'EA Reel renamed', brief: 'New brief' });
    const after = await steps('reel');
    expect(after.map((s) => s.title)).toEqual(['EA Reel renamed - Script', 'EA Reel renamed - Shoot', 'EA Reel renamed - Edit', 'EA Reel renamed - Post']);
    expect(after.map((s) => String(s.ownerId))).toEqual(before.map((s) => String(s.ownerId)));
    expect(after.map((s) => istDateKey(s.dueDate))).toEqual(before.map((s) => istDateKey(s.dueDate)));
    const told = await noticesFor('writer', 'post_details_changed');
    expect(told.length).toBe(1);
    expect(told[0].message).toMatch(/topic, brief/);
  });

  it('an owner change reassigns the step and tells the new owner', async () => {
    const res = await save('sm', [{ clientKey: 'a', rowId: rows.reel, cells: { scriptOwnerId: String(people.writer2._id) } }]);
    expect(res.body.data.results[0]).toMatchObject({ status: 'saved', cellErrors: {} });
    expect(String((await step('reel', 'Script')).ownerId)).toBe(String(people.writer2._id));
    expect((await noticesFor('writer2', 'stage_assigned')).length).toBe(1);
    // The previous owner hears it too.
    const away = await noticesFor('writer', 'stage_reassigned_away');
    expect(away.length).toBe(1);
    expect(away[0].message).toMatch(/Script step for "EA Reel renamed" was reassigned to EA Second Writer/);
  });

  it('a deadline change moves the step deadline and tells its owner', async () => {
    const res = await save('sm', [{ clientKey: 'a', rowId: rows.reel, cells: { deadlines: { Shoot: '2032-07-12' } } }]);
    expect(res.body.data.results[0]).toMatchObject({ status: 'saved', cellErrors: {} });
    expect(istDateKey((await step('reel', 'Shoot')).dueDate)).toBe('2032-07-12');
    expect((await noticesFor('shooter', 'stage_deadline_changed')).length).toBe(1);
  });

  it('a publish date move shifts the steps not started; a started step keeps its deadline', async () => {
    const script = await step('reel2', 'Script');
    await WorkItem.updateOne({ _id: script._id }, { $set: { status: 'In Progress', startedAt: new Date() } });
    const before = Object.fromEntries((await steps('reel2')).map((s) => [s.stageKey, istDateKey(s.dueDate)]));
    const res = await save('sm', [{ clientKey: 'a', rowId: rows.reel2, cells: { postingDate: '2032-07-25' } }]);
    expect(res.body.data.results[0]).toMatchObject({ status: 'saved', cellErrors: {} });
    const after = Object.fromEntries((await steps('reel2')).map((s) => [s.stageKey, istDateKey(s.dueDate)]));
    const plus3 = (k) => {
      const d = new Date(`${k}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + 3);
      return d.toISOString().slice(0, 10);
    };
    expect(after.Script).toBe(before.Script);
    expect(after.Shoot).toBe(plus3(before.Shoot));
    expect(after.Edit).toBe(plus3(before.Edit));
    expect(after.Post).toBe(plus3(before.Post));
  });

  it('the publish date cannot move before the deadline of a started step', async () => {
    const script = await step('reel2', 'Script');
    const scriptDue = istDateKey(script.dueDate);
    const dayBefore = (() => {
      const d = new Date(`${scriptDue}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - 1);
      return d.toISOString().slice(0, 10);
    })();
    const piece = await ContentPiece.findById(rows.reel2).lean();
    const res = await save('sm', [{ clientKey: 'a', rowId: rows.reel2, cells: { postingDate: dayBefore } }]);
    expect(res.body.data.results[0].status).toBe('invalid');
    expect(res.body.data.results[0].cellErrors['deadline.Script'][0]).toMatch(/Script step has started and is due .+ after the new publish date/);
    expect(istDateKey((await ContentPiece.findById(rows.reel2).lean()).postingDate)).toBe(istDateKey(piece.postingDate));
    expect(istDateKey((await step('reel2', 'Shoot')).dueDate)).toBeTruthy();
  });

  it('the workflow cannot change once a step has started', async () => {
    const res = await save('sm', [{ clientKey: 'a', rowId: rows.reel2, cells: { workflow: 'Edit only', sourceVideoLink: DRIVE } }]);
    expect(res.body.data.results[0].status).toBe('invalid');
    expect(res.body.data.results[0].cellErrors.workflow[0]).toMatch(/Work has started on this post/);
    expect((await steps('reel2')).map((s) => s.stageKey)).toEqual(['Script', 'Shoot', 'Edit', 'Post']);
  });

  it('a finished step keeps its owner', async () => {
    await WorkItem.updateOne({ contentPieceId: rows.reel2, stageKey: 'Script' }, { $set: { status: 'Approved', approvedAt: new Date() } });
    const res = await save('sm', [{ clientKey: 'a', rowId: rows.reel2, cells: { scriptOwnerId: String(people.writer2._id) } }]);
    expect(res.body.data.results[0].status).toBe('invalid');
    expect(res.body.data.results[0].cellErrors.scriptOwner[0]).toMatch(/finished/);
    expect(String((await step('reel2', 'Script')).ownerId)).toBe(String(people.writer._id));
  });

  it('before any step starts, a workflow change replaces the steps', async () => {
    const res = await save('sm', [{ clientKey: 'a', rowId: rows.fresh, cells: { workflow: 'Edit only', sourceVideoLink: DRIVE } }]);
    expect(res.body.data.results[0]).toMatchObject({ status: 'saved', cellErrors: {} });
    expect(await ContentPiece.findById(rows.fresh).lean()).toMatchObject({ rowStatus: 'approved', needsScript: false, needsShoot: false, stagesGenerated: true });
    expect((await steps('fresh')).map((s) => s.stageKey)).toEqual(['Edit', 'Post']);
    expect((await noticesFor('writer', 'step_removed')).some((n) => /EA Fresh reel/.test(n.message))).toBe(true);
  });

  it('the approver edits approved rows; only planners add or edit other rows; team members are refused', async () => {
    const head = await save('head', [{ clientKey: 'a', rowId: rows.reel, cells: { remarks: 'Checked by the manager' } }]);
    expect(head.status).toBe(201);
    expect((await ContentPiece.findById(rows.reel).lean()).remarks).toBe('Checked by the manager');

    const headNew = await save('head', [{ clientKey: 'n', cells: { postingDate: '2032-07-28', topic: 'EA Head new', type: 'Poster' } }]);
    expect(headNew.status).toBe(403);

    // Team members do not see plan routes at all (404), like before.
    const exec = await save('exec', [{ clientKey: 'a', rowId: rows.reel, cells: { remarks: 'x' } }]);
    expect([403, 404]).toContain(exec.status);
    expect((await ContentPiece.findById(rows.reel).lean()).remarks).toBe('Checked by the manager');
  });

  describe('the Plans tab (PATCH a row) edits approved individual work the same way', () => {
    let indivPlanId;
    let indivRowId;
    const patch = (who, body) => request(app).patch(`/api/calendar-plans/${indivPlanId}/rows/${indivRowId}`).set(as(who)).send(body);

    beforeAll(async () => {
      const indiv = await request(app)
        .post('/api/calendar-plans')
        .set(as('sm'))
        .send({
          title: 'EA individual',
          calendar: CAL,
          kind: 'individual',
          periodStart: '2032-07-15',
          periodEnd: '2032-07-15',
          rows: [{ topic: 'EA Individual post', type: 'Static Post', postingDate: '2032-07-15', brief: 'One-off.', needsScript: false, needsShoot: false }],
        });
      expect(indiv.status).toBe(201);
      indivPlanId = String(indiv.body.data._id);
      const row = await ContentPiece.findOne({ planId: indivPlanId }).lean();
      indivRowId = String(row._id);
      if (row.rowStatus !== 'submitted') expect((await request(app).post(`/api/calendar-plans/${indivPlanId}/submit`).set(as('sm'))).status).toBe(200);
      const ok = await request(app).post(`/api/calendar-plans/${indivPlanId}/review`).set(as('head')).send({ action: 'approve_selected', approvedRowIds: [indivRowId] });
      expect(ok.status).toBe(200);
      expect((await WorkItem.find({ contentPieceId: indivRowId }).lean()).length).toBeGreaterThan(0);
    });

    it('saves the change on the approved row and its steps', async () => {
      const row = await ContentPiece.findById(indivRowId).lean();
      const res = await patch('sm', { topic: 'EA Individual post v2', postingDate: '2032-07-15', type: 'Static Post', contentType: 'Static Post', brief: 'New one-off brief', stagePlan: row.stagePlan, remarks: 'edited' });
      expect(res.status).toBe(200);
      expect(await ContentPiece.findById(indivRowId).lean()).toMatchObject({ rowStatus: 'approved', topic: 'EA Individual post v2', brief: 'New one-off brief', remarks: 'edited' });
      const steps = await WorkItem.find({ contentPieceId: indivRowId }).lean();
      expect(steps.every((s) => s.title.startsWith('EA Individual post v2 - '))).toBe(true);
    });

    it('a stale form does not undo a Tracker reassign', async () => {
      const design = await WorkItem.findOne({ contentPieceId: indivRowId, stageKey: 'Design' }).lean();
      // Reassigned in the Tracker: the stored step plan still names the old owner.
      await WorkItem.updateOne({ _id: design._id }, { $set: { ownerId: people.designer._id } });
      const row = await ContentPiece.findById(indivRowId).lean();
      const stale = row.stagePlan.map((sp) => (sp.stageKey === 'Design' ? { ...sp, ownerId: null } : sp));
      const res = await patch('sm', { topic: row.topic, postingDate: '2032-07-15', stagePlan: stale, remarks: 'again' });
      expect(res.status).toBe(200);
      expect(String((await WorkItem.findById(design._id).lean()).ownerId)).toBe(String(people.designer._id));
    });

    it('refuses a change the rules do not allow, with the reason', async () => {
      await WorkItem.updateMany({ contentPieceId: indivRowId }, { $set: { status: 'In Progress', startedAt: new Date() } });
      // A Reel has other steps (Script, Shoot, Edit, Post), so the steps would have to change.
      const res = await patch('sm', { type: 'Reel', contentType: 'Reel', needsScript: true, needsShoot: true });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('ROW_EDIT_INVALID');
      expect(res.body.error.message).toMatch(/Work has started on this post/);
    });

    it('the approver may edit the approved row; only planners edit rows not approved yet', async () => {
      const head = await patch('head', { remarks: 'manager note' });
      expect(head.status).toBe(200);
      expect((await ContentPiece.findById(indivRowId).lean()).remarks).toBe('manager note');

      await ContentPiece.updateOne({ _id: indivRowId }, { $set: { rowStatus: 'changes_requested' } });
      try {
        expect((await patch('head', { remarks: 'not allowed' })).status).toBe(403);
      } finally {
        await ContentPiece.updateOne({ _id: indivRowId }, { $set: { rowStatus: 'approved' } });
      }
      expect((await request(app).get('/api/calendar-plans/owner-choices').query({ calendar: CAL }).set(as('head'))).status).toBe(200);
    });
  });

  it('the row history lists the edits', async () => {
    const res = await request(app).get(`/api/calendar-plans/${planId}/rows/${rows.reel}/history`).set(as('sm'));
    expect(res.status).toBe(200);
    const edits = res.body.data.filter((e) => e.action === 'edited_after_approval');
    expect(edits.length).toBeGreaterThanOrEqual(2);
    expect(edits[0].fields).toEqual(expect.arrayContaining(['topic', 'brief']));
  });

  describe('deleting approved posts tells every head', () => {
    const HEADS = ['head', 'growth', 'mhead', 'admin'];
    const deletedNotices = (who) => noticesFor(who, 'approved_post_deleted');

    it('an approved row deleted by the SM Manager: Creative Manager, Growth Manager, Marketing Head and Admin are told', async () => {
      const res = await request(app).delete(`/api/calendar-plans/${planId}/rows/${rows.fresh}`).set(as('sm'));
      expect(res.status).toBe(200);
      expect(await ContentPiece.findById(rows.fresh).lean()).toBeNull();
      for (const who of HEADS) {
        const n = await deletedNotices(who);
        expect(n.length, who).toBe(1);
        expect(n[0].message).toMatch(/EA SM Manager removed the approved post "EA Fresh reel" \(.+\) from /);
      }
      expect((await deletedNotices('sm')).length).toBe(0); // the person deleting
    });

    it('a draft row deleted: nobody else is told', async () => {
      const added = await save('sm', [{ clientKey: 'd', cells: { postingDate: '2032-07-27', topic: 'EA Draft only', type: 'Poster' } }]);
      const draftId = added.body.data.results[0].rowId;
      expect((await request(app).delete(`/api/calendar-plans/${planId}/rows/${draftId}`).set(as('sm'))).status).toBe(200);
      for (const who of HEADS) expect((await deletedNotices(who)).length, who).toBe(1);
    });

    it('a whole plan with approved posts deleted: the heads are told once, with the posts', async () => {
      const res = await request(app)
        .post('/api/calendar-plans/grid/rows')
        .set(as('sm'))
        .send({ calendar: CAL, month: '2032-08', rows: [{ clientKey: 'p', cells: { postingDate: '2032-08-20', topic: 'EA August post', type: 'Poster', brief: 'Aug' } }] });
      expect(res.status).toBe(201);
      const augPlan = res.body.data.plan._id;
      const augRow = res.body.data.results[0].rowId;
      expect((await request(app).post(`/api/calendar-plans/${augPlan}/submit`).set(as('sm'))).status).toBe(200);
      expect((await request(app).post(`/api/calendar-plans/${augPlan}/review`).set(as('head')).send({ action: 'approve_selected', approvedRowIds: [augRow] })).status).toBe(200);

      const del = await request(app).delete(`/api/calendar-plans/${augPlan}`).set(as('sm'));
      expect(del.status).toBe(200);
      for (const who of HEADS) {
        const n = (await deletedNotices(who)).filter((x) => x.metadata?.wholePlan);
        expect(n.length, who).toBe(1);
        expect(n[0].message).toMatch(/deleted the plan .+ with 1 approved post: "EA August post"/);
      }
    });
  });
});
