export function getFriendlyApiError(err: any, defaultMessage: string = 'An unexpected error occurred.'): string {
  // If it's a simple string, return it
  if (typeof err === 'string') return err;

  // Extract from axios/fetch response structures
  const status = err?.status ?? err?.response?.status ?? 0;
  const detail = err?.response?.data?.detail ?? err?.message ?? '';

  // Auth/Session specific mapping (like we have in parseSyncError)
  if (status === 503) {
    return 'Service unavailable. Please try again later.';
  }
  if (status === 401) {
    if (detail && !detail.startsWith('Request failed')) return detail;
    return 'Unauthorized. Please sign in again.';
  }

  if (status === 500) {
    if (detail && !detail.startsWith('Request failed') && !detail.toLowerCase().includes('traceback')) {
      return detail;
    }
    return 'An internal server error occurred. We are looking into it.';
  }

  if (status === 429) {
    if (detail && !detail.startsWith('Request failed')) return detail;
    return 'You are doing that too fast. Please slow down.';
  }

  // If the backend actually returned a friendly string in `detail`, we can use it.
  // But if it's a raw exception string (e.g. contains "Exception", "Error:"), we obscure it.
  if (typeof detail === 'string' && detail.trim() !== '') {
    const lowerDetail = detail.toLowerCase();
    if (
        lowerDetail.includes('exception') || 
        lowerDetail.includes('traceback') || 
        lowerDetail.includes('internal error')
    ) {
        return defaultMessage;
    }
    return detail;
  }

  return defaultMessage;
}

export type GenerationErrorCode =
  | 'RATE_LIMIT'
  | 'NO_CREDIT'
  | 'IMAGE_NEEDS_BILLING'
  | 'KEY_INVALID'
  | 'NEEDS_KEY'
  | 'MODEL_UNAVAILABLE'
  | 'NO_IMAGE'
  | 'TIMEOUT'
  | 'SAFETY_BLOCKED'
  | 'BAD_IMAGE'
  | 'PROVIDER_DOWN'
  | 'APP_LIMIT'
  | 'STORAGE_UNAVAILABLE'
  | 'STORAGE_NOT_CONFIGURED'
  | 'DB_ERROR'
  | 'INTERNAL'
  | 'UNKNOWN';

export interface GenerationErrorInfo {
  code: GenerationErrorCode;
  message: string;
  fix?: { label: string; to: string };
}

export function getGenerationErrorInfo(
  error: string | null | undefined,
  errorCode?: string | null
): GenerationErrorInfo {
  let code = (errorCode?.toUpperCase() as GenerationErrorCode | undefined) || undefined;

  if (!code || ![
    'RATE_LIMIT', 'NO_CREDIT', 'IMAGE_NEEDS_BILLING', 'KEY_INVALID', 'NEEDS_KEY',
    'MODEL_UNAVAILABLE', 'NO_IMAGE', 'TIMEOUT', 'SAFETY_BLOCKED', 'BAD_IMAGE',
    'PROVIDER_DOWN', 'APP_LIMIT', 'STORAGE_UNAVAILABLE', 'STORAGE_NOT_CONFIGURED', 
    'DB_ERROR', 'INTERNAL', 'UNKNOWN'
  ].includes(code)) {
    const raw = (error || '').toLowerCase();
    if (raw.includes('free plan') || raw.includes('billing') && raw.includes('gemini')) {
      code = 'IMAGE_NEEDS_BILLING';
    } else if (raw.includes('429') || raw.includes('rate') || raw.includes('quota') || raw.includes('resource_exhausted')) {
      code = 'RATE_LIMIT';
    } else if (raw.includes('402') || raw.includes('insufficient credit') || raw.includes('billing')) {
      code = 'NO_CREDIT';
    } else if (raw.includes('401') || raw.includes('403') || raw.includes('invalid api key') || raw.includes('api key not valid') || raw.includes('permission')) {
      code = 'KEY_INVALID';
    } else if (raw.includes('timeout') || raw.includes('timed out') || raw.includes('deadline')) {
      code = 'TIMEOUT';
    } else if (raw.includes('safety') || raw.includes('blocked') || raw.includes('nsfw')) {
      code = 'SAFETY_BLOCKED';
    } else if (raw.includes('cannot identify image') || raw.includes('unsupported image') || raw.includes('decode')) {
      code = 'BAD_IMAGE';
    } else if (raw.includes('500') || raw.includes('502') || raw.includes('503') || raw.includes('unavailable')) {
      code = 'PROVIDER_DOWN';
    } else {
      code = 'UNKNOWN';
    }
  }

  switch (code) {
    case 'IMAGE_NEEDS_BILLING':
      return {
        code,
        message: "Your Gemini key is on the free plan, and free keys can't make pictures. Turn on billing in Google AI Studio, or try a sample room.",
        fix: { label: 'Open Settings', to: '/settings#api-keys' },
      };
    case 'NEEDS_KEY':
      return {
        code,
        message: 'No AI key is set up yet. Add your Gemini key in Settings to design your own room.',
        fix: { label: 'Add API Key', to: '/settings#api-keys' },
      };
    case 'MODEL_UNAVAILABLE':
      return { code, message: "The AI model we tried isn't available right now. Please try again." };
    case 'NO_IMAGE':
      return { code, message: 'The AI answered with text but no picture. Try again.' };
    case 'RATE_LIMIT':
      return { code, message: "The AI service is busy, or you've used its free limit. Wait a minute and try again." };
    case 'NO_CREDIT':
      return {
        code,
        message: 'Your Replicate account has no credit left. Add credit there, or switch to Gemini in Settings.',
        fix: { label: 'Open Settings', to: '/settings#api-keys' },
      };
    case 'KEY_INVALID':
      return {
        code,
        message: 'Your API key was rejected. Check it in Settings.',
        fix: { label: 'Open Settings', to: '/settings#api-keys' },
      };
    case 'TIMEOUT':
      return { code, message: 'That took too long. Try again. A smaller photo can help.' };
    case 'SAFETY_BLOCKED':
      return { code, message: "The AI wouldn't use this photo. Try a different one." };
    case 'BAD_IMAGE':
      return { code, message: "We couldn't read this photo. Try a JPG or PNG." };
    case 'PROVIDER_DOWN':
      return { code, message: "The AI service isn't answering right now. Try again in a few minutes." };
    case 'APP_LIMIT':
      return {
        code,
        message: "You've reached the daily limit in RoomCanvas. Use your own key in Settings or try again tomorrow.",
        fix: { label: 'Use your own key', to: '/settings#api-keys' },
      };
    case 'STORAGE_UNAVAILABLE':
      return { code, message: 'We made your design but could not save it. Please try again.' };
    case 'STORAGE_NOT_CONFIGURED':
      return { code, message: 'Image storage is not set up on the server.' };
    case 'DB_ERROR':
      return { code, message: 'We could not save your progress. Please try again.' };
    case 'INTERNAL':
      return { code, message: 'Something went wrong on our side. Try again.' };
    default:
      return { code: 'UNKNOWN', message: 'Something went wrong on our side. Try again.' };
  }
}
