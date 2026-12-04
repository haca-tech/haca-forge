// Dates for test fixtures, relative to today (IST), so no test turns into a time bomb when the
// real date passes a hard-coded one. Built on the shared IST helpers; stored dates are 00:00 UTC
// of the IST day, like every step date (keyToStoredDate).
import { todayKey, addDaysKey, keyToStoredDate } from '@mmp/shared';

/** 'YYYY-MM-DD' (IST) n days from today; negative is in the past. */
export const dayKeyFromToday = (n = 0) => addDaysKey(todayKey(), n);
/** The stored Date of that IST day. */
export const dayFromToday = (n = 0) => keyToStoredDate(dayKeyFromToday(n));
/** 'YYYY-MM' of the IST day n days from today. */
export const monthKeyFromToday = (n = 0) => dayKeyFromToday(n).slice(0, 7);
