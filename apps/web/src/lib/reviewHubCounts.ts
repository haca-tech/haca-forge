import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from './api';
import { useSocket } from '../hooks/useSocket';
import { REVIEW_COUNTS_CHANGED, isDecisionWrite, notifyReviewCountsChanged } from './reviewCountsEvents';

/**
 * H4: the Review Hub menu badge. One query key for the whole app: the badge reads
 * /api/review-hub/v2/counts (the same total as the hub's own tabs) and every refresh goes through
 * this key, so there is one fetcher.
 *
 * It is read again on a socket notification:new or work:changed, every 60 s, and after any
 * decision anywhere: apiFetch fires REVIEW_COUNTS_CHANGED after a successful write to a review,
 * work or calendar route (Review Hub, Review Studio, plan review mode, Work Detail). Phase PERF:
 * fresh for 30 s (a remount reuses it) and not re-read on window focus.
 */
export const REVIEW_HUB_COUNTS_KEY = ['review-hub', 'v2', 'counts'] as const;
export const REVIEW_COUNTS_INTERVAL_MS = 60_000;
export const REVIEW_COUNTS_DEBOUNCE_MS = 150;
export const REVIEW_COUNTS_STALE_MS = 30_000;
export { REVIEW_COUNTS_CHANGED, isDecisionWrite, notifyReviewCountsChanged };

export interface ReviewHubCounts {
  total: number;
  readOnly: boolean;
}

export async function fetchReviewHubCounts(): Promise<ReviewHubCounts> {
  const res = await apiFetch<{ data: { total?: number; readOnly?: boolean } }>('/api/review-hub/v2/counts');
  return { total: Number(res?.data?.total) || 0, readOnly: Boolean(res?.data?.readOnly) };
}

/**
 * The badge number for this person: undefined when hidden (not allowed, read-only role, or 0).
 */
export function useReviewHubBadge(enabled: boolean): number | undefined {
  const queryClient = useQueryClient();
  const { on, isConnected } = useSocket();
  const { data } = useQuery({
    queryKey: REVIEW_HUB_COUNTS_KEY,
    queryFn: fetchReviewHubCounts,
    enabled,
    staleTime: REVIEW_COUNTS_STALE_MS,
    refetchInterval: enabled ? REVIEW_COUNTS_INTERVAL_MS : false,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    if (!enabled) return;
    // One read for a burst of signals (a decision fires from apiFetch and from the page).
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void queryClient.invalidateQueries({ queryKey: REVIEW_HUB_COUNTS_KEY }), REVIEW_COUNTS_DEBOUNCE_MS);
    };
    window.addEventListener(REVIEW_COUNTS_CHANGED, refresh);
    const off = on('notification:new', refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener(REVIEW_COUNTS_CHANGED, refresh);
      if (typeof off === 'function') off();
    };
    // re-subscribed once the socket connects (on() is a no-op before that)
  }, [enabled, on, isConnected, queryClient]);

  if (!enabled || !data || data.readOnly || data.total <= 0) return undefined;
  return data.total;
}
