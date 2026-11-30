// Helpers for WebXR (AR) support checks and for turning raw WebXR errors into
// messages a person can act on. No camera is opened here.

export type ArSupport =
  | { supported: true }
  | {
      supported: false;
      reason: 'ios' | 'insecure' | 'in-app-browser' | 'no-webxr' | 'not-supported';
      message: string;
    };

export function isIOS(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

// Facebook/Instagram/WhatsApp-style in-app browsers and Android WebViews do not support immersive AR.
function isInAppBrowser(): boolean {
  const ua = navigator.userAgent;
  return /FBAN|FBAV|Instagram|Line\/|MicroMessenger|; wv\)/i.test(ua);
}

export async function checkArSupport(): Promise<ArSupport> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { supported: false, reason: 'no-webxr', message: 'AR is not available here.' };
  }
  if (isIOS()) {
    return {
      supported: false,
      reason: 'ios',
      message: 'iPhones and iPads do not support live AR in the browser.',
    };
  }
  if (!window.isSecureContext) {
    return {
      supported: false,
      reason: 'insecure',
      message: 'AR needs a secure (https) connection. Open the https address of the site.',
    };
  }
  if (isInAppBrowser()) {
    return {
      supported: false,
      reason: 'in-app-browser',
      message: 'This in-app browser cannot open AR. Open the link in Chrome instead.',
    };
  }
  if (!navigator.xr || !navigator.xr.isSessionSupported) {
    return {
      supported: false,
      reason: 'no-webxr',
      message: 'This browser has no WebXR. Use Chrome on an Android phone that supports ARCore.',
    };
  }
  try {
    const ok = await navigator.xr.isSessionSupported('immersive-ar');
    if (ok) return { supported: true };
  } catch {
    // fall through
  }
  return {
    supported: false,
    reason: 'not-supported',
    message:
      'This phone or browser does not report AR support. You need Chrome on an Android phone that supports ARCore, with "Google Play Services for AR" installed.',
  };
}

export type XrErrorCode =
  | 'USER_GESTURE'
  | 'PERMISSION'
  | 'NO_AR_RUNTIME'
  | 'NOT_SUPPORTED'
  | 'BUSY'
  | 'NOT_READY'
  | 'DEVICE_LOST'
  | 'UNKNOWN';

export interface XrErrorInfo {
  code: XrErrorCode;
  title: string;
  message: string;
  /** Raw "Name: message" text, for the Copy details button and the debug panel. */
  details: string;
}

export function mapXrError(err: unknown): XrErrorInfo {
  const e = err as { name?: string; message?: string } | undefined;
  const name = e?.name ?? 'Error';
  const msg = e?.message ?? String(err ?? '');
  const low = msg.toLowerCase();
  const details = `${name}: ${msg}`;

  if (
    low.includes('runtime for this configuration') ||
    low.includes('arcore') ||
    low.includes('google play services')
  ) {
    return {
      code: 'NO_AR_RUNTIME',
      title: 'AR service is missing',
      message:
        'Google Play Services for AR is not installed, or the install was cancelled. Install or update it from Google Play, then tap Start again.',
      details,
    };
  }
  if (name === 'SecurityError' && (low.includes('gesture') || low.includes('activation'))) {
    return {
      code: 'USER_GESTURE',
      title: 'Tap again',
      message: 'Chrome needs a fresh tap to open the camera. Tap Start again.',
      details,
    };
  }
  if (name === 'NotAllowedError' || name === 'SecurityError' || low.includes('permission')) {
    return {
      code: 'PERMISSION',
      title: 'Camera is blocked',
      message:
        'Allow the camera for this site (tap the lock icon in the address bar, then Permissions, then Camera). Also check Android Settings, Apps, Chrome, Permissions, Camera. Then tap Start again.',
      details,
    };
  }
  if (low.includes('not connected to three.js')) {
    return {
      code: 'NOT_READY',
      title: 'Still loading',
      message: 'AR is still loading. Wait a second and tap Start again.',
      details,
    };
  }
  if (
    name === 'NotSupportedError' ||
    low.includes('session configuration is not supported') ||
    low.includes('unsupported feature')
  ) {
    return {
      code: 'NOT_SUPPORTED',
      title: 'AR is not supported on this phone',
      message:
        'This phone or browser cannot give the AR features the measure tool needs (surface detection). You can still measure from a photo.',
      details,
    };
  }
  if (name === 'InvalidStateError' && low.includes('disconnected')) {
    return {
      code: 'DEVICE_LOST',
      title: 'AR stopped',
      message: 'The AR session ended unexpectedly. Close other camera apps and tap Start again.',
      details,
    };
  }
  if (name === 'InvalidStateError' || name === 'NotReadableError' || low.includes('already')) {
    return {
      code: 'BUSY',
      title: 'Camera is busy',
      message: 'Another app or tab is using the camera. Close it and tap Start again.',
      details,
    };
  }
  return {
    code: 'UNKNOWN',
    title: 'Could not start AR',
    message: 'Something went wrong while opening AR. Tap Start again. If it keeps happening, copy the details and send them to the developer.',
    details,
  };
}

export function buildDebugReport(extra?: string): string {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const standalone =
    typeof window !== 'undefined' && window.matchMedia?.('(display-mode: standalone)').matches;
  return [
    `time: ${new Date().toISOString()}`,
    `url: ${typeof location !== 'undefined' ? location.href : ''}`,
    `userAgent: ${nav?.userAgent ?? ''}`,
    `secureContext: ${typeof window !== 'undefined' ? window.isSecureContext : ''}`,
    `webxr: ${nav && 'xr' in nav ? 'yes' : 'no'}`,
    `installedApp(standalone): ${standalone ? 'yes' : 'no'}`,
    `visibility: ${typeof document !== 'undefined' ? document.visibilityState : ''}`,
    extra ? `error: ${extra}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}
