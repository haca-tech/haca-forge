// Step 1 reproduction (read-only report): the deadline the SM Manager sees in the grid vs the
// deadline stored on the step after approval vs what My Work shows, for manual and automatic
// deadlines, approved the same day and 2 days later, on the server time zone this run uses
// (run with TZ=UTC and TZ=Asia/Kolkata). Prints a table; asserts nothing. Disposable test DB.
import { jobRoleFor } from './fixtures/jobRoles.js';
import { describe, it, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { dateKeyOf } from '@mmp/shared';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { connectDB } from '../src/config/db.js';
import { Person } from '../src/modules/people/model.js';
import { CalendarPlan } from '../src/modules/calendar/plan.model.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { WorkItem } from '../src/modules/workItems/model.js';
import { Notification } from '../src/modules/notifications/model.js';

const EMAIL = /@deadline-repro\.com$/;
const MONTH = '2033-04';
const DAY0 = '2033-03-28T04:00:00.000Z'; // 09:30 IST
const DAY2 = '2033-03-30T04:00:00.000Z';
const istShown = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata' }) : '');
const localShown = (d) => (d ? new Date(d).toLocaleDateString('en-GB') : '');
const sliceShown = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');

describe(`deadline reproduction (process TZ=${process.env.TZ || 'unset'})`, () => {
  const P = {};
  const T = {};
  const as = (k) => ({ Authorization: `Bearer ${T[k]}` });
  const cleanup = async () => {
    const ids = (await Person.find({ email: EMAIL }).select('_id').lean()).map((p) => p._id);
    const plans = (await CalendarPlan.find({ createdById: { $in: ids } }).select('_id').lean()).map((p) => p._id);
    await WorkItem.deleteMany({ calendarPlanId: { $in: plans } });
    await ContentPiece.deleteMany({ planId: { $in: plans } });
    await CalendarPlan.deleteMany({ _id: { $in: plans } });
    await Notification.deleteMany({ recipient: { $in: ids } });
    await Person.deleteMany({ email: EMAIL });
  };

  beforeAll(async () => {
    await connectDB();
    await cleanup();
    const mk = async (k, role, prefs = []) => {
      P[k] = await Person.create({ name: `DR ${k}`, email: `${k}@deadline-repro.com`, role, status: 'active', workPreferences: prefs, jobRole: role === 'executive' ? jobRoleFor(prefs) : '' });
      T[k] = jwt.sign({ userId: String(P[k]._id), email: P[k].email, role }, env.JWT_SECRET, { expiresIn: '3650d' });
    };
    await mk('sm', 'sm_manager');
    await mk('lead', 'creative_lead');
    await mk('writer', 'executive', ['Script']);
    await mk('shooter', 'executive', ['Shoot']);
    await mk('editor', 'executive', ['Edit']);
  });
  afterAll(async () => {
    vi.useRealTimers();
    await cleanup();
  });

  for (const [label, approveAt] of [['approved the same day', DAY0], ['approved 2 days later', DAY2]]) {
    it(label, async () => {
      await cleanup();
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(DAY0));
      await beforeAllPeople();
      const owners = { scriptOwnerId: String(P.writer._id), shootOwnerId: String(P.shooter._id), editOwnerId: String(P.editor._id), postingOwnerId: String(P.sm._id) };
      // Posting date in the first days of a month; the usual offsets fall before "today", so the
      // automatic deadlines are spread from today.
      const res = await request(app).post('/api/calendar-plans/grid/rows').set(as('sm')).send({
        calendar: 'sm',
        month: MONTH,
        rows: [
          { clientKey: 'auto', cells: { postingDate: '2033-04-02', topic: 'DR auto', type: 'Reel', typeExact: true, brief: 'b', ...owners } },
          { clientKey: 'manual', cells: { postingDate: '2033-04-02', topic: 'DR manual', type: 'Reel', typeExact: true, brief: 'b', ...owners, deadlines: { Script: '2033-03-29', Shoot: '2033-03-30', Edit: '2033-04-01' } } },
        ],
      });
      const planId = res.body.data.plan._id;
      const rowIds = Object.fromEntries(res.body.data.results.map((r) => [r.clientKey, r.rowId]));
      const gridAtSave = await request(app).get('/api/calendar-plans/grid').query({ calendar: 'sm', month: MONTH }).set(as('sm'));
      await request(app).post(`/api/calendar-plans/${planId}/submit`).set(as('sm'));
      vi.setSystemTime(new Date(approveAt));
      const gridBefore = await request(app).get('/api/calendar-plans/grid').query({ calendar: 'sm', month: MONTH }).set(as('lead'));
      await request(app).post(`/api/calendar-plans/${planId}/review`).set(as('lead')).send({ action: 'approve_all' });
      const gridAfter = await request(app).get('/api/calendar-plans/grid').query({ calendar: 'sm', month: MONTH }).set(as('sm'));

      const rowsOut = [];
      for (const key of ['auto', 'manual']) {
        const g0 = gridAtSave.body.data.rows.find((r) => r.rowId === rowIds[key]);
        const g1 = gridBefore.body.data.rows.find((r) => r.rowId === rowIds[key]);
        const g2 = gridAfter.body.data.rows.find((r) => r.rowId === rowIds[key]);
        const piece = await ContentPiece.findById(rowIds[key]).lean();
        for (const st of ['Script', 'Shoot', 'Edit', 'Post']) {
          const w = await WorkItem.findOne({ contentPieceId: rowIds[key], stageKey: st }).lean();
          rowsOut.push({
            row: key,
            step: st,
            'grid@save': g0?.stepDeadlines?.[st],
            'grid@approve': g1?.stepDeadlines?.[st],
            'stagePlan(IST)': dateKeyOf(piece.stagePlan.find((s) => s.stageKey === st)?.dueDate),
            'step.deadline(IST)': dateKeyOf(w?.deadline),
            'step.dueDate(IST)': dateKeyOf(w?.dueDate),
            'grid@after': g2?.stepDeadlines?.[st],
            'MyWork(IST browser)': istShown(w?.dueDate || w?.deadline),
            'raw deadline': w?.deadline ? new Date(w.deadline).toISOString() : '',
          });
        }
      }
      console.log(`\n=== TZ=${process.env.TZ || 'unset'} · ${label} ===`);
      console.table(rowsOut);

      // Overdue on the due day itself (virtual isOverdue compares the stored moment with now).
      const step = await WorkItem.findOne({ contentPieceId: rowIds.manual, stageKey: 'Shoot' });
      const out = [];
      for (const t of ['2033-03-29T19:00:00.000Z', '2033-03-30T04:00:00.000Z', '2033-03-30T18:00:00.000Z']) {
        vi.setSystemTime(new Date(t));
        out.push({ now: t, nowIST: new Date(t).toLocaleString('en-GB', { timeZone: 'Asia/Kolkata' }), due: dateKeyOf(step.deadline), isOverdueVirtual: step.isOverdue });
      }
      console.table(out);
      vi.useRealTimers();
    });
  }

  // Plans tab form (browser in IST): the stored date is local midnight; the form reads it back
  // with substring(0, 10) and sends it again as local midnight.
  it('Plans tab form round trip (browser IST, simulated)', () => {
    const istLocalMidnight = (key) => new Date(Date.parse(`${key}T00:00:00Z`) - 5.5 * 3600000); // new Date(`${key}T00:00:00`) in IST
    let stored = istLocalMidnight('2033-04-10').toISOString();
    const trail = [{ save: 0, stored, readAsIST: dateKeyOf(stored), formShows: stored.substring(0, 10) }];
    for (let i = 1; i <= 3; i++) {
      stored = istLocalMidnight(stored.substring(0, 10)).toISOString();
      trail.push({ save: i, stored, readAsIST: dateKeyOf(stored), formShows: stored.substring(0, 10) });
    }
    console.log('\n=== Plans tab form round trip ===');
    console.table(trail);
  });

  async function beforeAllPeople() {
    const mk = async (k, role, prefs = []) => {
      P[k] = await Person.create({ name: `DR ${k}`, email: `${k}@deadline-repro.com`, role, status: 'active', workPreferences: prefs, jobRole: role === 'executive' ? jobRoleFor(prefs) : '' });
      T[k] = jwt.sign({ userId: String(P[k]._id), email: P[k].email, role }, env.JWT_SECRET, { expiresIn: '3650d' });
    };
    await mk('sm', 'sm_manager');
    await mk('lead', 'creative_lead');
    await mk('writer', 'executive', ['Script']);
    await mk('shooter', 'executive', ['Shoot']);
    await mk('editor', 'executive', ['Edit']);
  }
});

export { localShown, sliceShown };
