// Dashboard Planned work (API): the read-only plannedWork field on GET /api/dashboard/v2: the works
// going live in the month (IST day), their status, the calendar filter and who can see it.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { monthKeyInAppTz, todayKey } from '@mmp/shared';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { CalendarPlan } from '../src/modules/calendar/plan.model.js';
import { WorkItem } from '../src/modules/workItems/model.js';
import { Person } from '../src/modules/people/model.js';
import { plannedWorkOf } from '../src/modules/reports/dashboardV2.service.js';

const tokenFor = (u) => jwt.sign({ userId: String(u._id), role: u.role }, env.JWT_SECRET, { expiresIn: '1h' });
const salt = `rd-${Date.now()}-${Math.round(Math.random() * 1e6)}`;

describe('Dashboard: plannedWork', () => {
  const P = {};
  const R = {};
  const plans = {};
  const pieceIds = [];
  const stepIds = [];
  const get = (who, url) => request(app).get(url).set('Authorization', `Bearer ${tokenFor(P[who])}`);
  const ours = (list) => list.filter((w) => pieceIds.some((id) => String(id) === w.id));

  async function row(name, { postingDate, rowStatus = 'approved', contentType = 'Static Post', hasPostStage = true, plan = null, calendar = 'sm', extra = {} }, steps = []) {
    const fields = {
      topic: `RD ${name} ${salt}`, contentType, pipeline: 'design', calendar, rowStatus, hasPostStage, postingDate: new Date(postingDate),
      status: 'In Progress', stagesGenerated: steps.length > 0, ...extra,
    };
    // Plan-less rows are written raw, as old data is (the model requires a plan).
    const piece = plan
      ? await ContentPiece.create({ ...fields, planId: plans[plan]._id })
      : { _id: (await ContentPiece.collection.insertOne({ ...fields, planId: null, createdAt: new Date(), updatedAt: new Date() })).insertedId };
    R[name] = piece;
    pieceIds.push(piece._id);
    let order = 1;
    for (const s of steps) {
      const doc = await WorkItem.create({
        title: `RD ${name} ${s.stage} ${salt}`, workType: contentType, stageKey: s.stage, stageOrder: order, status: s.status || 'Not Started',
        isSkipped: Boolean(s.skipped), isLocked: Boolean(s.locked), reviewRequired: s.stage !== 'Post', contentPieceId: piece._id, calendar,
        departmentId: new mongoose.Types.ObjectId(), ownerId: P.designer._id, deadline: new Date(s.due || postingDate), dueDate: new Date(s.due || postingDate), estimatedEffortHrs: 1,
        startedAt: s.started ? new Date(s.started) : null,
      });
      stepIds.push(doc._id);
      order += 1;
    }
    return piece;
  }

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGODB_URI);
    const roles = [['admin', 'admin'], ['viewer', 'viewer'], ['head', 'creative_head'], ['lead', 'creative_lead'], ['sm', 'sm_manager'], ['designer', 'executive']];
    for (const [k, role] of roles) {
      P[k] = await Person.create({ name: `RD ${k} ${salt.slice(-6)}`, email: `${k}.${salt}@rd-dash.test`, role, status: 'active', phone: '+919833333333' });
    }
    plans.mar = await CalendarPlan.create({
      code: `RD-MAR-${salt}`, title: `RD March plan ${salt}`, calendar: 'sm', kind: 'monthly', status: 'Approved',
      periodStart: new Date('2027-03-01T00:00:00Z'), periodEnd: new Date('2027-03-31T23:59:59.999Z'), createdById: P.sm._id, submittedAt: new Date('2027-02-20T06:00:00Z'),
    });

    // March 2027 (IST): status cases.
    await row('posted', { postingDate: '2027-03-05T00:00:00Z', plan: 'mar' }, [{ stage: 'Design', status: 'Approved' }, { stage: 'Post', status: 'Published' }]);
    await row('handover', { postingDate: '2027-03-06T00:00:00Z', plan: 'mar', contentType: 'Poster', hasPostStage: false }, [{ stage: 'Design', status: 'Approved' }]);
    await row('started', { postingDate: '2027-03-07T00:00:00Z', plan: 'mar' }, [{ stage: 'Design', status: 'In Progress', started: '2027-03-02T06:00:00Z' }, { stage: 'Post', locked: true }]);
    await row('fresh', { postingDate: '2027-03-08T00:00:00Z', plan: 'mar' }, [{ stage: 'Design' }, { stage: 'Post', locked: true }]);
    // A skipped step that had started does not make the work started; a skipped Post leaves the Design as the last step.
    await row('skipped-start', { postingDate: '2027-03-09T00:00:00Z', plan: 'mar' }, [{ stage: 'Content', status: 'In Progress', skipped: true }, { stage: 'Design' }]);
    await row('skipped-post', { postingDate: '2027-03-10T00:00:00Z', plan: 'mar' }, [{ stage: 'Design', status: 'Approved' }, { stage: 'Post', skipped: true }]);
    // Waiting for plan approval: planned, nothing started.
    await row('submitted', { postingDate: '2027-03-11T00:00:00Z', plan: 'mar', rowStatus: 'submitted' });
    // A draft is not planned.
    await row('draft', { postingDate: '2027-03-12T00:00:00Z', plan: 'mar', rowStatus: 'draft' });
    // IST midnight: 28 Feb 18:30Z is 1 March IST (in); 31 March 18:30Z is 1 April IST (out); 18:29Z is still 31 March.
    await row('first-minute', { postingDate: '2027-02-28T18:30:00Z' }, [{ stage: 'Design' }]);
    await row('last-minute', { postingDate: '2027-03-31T18:29:00Z' }, [{ stage: 'Design' }]);
    await row('april-first', { postingDate: '2027-03-31T18:30:00Z', plan: 'mar' }, [{ stage: 'Design' }]);
    // Another calendar.
    await row('ads', { postingDate: '2027-03-13T00:00:00Z', calendar: 'ads' }, [{ stage: 'Design' }]);
    // This month (IST), for the HTTP response.
    await row('this-month', { postingDate: `${todayKey(new Date())}T06:00:00Z` }, [{ stage: 'Design' }]);
  }, 60000);

  afterAll(async () => {
    await WorkItem.deleteMany({ _id: { $in: stepIds } });
    await ContentPiece.deleteMany({ _id: { $in: pieceIds } });
    await CalendarPlan.deleteMany({ _id: { $in: Object.values(plans).map((p) => p._id) } });
    await Person.deleteMany({ _id: { $in: Object.values(P).map((p) => p._id) } });
  }, 60000);

  describe('plannedWork', () => {
    it('one item per planned work going live in the month, with id, title, type, go-live day and status', async () => {
      const list = ours(await plannedWorkOf('2027-03'));
      const byName = Object.fromEntries(Object.entries(R).map(([name, piece]) => [name, list.find((w) => w.id === String(piece._id))]));
      expect(byName.posted).toEqual({ id: String(R.posted._id), title: `RD posted ${salt}`, type: 'Static Post', goLiveDate: '2027-03-05', status: 'done' });
      expect(byName.handover.status).toBe('done');
      expect(byName.started.status).toBe('in_progress');
      expect(byName.fresh.status).toBe('not_done');
      expect(byName['skipped-start'].status).toBe('not_done');
      expect(byName['skipped-post'].status).toBe('done');
      expect(byName.submitted.status).toBe('not_done');
      expect(byName.draft).toBeUndefined();
      // Sorted by go-live day.
      const days = list.map((w) => w.goLiveDate);
      expect(days).toEqual([...days].sort());
    });

    it('groups by the IST day: midnight IST on the 1st and the last minute of the month', async () => {
      const mar = ours(await plannedWorkOf('2027-03'));
      const apr = ours(await plannedWorkOf('2027-04'));
      const find = (list, name) => list.find((w) => w.id === String(R[name]._id));
      expect(find(mar, 'first-minute').goLiveDate).toBe('2027-03-01');
      expect(find(mar, 'last-minute').goLiveDate).toBe('2027-03-31');
      // In the March plan, but it goes live on 1 April IST: April's planned work, not March's.
      expect(find(mar, 'april-first')).toBeUndefined();
      expect(find(apr, 'april-first').goLiveDate).toBe('2027-04-01');
      expect(find(ours(await plannedWorkOf('2027-02')), 'first-minute')).toBeUndefined();
    });

    it('follows the calendar filter', async () => {
      const ads = ours(await plannedWorkOf('2027-03', { calendar: 'ads' }));
      expect(ads.map((w) => w.id)).toEqual([String(R.ads._id)]);
      const sm = ours(await plannedWorkOf('2027-03', { calendar: 'sm' }));
      expect(sm.map((w) => w.id)).not.toContain(String(R.ads._id));
      expect(sm.length).toBeGreaterThan(5);
    });

    it('HTTP: in the dashboard response for every role that opens the dashboard (Viewer included); Executive 404', async () => {
      const month = monthKeyInAppTz(new Date());
      for (const who of ['admin', 'viewer', 'head', 'lead', 'sm']) {
        const res = await get(who, `/api/dashboard/v2?month=${month}`);
        expect(res.status, who).toBe(200);
        expect(Array.isArray(res.body.data.plannedWork), who).toBe(true);
        const mine = res.body.data.plannedWork.find((w) => w.id === String(R['this-month']._id));
        expect(mine, who).toEqual({ id: String(R['this-month']._id), title: `RD this-month ${salt}`, type: 'Static Post', goLiveDate: todayKey(new Date()), status: 'not_done' });
        for (const w of res.body.data.plannedWork) expect(Object.keys(w).sort()).toEqual(['goLiveDate', 'id', 'status', 'title', 'type']);
      }
      expect((await get('designer', '/api/dashboard/v2')).status).toBe(404);
      const ads = await get('admin', `/api/dashboard/v2?month=${month}&calendar=ads`);
      expect(ads.body.data.plannedWork.map((w) => w.id)).not.toContain(String(R['this-month']._id));
    });
  });
});
