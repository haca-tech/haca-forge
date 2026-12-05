// Reports engine (R1), Step 1.2: the old calculations and the new engine on the same seeded data
// (test/helpers/reportScenario.js), with every difference pinned and explained. The old code is
// not changed; these tests only read it. R6 removed the live reports (live.service.js) and the
// Performance tab (team/service.js), so their comparisons went with them. Run with REPORT_COMPARE_LOG=1 to print the table.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { periodRange, summarize } from '@mmp/shared';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { loadEngineInput } from '../src/modules/reports/v2.service.js';
import { getProfileKpis } from '../src/modules/team/profileKpis.js';
import { getPersonBaseProfile } from '../src/modules/team/service.js';
import { seedReportScenario, D, key } from './helpers/reportScenario.js';

describe('Old calculations vs the reports engine (same scenario)', () => {
  let S;
  let engine;
  let mine;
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
});
