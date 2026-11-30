// The browser runs the same validator as the API (@mmp/shared validatePlanRows), against the same
// fixture the API tests use (packages/shared/fixtures/plan-row-cases.js): same codes everywhere.
import { describe, it, expect } from 'vitest';
import { validatePlanRows, todayKey } from '@mmp/shared';
import { CASES, CONTEXT, pairsOf } from '../../../../../../packages/shared/fixtures/plan-row-cases.js';
import { validateRowSteps, buildDefaultSteps, applyPostingDateChange, setStepDueDate } from '../planRowSteps';

describe('Shared validator in the browser', () => {
  for (const c of CASES) {
    it(c.name, () => {
      const res = validatePlanRows(c.rows, { ...CONTEXT, ...(c.ctx || {}) });
      expect(pairsOf(res.errors)).toEqual(pairsOf(c.errors.map(([field, code]) => ({ field, code }))));
      expect(pairsOf(res.warnings)).toEqual(pairsOf(c.warnings.map(([field, code]) => ({ field, code }))));
      if (c.messageIncludes) expect(res.warnings.map((w) => w.message).join(' ')).toContain(c.messageIncludes);
    });
  }
});

describe('Row form checks use the shared rules', () => {
  const addDays = (n: number) => {
    const d = new Date(`${todayKey()}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };

  it('automatic deadlines never fall before today, also after a posting date change', () => {
    const soon = addDays(3);
    const steps = buildDefaultSteps('Reel', true, true, soon, []);
    expect(steps.every((s) => s.dueDate >= todayKey())).toBe(true);
    expect(validateRowSteps({ steps, postingDate: soon, type: 'Reel', needsShoot: true, sourceVideoLink: '' }).errors).toEqual({});
    const moved = applyPostingDateChange(buildDefaultSteps('Reel', true, true, addDays(30), []), addDays(2));
    expect(moved.every((s) => s.dueDate >= todayKey())).toBe(true);
    expect(moved.map((s) => s.dueDate)).toEqual([...moved.map((s) => s.dueDate)].sort());
  });

  it('a hand-set deadline is kept, and checked', () => {
    const steps = setStepDueDate(buildDefaultSteps('Reel', true, true, addDays(30), []), 'Script', addDays(-1));
    const moved = applyPostingDateChange(steps, addDays(25));
    expect(moved.find((s) => s.stageKey === 'Script')?.dueDate).toBe(addDays(-1));
    const { errors } = validateRowSteps({ steps: moved, postingDate: addDays(25), type: 'Reel', needsShoot: true, sourceVideoLink: '' });
    expect(errors.Script).toMatch(/^Script deadline .+ is in the past\.$/);
  });

  it('equal deadlines are allowed; work preferences never block an owner', () => {
    const steps = setStepDueDate(buildDefaultSteps('Static Post', false, false, addDays(20), []), 'Content', addDays(18));
    const res = validateRowSteps({ steps, postingDate: addDays(20), type: 'Static Post', needsShoot: false, sourceVideoLink: '', members: [{ _id: 'x', name: 'X', workPreferences: [] }] });
    expect(res.errors).toEqual({});
  });
});
