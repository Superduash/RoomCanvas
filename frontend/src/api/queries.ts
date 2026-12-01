import { useQuery, useMutation, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { api, ApiError } from './client';
import type { AnalyzeResponse, AppConfig, GenerationOut, HealthStatus, StyleOption, Project, ProjectDetails } from './types';
import { logger } from '../lib/logger';
import { useUIStore } from '../store/uiStore';
import { prepareUploadImage } from '../utils/prepareUpload';

// ── Boot-time static data ──────────────────────────────────────────────
export function useConfig() {
  const isGenerating = useUIStore(s => s.isGenerating);
  return useQuery({
    queryKey: ['config'],
    queryFn: () => api.get<AppConfig>('/config'),
    staleTime: Infinity,
    refetchOnWindowFocus: !isGenerating,
  });
}

export function useStyles() {
  const isGenerating = useUIStore(s => s.isGenerating);
  return useQuery({
    queryKey: ['styles'],
    queryFn: () => api.get<StyleOption[]>('/styles'),
    staleTime: 60 * 60 * 1000,
    refetchOnWindowFocus: !isGenerating,
  });
}

export interface UserStats {
  total_projects: number;
  total_refinements: number;
  favorite_designs: number;
  total_designs: number;
  favorite_style: string | null;
  member_since: string | null;
}

export function useUserStats(enabled = true) {
  const isGenerating = useUIStore(s => s.isGenerating);
  return useQuery({
    queryKey: ['user_stats'],
    queryFn: () => api.get<UserStats>('/auth/me/stats'),
    staleTime: 60000,
    enabled,
    refetchOnWindowFocus: !isGenerating,
  });
}

export interface UserPreferences {
  moods: string[];
  colors: string[];
  avoid: string[];
  household: string[];
  currency: 'INR' | 'USD' | 'EUR' | 'GBP' | string;
  units: 'imperial' | 'metric';
  change_level: 'light' | 'balanced' | 'full';
  default_budget: 'Budget' | 'Mid' | 'Premium';
  default_lighting: 'Warm' | 'Cool' | 'Natural';
}

export function useUserPreferences(enabled = true) {
  return useQuery({
    queryKey: ['user_preferences'],
    queryFn: () => api.get<UserPreferences>('/me/preferences'),
    staleTime: 60000,
    enabled,
    refetchOnWindowFocus: false,
  });
}

export function useUpdateUserPreferences() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: Partial<UserPreferences>) =>
      api.put<UserPreferences>('/me/preferences', payload),
    onSuccess: (data) => {
      qc.setQueryData(['user_preferences'], data);
    },
  });
}

export interface UsageStatus {
  source: 'own_key' | 'platform';
  used_today: number;
  limit_today: number;
  kill_switch: boolean;
  resets_at: string;
}

export function useUsage(enabled = true) {
  return useQuery({
    queryKey: ['usage'],
    queryFn: () => api.get<UsageStatus>('/usage'),
    enabled,
    staleTime: 30_000,
    retry: false,
  });
}

export function useHealth() {
  return useQuery({
    queryKey: ['health'],
    queryFn: () => api.get<HealthStatus>('/health'),
    staleTime: 120_000,
    refetchInterval: false,
    retry: false,
    refetchOnWindowFocus: false,
  });
}

// ── Analyze (synchronous mutation) ─────────────────────────────────────
export function useAnalyzeRoom() {
  return useMutation({
    mutationFn: async ({ image, style }: { image: File; style: string }) => {
      // Downscale large images client-side before upload
      const preparedImage = await prepareUploadImage(image);
      
      const formData = new FormData();
      formData.append('image', preparedImage);
      formData.append('style', style);
      return api.postForm<AnalyzeResponse>('/analyze', formData, 180000);
    },
  });
}

// ── Generate (async — returns pending row immediately) ─────────────────
export function useGenerateDesign() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ analysisId, forceNew, customization, instruction }: { analysisId: number; forceNew?: boolean; customization?: any; instruction?: string }) =>
      api.post<GenerationOut>('/generate', { analysis_id: analysisId, force_new: forceNew ?? false, customization, instruction }, 180000),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['history'], exact: false });
      qc.invalidateQueries({ queryKey: ['project_timeline'], exact: false });
    },
  });
}

