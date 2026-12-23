import { useEffect } from 'react';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useSocket } from '../hooks/useSocket';
import { REVIEW_HUB_COUNTS_KEY } from './reviewHubCounts';

/**
 * Phase PERF: one place for the React Query keys of the six cached screens (My Work, Tracker,
 * Team, Review Hub, Work Detail, Calendar) and for live updates. The server sends
 * `work:changed` { workItemIds, pieceIds } only to people allowed to see those steps; the client
 * then refreshes only the queries that can show them. Queries on screen refetch at once; the
 * others are marked stale and refetch when their screen opens.
 */
export const WORK_STALE_MS = 30_000;

export const workKeys = {
  myWork: ['work', 'my'] as const,
  trackerAll: ['work', 'list'] as const,
  tracker: (params: string) => ['work', 'list', params] as const,
  calendarAll: ['work', 'calendar'] as const,
  calendar: (params: string) => ['work', 'calendar', params] as const,
  detail: (id: string) => ['work', 'detail', id] as const,
};
export const REVIEW_HUB_LIST_KEY = ['review-hub', 'v2', 'list'] as const;
export const TEAM_DIRECTORY_KEY = ['team', 'directory'] as const;

export interface WorkChangedPayload {
  workItemIds?: string[];
  pieceIds?: string[];
}

/** The queries a step change can affect: the lists, and the detail of each step named. */
export function invalidateForWorkChanged(queryClient: QueryClient, payload: WorkChangedPayload = {}) {
  const ids = (payload.workItemIds || []).map(String);
  const keys: ReadonlyArray<readonly unknown[]> = [
    workKeys.myWork,
    workKeys.trackerAll,
    workKeys.calendarAll,
    REVIEW_HUB_LIST_KEY,
    REVIEW_HUB_COUNTS_KEY,
    TEAM_DIRECTORY_KEY,
    ...ids.map((id) => workKeys.detail(id)),
  ];
  for (const queryKey of keys) void queryClient.invalidateQueries({ queryKey });
}

/** Listens for `work:changed` (mounted once, in Layout). */
export function useWorkChangedSync() {
  const queryClient = useQueryClient();
  const { on, isConnected } = useSocket();
  useEffect(() => {
    const off = on('work:changed', (payload: WorkChangedPayload) => invalidateForWorkChanged(queryClient, payload));
    return () => {
      if (typeof off === 'function') off();
    };
    // re-subscribed once the socket connects (on() is a no-op before that)
  }, [on, isConnected, queryClient]);
}
