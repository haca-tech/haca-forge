// Dashboard redesign, pure parts: the planned work status (@mmp/shared), the link-only title rule
// and the Planned work calendar helpers (IST days, month lengths, tiles, default day).
import { describe, expect, it } from 'vitest';
import { plannedWorkStatus, workTitleDisplay } from '@mmp/shared';
import { columnsFit, dayFill, dayName, dayTiles, daysInMonth, defaultSelectedDay, mondayLead, plannedDays, plannedTotals } from '../pages/dashboard/parts/plannedCalendar';
import type { PlannedWorkItem } from '../pages/dashboard/parts/types';

const s = (stageKey: string, stageOrder: number, status: string, extra: Record<string, unknown> = {}) => ({ stageKey, stageOrder, status, ...extra });
const pw = (id: string, goLiveDate: string, status: PlannedWorkItem['status'] = 'not_done'): PlannedWorkItem => ({ id, title: id, type: 'Reel', goLiveDate, status });

describe('plannedWorkStatus', () => {
  it('done: the Post step is posted', () => {
    expect(plannedWorkStatus([s('Script', 1, 'Approved'), s('Edit', 2, 'Approved'), s('Post', 3, 'Published')])).toBe('done');
  });
  it('done: no Post step and the last step is approved (a hand-over design)', () => {
    expect(plannedWorkStatus([s('Content', 1, 'Approved'), s('Design', 2, 'Approved')])).toBe('done');
  });
  it('in progress: a Post step not yet posted, with earlier work finished', () => {
    expect(plannedWorkStatus([s('Design', 1, 'Approved'), s('Post', 2, 'Not Started')])).toBe('in_progress');
  });
  it('in progress: any step started, handed in or in review', () => {
    expect(plannedWorkStatus([s('Script', 1, 'Not Started', { startedAt: '2027-03-01' }), s('Post', 2, 'Not Started')])).toBe('in_progress');
    expect(plannedWorkStatus([s('Script', 1, 'Feedback'), s('Post', 2, 'Not Started')])).toBe('in_progress');
    expect(plannedWorkStatus([s('Script', 1, 'Not Started', { firstSubmittedAt: '2027-03-01' })])).toBe('in_progress');
  });
  it('not done: nothing started, or no steps yet', () => {
    expect(plannedWorkStatus([s('Script', 1, 'Not Started'), s('Post', 2, 'Not Started')])).toBe('not_done');
    expect(plannedWorkStatus([])).toBe('not_done');
    expect(plannedWorkStatus(null)).toBe('not_done');
  });
  it('skipped steps are ignored', () => {
    // A skipped step that had started does not make the work started.
    expect(plannedWorkStatus([s('Script', 1, 'In Progress', { isSkipped: true }), s('Post', 2, 'Not Started')])).toBe('not_done');
    // A skipped Post step: the last live step decides.
    expect(plannedWorkStatus([s('Design', 1, 'Approved'), s('Post', 2, 'Not Started', { isSkipped: true })])).toBe('done');
    expect(plannedWorkStatus([s('Script', 1, 'Approved', { isSkipped: true })])).toBe('not_done');
  });
});

describe('workTitleDisplay', () => {
  it('ordinary titles are unchanged', () => {
    expect(workTitleDisplay('  Diwali reel  ', 'Reel')).toEqual({ title: 'Diwali reel', urlOnly: false, briefUrl: null });
    expect(workTitleDisplay('See https://example.test/x', 'Reel').urlOnly).toBe(false);
  });
  it('a link-only title: "Untitled design" for design types, "Untitled work" otherwise; http(s) links become the brief', () => {
    expect(workTitleDisplay('https://example.test/brief?a=1', 'Static Post')).toEqual({ title: 'Untitled design', urlOnly: true, briefUrl: 'https://example.test/brief?a=1' });
    expect(workTitleDisplay('http://example.test/b', 'Reel')).toEqual({ title: 'Untitled work', urlOnly: true, briefUrl: 'http://example.test/b' });
    expect(workTitleDisplay('www.example.test/b', null)).toEqual({ title: 'Untitled work', urlOnly: true, briefUrl: null });
    expect(workTitleDisplay('', 'Reel')).toEqual({ title: '', urlOnly: false, briefUrl: null });
  });
});

