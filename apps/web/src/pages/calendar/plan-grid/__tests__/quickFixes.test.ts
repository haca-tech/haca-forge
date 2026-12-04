import { describe, it, expect } from 'vitest';
import { quickFixesFor, dateProblemOf } from '../quickFixes';

const TODAY = '2031-11-01';
const fullReel = { type: 'Reel', needsScript: true, needsShoot: true };

describe('Quick fixes for dates', () => {
  it('a past posting date: move to today + one day per production step, or remove', () => {
    const row = { ...fullReel, postingDate: '2031-10-28' };
    expect(dateProblemOf(row, TODAY)).toBe('past');
    expect(quickFixesFor(row, TODAY).map((f) => [f.kind, f.label, f.cells])).toEqual([
      ['move', 'Move to 4 Nov 2031', { postingDate: '2031-11-04' }],
      ['remove', 'Remove row', undefined],
    ]);
  });

  it('a tight schedule offers shorter workflows only when they fit', () => {
    const tomorrow = { ...fullReel, postingDate: '2031-11-02' };
    expect(dateProblemOf(tomorrow, TODAY)).toBe('tight');
    expect(quickFixesFor(tomorrow, TODAY).map((f) => f.label)).toEqual(['Move to 4 Nov 2031', 'Use Edit only', 'Remove row']);
    const twoDays = { ...fullReel, postingDate: '2031-11-03' };
    expect(quickFixesFor(twoDays, TODAY).map((f) => f.label)).toEqual(['Move to 4 Nov 2031', 'Use Shoot + Edit', 'Use Edit only', 'Remove row']);
    // Every design type offers Design only (d0624ab), Story included: a tight Story can drop Content.
    expect(quickFixesFor({ type: 'Story', postingDate: '2031-11-02' }, TODAY).map((f) => f.kind)).toEqual(['move', 'workflow', 'remove']);
  });

  it('a hand-set deadline that has passed: use automatic deadlines', () => {
    const row = { type: 'Static Post', postingDate: '2031-11-20', manualDeadlines: { Content: '2031-10-30', Design: '2031-11-18' } };
    expect(dateProblemOf(row, TODAY)).toBe('manual-past');
    expect(quickFixesFor(row, TODAY)[0]).toEqual({ kind: 'clearDeadlines', label: 'Use automatic deadlines', cells: { deadlines: { Content: '' } } });
  });

  it('nothing to fix', () => {
    expect(quickFixesFor({ ...fullReel, postingDate: '2031-11-20' }, TODAY)).toEqual([]);
    expect(dateProblemOf({ type: '', postingDate: '' }, TODAY)).toBeNull();
  });
});
