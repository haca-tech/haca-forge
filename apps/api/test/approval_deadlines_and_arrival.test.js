// (1) Approval fills a step with no planned deadline from the planner's automatic deadlines
//     (autoDeadlineKeys: usual offsets, never before today IST, all on the publish day when
//     fewer than 2 days are left). Planned deadlines are still copied as-is.
// (2) A step that reached its owner after its deadline: the delay context and the stored reason
//     carry upstream { kind: 'arrived_late', daysLate }, worked out by the server; a late previous
//     step still comes first.
// Runs in the date run too (npm run test:dates), under TZ=UTC and TZ=Asia/Kolkata.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { autoDeadlineKeys, getPipelineForContent, dateKeyOf, todayKey } from '@mmp/shared';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { Person } from '../src/modules/people/model.js';
import { WorkItem } from '../src/modules/workItems/model.js';
import { Submission } from '../src/modules/submissions/model.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { Notification } from '../src/modules/notifications/model.js';
import { ActivityEvent } from '../src/modules/activity/model.js';
import { prepareStagesForRow, generateStagesForApprovedRow } from '../src/modules/calendar/plan.service.js';
import { jobRoleFor } from './fixtures/jobRoles.js';
import { dayFromToday, dayKeyFromToday } from './helpers/dates.js';

const tokenFor = (u) => jwt.sign({ userId: String(u._id), role: u.role }, env.JWT_SECRET, { expiresIn: '1h' });
const DOCS = (n) => `https://docs.google.com/document/d/${n}/edit`;
const DRIVE = (n) => `https://drive.google.com/file/d/${n}/view`;

