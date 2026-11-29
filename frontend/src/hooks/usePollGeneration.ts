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
    // Aggressive polling for instant error/completion feedback
    refetchInterval: (q) => {
      const data = q.state.data;
      // Stop polling when terminal state reached
      if (data && (data.status === 'completed' || data.status === 'failed' || data.status === 'failed_analysis' || (data.status as string) === 'cancelled')) {
        return false;
      }

      const pollCount = q.state.dataUpdateCount;
      // 1s for first 10 polls (instant error feedback), then 2s, then 4s
      if (pollCount < 10) return 1000;  // First 10s: check every 1s
      if (pollCount < 25) return 2000;  // Next 30s: check every 2s
      return 4000;  // After 40s: check every 4s
    },
    // Don't kill the polling if the window loses focus
    refetchOnWindowFocus: false,
    refetchOnMount: 'always',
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
