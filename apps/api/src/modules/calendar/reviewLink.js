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

/**
 * H4: where the SM Manager (the person who asked) opens a plan item that was decided or sent back.
 * A monthly plan opens the plan grid on that row (`row`, the row id; the plan when there is no
 * row, e.g. a move or a deleted row); an individual plan its own view in the Plans tab.
 */
export function planOwnerLink(plan, rowId) {
  const id = String(plan?._id || plan || '');
  if (plan?.kind === 'individual') return `/calendar?tab=plans&planId=${id}`;
  const cal = plan?.calendar || 'sm';
  const month = (istDateKey(plan?.periodStart) || '').slice(0, 7);
  return `/calendar/plan-grid?calendar=${cal}&month=${month}&plan=${id}${rowId ? `&row=${rowId}` : ''}`;
}
