import { useState, useEffect } from 'react';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { ArScene } from '../components/live-measure/ArScene';
import { ArUnsupportedFallback } from '../components/live-measure/ArUnsupportedFallback';
import {
  getArAutoPromptEnabled,
  queryCameraPermission,
  requestCameraPermission,
  type CameraPermissionState,
} from '../lib/permissions';
import { ScanLine, ShieldCheck } from 'lucide-react';
import { cn } from '../lib/utils';

export function LiveMeasurePage() {
  const [capability, setCapability] = useState<'supported' | 'unsupported' | 'unknown' | 'checking'>('checking');
  const [sessionActive, setSessionActive] = useState(false);
  const [cameraPermission, setCameraPermission] = useState<CameraPermissionState>('unknown');

  useEffect(() => {
    // iOS Safari does not support WebXR natively
    const isIOS =
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

    if (isIOS) {
      setCapability('unsupported');
      return;
    }

    if (navigator.xr && navigator.xr.isSessionSupported) {
      navigator.xr
        .isSessionSupported('immersive-ar')
        .then((isSupported) => setCapability(isSupported ? 'supported' : 'unsupported'))
        .catch(() => setCapability('unknown'));
    } else {
      setCapability('unsupported');
    }
  }, []);

  // Automatically check and prompt for camera permission when an AR-supported device opens this page
  useEffect(() => {
    if (capability !== 'supported') return;

    let cancelled = false;
    (async () => {
      const current = await queryCameraPermission();
      if (cancelled) return;
      setCameraPermission(current);

      if ((current === 'prompt' || current === 'unknown') && getArAutoPromptEnabled()) {
        const result = await requestCameraPermission();
        if (!cancelled) {
          setCameraPermission(result.state);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [capability]);

  if (capability === 'checking') {
    return <div className="min-h-screen bg-bg" />;
  }

  if (capability === 'unsupported' || capability === 'unknown') {
    return <ArUnsupportedFallback />;
  }

  return (
    <ErrorBoundary>
      <div
        className={cn(
          'fixed inset-0 z-50 flex flex-col pt-[env(safe-area-inset-top)]',
          sessionActive ? 'bg-transparent pointer-events-none' : 'bg-bg text-text-primary'
        )}
      >
        {!sessionActive && (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
            <ScanLine className="w-16 h-16 text-accent mb-4" />
            <h1 className="text-2xl font-bold mb-2">Live AR Measure</h1>
            <p className="text-text-secondary mb-4 max-w-sm">
              Point your camera at real-world surfaces to measure distances with precision.
            </p>
            {cameraPermission === 'granted' && (
              <div className="inline-flex items-center gap-1.5 rounded-full bg-success/10 border border-success/20 px-3 py-1 text-xs font-medium text-success mb-4">
                <ShieldCheck className="h-3.5 w-3.5" />
                Camera permission granted
              </div>
            )}
            <ArScene
              sessionActive={sessionActive}
              onSessionStart={() => setSessionActive(true)}
              onSessionEnd={() => setSessionActive(false)}
              onUnsupported={() => setCapability('unsupported')}
              cameraPermission={cameraPermission}
              onPermissionChange={setCameraPermission}
            />
          </div>
        )}

        {sessionActive && (
          <ArScene
            sessionActive={sessionActive}
            onSessionStart={() => setSessionActive(true)}
            onSessionEnd={() => setSessionActive(false)}
            onUnsupported={() => setCapability('unsupported')}
            cameraPermission={cameraPermission}
            onPermissionChange={setCameraPermission}
          />
        )}
      </div>
    </ErrorBoundary>
  );
}
