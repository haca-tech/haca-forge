// The reports-engine test scenario (R1), relative to today (IST) so it never turns into a time bomb
// (CLOCK_SHIFT_DAYS). Two calendars (SM, Ads), reels and designs, one late writer causing delays
// downstream, one approval wait (decided) and one still waiting, one blocked step, a non-postable
// design, a non-postable "Other" whose final step is not Design, a skipped step, a draft row, a
// submitted (not approved) row and a plan approved after the first step's deadline.
//
// All rows publish on D = today - 20, so the week, month and year of D contain every row.
import mongoose from 'mongoose';
import { addDaysKey, keyToStoredDate, todayKey } from '@mmp/shared';
import { Person } from '../../src/modules/people/model.js';
import { WorkItem } from '../../src/modules/workItems/model.js';
import { Submission } from '../../src/modules/submissions/model.js';
import { ContentPiece } from '../../src/modules/calendar/contentPiece.model.js';
import { CalendarPlan } from '../../src/modules/calendar/plan.model.js';
import { Blocker } from '../../src/modules/blockers/model.js';

export const D = -20;
/** 'YYYY-MM-DD' (IST) n days from today. */
export const key = (n) => addDaysKey(todayKey(), n);
/** A deadline / posting date: the stored date of that IST day. */
export const day = (n) => keyToStoredDate(key(n));
/** A moment in the middle of that IST day (11:30 IST). */
export const at = (n) => new Date(keyToStoredDate(key(n)).getTime() + 6 * 3600000);

