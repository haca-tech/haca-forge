// Phase DM: the leadership dashboard shows one calendar month (IST). An item's month is its plan's
// periodStart month (monthly, individual and project plans); a plan-less row uses its posting date;
// an undated plan-less row counts as the current month. Carried over: open, not skipped steps of
// approved rows from earlier months, and the Work list's ?carriedOver= returns exactly those.
// Service-level checks use a fixed clock (`now`); our own rows only (other files' rows are ignored).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { monthKeyInAppTz, nextMonthKey } from '@mmp/shared';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { CalendarPlan } from '../src/modules/calendar/plan.model.js';
import { WorkItem } from '../src/modules/workItems/model.js';
import { Person } from '../src/modules/people/model.js';
import { dashboardList, dashboardMe, dashboardV2, loadNow } from '../src/modules/reports/dashboardV2.service.js';
import { carriedOverStepIds, parseMonth } from '../src/modules/reports/monthScope.js';

const tokenFor = (u) => jwt.sign({ userId: String(u._id), role: u.role }, env.JWT_SECRET, { expiresIn: '1h' });
const salt = `dm-${Date.now()}-${Math.round(Math.random() * 1e6)}`;

// 31 Dec 23:59 IST, 1 Jan 00:00 IST, mid-January (11:30 IST).
const DEC_LAST_MINUTE = new Date('2026-12-31T18:29:00Z');
const JAN_FIRST_MINUTE = new Date('2026-12-31T18:30:00Z');
const MID_JAN = new Date('2027-01-15T06:00:00Z');

