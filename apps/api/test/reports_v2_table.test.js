// Reports page (R2): the works-table parameters of GET /api/reports/v2 (status, delay, q, sort), the
// names-only people list for the Person filter, and the ContentPiece indexes the page relies on.
// The summary, donut, chips and charts are never narrowed by the table parameters. Part of the date
// run (TZ=UTC, TZ=Asia/Kolkata, CLOCK_SHIFT_DAYS=60).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { REPORT_STATUS_BUCKETS } from '@mmp/shared';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { seedReportScenario, D, key } from './helpers/reportScenario.js';

const tokenFor = (u) => jwt.sign({ userId: String(u._id), role: u.role }, env.JWT_SECRET, { expiresIn: '1h' });

describe('ContentPiece indexes for the Reports page', () => {
  it('{calendar, postingDate} and {postingDate, rowStatus} are defined', () => {
    const keys = ContentPiece.schema.indexes().map(([fields]) => JSON.stringify(fields));
    expect(keys).toContain(JSON.stringify({ calendar: 1, postingDate: 1 }));
    expect(keys).toContain(JSON.stringify({ postingDate: 1, rowStatus: 1 }));
  });
});

describe(`Reports API: works table and people (TZ=${process.env.TZ || 'unset'})`, () => {
  let S;
  let salt;
  const get = (who, url) => request(app).get(url).set('Authorization', `Bearer ${tokenFor(S.P[who])}`);
  const id = (name) => String(S.rows[name]._id);
  // The scenario's topics all carry the seed's salt, so q=<salt> narrows the table to its rows.
  const base = () => `/api/reports/v2?period=month&date=${key(D)}&limit=200&q=${encodeURIComponent(salt)}`;
  const ids = (body) => body.data.works.items.map((w) => w.id);

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGODB_URI);
    S = await seedReportScenario('rptr2');
    salt = S.rows['R1-late-writer'].topic.split(' ').at(-1);
  }, 60000);
  afterAll(async () => S && S.cleanup(), 60000);

  it('q: a topic search (case ignored) narrows the table, never the summary', async () => {
    const all = (await get('admin', `/api/reports/v2?period=month&date=${key(D)}&limit=200`)).body.data;
    const mine = (await get('admin', base())).body.data;
    expect(mine.works.total).toBe(Object.keys(S.rows).length - 1); // every scenario row but the draft (R7)
    expect(mine.summary).toEqual(all.summary);
    expect(mine.statusBreakdown).toEqual(all.statusBreakdown);
    expect(mine.delayReasons).toEqual(all.delayReasons);
    const one = (await get('admin', `${base().replace(/q=[^&]*/, `q=${encodeURIComponent(`rpt r6-waiting ${salt}`.toUpperCase())}`)}`)).body.data;
    expect(ids({ data: one })).toEqual([id('R6-waiting')]);
    expect(mine.filters).toMatchObject({ status: 'all', delay: 'all', q: salt, sort: 'publish' });
  });

  it('status: only works in that bucket; the total matches the donut on the same data', async () => {
    const everything = (await get('admin', `/api/reports/v2?period=month&date=${key(D)}&limit=1`)).body.data;
    for (const bucket of REPORT_STATUS_BUCKETS) {
      const res = (await get('admin', `/api/reports/v2?period=month&date=${key(D)}&limit=200&status=${bucket}`)).body.data;
      expect(res.works.items.every((w) => w.bucket === bucket), bucket).toBe(true);
      expect(res.works.total, bucket).toBe(everything.statusBreakdown.find((b) => b.bucket === bucket).count);
    }
    const overdue = (await get('admin', `${base()}&status=overdue`)).body;
    expect(ids(overdue).sort()).toEqual([id('R3-blocked'), id('R11-late-plan')].sort());
  });

  it('delay: the works with a step in that delay-chip group (respecting the person filter)', async () => {
    const by = async (group, extra = '') => ids((await get('admin', `${base()}&delay=${encodeURIComponent(group)}${extra}`)).body).sort();
    expect(await by('Technical issue')).toEqual([id('R1-late-writer')]);
    expect(await by('Waiting for approval')).toEqual([id('R2-approval-wait')]);
    expect(await by('No reason given')).toEqual([id('R3-blocked')]);
    expect(await by('Caused by earlier step')).toEqual([id('R1-late-writer'), id('R11-late-plan')].sort());
    expect(await by('Delayed by previous step')).toEqual([]);
    // The writer's own steps: R1 Script (Technical issue) and R11 Script (caused by the late plan).
    expect(await by('Caused by earlier step', `&person=${S.P.writer._id}`)).toEqual([id('R11-late-plan')]);
    expect(await by('Technical issue', `&person=${S.P.video._id}`)).toEqual([]);
  });

  it('sort: publish date (default), newest first, most days late or overdue first', async () => {
    const list = async (sort) => (await get('admin', `${base()}&sort=${sort}`)).body.data.works.items;
    const asc = await list('publish');
    expect(asc.map((w) => w.publishDate)).toEqual([...asc.map((w) => w.publishDate)].sort());
    expect((await list('publish_desc')).map((w) => w.id)).toEqual([...asc].reverse().map((w) => w.id));
    const byDelay = await list('delay');
    const delay = (w) => Math.max(w.daysLate, w.daysOverdue);
    for (let i = 1; i < byDelay.length; i++) expect(delay(byDelay[i - 1])).toBeGreaterThanOrEqual(delay(byDelay[i]));
    expect(delay(byDelay[0])).toBeGreaterThan(0);
  });

  it('pagination applies after the table filters', async () => {
    const p1 = (await get('admin', `${base().replace('limit=200', 'limit=2')}&status=completed_on_time&page=1`)).body.data.works;
    const p2 = (await get('admin', `${base().replace('limit=200', 'limit=2')}&status=completed_on_time&page=2`)).body.data.works;
    expect(p1.total).toBe(3); // R2, R4, R10
    expect(p1.items).toHaveLength(2);
    expect(p2.items).toHaveLength(1);
  });

  it('people: names only, owners of live steps on the period works; an executive sees only themself', async () => {
    const res = (await get('viewer', `/api/reports/v2?period=month&date=${key(D)}`)).body.data;
    for (const p of res.people) expect(Object.keys(p).sort()).toEqual(['id', 'name']);
    const names = res.people.map((p) => p.id);
    for (const who of ['writer', 'video', 'editor', 'designer', 'sm']) expect(names, who).toContain(String(S.P[who]._id));
    expect(names).not.toContain(String(S.P.other._id));
    // The list does not shrink with the person picked.
    const picked = (await get('viewer', `/api/reports/v2?period=month&date=${key(D)}&person=${S.P.writer._id}`)).body.data;
    expect(picked.people).toEqual(res.people);
    const own = (await get('writer', `/api/reports/v2?period=month&date=${key(D)}&person=${S.P.writer._id}`)).body.data;
    expect(own.people).toEqual([{ id: String(S.P.writer._id), name: S.P.writer.name }]);
    expect(JSON.stringify(res.people)).not.toMatch(/@|\+91/);
  });

  for (const [q, field] of [
    ['status=late', 'status'],
    ['delay=Bad%20luck', 'delay'],
    ['sort=name', 'sort'],
    [`q=${'x'.repeat(101)}`, 'q'],
  ]) {
    it(`${q.slice(0, 20)} → 400 (${field})`, async () => {
      const res = await get('admin', `/api/reports/v2?${q}`);
      expect(res.status).toBe(400);
      expect(res.body.error).toMatchObject({ code: 'INVALID_PARAMS', details: { field } });
    });
  }
});
