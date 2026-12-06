// Reports engine (R4): the person-only quality block on GET /api/reports/v2 — ratings (one per
// step, 3-rating minimum for the average and the distribution) and first-pass approval over that
// person's live steps on the report's works. Never returned for everyone. Part of the date run.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { app } from '../src/server.js';
import { env } from '../src/config/env.js';
import { WorkItem } from '../src/modules/workItems/model.js';
import { Rating, Submission } from '../src/modules/submissions/model.js';
import { seedReportScenario, D, key } from './helpers/reportScenario.js';

const tokenFor = (u) => jwt.sign({ userId: String(u._id), role: u.role }, env.JWT_SECRET, { expiresIn: '1h' });

describe(`Reports API: person-only quality block (TZ=${process.env.TZ || 'unset'})`, () => {
  let S;
  const get = (who, url) => request(app).get(url).set('Authorization', `Bearer ${tokenFor(S.P[who])}`);
  const month = (extra = '') => `/api/reports/v2?period=month&date=${key(D)}${extra}`;
  const rate = (step, score) =>
    Rating.create({
      submissionId: new mongoose.Types.ObjectId(),
      workItemId: S.steps[step]._id,
      stageKey: S.steps[step].stageKey,
      workerId: S.steps[step].ownerId,
      raterId: S.P.lead._id,
      score,
    });

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGODB_URI);
    S = await seedReportScenario('rptq');
  }, 60000);
  afterAll(async () => {
    if (S) {
      await Rating.deleteMany({ workItemId: { $in: Object.values(S.steps).map((s) => s._id) } });
      await S.cleanup();
    }
  }, 60000);

  it('everyone: no quality block (no per-person comparisons)', async () => {
    const res = await get('admin', month());
    expect(res.status).toBe(200);
    expect(res.body.data).not.toHaveProperty('quality');
    // The rework card's first pass for everyone is one team figure, never one per person.
    expect(JSON.stringify(res.body.data)).not.toMatch(/averageRating|firstPassCount|reworkDetails|coaching/);
  });

  it('one person, fewer than 3 ratings: count only, no average and no distribution; first pass over finished review steps', async () => {
    await rate('R1-late-writer.Script', 4);
    await rate('R10-other-content.Content', 5);
    const q = (await get('admin', month(`&person=${S.P.writer._id}`))).body.data.quality;
    // The writer's live steps this month: R1 Script and R10 Content (approved, first time), R11
    // Script (in progress, not counted for first pass); R5 Script is skipped.
    expect(q).toEqual({ ratingsCount: 2, averageRating: null, ratingDistribution: null, firstPassRate: 100, firstPassCount: 2, firstPassBase: 2 });
  });

  it('3 or more ratings: the average and the distribution; changes requested breaks first pass', async () => {
    await rate('R11-late-plan.Script', 3);
    // Rework release: first pass is the rework engine's rule, one source: a version sent back.
    // Version 1 was sent back, version 2 approved (the legacy revisions counter alone no longer decides).
    const step = S.steps['R10-other-content.Content'];
    await Submission.collection.updateOne({ workItemId: step._id, version: 1 }, { $set: { version: 2 } });
    await Submission.collection.insertOne({
      workItemId: step._id, contentPieceId: step.contentPieceId, stageKey: 'Content', version: 1, kind: 'link', status: 'changes_requested',
      submittedById: step.ownerId, submittedAt: new Date(), reviewedById: S.P.lead._id, reviewedAt: new Date(), versionToken: `rq-${step._id}`,
      changeRequest: { rootCause: 'Technical error', comment: 'Fix the typo', ownerId: step.ownerId },
    });
    const q = (await get('admin', month(`&person=${S.P.writer._id}`))).body.data.quality;
    expect(q.ratingsCount).toBe(3);
    expect(q.averageRating).toBe(4);
    expect(q.ratingDistribution).toEqual([
      { score: 1, count: 0 },
      { score: 2, count: 0 },
      { score: 3, count: 1 },
      { score: 4, count: 1 },
      { score: 5, count: 1 },
    ]);
    expect([q.firstPassRate, q.firstPassCount, q.firstPassBase]).toEqual([50, 1, 2]);
  });

  it('follows the report: one calendar narrows it; another person has their own block', async () => {
    const ads = (await get('admin', month(`&person=${S.P.writer._id}&calendar=ads`))).body.data.quality;
    // Only R11 (Ads) is left: one rating, Script still in progress.
    expect(ads).toMatchObject({ ratingsCount: 1, averageRating: null, firstPassRate: null, firstPassBase: 0 });
    const designer = (await get('admin', month(`&person=${S.P.designer._id}`))).body.data.quality;
    expect(designer.ratingsCount).toBe(0);
    expect(designer.averageRating).toBeNull();
  });

  it('an executive gets their own block with person=self; the same figures as a manager sees', async () => {
    const own = await get('writer', month(`&person=${S.P.writer._id}`));
    expect(own.status).toBe(200);
    const theirs = (await get('sm', month(`&person=${S.P.writer._id}`))).body.data.quality;
    expect(own.body.data.quality).toEqual(theirs);
    expect((await get('writer', month())).status).toBe(404);
  });
});
