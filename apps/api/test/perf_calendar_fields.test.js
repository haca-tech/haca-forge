import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';
import { Person } from '../src/modules/people/model.js';
import { getCalendarWorkItems, CALENDAR_STEP_FIELDS } from '../src/modules/workItems/service.js';
import { seedReportScenario, day } from './helpers/reportScenario.js';
import { legacyGetCalendarWorkItems } from './fixtures/legacyCalendar.js';

/**
 * Phase PERF: GET /api/work/calendar sends only the step fields the calendar page reads. Every one
 * of those fields (and the publish dates) has the same value as before, for every role.
 */

const json = (v) => JSON.parse(JSON.stringify(v));
const SHOWN = [...CALENDAR_STEP_FIELDS, 'isOverdue', 'isIndividual', 'awaitingReview'];
const shown = (item) => {
  if (item.isPublishEvent) return item;
  const out = {};
  for (const f of SHOWN) if (item[f] !== undefined) out[f] = item[f];
  return out;
};

describe('Phase PERF: calendar sends only the fields it shows', () => {
  let scenario;

  beforeAll(async () => {
    if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGODB_URI);
    scenario = await seedReportScenario('perf-cal');
  });
  afterAll(async () => {
    await scenario?.cleanup();
  });

  it('every role: the same items in the same order, with the same values for the fields shown', async () => {
    const range = { start: day(-60).toISOString(), end: day(30).toISOString() };
    for (const [key, person] of Object.entries(scenario.P)) {
      const user = await Person.findById(person._id);
      user.userId = String(user._id);
      for (const filters of [range, { ...range, calendar: 'sm' }, {}]) {
        const before = json(await legacyGetCalendarWorkItems({ ...filters }, user));
        const after = json(await getCalendarWorkItems({ ...filters }, user));
        expect(after.map((i) => i._id), key).toEqual(before.map((i) => i._id));
        expect(after, key).toEqual(before.map(shown));
      }
    }
  });

  it('a step carries no fields beyond those the page reads', async () => {
    const admin = await Person.findById(scenario.P.admin._id);
    const items = json(await getCalendarWorkItems({ start: day(-60).toISOString(), end: day(30).toISOString() }, admin));
    const steps = items.filter((i) => !i.isPublishEvent);
    expect(steps.length).toBeGreaterThan(0);
    for (const step of steps) for (const k of Object.keys(step)) expect(SHOWN).toContain(k);
  });
});
