import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { env } from '../src/config/env.js';
import { Person } from '../src/modules/people/model.js';
import { WorkItem } from '../src/modules/workItems/model.js';
import { ContentPiece } from '../src/modules/calendar/contentPiece.model.js';
import { getMyWork } from '../src/modules/workItems/service.js';
import { seedReportScenario, day } from './helpers/reportScenario.js';
import { legacyGetMyWork } from './fixtures/legacyMyWork.js';

/**
 * Phase PERF: My Work batches its lock checks and previous-step lookups. For every role, the
 * batched response is the same JSON as the old per-step version (test/fixtures/legacyMyWork.js).
 */

const json = (v) => JSON.parse(JSON.stringify(v));
const settle = () => new Promise((r) => setTimeout(r, 250));

describe('Phase PERF: My Work batched queries return the same data', () => {
  let scenario;
  const extra = { people: [], pieces: [] };

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(env.MONGODB_URI);
    scenario = await seedReportScenario('perf-mw');
    // Roles the report scenario lacks, and the edge cases of the old filters: a locked step whose
    // earlier steps are done (unlocks), a skipped earlier step, a step whose earlier owner is gone.
    const salt = scenario.salt;
    for (const role of ['creative_head', 'production_head', 'executive']) {
      extra.people.push(await Person.create({ name: `PerfMW ${role}`, email: `${role}.${salt}@perf-mw.test`, role, status: 'active' }));
    }
    const [head, prodHead, worker] = extra.people;
    const piece = await ContentPiece.create({ planId: new mongoose.Types.ObjectId(), topic: `PerfMW ${salt}`, contentType: 'Reel', pipeline: 'reel_a', postingDate: day(5), status: 'In Progress' });
    extra.pieces.push(piece._id);
    const step = (stageKey, stageOrder, ownerId, status, more = {}) =>
      WorkItem.create({
        title: `PerfMW ${stageKey} ${salt}`, workType: 'Reel', stageKey, stageOrder, status, contentPieceId: piece._id,
        departmentId: new mongoose.Types.ObjectId(), ownerId, deadline: day(3), estimatedEffortHrs: 1, ...more,
      });
    await step('Script', 1, head._id, 'Approved');
    await step('Shoot', 2, new mongoose.Types.ObjectId(), 'Approved', { isSkipped: true });
    await step('Edit', 3, worker._id, 'Not Started', { isLocked: true });
    await step('Post', 4, prodHead._id, 'Not Started', { isLocked: true });
  });

  afterAll(async () => {
    await WorkItem.deleteMany({ contentPieceId: { $in: extra.pieces } });
    await ContentPiece.deleteMany({ _id: { $in: extra.pieces } });
    await Person.deleteMany({ _id: { $in: extra.people.map((p) => p._id) } });
    await scenario?.cleanup();
  });

  it('every role gets the same JSON from the batched and the old version', async () => {
    const everyone = [...Object.values(scenario.P), ...extra.people];
    const roles = new Set();
    for (const person of everyone) {
      const user = await Person.findById(person._id);
      user.userId = String(user._id);
      roles.add(user.role);
      // The old version unlocks steps with writes it does not await: run it once and let them land,
      // so both versions then read the same stored state.
      await legacyGetMyWork(user);
      await settle();
      const before = json(await legacyGetMyWork(user));
      const after = json(await getMyWork(user));
      expect(after, `${user.role} ${user.name}`).toEqual(before);
    }
    expect([...roles].sort()).toEqual(['admin', 'creative_head', 'creative_lead', 'executive', 'growth_lead', 'production_head', 'sm_manager', 'viewer']);
  }, 60000); // 60 s: runs the old and new code for every person; room for slow or sleeping CI machines

  it('a locked step whose earlier steps are finished or skipped is unlocked and saved', async () => {
    const piece = await ContentPiece.create({ planId: new mongoose.Types.ObjectId(), topic: `PerfMW unlock ${scenario.salt}`, contentType: 'Reel', pipeline: 'reel_a', postingDate: day(5), status: 'In Progress' });
    extra.pieces.push(piece._id);
    const owner = extra.people[2];
    const base = { workType: 'Reel', contentPieceId: piece._id, departmentId: new mongoose.Types.ObjectId(), ownerId: owner._id, deadline: day(3), estimatedEffortHrs: 1 };
    await WorkItem.create({ ...base, title: 'u1', stageKey: 'Script', stageOrder: 1, status: 'Approved' });
    await WorkItem.create({ ...base, title: 'u2', stageKey: 'Shoot', stageOrder: 2, status: 'Not Started', isSkipped: true });
    const locked = await WorkItem.create({ ...base, title: 'u3', stageKey: 'Edit', stageOrder: 3, status: 'Not Started', isLocked: true });
    const stillLocked = await WorkItem.create({ ...base, title: 'u4', stageKey: 'Post', stageOrder: 4, status: 'Not Started', isLocked: true });

    const user = await Person.findById(owner._id);
    user.userId = String(user._id);
    const res = await getMyWork(user);
    const all = [...res.overdue, ...res.today, ...res.thisWeek, ...res.upcoming, ...res.completed];
    const edit = all.find((i) => String(i._id) === String(locked._id));
    const post = all.find((i) => String(i._id) === String(stillLocked._id));
    expect(edit.isLocked).toBe(false);
    expect(edit.unlockedAt).toBeTruthy();
    expect(edit.previousStage).toMatchObject({ stageKey: 'Shoot' });
    expect(post.isLocked).toBe(true);
    await settle();
    expect((await WorkItem.findById(locked._id).lean()).isLocked).toBe(false);
    expect((await WorkItem.findById(stillLocked._id).lean()).isLocked).toBe(true);
  });
});
