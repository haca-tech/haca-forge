import { QueryClient } from '@tanstack/react-query';

/**
 * The app's React Query defaults: no refetch on window focus (screens that need fresher data
 * poll or listen for socket events), one retry, 30s fresh. Phase PERF tests use the same client.
 */
export function createAppQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        refetchOnWindowFocus: false,
        retry: 1,
        staleTime: 1000 * 30, // 30s
      },
    },
  });
}
