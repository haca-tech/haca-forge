// Gaps 3–5 of docs/CALENDAR_PREPARATION.md: "Print Poster" vs "Poster"; the optional template columns
// (Brief, Publish Time, Priority, Program / Event) with older templates still uploading; the
// individual-work form's workflow choice kept by the API.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import ExcelJS from 'exceljs';
import { PLAN_TEMPLATE_HEADERS, PLAN_GRID_COLUMNS, PLAN_GRID_EXTRA_COLUMNS, todayKey, addDaysKey, deliverableTypeLabel, parseGridType } from '@mmp/shared';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { Person } from '../src/modules/people/model.js';
import { CalendarPlan } from '../src/modules/calendar/plan.model.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';

const EMAIL = /@template-gaps-test\.local$/;
const TAG = 'TGAPS';

const buffer = async (headers, rows) => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Calendar Plan');
  ws.addRow(headers);
  for (const r of rows) ws.addRow(headers.map((h) => r[h] ?? ''));
  return Buffer.from(await wb.xlsx.writeBuffer());
};

describe('Template and type gaps', () => {
  let sm;
  let token;
  const month = addDaysKey(todayKey(), 50).slice(0, 7);
  const day = (n) => `${month}-${String(n).padStart(2, '0')}`;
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
    sm = await Person.create({ name: `${TAG} SM`, email: 'sm@template-gaps-test.local', role: 'sm_manager', status: 'active' });
    token = jwt.sign({ userId: String(sm._id), role: sm.role, email: sm.email }, env.JWT_SECRET, { expiresIn: '1h' });
  }, 60000);
  afterAll(cleanup, 60000);

  it('"Print Poster" is the print type; "Poster" typed or uploaded is still Static Post; stored "Poster" reads as Print Poster', () => {
    expect(parseGridType('Print Poster')).toEqual({ ok: true, value: 'Poster' });
    expect(parseGridType('Poster')).toEqual({ ok: true, value: 'Static Post' });
    expect(parseGridType('Poster', { exact: true })).toEqual({ ok: true, value: 'Poster' });
    expect(deliverableTypeLabel('Poster')).toBe('Print Poster');
    expect(deliverableTypeLabel('Reel')).toBe('Reel');
  });

  it('the template: new optional columns after Remarks, and "Print Poster" in the Type dropdown', async () => {
    const res = await request(app).get('/api/calendar-plans/template').set('Authorization', `Bearer ${token}`).buffer(true).parse((r, cb) => {
      const chunks = [];
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body);
    const sheet = wb.getWorksheet('Calendar Plan');
    const headers = sheet.getRow(1).values.slice(1);
    expect(headers).toEqual(PLAN_TEMPLATE_HEADERS);
    expect(headers.slice(-4)).toEqual(['Brief', 'Publish Time', 'Priority', 'Program / Event']);
    expect(headers.indexOf('Brief')).toBeGreaterThan(headers.indexOf('Remarks'));
    const typeList = sheet.getCell(2, headers.indexOf('Type') + 1).dataValidation.formulae[0];
    expect(typeList).toContain('Print Poster');
    expect(typeList).not.toMatch(/(^|,|")Poster(,|")/);
    expect(wb.getWorksheet('How to fill').getColumn(1).values.join(' ')).toMatch(/Print Poster/);
  });

  it('uploads read the new columns; "Print Poster" stays print; an older 22-column template still uploads', async () => {
    const file = await buffer(PLAN_TEMPLATE_HEADERS, [
      { 'Posting Date': day(20), Topic: `${TAG} print`, Type: 'Print Poster', Brief: 'A3 for the lobby', 'Publish Time': '10:30', Priority: 'Urgent', 'Program / Event': 'Open day' },
      { 'Posting Date': day(21), Topic: `${TAG} social`, Type: 'Poster' },
    ]);
    const res = await request(app).post('/api/calendar-plans/grid/upload').set('Authorization', `Bearer ${token}`).field('calendar', 'sm').field('month', month).attach('file', file, 'plan.xlsx');
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const print = await ContentPiece.findOne({ topic: `${TAG} print` }).lean();
    expect(print).toMatchObject({ contentType: 'Poster', brief: 'A3 for the lobby', postingTime: '10:30', priority: 'Urgent', programOrEvent: 'Open day' });
    expect((await ContentPiece.findOne({ topic: `${TAG} social` }).lean()).contentType).toBe('Static Post');

    const oldHeaders = [...PLAN_GRID_COLUMNS, ...PLAN_GRID_EXTRA_COLUMNS].map((c) => c.header);
    expect(oldHeaders).toHaveLength(22);
    const old = await buffer(oldHeaders, [{ 'Posting Date': day(22), Topic: `${TAG} old template`, Type: 'Story' }]);
    const res2 = await request(app).post('/api/calendar-plans/grid/upload').set('Authorization', `Bearer ${token}`).field('calendar', 'sm').field('month', month).attach('file', old, 'old.xlsx');
    expect(res2.status).toBe(201);
    expect(await ContentPiece.findOne({ topic: `${TAG} old template` }).lean()).toMatchObject({ priority: 'Normal', postingTime: '18:00' });
  });

  it('individual work keeps the chosen workflow (Design only, Edit only)', async () => {
    const create = (row) =>
      request(app).post('/api/calendar-plans').set('Authorization', `Bearer ${token}`).send({ kind: 'individual', calendar: 'sm', periodStart: row.postingDate, periodEnd: row.postingDate, rows: [row] });
    const design = await create({ topic: `${TAG} design only`, type: 'Static Post', postingDate: day(24), needsScript: false, needsShoot: false, needsContent: false, brief: 'b' });
    expect(design.status, JSON.stringify(design.body)).toBe(201);
    expect(await ContentPiece.findOne({ topic: `${TAG} design only` }).lean()).toMatchObject({ needsContent: false, pipeline: 'design' });
    const edit = await create({ topic: `${TAG} edit only`, type: 'Reel', postingDate: day(25), needsScript: false, needsShoot: false, needsContent: true, sourceVideoLink: 'https://drive.google.com/file/d/x/view', brief: 'b' });
    expect(edit.status, JSON.stringify(edit.body)).toBe(201);
    expect(await ContentPiece.findOne({ topic: `${TAG} edit only` }).lean()).toMatchObject({ needsScript: false, needsShoot: false, pipeline: 'reel_c', sourceVideoLink: 'https://drive.google.com/file/d/x/view' });
  });
});
