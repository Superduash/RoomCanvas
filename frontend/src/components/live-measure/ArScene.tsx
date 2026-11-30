import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Canvas } from '@react-three/fiber';
import { createXRStore, XR } from '@react-three/xr';
import * as THREE from 'three';
import { Reticle } from './Reticle';
import { MeasurementLine, type CompletedMeasurement } from './MeasurementLine';
import { CaptureButton } from './CaptureButton';
import { formatDistanceAuto, getDistanceInMeters, type MeasureUnit } from '../../lib/arMath';
import { queryCameraPermission, type CameraPermissionState } from '../../lib/permissions';
import { buildDebugReport, mapXrError, type XrErrorInfo } from '../../lib/xrSupport';
import { Button } from '../primitives/Button';
import { X, Undo2, Trash2, Ruler, Camera, Copy, ScanLine, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { logger } from '../../lib/logger';
import { cn } from '../../lib/utils';

type XRStoreInstance = ReturnType<typeof createXRStore>;
type ArSessionInit = XRSessionInit & { domOverlay?: { root: Element } };

/**
 * One store per mounted ArScene.
 * The feature list is explicit on purpose: the library's defaults also ask for
 * mesh/plane detection, anchors, hand tracking, layers... which we do not use.
 */
function makeStore(): XRStoreInstance {
  const init: ArSessionInit = {
    requiredFeatures: ['local-floor', 'hit-test', 'dom-overlay'],
    optionalFeatures: [],
  };
  const store = createXRStore({
    customSessionInit: init, // returned as-is by the library
    controller: false,
    hand: false,
    gaze: false,
    transientPointer: false,
    offerSession: false,
    enterGrantedSession: false,
    emulate: false, // never inject the Quest emulator (it hijacks localhost)
    frameRate: false, // skip updateTargetFrameRate: it can throw after the session exists
  } as any);
  // The library created the overlay root div; tell WebXR to use it.
  const root = store.getState().domOverlayRoot;
  if (root) init.domOverlay = { root };
  return store;
}

const PLAY_STORE_ARCORE = 'https://play.google.com/store/apps/details?id=com.google.ar.core';

export function ArScene() {
  const [store, setStore] = useState<XRStoreInstance | null>(null);
  const [sessionActive, setSessionActive] = useState(false);
  const [canvasReady, setCanvasReady] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<XrErrorInfo | null>(null);
  const [cameraPermission, setCameraPermission] = useState<CameraPermissionState>('unknown');

  const [pointA, setPointA] = useState<THREE.Vector3 | null>(null);
  const [measurements, setMeasurements] = useState<CompletedMeasurement[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [isExtending, setIsExtending] = useState<boolean>(false);
  const [unit, setUnit] = useState<MeasureUnit>('metric');
  const [isSurfaceFound, setIsSurfaceFound] = useState(false);

  const hitPositionRef = useRef<THREE.Vector3 | null>(null);
  const liveDistanceTextRef = useRef<HTMLSpanElement | null>(null);
  const nextIdRef = useRef(1);

  const debug =
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('debug');

  // ── Store lifecycle (StrictMode safe: create in the effect, destroy in the cleanup) ──
  useEffect(() => {
    const s = makeStore();
    setStore(s);
    return () => {
      try {
        s.getState().session?.end().catch(() => {});
      } catch {
        // ignore
      }
      s.destroy();
      setStore(null);
    };
  }, []);

  // ── Mirror the real XR session into React state ──
  useEffect(() => {
    if (!store) return;
    const sync = () => setSessionActive(store.getState().session != null);
    sync();
    return store.subscribe(sync);
  }, [store]);

  // ── Reset measuring state whenever the session is not active ──
  useEffect(() => {
    if (sessionActive) return;
    setPointA(null);
    setMeasurements([]);
    setSelectedId(null);
    setIsExtending(false);
    setIsSurfaceFound(false);
    hitPositionRef.current = null;
  }, [sessionActive]);

  // ── Camera permission: read-only status. We never open the camera ourselves. ──
  useEffect(() => {
    let alive = true;
    queryCameraPermission().then((s) => {
      if (alive) setCameraPermission(s);
    });
    return () => {
      alive = false;
    };
  }, []);

  // ── The element Chrome shows on top of the camera during AR (created by the library) ──
  const overlayRoot = useMemo(
    () => (store?.getState().domOverlayRoot as HTMLElement | undefined) ?? null,
    [store],
  );

  useEffect(() => {
    if (!overlayRoot) return;
    overlayRoot.id = 'xr-overlay';
    Object.assign(overlayRoot.style, { position: 'fixed', inset: '0', pointerEvents: 'none' });
    // Taps on our buttons must not also count as an XR "select".
    const onBeforeSelect = (e: Event) => {
      if (e.target !== overlayRoot) e.preventDefault();
    };
    overlayRoot.addEventListener('beforexrselect', onBeforeSelect);
    return () => overlayRoot.removeEventListener('beforexrselect', onBeforeSelect);
  }, [overlayRoot]);

  // ── End the session only if the tab stays hidden for 2 s (a system dialog is not enough) ──
  useEffect(() => {
    if (!sessionActive || !store) return;
    let timer: number | undefined;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        timer = window.setTimeout(() => {
          store.getState().session?.end().catch(() => {});
        }, 2000);
      } else if (timer !== undefined) {
        window.clearTimeout(timer);
        timer = undefined;
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [sessionActive, store]);

  // ── Snap points for the reticle ──
  const snapPoints = useMemo(() => {
    const pts: THREE.Vector3[] = [];
    measurements.forEach((m) => pts.push(m.pointA, m.pointB));
    return pts;
  }, [measurements]);

  // ── Measuring actions (same behaviour as before) ──
  const handleCapture = useCallback(() => {
    if (!isSurfaceFound || !hitPositionRef.current) return;
    const currentPos = hitPositionRef.current.clone();

    if (isExtending && selectedId) {
      const target = measurements.find((m) => m.id === selectedId);
      if (target) {
        const dist = getDistanceInMeters(target.pointA, currentPos);
        if (dist >= 0.005) {
          setMeasurements((prev) =>
            prev.map((m) =>
              m.id === selectedId ? { ...m, pointB: currentPos, distanceMeters: dist } : m,
            ),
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
      if (dist < 0.005) return;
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

  const handleStartExtend = useCallback(
    (id: number) => {
      const target = measurements.find((m) => m.id === id);
      if (!target) return;
      setSelectedId(id);
      setIsExtending(true);
      setPointA(target.pointA);
    },
    [measurements],
  );

  const handleDeleteSelected = useCallback(
    (id: number) => {
      setMeasurements((prev) => prev.filter((m) => m.id !== id));
      if (selectedId === id) {
        setSelectedId(null);
        if (isExtending) {
          setIsExtending(false);
          setPointA(null);
        }
      }
    },
    [selectedId, isExtending],
  );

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

  // ── Start / exit ──
  const startAR = useCallback(async () => {
    if (!store || !canvasReady || starting) return;
    setStarting(true);
    setError(null);
    try {
      // IMPORTANT: this must be the first await after the tap, so the user gesture is still valid.
      // Chrome asks for the camera itself. Do not call getUserMedia before this.
      await store.enterAR();
    } catch (err) {
      logger.error('[AR] enterAR failed', err);
      // If the session was created but the setup failed, close it so the camera is released.
      try {
        await store.getState().session?.end();
      } catch {
        // ignore
      }
      setError(mapXrError(err));
    } finally {
      setStarting(false);
    }
  }, [store, canvasReady, starting]);

  const handleExit = useCallback(() => {
    try {
      store?.getState().session?.end().catch(() => {});
    } catch {
      // ignore
    }
  }, [store]);

  const copyDetails = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(buildDebugReport(error?.details));
    } catch {
      // ignore
    }
  }, [error]);

  // ── UI shown on top of the camera (rendered into the XR DOM overlay root) ──
  const overlayUi = (
    <div className="relative w-full h-full flex flex-col justify-between p-4 pt-[max(16px,env(safe-area-inset-top))] pb-[max(24px,env(safe-area-inset-bottom))]">
      {/* Top bar */}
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
                title="Clear all"
              >
                <Trash2 size={16} />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Live pill */}
      <div className="flex flex-col items-center pointer-events-none mt-2">
        {isExtending ? (
          <div className="rounded-full bg-accent text-white px-5 py-2 shadow-2xl border border-white/20 animate-pulse">
            <span ref={liveDistanceTextRef} className="text-base font-bold tracking-tight">
              Aim and tap + to extend the line
            </span>
          </div>
        ) : pointA ? (
          <div className="rounded-full bg-white text-slate-900 px-5 py-2 shadow-2xl border border-black/10">
            <span ref={liveDistanceTextRef} className="text-lg font-bold tracking-tight tabular-nums">
              Aim at the end point
            </span>
          </div>
        ) : (
          <div className="rounded-full bg-black/60 backdrop-blur-md border border-white/15 px-4 py-1.5 text-xs font-medium text-white/95 shadow-lg">
            {isSurfaceFound
              ? 'Surface found. Tap + to start measuring'
              : 'Move your phone slowly to find a surface'}
          </div>
        )}
      </div>

      {/* Saved measurements */}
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
                        : 'bg-black/70 backdrop-blur-md border border-white/15 text-white hover:bg-black/80',
                    )}
                  >
                    <span>
                      #{measurements.length - Math.min(measurements.length, 4) + idx + 1}:{' '}
                      {formatDistanceAuto(m.distanceMeters, unit)}
                    </span>
                  </button>
                );
              })}
            </div>

            {selectedId && !isExtending && (
              <div className="flex items-center gap-2 mt-1 bg-black/80 backdrop-blur-md border border-white/20 rounded-full px-3 py-1 shadow-lg">
                <button
                  type="button"
                  onClick={() => handleStartExtend(selectedId)}
                  className="text-[11px] font-semibold text-accent hover:underline"
                >
                  Adjust / extend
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
  );

  return (
    <>
      {/* Before the session: start screen */}
      {!sessionActive && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center p-6 text-center bg-bg text-text-primary pt-[env(safe-area-inset-top)]">
          <ScanLine className="w-16 h-16 text-accent mb-4" />
          <h1 className="text-2xl font-bold mb-2">Live AR measure</h1>
          <p className="text-text-secondary mb-4 max-w-sm">
            Point your camera at a floor or wall, tap + to set the first point, move, then tap + again.
            It is a rough measure. Check with a tape before you buy anything.
          </p>

          {cameraPermission === 'granted' && (
            <div className="inline-flex items-center gap-1.5 rounded-full bg-success/10 border border-success/20 px-3 py-1 text-xs font-medium text-success mb-4">
              <ShieldCheck className="h-3.5 w-3.5" />
              Camera allowed
            </div>
          )}

          {error && (
            <div className="mb-4 max-w-sm p-4 text-sm text-center rounded-xl bg-danger-subtle border border-danger/30 text-danger space-y-3">
              <p className="font-semibold">{error.title}</p>
              <p>{error.message}</p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {error.code === 'NO_AR_RUNTIME' && (
                  <a href={PLAY_STORE_ARCORE} target="_blank" rel="noreferrer">
                    <Button variant="secondary" size="sm">
                      Open Google Play
                    </Button>
                  </a>
                )}
                {error.code === 'NOT_SUPPORTED' && (
                  <Link to="/history">
                    <Button variant="secondary" size="sm">
                      Measure from a photo
                    </Button>
                  </Link>
                )}
                <Button variant="ghost" size="sm" onClick={copyDetails} icon={<Copy size={14} />}>
                  Copy details
                </Button>
              </div>
            </div>
          )}

          <Button
            variant="primary"
            size="lg"
            onClick={startAR}
            disabled={!store || !canvasReady || starting}
            icon={<Camera size={18} />}
            className="shadow-lg"
          >
            {!store || !canvasReady
              ? 'Getting ready...'
              : starting
                ? 'Opening camera...'
                : error
                  ? 'Try again'
                  : 'Start AR measure'}
          </Button>

          {debug && (
            <pre className="mt-6 max-w-full overflow-auto rounded-lg bg-surface border border-border p-3 text-left text-[11px] text-text-secondary whitespace-pre-wrap">
              {buildDebugReport(error?.details)}
            </pre>
          )}
        </div>
      )}

      {/* WebGL canvas. Chrome draws it into the XR layer, so it stays hidden on the page. */}
      <div
        className="fixed inset-0 z-10 pointer-events-none"
        style={{ visibility: sessionActive ? 'visible' : 'hidden' }}
        aria-hidden="true"
      >
        <Canvas
          gl={{ alpha: true, antialias: true, powerPreference: 'high-performance' }}
          onCreated={({ gl }) => {
            gl.setClearColor(0x000000, 0);
            setCanvasReady(true);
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

      {/* The AR UI goes into the overlay root that WebXR actually shows on top of the camera */}
      {sessionActive && overlayRoot ? createPortal(overlayUi, overlayRoot) : null}
    </>
  );
}
