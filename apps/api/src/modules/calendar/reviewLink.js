import { istDateKey } from '@mmp/shared';

/**
 * H3: where a calendar item is reviewed. A monthly plan opens the plan grid in review mode, an
 * individual plan its own view in the Plans tab; `review` is the row id, or "move" for a move
 * request. Used by the Review Hub and by the approver notices, so both open the same place.
 */
export function planReviewLink(plan, review) {
  const id = String(plan?._id || plan || '');
  const cal = plan?.calendar || 'sm';
  const r = review ? `&review=${review}` : '';
  if (plan?.kind === 'individual') return `/calendar?tab=plans&planId=${id}${r}`;
  const month = (istDateKey(plan?.periodStart) || '').slice(0, 7);
  return `/calendar/plan-grid?calendar=${cal}&month=${month}&plan=${id}${r}`;
}
