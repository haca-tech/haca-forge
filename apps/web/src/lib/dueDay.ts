import { dateKeyOf, formatDayKey } from '@mmp/shared';

/**
 * A step's deadline (or a posting date) is ONE IST calendar day. Screens show and edit it as that
 * day, never in the browser's own time zone: `new Date(x).toLocaleDateString()` and
 * `.slice(0, 10)` give a different day outside IST or for dates stored at IST midnight.
 */

/** The IST day 'YYYY-MM-DD' of a stored date (for date inputs and comparisons); '' when missing. */
export function dueDayKey(value: unknown): string {
  return dateKeyOf(value) || '';
}

/** "28 Mar 2033" for a stored date, `empty` when missing. */
export function dueDayText(value: unknown, empty = '—'): string {
  const key = dateKeyOf(value);
  return key ? formatDayKey(key) : empty;
}

/** A step's deadline: `deadline` first (the source of truth), `dueDate` for older records. */
export function stepDeadline(step: { deadline?: unknown; dueDate?: unknown } | null | undefined): unknown {
  return step ? step.deadline || step.dueDate || null : null;
}
