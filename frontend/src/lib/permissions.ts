export type CameraPermissionState = 'granted' | 'denied' | 'prompt' | 'unknown' | 'unsupported';

const AR_AUTO_PROMPT_KEY = 'roomcanvas_ar_auto_prompt';

export function getArAutoPromptEnabled(): boolean {
  try {
    const val = localStorage.getItem(AR_AUTO_PROMPT_KEY);
    return val === null ? true : val === 'true';
  } catch {
    return true;
  }
}

export function setArAutoPromptEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(AR_AUTO_PROMPT_KEY, String(enabled));
  } catch {
    // ignore storage quota errors
  }
}

export async function queryCameraPermission(): Promise<CameraPermissionState> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return 'unsupported';
  }
  if (navigator.permissions?.query) {
    try {
      const status = await navigator.permissions.query({ name: 'camera' as PermissionName });
      if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt') {
        return status.state;
      }
    } catch {
      // Safari / older browsers may throw on 'camera' permission query
    }
  }
  return 'unknown';
}

export async function requestCameraPermission(): Promise<{
  state: CameraPermissionState;
  error?: string;
}> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return {
      state: 'unsupported',
      error: 'Camera access is not supported in this browser.',
    };
  }

  try {
    // Add timeout to prevent infinite hangs
    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error('Camera permission request timed out')), 30000);
    });
    
    const streamPromise = navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
    });
    
    const stream = await Promise.race([streamPromise, timeoutPromise]);
    
    // Wait a bit before stopping tracks to ensure permission is properly registered
    await new Promise(resolve => setTimeout(resolve, 100));
    
    // Release tracks so WebXR can take exclusive control of the camera
    stream.getTracks().forEach((track) => {
      track.stop();
    });
    
    // Wait another moment to ensure tracks are fully released
    await new Promise(resolve => setTimeout(resolve, 100));
    
    return { state: 'granted' };
  } catch (err: any) {
    if (err?.message?.includes('timeout') || err?.message?.includes('timed out')) {
      return {
        state: 'unknown',
        error: 'Camera permission request timed out. Please try again.',
      };
    }
    if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
      return {
        state: 'denied',
        error:
          'Camera permission was denied. Allow camera access in your browser site settings and tap Retry.',
      };
    }
    if (err?.name === 'NotFoundError' || err?.name === 'DevicesNotFoundError') {
      return {
        state: 'unsupported',
        error: 'No camera was found on this device.',
      };
    }
    if (err?.name === 'NotReadableError' || err?.name === 'TrackStartError') {
      return {
        state: 'unknown',
        error: 'Camera is currently in use by another app. Close it and try again.',
      };
    }
    if (err?.name === 'AbortError') {
      return {
        state: 'unknown',
        error: 'Camera access was aborted. Please try again.',
      };
    }
    if (err?.name === 'OverconstrainedError') {
      return {
        state: 'unknown',
        error: 'Camera constraints could not be satisfied. Try a different device.',
      };
    }
    return {
      state: 'unknown',
      error: err?.message || 'Unable to access camera.',
    };
  }
}