describe('Planned work calendar helpers', () => {
  it('months of 28, 29, 30 and 31 days', () => {
    expect(daysInMonth('2027-02')).toBe(28);
    expect(daysInMonth('2028-02')).toBe(29);
    expect(daysInMonth('2027-04')).toBe(30);
    expect(daysInMonth('2027-03')).toBe(31);
    expect(plannedDays('2027-02', [])).toHaveLength(28);
    expect(plannedDays('2027-04', [])).toHaveLength(30);
    expect(plannedDays('2027-03', [])).toHaveLength(31);
  });

  it('groups by the IST day: 18:30 UTC is already the next day; other months are left out', () => {
    const days = plannedDays('2027-03', [
      pw('first-minute', '2027-02-28T18:30:00.000Z'), // 00:00 IST, 1 March
      pw('last-minute', '2027-03-31T18:29:00.000Z'), // 23:59 IST, 31 March
      pw('april', '2027-03-31T18:30:00.000Z'), // 00:00 IST, 1 April
      pw('feb', '2027-02-28T18:29:00.000Z'), // 23:59 IST, 28 February
    ]);
    expect(days[0].items.map((i) => i.id)).toEqual(['first-minute']);
    expect(days[30].items.map((i) => i.id)).toEqual(['last-minute']);
    expect(days.reduce((n, d) => n + d.items.length, 0)).toBe(2);
  });

  it('weekends and the Monday-first lead', () => {
    const days = plannedDays('2027-03', []); // 1 March 2027 is a Monday
    expect(mondayLead(days)).toBe(0);
    expect(days[5].weekend).toBe(true); // Saturday 6th
    expect(days[6].weekend).toBe(true); // Sunday 7th
    expect(days[7].weekend).toBe(false);
    expect(mondayLead(plannedDays('2026-12', []))).toBe(1); // a Tuesday
    expect(mondayLead(plannedDays('2026-11', []))).toBe(6); // a Sunday
    expect(dayName(days[9], '2027-03')).toBe('Wednesday, 10 March');
  });

  it('three tiles; past three the third reads "+n"', () => {
    const one = [pw('a', '2027-03-02')];
    expect(dayTiles(one).map((t) => t.item?.id ?? null)).toEqual(['a', null, null]);
    const three = ['a', 'b', 'c'].map((id) => pw(id, '2027-03-02'));
    expect(dayTiles(three).map((t) => [t.item?.id ?? null, t.more])).toEqual([['a', 0], ['b', 0], ['c', 0]]);
    const five = ['a', 'b', 'c', 'd', 'e'].map((id) => pw(id, '2027-03-02'));
    expect(dayTiles(five).map((t) => [t.item?.id ?? null, t.more])).toEqual([['a', 0], ['b', 0], [null, 3]]);
  });

  it('the first selected day: today, else the first day with work, else the 1st', () => {
    const days = plannedDays('2027-03', [pw('x', '2027-03-18T06:00:00Z')]);
    expect(defaultSelectedDay(days, '2027-03-05')).toBe('2027-03-05');
    expect(defaultSelectedDay(days, '2027-04-02')).toBe('2027-03-18');
    expect(defaultSelectedDay(plannedDays('2027-03', []), '2027-04-02')).toBe('2027-03-01');
  });

  it('totals and the even colour split', () => {
    const items = [pw('a', '2027-03-02', 'done'), pw('b', '2027-03-02', 'done'), pw('c', '2027-03-02', 'in_progress')];
    expect(plannedTotals(items)).toEqual({ done: 2, in_progress: 1, not_done: 0 });
    expect(dayFill([])).toBeNull();
    expect(dayFill([items[0]])).toBe('var(--ds-done)');
    expect(dayFill(items)).toBe('linear-gradient(90deg, var(--ds-done) 0.00% 33.33%, var(--ds-done) 33.33% 66.67%, var(--ds-progress) 66.67% 100.00%)');
  });

  it('day columns only when every day fits (30px columns, 4px gaps)', () => {
    expect(columnsFit(31 * 30 + 30 * 4, 31)).toBe(true);
    expect(columnsFit(31 * 30 + 30 * 4 - 1, 31)).toBe(false);
    expect(columnsFit(28 * 30 + 27 * 4, 28)).toBe(true);
    expect(columnsFit(0, 31)).toBe(false);
  });
});
