// One validator (@mmp/shared validatePlanRows) for the browser and the API: every rule of the guide's
// validation reference (shared fixture, also run by the web tests), the API wrapper giving the same
// result, IST "today" around midnight and on any server time zone, and a December plan made on 30 Nov.
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import {
  validatePlanRows,
  todayKey,
  dateKeyOf,
  periodKeysOf,
  monthPeriod,
  autoDeadlineKeys,
  rowPipeline,
  closeOwnerNames,
  earliestValidPostingKey,
  shorterWorkflowsFor,
  formatDayKey,
  addDaysKey,
} from '@mmp/shared';
import { CASES, CONTEXT, TODAY, pairsOf } from '../../../packages/shared/fixtures/plan-row-cases.js';
import { validatePlanAndRows } from '../src/modules/calendar/validation.js';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { Person } from '../src/modules/people/model.js';
import { CalendarPlan } from '../src/modules/calendar/plan.model.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';

describe('Shared plan-row validator: the guide’s validation reference', () => {
  for (const c of CASES) {
    it(c.name, async () => {
      const ctx = { ...CONTEXT, ...(c.ctx || {}) };
      const shared = validatePlanRows(c.rows, ctx);
      expect(pairsOf(shared.errors)).toEqual(pairsOf(c.errors.map(([field, code]) => ({ field, code }))));
      expect(pairsOf(shared.warnings)).toEqual(pairsOf(c.warnings.map(([field, code]) => ({ field, code }))));
      if (c.messageIncludes) expect(shared.warnings.map((w) => w.message).join(' ')).toContain(c.messageIncludes);
      // The API's wrapper gives exactly the same result for the same context.
      const api = await validatePlanAndRows({
        plan: { kind: ctx.kind || 'monthly', calendar: 'sm', periodStart: new Date('2026-12-01T00:00:00Z'), periodEnd: new Date('2026-12-31T23:59:59.999Z') },
        rows: c.rows,
        isSubmitting: Boolean(ctx.isSubmitting),
        batch: Boolean(ctx.batch),
        ruleContext: CONTEXT,
        now: new Date(CONTEXT.now),
      });
      expect(api).toEqual(shared);
    });
  }
});

describe('IST "today" and the off-by-one', () => {
  const zone = process.env.TZ;
  afterEach(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  });

  it('today changes at IST midnight, not the server’s', () => {
    expect(todayKey(new Date('2026-11-30T18:29:59Z'))).toBe('2026-11-30'); // 23:59:59 IST
    expect(todayKey(new Date('2026-11-30T18:30:00Z'))).toBe('2026-12-01'); // 00:00 IST
  });

  it('gives the same days on a UTC, IST or US server', () => {
    const out = [];
    for (const tz of ['UTC', 'Asia/Kolkata', 'America/Los_Angeles']) {
      process.env.TZ = tz;
      out.push([
        todayKey(new Date('2026-11-30T20:00:00Z')),
        dateKeyOf(new Date('2026-11-27T00:00:00Z')), // an Excel date cell
        dateKeyOf(new Date('2026-11-26T18:30:00Z')), // an older row saved at IST midnight
        JSON.stringify(periodKeysOf(...Object.values(monthPeriod('2026-12')))),
      ]);
    }
    expect(new Set(out.map((o) => JSON.stringify(o))).size).toBe(1);
    expect(out[0]).toEqual(['2026-12-01', '2026-11-27', '2026-11-27', JSON.stringify({ startKey: '2026-12-01', endKey: '2026-12-31' })]);
  });

  it('a December plan made on 30 Nov: its period is 1–31 Dec; a 30 Nov posting is outside it', () => {
    const { periodStart, periodEnd } = monthPeriod('2026-12');
    const ctx = { ...CONTEXT, today: '2026-11-30', period: periodKeysOf(periodStart, periodEnd) };
    const row = (postingDate) => ({ topic: `Row ${postingDate}`, type: 'Story', postingDate, postingOwnerId: Object.keys(CONTEXT.ownable.sm)[0], stagePlan: [] });
    const res = validatePlanRows([row('2026-12-01'), row('2026-12-31'), row('2026-11-30')], ctx);
    expect(res.warnings.filter((w) => w.code === 'MONTH_MISMATCH').map((w) => w.topic)).toEqual(['Row 2026-11-30']);
    // An older plan saved at IST midnight reads the same.
    expect(periodKeysOf(new Date('2026-11-30T18:30:00Z'), new Date('2026-12-30T18:30:00Z'))).toEqual({ startKey: '2026-12-01', endKey: '2026-12-31' });
  });

  it('messages print the day the user typed', () => {
    const res = validatePlanRows([{ topic: 'Past', type: 'Story', postingDate: new Date('2026-11-27T00:00:00Z'), stagePlan: [] }], { ...CONTEXT });
    expect(res.errors.find((e) => e.code === 'PAST_DATE').message).toBe('Posting date 27 Nov 2026 is in the past.');
  });
});

