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
    if (!overlayElement) return null;
    return createXRStore({
      domOverlay: { root: overlayElement } as any,
      requiredFeatures: ['hit-test'],
      optionalFeatures: ['local-floor'],
      meshDetection: false,
      planeDetection: false,
      depthSensing: false,
      anchors: false,
      layers: false,
      hand: false,
      controller: false,
      offerSession: false,
    } as any);
  }, [overlayElement]);

  const [pointA, setPointA] = useState<THREE.Vector3 | null>(null);
  const [measurements, setMeasurements] = useState<CompletedMeasurement[]>([]);
  const [unit, setUnit] = useState<MeasureUnit>('metric');
  const [isSurfaceFound, setIsSurfaceFound] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isCanvasReady, setIsCanvasReady] = useState(false);
  const [isStarting, setIsStarting] = useState(false);

  const hitPositionRef = useRef<THREE.Vector3 | null>(null);
  const liveDistanceTextRef = useRef<HTMLSpanElement | null>(null);
  const nextIdRef = useRef(1);

  // Cleanup XR session on unmount or tab background
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible' && sessionActive) {
        try {
          const session = (store as any)?.getState?.()?.session;
          if (session) session.end().catch(() => {});
        } catch {
          // ignore
        } finally {
          onSessionEnd();
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      try {
        const session = (store as any)?.getState?.()?.session;
        if (session) session.end().catch(() => {});
      } catch {
        // ignore
      }
    };
  }, [sessionActive, store, onSessionEnd]);

  const handleCapture = useCallback(() => {
    if (!isSurfaceFound || !hitPositionRef.current) return;

    const currentPos = hitPositionRef.current.clone();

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
  }, [isSurfaceFound, pointA]);

  const handleUndo = useCallback(() => {
    if (pointA) {
      setPointA(null);
    } else {
      setMeasurements((prev) => prev.slice(0, -1));
    }
  }, [pointA]);

  const handleClearAll = useCallback(() => {
    setPointA(null);
    setMeasurements([]);
  }, []);

  const toggleUnit = useCallback(() => {
    setUnit((prev) => (prev === 'metric' ? 'imperial' : 'metric'));
  }, []);

  const startAR = useCallback(async () => {
    if (isStarting || !store || !isCanvasReady) return;

    setIsStarting(true);
    setCameraError(null);

    try {
      // Explicitly request camera permission before entering WebXR
      const permResult = await requestCameraPermission();
      onPermissionChange(permResult.state);

      if (permResult.state !== 'granted') {
        setCameraError(
          permResult.error ||
            'Camera permission is required for Live AR Measurement.'
        );
        return;
      }

      try {
        const session = await store.enterAR();
        if (session) {
          session.addEventListener('end', () => {
            onSessionEnd();
          });
        }
        onSessionStart();
      } catch (err: any) {
        logger.debug('[WebXR] AR session rejected:', err);
        if (onUnsupported) {
          setCameraError(null);
          onUnsupported();
        } else {
          setCameraError(err?.message || 'Unable to start AR session on this device.');
        }
      }
    } finally {
      setIsStarting(false);
    }
  }, [isStarting, store, isCanvasReady, onPermissionChange, onSessionStart, onSessionEnd, onUnsupported]);

  const handleExit = useCallback(() => {
    try {
      const session = (store as any)?.getState?.()?.session;
      if (session) {
        session.end().catch(() => {});
      }
    } catch {
      // ignore
    } finally {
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
              {pointA ? (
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
            <div className="flex flex-col items-center gap-3 mb-24 pointer-events-none">
              {measurements.length > 0 && (
                <div className="flex flex-wrap justify-center gap-2 max-w-md pointer-events-auto">
                  {measurements.slice(-4).map((m, idx) => (
                    <div
                      key={m.id}
                      className="rounded-full bg-black/70 backdrop-blur-md border border-white/15 px-3.5 py-1.5 text-xs font-semibold text-white shadow-md tabular-nums"
                    >
                      #{measurements.length - Math.min(measurements.length, 4) + idx + 1}:{' '}
                      {formatDistanceAuto(m.distanceMeters, unit)}
                    </div>
                  ))}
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
          gl={{ alpha: true, antialias: true, powerPreference: 'high-performance' }}
          onCreated={({ gl }) => {
            gl.setClearColor(0x000000, 0);
            setIsCanvasReady(true);
          }}
        >
          {store && (
            <XR store={store}>
              <ambientLight intensity={1} />
              <Reticle
                hitPositionRef={hitPositionRef}
                onSurfaceChange={setIsSurfaceFound}
              />
              {measurements.map((m) => (
                <MeasurementLine
                  key={m.id}
                  pointA={m.pointA}
                  pointB={m.pointB}
                  unit={unit}
                />
              ))}
              {pointA && (
                <MeasurementLine
                  pointA={pointA}
                  hitPositionRef={hitPositionRef}
                  isLive
                  unit={unit}
                  liveDistanceTextRef={liveDistanceTextRef}
                />
              )}
            </XR>
          )}
        </Canvas>
      </div>
    </>
  );
}