describe(`Approval deadlines and "arrived late" (process TZ=${process.env.TZ || 'unset'})`, () => {
  const salt = `arr-${Date.now()}-${Math.round(Math.random() * 1e6)}`;
  const people = {};
  const pieces = [];
  const as = (who) => ({
    post: (url, body) => request(app).post(url).set('Authorization', `Bearer ${tokenFor(people[who])}`).send(body),
    get: (url) => request(app).get(url).set('Authorization', `Bearer ${tokenFor(people[who])}`),
  });
  const reasonsOf = async (id) => (await WorkItem.findById(id).select('+delayReasons').lean()).delayReasons || [];
  const reel = (postingKey, extra = {}) =>
    ContentPiece.create({
      planId: new mongoose.Types.ObjectId(), topic: `Arr reel ${salt}`, contentType: 'Reel', type: 'Reel', pipeline: 'reel_a', calendar: 'sm',
      rowStatus: 'approved', postingDate: new Date(`${postingKey}T00:00:00.000Z`),
      needsScript: true, needsShoot: true, stagePlan: [], postingOwnerId: people.sm._id, createdById: people.sm._id, ...extra,
    }).then((p) => (pieces.push(p._id), p));

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(env.MONGODB_URI);
    const mk = async (k, role, prefs = []) => {
      people[k] = await Person.create({ name: `Arr ${k} Person`, email: `${k}.${salt}@arr.test`, role, status: 'active', workPreferences: prefs, jobRole: role === 'executive' ? jobRoleFor(prefs) : '' });
    };
    await mk('sm', 'sm_manager');
    await mk('lead', 'creative_lead');
    await mk('writer', 'executive', ['Script']);
    await mk('shooter', 'executive', ['Shoot']);
  });

  afterAll(async () => {
    const ids = (await WorkItem.find({ contentPieceId: { $in: pieces } }).select('_id').lean()).map((w) => w._id);
    await ActivityEvent.deleteMany({ entityId: { $in: [...ids, ...ids.map(String)] } });
    await Submission.deleteMany({ workItemId: { $in: ids } });
    await Notification.deleteMany({ recipient: { $in: Object.values(people).map((p) => p._id) } });
    await WorkItem.deleteMany({ _id: { $in: ids } });
    await ContentPiece.deleteMany({ _id: { $in: pieces } });
    await Person.deleteMany({ email: new RegExp(salt) });
  });

  describe('Approval with no planned deadlines uses the planner rule', () => {
    const keysOf = (docs) => Object.fromEntries(docs.map((d) => [d.stageKey, dateKeyOf(d.deadline)]));
    const info = getPipelineForContent({ contentType: 'Reel', needsScript: true, needsShoot: true });

    it('a reel 7 days out: no step deadline before today (Script moved up to today)', async () => {
      const F = dayKeyFromToday(7);
      const { docs } = await prepareStagesForRow(await reel(F));
      const keys = keysOf(docs);
      for (const [stage, key] of Object.entries(keys)) expect(key >= todayKey(), `${stage} ${key}`).toBe(true);
      expect(keys).toEqual({ Script: todayKey(), Shoot: dayKeyFromToday(2), Edit: dayKeyFromToday(5), Post: F });
      // One function: exactly what the planner gives.
      expect(keys).toEqual(autoDeadlineKeys(F, info, todayKey()));
    });

    it('far enough ahead: the usual offsets; fewer than 2 days left: every step on the publish day', async () => {
      const far = dayKeyFromToday(20);
      expect(keysOf((await prepareStagesForRow(await reel(far))).docs)).toEqual({ Script: dayKeyFromToday(12), Shoot: dayKeyFromToday(15), Edit: dayKeyFromToday(18), Post: far });
      const soon = dayKeyFromToday(1);
      expect(keysOf((await prepareStagesForRow(await reel(soon))).docs)).toEqual({ Script: soon, Shoot: soon, Edit: soon, Post: soon });
    });

    it('a planned deadline is still copied as saved, even when it is now in the past', async () => {
      const F = dayKeyFromToday(7);
      const piece = await reel(F, { stagePlan: [{ stageKey: 'Script', dueDate: dayFromToday(-2), dueDateSource: 'manual' }] });
      const keys = keysOf((await prepareStagesForRow(piece)).docs);
      expect(keys.Script).toBe(dayKeyFromToday(-2));
      expect(keys.Shoot).toBe(dayKeyFromToday(2));
    });
  });

  describe('Arrived late', () => {
    const REASON = { category: 'Delayed by previous step', note: 'The plan was approved after my deadline' };

    it('plan approved after the first step\'s planned deadline: arrived_late with the right days, stored on the late submit', async () => {
      const piece = await reel(dayKeyFromToday(7), {
        stagePlan: [{ stageKey: 'Script', ownerId: people.writer._id, dueDate: dayFromToday(-2), dueDateSource: 'manual' }],
      });
      const steps = await generateStagesForApprovedRow(piece, { _id: people.lead._id, role: 'creative_lead', name: 'Lead' });
      const script = steps.find((s) => s.stageKey === 'Script');
      expect(dateKeyOf(script.deadline)).toBe(dayKeyFromToday(-2));
      expect(String(script.ownerId)).toBe(String(people.writer._id));

      const ctx = await as('writer').get(`/api/work/${script._id}/delay-context`);
      expect(ctx.status).toBe(200);
      expect(ctx.body.data).toMatchObject({ late: true, daysLate: 2, upstream: { kind: 'arrived_late', daysLate: 2 } });

      expect((await as('writer').post(`/api/work/${script._id}/transition`, { toStatus: 'In Progress' })).status).toBe(200);
      const forged = { kind: 'arrived_late', daysLate: 40 };
      const res = await as('writer').post(`/api/work/${script._id}/submit-link`, { links: [DOCS('script')], delayReason: { ...REASON, upstream: forged } });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      const [r] = await reasonsOf(script._id);
      expect(r.upstream).toEqual({ kind: 'arrived_late', daysLate: 2 });
      expect(r.daysLate).toBe(2);
    });

    it('a later step unlocked after its deadline (previous step on time): daysLate = unlock date − deadline', async () => {
      const piece = await reel(dayKeyFromToday(9));
      const base = { workType: 'Reel', contentPieceId: piece._id, departmentId: new mongoose.Types.ObjectId(), estimatedEffortHrs: 1 };
      await WorkItem.create({ ...base, title: `Arr Script ${salt}`, stageKey: 'Script', stageOrder: 1, status: 'Approved', ownerId: people.writer._id, deadline: dayFromToday(-5), approvedAt: new Date(dayFromToday(-5).getTime() + 8 * 3600000) });
      const shoot = await WorkItem.create({
        ...base, title: `Arr Shoot ${salt}`, stageKey: 'Shoot', stageOrder: 2, status: 'In Progress', ownerId: people.shooter._id,
        deadline: dayFromToday(-4), unlockedAt: new Date(dayFromToday(-1).getTime() + 8 * 3600000), startedAt: new Date(),
        rounds: [{ roundNumber: 1, startedAt: new Date(), intervals: [] }],
      });
      const ctx = await as('shooter').get(`/api/work/${shoot._id}/delay-context`);
      expect(ctx.body.data).toMatchObject({ late: true, daysLate: 4, upstream: { kind: 'arrived_late', daysLate: 3 } });
    });

    it('a late previous step still comes first', async () => {
      const piece = await reel(dayKeyFromToday(9));
      const base = { workType: 'Reel', contentPieceId: piece._id, departmentId: new mongoose.Types.ObjectId(), estimatedEffortHrs: 1 };
      // Script due 6 days ago, approved 3 days late; Shoot (due 4 days ago) unlocked then.
      await WorkItem.create({ ...base, title: `Arr Script ${salt}`, stageKey: 'Script', stageOrder: 1, status: 'Approved', ownerId: people.writer._id, deadline: dayFromToday(-6), approvedAt: new Date(dayFromToday(-3).getTime() + 8 * 3600000) });
      const shoot = await WorkItem.create({
        ...base, title: `Arr Shoot ${salt}`, stageKey: 'Shoot', stageOrder: 2, status: 'In Progress', ownerId: people.shooter._id,
        deadline: dayFromToday(-4), unlockedAt: new Date(dayFromToday(-3).getTime() + 8 * 3600000), startedAt: new Date(),
        rounds: [{ roundNumber: 1, startedAt: new Date(), intervals: [] }],
      });
      const ctx = await as('shooter').get(`/api/work/${shoot._id}/delay-context`);
      expect(ctx.body.data.upstream).toEqual({ stageKey: 'Script', ownerName: people.writer.name, daysLate: 3 });
      const res = await as('shooter').post(`/api/work/${shoot._id}/submit-link`, { links: [DRIVE('footage')], delayReason: REASON });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      expect((await reasonsOf(shoot._id))[0].upstream).toEqual({ stageKey: 'Script', ownerName: people.writer.name, daysLate: 3 });
    });

    it('a step that reached its owner on time has no upstream', async () => {
      const piece = await reel(dayKeyFromToday(9));
      const step = await WorkItem.create({
        workType: 'Reel', contentPieceId: piece._id, departmentId: new mongoose.Types.ObjectId(), estimatedEffortHrs: 1,
        title: `Arr Script ${salt}`, stageKey: 'Script', stageOrder: 1, status: 'In Progress', ownerId: people.writer._id, deadline: dayFromToday(-1),
        createdAt: dayFromToday(-3),
      });
      // createdAt is set by timestamps on create: move it back to before the deadline.
      await WorkItem.collection.updateOne({ _id: step._id }, { $set: { createdAt: dayFromToday(-3) } });
      const ctx = await as('writer').get(`/api/work/${step._id}/delay-context`);
      expect(ctx.body.data).toMatchObject({ late: true, daysLate: 1, upstream: null });
    });
  });
});