describe('Deadlines, quick-fix helpers and owner names', () => {
  const reelFull = rowPipeline('Reel', { needsScript: true, needsShoot: true });

  it('automatic deadlines use 2-3 day offsets before publish, or same day when < 2 days remain', () => {
    expect(autoDeadlineKeys('2026-12-20', reelFull, TODAY)).toEqual({ Script: '2026-12-12', Shoot: '2026-12-15', Edit: '2026-12-18', Post: '2026-12-20' });
    expect(autoDeadlineKeys('2026-12-04', reelFull, TODAY)).toEqual({ Script: '2026-11-30', Shoot: '2026-11-30', Edit: '2026-12-02', Post: '2026-12-04' });
    expect(autoDeadlineKeys('2026-12-01', reelFull, TODAY)).toEqual({ Script: '2026-12-01', Shoot: '2026-12-01', Edit: '2026-12-01', Post: '2026-12-01' });
    expect(autoDeadlineKeys('2026-11-30', reelFull, TODAY)).toEqual({ Script: '2026-11-30', Shoot: '2026-11-30', Edit: '2026-11-30', Post: '2026-11-30' });
    for (let d = 0; d < 12; d++) {
      const keys = Object.values(autoDeadlineKeys(addDaysKey(TODAY, d), reelFull, TODAY));
      expect(keys.every((k) => k >= TODAY)).toBe(true);
      expect([...keys].sort()).toEqual(keys); // in step order
    }
  });

  it('earliest valid date and shorter workflows', () => {
    expect(earliestValidPostingKey('Reel', { needsScript: true, needsShoot: true }, TODAY)).toBe('2026-12-03');
    expect(earliestValidPostingKey('Static Post', {}, TODAY)).toBe('2026-12-02');
    expect(shorterWorkflowsFor('Reel', { needsScript: true, needsShoot: true }, '2026-12-02', TODAY)).toEqual(['shoot_edit', 'edit_only']);
    expect(shorterWorkflowsFor('Reel', { needsScript: true, needsShoot: true }, '2026-12-01', TODAY)).toEqual(['edit_only']);
    expect(shorterWorkflowsFor('Static Post', {}, '2026-12-01', TODAY)).toEqual(['design_only']);
    // Every design type offers Design only (d0624ab), Story included.
    expect(shorterWorkflowsFor('Story', {}, '2026-12-01', TODAY)).toEqual(['design_only']);
    expect(formatDayKey('2026-12-04')).toBe('4 Dec 2026');
  });

  it('suggests up to 3 close active names for an unknown owner', () => {
    const people = [
      { _id: '1', name: 'Riya Krishnan' },
      { _id: '2', name: 'Riyas Mohammed' },
      { _id: '3', name: 'Vik Editor' },
      { _id: '4', name: 'Priya K' },
      { _id: '5', name: 'Riyaz Khan' },
    ];
    const names = closeOwnerNames('Riya K', people).map((p) => p.name);
    expect(names[0]).toBe('Riya Krishnan');
    expect(names.length).toBeLessThanOrEqual(3);
    expect(names).not.toContain('Vik Editor');
    expect(closeOwnerNames('Zzzz', people)).toEqual([]);
  });
});

describe('The grid through the API', () => {
  const EMAIL = /@shared-validator-test\.local$/;
  let sm;
  let token;
  const month = (() => {
    const d = new Date(`${todayKey()}T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + 1);
    return d.toISOString().slice(0, 7);
  })();
  const cleanup = async () => {
    const people = (await Person.find({ email: EMAIL }).select('_id').lean()).map((p) => p._id);
    const plans = (await CalendarPlan.find({ createdById: { $in: people } }).select('_id').lean()).map((p) => p._id);
    await ContentPiece.deleteMany({ planId: { $in: plans } });
    await CalendarPlan.deleteMany({ _id: { $in: plans } });
    await Person.deleteMany({ email: EMAIL });
  };
  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGODB_URI);
    await cleanup();
    sm = await Person.create({ name: 'SV SM', email: 'sm@shared-validator-test.local', role: 'sm_manager', status: 'active' });
    await Person.create({ name: 'SV Riya Krishnan', email: 'riya@shared-validator-test.local', role: 'executive', jobRole: 'Video Editor', status: 'active' });
    token = jwt.sign({ userId: String(sm._id), role: sm.role, email: sm.email }, env.JWT_SECRET, { expiresIn: '1h' });
  }, 60000);
  afterAll(cleanup, 60000);

  it('a past posting date gives one error, with the typed day; automatic deadlines are never past; close names are suggested', async () => {
    const past = addDaysKey(todayKey(), -3);
    const soon = addDaysKey(todayKey(), 2);
    const res = await request(app)
      .post('/api/calendar-plans/grid/rows')
      .set('Authorization', `Bearer ${token}`)
      .send({
        calendar: 'sm',
        month,
        dryRun: true,
        rows: [
          { clientKey: 'past', cells: { postingDate: past, topic: 'SV past', type: 'Static Post' } },
          { clientKey: 'soon', cells: { postingDate: soon, topic: 'SV soon reel', type: 'Reel' } },
          { clientKey: 'name', cells: { postingDate: addDaysKey(todayKey(), 20), topic: 'SV name', type: 'Reel', editOwner: 'SV Riya K' } },
        ],
      });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const [r1, r2, r3] = res.body.data.results;
    expect(r1.cellErrors).toEqual({ postingDate: [`Posting date ${formatDayKey(past)} is in the past.`] });
    expect(r2.status).toBe('valid'); // a full reel 2 days out: deadlines spread from today, a warning only
    expect(r2.warnings.map((w) => w.code)).toContain('TIGHT_SCHEDULE');
    expect(r3.cellErrors.editOwner[0]).toMatch(/Did you mean SV Riya Krishnan\?$/);
    expect(r3.hints.editOwner.map((p) => p.name)).toEqual(['SV Riya Krishnan']);
  });
});
