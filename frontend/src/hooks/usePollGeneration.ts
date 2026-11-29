import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { type GenerationOut } from '../api/types';
import { logger } from '../lib/logger';

export function usePollGeneration(id: number | null, onComplete?: (gen: GenerationOut) => void) {
  const query = useQuery({
    queryKey: ['generation', id],
    queryFn: () => api.get<GenerationOut>(`/history/${id}`),
    enabled: id !== null,
    // Progressive backoff: start at 2s, max out at 10s
    refetchInterval: (q) => {
      const data = q.state.data;
      if (data && (data.status === 'completed' || data.status === 'failed' || data.status === 'failed_analysis' || (data.status as string) === 'cancelled')) {
        return false;
      }

      const pollCount = q.state.dataUpdateCount;
      // 1.5s for first ~20s (13 polls), then 3s up to ~60s, then 6s
      if (pollCount < 13) return 1500;
      if (pollCount < 26) return 3000;
      return 6000;
    },
    // Don't kill the polling if the window loses focus
    refetchOnWindowFocus: false, 
  });

  // Call onComplete exactly once when it reaches a terminal state successfully
  useEffect(() => {
    if (query.data?.status === 'completed') {
      logger.info(`Generation ${id} completed successfully.`);
      if (onComplete) onComplete(query.data);
    }
  }, [query.data?.status, id, onComplete]);

  return {
    generation: query.data,
    isLoading: query.isLoading,
    isPending: query.data?.status === 'pending' || query.data?.status === 'analyzed',
    isCompleted: query.data?.status === 'completed',
    isFailed: query.data?.status === 'failed' || query.data?.status === 'failed_analysis',
  };
}
