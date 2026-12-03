// Shoot, Edit and Design can be submitted without a link ("Shoot done – Submit"): the calendar's
// approver verifies the work in person. Script and Content still need a link; the other submit
// guards are unchanged; approve (with rating) and request changes work on a no-link version, and
// the next step unlocks as before. Disposable test DB, synthetic rows.
import { jobRoleFor } from './fixtures/jobRoles.js';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { connectDB } from '../src/config/db.js';
import { Person } from '../src/modules/people/model.js';
import { CalendarPlan } from '../src/modules/calendar/plan.model.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { WorkItem } from '../src/modules/workItems/model.js';
import { Submission } from '../src/modules/submissions/model.js';
import { Notification } from '../src/modules/notifications/model.js';

const EMAIL = /@no-link-test\.com$/;
const CAL = 'sm';
const MONTH = '2033-03';
const LINK = 'https://drive.google.com/file/d/no-link-test';

describe('Shoot, Edit and Design without a link', () => {
  const P = {};
  const T = {};
  const as = (k) => ({ Authorization: `Bearer ${T[k]}` });
  const rows = {};
  let planId;

  const cleanup = async () => {
    const ids = (await Person.find({ email: EMAIL }).select('_id').lean()).map((p) => p._id);
    const plans = (await CalendarPlan.find({ createdById: { $in: ids } }).select('_id').lean()).map((p) => p._id);
    const steps = (await WorkItem.find({ calendarPlanId: { $in: plans } }).select('_id').lean()).map((w) => w._id);
    await Submission.deleteMany({ workItemId: { $in: steps } });
    await WorkItem.deleteMany({ _id: { $in: steps } });
    await ContentPiece.deleteMany({ planId: { $in: plans } });
    await CalendarPlan.deleteMany({ _id: { $in: plans } });
    await Notification.deleteMany({ recipient: { $in: ids } });
    await Person.deleteMany({ email: EMAIL });
  };
  const step = (key, stageKey) => WorkItem.findOne({ contentPieceId: rows[key], stageKey }).lean();
  const start = (who, id) => request(app).post(`/api/work/${id}/transition`).set(as(who)).send({ toStatus: 'In Progress' });
  const submit = (who, id, body) => request(app).post(`/api/work-items/${id}/submit-link`).set(as(who)).send(body);
  const latest = (id) => Submission.findOne({ workItemId: id, version: { $gt: 0 } }).sort({ version: -1 }).lean();
  const approve = (subId) => request(app).post(`/api/submissions/${subId}/approve`).set(as('lead')).send({ score: 4 });

  beforeAll(async () => {
    await connectDB();
    await cleanup();
    const mk = async (k, role, prefs = []) => {
      P[k] = await Person.create({ name: `NL ${k}`, email: `${k}@no-link-test.com`, role, status: 'active', workPreferences: prefs, jobRole: role === 'executive' ? jobRoleFor(prefs) : '' });
      T[k] = jwt.sign({ userId: String(P[k]._id), email: P[k].email, role }, env.JWT_SECRET, { expiresIn: '1h' });
    };
    await mk('sm', 'sm_manager');
    await mk('lead', 'creative_lead');
    await mk('writer', 'executive', ['Script', 'Content']);
    await mk('shooter', 'executive', ['Shoot']);
    await mk('editor', 'executive', ['Edit']);
    await mk('designer', 'executive', ['Design']);
    await mk('other', 'executive', ['Shoot']);

    const reelOwners = { scriptOwnerId: String(P.writer._id), shootOwnerId: String(P.shooter._id), editOwnerId: String(P.editor._id), postingOwnerId: String(P.sm._id) };
    const res = await request(app).post('/api/calendar-plans/grid/rows').set(as('sm')).send({
      calendar: CAL,
      month: MONTH,
      rows: [
        { clientKey: 'reel', cells: { postingDate: '2033-03-25', topic: 'NL reel', type: 'Reel', typeExact: true, brief: 'Reel brief', ...reelOwners } },
        { clientKey: 'design', cells: { postingDate: '2033-03-26', topic: 'NL design', type: 'Static Post', typeExact: true, workflow: 'Design only', brief: 'Design brief', designOwnerId: String(P.designer._id), postingOwnerId: String(P.sm._id) } },
        { clientKey: 'content', cells: { postingDate: '2033-03-27', topic: 'NL content', type: 'Static Post', typeExact: true, brief: 'Content brief', contentOwnerId: String(P.writer._id), designOwnerId: String(P.designer._id), postingOwnerId: String(P.sm._id) } },
      ],
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    for (const r of res.body.data.results) {
      expect(r.cellErrors, r.clientKey).toEqual({});
      rows[r.clientKey] = r.rowId;
    }
    planId = res.body.data.plan._id;
    expect((await request(app).post(`/api/calendar-plans/${planId}/submit`).set(as('sm'))).status).toBe(200);
    expect((await request(app).post(`/api/calendar-plans/${planId}/review`).set(as('lead')).send({ action: 'approve_all' })).status).toBe(200);
  });
  afterAll(cleanup);

  it('Script and Content still need a link (400)', async () => {
    const script = await step('reel', 'Script');
    expect((await start('writer', script._id)).status).toBe(200);
    const none = await submit('writer', script._id, { links: [] });
    expect([none.status, none.body.error.code]).toEqual([400, 'LINK_REQUIRED']);
    expect((await submit('writer', script._id, {})).body.error.code).toBe('LINK_REQUIRED');
    const content = await step('content', 'Content');
    expect((await start('writer', content._id)).status).toBe(200);
    expect((await submit('writer', content._id, { links: [] })).body.error.code).toBe('LINK_REQUIRED');
    // The Script goes on with a link, as before.
    expect((await submit('writer', script._id, { links: [LINK] })).status).toBe(201);
    expect((await approve((await latest(script._id))._id)).status).toBe(200);
  });

  it('Shoot: other guards unchanged; an invalid link or two links are refused; no link is accepted', async () => {
    const shoot = await step('reel', 'Shoot');
    expect(shoot.isLocked).toBe(false);
    expect((await submit('shooter', shoot._id, {})).body.error.code).toBe('MUST_START_BEFORE_SUBMIT');
    expect((await start('shooter', shoot._id)).status).toBe(200);
    // Not the owner: the existing answer (404 for a worker outside the post, the isolation rule).
    expect([403, 404]).toContain((await submit('other', shoot._id, {})).status);
    const bad = await submit('shooter', shoot._id, { links: ['not a link'] });
    expect([bad.status, bad.body.error.code]).toEqual([400, 'INVALID_OUTPUT_URL']);
    const two = await submit('shooter', shoot._id, { links: [LINK, `${LINK}-2`] });
    expect([two.status, two.body.error.code]).toEqual([400, 'ONE_LINK_ONLY']);

    const ok = await submit('shooter', shoot._id, { links: [], note: 'Footage on the studio drive' });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    const after = await WorkItem.findById(shoot._id).lean();
    expect(after.status).toBe('Feedback');
    const v = await latest(shoot._id);
    expect(v).toMatchObject({ status: 'submitted', kind: 'link', version: 1, fileUrl: '', linkUrl: '', notes: 'Footage on the studio drive' });
    expect(v.files).toHaveLength(0);
    // Waiting for approval: a second submit is refused as before.
    expect((await submit('shooter', shoot._id, {})).body.error.code).toBe('SUBMISSION_AWAITING_REVIEW');

    // The approver approves it with a rating; the Edit step unlocks.
    const res = await approve(v._id);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((await WorkItem.findById(shoot._id).lean()).status).toBe('Approved');
    expect((await step('reel', 'Edit')).isLocked).toBe(false);
  });

  it('Edit: no link, changes requested, rework, no link again, approved; Post unlocks', async () => {
    const edit = await step('reel', 'Edit');
    expect((await start('editor', edit._id)).status).toBe(200);
    expect((await submit('editor', edit._id, { links: [] })).status).toBe(201);
    const v1 = await latest(edit._id);
    const back = await request(app).post(`/api/submissions/${v1._id}/request-revision`).set(as('lead')).send({ comment: 'Tighten the intro', rootCause: 'Technical error' });
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    // Rework must be started first, then the same no-link submit.
    expect((await submit('editor', edit._id, {})).status).toBe(409);
    expect((await start('editor', edit._id)).status).toBe(200);
    expect((await submit('editor', edit._id, {})).status).toBe(201);
    const v2 = await latest(edit._id);
    expect(v2.version).toBe(2);
    expect((await approve(v2._id)).status).toBe(200);
    expect((await step('reel', 'Post')).isLocked).toBe(false);
  });

  it('Design: 21 links refused; no link accepted and approved; Post unlocks', async () => {
    const design = await step('design', 'Design');
    expect((await start('designer', design._id)).status).toBe(200);
    const many = await submit('designer', design._id, { links: Array.from({ length: 21 }, (_, i) => `${LINK}-${i}`) });
    expect(many.status).toBe(400);
    expect((await submit('designer', design._id, { links: ['ftp://x'] })).body.error.code).toBe('INVALID_OUTPUT_URL');
    expect((await submit('designer', design._id, { links: [] })).status).toBe(201);
    expect((await approve((await latest(design._id))._id)).status).toBe(200);
    expect((await step('design', 'Post')).isLocked).toBe(false);
  });

  it('readers handle a no-link version: Work Detail, handoff to Post, Review Hub history', async () => {
    const edit = await step('reel', 'Edit');
    const detail = await request(app).get(`/api/work/${edit._id}`).set(as('lead'));
    expect(detail.status).toBe(200);
    expect(detail.body.data.approvedOutput).toMatchObject({ version: 2, items: [] });
    const post = await step('reel', 'Post');
    const postDetail = await request(app).get(`/api/work/${post._id}`).set(as('sm'));
    expect(postDetail.status).toBe(200);
    const fromEdit = (postDetail.body.data.handoff || []).find((e) => e.stageKey === 'Edit');
    expect(fromEdit).toMatchObject({ version: 2, items: [] });
    const hub = await request(app).get(`/api/review-hub/steps/${edit._id}/timeline`).set(as('lead'));
    expect(hub.status).toBe(200);
    const events = Array.isArray(hub.body.data) ? hub.body.data : hub.body.data.events || hub.body.data.timeline || [];
    const submitted = events.filter((e) => e.kind === 'submitted');
    expect(submitted.length).toBe(2);
    expect(submitted.every((e) => e.noLink === true)).toBe(true);
  });
});
