// Reports engine (R1), Step 1.2: the old calculations and the new engine on the same seeded data
// (test/helpers/reportScenario.js), with every difference pinned and explained. The old code is
// not changed; these tests only read it. R6 removed the live reports (live.service.js) and the
// Performance tab (team/service.js), so their comparisons went with them. Run with REPORT_COMPARE_LOG=1 to print the table.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { dashboardKpiCounts, periodRange, summarize } from '@mmp/shared';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { loadEngineInput } from '../src/modules/reports/v2.service.js';
import { getProfileKpis } from '../src/modules/team/profileKpis.js';
import { getPersonBaseProfile } from '../src/modules/team/service.js';
import { getDashboardOverview } from '../src/modules/reports/dashboard.service.js';
import { listContentPieces } from '../src/modules/calendar/contentPiece.service.js';
import { seedReportScenario, D, key } from './helpers/reportScenario.js';

describe('Old calculations vs the reports engine (same scenario)', () => {
  let S;
  let engine;
  let mine;
  const ours = () => new Set(Object.values(S.rows).map((r) => String(r._id)));
  const month = () => key(D).slice(0, 7);
  const table = [];
  const note = (figure, oldValue, newValue, why) => table.push({ figure, old: oldValue, new: newValue, why });

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGODB_URI);
    S = await seedReportScenario('rptcmp');
    const pieces = await ContentPiece.find({ _id: { $in: Object.values(S.rows).map((r) => r._id) } }).lean();
    const input = await loadEngineInput(pieces);
    const period = periodRange('month', key(D));
    engine = summarize(input.rows, input.steps, { period, calendar: 'all', person: 'all' }, input.plans);
    mine = summarize(input.rows, input.steps, { period, calendar: 'all', person: String(S.P.writer._id) }, input.plans);
  }, 60000);
  afterAll(async () => {
    if (process.env.REPORT_COMPARE_LOG) console.table(table);
    if (S) await S.cleanup();
  }, 60000);

  it('Profile 12 cards (profileKpis.js) for the writer', async () => {
    const kpis = await getProfileKpis(String(S.P.writer._id), S.P.admin, { period: 'custom', from: key(D - 30), to: key(10) });
    const c = kpis.worker.cards;
    expect([c.assigned, c.completed, c.onTime.rate, c.openOverdue, c.inProgress]).toEqual([3, 2, 50, 1, 1]);
    expect([mine.summary.planned, mine.summary.completed, mine.summary.onTime, mine.summary.late, mine.summary.lateOverdueNow.overdueSteps]).toEqual([3, 2, 1, 1, 1]);
    note('Profile: assigned / planned', c.assigned, mine.summary.planned, 'Different unit, same number here: old = the writer\'s steps due in the period (by due date); new = works the writer has a step in, by publish date. The skipped R5 Script is out of both.');
    note('Profile: completed', c.completed, mine.summary.completed, 'Old = the writer\'s finished steps; new = the works completed (R1 posted, R10 approved). Equal here; they differ when a writer\'s step is done but the work is not.');
    note('Profile: on-time rate', `${c.onTime.rate}%`, `${mine.summary.onTime} of ${mine.summary.completed}`, 'Old = the writer\'s steps done by their due date (R1 Script late, R10 Content on time); new = works completed by their publish date. Both 1 of 2 here.');
    note('Profile: open overdue', c.openOverdue, mine.summary.lateOverdueNow.overdueSteps, 'Same rule; old counts every open step of all time ("Now"), new only works in the period.');
  });

  it('Profile top strip (team/service.js) for the writer', async () => {
    const base = await getPersonBaseProfile(String(S.P.writer._id), S.P.admin);
    expect([base.kpis.inProgressCount, base.kpis.waitingApprovalCount, base.kpis.lateCount, base.kpis.onTimeRate]).toEqual([1, 0, 1, 50]);
    note('Strip: on-time rate', `${base.kpis.onTimeRate}%`, `${mine.summary.onTime} of ${mine.summary.completed}`, 'Fixed rule: the strip has no period (every finished step ever) and counts steps; the engine is per period and counts works.');
    note('Strip: in progress', base.kpis.inProgressCount, mine.summary.pendingBreakdown.inProgress, 'Old = steps with status "In Progress" only (a step sent back, status Feedback, is in neither In Progress nor Waiting); new = the work bucket (R11 is overdue, so it is not also "in progress").');

  });

  it('Dashboard (dashboard.service.js): plan status and the KPI strip', async () => {
    const dash = await getDashboardOverview({ month: month() }, S.P.admin);
    const plans = dash.monthPlanStatus.plans.filter((p) => [String(S.plans.sm._id), String(S.plans.ads._id)].includes(String(p._id)));
    const planned = plans.reduce((n, p) => n + p.planned, 0);
    const done = plans.reduce((n, p) => n + p.done, 0);
    expect([planned, done]).toEqual([11, 9]);
    note('Dashboard: planned', planned, engine.summary.planned, 'Bug in the old code: every row of the plans, drafts included (R7), by plan period with UTC month bounds; the engine excludes drafts and goes by publish date (IST).');
    note('Dashboard: done', done, engine.summary.completed, 'Bug in the old code: "done" = row approved (or published), so an approved row with nothing made counts as done; the engine counts completed works.');

    const rows = (await listContentPieces({ month: month() }, S.P.admin)).filter((r) => ours().has(String(r._id)));
    const kpi = dashboardKpiCounts(rows);
    expect(kpi).toMatchObject({ planned: 11, completed: 4, inProgress: 0, blocked: 1, pendingApproval: 1, overdue: 6 });
    note('Dashboard KPI: planned (Tracker "all")', kpi.planned, engine.summary.planned, 'Bug in the old code: the Tracker "all" view lists rows not approved yet, drafts included (R7); the engine leaves drafts out.');
    note('Dashboard KPI: completed (Tracker "posted")', kpi.completed, engine.summary.completed, 'Same works (R1, R2, R4, R10): a published Post step, or no Post step with every step done.');
    note('Dashboard KPI: overdue', kpi.overdue, engine.summary.pendingBreakdown.overdue, 'Fixed rule, and a bug: the Tracker flags a row overdue when its publish date has passed, so R5, R6 and R9 (inside their step deadlines) count, and so does R10 although the same Tracker counts it as posted. The engine: an open step past its due day, completed works never.');
    note('Dashboard KPI: in progress (on track)', kpi.inProgress, engine.summary.pendingBreakdown.inProgress, 'Follows from the Tracker overdue rule: every unfinished row past its publish date is "overdue", so none is on track; the engine puts R5 in progress.');
    note('Dashboard KPI: waiting for approval', kpi.pendingApproval, engine.summary.pendingBreakdown.waitingApproval, 'Same (R6, by the latest version).');
  });
});
