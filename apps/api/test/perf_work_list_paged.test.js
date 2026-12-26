import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { WORK_LIST_PAGE_FIELDS } from '../src/modules/workItems/service.js';
import { seedReportScenario } from './helpers/reportScenario.js';

/**
 * Phase PERF: GET /api/work takes optional page/limit. Without them the response is the full
 * list as before; with them, one page plus the total and the counts of every filter over all
 * matching steps. The pages together are the full list, in the same order, with the same values.
 */

const tokenFor = (u) => jwt.sign({ userId: String(u._id), role: u.role }, env.JWT_SECRET, { expiresIn: '1h' });
const pick = (row) => {
  const out = {};
  for (const f of [...WORK_LIST_PAGE_FIELDS, 'isOverdue', 'timeLabels', 'awaitingReview']) if (row[f] !== undefined) out[f] = row[f];
  return out;
};

describe('Phase PERF: paged tracker list', () => {
  let scenario;
  const get = (who, qs) => request(app).get(`/api/work?${qs}`).set('Authorization', `Bearer ${tokenFor(scenario.P[who])}`);

  async function allPages(who, qs, limit) {
    const rows = [];
    let meta;
    for (let page = 1; page < 100; page += 1) {
      const res = await get(who, `${qs}&page=${page}&limit=${limit}`);
      expect(res.status).toBe(200);
      meta = res.body.meta;
      rows.push(...res.body.data);
      if (!meta.hasMore) break;
    }
    return { rows, meta };
  }

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGODB_URI);
    scenario = await seedReportScenario('perf-wl');
  });
  afterAll(async () => {
    await scenario?.cleanup();
  });

  it('without page/limit the response is the full list as before (an array under data, no meta)', async () => {
    const res = await get('admin', 'allWork=true');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.meta).toBeUndefined();
  });

  for (const [who, base] of [
    ['admin', 'allWork=true'],
    ['admin', 'allWork=true&timeLabel=overdue'],
    ['admin', 'allWork=true&timeLabel=done_late'],
    ['admin', 'allWork=true&timeLabel=blocked'],
    ['admin', 'allWork=true&status=Approved'],
    ['admin', 'allWork=true&status=Approved&timeLabel=overdue'],
    ['admin', 'allWork=true&workType=Reel'],
    ['sm', 'allWork=true'],
    ['writer', 'allWork=true'],
  ]) {
    it(`${who} ${base}: the pages together are the full list, and the total matches`, async () => {
      const full = (await get(who, base)).body.data;
      const { rows, meta } = await allPages(who, base, 3);
      expect(rows.map((r) => r._id)).toEqual(full.map((r) => r._id));
      expect(rows).toEqual(full.map(pick));
      expect(meta.total).toBe(full.length);
    });
  }

  it('the counts of every filter are over all matching steps, not the page', async () => {
    const { body } = await get('admin', 'allWork=true&page=1&limit=1');
    expect(body.data.length).toBeLessThanOrEqual(1);
    for (const [label, qs] of [['all', ''], ['overdue', '&timeLabel=overdue'], ['done_late', '&timeLabel=done_late'], ['blocked', '&timeLabel=blocked']]) {
      const full = (await get('admin', `allWork=true${qs}`)).body.data;
      expect(body.meta.counts[label], label).toBe(full.length);
    }
    expect(body.meta.counts.overdue + body.meta.counts.done_late + body.meta.counts.blocked).toBeGreaterThan(0);
  });

  it('limit defaults to 50 and is capped at 200', async () => {
    expect((await get('admin', 'allWork=true&page=1')).body.meta.limit).toBe(50);
    expect((await get('admin', 'allWork=true&limit=5000')).body.meta.limit).toBe(200);
    expect((await get('admin', 'allWork=true&limit=abc')).body.meta.limit).toBe(50);
    expect((await get('admin', 'allWork=true&page=-3&limit=2')).body.meta.page).toBe(1);
  });

  it('an executive still sees only their own steps when paged', async () => {
    const { rows } = await allPages('writer', 'allWork=true', 50);
    const mine = String(scenario.P.writer._id);
    for (const r of rows) expect(String(r.ownerId?._id || r.ownerId)).toBe(mine);
  });
});
