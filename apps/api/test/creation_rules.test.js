// The nine creation rules through the API (docs/CALENDAR_RULES_AUDIT.md): upload (new and older
// template), Excel time cells, step dates from the file, submit (only draft and sent-back rows) and
// resubmit (the same nine rules). Dates are relative to today (IST), so the cases stay valid.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import ExcelJS from 'exceljs';
import { addDaysKey, todayKey, PLAN_TEMPLATE_HEADERS } from '@mmp/shared';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { Person } from '../src/modules/people/model.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { CalendarPlan } from '../src/modules/calendar/plan.model.js';
import { cellTime, generateExcelTemplate } from '../src/modules/calendar/import.service.js';

const EMAIL = /@creation-rules-test\.local$/;
const TAG = 'CRT';
const P = {};
const as = (k) => ({ Authorization: `Bearer ${jwt.sign({ userId: String(P[k]._id), role: P[k].role, email: P[k].email }, env.JWT_SECRET, { expiresIn: '1h' })}` });
const person = async (key, role, extra = {}) => (P[key] = await Person.create({ name: `${TAG} ${key}`, email: `${key}@creation-rules-test.local`, role, status: 'active', ...extra }));
const day = (n) => addDaysKey(todayKey(), n);
const monthOf = (key) => key.slice(0, 7);
/** The 15th of the calendar month `ahead` whole months after this month (IST). Each Rule 10 test gets its own
 * month (5 to 9 ahead, past the months the day(n) tests can reach), so no two share a plan on any start date. */
