import { validatePlanRows, periodKeysOf, todayKey } from '@mmp/shared';
import { buildRuleContext, referencedOwnerIds } from './ruleContext.js';

/**
 * The API's row validation: the shared rules (@mmp/shared validatePlanRows), with the people,
 * calendars and workload read from the database. The browser runs the same function live, so
 * codes and messages are the same everywhere (docs/CALENDAR_PREPARATION.md).
 * Used by autofill, row save, the grid, uploads and submit.
 *
 * @param {Object} params
 * @param {Object} params.plan Plan or metadata (kind, calendar, periodStart, periodEnd)
 * @param {Array} params.rows Rows (draft or stored); dates may be Dates or 'YYYY-MM-DD'
 * @param {Boolean} params.isSubmitting Submitting for review
 * @param {Object} [params.ruleContext] From buildRuleContext, when the caller already has it
 * @param {Boolean} [params.batch] Rows of an upload or working copy (the over-limit warning says so)
 * @returns {Promise<{ isValid: boolean, errors: Array, warnings: Array }>}
 */
export async function validatePlanAndRows({ plan = {}, rows = [], isSubmitting = false, ruleContext = null, batch = false, now = new Date() }) {
  const calendar = plan.calendar || 'sm';
  const calendars = [calendar, ...rows.map((r) => r.calendar).filter(Boolean)];
  const ctx = ruleContext || (await buildRuleContext({ calendars, referencedIds: referencedOwnerIds(rows), now }));
  return validatePlanRows(rows, {
    ...ctx,
    today: todayKey(now),
    period: periodKeysOf(plan.periodStart, plan.periodEnd),
    kind: plan.kind,
    calendar,
    isSubmitting,
    batch,
    now,
  });
}

/**
 * A monthly plan's stored rows in grid order (posting date, then when added), each with the row
 * number the grid shows (`gridRow`). The duplicate rule names the earlier row by that number.
 */
export function inGridOrder(rows = []) {
  const time = (v) => (v ? new Date(v).getTime() || 0 : 0);
  return [...rows]
    .sort((a, b) => time(a.postingDate) - time(b.postingDate) || time(a.createdAt) - time(b.createdAt))
    .map((r, i) => ({ ...r, gridRow: i + 1 }));
}