// ── Refine (async — returns pending child row immediately) ─────────────
export function useRefineDesign() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ generation_id, instruction, customization }: { generation_id: number; instruction?: string; customization?: any }) =>
      api.post<GenerationOut>('/refine', { generation_id, instruction, customization }, 90000),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['history'], exact: false });
      qc.invalidateQueries({ queryKey: ['project_timeline'], exact: false });
    },
  });
}

export function useGeneration(id: number | null): UseQueryResult<GenerationOut> {
  return useQuery({
    queryKey: ['generation', id],
    queryFn: () => api.get<GenerationOut>(`/generation/${id}`),
    enabled: id !== null,
  });
}

// ── History ──────────────────────────────────────────────────────────
export function useHistory(limit = 50, enabled = true) {
  const isGenerating = useUIStore(s => s.isGenerating);
  return useQuery({
    queryKey: ['history', limit],
    queryFn: () => api.get<Project[]>(`/history?limit=${limit}`),
    staleTime: 30000,
    gcTime: 15 * 60000,
    enabled,
    refetchOnMount: true,
    refetchOnWindowFocus: !isGenerating,
  });
}

export function useProjectTimeline(projectId: number | null) {
  return useQuery({
    queryKey: ['project_timeline', projectId],
    queryFn: () => api.get<ProjectDetails>(`/projects/${projectId}`),
    enabled: projectId !== null,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchIntervalInBackground: true,
    refetchInterval: (query) => {
      const tl = query.state.data?.timeline;
      // Keep polling while ANY generation is pending or analyzed
      // Stop when all are completed, failed, or cancelled
      const hasInProgress = tl?.some(g => 
        g.status === 'pending' || g.status === 'analyzed'
      );
      
      // If no in-progress jobs, stop polling
      if (!hasInProgress) return false;
      
      // Aggressive polling: 1s for first 10 polls, then 2s, then 4s
      const n = query.state.dataUpdateCount;
      if (n < 10) return 1000;  // First 10s: instant error feedback
      if (n < 30) return 2000;  // Next 40s
      return 4000;  // After 50s
    },
    retry: (failureCount, error) => {
      // Don't retry on 400, 401, 403, 404, 422
      if (error instanceof ApiError && [400, 401, 403, 404, 422].includes(error.status)) {
        return false;
      }
      return failureCount < 2;
    },
    retryDelay: (attempt) => Math.min(600 * (attempt + 1), 2000),
  });
}

export function useSelectVariation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ generationId, variationId }: { generationId: number; variationId: number }) =>
      api.post<GenerationOut>(`/history/${generationId}/select/${variationId}`, {}),
    onSuccess: (data) => {
      qc.setQueryData(['generation', data.id], data);
      qc.invalidateQueries({ queryKey: ['history'], exact: false });
      qc.invalidateQueries({ queryKey: ['project_timeline'], exact: false });
    },
  });
}

export function useDeleteGeneration() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.del<{ deleted: boolean }>(`/history/${id}`),
    onSuccess: (_data, id) => {
      qc.removeQueries({ queryKey: ['generation', id] });
      qc.invalidateQueries({ queryKey: ['history'], exact: false });
      qc.invalidateQueries({ queryKey: ['project_timeline'], exact: false });
    },
    onError: (err) => {
      const detail = err instanceof ApiError ? err.message : 'Unknown error';
      logger.error(`[useDeleteGeneration] Failed: ${detail}`, err);
    },
  });
}

export function useDeleteRefinement() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.del<{ deleted: boolean }>(`/history/refinement/${id}`),
    onSuccess: (_data, id) => {
      qc.removeQueries({ queryKey: ['generation', id] });
      qc.invalidateQueries({ queryKey: ['history'], exact: false });
      qc.invalidateQueries({ queryKey: ['project_timeline'], exact: false });
    },
    onError: (err) => {
      const detail = err instanceof ApiError ? err.message : 'Unknown error';
      logger.error(`[useDeleteRefinement] Failed: ${detail}`, err);
    },
  });
}

