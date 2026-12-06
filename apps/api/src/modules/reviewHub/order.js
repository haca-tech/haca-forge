import { dateKeyOf, istDayDiff, normalizePriority } from '@mmp/shared';

/**
 * H4: the one review order. The Review Hub's Work reviews tab (and every hub list) and the Review
 * Studio queue sort with this function, so the same versions come in the same order.
 *
 * Overdue or Urgent first, then longest waiting, then due soonest; oldest first after that, then
 * the step id (a stable tie-break).
 */
export function compareTodo(a, b) {
  const hot = (x) => (x.overdue || x.priority === 'Urgent' ? 0 : 1);
  const due = (x) => x.dueDate || '9999-12-31';
  const time = (x) => (x.at ? new Date(x.at).getTime() : Infinity);
  return hot(a) - hot(b) || b.waitingDays - a.waitingDays || due(a).localeCompare(due(b)) || time(a) - time(b) || String(a.id).localeCompare(String(b.id));
}

/**
 * The sort fields of a waiting version, built the way the hub builds its work_review item: id is
 * the step, waiting is whole IST days since the version was sent, due is the step's day, priority
 * normalized. A version waiting for review is never "overdue" here (only rework is), as in the hub.
 */
export function reviewOrderFields(step, submittedAt, now = new Date()) {
  return {
    id: String(step?._id || step?.id || step || ''),
    overdue: false,
    priority: normalizePriority(step?.priority),
    waitingDays: submittedAt ? Math.max(0, istDayDiff(now, submittedAt) ?? 0) : 0,
    dueDate: dateKeyOf(step?.deadline || step?.dueDate || null),
    at: submittedAt || null,
  };
}
