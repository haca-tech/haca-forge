/**
 * H4: the "review counts may have changed" signal (no imports, so lib/api can use it).
 * apiFetch fires it after a successful write to a review, work or calendar route.
 */
export const REVIEW_COUNTS_CHANGED = 'review-counts-changed';

/** Write routes whose success can change someone's to-do. */
const DECISION_ROUTES = /\/api\/(calendar|calendar-plans|content-pieces|work|work-items|submissions|revisions|feedback|blockers|clips|review-hub)(\/|\?|$)/;

export function isDecisionWrite(endpoint: string, method?: string): boolean {
  const m = String(method || 'GET').toUpperCase();
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return false;
  return DECISION_ROUTES.test(endpoint);
}

/** Tell the badge (and anything else listening) that review counts may have changed. */
export function notifyReviewCountsChanged(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(REVIEW_COUNTS_CHANGED));
}
