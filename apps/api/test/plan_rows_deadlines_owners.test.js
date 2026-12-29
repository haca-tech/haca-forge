// Automatic deadlines never in the past (also for drafts saved earlier, at submit), hand-set ones
// untouched; auto-picked owners stay put unless the date, type or workflow changes; hand picks kept.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { todayKey, addDaysKey, dateKeyOf, keyToStoredDate } from '@mmp/shared';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { Person } from '../src/modules/people/model.js';
import { CalendarPlan } from '../src/modules/calendar/plan.model.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { WorkflowConfig } from '../src/modules/accessConfig/workflowConfig.model.js';
import * as resolver from '../src/lib/accessResolver.js';

const EMAIL = /@deadlines-owners-test\.local$/;
const TAG = 'DLOWN';

describe('Deadlines and auto owners', () => {
  const P = {};
  const as = (k) => ({ Authorization: `Bearer ${jwt.sign({ userId: String(P[k]._id), role: P[k].role, email: P[k].email }, env.JWT_SECRET, { expiresIn: '1h' })}` });
  const person = async (key, role, extra = {}) => (P[key] = await Person.create({ name: `${TAG} ${key}`, email: `${key}@deadlines-owners-test.local`, role, status: 'active', ...extra }));
  const month = addDaysKey(todayKey(), 40).slice(0, 7);
  const day = (n) => `${month}-${String(n).padStart(2, '0')}`;
  const save = (rows, extra = {}) => request(app).post('/api/calendar-plans/grid/rows').set(as('sm')).send({ calendar: 'sm', month, rows, ...extra });
  const ownerOf = (row, stage) => String(row.stagePlan.find((s) => s.stageKey === stage)?.ownerId || '');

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
    await WorkflowConfig.deleteMany({});
    resolver.clearAccessCache();
    // The only editors in this database for the duration of the test (others are suspended by nobody:
    // the checks below compare against these two only).
    await person('sm', 'sm_manager');
    await person('edA', 'executive', { jobRole: 'Video Editor', workPreferences: ['Edit'] });
    await person('edB', 'executive', { jobRole: 'Video Editor', workPreferences: ['Edit'] });
  }, 60000);
  afterAll(cleanup, 60000);

  it('editing the topic keeps auto-picked owners; a hand pick survives a date change', async () => {
    const first = await save([{ clientKey: 'a', cells: { postingDate: day(20), topic: `${TAG} reel`, type: 'Reel', workflow: 'Edit only', sourceVideoLink: 'https://drive.google.com/file/d/x/view' } }]);
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const rowId = first.body.data.results[0].rowId;
    const before = await ContentPiece.findById(rowId).lean();
    const editOwner = ownerOf(before, 'Edit');
    expect(editOwner).toBeTruthy();

    // Topic only: the same owners (the row itself would otherwise count against its own owner).
    await save([{ clientKey: 'a', rowId, cells: { topic: `${TAG} reel renamed` } }]);
    expect(ownerOf(await ContentPiece.findById(rowId).lean(), 'Edit')).toBe(editOwner);

    // Hand-pick the other editor, then change the date: the hand pick stays.
    const other = editOwner === String(P.edA._id) ? P.edB : P.edA;
    await save([{ clientKey: 'a', rowId, cells: { editOwnerId: String(other._id), editOwner: other.name } }]);
    await save([{ clientKey: 'a', rowId, cells: { postingDate: day(24) } }]);
    const after = await ContentPiece.findById(rowId).lean();
    expect(ownerOf(after, 'Edit')).toBe(String(other._id));
    expect(after.stagePlan.find((s) => s.stageKey === 'Edit').ownerSource).toBe('manual');
    // The automatic Edit deadline followed the new date.
    expect(dateKeyOf(after.stagePlan.find((s) => s.stageKey === 'Edit').dueDate)).toBe(day(22));
  });

  it('a hand-set deadline is never moved; automatic ones follow the date', async () => {
    const res = await save([{ clientKey: 'b', cells: { postingDate: day(20), topic: `${TAG} static`, type: 'Static Post', deadlines: { Content: day(10) } } }]);
    const rowId = res.body.data.results[0].rowId;
    await save([{ clientKey: 'b', rowId, cells: { postingDate: day(26) } }]);
    const row = await ContentPiece.findById(rowId).lean();
    const by = (k) => row.stagePlan.find((s) => s.stageKey === k);
    expect([dateKeyOf(by('Content').dueDate), by('Content').dueDateSource]).toEqual([day(10), 'manual']);
    expect([dateKeyOf(by('Design').dueDate), by('Design').dueDateSource]).toEqual([day(24), 'auto']);
  });

  it('at submit, automatic deadlines that have passed are spread again from today; hand-set ones are not', async () => {
    const today = todayKey();
    const plan = await CalendarPlan.findOne({ createdById: P.sm._id }).lean();
    const posting = addDaysKey(today, 3);
    const stale = await ContentPiece.create({
      planId: plan._id,
      topic: `${TAG} saved last week`,
      contentType: 'Static Post',
      type: 'Static Post',
      calendar: 'sm',
      postingDate: keyToStoredDate(posting),
      rowStatus: 'draft',
      createdById: P.sm._id,
      postingOwnerId: P.sm._id,
      brief: 'Brief',
      pipeline: 'design',
      hasPostStage: true,
      stagePlan: [
        { stageKey: 'Content', ownerId: null, dueDate: keyToStoredDate(addDaysKey(today, -2)), dueDateSource: 'auto' },
        { stageKey: 'Design', ownerId: null, dueDate: keyToStoredDate(addDaysKey(today, 1)), dueDateSource: 'auto' },
        { stageKey: 'Post', ownerId: P.sm._id, dueDate: keyToStoredDate(posting), dueDateSource: 'auto' },
      ],
    });
    const ok = await request(app).post(`/api/calendar-plans/${plan._id}/submit`).set(as('sm'));
    expect(ok.status, JSON.stringify(ok.body)).toBeLessThan(300);
    const healed = await ContentPiece.findById(stale._id).lean();
    expect(healed.stagePlan.every((s) => dateKeyOf(s.dueDate) >= today)).toBe(true);

    // A hand-set past deadline blocks the submit, with its own message.
    await ContentPiece.updateOne({ _id: stale._id }, { $set: { rowStatus: 'draft', 'stagePlan.0.dueDate': keyToStoredDate(addDaysKey(today, -1)), 'stagePlan.0.dueDateSource': 'manual' } });
    const blocked = await request(app).post(`/api/calendar-plans/${plan._id}/submit`).set(as('sm'));
    expect(blocked.status).toBe(400);
    expect(blocked.body.error?.message || JSON.stringify(blocked.body)).toMatch(/The Content deadline is in the past\./);
    // Each problem names its row and cell, so the grid can go to it.
    expect(blocked.body.error.details.problems).toEqual([{ rowId: String(stale._id), topic: `${TAG} saved last week`, field: 'stages.Content.dueDate', cell: 'deadline.Content', message: 'The Content deadline is in the past.' }]);
  });
});
