import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 3, // 3 minutes
      gcTime: 1000 * 60 * 15, // 15 minutes
      refetchOnWindowFocus: false,
      retry: (failureCount, error: any) => {
        // Do not retry on 401 / 403 authorization errors or 503 offline circuit-breaker responses
        if (
          error?.status === 401 ||
          error?.status === 403 ||
          error?.status === 429 ||
          error?.status === 503 ||
          error?.code === 'PGRST301' ||
          error?.code === 'SUPABASE_STANDBY' ||
          error?.code === 'NETWORK_TIMEOUT'
        ) {
          return false;
        }
        return failureCount < 1;
      },
    },
    mutations: {
      retry: 0,
    },
  },
});
