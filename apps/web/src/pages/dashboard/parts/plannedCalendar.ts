import { PLANNED_WORK_STATUSES, dateKeyOf, type PlannedWorkStatus } from '@mmp/shared';
import type { PlannedWorkItem } from './types';

/** One day of the Planned work calendar. */
export interface PlannedDay {
  /** 'YYYY-MM-DD' (IST). */
  key: string;
  day: number;
  /** 0 Sunday … 6 Saturday. */
  weekday: number;
  weekend: boolean;
  items: PlannedWorkItem[];
}

export const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** How many days 'YYYY-MM' has (28 to 31). */
export function daysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Every day of the month with its planned works, grouped by their IST go-live day (dateKeyOf). */
export function plannedDays(month: string, items: PlannedWorkItem[]): PlannedDay[] {
  const byDay = new Map<string, PlannedWorkItem[]>();
  for (const it of items || []) {
    const key = dateKeyOf(it.goLiveDate);
    if (!key || key.slice(0, 7) !== month) continue;
    if (!byDay.has(key)) byDay.set(key, []);
    byDay.get(key)!.push(it);
  }
  const [y, m] = month.split('-').map(Number);
  return Array.from({ length: daysInMonth(month) }, (_, i) => {
    const day = i + 1;
    const key = `${month}-${String(day).padStart(2, '0')}`;
    const weekday = new Date(Date.UTC(y, m - 1, day)).getUTCDay();
    return { key, day, weekday, weekend: weekday === 0 || weekday === 6, items: byDay.get(key) || [] };
  });
}

/** The day selected at first: today when it is in the month, else the first day with work, else the 1st. */
export function defaultSelectedDay(days: PlannedDay[], todayKey: string): string {
  if (days.some((d) => d.key === todayKey)) return todayKey;
  return (days.find((d) => d.items.length > 0) || days[0])?.key || todayKey;
}

/** Blank cells before the 1st in a grid whose weeks start on Monday. */
export function mondayLead(days: PlannedDay[]): number {
  return days.length ? (days[0].weekday + 6) % 7 : 0;
}

export function plannedTotals(items: PlannedWorkItem[]): Record<PlannedWorkStatus, number> {
  const totals = Object.fromEntries(PLANNED_WORK_STATUSES.map((s) => [s, 0])) as Record<PlannedWorkStatus, number>;
  for (const it of items || []) totals[it.status] = (totals[it.status] || 0) + 1;
  return totals;
}

/** The three tiles of a day column: up to three works; with more than three, the third reads "+n". */
export function dayTiles(items: PlannedWorkItem[]): Array<{ item: PlannedWorkItem | null; more: number }> {
  const more = items.length > 3 ? items.length - 2 : 0;
  return [0, 1, 2].map((i) => (i === 2 && more ? { item: null, more } : { item: items[i] || null, more: 0 }));
}

const STATUS_COLOR: Record<PlannedWorkStatus, string> = {
  done: 'var(--ds-done)',
  in_progress: 'var(--ds-progress)',
  not_done: 'var(--ds-notdone)',
};

/** A month-grid day filled with its works' colours, split evenly (one colour when one work). */
export function dayFill(items: PlannedWorkItem[]): string | null {
  if (!items.length) return null;
  if (items.length === 1) return STATUS_COLOR[items[0].status];
  const step = 100 / items.length;
  return `linear-gradient(90deg, ${items.map((it, i) => `${STATUS_COLOR[it.status]} ${(i * step).toFixed(2)}% ${((i + 1) * step).toFixed(2)}%`).join(', ')})`;
}

/** 'Tuesday, 10 December' */
export function dayName(d: PlannedDay, month: string): string {
  return `${WEEKDAY_LONG[d.weekday]}, ${d.day} ${MONTH_LONG[Number(month.slice(5, 7)) - 1]}`;
}

/** The narrowest a day column may be, and the gap between columns (px). */
const DAY_COLUMN_MIN = 30;
const DAY_COLUMN_GAP = 4;

/** True when every day of the month fits as a column in `width` px of content; else the month grid. */
export function columnsFit(width: number, dayCount: number): boolean {
  if (!width || dayCount <= 0) return false;
  return width >= dayCount * DAY_COLUMN_MIN + (dayCount - 1) * DAY_COLUMN_GAP;
}
