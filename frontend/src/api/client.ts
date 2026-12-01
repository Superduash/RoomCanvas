import { logger } from '../lib/logger';
import { firebaseAuth } from '../lib/firebase';
import { toast } from '../lib/toast';

let initialApiVersion: number | null = null;
let warnedOutdatedVersion = false;

export const API_BASE = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000';
export const API_PREFIX = `${API_BASE}/api`;

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
    this.name = 'ApiError';
  }
}

async function handleResponse<T>(res: Response, method: string, path: string, startMs: number): Promise<T> {
  const elapsed = performance.now() - startMs;
  logger.api(method, `/api${path}`, res.status, elapsed);

  // API-08 compatibility version check
  const rawVer = res.headers.get('X-API-Version');
  const parsedVer = rawVer ? parseInt(rawVer, 10) : null;
  if (initialApiVersion === null && parsedVer !== null && !Number.isNaN(parsedVer)) {
    initialApiVersion = parsedVer;
  } else if (
    initialApiVersion !== null &&
    !warnedOutdatedVersion &&
    (parsedVer === null || Number.isNaN(parsedVer) || parsedVer < initialApiVersion)
  ) {
    warnedOutdatedVersion = true;
    toast.info('Please refresh, the app was updated.', { id: 'api-version-mismatch' });
  }

  if (!res.ok) {
    let backendMsg: string | null = null;
    try {
      const body = await res.json();
      if (typeof body?.detail === 'string' && body.detail.trim()) {
        backendMsg = body.detail.trim();
      } else if (Array.isArray(body?.detail) && body.detail.length > 0) {
        backendMsg = body.detail.map((d: any) => d?.msg).filter(Boolean).join('; ') || null;
      } else if (typeof body?.message === 'string' && body.message.trim()) {
        backendMsg = body.message.trim();
      } else if (typeof body?.error === 'string' && body.error.trim()) {
        backendMsg = body.error.trim();
      }
    } catch {
      /* body wasn't JSON — keep default message */
    }

    let detail = backendMsg || `Request failed with status ${res.status}`;
    if (res.status === 401 && !backendMsg) {
      detail = 'Your session expired — please sign in again.';
    } else if (res.status === 429 && !backendMsg) {
      detail = 'You\'ve hit the rate limit — try again in a few minutes.';
    }

    if (import.meta.env.DEV) {
      if (res.status === 401) logger.info(`API Error on ${method} ${path}: ${detail}`);
      else logger.warn(`API Error on ${method} ${path}: ${detail}`);
    }

    throw new ApiError(detail, res.status);
  }
  // 204 No Content — no body to parse
  if (res.status === 204) return undefined as unknown as T;
  return res.json() as Promise<T>;
}

export async function getAuthHeader(): Promise<Record<string, string>> {
  const user = firebaseAuth.currentUser;
  if (!user) return {};
  try {
    const token = await user.getIdToken();
    return { Authorization: `Bearer ${token}` };
  } catch (err) {
    logger.error('Failed to get auth token', err);
    return {};
  }
}

async function safeFetch<T>(method: string, path: string, options: RequestInit, timeoutMs = 45_000): Promise<T> {
  // Last line of defence: reject invalid path segments before making the request
  if (/\/(NaN|undefined|null)(?=\/|\?|$)/.test(path)) {
    throw new ApiError('Invalid request path', 400);
  }
  
  const start = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const authHeader = await getAuthHeader();
    const headers = { ...options.headers, ...authHeader };
    
    const r = await fetch(`${API_PREFIX}${path}`, { ...options, method, headers, signal: controller.signal });
    return await handleResponse<T>(r, method, path, start);
  } catch (err) {
    if (err instanceof ApiError) throw err;
    
    if ((err as any)?.name === 'AbortError') {
      throw new ApiError('The request took too long and was cancelled. Please try again.', 408);
    }
    
    // Network failure, DNS error, or CORS error
    const elapsed = performance.now() - start;
    if (import.meta.env.DEV) {
      logger.error(`Network Error on ${method} ${path} after ${Math.round(elapsed)}ms:`, err);
    }
    
    // Check if offline
    if (!navigator.onLine) {
      throw new ApiError('You appear to be offline. Please check your internet connection.', 0);
    }
    throw new ApiError("The server didn't respond. It may be waking up or the photo was too large - try again, or use a smaller photo.", 0);
  } finally {
    clearTimeout(timer);
  }
}

export const api = {
  get: <T>(path: string, timeoutMs?: number): Promise<T> => safeFetch<T>('GET', path, {}, timeoutMs),
  
  post: <T>(path: string, body?: unknown, timeoutMs?: number): Promise<T> =>
    safeFetch<T>('POST', path, {
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    }, timeoutMs),

  patch: <T>(path: string, body?: unknown, timeoutMs?: number): Promise<T> =>
    safeFetch<T>('PATCH', path, {
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    }, timeoutMs),
    
  put: <T>(path: string, body?: unknown, timeoutMs?: number): Promise<T> =>
    safeFetch<T>('PUT', path, {
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    }, timeoutMs),

  postForm: <T>(path: string, formData: FormData, timeoutMs?: number): Promise<T> =>
    safeFetch<T>('POST', path, { body: formData }, timeoutMs),

  del: <T>(path: string, timeoutMs?: number): Promise<T> => safeFetch<T>('DELETE', path, {}, timeoutMs),
};

// Image paths are now Supabase Storage keys
// e.g. "uploads/xyz.jpg" → https://PROJECT.supabase.co/storage/v1/object/public/roomcanvas/uploads/xyz.jpg
export function resolveImageUrl(url: string | null | undefined, _width?: number): string {
  if (!url) return '';
  const trimmed = url.trim();
  // Never pass local filesystem paths or file:// URIs to browser <img src> / <a href>
  if (/^(file:|\/tmp\/|[a-zA-Z]:[\\/])/i.test(trimmed)) {
    return '';
  }
  if (/^(https?:\/\/|\/|blob:|data:image\/)/i.test(trimmed)) {
    return trimmed;
  }
  return '';
}
