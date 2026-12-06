// Reports export (R5): GET /api/reports/v2/export?<same filters>&format=json|csv. The same report
// as GET /api/reports/v2 with every work (no pages) and the step timeline of each late or overdue
// work; the CSV is one row per work (UTF-8 with BOM, quoted, formula-safe). Part of the date run.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { REPORT_EXPORT_MAX_WORKS, reportExportFileName } from '@mmp/shared';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { exportV2 } from '../src/modules/reports/v2.service.js';
import { csvCell } from '../src/modules/reports/v2.csv.js';
import { seedReportScenario, D, key } from './helpers/reportScenario.js';

const tokenFor = (u) => jwt.sign({ userId: String(u._id), role: u.role }, env.JWT_SECRET, { expiresIn: '1h' });
const binary = (res, cb) => {
  const chunks = [];
  res.on('data', (c) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

/** A small CSV reader (quotes, doubled quotes, commas and line breaks inside quotes). */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\r' && text[i + 1] === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const MALAYALAM = 'ഓണം ഓഫർ, "പുതിയ" കോഴ്സ്';
const FORMULA = '=HYPERLINK("http://x","click")';

describe(`Reports export API (TZ=${process.env.TZ || 'unset'})`, () => {
  let S;
  const get = (who, url) => request(app).get(url).set('Authorization', `Bearer ${tokenFor(S.P[who])}`);
  const id = (name) => String(S.rows[name]._id);
  const month = (extra = '') => `period=month&date=${key(D)}${extra}`;
  const allV2 = async (who, qs) => {
    const items = [];
    let first;
    for (let page = 1; ; page++) {
      const d = (await get(who, `/api/reports/v2?${qs}&limit=200&page=${page}`)).body.data;
      first = first || d;
      items.push(...d.works.items);
      if (items.length >= d.works.total) break;
    }
    return { ...first, items };
  };

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGODB_URI);
    S = await seedReportScenario('rptx');
    await ContentPiece.updateOne({ _id: S.rows['R10-other-content']._id }, { $set: { topic: MALAYALAM } });
    await ContentPiece.updateOne({ _id: S.rows['R9-not-started']._id }, { $set: { topic: FORMULA } });
  }, 60000);
  afterAll(async () => {
    if (S) await S.cleanup();
  }, 60000);

  describe('json', () => {
    for (const extra of ['', '&calendar=sm', '&calendar=ads', '&status=overdue', '&sort=delay&q=rpt']) {
      it(`same figures as /api/reports/v2 and every work (${extra || 'every calendar'})`, async () => {
        const v2 = await allV2('admin', month(extra));
        const res = await get('admin', `/api/reports/v2/export?${month(extra)}&format=json`);
        expect(res.status).toBe(200);
        const x = res.body.data;
        for (const k of ['period', 'filters', 'summary', 'statusBreakdown', 'byCalendar', 'trend', 'delayReasons', 'people']) expect(x[k], k).toEqual(v2[k]);
        expect(x.works.total).toBe(v2.works.total);
        expect(x.works.items).toEqual(v2.items);
        // Invariants still hold on the export.
        const s = x.summary;
        expect(s.completed + s.pending).toBe(s.approved);
        expect(s.onTime + s.late).toBe(s.completed);
        expect(x.statusBreakdown.reduce((n, b) => n + b.count, 0)).toBe(s.planned);
        expect(x).not.toHaveProperty('quality');
      });
    }

    it('page and limit are ignored: no pagination', async () => {
      const x = (await get('admin', `/api/reports/v2/export?${month()}&limit=1&page=3`)).body.data;
      const v2 = await allV2('admin', month());
      expect(x.works.items.map((w) => w.id)).toEqual(v2.items.map((w) => w.id));
      expect(x.works.items.length).toBeGreaterThan(1);
    });

    it('each late or overdue work has its timeline, the same as /works/:id', async () => {
      const x = (await get('admin', `/api/reports/v2/export?${month()}`)).body.data;
      const late = x.works.items.filter((w) => w.bucket === 'completed_late' || w.bucket === 'overdue').map((w) => w.id);
      expect(late).toContain(id('R1-late-writer'));
      expect(x.details.map((d) => d.workId)).toEqual(late);
      for (const d of x.details.filter((d) => d.workId === id('R1-late-writer') || d.workId === id('R3-blocked'))) {
        const one = (await get('admin', `/api/reports/v2/works/${d.workId}`)).body.data;
        expect(d.steps).toEqual(one.steps);
        expect(d.stuckAt).toEqual(one.stuckAt);
        expect(d.rootCause).toEqual(one.rootCause);
        expect(d.plan).toEqual(one.plan);
      }
      expect(typeof x.generatedAt).toBe('string');
    });

    it('one person: their works and their quality block', async () => {
      const qs = month(`&person=${S.P.writer._id}`);
      const x = (await get('admin', `/api/reports/v2/export?${qs}`)).body.data;
      const v2 = await allV2('admin', qs);
      expect(x.summary).toEqual(v2.summary);
      expect(x.works.items).toEqual(v2.items);
      expect(x.quality).toEqual(v2.quality);
    });
  });

  describe('access and privacy', () => {
    it('report.view roles: everyone (person=all), any calendar', async () => {
      for (const who of ['viewer', 'lead', 'sm', 'admin']) {
        expect((await get(who, `/api/reports/v2/export?${month()}`)).status, who).toBe(200);
        expect((await get(who, `/api/reports/v2/export?${month('&person=all&calendar=sm')}&format=csv`)).status, who).toBe(200);
      }
    });
    it("one person's report also needs team.profile.report: SM Manager and Viewer 403, Creative Manager 200 (json and csv)", async () => {
      for (const who of ['sm', 'viewer']) {
        for (const target of [S.P.writer._id, S.P[who]._id]) {
          for (const fmt of ['json', 'csv']) {
            const res = await get(who, `/api/reports/v2/export?${month(`&person=${target}`)}&format=${fmt}`);
            expect([who, fmt, res.status], `${who} ${fmt}`).toEqual([who, fmt, 403]);
            expect(res.body.error?.code).toBe('FORBIDDEN');
          }
        }
        // The report on screen is unchanged: report.view still opens one person's report.
        expect((await get(who, `/api/reports/v2?${month(`&person=${S.P.writer._id}`)}`)).status, who).toBe(200);
      }
      for (const fmt of ['json', 'csv']) {
        expect((await get('lead', `/api/reports/v2/export?${month(`&person=${S.P.writer._id}`)}&format=${fmt}`)).status, fmt).toBe(200);
      }
    });
    it('executive (no team.profile.report, unchanged): only person=self; everyone, another person or no person → 404 (json and csv)', async () => {
      expect((await get('writer', `/api/reports/v2/export?${month(`&person=${S.P.writer._id}`)}`)).status).toBe(200);
      expect((await get('writer', `/api/reports/v2/export?${month(`&person=${S.P.writer._id}`)}&format=csv`)).status).toBe(200);
      for (const extra of ['', '&person=all', `&person=${S.P.video._id}`]) {
        expect((await get('writer', `/api/reports/v2/export?${month(extra)}`)).status).toBe(404);
        expect((await get('writer', `/api/reports/v2/export?${month(extra)}&format=csv`)).status).toBe(404);
      }
    });
    it('signed out → 401', async () => {
      expect((await request(app).get(`/api/reports/v2/export?${month()}`)).status).toBe(401);
    });
    it('delay reasons: an executive export carries only their own (timelines and CSV)', async () => {
      const qs = month(`&person=${S.P.video._id}`);
      const x = (await get('video', `/api/reports/v2/export?${qs}`)).body.data;
      const d = x.details.find((d) => d.workId === id('R1-late-writer'));
      const byStage = Object.fromEntries(d.steps.map((s) => [s.stageKey, s]));
      expect(byStage.Script.delayReason).toBeNull();
      expect(byStage.Shoot.delayReason).toMatchObject({ category: 'Delayed by previous step' });
      expect(d.rootCause.delayReason).toBeNull();
      expect(JSON.stringify(x)).not.toContain('Reason note for Script');
      const csv = (await get('video', `/api/reports/v2/export?${qs}&format=csv`).buffer(true).parse(binary)).body.toString('utf8');
      expect(csv).not.toContain('Technical issue');
      expect(csv).not.toContain('Reason note for Script');
      // The lead sees the writer's reason in the CSV.
      const lead = (await get('lead', `/api/reports/v2/export?${month()}&format=csv`).buffer(true).parse(binary)).body.toString('utf8');
      expect(lead).toContain('Technical issue');
    });
    it('names only: no email or phone (json and csv)', async () => {
      for (const fmt of ['json', 'csv']) {
        const res = await get('admin', `/api/reports/v2/export?${month()}&format=${fmt}`).buffer(true).parse(binary);
        expect(res.body.toString('utf8')).not.toMatch(/@rpt-scenario\.test|\+919800000000|"email"|"phone"/);
      }
    });
  });

  describe('limits and params', () => {
    it(`more than ${REPORT_EXPORT_MAX_WORKS} works → 400 asking to narrow the filters`, async () => {
      expect(REPORT_EXPORT_MAX_WORKS).toBe(5000);
      const admin = { mode: 'full', self: String(S.P.admin._id) };
      await expect(exportV2({ period: 'month', date: key(D) }, admin, { maxWorks: 2 })).rejects.toMatchObject({
        statusCode: 400,
        code: 'TOO_MANY_WORKS',
        message: expect.stringMatching(/Narrow the filters/),
      });
      const ok = await exportV2({ period: 'month', date: key(D), person: String(S.P.designer._id) }, admin, { maxWorks: 4 });
      expect(ok.works.total).toBe(4);
    });
    it('bad format or filters → 400', async () => {
      const bad = await get('admin', `/api/reports/v2/export?${month()}&format=xml`);
      expect(bad.status).toBe(400);
      expect(bad.body.error).toMatchObject({ code: 'INVALID_PARAMS', details: { field: 'format' } });
      const cal = await get('admin', `/api/reports/v2/export?${month()}&calendar=nope`);
      expect(cal.status).toBe(400);
      expect(cal.body.error).toMatchObject({ code: 'INVALID_PARAMS', details: { field: 'calendar' } });
    });
  });

  describe('csv', () => {
    it('UTF-8 with BOM, the columns, one row per work, Malayalam intact, quoted, formula-safe', async () => {
      const res = await get('admin', `/api/reports/v2/export?${month()}&format=csv`).buffer(true).parse(binary);
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
      expect([...res.body.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
      const text = res.body.toString('utf8').slice(1);
      expect(text.endsWith('\r\n')).toBe(true);
      const rows = parseCsv(text);
      expect(rows[0]).toEqual(['Topic', 'Type', 'Calendar', 'Publish date', 'Status', 'Completed date', 'Days late/overdue', 'Stuck at step', 'Step owner', 'Root cause', 'Delay reason category', 'Delay reason note', 'Caused by', 'Reworks']);
      const x = (await get('admin', `/api/reports/v2/export?${month()}`)).body.data;
      expect(rows).toHaveLength(x.works.total + 1);
      expect(rows.slice(1).map((r) => r[0])).toEqual(x.works.items.map((w) => (w.topic.startsWith('=') ? `'${w.topic}` : w.topic)));
      // Malayalam with a comma and quotes: one cell, exactly as written.
      expect(rows.find((r) => r[0] === MALAYALAM)).toBeTruthy();
      expect(text).toContain(`"ഓണം ഓഫർ, ""പുതിയ"" കോഴ്സ്"`);
      // A formula becomes text.
      expect(rows.find((r) => r[0] === `'${FORMULA}`)).toBeTruthy();
      expect(rows.some((r) => r.some((c) => /^[=+\-@]/.test(c)))).toBe(false);
      // The late writer's work: status, days, root cause, the reason and who caused it.
      const w = x.works.items.find((w) => w.id === id('R1-late-writer'));
      const r = rows.find((r) => r[0] === w.topic);
      expect(r[4]).toBe(w.bucketLabel);
      expect(r[9]).toBe(w.rootCause);
      expect(r[10]).toBe('Technical issue');
      expect(r[12]).toBe(S.P.writer.name);
    });
    it('the file name: HACA-Report-<period>-<calendar>-<person>.csv, sanitised', async () => {
      const res = await get('admin', `/api/reports/v2/export?${month(`&calendar=sm&person=${S.P.writer._id}`)}&format=csv`);
      const x = (await get('admin', `/api/reports/v2/export?${month(`&calendar=sm&person=${S.P.writer._id}`)}`)).body.data;
      const expected = reportExportFileName({ periodLabel: x.period.label, calendarName: 'SM Calendar', personName: S.P.writer.name });
      expect(expected).toMatch(/^HACA-Report-[\p{L}\p{N} ._-]+-SM Calendar-[\p{L}\p{N} ._-]+\.csv$/u);
      const cd = res.headers['content-disposition'];
      expect(cd).toMatch(/^attachment; filename="[^"]+"; filename\*=UTF-8''/);
      expect(decodeURIComponent(cd.split("filename*=UTF-8''")[1])).toBe(expected);
      const all = await get('admin', `/api/reports/v2/export?${month()}&format=csv`);
      expect(decodeURIComponent(all.headers['content-disposition'].split("filename*=UTF-8''")[1])).toMatch(/-All calendars-Everyone\.csv$/);
    });
    it('file name parts keep letters (any script), digits, spaces, . _ - only', () => {
      expect(reportExportFileName({ periodLabel: 'Week 49, 2026 (30 Nov to 6 Dec)', calendarName: 'Academics & Management Calendar', personName: 'ആശ / Asha: "P"' })).toBe(
        'HACA-Report-Week 49 2026 30 Nov to 6 Dec-Academics Management Calendar-ആശ Asha P.csv',
      );
      expect(reportExportFileName({ periodLabel: '../../etc', calendarName: '', personName: null })).toBe('HACA-Report-.. .. etc-Report-Everyone.csv');
    });
    it('csvCell: quotes and the formula prefix', () => {
      expect(csvCell('a,b')).toBe('"a,b"');
      expect(csvCell('say "hi"')).toBe('"say ""hi"""');
      expect(csvCell('line\nbreak')).toBe('"line\nbreak"');
      for (const v of ['=1+1', '+91', '-5', '@SUM(A1)', '\tx']) expect(csvCell(v).replace(/^"|"$/g, '').startsWith(`'`), v).toBe(true);
      expect(csvCell(null)).toBe('');
      expect(csvCell(3)).toBe('3');
    });
  });
});
