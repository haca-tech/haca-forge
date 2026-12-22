import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { Person } from '../src/modules/people/model.js';
import { ActivityEvent } from '../src/modules/activity/model.js';
import { logActivity } from '../src/modules/activity/service.js';
import { getTeamDirectory } from '../src/modules/team/service.js';
import { getWorkItemActivities } from '../src/modules/workItems/service.js';
import { seedReportScenario } from './helpers/reportScenario.js';
import { legacyGetTeamDirectory, legacyGetWorkItemActivities } from './fixtures/legacyTeamAndActivity.js';

/**
 * Phase PERF: the team directory loads everyone's open steps in one query, and a step's activity
 * no longer rebuilds the whole Work Detail. Same JSON as before; the route guard's 404/403 stay.
 */

const json = (v) => JSON.parse(JSON.stringify(v));
const tokenFor = (u) => jwt.sign({ userId: String(u._id), role: u.role }, env.JWT_SECRET, { expiresIn: '1h' });
const asUser = async (p) => {
  const u = await Person.findById(p._id);
  u.userId = String(u._id);
  return u;
};

describe('Phase PERF: team directory and step activity', () => {
  let scenario;
  const stepIds = [];

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGODB_URI);
    scenario = await seedReportScenario('perf-ta');
    // Events with private review details, so the viewer rules have something to remove.
    for (const step of Object.values(scenario.steps).slice(0, 6)) {
      stepIds.push(step._id);
      await logActivity({ entityType: 'work_item', entityId: step._id, actor: scenario.P.lead, action: 'submission.changes_requested', metadata: { comment: 'Tighten the hook', rootCause: 'brief', score: 3 } });
      await logActivity({ entityType: 'work_item', entityId: step._id, actor: scenario.P.writer, action: 'delay_reason_given', metadata: { reason: 'client', note: 'late assets' } });
    }
  });
  afterAll(async () => {
    await ActivityEvent.deleteMany({ entityId: { $in: [...stepIds, ...stepIds.map(String)] } });
    await scenario?.cleanup();
  });

  it('team directory: the same JSON for every query and viewer', async () => {
    const queries = [
      { status: 'active', sortBy: 'name', sortDir: 'asc' },
      { status: 'all', sortBy: 'jobRole', sortDir: 'desc' },
      { role: 'executive', loadBand: 'available' },
      { search: 'Rpt', page: 2, limit: 3 },
    ];
    for (const who of ['admin', 'lead', 'sm', 'viewer']) {
      const actor = await asUser(scenario.P[who]);
      for (const q of queries) {
        const before = json(await legacyGetTeamDirectory({ ...q }, actor));
        const after = json(await getTeamDirectory({ ...q }, actor));
        expect(after, `${who} ${JSON.stringify(q)}`).toEqual(before);
      }
    }
    const all = json(await getTeamDirectory({ status: 'all', limit: 100 }, await asUser(scenario.P.admin)));
    expect(all.items.some((p) => p.currentStep)).toBe(true);
  });

  it('step activity: the same JSON for every viewer who may open the step', async () => {
    for (const id of stepIds) {
      for (const who of Object.keys(scenario.P)) {
        const user = await asUser(scenario.P[who]);
        const before = json(await legacyGetWorkItemActivities(String(id), user));
        const after = json(await getWorkItemActivities(String(id), user));
        expect(after, `${who} ${id}`).toEqual(before);
      }
    }
  });

  it('the route guard still answers 404 for a missing step and 403/404 for one the viewer may not see, alike on both endpoints', async () => {
    const missing = new mongoose.Types.ObjectId();
    const get = (who, url) => request(app).get(url).set('Authorization', `Bearer ${tokenFor(scenario.P[who])}`);
    expect((await get('admin', `/api/work/${missing}/activity`)).status).toBe(404);
    expect((await get('admin', `/api/work/${missing}`)).status).toBe(404);
    for (const id of stepIds) {
      for (const who of ['other', 'writer2', 'designer']) {
        const detail = await get(who, `/api/work/${id}`);
        const activity = await get(who, `/api/work/${id}/activity`);
        expect(activity.status, `${who} ${id}`).toBe(detail.status);
      }
    }
  });
});
