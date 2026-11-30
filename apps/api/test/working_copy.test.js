// The planner's working copy (ImportDraft) through the API: saved as edited (whole copy per save),
// a stale tab is refused, an upload is read once into it, "save ready rows" saves from the stored
// copy (never the file again) and keeps rows with errors, discard removes it; one copy per user,
// calendar and month; planners only.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import ExcelJS from 'exceljs';
import { todayKey, addDaysKey } from '@mmp/shared';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { Person } from '../src/modules/people/model.js';
import { CalendarPlan } from '../src/modules/calendar/plan.model.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { ImportDraft } from '../src/modules/calendar/importDraft.model.js';
import { generateExcelTemplate } from '../src/modules/calendar/import.service.js';

const EMAIL = /@working-copy-test\.local$/;
const TAG = 'WCOPY';

describe('Working copy API', () => {
  const P = {};
  const as = (k) => ({ Authorization: `Bearer ${jwt.sign({ userId: String(P[k]._id), role: P[k].role, email: P[k].email }, env.JWT_SECRET, { expiresIn: '1h' })}` });
  const person = async (key, role, extra = {}) => (P[key] = await Person.create({ name: `${TAG} ${key}`, email: `${key}@working-copy-test.local`, role, status: 'active', ...extra }));
  const month = addDaysKey(todayKey(), 45).slice(0, 7);
  const day = (n) => `${month}-${String(n).padStart(2, '0')}`;
  const url = '/api/calendar-plans/working-copy';
  const q = `?calendar=sm&month=${month}`;

  const cleanup = async () => {
    const people = (await Person.find({ email: EMAIL }).select('_id').lean()).map((p) => p._id);
    const plans = (await CalendarPlan.find({ createdById: { $in: people } }).select('_id').lean()).map((p) => p._id);
    await ContentPiece.deleteMany({ planId: { $in: plans } });
    await CalendarPlan.deleteMany({ _id: { $in: plans } });
    await ImportDraft.deleteMany({ userId: { $in: people } });
    await Person.deleteMany({ email: EMAIL });
  };
  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGODB_URI);
    await cleanup();
    await person('sm', 'sm_manager');
    await person('sm2', 'sm_manager');
    await person('writer', 'executive', { jobRole: 'Writer' });
  }, 60000);
  afterAll(cleanup, 60000);

  it('saves the whole copy, refuses a stale tab, and removes it when empty', async () => {
    expect((await request(app).get(`${url}${q}`).set(as('sm'))).body.data).toBeNull();
    const rows = [{ key: 'a', cells: { postingDate: day(20), topic: `${TAG} a`, type: 'Story' }, origin: 'paste' }];
    const first = await request(app).put(url).set(as('sm')).send({ calendar: 'sm', month, rows });
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    expect(first.body.data).toMatchObject({ version: 1, rows });
    const second = await request(app).put(url).set(as('sm')).send({ calendar: 'sm', month, rows: [...rows, { key: 'b', cells: { topic: 'x' } }], baseVersion: 1 });
    expect(second.body.data.version).toBe(2);
    // Another tab still on version 1: refused, with the current copy.
    const stale = await request(app).put(url).set(as('sm')).send({ calendar: 'sm', month, rows, baseVersion: 1 });
    expect(stale.status).toBe(409);
    expect(stale.body.error.code).toBe('VERSION_CONFLICT');
    // One copy per user: another planner has their own.
    expect((await request(app).get(`${url}${q}`).set(as('sm2'))).body.data).toBeNull();
    // Empty: removed.
    await request(app).put(url).set(as('sm')).send({ calendar: 'sm', month, rows: [], baseVersion: 2 });
    expect(await ImportDraft.countDocuments({ userId: P.sm._id })).toBe(0);
  });

  it('planners only; bad input is refused', async () => {
    expect((await request(app).get(`${url}${q}`).set(as('writer'))).status).toBe(403);
    expect((await request(app).put(url).set(as('sm')).send({ calendar: 'nope', month, rows: [] })).status).toBe(400);
    expect((await request(app).put(url).set(as('sm')).send({ calendar: 'sm', month, rows: [{ key: '' }] })).status).toBe(400);
  });

  it('an upload is read once into the copy; saving ready rows uses the stored copy and keeps rows with errors', async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await generateExcelTemplate());
    const sheet = wb.getWorksheet('Calendar Plan');
    const header = sheet.getRow(1).values.slice(1);
    const col = (h) => header.indexOf(h) + 1;
    [
      [day(20), `${TAG} good story`, 'Story'],
      [addDaysKey(todayKey(), -2), `${TAG} past story`, 'Story'],
    ].forEach(([d, t, ty], i) => {
      const r = sheet.getRow(i + 2);
      r.getCell(col('Posting Date')).value = d;
      r.getCell(col('Topic')).value = t;
      r.getCell(col('Type')).value = ty;
    });
    const up = await request(app)
      .post(`${url}/upload${q}`)
      .set(as('sm'))
      .attach('file', Buffer.from(await wb.xlsx.writeBuffer()), { filename: 'december.xlsx', contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    expect(up.status, JSON.stringify(up.body)).toBe(201);
    expect(up.body.data.added).toBe(2);
    expect(up.body.data.workingCopy).toMatchObject({ fileName: 'december.xlsx' });
    const keys = up.body.data.workingCopy.rows.map((r) => r.key);
    expect(up.body.data.workingCopy.rows.every((r) => r.origin === 'upload')).toBe(true);

    // The planner fixes nothing yet and saves everything: the API checks each row again.
    const saved = await request(app).post(`${url}/save-ready`).set(as('sm')).send({ calendar: 'sm', month, keys });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect(saved.body.data.result.counts).toMatchObject({ saved: 1, invalid: 1 });
    expect(saved.body.data.workingCopy.rows.map((r) => r.cells.topic)).toEqual([`${TAG} past story`]);
    expect(await ContentPiece.countDocuments({ topic: `${TAG} good story`, rowStatus: 'draft' })).toBe(1);
    expect(await ContentPiece.countDocuments({ topic: `${TAG} past story` })).toBe(0);

    // Fix the date in the copy, then save it too: the copy is gone.
    const left = saved.body.data.workingCopy;
    await request(app).put(url).set(as('sm')).send({ calendar: 'sm', month, rows: [{ ...left.rows[0], cells: { ...left.rows[0].cells, postingDate: day(22) } }], baseVersion: left.version });
    const again = await request(app).post(`${url}/save-ready`).set(as('sm')).send({ calendar: 'sm', month });
    expect(again.body.data.result.counts.saved).toBe(1);
    expect(again.body.data.workingCopy).toBeNull();
    expect(await ImportDraft.countDocuments({ userId: P.sm._id })).toBe(0);
  });

  it('discard removes the copy only', async () => {
    await request(app).put(url).set(as('sm')).send({ calendar: 'sm', month, rows: [{ key: 'z', cells: { topic: 'gone' } }] });
    const before = await ContentPiece.countDocuments({ topic: new RegExp(`^${TAG}`) });
    const res = await request(app).delete(`${url}${q}`).set(as('sm'));
    expect(res.body.data).toEqual({ discarded: true });
    expect(await ImportDraft.countDocuments({ userId: P.sm._id })).toBe(0);
    expect(await ContentPiece.countDocuments({ topic: new RegExp(`^${TAG}`) })).toBe(before);
  });

  it('the grid gives planners the rule context for live checks (today in IST)', async () => {
    const res = await request(app).get(`/api/calendar-plans/grid?calendar=sm&month=${month}`).set(as('sm'));
    expect(res.body.data.ruleContext.today).toBe(todayKey());
    expect(res.body.data.ruleContext.ownable.sm[String(P.writer._id)]).toEqual(expect.arrayContaining(['Script', 'Content']));
    expect(JSON.stringify(res.body.data.ruleContext)).not.toMatch(/@working-copy-test/); // no contact details
  });
});
