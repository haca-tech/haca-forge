// Approved rows are edited the same way in a monthly plan and an individual plan: the SM Manager's
// change is an edit request with a reason, applied only when the calendar's approver approves it;
// started steps keep their owner and deadline; the type or workflow changes only while no step has
// started; an approved row is deleted only by an approved delete request, and only before work
// starts. Leadership reads how many edits each row, plan and month had, and the full history.
// Disposable test DB, synthetic rows.
import { jobRoleFor } from './fixtures/jobRoles.js';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { dateKeyOf, planEditCounts, planEditRequests, planEditTotals } from '@mmp/shared';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { connectDB } from '../src/config/db.js';
import { Person } from '../src/modules/people/model.js';
import { CalendarPlan } from '../src/modules/calendar/plan.model.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { WorkItem } from '../src/modules/workItems/model.js';
import { Notification } from '../src/modules/notifications/model.js';
import { ActivityEvent } from '../src/modules/activity/model.js';
import { loadPlanEditEvents } from '../src/modules/calendar/planEditHistory.js';

const EMAIL = /@approved-row-edits-test\.com$/;
const CAL = 'other';
const MONTH = '2033-03';
const REASON = 'Client moved the shoot to next week';
const KEYS = ['owner', 'deadline', 'date', 'workflow', 'started', 'del', 'delStarted', 'cycle', 'withdrawn', 'waiting'];

