import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import {
  istDateKeyToDate,
  dateToIstDateKey,
  isPastDueDay,
  stepIsAtRisk,
  calculateStageDueDate,
} from '@mmp/shared';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { connectDB } from '../src/config/db.js';
import { Person } from '../src/modules/people/model.js';
import { CalendarPlan } from '../src/modules/calendar/plan.model.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { WorkItem } from '../src/modules/workItems/model.js';
import { Notification } from '../src/modules/notifications/model.js';
import { ActivityEvent } from '../src/modules/activity/model.js';
import { jobRoleFor } from './fixtures/jobRoles.js';
import { checkTarget, parseArgs, repairStepDeadlines } from '../scripts/repair-step-deadlines.js';

const EMAIL = /@ist-deadlines\.com$/;
const MONTH = '2034-04';
const DAY0 = '2034-03-28T04:00:00.000Z'; // 09:30 IST
const DAY2 = '2034-03-30T04:00:00.000Z'; // 2 days later

describe(`IST step deadlines (process TZ=${process.env.TZ || 'unset'})`, () => {
  const P = {};
  const T = {};
  const as = (k) => ({ Authorization: `Bearer ${T[k]}` });

  const cleanup = async () => {
    const ids = (await Person.find({ email: EMAIL }).select('_id').lean()).map((p) => p._id);
    const plans = (await CalendarPlan.find({ createdById: { $in: ids } }).select('_id').lean()).map((p) => p._id);
    const pieces = (await ContentPiece.find({ planId: { $in: plans } }).select('_id').lean()).map((p) => p._id);
    const steps = (await WorkItem.find({ contentPieceId: { $in: pieces } }).select('_id').lean()).map((s) => s._id);
    await ActivityEvent.deleteMany({
      $or: [
        { entityId: { $in: [...pieces, ...steps, ...pieces.map(String), ...steps.map(String)] } },
        { actorId: { $in: ids } },
      ],
    });
    await WorkItem.deleteMany({ calendarPlanId: { $in: plans } });
    await ContentPiece.deleteMany({ planId: { $in: plans } });
    await CalendarPlan.deleteMany({ _id: { $in: plans } });
    await Notification.deleteMany({ recipient: { $in: ids } });
    await Person.deleteMany({ email: EMAIL });
  };

  const seedPeople = async () => {
    const mk = async (k, role, prefs = []) => {
      P[k] = await Person.create({
        name: `IST ${k}`,
        email: `${k}@ist-deadlines.com`,
        role,
        status: 'active',
        workPreferences: prefs,
        jobRole: role === 'executive' ? jobRoleFor(prefs) : '',
      });
      T[k] = jwt.sign({ userId: String(P[k]._id), email: P[k].email, role }, env.JWT_SECRET, {
        expiresIn: '3650d',
      });
    };
    await mk('sm', 'sm_manager');
    await mk('lead', 'creative_lead');
    await mk('writer', 'executive', ['Script']);
    await mk('shooter', 'executive', ['Shoot']);
    await mk('editor', 'executive', ['Edit']);
  };

  beforeAll(async () => {
    await connectDB();
    await cleanup();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  afterAll(async () => {
    await cleanup();
  });

  it('shared helpers round-trip every day of a month and month/year boundaries', () => {
    // Every day of March 2034 (31 days)
    for (let day = 1; day <= 31; day++) {
      const key = `2034-03-${String(day).padStart(2, '0')}`;
      const stored = istDateKeyToDate(key);
      expect(stored.toISOString()).toBe(`${key}T00:00:00.000Z`);
      expect(dateToIstDateKey(stored)).toBe(key);
      // Legacy IST midnight storage (18:30 UTC previous day) also maps to the same IST key
      const legacy = new Date(Date.parse(`${key}T00:00:00.000Z`) - 330 * 60_000);
      expect(dateToIstDateKey(legacy)).toBe(key);
    }

    // Month/year boundaries & leap day
    for (const key of ['2032-02-28', '2032-02-29', '2032-03-01', '2033-12-31', '2034-01-01', '2034-04-01']) {
      expect(dateToIstDateKey(istDateKeyToDate(key))).toBe(key);
    }

    // calculateStageDueDate stays identical regardless of process TZ
    const posting = istDateKeyToDate('2034-04-02');
    expect(dateToIstDateKey(calculateStageDueDate(posting, 'reel_a', 'Script', true))).toBe('2034-03-25');
    expect(dateToIstDateKey(calculateStageDueDate(posting, 'reel_a', 'Shoot', true))).toBe('2034-03-28');
    expect(dateToIstDateKey(calculateStageDueDate(posting, 'reel_a', 'Edit', true))).toBe('2034-03-31');
    expect(dateToIstDateKey(calculateStageDueDate(posting, 'reel_a', 'Post', true))).toBe('2034-04-02');
  });

  for (const [label, approveAt] of [
    ['same day', DAY0],
    ['2 days later', DAY2],
  ]) {
    it(`grid date == step deadline == dueDate == My Work date (${label}) for manual and auto deadlines`, async () => {
      await cleanup();
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(DAY0));
      await seedPeople();

      const owners = {
        scriptOwnerId: String(P.writer._id),
        shootOwnerId: String(P.shooter._id),
        editOwnerId: String(P.editor._id),
        postingOwnerId: String(P.sm._id),
      };

      const res = await request(app)
        .post('/api/calendar-plans/grid/rows')
        .set(as('sm'))
        .send({
          calendar: 'sm',
          month: MONTH,
          rows: [
            {
              clientKey: 'auto',
              cells: { postingDate: '2034-04-02', topic: 'Auto early month', type: 'Reel', typeExact: true, brief: 'b', ...owners },
            },
            {
              clientKey: 'manual',
              cells: {
                postingDate: '2034-04-02',
                topic: 'Manual early month',
                type: 'Reel',
                typeExact: true,
                brief: 'b',
                ...owners,
                deadlines: { Script: '2034-03-29', Shoot: '2034-03-30', Edit: '2034-04-01' },
              },
            },
          ],
        });
      expect([200, 201]).toContain(res.status);
      const planId = res.body.data.plan._id;
      const rowIds = Object.fromEntries(res.body.data.results.map((r) => [r.clientKey, r.rowId]));

      const gridAtSave = await request(app)
        .get('/api/calendar-plans/grid')
        .query({ calendar: 'sm', month: MONTH })
        .set(as('sm'));
      await request(app).post(`/api/calendar-plans/${planId}/submit`).set(as('sm'));

      vi.setSystemTime(new Date(approveAt));
      await request(app).post(`/api/calendar-plans/${planId}/review`).set(as('lead')).send({ action: 'approve_all' });

      const gridAfter = await request(app)
        .get('/api/calendar-plans/grid')
        .query({ calendar: 'sm', month: MONTH })
        .set(as('sm'));

      const myWorkWriter = await request(app).get('/api/work/my-work').set(as('writer'));
      const myWorkShooter = await request(app).get('/api/work/my-work').set(as('shooter'));
      const myWorkEditor = await request(app).get('/api/work/my-work').set(as('editor'));
      expect(myWorkWriter.status).toBe(200);
      const extractItems = (res) => {
        const d = res.body?.data;
        if (Array.isArray(d)) return d;
        return [
          ...(d?.items || []),
          ...(d?.active || []),
          ...(d?.locked || []),
          ...(d?.awaitingReview || []),
          ...(d?.done || []),
        ];
      };
      const myItems = [
        ...extractItems(myWorkWriter),
        ...extractItems(myWorkShooter),
        ...extractItems(myWorkEditor),
      ];

      for (const key of ['auto', 'manual']) {
        const g0 = gridAtSave.body.data.rows.find((r) => r.rowId === rowIds[key]);
        const g2 = gridAfter.body.data.rows.find((r) => r.rowId === rowIds[key]);
        for (const st of ['Script', 'Shoot', 'Edit', 'Post']) {
          const expected = g0.stepDeadlines[st];
          expect(g2.stepDeadlines[st]).toBe(expected);
          const step = await WorkItem.findOne({ contentPieceId: rowIds[key], stageKey: st }).lean();
          expect(dateToIstDateKey(step.deadline)).toBe(expected);
          expect(dateToIstDateKey(step.dueDate)).toBe(expected);
          const inMyWork = myItems.find((item) => String(item._id) === String(step._id));
          if (inMyWork) {
            expect(dateToIstDateKey(inMyWork.deadline)).toBe(expected);
            expect(dateToIstDateKey(inMyWork.dueDate)).toBe(expected);
          }
        }
      }
    });
  }

  it('approved-row edit request, publish date shift, and Tracker deadline keep exact IST dates', async () => {
    await cleanup();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(DAY0));
    await seedPeople();

    const owners = {
      scriptOwnerId: String(P.writer._id),
      shootOwnerId: String(P.shooter._id),
      editOwnerId: String(P.editor._id),
      postingOwnerId: String(P.sm._id),
    };

    const res = await request(app)
      .post('/api/calendar-plans/grid/rows')
      .set(as('sm'))
      .send({
        calendar: 'sm',
        month: MONTH,
        rows: [
          {
            clientKey: 'r1',
            cells: {
              postingDate: '2034-04-10',
              topic: 'Edit & Shift',
              type: 'Reel',
              typeExact: true,
              brief: 'b',
              ...owners,
              deadlines: { Script: '2034-04-04', Shoot: '2034-04-06', Edit: '2034-04-08' },
            },
          },
        ],
      });
    const planId = res.body.data.plan._id;
    const rowId = res.body.data.results[0].rowId;
    await request(app).post(`/api/calendar-plans/${planId}/submit`).set(as('sm'));
    await request(app).post(`/api/calendar-plans/${planId}/review`).set(as('lead')).send({ action: 'approve_all' });

    // 1. Approved-row edit request with new deadlines (submitted via grid/rows)
    const reqEdit = await request(app)
      .post('/api/calendar-plans/grid/rows')
      .set(as('sm'))
      .send({
        calendar: 'sm',
        month: MONTH,
        reason: 'Need extra day for shoot',
        rows: [
          {
            clientKey: 'r1',
            rowId,
            cells: { deadlines: { Script: '2034-04-05', Shoot: '2034-04-07' } },
          },
        ],
      });
    expect(reqEdit.status).toBe(202);
    const version = (await ContentPiece.findById(rowId).lean()).pendingEdit.version;

    const approveEdit = await request(app)
      .post(`/api/calendar-plans/${planId}/rows/${rowId}/edit-request/decision`)
      .set(as('lead'))
      .send({ action: 'approve', requestVersion: version });
    expect(approveEdit.status).toBe(200);

    const scriptAfterEdit = await WorkItem.findOne({ contentPieceId: rowId, stageKey: 'Script' }).lean();
    const shootAfterEdit = await WorkItem.findOne({ contentPieceId: rowId, stageKey: 'Shoot' }).lean();
    expect(dateToIstDateKey(scriptAfterEdit.deadline)).toBe('2034-04-05');
    expect(dateToIstDateKey(scriptAfterEdit.dueDate)).toBe('2034-04-05');
    expect(dateToIstDateKey(shootAfterEdit.deadline)).toBe('2034-04-07');
    expect(dateToIstDateKey(shootAfterEdit.dueDate)).toBe('2034-04-07');

    // 2. Publish date shift (+3 days) moves unstarted steps; started steps unchanged
    await WorkItem.updateOne({ _id: scriptAfterEdit._id }, { $set: { status: 'In Progress' } });

    const reqResched = await request(app)
      .patch(`/api/content-pieces/${rowId}/reschedule`)
      .set(as('sm'))
      .send({ postingDate: '2034-04-13', shiftUnstartedStages: true, reason: 'Moved publish date' });
    expect(reqResched.status).toBe(202);
    const reschedVersion = reqResched.body.data.request.version;
    const approveResched = await request(app)
      .post(`/api/calendar-plans/${planId}/rows/${rowId}/edit-request/decision`)
      .set(as('lead'))
      .send({ action: 'approve', requestVersion: reschedVersion });
    expect(approveResched.status).toBe(200);

    const pieceAfterShift = await ContentPiece.findById(rowId).lean();
    expect(dateToIstDateKey(pieceAfterShift.postingDate)).toBe('2034-04-13');
    const scriptAfterShift = await WorkItem.findById(scriptAfterEdit._id).lean();
    const shootAfterShift = await WorkItem.findById(shootAfterEdit._id).lean();
    const editAfterShift = await WorkItem.findOne({ contentPieceId: rowId, stageKey: 'Edit' }).lean();
    // Started step (Script) unchanged
    expect(dateToIstDateKey(scriptAfterShift.deadline)).toBe('2034-04-05');
    // Unstarted steps shifted +3 days
    expect(dateToIstDateKey(shootAfterShift.deadline)).toBe('2034-04-10');
    expect(dateToIstDateKey(editAfterShift.deadline)).toBe('2034-04-11');

    // 3. Tracker deadline change (via approved request) -> exact date
    const reqDeadline = await request(app)
      .patch(`/api/content-pieces/${rowId}/deadline`)
      .set(as('sm'))
      .send({ stageKey: 'Edit', newDeadline: '2034-04-12', reason: 'Tracker deadline update' });
    expect(reqDeadline.status).toBe(202);
    const dlVersion = reqDeadline.body.data.request.version;
    const approveDl = await request(app)
      .post(`/api/calendar-plans/${planId}/rows/${rowId}/edit-request/decision`)
      .set(as('lead'))
      .send({ action: 'approve', requestVersion: dlVersion });
    expect(approveDl.status).toBe(200);

    const editAfterTracker = await WorkItem.findById(editAfterShift._id).lean();
    expect(dateToIstDateKey(editAfterTracker.deadline)).toBe('2034-04-12');
    expect(dateToIstDateKey(editAfterTracker.dueDate)).toBe('2034-04-12');
  });

  it('overdue and At Risk use the same IST calendar date across 00:30 IST and 23:30 IST', async () => {
    await cleanup();
    vi.useFakeTimers({ toFake: ['Date'] });
    await seedPeople();

    const step = new WorkItem({
      title: 'Due Today Step',
      stageKey: 'Shoot',
      stageOrder: 1,
      status: 'Not Started',
      deadline: istDateKeyToDate('2034-04-15'),
      ownerId: P.shooter._id,
    });

    // 00:30 IST on 2034-04-15 = 2034-04-14T19:00:00.000Z
    vi.setSystemTime(new Date('2034-04-14T19:00:00.000Z'));
    expect(isPastDueDay(step.deadline)).toBe(false);
    expect(step.isOverdue).toBe(false);
    expect(stepIsAtRisk({ deadline: step.deadline, status: step.status })).toBe(true);

    // 23:30 IST on 2034-04-15 = 2034-04-15T18:00:00.000Z
    vi.setSystemTime(new Date('2034-04-15T18:00:00.000Z'));
    expect(isPastDueDay(step.deadline)).toBe(false);
    expect(step.isOverdue).toBe(false);
    expect(stepIsAtRisk({ deadline: step.deadline, status: step.status })).toBe(true);

    // 00:01 IST on 2034-04-16 = 2034-04-15T18:31:00.000Z -> now past due
    vi.setSystemTime(new Date('2034-04-15T18:31:00.000Z'));
    expect(isPastDueDay(step.deadline)).toBe(true);
    expect(step.isOverdue).toBe(true);
    expect(stepIsAtRisk({ deadline: step.deadline, status: step.status })).toBe(false);
  });

  it('repair-step-deadlines: same safety as the other repair scripts (db name, remote, test DB, dry run by default)', () => {
    // Dry run unless --confirm; flags are explicit.
    expect(parseArgs(['--db-name=haca'])).toEqual({ confirm: false, dbName: 'haca', allowRemote: false, allowTestDb: false });
    expect(parseArgs(['--db-name=haca', '--confirm', '--allow-remote', '--allow-test-db'])).toEqual({ confirm: true, dbName: 'haca', allowRemote: true, allowTestDb: true });
    expect(() => parseArgs(['--force'])).toThrow(/Unknown option/);
    const local = 'mongodb://127.0.0.1:27017/haca';
    const atlas = 'mongodb+srv://user:secret@cluster0.example.mongodb.net/haca?retryWrites=true';
    const testDb = 'mongodb://127.0.0.1:27017/marketing_portal_test';
    // The database name is always required and must match, even for a dry run.
    expect(() => checkTarget({ uri: local, flags: parseArgs([]) })).toThrow(/--db-name/);
    expect(checkTarget({ uri: local, flags: parseArgs(['--db-name=haca']) })).toMatchObject({ dbName: 'haca', remote: false });
    // Remote hosts are refused unless --allow-remote (and the secret is never in the message).
    let err = null;
    try {
      checkTarget({ uri: atlas, flags: parseArgs(['--db-name=haca']) });
    } catch (e) {
      err = e;
    }
    expect(err?.message).toMatch(/remote database/);
    expect(err?.message).not.toMatch(/secret/);
    expect(checkTarget({ uri: atlas, flags: parseArgs(['--db-name=haca', '--allow-remote']) })).toMatchObject({ dbName: 'haca', remote: true });
    // The test database is refused unless --allow-test-db.
    expect(() => checkTarget({ uri: testDb, flags: parseArgs(['--db-name=marketing_portal_test']) })).toThrow(/test database/);
    expect(checkTarget({ uri: testDb, flags: parseArgs(['--db-name=marketing_portal_test', '--allow-test-db']) })).toMatchObject({ dbName: 'marketing_portal_test' });
  });

  it('repair-step-deadlines: refuses without explicit dbName, dry-run changes nothing, --confirm fixes only TZ-shifted unedited steps', async () => {
    await cleanup();
    await seedPeople();

    // Check explicit --db-name guard
    expect(() =>
      checkTarget({ uri: 'mongodb://127.0.0.1:27017/marketing_portal_test', flags: { confirm: false, dbName: null } })
    ).toThrow(/--db-name/);
    expect(() =>
      checkTarget({ uri: 'mongodb://127.0.0.1:27017/marketing_portal_test', flags: { confirm: false, dbName: 'wrong_db' } })
    ).toThrow(/does not match/);

    const plan = await CalendarPlan.create({
      code: 'PLAN-2034-04-999',
      title: 'Repair Test Plan',
      calendar: 'sm',
      month: '2034-04',
      periodStart: istDateKeyToDate('2034-04-01'),
      periodEnd: istDateKeyToDate('2034-04-30'),
      createdById: P.sm._id,
      status: 'approved',
    });

    const piece = await ContentPiece.create({
      planId: plan._id,
      postingDate: istDateKeyToDate('2034-04-20'),
      topic: 'Repair Post',
      contentType: 'Reel',
      pipeline: 'reel_a',
      rowStatus: 'approved',
      stagePlan: [
        { stageKey: 'Script', dueDate: istDateKeyToDate('2034-04-15'), ownerId: P.writer._id },
        { stageKey: 'Shoot', dueDate: istDateKeyToDate('2034-04-17'), ownerId: P.shooter._id },
        { stageKey: 'Edit', dueDate: istDateKeyToDate('2034-04-19'), ownerId: P.editor._id },
      ],
    });

    const deptId = new mongoose.Types.ObjectId();

    // Script: shifted by -1 day (2034-04-14) and NOT intentionally edited -> should be repaired
    const shiftedStep = await WorkItem.create({
      calendarPlanId: plan._id,
      contentPieceId: piece._id,
      departmentId: deptId,
      workType: 'Reel',
      title: 'Repair Post - Script',
      stageKey: 'Script',
      stageOrder: 1,
      deadline: istDateKeyToDate('2034-04-14'),
      dueDate: istDateKeyToDate('2034-04-14'),
      ownerId: P.writer._id,
    });

    // Shoot: shifted by -1 day (2034-04-16) BUT intentionally edited -> must NOT be touched
    const editedStep = await WorkItem.create({
      calendarPlanId: plan._id,
      contentPieceId: piece._id,
      departmentId: deptId,
      workType: 'Reel',
      title: 'Repair Post - Shoot',
      stageKey: 'Shoot',
      stageOrder: 2,
      deadline: istDateKeyToDate('2034-04-16'),
      dueDate: istDateKeyToDate('2034-04-16'),
      ownerId: P.shooter._id,
    });
    await ActivityEvent.create({
      entityType: 'work_item',
      entityId: editedStep._id,
      actorId: P.sm._id,
      action: 'work_item.deadline_changed',
      metadata: { stageKey: 'Shoot' },
    });

    // Edit: already matches planned date -> must NOT be touched
    const okStep = await WorkItem.create({
      calendarPlanId: plan._id,
      contentPieceId: piece._id,
      departmentId: deptId,
      workType: 'Reel',
      title: 'Repair Post - Edit',
      stageKey: 'Edit',
      stageOrder: 3,
      deadline: istDateKeyToDate('2034-04-19'),
      dueDate: istDateKeyToDate('2034-04-19'),
      ownerId: P.editor._id,
    });

    const noopLog = () => {};
    const dryRes = await repairStepDeadlines({ confirm: false, log: noopLog, table: noopLog });
    expect(dryRes.wouldFix).toBe(1);
    expect(dryRes.fixed).toBe(0);
    expect(dryRes.skippedEdited).toBe(1);
    expect(dateToIstDateKey((await WorkItem.findById(shiftedStep._id).lean()).deadline)).toBe('2034-04-14');

    const fixRes = await repairStepDeadlines({ confirm: true, log: noopLog, table: noopLog });
    expect(fixRes.fixed).toBe(1);
    expect(fixRes.skippedEdited).toBe(1);

    const fixedDoc = await WorkItem.findById(shiftedStep._id).lean();
    expect(dateToIstDateKey(fixedDoc.deadline)).toBe('2034-04-15');
    expect(dateToIstDateKey(fixedDoc.dueDate)).toBe('2034-04-15');
    // Intentionally edited step & matching step unchanged
    expect(dateToIstDateKey((await WorkItem.findById(editedStep._id).lean()).deadline)).toBe('2034-04-16');
    expect(dateToIstDateKey((await WorkItem.findById(okStep._id).lean()).deadline)).toBe('2034-04-19');
  });
});
