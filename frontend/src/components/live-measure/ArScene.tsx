import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { Canvas } from '@react-three/fiber';
import { createXRStore, XR } from '@react-three/xr';
import * as THREE from 'three';
import { Reticle } from './Reticle';
import { MeasurementLine, type CompletedMeasurement } from './MeasurementLine';
import { CaptureButton } from './CaptureButton';
import { formatDistanceAuto, getDistanceInMeters, type MeasureUnit } from '../../lib/arMath';
import { requestCameraPermission, type CameraPermissionState } from '../../lib/permissions';
import { Button } from '../primitives/Button';
import { X, Undo2, Trash2, Ruler, Camera, Settings as SettingsIcon } from 'lucide-react';
import { Link } from 'react-router-dom';
import { logger } from '../../lib/logger';
import { cn } from '../../lib/utils';

interface ArSceneProps {
  onSessionStart: () => void;
  onSessionEnd: () => void;
  sessionActive?: boolean;
  onUnsupported?: () => void;
  cameraPermission: CameraPermissionState;
  onPermissionChange: (state: CameraPermissionState) => void;
}

export function ArScene({
  onSessionStart,
  onSessionEnd,
  sessionActive,
  onUnsupported,
  cameraPermission,
  onPermissionChange,
}: ArSceneProps) {
  const [overlayElement, setOverlayElement] = useState<HTMLDivElement | null>(null);

  const store = useMemo(() => {
    if (!overlayElement) {
      logger.debug('[WebXR] No overlay element yet, store not created');
      return null;
    }
    
    try {
      logger.debug('[WebXR] Creating XR store with overlay element');
      const xrStore = createXRStore({
        domOverlay: { root: overlayElement } as any,
      } as any);
      logger.debug('[WebXR] XR store created successfully');
      return xrStore;
    } catch (err) {
      logger.debug('[WebXR] Failed to create XR store:', err);
      return null;
    }
  }, [overlayElement]);

  const [pointA, setPointA] = useState<THREE.Vector3 | null>(null);
  const [measurements, setMeasurements] = useState<CompletedMeasurement[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [isExtending, setIsExtending] = useState<boolean>(false);
  const [unit, setUnit] = useState<MeasureUnit>('metric');
  const [isSurfaceFound, setIsSurfaceFound] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isCanvasReady, setIsCanvasReady] = useState(false);
  const [isStarting, setIsStarting] = useState(false);

  const hitPositionRef = useRef<THREE.Vector3 | null>(null);
  const liveDistanceTextRef = useRef<HTMLSpanElement | null>(null);
  const nextIdRef = useRef(1);

  // Compute snap points from existing endpoints for magnetic snapping
  const snapPoints = useMemo(() => {
    const pts: THREE.Vector3[] = [];
    measurements.forEach((m) => {
      pts.push(m.pointA, m.pointB);
    });
    return pts;
  }, [measurements]);

  // Cleanup XR session on unmount or tab background
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible' && sessionActive) {
        logger.debug('[WebXR] Page hidden, ending session');
        try {
          const session = (store as any)?.getState?.()?.session;
          if (session) {
            session.end().catch((err: any) => {
              logger.debug('[WebXR] Visibility end error:', err);
            });
          }
        } catch (err) {
          logger.debug('[WebXR] Visibility cleanup error:', err);
        } finally {
          setIsStarting(false);
          setCameraError(null);
          onSessionEnd();
        }
      }
    };
    
    document.addEventListener('visibilitychange', handleVisibilityChange);
    
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      
      // Cleanup on unmount
      logger.debug('[WebXR] Component unmounting, cleaning up');
      try {
        const session = (store as any)?.getState?.()?.session;
        if (session) {
          session.end().catch((err: any) => {
            logger.debug('[WebXR] Unmount end error:', err);
          });
        }
      } catch (err) {
        logger.debug('[WebXR] Unmount cleanup error:', err);
      }
    };
  }, [sessionActive, store, onSessionEnd]);

  const handleCapture = useCallback(() => {
    if (!isSurfaceFound || !hitPositionRef.current) return;

    const currentPos = hitPositionRef.current.clone();

    if (isExtending && selectedId) {
      // Adjusting / extending existing measurement without restarting
      const target = measurements.find((m) => m.id === selectedId);
      if (target) {
        const dist = getDistanceInMeters(target.pointA, currentPos);
        if (dist >= 0.005) {
          setMeasurements((prev) =>
            prev.map((m) =>
              m.id === selectedId
                ? { ...m, pointB: currentPos, distanceMeters: dist }
                : m
            )
          );
        }
      }
      setIsExtending(false);
      setSelectedId(null);
      setPointA(null);
      return;
    }

    if (!pointA) {
      setPointA(currentPos);
    } else {
      const dist = getDistanceInMeters(pointA, currentPos);
      if (dist < 0.005) return; // Ignore accidental double tap at exact same spot
      const completed: CompletedMeasurement = {
        id: nextIdRef.current++,
        pointA: pointA.clone(),
        pointB: currentPos,
        distanceMeters: dist,
      };
      setMeasurements((prev) => [...prev, completed]);
      setPointA(null);
    }
  }, [isSurfaceFound, pointA, isExtending, selectedId, measurements]);

  const handleStartExtend = useCallback((id: number) => {
    const target = measurements.find((m) => m.id === id);
    if (!target) return;
    setSelectedId(id);
    setIsExtending(true);
    setPointA(target.pointA);
  }, [measurements]);

  const handleDeleteSelected = useCallback((id: number) => {
    setMeasurements((prev) => prev.filter((m) => m.id !== id));
    if (selectedId === id) {
      setSelectedId(null);
      if (isExtending) {
        setIsExtending(false);
        setPointA(null);
      }
    }
  }, [selectedId, isExtending]);

  const handleUndo = useCallback(() => {
    if (isExtending) {
      setIsExtending(false);
      setSelectedId(null);
      setPointA(null);
    } else if (pointA) {
      setPointA(null);
    } else {
      setMeasurements((prev) => prev.slice(0, -1));
    }
  }, [pointA, isExtending]);

  const handleClearAll = useCallback(() => {
    setPointA(null);
    setSelectedId(null);
    setIsExtending(false);
    setMeasurements([]);
  }, []);

  const toggleUnit = useCallback(() => {
    setUnit((prev) => (prev === 'metric' ? 'imperial' : 'metric'));
  }, []);

  const startAR = useCallback(async () => {
    if (isStarting || !store || !isCanvasReady) {
      logger.debug('[WebXR] Cannot start: isStarting=' + isStarting + ', store=' + !!store + ', isCanvasReady=' + isCanvasReady);
      return;
    }

    setIsStarting(true);
    setCameraError(null);
    logger.debug('[WebXR] Starting AR session flow');

    try {
      // Explicitly request camera permission before entering WebXR
      logger.debug('[WebXR] Requesting camera permission');
      const permResult = await requestCameraPermission();
      onPermissionChange(permResult.state);
      logger.debug('[WebXR] Permission result:', permResult.state);

      if (permResult.state !== 'granted') {
        setCameraError(
          permResult.error ||
            'Camera permission is required for Live AR Measurement.'
        );
        setIsStarting(false);
        return;
      }

      // Additional wait to ensure camera is fully released
      logger.debug('[WebXR] Waiting for camera to be fully released...');
      await new Promise(resolve => setTimeout(resolve, 300));

      try {
        logger.debug('[WebXR] Calling store.enterAR()...');
        
        // Add a promise race with timeout to catch hanging sessions
        const sessionPromise = store.enterAR();
        const timeoutPromise = new Promise<never>((_, reject) => {
          setTimeout(() => reject(new Error('XR session creation timed out after 15 seconds')), 15000);
        });
        
        const session = await Promise.race([sessionPromise, timeoutPromise]);
        
        if (!session) {
          throw new Error('enterAR returned null/undefined session');
        }
        
        logger.debug('[WebXR] AR session created, adding event listeners');
        
        // Listen for session end
        session.addEventListener('end', () => {
          logger.debug('[WebXR] Session ended event fired');
          setIsStarting(false);
          setIsSurfaceFound(false);
          onSessionEnd();
        });
        
        // Listen for session errors
        session.addEventListener('error', (event: any) => {
          logger.debug('[WebXR] Session error event:', event);
          setCameraError('AR session encountered an error. Please try again.');
          setIsStarting(false);
        });
        
        // Session started successfully
        logger.debug('[WebXR] AR session started successfully, calling onSessionStart');
        onSessionStart();
        setIsStarting(false);
        
      } catch (err: any) {
        logger.debug('[WebXR] AR session failed:', err);
        
        // Provide user-friendly error messages
        let errorMessage = 'Unable to start AR session on this device.';
        
        if (err?.message?.includes('timeout') || err?.message?.includes('timed out')) {
          errorMessage = 'AR session took too long to start. Try reloading the page.';
        } else if (err?.message?.includes('supported') || err?.message?.includes('available')) {
          errorMessage = 'WebXR AR is not supported on this device or browser.';
          if (onUnsupported) {
            onUnsupported();
          }
        } else if (err?.message?.includes('camera') || err?.message?.includes('permission')) {
          errorMessage = 'Camera access was blocked. Please check your browser permissions.';
        } else if (err?.message?.includes('secure') || err?.message?.includes('https')) {
          errorMessage = 'AR requires a secure connection (HTTPS).';
        } else if (err?.name === 'SecurityError') {
          errorMessage = 'Security settings prevent AR access. Try reloading the page.';
        } else if (err?.name === 'NotSupportedError' || err?.name === 'NotAllowedError') {
          errorMessage = 'WebXR AR features are not supported on this device.';
          if (onUnsupported) {
            onUnsupported();
          }
        } else if (err?.name === 'InvalidStateError') {
          errorMessage = 'AR session failed to initialize. Try reloading the page.';
        } else if (err?.message?.includes('null') || err?.message?.includes('undefined')) {
          errorMessage = 'AR initialization failed. Please reload the page and try again.';
        }
        
        setCameraError(errorMessage);
        setIsStarting(false);
      }
    } catch (err: any) {
      logger.debug('[WebXR] Permission/startup failed:', err);
      setCameraError(err?.message || 'Failed to request camera permission');
      setIsStarting(false);
    }
  }, [isStarting, store, isCanvasReady, onPermissionChange, onSessionStart, onSessionEnd, onUnsupported]);

  const handleExit = useCallback(() => {
    logger.debug('[WebXR] Exit requested');
    try {
      const session = (store as any)?.getState?.()?.session;
      if (session) {
        logger.debug('[WebXR] Ending XR session');
        session.end().catch((err: any) => {
          logger.debug('[WebXR] Session end error:', err);
        });
      }
    } catch (err) {
      logger.debug('[WebXR] Exit error:', err);
    } finally {
      // Ensure we always call onSessionEnd even if there's an error
      setIsStarting(false);
      setCameraError(null);
      onSessionEnd();
    }
  }, [store, onSessionEnd]);

  return (
    <>
      {/* WebXR DOM Overlay — always mounted so enterAR() has a valid visible root */}
      <div
        ref={setOverlayElement}
        id="xr-overlay"
        className="fixed inset-0 z-40 pointer-events-none"
      >
        {sessionActive && (
          <div className="relative w-full h-full flex flex-col justify-between p-4 pt-[max(16px,env(safe-area-inset-top))] pb-[max(24px,env(safe-area-inset-bottom))]">
            {/* Top Bar */}
            <div className="flex items-center justify-between gap-2 pointer-events-auto">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleExit}
                  className="flex items-center gap-1.5 rounded-full bg-black/60 backdrop-blur-md border border-white/15 px-3.5 py-2 text-xs font-semibold text-white shadow-lg active:scale-95 transition-transform"
                  aria-label="Exit AR"
                >
                  <X size={15} />
                  <span>Exit</span>
                </button>
                <button
                  type="button"
                  onClick={toggleUnit}
                  className="flex items-center gap-1.5 rounded-full bg-black/60 backdrop-blur-md border border-white/15 px-3.5 py-2 text-xs font-semibold text-white shadow-lg active:scale-95 transition-transform"
                  aria-label="Toggle measurement unit"
                >
                  <Ruler size={14} />
                  <span>{unit === 'metric' ? 'cm / m' : 'ft / in'}</span>
                </button>
              </div>

              {(pointA || measurements.length > 0) && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleUndo}
                    className="flex items-center justify-center h-9 w-9 rounded-full bg-black/60 backdrop-blur-md border border-white/15 text-white shadow-lg active:scale-95 transition-transform"
                    aria-label="Undo last point"
                    title="Undo"
                  >
                    <Undo2 size={16} />
                  </button>
                  {measurements.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClearAll}
                      className="flex items-center justify-center h-9 w-9 rounded-full bg-black/60 backdrop-blur-md border border-white/15 text-white shadow-lg active:scale-95 transition-transform"
                      aria-label="Clear all measurements"
                      title="Clear All"
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Apple Measure-style Top/Center Live Pill */}
            <div className="flex flex-col items-center pointer-events-none mt-2">
              {isExtending ? (
                <div className="rounded-full bg-accent text-white px-5 py-2 shadow-2xl border border-white/20 animate-pulse">
                  <span ref={liveDistanceTextRef} className="text-base font-bold tracking-tight">
                    Aim & tap + to extend line
                  </span>
                </div>
              ) : pointA ? (
                <div className="rounded-full bg-white text-slate-900 px-5 py-2 shadow-2xl border border-black/10">
                  <span ref={liveDistanceTextRef} className="text-lg font-bold tracking-tight tabular-nums">
                    Aim at end point
                  </span>
                </div>
              ) : (
                <div className="rounded-full bg-black/60 backdrop-blur-md border border-white/15 px-4 py-1.5 text-xs font-medium text-white/95 shadow-lg">
                  {isSurfaceFound
                    ? 'Surface locked — tap + to start measuring'
                    : 'Move phone slowly to detect a surface'}
                </div>
              )}
            </div>

            {/* Bottom: Saved measurements + Capture Button */}
            <div className="flex flex-col items-center gap-2 mb-20 pointer-events-none">
              {measurements.length > 0 && (
                <div className="flex flex-col items-center gap-1.5 pointer-events-auto">
                  <div className="flex flex-wrap justify-center gap-2 max-w-md">
                    {measurements.slice(-4).map((m, idx) => {
                      const isSel = m.id === selectedId;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setSelectedId(isSel ? null : m.id)}
                          className={cn(
                            'rounded-full px-3.5 py-1.5 text-xs font-semibold shadow-md tabular-nums transition-all flex items-center gap-1.5',
                            isSel
                              ? 'bg-accent text-white border border-accent shadow-accent/30 scale-105'
                              : 'bg-black/70 backdrop-blur-md border border-white/15 text-white hover:bg-black/80'
                          )}
                        >
                          <span>#{measurements.length - Math.min(measurements.length, 4) + idx + 1}: {formatDistanceAuto(m.distanceMeters, unit)}</span>
                        </button>
                      );
                    })}
                  </div>

                  {selectedId && !isExtending && (
                    <div className="flex items-center gap-2 mt-1 bg-black/80 backdrop-blur-md border border-white/20 rounded-full px-3 py-1 shadow-lg">
                      <button
                        type="button"
                        onClick={() => handleStartExtend(selectedId)}
                        className="text-[11px] font-semibold text-accent hover:underline flex items-center gap-1"
                      >
                        Adjust / Extend
                      </button>
                      <span className="text-white/30 text-xs">|</span>
                      <button
                        type="button"
                        onClick={() => handleDeleteSelected(selectedId)}
                        className="text-[11px] font-semibold text-danger hover:underline"
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="pointer-events-auto">
              <CaptureButton onClick={handleCapture} disabled={!isSurfaceFound} />
            </div>
          </div>
        )}
      </div>

      {/* Pre-session Launch / Permission Card */}
      {!sessionActive && (
        <div className="relative z-30 flex flex-col items-center mt-2 px-4 pointer-events-auto">
          {cameraError && (
            <div className="mb-4 max-w-sm p-4 text-sm text-center rounded-xl bg-danger-subtle border border-danger/30 text-danger space-y-3">
              <p>{cameraError}</p>
              <div className="flex items-center justify-center gap-2">
                <Button variant="secondary" size="sm" onClick={startAR} icon={<Camera size={14} />}>
                  Retry Permission
                </Button>
                <Link to="/settings#ar-permissions">
                  <Button variant="ghost" size="sm" icon={<SettingsIcon size={14} />}>
                    Settings
                  </Button>
                </Link>
              </div>
            </div>
          )}

          {cameraPermission === 'denied' && !cameraError && (
            <div className="mb-4 max-w-sm p-4 text-sm text-center rounded-xl bg-surface border border-border text-text-secondary space-y-3 shadow-sm">
              <p>Camera access is currently blocked. Allow camera permissions to start AR measurement.</p>
              <div className="flex items-center justify-center gap-2">
                <Button variant="secondary" size="sm" onClick={startAR} icon={<Camera size={14} />}>
                  Request Again
                </Button>
                <Link to="/settings#ar-permissions">
                  <Button variant="ghost" size="sm" icon={<SettingsIcon size={14} />}>
                    Settings
                  </Button>
                </Link>
              </div>
            </div>
          )}

          <Button
            variant="primary"
            size="lg"
            onClick={startAR}
            disabled={!store || !isCanvasReady || isStarting}
            className="shadow-lg"
          >
            {!store || !isCanvasReady
              ? 'Initializing AR...'
              : isStarting
              ? 'Requesting Camera...'
              : cameraPermission === 'granted'
              ? 'Start AR Measure'
              : 'Allow Camera & Start AR'}
          </Button>
        </div>
      )}

      {/* Three.js WebXR Canvas — transparent clearColor so camera passthrough is visible */}
      <div
        className="fixed inset-0 z-10 pointer-events-none"
        style={{ visibility: sessionActive ? 'visible' : 'hidden' }}
      >
        <Canvas
          gl={{ 
            alpha: true, 
            antialias: true, 
            powerPreference: 'high-performance',
            failIfMajorPerformanceCaveat: false // Don't fail on low-end devices
          }}
          frameloop="always" // Required for XR to work properly
          onCreated={({ gl }) => {
            try {
              logger.debug('[WebXR] Canvas created callback');
              gl.setClearColor(0x000000, 0);
              gl.xr.enabled = true; // Explicitly enable XR
              logger.debug('[WebXR] WebGL renderer initialized', {
                xrEnabled: gl.xr.enabled,
                xrSupported: 'xr' in gl
              });
              setIsCanvasReady(true);
            } catch (err) {
              logger.debug('[WebXR] Canvas initialization error:', err);
              setCameraError('Failed to initialize 3D graphics. Try refreshing the page.');
              setIsCanvasReady(false);
            }
          }}
          onError={(err) => {
            logger.debug('[WebXR] Canvas error:', err);
            setCameraError('Graphics error occurred. Try refreshing the page.');
            setIsCanvasReady(false);
          }}
        >
          {store && (
            <XR store={store}>
              <ambientLight intensity={1} />
              <Reticle
                hitPositionRef={hitPositionRef}
                onSurfaceChange={setIsSurfaceFound}
                snapPoints={snapPoints}
              />
              {measurements.map((m) => (
                <MeasurementLine
                  key={m.id}
                  pointA={m.pointA}
                  pointB={m.pointB}
                  unit={unit}
                  isSelected={m.id === selectedId}
                />
              ))}
              {pointA && (
                <MeasurementLine
                  pointA={pointA}
                  hitPositionRef={hitPositionRef}
                  isLive
                  unit={unit}
                  liveDistanceTextRef={liveDistanceTextRef}
                  isSelected={isExtending}
                />
              )}
            </XR>
          )}
        </Canvas>
      </div>
    </>
  );
}
