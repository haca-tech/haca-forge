// Reports engine API (R1): GET /api/reports/v2 and /api/reports/v2/works/:id on the seeded scenario
// (test/helpers/reportScenario.js). Exact figures come from the scenario's own rows (service level,
// so rows other test files leave behind cannot change them); every filter combination is checked
// for the invariants over HTTP. Access per role, delay-reason privacy, no contact details,
// pagination, bad parameters. Part of the date run (TZ=UTC, TZ=Asia/Kolkata, CLOCK_SHIFT_DAYS=60).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { CALENDAR_KEYS, REPORT_STATUS_BUCKETS, periodRange, summarize, workTimeline } from '@mmp/shared';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { WorkItem } from '../src/modules/workItems/model.js';
import { loadEngineInput } from '../src/modules/reports/v2.service.js';
import { upstreamOf } from '../src/modules/workItems/delayReason.js';
import { seedReportScenario, D, key } from './helpers/reportScenario.js';

const tokenFor = (u) => jwt.sign({ userId: String(u._id), role: u.role }, env.JWT_SECRET, { expiresIn: '1h' });

describe(`Reports engine API (TZ=${process.env.TZ || 'unset'})`, () => {
  let S;
  const get = (who, url) => request(app).get(url).set('Authorization', `Bearer ${tokenFor(S.P[who])}`);
  const id = (name) => String(S.rows[name]._id);
  const ourIds = () => new Set(Object.values(S.rows).map((r) => String(r._id)));

  /** The engine on the scenario's own rows only (service level). */
  async function scenarioReport(type, { calendar = 'all', person = 'all', access = { mode: 'full' } } = {}) {
    const pieces = await ContentPiece.find({ _id: { $in: Object.values(S.rows).map((r) => r._id) } }).lean();
    const input = await loadEngineInput(pieces, { access });
    return { input, result: summarize(input.rows, input.steps, { period: periodRange(type, key(D)), calendar, person }, input.plans) };
  }
  const bucketOfRow = (works, name) => works.find((w) => w.id === id(name))?.bucket;

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGODB_URI);
    S = await seedReportScenario('rptv2');
  }, 60000);
  afterAll(async () => S && S.cleanup(), 60000);

  describe('figures on the scenario (service level)', () => {
    it('month of D, every calendar: planned, approved, completed, on time, late, pending and its buckets', async () => {
      const { result } = await scenarioReport('month');
      expect(result.summary).toMatchObject({ planned: 10, approved: 9, awaitingPlanApproval: 1, completed: 4, onTime: 3, late: 1, pending: 5, stuck: 3 });
      expect(result.summary.pendingBreakdown).toEqual({ overdue: 2, waitingApproval: 1, inProgress: 1, notStarted: 1 });
      expect(result.summary.lateOverdueNow).toEqual({ completedLate: 1, overdueWorks: 2, overdueSteps: 2, stepsHandedInLate: 4 });
      const w = result.works;
      expect(bucketOfRow(w, 'R1-late-writer')).toBe('completed_late');
      expect(bucketOfRow(w, 'R2-approval-wait')).toBe('completed_on_time');
      expect(bucketOfRow(w, 'R3-blocked')).toBe('overdue');
      expect(bucketOfRow(w, 'R4-print-poster')).toBe('completed_on_time');
      expect(bucketOfRow(w, 'R5-skipped-script')).toBe('in_progress');
      expect(bucketOfRow(w, 'R6-waiting')).toBe('waiting_approval');
      expect(bucketOfRow(w, 'R7-draft')).toBeUndefined();
      expect(bucketOfRow(w, 'R8-submitted')).toBe('awaiting_plan_approval');
      expect(bucketOfRow(w, 'R9-not-started')).toBe('not_started');
      expect(bucketOfRow(w, 'R10-other-content')).toBe('completed_on_time');
      expect(bucketOfRow(w, 'R11-late-plan')).toBe('overdue');
    });

    it('works: where each is stuck, who, and the root cause', async () => {
      const { result } = await scenarioReport('week');
      const w = (name) => result.works.find((x) => x.id === id(name));
      expect(w('R1-late-writer')).toMatchObject({ daysLate: 1, stuck: false, current: null });
      expect(w('R1-late-writer').rootCause).toBe(`Script approved 3 days late (${S.P.writer.name}): Technical issue`);
      expect(w('R2-approval-wait').rootCause).toBe(`Design approved 2 days late, waiting for approval (${S.P.lead.name})`);
      expect(w('R3-blocked')).toMatchObject({ stuck: true, daysOverdue: 2, current: { stageKey: 'Shoot', state: 'blocked', days: 3, ownerName: S.P.video.name, reason: 'Waiting for data' } });
      expect(w('R6-waiting')).toMatchObject({ stuck: true, current: { stageKey: 'Design', state: 'waiting_approval', days: 3, ownerName: S.P.designer.name } });
      expect(w('R6-waiting').current.approverIds).toContain(String(S.P.lead2._id));
      expect(w('R6-waiting').current.approverNames).toContain(S.P.lead2.name);
      expect(w('R11-late-plan')).toMatchObject({ stuck: true, current: { stageKey: 'Script', state: 'in_progress_overdue', days: 4 } });
      expect(w('R11-late-plan').rootCause).toBe("Plan approved 2 days after the first step's deadline");
      expect(w('R5-skipped-script')).toMatchObject({ stuck: false, current: null, rootCause: null });
    });

    it('delay reasons: by category, waiting for approval, caused by an earlier step, no reason given', async () => {
      const { result } = await scenarioReport('year');
      const n = (c) => result.delayReasons.byCategory.find((x) => x.category === c)?.count;
      expect(n('Technical issue')).toBe(1); // R1 Script
      expect(n('Caused by earlier step')).toBe(4); // R1 Shoot, Edit, Post; R11 Script (late plan approval)
      expect(n('Waiting for approval')).toBe(1); // R2 Design
      expect(n('No reason given')).toBe(1); // R3 Shoot, overdue with no reason yet
      expect(n('Delayed by previous step')).toBe(0); // the cause is counted, not the category chosen
      expect(result.delayReasons.total).toBe(7);
    });

    it('by calendar: SM and Ads, and each calendar alone', async () => {
      const { result } = await scenarioReport('month');
      const cal = (c) => result.byCalendar.find((x) => x.calendar === c);
      expect(cal('sm')).toMatchObject({ planned: 6, approved: 5, completed: 3, onTime: 2, late: 1, pending: 2 });
      expect(cal('ads')).toMatchObject({ planned: 4, approved: 4, completed: 1, onTime: 1, late: 0, pending: 3 });
      const ads = (await scenarioReport('month', { calendar: 'ads' })).result;
      expect(ads.byCalendar).toHaveLength(1);
      expect(ads.summary).toMatchObject({ planned: 4, completed: 1, pending: 3 });
    });

    it('one person (the writer): works where they own a step; step figures are only theirs', async () => {
      const { result } = await scenarioReport('month', { person: String(S.P.writer._id) });
      expect(result.works.map((w) => w.id).sort()).toEqual([id('R1-late-writer'), id('R10-other-content'), id('R11-late-plan')].sort());
      expect(result.summary).toMatchObject({ planned: 3, approved: 3, completed: 2, onTime: 1, late: 1, pending: 1 });
      expect(result.summary.lateOverdueNow).toMatchObject({ overdueSteps: 1, stepsHandedInLate: 1 });
      const n = (c) => result.delayReasons.byCategory.find((x) => x.category === c)?.count;
      expect([n('Technical issue'), n('Caused by earlier step'), result.delayReasons.total]).toEqual([1, 1, 2]);
    });

    it('the engine upstream equals the delay-reason feature (upstreamOf) for every step', async () => {
      const { input } = await scenarioReport('month');
      for (const name of ['R1-late-writer', 'R2-approval-wait', 'R3-blocked', 'R11-late-plan']) {
        const detail = workTimeline(input.rows.find((r) => r.id === id(name)), input.steps.filter((s) => s.rowId === id(name)));
        for (const st of detail.steps.filter((s) => !s.isSkipped)) {
          const doc = await WorkItem.findById(st.id).lean();
          expect(st.upstream, `${name} ${st.stageKey}`).toEqual(await upstreamOf(doc));
        }
      }
    });

    it('week, month and year of D hold the same works (all publish on D)', async () => {
      const [w, m, y] = await Promise.all(['week', 'month', 'year'].map((t) => scenarioReport(t)));
      expect(w.result.summary).toEqual(m.result.summary);
      expect(m.result.summary).toEqual(y.result.summary);
      expect(w.result.trend).toHaveLength(7);
      expect(y.result.trend).toHaveLength(12);
    });
  });

  describe('every filter combination over HTTP: the invariants hold', () => {
    const check = (d, label) => {
      const s = d.summary;
      expect(s.approved, label).toBeLessThanOrEqual(s.planned);
      expect(s.completed + s.pending, label).toBe(s.approved);
      expect(s.onTime + s.late, label).toBe(s.completed);
      expect(d.statusBreakdown.reduce((a, b) => a + b.count, 0), label).toBe(s.planned);
      expect(d.statusBreakdown.map((b) => b.bucket)).toEqual([...REPORT_STATUS_BUCKETS]);
      for (const f of ['planned', 'approved', 'completed', 'onTime', 'late', 'pending']) {
        expect(d.byCalendar.reduce((a, c) => a + c[f], 0), `${label} byCalendar ${f}`).toBe(s[f]);
        if (f === 'planned' || f === 'completed' || f === 'onTime') expect(d.trend.reduce((a, t) => a + t[f], 0), `${label} trend ${f}`).toBe(s[f]);
      }
      expect(d.works.total, label).toBe(s.planned);
    };
    for (const type of ['week', 'month', 'year']) {
      it(`${type}: every calendar and each one, everyone and one person`, async () => {
        const persons = ['all', String(S.P.writer._id), String(S.P.designer._id)];
        for (const calendar of ['all', ...CALENDAR_KEYS]) {
          for (const person of persons) {
            const res = await get('admin', `/api/reports/v2?period=${type}&date=${key(D)}&calendar=${calendar}&person=${person}&limit=200`);
            expect(res.status, `${type}/${calendar}/${person}`).toBe(200);
            check(res.body.data, `${type}/${calendar}/${person}`);
            if (calendar === 'all' && person === 'all') {
              // Our rows are all in there (drafts never are).
              const ids = new Set(res.body.data.works.items.map((w) => w.id));
              for (const rid of ourIds()) if (rid !== id('R7-draft')) expect(ids.has(rid), `${type} has ${rid}`).toBe(true);
              expect(ids.has(id('R7-draft'))).toBe(false);
            }
          }
        }
      }, 60000);
    }
    it('the designer alone: exactly their works', async () => {
      const res = await get('admin', `/api/reports/v2?period=month&date=${key(D)}&person=${S.P.designer._id}&limit=200`);
      expect(res.body.data.works.items.map((w) => w.id).sort()).toEqual(
        [id('R2-approval-wait'), id('R4-print-poster'), id('R6-waiting'), id('R9-not-started')].sort()
      );
      expect(res.body.data.filters).toMatchObject({ period: 'month', date: key(D), calendar: 'all', person: String(S.P.designer._id), personName: S.P.designer.name });
    });
  });

  describe('access', () => {
    const url = () => `/api/reports/v2?period=month&date=${key(D)}`;
    for (const who of ['admin', 'viewer', 'sm', 'lead', 'lead2']) {
      it(`${who} (report.view): any calendar and any person`, async () => {
        expect((await get(who, url())).status).toBe(200);
        expect((await get(who, `${url()}&calendar=ads&person=${S.P.video._id}`)).status).toBe(200);
        expect((await get(who, `/api/reports/v2/works/${id('R3-blocked')}`)).status).toBe(200);
      });
    }
    it('executive: only person=self; everyone, another person or no person → 404', async () => {
      const self = await get('writer', `${url()}&person=${S.P.writer._id}`);
      expect(self.status).toBe(200);
      expect(self.body.data.works.items.map((w) => w.id).sort()).toEqual([id('R1-late-writer'), id('R10-other-content'), id('R11-late-plan')].sort());
      expect((await get('writer', url())).status).toBe(404);
      expect((await get('writer', `${url()}&person=all`)).status).toBe(404);
      expect((await get('writer', `${url()}&person=${S.P.video._id}`)).status).toBe(404);
    });
    it('executive: the detail of a work where they own a step; any other work → 404', async () => {
      expect((await get('writer', `/api/reports/v2/works/${id('R1-late-writer')}`)).status).toBe(200);
      expect((await get('writer', `/api/reports/v2/works/${id('R3-blocked')}`)).status).toBe(404);
      expect((await get('writer', `/api/reports/v2/works/${new mongoose.Types.ObjectId()}`)).status).toBe(404);
      expect((await get('admin', `/api/reports/v2/works/${new mongoose.Types.ObjectId()}`)).status).toBe(404);
      expect((await get('admin', '/api/reports/v2/works/not-an-id')).status).toBe(404);
    });
    it('signed out → 401', async () => {
      expect((await request(app).get(url())).status).toBe(401);
    });
  });

  describe('privacy', () => {
    it('delay reasons: report.view roles see every step; an executive sees only their own', async () => {
      const lead = (await get('lead', `/api/reports/v2/works/${id('R1-late-writer')}`)).body.data;
      const byStage = (d) => Object.fromEntries(d.steps.map((s) => [s.stageKey, s]));
      expect(byStage(lead).Script.delayReason).toMatchObject({ category: 'Technical issue' });
      expect(byStage(lead).Shoot.delayReason).toMatchObject({ category: 'Delayed by previous step' });
      const mine = (await get('writer', `/api/reports/v2/works/${id('R1-late-writer')}`)).body.data;
      expect(byStage(mine).Script.delayReason).toMatchObject({ category: 'Technical issue' });
      expect(byStage(mine).Shoot.delayReason).toBeNull();
      expect(byStage(mine).Edit.delayReason).toBeNull();
      expect(byStage(mine).Post.delayReason).toBeNull();
      expect(JSON.stringify(mine)).not.toContain('Reason note for Shoot');
      // The video maker sees their own Shoot reason, never the writer's.
      const video = (await get('video', `/api/reports/v2/works/${id('R1-late-writer')}`)).body.data;
      expect(byStage(video).Shoot.delayReason).toMatchObject({ category: 'Delayed by previous step' });
      expect(byStage(video).Script.delayReason).toBeNull();
      expect(video.rootCause.delayReason).toBeNull();
      expect(video.rootCause.text).toBe(`Script approved 3 days late (${S.P.writer.name})`);
    });
    it('an executive\'s own report never carries other people\'s reasons (works table, delay summary)', async () => {
      const res = await get('video', `/api/reports/v2?period=month&date=${key(D)}&person=${S.P.video._id}&limit=200`);
      expect(res.status).toBe(200);
      const data = res.body.data;
      // The category names are always listed (count 0 here); no work carries the writer's reason.
      expect(data.delayReasons.byCategory.find((c) => c.category === 'Technical issue').count).toBe(0);
      for (const w of data.works.items) expect(String(w.rootCause || '')).not.toContain('Technical issue');
      expect(data.works.items.find((w) => w.id === id('R1-late-writer')).rootCause).toBe(`Script approved 3 days late (${S.P.writer.name})`);
      expect(JSON.stringify(data)).not.toContain('Reason note for Script');
    });
    it('names only: no email or phone anywhere (Viewer, Admin, Executive)', async () => {
      for (const [who, path] of [
        ['viewer', `/api/reports/v2?period=month&date=${key(D)}&limit=200`],
        ['viewer', `/api/reports/v2/works/${id('R6-waiting')}`],
        ['admin', `/api/reports/v2/works/${id('R1-late-writer')}`],
        ['writer', `/api/reports/v2?period=month&date=${key(D)}&person=${S.P.writer._id}`],
      ]) {
        const text = JSON.stringify((await get(who, path)).body);
        expect(text, `${who} ${path}`).not.toMatch(/@rpt-scenario\.test|\+919800000000|"email"|"phone"/);
      }
    });
  });

  describe('detail', () => {
    it('full timeline: owner, dates, approval wait with approver, days late, delay reason, causedBy, blocker, stuckAt, rootCause', async () => {
      const d = (await get('admin', `/api/reports/v2/works/${id('R1-late-writer')}`)).body.data;
      const s = Object.fromEntries(d.steps.map((x) => [x.stageKey, x]));
      expect(s.Script).toMatchObject({ ownerName: S.P.writer.name, due: key(D - 8), submitted: key(D - 5), approved: key(D - 5), daysLate: 3, approvalWait: { days: 0, approverName: S.P.lead.name, waiting: false } });
      expect(s.Shoot).toMatchObject({ unlocked: key(D - 5), daysLate: 3, upstream: { stageKey: 'Script', ownerName: S.P.writer.name, daysLate: 3 }, causedBy: `Caused by Script approved 3 days late (${S.P.writer.name}): Technical issue` });
      expect(s.Post).toMatchObject({ posted: key(D + 1), daysLate: 1, approvalWait: null });
      expect(d.rootCause).toMatchObject({ kind: 'late_step', stageKey: 'Script', days: 3 });
      expect(d.work).toMatchObject({ bucket: 'completed_late', daysLate: 1 });
      expect(d.stuckAt).toBeNull();
      expect(d.plan.approvedAt).toBeTruthy();

      const b = (await get('admin', `/api/reports/v2/works/${id('R3-blocked')}`)).body.data;
      const shoot = b.steps.find((x) => x.stageKey === 'Shoot');
      expect(shoot).toMatchObject({ daysOverdue: 2, blocker: { reason: 'Waiting for data', since: key(-3) } });
      expect(b.stuckAt).toMatchObject({ state: 'blocked', stageKey: 'Shoot', days: 3 });

      const w = (await get('admin', `/api/reports/v2/works/${id('R6-waiting')}`)).body.data;
      const design = w.steps.find((x) => x.stageKey === 'Design');
      expect(design.approvalWait).toMatchObject({ days: 3, waiting: true });
      expect(design.approvalWait.approverNames).toContain(S.P.lead2.name);

      const sk = (await get('admin', `/api/reports/v2/works/${id('R5-skipped-script')}`)).body.data;
      expect(sk.steps.find((x) => x.stageKey === 'Script')).toMatchObject({ isSkipped: true, daysLate: 0, daysOverdue: 0, upstream: null });
    });
  });

  describe('pagination and parameters', () => {
    it('works are paged (default 50); the summary covers every work', async () => {
      const base = `/api/reports/v2?period=month&date=${key(D)}&person=${S.P.designer._id}`;
      const all = (await get('admin', base)).body.data;
      expect(all.works).toMatchObject({ total: 4, page: 1, limit: 50 });
      const p1 = (await get('admin', `${base}&limit=3&page=1`)).body.data;
      const p2 = (await get('admin', `${base}&limit=3&page=2`)).body.data;
      expect(p1.works.items).toHaveLength(3);
      expect(p2.works.items).toHaveLength(1);
      expect(p2.works).toMatchObject({ total: 4, page: 2, limit: 3 });
      expect(p2.summary).toEqual(all.summary);
      expect([...p1.works.items, ...p2.works.items].map((w) => w.id)).toEqual(all.works.items.map((w) => w.id));
      expect((await get('admin', `${base}&limit=3&page=9`)).body.data.works.items).toEqual([]);
    });
    it('defaults: this month (IST), every calendar, everyone', async () => {
      const res = await get('admin', '/api/reports/v2');
      expect(res.status).toBe(200);
      expect(res.body.data.filters).toMatchObject({ period: 'month', date: key(0), calendar: 'all', person: 'all' });
      expect(res.body.data.period.start).toBe(`${key(0).slice(0, 7)}-01`);
    });
    for (const [q, field] of [
      ['period=day', 'period'],
      ['date=2026-02-30', 'date'],
      ['date=05-12-2026', 'date'],
      ['calendar=xyz', 'calendar'],
      ['person=abc', 'person'],
      ['page=0', 'page'],
      ['page=-1', 'page'],
      ['limit=0', 'limit'],
      ['limit=500', 'limit'],
      ['limit=2.5', 'limit'],
    ]) {
      it(`${q} → 400 (${field})`, async () => {
        const res = await get('admin', `/api/reports/v2?${q}`);
        expect(res.status).toBe(400);
        expect(res.body.error).toMatchObject({ code: 'INVALID_PARAMS', details: { field } });
      });
    }
    it('an executive with a bad parameter for their own report → 400', async () => {
      expect((await get('writer', `/api/reports/v2?person=${S.P.writer._id}&period=day`)).status).toBe(400);
    });
  });
});