describe('Phase DM: monthly dashboard', () => {
  const P = {};
  const plans = {};
  const R = {}; // rows
  const ST = {}; // steps
  const planIds = [];
  const pieceIds = [];
  const stepIds = [];
  const ids = (list) => new Set(list.map(String));
  const rowIdsOf = (ctx) => ids(ctx.rows.map((r) => r.id));

  async function plan(name, { kind = 'monthly', periodStart, periodEnd }) {
    const doc = await CalendarPlan.create({
      code: `DM-${name}-${salt}`, title: `DM plan ${name} ${salt}`, calendar: 'sm', kind, status: 'Approved',
      periodStart: new Date(periodStart), periodEnd: new Date(periodEnd), createdById: P.sm._id, submittedAt: new Date('2026-11-20T06:00:00Z'),
    });
    plans[name] = doc;
    planIds.push(doc._id);
    return doc;
  }

  /** A row (plan-less rows are written raw, as old data is) and its steps. */
  async function row(name, { plan: planName = null, postingDate = null, rowStatus = 'approved', extra = {} }, steps) {
    const fields = {
      topic: `DM ${name} ${salt}`, contentType: 'Static Post', pipeline: 'design', calendar: 'sm', rowStatus, hasPostStage: false,
      postingDate: postingDate ? new Date(postingDate) : null, status: 'In Progress', stagesGenerated: true, ...extra,
    };
    let id;
    if (planName) id = (await ContentPiece.create({ ...fields, planId: plans[planName]._id }))._id;
    else id = (await ContentPiece.collection.insertOne({ ...fields, planId: null, createdAt: new Date(), updatedAt: new Date() })).insertedId;
    R[name] = id;
    pieceIds.push(id);
    let order = 1;
    for (const s of steps) {
      const doc = await WorkItem.create({
        title: `DM ${name} ${s.stage} ${salt}`, workType: 'Static Post', stageKey: s.stage, stageOrder: order, status: s.status || 'Not Started',
        isSkipped: Boolean(s.skipped), isLocked: false, reviewRequired: true, contentPieceId: id, calendar: 'sm',
        departmentId: new mongoose.Types.ObjectId(), ownerId: P.designer._id, deadline: new Date(s.due), dueDate: new Date(s.due), estimatedEffortHrs: 1,
      });
      ST[`${name}.${s.stage}`] = doc._id;
      stepIds.push(doc._id);
      order += 1;
    }
  }

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGODB_URI);
    for (const [k, role] of [['admin', 'admin'], ['viewer', 'viewer'], ['sm', 'sm_manager'], ['designer', 'executive']]) {
      P[k] = await Person.create({ name: `DM ${k} ${salt.slice(-6)}`, email: `${k}.${salt}@dm-month.test`, role, status: 'active', phone: '+919822222222' });
    }
    await plan('dec', { periodStart: '2026-12-01T00:00:00Z', periodEnd: '2026-12-31T23:59:59.999Z' });
    await plan('jan', { periodStart: '2027-01-01T00:00:00Z', periodEnd: '2027-01-31T23:59:59.999Z' });
    // Saved at local midnight (previous day 18:30Z): its IST month is January.
    await plan('indiv', { kind: 'individual', periodStart: '2026-12-31T18:30:00Z', periodEnd: '2027-01-10T00:00:00Z' });
    // A project spanning months belongs to the month it starts in.
    await plan('proj', { kind: 'project', periodStart: '2026-12-10T00:00:00Z', periodEnd: '2027-02-10T00:00:00Z' });

    await row('dec-open', { plan: 'dec', postingDate: '2026-12-20T00:00:00Z' }, [{ stage: 'Design', due: '2026-12-18T00:00:00Z' }, { stage: 'Caption', due: '2026-12-19T00:00:00Z', skipped: true }]);
    await row('dec-done', { plan: 'dec', postingDate: '2026-12-21T00:00:00Z' }, [{ stage: 'Design', due: '2026-12-18T00:00:00Z', status: 'Approved' }]);
    await row('dec-skipped', { plan: 'dec', postingDate: '2026-12-22T00:00:00Z' }, [{ stage: 'Design', due: '2026-12-18T00:00:00Z', skipped: true }]);
    // Waiting for plan approval (not approved): never carried over; a plan approval in December.
    await row('dec-submitted', { plan: 'dec', postingDate: '2026-12-23T00:00:00Z', rowStatus: 'submitted' }, [{ stage: 'Design', due: '2026-12-18T00:00:00Z' }]);
    await row('jan-open', { plan: 'jan', postingDate: '2027-01-20T00:00:00Z' }, [{ stage: 'Design', due: '2027-01-12T00:00:00Z' }]);
    await row('indiv-open', { plan: 'indiv', postingDate: '2027-01-05T00:00:00Z' }, [{ stage: 'Design', due: '2027-01-04T00:00:00Z' }]);
    // Posting in January, but the project started in December.
    await row('proj-open', { plan: 'proj', postingDate: '2027-01-25T00:00:00Z' }, [{ stage: 'Design', due: '2027-01-08T00:00:00Z' }]);
    await row('nopl-dec', { postingDate: '2026-12-05T00:00:00Z' }, [{ stage: 'Design', due: '2026-12-04T00:00:00Z' }]);
    // 31 Dec 23:00 IST is stored as 17:30Z: still December.
    await row('nopl-dec-late', { postingDate: '2026-12-31T17:30:00Z' }, [{ stage: 'Design', due: '2026-12-30T00:00:00Z' }]);
    await row('nopl-jan', { postingDate: '2027-01-07T00:00:00Z', extra: { pendingEdit: { status: 'pending', kind: 'edit', reason: 'DM plan-less edit', requestedById: P.sm._id, requestedAt: new Date('2027-01-02T06:00:00Z'), version: 1 } } }, [{ stage: 'Design', due: '2027-01-06T00:00:00Z' }]);
    await row('nopl-none', {}, [{ stage: 'Design', due: '2026-12-15T00:00:00Z' }]);
  }, 60000);

  afterAll(async () => {
    await WorkItem.deleteMany({ _id: { $in: stepIds } });
    await ContentPiece.deleteMany({ _id: { $in: pieceIds } });
    await CalendarPlan.deleteMany({ _id: { $in: planIds } });
    await Person.deleteMany({ _id: { $in: Object.values(P).map((p) => p._id) } });
  }, 60000);

  describe('the month', () => {
    it('defaults to the current IST month and switches at IST midnight on the 1st', async () => {
      expect(parseMonth({}, DEC_LAST_MINUTE)).toBe('2026-12');
      expect(parseMonth({}, JAN_FIRST_MINUTE)).toBe('2027-01');
      const dec = await dashboardV2({}, P.admin, { now: DEC_LAST_MINUTE });
      const jan = await dashboardV2({}, P.admin, { now: JAN_FIRST_MINUTE });
      expect([dec.month, dec.currentMonth]).toEqual(['2026-12', '2026-12']);
      expect([jan.month, jan.currentMonth]).toEqual(['2027-01', '2027-01']);
      const before = rowIdsOf(await loadNow('all', DEC_LAST_MINUTE, '2026-12'));
      const after = rowIdsOf(await loadNow('all', JAN_FIRST_MINUTE, '2027-01'));
      expect(before.has(String(R['dec-open']))).toBe(true);
      expect(after.has(String(R['dec-open']))).toBe(false);
      expect(after.has(String(R['jan-open']))).toBe(true);
    });

    it('a December-plan step is not counted in January; month=2026-12 returns December', async () => {
      const jan = await dashboardList({ key: 'overdue_now' }, { now: MID_JAN });
      expect(jan.month).toBe('2027-01');
      const janSteps = ids(jan.items.map((i) => i.stepId));
      expect(janSteps.has(String(ST['dec-open.Design']))).toBe(false);
      expect(janSteps.has(String(ST['jan-open.Design']))).toBe(true);
      const dec = await dashboardList({ key: 'overdue_now', month: '2026-12' }, { now: MID_JAN });
      const decSteps = ids(dec.items.map((i) => i.stepId));
      expect(decSteps.has(String(ST['dec-open.Design']))).toBe(true);
      expect(decSteps.has(String(ST['jan-open.Design']))).toBe(false);
      // The cards follow the same rows: December's overdue figure covers December only.
      const card = await dashboardV2({ month: '2026-12' }, P.admin, { now: MID_JAN });
      expect(card.month).toBe('2026-12');
      expect(card.rightNow.overdueNow.count).toBe(dec.total);
    });

    it('individual and project plans use their periodStart month; plan-less rows their posting date', async () => {
      const dec = rowIdsOf(await loadNow('all', MID_JAN, '2026-12'));
      const jan = rowIdsOf(await loadNow('all', MID_JAN, '2027-01'));
      const want = (set) => ['dec-open', 'indiv-open', 'proj-open', 'jan-open', 'nopl-dec', 'nopl-dec-late', 'nopl-jan', 'nopl-none'].filter((n) => set.has(String(R[n])));
      // An undated plan-less row counts as the current month (January here).
      expect(want(dec).sort()).toEqual(['dec-open', 'nopl-dec', 'nopl-dec-late', 'proj-open']);
      expect(want(jan).sort()).toEqual(['indiv-open', 'jan-open', 'nopl-jan', 'nopl-none']);
    });

    it('bad or far-future months → 400; next month is allowed; the step-limit line is the same every month', async () => {
      for (const month of ['2026-13', '2026-1', 'nope', '2026-12-01']) await expect(dashboardV2({ month }, P.admin, { now: MID_JAN })).rejects.toMatchObject({ statusCode: 400 });
      await expect(dashboardV2({ month: '2027-03' }, P.admin, { now: MID_JAN })).rejects.toMatchObject({ statusCode: 400 });
      const months = await Promise.all(['2026-12', '2027-01', '2027-02'].map((month) => dashboardV2({ month }, P.admin, { now: MID_JAN })));
      expect(new Set(months.map((m) => m.atLimit)).size).toBe(1);
      expect(months[2].month).toBe('2027-02');
    });
  });

  describe('carried over', () => {
    it('counts only open, non-skipped steps of approved rows from earlier months; only for the current month', async () => {
      const carried = ids(await carriedOverStepIds('2027-01'));
      const has = (k) => carried.has(String(ST[k]));
      for (const k of ['dec-open.Design', 'proj-open.Design', 'nopl-dec.Design', 'nopl-dec-late.Design']) expect(has(k), k).toBe(true);
      for (const k of ['dec-open.Caption', 'dec-done.Design', 'dec-skipped.Design', 'dec-submitted.Design', 'jan-open.Design', 'indiv-open.Design', 'nopl-jan.Design', 'nopl-none.Design']) expect(has(k), k).toBe(false);
      const jan = await dashboardV2({}, P.admin, { now: MID_JAN });
      expect(jan.carriedOver.count).toBe(carried.size);
      expect((await dashboardV2({ month: '2026-12' }, P.admin, { now: MID_JAN })).carriedOver).toBeNull();
      // December: nothing earlier of ours.
      const dec = ids(await carriedOverStepIds('2026-12'));
      expect(stepIds.filter((s) => dec.has(String(s)))).toEqual([]);
    });

    it('the Work list ?carriedOver= returns exactly those steps (and 400 for a bad month)', async () => {
      const month = monthKeyInAppTz(new Date());
      const expected = ids(await carriedOverStepIds(month));
      const res = await request(app).get(`/api/work?carriedOver=${month}&allWork=true`).set('Authorization', `Bearer ${tokenFor(P.admin)}`);
      expect(res.status).toBe(200);
      expect(ids(res.body.data.map((s) => s._id))).toEqual(expected);
      const paged = await request(app).get(`/api/work?carriedOver=${month}&allWork=true&page=1&limit=200`).set('Authorization', `Bearer ${tokenFor(P.admin)}`);
      expect(paged.body.meta.total).toBe(expected.size);
      const jan = await request(app).get('/api/work?carriedOver=2027-01&allWork=true').set('Authorization', `Bearer ${tokenFor(P.admin)}`);
      expect(ids(jan.body.data.map((s) => s._id))).toEqual(ids(await carriedOverStepIds('2027-01')));
      expect((await request(app).get('/api/work?carriedOver=nope&allWork=true').set('Authorization', `Bearer ${tokenFor(P.admin)}`)).status).toBe(400);
    });
  });

  describe('roles and My Work', () => {
    it('read-only roles: the same month scoping (plan approvals by plan month, plan-less requests always), redaction intact', async () => {
      const att = async (month) => (await dashboardV2({ month }, P.viewer, { now: MID_JAN })).attention.items;
      const dec = await att('2026-12');
      const jan = await att('2027-01');
      const planItem = (items) => items.find((i) => i.kind === 'plan_approval' && i.planId === String(plans.dec._id));
      expect(planItem(dec)).toBeTruthy();
      expect(planItem(jan)).toBeUndefined();
      const planless = (items) => items.find((i) => i.kind === 'edit_request' && i.workId === String(R['nopl-jan']));
      expect(planless(dec)).toBeTruthy();
      expect(planless(jan)).toBeTruthy();
      expect([...dec, ...jan].every((i) => i.readOnly)).toBe(true);
      // Over HTTP: same fields, no contact details.
      const res = await request(app).get('/api/dashboard/v2?month=2026-12').set('Authorization', `Bearer ${tokenFor(P.viewer)}`);
      expect(res.status).toBe(200);
      expect(res.body.data.month).toBe('2026-12');
      expect(JSON.stringify(res.body)).not.toMatch(/@dm-month\.test|\+9198/);
    });

    it('HTTP: default month is the current IST month; next month 200, later 400', async () => {
      const current = monthKeyInAppTz(new Date());
      const get = (url) => request(app).get(url).set('Authorization', `Bearer ${tokenFor(P.admin)}`);
      const res = await get('/api/dashboard/v2');
      expect(res.status).toBe(200);
      expect([res.body.data.month, res.body.data.currentMonth]).toEqual([current, current]);
      expect(typeof res.body.data.carriedOver.count).toBe('number');
      expect(typeof res.body.data.planned).toBe('number');
      expect((await get(`/api/dashboard/v2?month=${nextMonthKey(current)}&calendar=sm`)).status).toBe(200);
      expect((await get(`/api/dashboard/v2?month=${nextMonthKey(nextMonthKey(current))}`)).status).toBe(400);
      expect((await get('/api/dashboard/v2/list?key=overdue_now&month=bad')).status).toBe(400);
    });

    it('My Work is unchanged: it still lists December steps in January', async () => {
      const me = await dashboardMe({}, P.designer, { now: MID_JAN });
      const mine = ids(me.toDoNext.items.map((i) => i.stepId));
      expect(mine.has(String(ST['dec-open.Design']))).toBe(true);
      expect(mine.has(String(ST['jan-open.Design']))).toBe(true);
    });
  });

  it('planned rows of a month (the empty-month message)', async () => {
    const at = (month) => dashboardV2({ month }, P.admin, { now: MID_JAN });
    const [dec, feb] = await Promise.all([at('2026-12'), at('2027-02')]);
    expect(dec.planned).toBeGreaterThanOrEqual(5);
    expect(typeof feb.planned).toBe('number');
  });
});
