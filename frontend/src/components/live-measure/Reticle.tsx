import { useRef, useMemo } from 'react';
import * as THREE from 'three';
import { useXRHitTest } from '@react-three/xr';
import { useFrame } from '@react-three/fiber';

interface ReticleProps {
  hitPositionRef: React.MutableRefObject<THREE.Vector3 | null>;
  onSurfaceChange: (found: boolean) => void;
  snapPoints?: THREE.Vector3[];
}

const TRACKABLE_TYPES: XRHitTestTrackableType[] = ['plane', 'point'];
const MISS_GRACE_FRAMES = 18; // ~300ms at 60fps so brief 1-2 frame dropouts don't reset live measurement

export function Reticle({ hitPositionRef, onSurfaceChange, snapPoints }: ReticleProps) {
  const reticleRef = useRef<THREE.Group>(null);
  const ringMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const dotMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const foundRef = useRef(false);
  const hasInitializedPose = useRef(false);
  const isSnappedRef = useRef(false);
  const missCountRef = useRef(0);

  // Pre-allocated math objects (zero GC per frame)
  const matrixHelper = useMemo(() => new THREE.Matrix4(), []);
  const targetPos = useMemo(() => new THREE.Vector3(), []);
  const targetQuat = useMemo(() => new THREE.Quaternion(), []);
  const targetScale = useMemo(() => new THREE.Vector3(1, 1, 1), []);

  useXRHitTest((results, getWorldMatrix) => {
    try {
      if (results.length > 0) {
        const valid = getWorldMatrix(matrixHelper, results[0]);
        if (valid === false) {
          return;
        }
        missCountRef.current = 0;
        targetPos.setFromMatrixPosition(matrixHelper);
        targetQuat.setFromRotationMatrix(matrixHelper);

        // Smart Magnetic Snapping (within 2.5cm of any existing point)
        let snapped = false;
        if (snapPoints && snapPoints.length > 0) {
          for (const pt of snapPoints) {
            if (targetPos.distanceTo(pt) < 0.025) {
              targetPos.copy(pt);
              snapped = true;
              break;
            }
          }
        }
        isSnappedRef.current = snapped;

        if (!hitPositionRef.current) {
          hitPositionRef.current = targetPos.clone();
        } else {
          hitPositionRef.current.copy(targetPos);
        }

        if (!foundRef.current) {
          foundRef.current = true;
          onSurfaceChange(true);
        }
      } else {
        missCountRef.current += 1;
        if (missCountRef.current >= MISS_GRACE_FRAMES) {
          hitPositionRef.current = null;
          hasInitializedPose.current = false;
          isSnappedRef.current = false;
          if (foundRef.current) {
            foundRef.current = false;
            onSurfaceChange(false);
          }
        }
      }
    } catch (err) {
      console.warn('[Reticle] Hit test error:', err);
      // Don't throw, just skip this frame
    }
  }, 'viewer', TRACKABLE_TYPES);

  useFrame(() => {
    const group = reticleRef.current;
    if (!group) return;

    if (foundRef.current && hitPositionRef.current) {
      group.visible = true;
      if (!hasInitializedPose.current) {
        group.position.copy(targetPos);
        group.quaternion.copy(targetQuat);
        hasInitializedPose.current = true;
      } else {
        // Smooth low-pass interpolation for Apple Measure-like glide
        group.position.lerp(targetPos, isSnappedRef.current ? 0.6 : 0.4);
        group.quaternion.slerp(targetQuat, 0.4);
      }
      const scaleVal = isSnappedRef.current ? 1.25 : 1;
      targetScale.set(scaleVal, scaleVal, scaleVal);
      group.scale.lerp(targetScale, 0.25);

      if (ringMatRef.current) {
        ringMatRef.current.opacity = 0.92;
        ringMatRef.current.color.set(isSnappedRef.current ? '#ff7e47' : '#ffffff');
      }
      if (dotMatRef.current) {
        dotMatRef.current.opacity = 1;
        dotMatRef.current.color.set(isSnappedRef.current ? '#ff7e47' : '#ffffff');
      }
    } else {
      group.visible = false;
      targetScale.set(0.75, 0.75, 0.75);
      group.scale.copy(targetScale);
    }
  });

  return (
    <group ref={reticleRef} visible={false}>
      {/* Outer precision ring */}
      <mesh rotation-x={-Math.PI / 2} renderOrder={20}>
        <ringGeometry args={[0.042, 0.048, 40]} />
        <meshBasicMaterial
          ref={ringMatRef}
          color="#ffffff"
          transparent
          opacity={0.92}
          depthTest={false}
        />
      </mesh>
      {/* Subtle inner halo */}
      <mesh rotation-x={-Math.PI / 2} renderOrder={19}>
        <ringGeometry args={[0.014, 0.042, 32]} />
        <meshBasicMaterial
          color="#ffffff"
          transparent
          opacity={0.14}
          depthTest={false}
        />
      </mesh>
      {/* Center pinpoint dot */}
      <mesh rotation-x={-Math.PI / 2} renderOrder={21}>
        <circleGeometry args={[0.006, 20]} />
        <meshBasicMaterial
          ref={dotMatRef}
          color="#ffffff"
          transparent
          opacity={1}
          depthTest={false}
        />
      </mesh>
    </group>
  );
}