export async function seedReportScenario(tag) {
  const salt = `${tag}-${Date.now()}-${Math.round(Math.random() * 1e6)}`;
  const email = (k) => `${k}.${salt}@rpt-scenario.test`;
  const P = {};
  const people = [
    ['admin', 'admin'], ['viewer', 'viewer'], ['sm', 'sm_manager'], ['lead', 'creative_lead'], ['lead2', 'growth_lead'],
    ['writer', 'executive'], ['writer2', 'executive'], ['video', 'executive'], ['editor', 'executive'], ['designer', 'executive'], ['other', 'executive'],
  ];
  for (const [k, role] of people) {
    P[k] = await Person.create({ name: `Rpt ${k} ${salt.slice(-6)}`, email: email(k), role, status: 'active', phone: '+919800000000' });
  }
  const dept = new mongoose.Types.ObjectId();
  const monthStart = keyToStoredDate(`${key(D).slice(0, 7)}-01`);
  const monthEnd = new Date(Date.UTC(Number(key(D).slice(0, 4)), Number(key(D).slice(5, 7)), 0, 23, 59, 59, 999));
  const plan = async (calendar, approvedAt) =>
    CalendarPlan.create({
      code: `RPT-${calendar}-${salt}`, title: `Rpt plan ${calendar} ${salt}`, calendar, kind: 'monthly', status: 'Approved',
      periodStart: monthStart, periodEnd: monthEnd, createdById: P.sm._id, submittedAt: at(D - 30), approvedAt,
    });
  const plans = { sm: await plan('sm', at(D - 28)), ads: await plan('ads', at(D - 28)) };

  const rows = {};
  const steps = {};
  /**
   * One row and its steps. Each step: { stage, owner, status, due, unlocked, started, submitted,
   * approved, posted, locked, skipped, awaiting, created, blockedSince, reason }, offsets in days from today.
   */
  async function row(name, { calendar, contentType, pipeline, rowStatus = 'approved', hasPostStage = true, publish = D }, list = []) {
    const piece = await ContentPiece.create({
      planId: plans[calendar]._id, topic: `Rpt ${name} ${salt}`, contentType, pipeline, calendar, rowStatus, hasPostStage,
      postingDate: day(publish), status: 'In Progress', stagesGenerated: list.length > 0,
    });
    rows[name] = piece;
    let order = 1;
    for (const s of list) {
      const isPost = s.stage === 'Post';
      const finished = s.status === 'Approved' || s.status === 'Published';
      const doc = await WorkItem.create({
        title: `Rpt ${name} ${s.stage} ${salt}`, workType: contentType, stageKey: s.stage, stageOrder: order, status: s.status,
        isLocked: Boolean(s.locked), isSkipped: Boolean(s.skipped), reviewRequired: !isPost, contentPieceId: piece._id, calendar,
        departmentId: dept, ownerId: P[s.owner]._id, deadline: day(s.due), dueDate: day(s.due), estimatedEffortHrs: 1,
        unlockedAt: s.unlocked !== undefined ? at(s.unlocked) : null,
        startedAt: s.started !== undefined ? at(s.started) : null,
        submittedAt: s.submitted !== undefined ? at(s.submitted) : null,
        approvedAt: s.approved !== undefined ? at(s.approved) : null,
        postedAt: s.posted !== undefined ? at(s.posted) : null,
        rounds: s.submitted !== undefined && !isPost
          ? [{ roundNumber: 1, startedAt: at(s.started ?? s.submitted), submittedAt: at(s.submitted), decision: finished ? 'approved' : null, intervals: [] }]
          : s.started !== undefined ? [{ roundNumber: 1, startedAt: at(s.started), intervals: [] }] : [],
        delayReasons: s.reason ? [{ version: 1, kind: isPost ? 'post' : 'submission', category: s.reason, note: `Reason note for ${s.stage} step`, daysLate: 1, submittedById: P[s.owner]._id, at: at(s.submitted ?? s.posted) }] : [],
      });
      // Steps are created when their row is approved (the plans were approved on D - 28), unless the
      // step says otherwise (R11: the plan approved after Script's deadline).
      await WorkItem.collection.updateOne({ _id: doc._id }, { $set: { createdAt: at(s.created ?? D - 28) } });
      if (s.submitted !== undefined && !isPost) {
        await Submission.create({
          workItemId: doc._id, contentPieceId: piece._id, stageKey: s.stage, version: 1, kind: 'link', linkUrl: `https://drive.google.com/file/d/rpt-${salt}-${name}-${s.stage}/view`,
          status: s.awaiting ? 'submitted' : finished ? 'approved' : 'changes_requested', submittedById: P[s.owner]._id, submittedAt: at(s.submitted),
          reviewedById: finished ? P[calendar === 'ads' ? 'lead2' : 'lead']._id : null, reviewedAt: finished ? at(s.approved) : null,
        });
      }
      if (s.blockedSince !== undefined) {
        await Blocker.create({ workItemId: doc._id, blockedById: P[s.owner]._id, reason: 'Waiting for data', notes: 'Footage drive is missing', status: 'Active', blockedAt: at(s.blockedSince) });
      }
      steps[`${name}.${s.stage}`] = doc;
      order += 1;
    }
    return piece;
  }

  // R1 (SM reel): the writer is 3 days late; Shoot, Edit and Post are late because of it.
  await row('R1-late-writer', { calendar: 'sm', contentType: 'Reel', pipeline: 'reel_a' }, [
    { stage: 'Script', owner: 'writer', status: 'Approved', due: D - 8, started: D - 9, submitted: D - 5, approved: D - 5, reason: 'Technical issue' },
    { stage: 'Shoot', owner: 'video', status: 'Approved', due: D - 6, unlocked: D - 5, started: D - 5, submitted: D - 3, approved: D - 3, reason: 'Delayed by previous step' },
    { stage: 'Edit', owner: 'editor', status: 'Approved', due: D - 4, unlocked: D - 3, started: D - 3, submitted: D - 2, approved: D - 2, reason: 'Delayed by previous step' },
    { stage: 'Post', owner: 'sm', status: 'Published', due: D, unlocked: D - 2, posted: D + 1, reason: 'Delayed by previous step' },
  ]);
  // R2 (SM static post): the design was handed in on time and waited 3 days for approval.
  await row('R2-approval-wait', { calendar: 'sm', contentType: 'Static Post', pipeline: 'design' }, [
    { stage: 'Design', owner: 'designer', status: 'Approved', due: D - 3, started: D - 6, submitted: D - 4, approved: D - 1 },
    { stage: 'Post', owner: 'sm', status: 'Published', due: D, unlocked: D - 1, posted: D },
  ]);
  // R3 (Ads reel): Shoot is blocked and overdue.
  await row('R3-blocked', { calendar: 'ads', contentType: 'Reel', pipeline: 'reel_a' }, [
    { stage: 'Script', owner: 'writer2', status: 'Approved', due: -10, started: -12, submitted: -11, approved: -11 },
    { stage: 'Shoot', owner: 'video', status: 'Blocked', due: -2, unlocked: -11, started: -10, blockedSince: -3 },
    { stage: 'Edit', owner: 'editor', status: 'Not Started', due: 2, locked: true },
    { stage: 'Post', owner: 'sm', status: 'Not Started', due: 4, locked: true },
  ]);
  // R4 (Ads print poster, non-postable): handed over when Design is approved.
  await row('R4-print-poster', { calendar: 'ads', contentType: 'Poster', pipeline: 'design', hasPostStage: false }, [
    { stage: 'Design', owner: 'designer', status: 'Approved', due: D - 2, started: D - 5, submitted: D - 3, approved: D - 2 },
  ]);
  // R5 (SM reel): Script skipped, Shoot in progress and on track.
  await row('R5-skipped-script', { calendar: 'sm', contentType: 'Reel', pipeline: 'reel_a' }, [
    { stage: 'Script', owner: 'writer', status: 'Not Started', due: D - 8, skipped: true },
    { stage: 'Shoot', owner: 'video', status: 'In Progress', due: 3, unlocked: -4, started: -3 },
    { stage: 'Edit', owner: 'editor', status: 'Not Started', due: 5, locked: true },
    { stage: 'Post', owner: 'sm', status: 'Not Started', due: 6, locked: true },
  ]);
  // R6 (Ads carousel): the design is waiting for approval for 3 days (not past its due day).
  await row('R6-waiting', { calendar: 'ads', contentType: 'Carousel Post', pipeline: 'design' }, [
    { stage: 'Design', owner: 'designer', status: 'Feedback', due: 2, started: -5, submitted: -3, awaiting: true },
    { stage: 'Post', owner: 'sm', status: 'Not Started', due: 4, locked: true },
  ]);
  // R7 (SM reel): a draft row, never counted.
  await row('R7-draft', { calendar: 'sm', contentType: 'Reel', pipeline: 'reel_a', rowStatus: 'draft' });
  // R8 (SM static post): submitted, not approved yet.
  await row('R8-submitted', { calendar: 'sm', contentType: 'Static Post', pipeline: 'design', rowStatus: 'submitted' });
  // R9 (SM story): approved, nothing started.
  await row('R9-not-started', { calendar: 'sm', contentType: 'Story', pipeline: 'design' }, [
    { stage: 'Design', owner: 'designer', status: 'Not Started', due: 5 },
    { stage: 'Post', owner: 'sm', status: 'Not Started', due: 6, locked: true },
  ]);
  // R10 (SM "Other", non-postable, Content only): its final step is approved.
  await row('R10-other-content', { calendar: 'sm', contentType: 'Other', pipeline: 'design', hasPostStage: false }, [
    { stage: 'Content', owner: 'writer', status: 'Approved', due: D - 1, started: D - 3, submitted: D - 2, approved: D - 1 },
  ]);
  // R11 (Ads reel): the plan was approved after Script's deadline (Script created 2 days late).
  await row('R11-late-plan', { calendar: 'ads', contentType: 'Reel', pipeline: 'reel_a' }, [
    { stage: 'Script', owner: 'writer', status: 'In Progress', due: -4, created: -2, started: -2 },
    { stage: 'Shoot', owner: 'video', status: 'Not Started', due: 3, locked: true },
    { stage: 'Edit', owner: 'editor', status: 'Not Started', due: 5, locked: true },
    { stage: 'Post', owner: 'sm', status: 'Not Started', due: 7, locked: true },
  ]);

  const cleanup = async () => {
    const pieceIds = Object.values(rows).map((r) => r._id);
    const stepIds = (await WorkItem.find({ contentPieceId: { $in: pieceIds } }).select('_id').lean()).map((s) => s._id);
    await Blocker.deleteMany({ workItemId: { $in: stepIds } });
    await Submission.deleteMany({ workItemId: { $in: stepIds } });
    await WorkItem.deleteMany({ _id: { $in: stepIds } });
    await ContentPiece.deleteMany({ _id: { $in: pieceIds } });
    await CalendarPlan.deleteMany({ _id: { $in: Object.values(plans).map((p) => p._id) } });
    await Person.deleteMany({ email: new RegExp(`${salt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}@rpt-scenario\\.test$`) });
  };
  return { P, rows, steps, plans, salt, cleanup };
}