export function useDeleteProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.del<{ deleted: boolean }>(`/projects/${id}`),
    onSuccess: (_data, id) => {
      qc.removeQueries({ queryKey: ['project_timeline', id] });
      qc.invalidateQueries({ queryKey: ['history'], exact: false });
      qc.invalidateQueries({ queryKey: ['project_timeline'], exact: false });
    },
    onError: (err) => {
      const detail = err instanceof ApiError ? err.message : 'Unknown error';
      logger.error(`[useDeleteProject] Failed: ${detail}`, err);
    },
  });
}

/**
 * Delete ALL history entries (library clear).
 * Previously named useDeleteAllRefinements — now correctly named.
 */
export function useDeleteAllHistory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.del<{ deleted: boolean }>('/history/all'),
    onSuccess: () => {
      qc.setQueryData(['history', 50], []);
      qc.invalidateQueries({ queryKey: ['history'], exact: false });
      qc.invalidateQueries({ queryKey: ['project_timeline'], exact: false });
    },
    onError: (err) => {
      const detail = err instanceof ApiError ? err.message : 'Unknown error';
      logger.error(`[useDeleteAllHistory] Failed: ${detail}`, err);
    },
  });
}


export function useRenameGeneration() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, title }: { id: number; title: string }) =>
      api.patch<GenerationOut>(`/history/${id}`, { room_type_detected: title }),
    onSuccess: (data) => {
      // Optimistically update the individual generation cache
      qc.setQueryData(['generation', data.id], data);
      qc.invalidateQueries({ queryKey: ['history'], exact: false });
      qc.invalidateQueries({ queryKey: ['project_timeline'], exact: false });
    },
    onError: (err) => {
      const detail = err instanceof ApiError ? err.message : 'Unknown error';
      logger.error(`[useRenameGeneration] Failed: ${detail}`, err);
    },
  });
}

export function useDuplicateProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.post<GenerationOut>(`/history/${id}/duplicate`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['history'], exact: false });
    },
    onError: (err) => {
      const detail = err instanceof ApiError ? err.message : 'Unknown error';
      logger.error(`[useDuplicateProject] Failed: ${detail}`, err);
    },
  });
}

export function useCreatePersonalProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ image, name }: { image: File; name: string }) => {
      const preparedImage = await prepareUploadImage(image);
      const formData = new FormData();
      formData.append('image', preparedImage);
      formData.append('name', name);
      return api.postForm<GenerationOut & { project_id?: number }>('/projects/personal', formData, 60000);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['history'], exact: false });
    },
  });
}

// ── User API Keys ─────────────────────────────────────────────────────────
export interface UserKeyStatus {
  provider: string;
  preferred_text_model?: string;
  preferred_image_model?: string;
}

export interface ActiveProviderStatus {
  is_available: boolean;
  provider_name?: string;
  is_platform: boolean;
}

export function useActiveProvider() {
  const isGenerating = useUIStore(s => s.isGenerating);
  return useQuery({
    queryKey: ['active_provider'],
    queryFn: () => api.get<ActiveProviderStatus>('/settings/keys/active'),
    staleTime: 60000,
    refetchOnWindowFocus: !isGenerating,
  });
}

export function useActiveTextProvider() {
  const isGenerating = useUIStore(s => s.isGenerating);
  return useQuery({
    queryKey: ['active_text_provider'],
    queryFn: () => api.get<ActiveProviderStatus>('/settings/keys/active-text'),
    staleTime: 60000,
    refetchOnWindowFocus: !isGenerating,
  });
}

export function useUserKeys(enabled = true) {
  return useQuery({
    queryKey: ['user_keys'],
    queryFn: () => api.get<UserKeyStatus[]>('/settings/keys'),
    enabled,
  });
}

export function useSaveUserKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: { provider: string; api_key: string; preferred_text_model?: string; preferred_image_model?: string }) =>
      api.put<{ message: string }>('/settings/keys', data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['user_keys'] });
      qc.invalidateQueries({ queryKey: ['active_provider'] });
      qc.invalidateQueries({ queryKey: ['active_text_provider'] });
    },
  });
}

export function useDeleteUserKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (provider: string) => api.del<{ message: string }>(`/settings/keys/${provider}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['user_keys'] });
      qc.invalidateQueries({ queryKey: ['active_provider'] });
      qc.invalidateQueries({ queryKey: ['active_text_provider'] });
    },
  });
}