describe('Approved row edits: monthly = individual, with edit counts and history', () => {
  const people = {};
  const tokens = {};
  const make = (u) => jwt.sign({ userId: u._id.toString(), email: u.email, role: u.role }, env.JWT_SECRET, { expiresIn: '1h' });
  const as = (who) => ({ Authorization: `Bearer ${tokens[who]}` });
  const id = (who) => String(people[who]._id);
  const cleanup = async () => {
    const ids = (await Person.find({ email: EMAIL }).select('_id').lean()).map((p) => p._id);
    const pids = (await CalendarPlan.find({ createdById: { $in: ids } }).select('_id').lean()).map((p) => p._id);
    await WorkItem.deleteMany({ calendarPlanId: { $in: pids } });
    await ContentPiece.deleteMany({ planId: { $in: pids } });
    await CalendarPlan.deleteMany({ _id: { $in: pids } });
    await Notification.deleteMany({ recipient: { $in: ids } });
    await ActivityEvent.deleteMany({ actorId: { $in: ids } });
    await Person.deleteMany({ email: EMAIL });
  };

  // The same rows in both kinds: one monthly plan holding all of them, and one individual plan
  // per row (an individual plan is a single piece of work).
  const plans = { monthly: { id: null, ids: {}, rows: {} }, individual: { ids: {}, rows: {} } };
  const planOf = (kind, key) => (kind === 'monthly' ? plans.monthly.id : plans.individual.ids[key]);
  const planIds = (kind) => (kind === 'monthly' ? [plans.monthly.id] : KEYS.map((k) => plans.individual.ids[k]));
  const tag = (kind) => (kind === 'monthly' ? 'M' : 'I');
  const steps = (rowId) => WorkItem.find({ contentPieceId: rowId }).sort({ stageOrder: 1 }).lean();
  const step = (rowId, stageKey) => WorkItem.findOne({ contentPieceId: rowId, stageKey }).lean();
  const piece = (rowId) => ContentPiece.findById(rowId).lean();
  const dueOf = (w) => dateKeyOf(w.deadline || w.dueDate);
  const plusDays = (key, n) => dateKeyOf(new Date(Date.parse(`${key}T00:00:00Z`) + n * 86400000));
  const snapshot = async (rowId) => (await steps(rowId)).map((s) => [s.stageKey, String(s.ownerId), dueOf(s), s.title]);
  /** The Plans tab's row form: the row as stored, with what the person changed. */
  const form = async (rowId, change = (f) => f) => {
    const p = await piece(rowId);
    return change({
      reason: REASON,
      topic: p.topic,
      postingDate: dateKeyOf(p.postingDate),
      contentType: p.contentType,
      type: p.contentType,
      brief: p.brief,
      needsScript: p.needsScript,
      needsShoot: p.needsShoot,
      stagePlan: p.stagePlan.map((s) => ({ stageKey: s.stageKey, ownerId: String(s.ownerId), dueDate: dateKeyOf(s.dueDate), ownerSource: s.ownerSource, dueDateSource: s.dueDateSource })),
    });
  };
  const patch = async (kind, key, change, who = 'sm') => {
    const rowId = plans[kind].rows[key];
    return request(app).patch(`/api/calendar-plans/${planOf(kind, key)}/rows/${rowId}`).set(as(who)).send(await form(rowId, change));
  };
  const requestEdit = async (kind, key, change) => {
    const res = await patch(kind, key, change);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data.editRequested).toBe(true);
    return res;
  };
  const decide = async (kind, key, body, who = 'head') => {
    const rowId = plans[kind].rows[key];
    const requestVersion = (await piece(rowId))?.pendingEdit?.version ?? 1;
    return request(app).post(`/api/calendar-plans/${planOf(kind, key)}/rows/${rowId}/edit-request/decision`).set(as(who)).send({ requestVersion, ...body });
  };
  const withdraw = (kind, key) => request(app).delete(`/api/calendar-plans/${planOf(kind, key)}/rows/${plans[kind].rows[key]}/edit-request`).set(as('sm'));
  const del = (kind, key, who = 'sm', reason = REASON) => request(app).delete(`/api/calendar-plans/${planOf(kind, key)}/rows/${plans[kind].rows[key]}`).set(as(who)).send({ reason });
  const history = (kind, key, who = 'head') => request(app).get(`/api/calendar-plans/${planOf(kind, key)}/edit-history`).set(as(who));
  const detail = (kind, key, who = 'sm') => request(app).get(`/api/calendar-plans/${planOf(kind, key)}`).set(as(who));
  /** Every plan of the kind: its detail, and its history. */
  const details = async (kind, who = 'sm') => Promise.all(planIds(kind).map(async (pid) => (await request(app).get(`/api/calendar-plans/${pid}`).set(as(who))).body.data));
  const histories = async (kind, who = 'head') => Promise.all(planIds(kind).map(async (pid) => (await request(app).get(`/api/calendar-plans/${pid}/edit-history`).set(as(who))).body.data));
  const addTotals = (list) =>
    list.reduce(
      (a, t) => ({
        editsApproved: a.editsApproved + t.editsApproved,
        editsSentBack: a.editsSentBack + t.editsSentBack,
        editsWithdrawn: a.editsWithdrawn + t.editsWithdrawn,
        editPending: a.editPending || t.editPending,
        pending: a.pending + t.pending,
        deletesRequested: a.deletesRequested + t.deletesRequested,
        rowsEdited: a.rowsEdited + t.rowsEdited,
      }),
      { editsApproved: 0, editsSentBack: 0, editsWithdrawn: 0, editPending: false, pending: 0, deletesRequested: 0, rowsEdited: 0 }
    );
  const setStage = (stagePlan, stageKey, set) => stagePlan.map((s) => (s.stageKey === stageKey ? { ...s, ...set } : s));
  const start = (kind, key, stageKey = 'Script') => WorkItem.updateOne({ contentPieceId: plans[kind].rows[key], stageKey }, { $set: { status: 'In Progress', startedAt: new Date() } });

  beforeAll(async () => {
    await connectDB();
    await cleanup();
    const mk = (key, name, role, workPreferences = []) =>
      Person.create({ name, email: `${key}@approved-row-edits-test.com`, role, status: 'active', workPreferences, jobRole: role === 'executive' ? jobRoleFor(workPreferences) : '' }).then((p) => {
        people[key] = p;
        tokens[key] = make(p);
      });
    await mk('sm', 'ARE SM Manager', 'sm_manager');
    await mk('admin', 'ARE Admin', 'admin');
    await mk('head', 'ARE Creative Manager', 'creative_lead');
    await mk('growth', 'ARE Growth Manager', 'growth_lead');
    await mk('mhead', 'ARE Marketing Head', 'creative_head');
    await mk('phead', 'ARE Production Head', 'production_head');
    await mk('viewer', 'ARE Viewer', 'viewer');
    await mk('writer', 'ARE Writer', 'executive', ['Script', 'Content']);
    await mk('writer2', 'ARE Second Writer', 'executive', ['Script', 'Content']);
    await mk('shooter', 'ARE Shooter', 'executive', ['Shoot']);
    await mk('editor', 'ARE Editor', 'executive', ['Edit']);
    await mk('editor2', 'ARE Second Editor', 'executive', ['Edit']);
    await mk('poster', 'ARE Poster', 'sm_manager');
    await mk('exec', 'ARE Team Member', 'executive', ['Edit']);

    const owners = { scriptOwnerId: id('writer'), shootOwnerId: id('shooter'), editOwnerId: id('editor'), postingOwnerId: id('poster') };
    const day = (i) => `2033-03-${String(18 + i).padStart(2, '0')}`;

    // Monthly: rows through the grid.
    const grid = await request(app)
      .post('/api/calendar-plans/grid/rows')
      .set(as('sm'))
      .send({ calendar: CAL, month: MONTH, rows: KEYS.map((k, i) => ({ clientKey: k, cells: { postingDate: day(i), topic: `M ${k}`, type: 'Reel', typeExact: true, brief: `${k} brief`, ...owners } })) });
    expect(grid.status, JSON.stringify(grid.body)).toBe(201);
    for (const r of grid.body.data.results) {
      expect(r.cellErrors, r.clientKey).toEqual({});
      plans.monthly.rows[r.clientKey] = r.rowId;
    }
    plans.monthly.id = grid.body.data.plan._id;

    // Individual: the same rows through the Plans tab's create, one plan each.
    for (const [i, k] of KEYS.entries()) {
      const indiv = await request(app)
        .post('/api/calendar-plans')
        .set(as('sm'))
        .send({
          title: `ARE individual ${k}`,
          calendar: CAL,
          kind: 'individual',
          periodStart: day(i),
          periodEnd: day(i),
          rows: [
            {
              topic: `I ${k}`,
              type: 'Reel',
              postingDate: day(i),
              brief: `${k} brief`,
              needsScript: true,
              needsShoot: true,
              needsContent: true,
              postingOwnerId: id('poster'),
              stagePlan: [
                ['Script', 'writer', -8],
                ['Shoot', 'shooter', -5],
                ['Edit', 'editor', -2],
                ['Post', 'poster', 0],
              ].map(([stageKey, who, off]) => ({ stageKey, ownerId: id(who), dueDate: plusDays(day(i), off), dueDateSource: 'manual', ownerSource: 'manual' })),
            },
          ],
        });
      expect(indiv.status, JSON.stringify(indiv.body)).toBe(201);
      plans.individual.ids[k] = String(indiv.body.data._id);
      plans.individual.rows[k] = String(indiv.body.data.rows[0]._id);
    }

    for (const kind of ['monthly', 'individual']) {
      expect(Object.keys(plans[kind].rows).sort(), kind).toEqual([...KEYS].sort());
      for (const pid of planIds(kind)) {
        const submitted = await request(app).post(`/api/calendar-plans/${pid}/submit`).set(as('sm'));
        expect(submitted.status, `${kind} ${JSON.stringify(submitted.body)}`).toBe(200);
        const mine = kind === 'monthly' ? Object.values(plans.monthly.rows) : [plans.individual.rows[KEYS.find((k) => plans.individual.ids[k] === pid)]];
        const ok = await request(app).post(`/api/calendar-plans/${pid}/review`).set(as('head')).send({ action: 'approve_selected', approvedRowIds: mine });
        expect(ok.status, `${kind} ${JSON.stringify(ok.body)}`).toBe(200);
      }
      expect((await steps(plans[kind].rows.owner)).map((s) => s.stageKey)).toEqual(['Script', 'Shoot', 'Edit', 'Post']);
    }
  }, 120000);
  afterAll(cleanup);

  it('root cause regression: the SM Manager edits an approved monthly row with no started steps (grid: 202, steps untouched, badge data), and the approver applies it', async () => {
    const rowId = plans.monthly.rows.waiting;
    const before = await snapshot(rowId);
    const res = await request(app)
      .post('/api/calendar-plans/grid/rows')
      .set(as('sm'))
      .send({ calendar: CAL, month: MONTH, planId: plans.monthly.id, reason: REASON, rows: [{ clientKey: 'a', rowId, cells: { topic: 'M waiting (new title)', editOwnerId: id('editor2') } }] });
    expect(res.status).toBe(202);
    expect(res.body.data.editRequested).toBe(true);
    expect(res.body.data.results[0]).toMatchObject({ status: 'edit_requested', cellErrors: {} });
    expect(await snapshot(rowId)).toEqual(before);
    expect((await piece(rowId)).topic).toBe('M waiting');
    const grid = await request(app).get('/api/calendar-plans/grid').query({ calendar: CAL, month: MONTH }).set(as('sm'));
    const row = grid.body.data.rows.find((r) => r.rowId === rowId);
    expect(row).toMatchObject({ rowStatus: 'approved', editable: true, deletable: true, startedStages: [], pendingEdit: { status: 'pending', kind: 'edit' } });
    expect(row.editCounts).toMatchObject({ editPending: true, pending: 1, editsApproved: 0 });
    expect((await decide('monthly', 'waiting', { action: 'approve' })).status).toBe(200);
    expect((await piece(rowId)).topic).toBe('M waiting (new title)');
    expect(String((await step(rowId, 'Edit')).ownerId)).toBe(id('editor2'));
    // Put a request back in the queue: this row stays "waiting" for the counts below.
    await requestEdit('monthly', 'waiting', (f) => ({ ...f, topic: 'M waiting (again)' }));
  });

  for (const kind of ['monthly', 'individual']) {
    describe(`${kind} plan`, () => {
      const row = (key) => plans[kind].rows[key];

      it('owner change of a step that has not started: a request, applied on approval', async () => {
        const before = await snapshot(row('owner'));
        await requestEdit(kind, 'owner', (f) => ({ ...f, stagePlan: setStage(f.stagePlan, 'Edit', { ownerId: id('editor2'), ownerSource: 'manual' }) }));
        expect(await snapshot(row('owner'))).toEqual(before);
        expect((await piece(row('owner'))).pendingEdit).toMatchObject({ status: 'pending', kind: 'edit', reason: REASON });
        expect((await decide(kind, 'owner', { action: 'approve' })).status).toBe(200);
        expect(String((await step(row('owner'), 'Edit')).ownerId)).toBe(id('editor2'));
        expect(String((await step(row('owner'), 'Script')).ownerId)).toBe(id('writer'));
      });

      it('deadline change: a request, applied on approval', async () => {
        const next = plusDays(dueOf(await step(row('deadline'), 'Edit')), 1);
        await requestEdit(kind, 'deadline', (f) => ({ ...f, stagePlan: setStage(f.stagePlan, 'Edit', { dueDate: next, dueDateSource: 'manual' }) }));
        expect(dueOf(await step(row('deadline'), 'Edit'))).not.toBe(next);
        expect((await decide(kind, 'deadline', { action: 'approve' })).status).toBe(200);
        expect(dueOf(await step(row('deadline'), 'Edit'))).toBe(next);
      });

      it('publish date: a request; on approval the post moves and its unstarted steps move with it', async () => {
        const old = dateKeyOf((await piece(row('date'))).postingDate);
        const next = plusDays(old, 2);
        const editBefore = dueOf(await step(row('date'), 'Edit'));
        await requestEdit(kind, 'date', (f) => ({ ...f, postingDate: next }));
        expect(dateKeyOf((await piece(row('date'))).postingDate)).toBe(old);
        expect((await decide(kind, 'date', { action: 'approve' })).status).toBe(200);
        expect(dateKeyOf((await piece(row('date'))).postingDate)).toBe(next);
        expect(dueOf(await step(row('date'), 'Edit'))).toBe(plusDays(editBefore, 2));
      });

      it('type or workflow change while no step has started: a request; the steps are replaced on approval', async () => {
        await requestEdit(kind, 'workflow', (f) => ({ ...f, needsScript: false, stagePlan: f.stagePlan.filter((s) => s.stageKey !== 'Script') }));
        expect((await steps(row('workflow'))).map((s) => s.stageKey)).toEqual(['Script', 'Shoot', 'Edit', 'Post']);
        expect((await decide(kind, 'workflow', { action: 'approve' })).status).toBe(200);
        expect((await steps(row('workflow'))).map((s) => s.stageKey)).toEqual(['Shoot', 'Edit', 'Post']);
      });

      it('a started step: its owner, its deadline and the workflow are refused; the rest of the row still takes a request', async () => {
        await start(kind, 'started');
        const before = await snapshot(row('started'));
        const owner = await patch(kind, 'started', (f) => ({ ...f, stagePlan: setStage(f.stagePlan, 'Script', { ownerId: id('writer2'), ownerSource: 'manual' }) }));
        expect(owner.status).toBe(400);
        expect(owner.body.error.code).toBe('ROW_EDIT_INVALID');
        expect(owner.body.error.message).toMatch(/Script step has started, so its owner can't change/);
        const moved = plusDays(dueOf(await step(row('started'), 'Script')), 1);
        const deadline = await patch(kind, 'started', (f) => ({ ...f, stagePlan: setStage(f.stagePlan, 'Script', { dueDate: moved, dueDateSource: 'manual' }) }));
        expect(deadline.status).toBe(400);
        expect(deadline.body.error.message).toMatch(/Script step has started, so its deadline can't change/);
        const workflow = await patch(kind, 'started', (f) => ({ ...f, needsScript: false, stagePlan: f.stagePlan.filter((s) => s.stageKey !== 'Script') }));
        expect(workflow.status).toBe(400);
        expect(workflow.body.error.message).toMatch(/Work has started on this post, so its type or workflow can't change/);
        expect((await piece(row('started'))).pendingEdit).toBeNull();
        expect(await snapshot(row('started'))).toEqual(before);

        const rowsNow = (await details(kind)).flatMap((p) => p.rows);
        expect(rowsNow.find((r) => String(r._id) === row('started'))).toMatchObject({ startedStages: ['Script'], deletable: false });
        expect(rowsNow.find((r) => String(r._id) === row('owner'))).toMatchObject({ startedStages: [], deletable: true });

        // Topic and an unstarted step's owner: still a request, applied on approval.
        await requestEdit(kind, 'started', (f) => ({ ...f, topic: `${f.topic} (part 1)`, stagePlan: setStage(f.stagePlan, 'Edit', { ownerId: id('editor2'), ownerSource: 'manual' }) }));
        expect((await decide(kind, 'started', { action: 'approve' })).status).toBe(200);
        expect((await piece(row('started'))).topic).toMatch(/\(part 1\)$/);
        expect(String((await step(row('started'), 'Edit')).ownerId)).toBe(id('editor2'));
        expect(String((await step(row('started'), 'Script')).ownerId)).toBe(id('writer'));
      });

      it('delete: a request with a reason; the row stays until the approver approves, then it is gone', async () => {
        const none = await del(kind, 'del', 'sm', '');
        expect(none.status).toBe(400);
        expect(none.body.error.code).toBe('REASON_REQUIRED');
        const res = await del(kind, 'del');
        expect(res.status).toBe(200);
        expect(res.body.data.editRequested).toBe(true);
        expect(await piece(row('del'))).toMatchObject({ rowStatus: 'approved', pendingEdit: { status: 'pending', kind: 'delete' } });
        expect((await steps(row('del'))).length).toBe(4);
        expect((await decide(kind, 'del', { action: 'approve' })).status).toBe(200);
        expect(await piece(row('del'))).toBeNull();
        expect((await steps(row('del'))).length).toBe(0);
      });

      it('delete is refused once a step has started', async () => {
        await start(kind, 'delStarted', 'Shoot');
        const res = await del(kind, 'delStarted');
        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe('ROW_HAS_STARTED_WORK');
        expect(await piece(row('delStarted'))).toMatchObject({ rowStatus: 'approved', pendingEdit: null });
      });

      it('approvers and Admin never edit or delete rows (403); team members get 404 on the history', async () => {
        for (const who of ['head', 'admin', 'growth', 'mhead']) {
          const edit = await patch(kind, 'owner', (f) => ({ ...f, topic: 'not mine to edit' }), who);
          expect(edit.status, who).toBe(403);
          expect((await del(kind, 'owner', who)).status, who).toBe(403);
        }
        expect([403, 404]).toContain((await patch(kind, 'owner', (f) => ({ ...f, topic: 'x' }), 'exec')).status);
        expect((await history(kind, 'owner', 'exec')).status).toBe(404);
        expect((await request(app).get('/api/calendar-plans/edit-summary').query({ calendar: CAL, month: MONTH }).set(as('exec'))).status).toBe(404);
        expect((await piece(row('owner'))).topic).not.toBe('not mine to edit');
        expect((await piece(row('owner'))).pendingEdit).toBeNull();
      });

      it('sent back, sent again, approved; withdrawn; waiting: each is counted on its own', async () => {
        // cycle: request → sent back with a comment → sent again → approved.
        await requestEdit(kind, 'cycle', (f) => ({ ...f, topic: `${f.topic} v2` }));
        expect((await decide(kind, 'cycle', { action: 'request_changes' })).status).toBe(400);
        expect((await decide(kind, 'cycle', { action: 'request_changes', comment: 'Keep the old title' })).status).toBe(200);
        await requestEdit(kind, 'cycle', (f) => ({ ...f, topic: `${f.topic} v3` }));
        expect((await decide(kind, 'cycle', { action: 'approve' })).status).toBe(200);
        // withdrawn: request → withdrawn by the SM Manager.
        await requestEdit(kind, 'withdrawn', (f) => ({ ...f, topic: `${f.topic} v2` }));
        expect((await withdraw(kind, 'withdrawn')).status).toBe(200);
        // waiting: a request the approver has not decided (monthly: sent in the regression test).
        if (kind === 'individual') await requestEdit(kind, 'waiting', (f) => ({ ...f, topic: `${f.topic} v2` }));

        const all = await details(kind, 'viewer');
        const rowsNow = all.flatMap((p) => p.rows);
        const counts = (key) => rowsNow.find((r) => String(r._id) === row(key)).editCounts;
        expect(counts('cycle')).toEqual({ editsApproved: 1, editsSentBack: 1, editsWithdrawn: 0, editPending: false, pending: 0, deletesRequested: 0 });
        expect(counts('withdrawn')).toEqual({ editsApproved: 0, editsSentBack: 0, editsWithdrawn: 1, editPending: false, pending: 0, deletesRequested: 0 });
        expect(counts('waiting')).toMatchObject({ editPending: true, pending: 1, editsSentBack: 0, editsWithdrawn: 0 });
        expect(counts('delStarted')).toEqual({ editsApproved: 0, editsSentBack: 0, editsWithdrawn: 0, editPending: false, pending: 0, deletesRequested: 0 });

        // Each plan's totals match its history (the deleted row included).
        for (const p of all) expect(p.editTotals, p.title).toEqual(planEditTotals(planEditRequests(await loadPlanEditEvents([p._id]))));
        const expected = addTotals(all.map((p) => p.editTotals));
        const extra = kind === 'monthly' ? 1 : 0; // the regression test's approved edit on "waiting"
        expect(expected).toEqual({
          editsApproved: 6 + extra, // owner, deadline, date, workflow, started, cycle
          editsSentBack: 1,
          editsWithdrawn: 1,
          editPending: true,
          pending: 1,
          deletesRequested: 1,
          rowsEdited: 6 + extra,
        });
        const sum = (k) => rowsNow.reduce((n, r) => n + r.editCounts[k], 0);
        expect(sum('editsApproved')).toBe(expected.editsApproved);
        expect(sum('editsSentBack')).toBe(expected.editsSentBack);
        expect(sum('editsWithdrawn')).toBe(expected.editsWithdrawn);
        expect(sum('pending')).toBe(expected.pending);
      });

      it('the plan’s Edit history: every outcome with before → after, who asked, who decided and when', async () => {
        expect((await history(kind, 'cycle')).status).toBe(200);
        const lists = await histories(kind);
        const plansNow = await details(kind);
        for (const [n, h] of lists.entries()) {
          expect(h.planKind).toBe(kind);
          expect(h.totals).toEqual(plansNow[n].editTotals);
          expect(planEditCounts(h.requests)).toMatchObject({ editsApproved: h.totals.editsApproved, editsSentBack: h.totals.editsSentBack, editsWithdrawn: h.totals.editsWithdrawn, pending: h.totals.pending });
          // Newest first.
          const times = h.requests.map((r) => r.requestedAt);
          expect([...times].sort().reverse()).toEqual(times);
        }
        const requests = lists.flatMap((h) => h.requests);
        const of = (key, outcome) => requests.find((r) => r.rowId === row(key) && r.outcome === outcome);

        const sentBack = of('cycle', 'sent_back');
        expect(sentBack).toMatchObject({ type: 'edit', requestedBy: 'ARE SM Manager', reason: REASON, decidedBy: 'ARE Creative Manager', comment: 'Keep the old title' });
        expect(sentBack.changes).toEqual([{ key: 'topic', label: 'Topic', from: `${tag(kind)} cycle`, to: `${tag(kind)} cycle v2` }]);
        expect(sentBack.decidedAt).toBeTruthy();
        const approved = of('cycle', 'approved');
        expect(approved).toMatchObject({ type: 'edit', decidedBy: 'ARE Creative Manager' });
        expect(approved.changes[0]).toMatchObject({ label: 'Topic', to: `${tag(kind)} cycle v3` });
        // The row's topic as it is now.
        expect(approved.topic).toBe(`${tag(kind)} cycle v3`);
        expect(of('withdrawn', 'withdrawn')).toMatchObject({ type: 'edit', decidedBy: 'ARE SM Manager' });
        expect(of('waiting', 'pending')).toMatchObject({ type: 'edit', decidedAt: null, decidedBy: '' });
        // The deleted row is still in the history, under the topic it had.
        expect(of('del', 'approved')).toMatchObject({ type: 'delete', topic: `${tag(kind)} del`, reason: REASON, decidedBy: 'ARE Creative Manager' });
        expect(of('owner', 'approved').changes).toEqual([expect.objectContaining({ from: 'ARE Editor', to: 'ARE Second Editor' })]);
        expect(of('deadline', 'approved').changes[0].label).toMatch(/Edit/);
        expect(of('date', 'approved').changes.find((c) => c.key === 'postingDate')).toMatchObject({ label: 'Publish date' });
      });

      it('every leadership role, the SM Manager and viewers read the history; reading it changes nothing', async () => {
        const ids = Object.values(people).map((p) => p._id);
        const before = await ActivityEvent.countDocuments({ actorId: { $in: ids } });
        for (const who of ['admin', 'mhead', 'phead', 'head', 'growth', 'sm', 'viewer']) {
          const res = await history(kind, 'cycle', who);
          expect(res.status, who).toBe(200);
          expect(res.body.data.requests.filter((r) => r.rowId === row('cycle')).map((r) => r.outcome), who).toEqual(['approved', 'sent_back']);
          expect((await detail(kind, 'cycle', who)).body.data.editTotals, who).toEqual(res.body.data.totals);
        }
        expect(await ActivityEvent.countDocuments({ actorId: { $in: ids } })).toBe(before);
        expect((await request(app).get('/api/calendar-plans/000000000000000000000000/edit-history').set(as('head'))).status).toBe(404);
        expect((await request(app).get('/api/calendar-plans/not-an-id/edit-history').set(as('head'))).status).toBe(404);
      });
    });
  }

  it('the grid gives the same row facts for monthly rows and the month’s individual work', async () => {
    const grid = await request(app).get('/api/calendar-plans/grid').query({ calendar: CAL, month: MONTH }).set(as('viewer'));
    expect(grid.status).toBe(200);
    for (const kind of ['monthly', 'individual']) {
      const row = (key) => grid.body.data.rows.find((r) => r.rowId === plans[kind].rows[key]);
      expect(row('started'), kind).toMatchObject({ planKind: kind, startedStages: ['Script'], deletable: false });
      expect(row('started').editCounts.editsApproved).toBe(1);
      expect(row('cycle').editCounts).toMatchObject({ editsApproved: 1, editsSentBack: 1 });
      expect(row('waiting'), kind).toMatchObject({ pendingEdit: { status: 'pending', kind: 'edit' }, editCounts: { editPending: true } });
      expect(row('del')).toBeUndefined();
    }
  });

  it('the month, per calendar: both plans’ totals added up; another month has none', async () => {
    const res = await request(app).get('/api/calendar-plans/edit-summary').query({ calendar: CAL, month: MONTH }).set(as('viewer'));
    expect(res.status).toBe(200);
    const all = addTotals([...(await histories('monthly')), ...(await histories('individual'))].map((h) => h.totals));
    expect(res.body.data).toEqual({ calendar: CAL, month: MONTH, plans: 1 + KEYS.length, ...all });
    expect(res.body.data).toMatchObject({ editsApproved: 13, editsSentBack: 2, editsWithdrawn: 2, pending: 2, deletesRequested: 2 });
    const other = await request(app).get('/api/calendar-plans/edit-summary').query({ calendar: CAL, month: '2033-04' }).set(as('sm'));
    expect(other.body.data).toMatchObject({ plans: 0, editsApproved: 0, editsSentBack: 0, pending: 0, editPending: false });
    expect((await request(app).get('/api/calendar-plans/edit-summary').query({ calendar: 'nope', month: MONTH }).set(as('sm'))).status).toBe(400);
    expect((await request(app).get('/api/calendar-plans/edit-summary').query({ calendar: CAL, month: '2033-3' }).set(as('sm'))).status).toBe(400);
  });

  it('a move request is listed as "Move" and not counted in the edit totals', async () => {
    const before = (await history('individual', 'owner')).body.data.totals;
    const res = await request(app).patch(`/api/calendar-plans/${plans.individual.ids.owner}/calendar`).set(as('sm')).send({ calendar: 'sm', reason: 'Belongs to the SM calendar' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data.editRequested).toBe(true);
    let h = (await history('individual', 'owner')).body.data;
    expect(h.requests[0]).toMatchObject({ type: 'move', outcome: 'pending', rowId: null, reason: 'Belongs to the SM calendar', topic: 'ARE individual owner' });
    expect(h.requests[0].changes).toEqual([{ key: 'calendar', label: 'Calendar', from: CAL, to: 'sm' }]);
    expect(h.totals).toEqual(before);
    expect((await request(app).delete(`/api/calendar-plans/${plans.individual.ids.owner}/move-request`).set(as('sm'))).status).toBe(200);
    h = (await history('individual', 'owner')).body.data;
    expect(h.requests[0]).toMatchObject({ type: 'move', outcome: 'withdrawn' });
    expect(h.totals).toEqual(before);
  });
});