const midMonth = (ahead) => {
  const [y, m] = todayKey().slice(0, 7).split('-').map(Number);
  const t = y * 12 + (m - 1) + ahead;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}-15`;
};
/** Test key -> its posting date: one separate month per test. */
const OWN = { 130: midMonth(5), 140: midMonth(6), 150: midMonth(7), 160: midMonth(8), 170: midMonth(9) };
const utc = (key) => new Date(`${key}T00:00:00.000Z`);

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
  await person('sm', 'sm_manager');
  await person('writer', 'executive', { jobRole: 'Writer' });
  await person('shooter', 'executive', { jobRole: 'Cinematographer' });
  await person('editor', 'executive', { jobRole: 'Video Editor' });
  await person('designer', 'executive', { jobRole: 'Graphic Designer' });
  await person('gone', 'executive', { jobRole: 'Video Editor', status: 'suspended' });
}, 60000);
afterAll(cleanup, 60000);

/** Cases A to H as step dates around a posting date (days from today). */
const CASES = [
  { name: 'A Script, Shoot, Edit on consecutive days, Post the next', type: 'Reel', post: 6, steps: { Script: 3, Shoot: 4, Edit: 5 } },
  { name: 'B all steps and the posting on the same day', type: 'Reel', post: 6, steps: { Script: 6, Shoot: 6, Edit: 6 } },
  { name: 'C Script and Shoot the same day', type: 'Reel', post: 8, steps: { Script: 6, Shoot: 6, Edit: 7 } },
  { name: 'D posting today', type: 'Reel', post: 0, steps: {} },
  { name: 'D posting tomorrow', type: 'Reel', post: 1, steps: {} },
  { name: 'G Shoot before Script', type: 'Reel', post: 12, steps: { Script: 7, Shoot: 5, Edit: 10 } },
  { name: 'H Static Post with content, consecutive days', type: 'Static Post', post: 9, steps: { Script: 7, Edit: 8 } },
];
// Script dates go to Content and Edit dates to Design on design rows.
const expectedDeadlines = (c) =>
  Object.fromEntries(Object.entries(c.steps).map(([s, n]) => [c.type === 'Reel' ? s : s === 'Script' ? 'Content' : 'Design', day(n)]));

const sheetFile = async (headers, rows) => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Calendar Plan');
  ws.addRow(headers);
  for (const r of rows) ws.addRow(headers.map((h) => (r[h] === undefined ? null : r[h])));
  return Buffer.from(await wb.xlsx.writeBuffer());
};
const upload = (file, month, dryRun = false) =>
  request(app).post('/api/calendar-plans/grid/upload').set(as('sm')).field('calendar', 'sm').field('month', month).field('dryRun', String(dryRun)).attach('file', file, 'plan.xlsx');

describe('Excel time cells and file step dates', () => {
  it('a time cell reads as HH:mm with no time-zone shift; anything else becomes 18:00', () => {
    expect(cellTime(new Date(Date.UTC(1899, 11, 30, 9, 30)))).toBe('09:30');
    expect(cellTime(0.75)).toBe('18:00');
    expect(cellTime({ result: new Date(Date.UTC(1899, 11, 30, 21, 5)) })).toBe('21:05');
  });

  it('new template: Done Date cells are the step deadlines, kept exactly; time cells are kept; no row errors', async () => {
    const rows = CASES.map((c) => ({
      'Posting Date': utc(day(c.post)),
      Topic: `${TAG} new ${c.name}`,
      Type: c.type,
      'Script Done Date': c.steps.Script !== undefined ? utc(day(c.steps.Script)) : undefined,
      'Shoot Done Date': c.steps.Shoot !== undefined ? utc(day(c.steps.Shoot)) : undefined,
      'Edit Done Date': c.steps.Edit !== undefined ? utc(day(c.steps.Edit)) : undefined,
      'Publish Time': new Date(Date.UTC(1899, 11, 30, 9, 30)),
    }));
    expect(PLAN_TEMPLATE_HEADERS).toEqual(expect.arrayContaining(['Script Done Date', 'Shoot Done Date', 'Edit Done Date', 'Publish Time']));
    const res = await upload(await sheetFile(PLAN_TEMPLATE_HEADERS, rows), monthOf(day(0)));
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const { results, upload: up } = res.body.data;
    expect(up.unusedColumns).toEqual(expect.arrayContaining(['Script Status', 'Approval Status']));
    expect(up.unusedColumns).not.toContain('Script Done Date');
    results.forEach((r, i) => {
      expect({ topic: rows[i].Topic, errors: r.cellErrors, status: r.status }).toEqual({ topic: rows[i].Topic, errors: {}, status: 'saved' });
      expect(r.row.stepDeadlines).toMatchObject(expectedDeadlines(CASES[i]));
      expect(r.row.publishTime).toBe('09:30');
    });
  });

  it('older template: "Deadline" and "Done Date" headers give the same result', async () => {
    const legacyHeaders = (await (async () => {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(await generateExcelTemplate({ layout: 'legacy' }));
      return wb.worksheets[0].getRow(1).values.slice(1).map(String);
    })());
    expect(legacyHeaders).toEqual(expect.arrayContaining(['Script Deadline', 'Shoot Deadline', 'Edit Deadline']));
    const withDone = legacyHeaders.map((h) => h.replace(/^(Script|Shoot|Edit) Deadline$/, '$1 Done Date'));
    for (const [headers, word] of [[legacyHeaders, 'Deadline'], [withDone, 'Done Date']]) {
      const rows = CASES.map((c) => ({
        'Posting Date': utc(day(c.post)),
        Topic: `${TAG} old ${word} ${c.name}`,
        Type: c.type,
        'Needs Script': c.type === 'Reel' ? 'Yes' : undefined,
        'Needs Shoot': c.type === 'Reel' ? 'Yes' : undefined,
        [`Script ${word}`]: c.steps.Script !== undefined ? utc(day(c.steps.Script)) : undefined,
        [`Shoot ${word}`]: c.steps.Shoot !== undefined ? utc(day(c.steps.Shoot)) : undefined,
        [`Edit ${word}`]: c.steps.Edit !== undefined ? utc(day(c.steps.Edit)) : undefined,
      }));
      const res = await upload(await sheetFile(headers, rows), monthOf(day(0)));
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      res.body.data.results.forEach((r, i) => {
        expect({ topic: rows[i].Topic, errors: r.cellErrors }).toEqual({ topic: rows[i].Topic, errors: {} });
        expect(r.row.stepDeadlines).toMatchObject(expectedDeadlines(CASES[i]));
      });
    }
  });

  it('E: a past posting date is the one message, on Posting Date', async () => {
    const res = await upload(await sheetFile(PLAN_TEMPLATE_HEADERS, [{ 'Posting Date': utc(day(-3)), Topic: `${TAG} past`, Type: 'Reel', 'Edit Done Date': utc(day(-4)) }]), monthOf(day(-3)), true);
    expect(res.body.data.results[0].cellErrors).toEqual({ postingDate: ['The posting date is in the past.'] });
  });
});

describe('Submit and resubmit', () => {
  const saveRows = (month, rows) => request(app).post('/api/calendar-plans/grid/rows').set(as('sm')).send({ calendar: 'sm', month, rows });

  it('A saved and submitted with no message; Submit checks only draft and sent-back rows', async () => {
    const month = monthOf(day(40));
    const first = await saveRows(month, [{ clientKey: 'a', cells: { postingDate: day(40), topic: `${TAG} case A`, type: 'Reel', deadlines: { Script: day(37), Shoot: day(38), Edit: day(39) } } }]);
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const planId = first.body.data.plan._id;
    const sent = await request(app).post(`/api/calendar-plans/${planId}/submit`).set(as('sm'));
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);

    // The submitted row's date passes; a new draft row is added. Submit sends the draft: the
    // waiting row is not checked again.
    const firstId = first.body.data.results[0].rowId;
    await ContentPiece.updateOne({ _id: firstId }, { $set: { postingDate: utc(day(-2)) } });
    const second = await saveRows(month, [{ clientKey: 'b', cells: { postingDate: day(41), topic: `${TAG} second`, type: 'Static Post' } }]);
    expect(second.status, JSON.stringify(second.body)).toBe(201);
    const again = await request(app).post(`/api/calendar-plans/${planId}/submit`).set(as('sm'));
    expect(again.status, JSON.stringify(again.body)).toBe(200);
  });

  it('a blocked submit lists each problem with its row and cell', async () => {
    const month = monthOf(day(50));
    const saved = await saveRows(month, [{ clientKey: 'a', cells: { postingDate: day(50), topic: `${TAG} will pass`, type: 'Static Post', deadlines: { Content: day(45) } } }]);
    const rowId = saved.body.data.results[0].rowId;
    await ContentPiece.updateOne({ _id: rowId, 'stagePlan.stageKey': 'Content' }, { $set: { 'stagePlan.$.dueDate': utc(day(-1)) } });
    const res = await request(app).post(`/api/calendar-plans/${saved.body.data.plan._id}/submit`).set(as('sm'));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('PLAN_SUBMISSION_BLOCKED');
    expect(res.body.error.details.problems).toEqual([{ rowId, topic: `${TAG} will pass`, field: 'stages.Content.dueDate', cell: 'deadline.Content', message: 'The Content deadline is in the past.' }]);
  });

  it('resubmit uses the same nine rules', async () => {
    const month = monthOf(day(100));
    const saved = await saveRows(month, [{ clientKey: 'a', cells: { postingDate: day(100), topic: `${TAG} sent back`, type: 'Reel', editOwnerId: String(P.editor._id) } }]);
    const planId = saved.body.data.plan._id;
    const rowId = saved.body.data.results[0].rowId;
    expect((await request(app).post(`/api/calendar-plans/${planId}/submit`).set(as('sm'))).status).toBe(200);
    // Sent back, and its Edit owner has since left.
    await ContentPiece.updateOne({ _id: rowId, 'stagePlan.stageKey': 'Edit' }, { $set: { rowStatus: 'changes_requested', 'stagePlan.$.ownerId': P.gone._id } });
    const blocked = await request(app).post(`/api/calendar-plans/${planId}/rows/${rowId}/submit`).set(as('sm'));
    expect(blocked.status).toBe(400);
    expect(blocked.body.error.code).toBe('PLAN_SUBMISSION_BLOCKED');
    expect(blocked.body.error.details.problems).toEqual([{ rowId, topic: `${TAG} sent back`, field: 'stages.Edit.ownerId', cell: 'editOwner', message: `${TAG} gone is not an active worker. Select someone else.` }]);
    expect((await ContentPiece.findById(rowId).lean()).rowStatus).toBe('changes_requested');
    await ContentPiece.updateOne({ _id: rowId, 'stagePlan.stageKey': 'Edit' }, { $set: { 'stagePlan.$.ownerId': P.editor._id } });
    const ok = await request(app).post(`/api/calendar-plans/${planId}/rows/${rowId}/submit`).set(as('sm'));
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
  });

  it('J: individual work, case A, is created and submitted with no message', async () => {
    const created = await request(app)
      .post('/api/calendar-plans')
      .set(as('sm'))
      .send({
        title: `${TAG} individual A`,
        calendar: 'sm',
        kind: 'individual',
        periodStart: day(20),
        periodEnd: day(20),
        rows: [{
          topic: `${TAG} individual A`, type: 'Reel', postingDate: day(20), brief: 'One-off.', needsScript: true, needsShoot: true,
          stagePlan: [
            { stageKey: 'Script', ownerId: String(P.writer._id), dueDate: day(17) },
            { stageKey: 'Shoot', ownerId: String(P.shooter._id), dueDate: day(18) },
            { stageKey: 'Edit', ownerId: String(P.editor._id), dueDate: day(19) },
            { stageKey: 'Post', ownerId: String(P.sm._id), dueDate: day(20) },
          ],
        }],
      });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const sent = await request(app).post(`/api/calendar-plans/${created.body.data._id}/submit`).set(as('sm'));
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    const row = await ContentPiece.findOne({ planId: created.body.data._id }).lean();
    expect(row.rowStatus).toBe('submitted');
    expect(row.stagePlan).toHaveLength(4);
  });
});

describe('Rule 10: a duplicate (same posting date, topic and type) of another row in the plan', () => {
  const twoRows = (n) => [
    { 'Posting Date': utc(OWN[n]), Topic: `${TAG} dup reel ${n}`, Type: 'Reel' },
    { 'Posting Date': utc(addDaysKey(OWN[n], 1)), Topic: `${TAG} dup post ${n}`, Type: 'Static Post' },
  ];
  const wc = '/api/calendar-plans/working-copy';
  // The row number the grid shows for a topic (the duplicate message must name the same number).
  const gridNumber = async (month, topic) => {
    const grid = await request(app).get('/api/calendar-plans/grid').query({ calendar: 'sm', month }).set(as('sm'));
    return grid.body.data.rows.findIndex((r) => r.topic === topic) + 1;
  };
  const dupOf = async (month, topic) => ({ topic: [`This is a duplicate of row ${await gridNumber(month, topic)}.`] });
  const wcUpload = async (file, month) =>
    request(app).post(`${wc}/upload?calendar=sm&month=${month}`).set(as('sm')).field('calendar', 'sm').field('month', month).attach('file', file, 'plan.xlsx');

  it('the same file uploaded twice to the working copy: the second copy is marked on Topic and not saved', async () => {
    const month = monthOf(OWN[130]);
    const file = await sheetFile(PLAN_TEMPLATE_HEADERS, twoRows(130));
    expect((await wcUpload(file, month)).status).toBe(201);
    const first = await request(app).post(`${wc}/save-ready`).set(as('sm')).send({ calendar: 'sm', month });
    expect(first.body.data.result.counts, JSON.stringify(first.body)).toMatchObject({ saved: 2, invalid: 0 });
    expect((await wcUpload(file, month)).status).toBe(201);
    const second = await request(app).post(`${wc}/save-ready`).set(as('sm')).send({ calendar: 'sm', month });
    expect(second.body.data.result.counts).toMatchObject({ saved: 0, invalid: 2 });
    expect(second.body.data.result.results.map((r) => r.cellErrors)).toEqual([await dupOf(month, `${TAG} dup reel 130`), await dupOf(month, `${TAG} dup post 130`)]);
    expect(await ContentPiece.countDocuments({ topic: `${TAG} dup reel 130` })).toBe(1);
    await request(app).delete(`${wc}?calendar=sm&month=${month}`).set(as('sm'));
  });

  it('the same file uploaded twice straight to the plan: the same messages; a changed topic saves', async () => {
    const month = monthOf(OWN[140]);
    const rows = twoRows(140);
    expect((await upload(await sheetFile(PLAN_TEMPLATE_HEADERS, rows), month)).status).toBe(201);
    const again = await upload(await sheetFile(PLAN_TEMPLATE_HEADERS, rows), month);
    expect(again.body.data.results.map((r) => [r.status, r.cellErrors])).toEqual([
      ['invalid', await dupOf(month, `${TAG} dup reel 140`)],
      ['invalid', await dupOf(month, `${TAG} dup post 140`)],
    ]);
    const changed = await upload(await sheetFile(PLAN_TEMPLATE_HEADERS, [{ ...rows[0], Topic: `${TAG} dup reel 140, part 2` }]), month);
    expect(changed.body.data.results[0].cellErrors).toEqual({});
  });

  it('Submit is blocked by two equal drafts: the later one, on Topic, names the earlier row', async () => {
    const month = monthOf(OWN[150]);
    const saved = await request(app).post('/api/calendar-plans/grid/rows').set(as('sm')).send({
      calendar: 'sm', month,
      rows: [
        { clientKey: 'a', cells: { postingDate: OWN[150], topic: `${TAG} twin`, type: 'Static Post' } },
        { clientKey: 'b', cells: { postingDate: OWN[150], topic: `${TAG} twin later`, type: 'Static Post' } },
      ],
    });
    expect(saved.status, JSON.stringify(saved.body)).toBe(201);
    const laterId = saved.body.data.results[1].rowId;
    // Made equal outside the grid (e.g. an older draft): Submit still finds it.
    await ContentPiece.updateOne({ _id: laterId }, { $set: { topic: `${TAG} twin` } });
    const res = await request(app).post(`/api/calendar-plans/${saved.body.data.plan._id}/submit`).set(as('sm'));
    expect(res.status).toBe(400);
    const grid = await request(app).get('/api/calendar-plans/grid').query({ calendar: 'sm', month }).set(as('sm'));
    const first = grid.body.data.rows.findIndex((r) => r.rowId === saved.body.data.results[0].rowId) + 1;
    expect(first).toBeGreaterThan(0);
    expect(res.body.error.details.problems).toEqual([{ rowId: laterId, topic: `${TAG} twin`, field: 'topic', cell: 'topic', message: `This is a duplicate of row ${first}.` }]);
  });

  it('Resubmit is blocked when the sent-back row equals a row already waiting', async () => {
    const month = monthOf(OWN[160]);
    const saved = await request(app).post('/api/calendar-plans/grid/rows').set(as('sm')).send({
      calendar: 'sm', month,
      rows: [
        { clientKey: 'a', cells: { postingDate: OWN[160], topic: `${TAG} waiting`, type: 'Static Post' } },
        { clientKey: 'b', cells: { postingDate: OWN[160], topic: `${TAG} sent back twin`, type: 'Static Post' } },
      ],
    });
    const planId = saved.body.data.plan._id;
    const backId = saved.body.data.results[1].rowId;
    expect((await request(app).post(`/api/calendar-plans/${planId}/submit`).set(as('sm'))).status).toBe(200);
    await ContentPiece.updateOne({ _id: backId }, { $set: { rowStatus: 'changes_requested', topic: `${TAG} waiting` } });
    const res = await request(app).post(`/api/calendar-plans/${planId}/rows/${backId}/submit`).set(as('sm'));
    expect(res.status).toBe(400);
    const grid = await request(app).get('/api/calendar-plans/grid').query({ calendar: 'sm', month }).set(as('sm'));
    const first = grid.body.data.rows.findIndex((r) => r.rowId === saved.body.data.results[0].rowId) + 1;
    expect(res.body.error.details.problems).toEqual([{ rowId: backId, topic: `${TAG} waiting`, field: 'topic', cell: 'topic', message: `This is a duplicate of row ${first}.` }]);
  });
});

describe('Older priorities on saved rows', () => {
  it('a saved row with High, Medium or Low keeps it when another field is edited; choosing a new one replaces it', async () => {
    const month = monthOf(OWN[170]);
    const save = (rows) => request(app).post('/api/calendar-plans/grid/rows').set(as('sm')).send({ calendar: 'sm', month, rows });
    const made = await save(['High', 'Medium', 'Low'].map((p, i) => ({ clientKey: p, cells: { postingDate: addDaysKey(OWN[170], i), topic: `${TAG} old ${p}`, type: 'Static Post' } })));
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const ids = made.body.data.results.map((r) => r.rowId);
    for (const [i, p] of ['High', 'Medium', 'Low'].entries()) await ContentPiece.collection.updateOne({ _id: new mongoose.Types.ObjectId(ids[i]) }, { $set: { priority: p } });
    const edited = await save(ids.map((rowId, i) => ({ clientKey: `e${i}`, rowId, cells: { topic: `${TAG} old renamed ${i}` } })));
    expect(edited.body.data.results.map((r) => [r.status, r.cellErrors])).toEqual([['saved', {}], ['saved', {}], ['saved', {}]]);
    expect((await ContentPiece.find({ _id: { $in: ids } }).sort({ postingDate: 1 }).lean()).map((r) => r.priority)).toEqual(['High', 'Medium', 'Low']);
    await save([{ clientKey: 'u', rowId: ids[0], cells: { priority: 'Urgent' } }]);
    expect((await ContentPiece.findById(ids[0]).lean()).priority).toBe('Urgent');
  });
});
