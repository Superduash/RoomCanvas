import { useRef, useMemo } from 'react';
import * as THREE from 'three';
import { useXRHitTest } from '@react-three/xr';
import { useFrame } from '@react-three/fiber';

interface ReticleProps {
  hitPositionRef: React.MutableRefObject<THREE.Vector3 | null>;
  onSurfaceChange: (found: boolean) => void;
}

export function Reticle({ hitPositionRef, onSurfaceChange }: ReticleProps) {
  const reticleRef = useRef<THREE.Group>(null);
  const ringMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const dotMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const foundRef = useRef(false);
  const hasInitializedPose = useRef(false);

  // Pre-allocated math objects (zero GC per frame)
  const matrixHelper = useMemo(() => new THREE.Matrix4(), []);
  const targetPos = useMemo(() => new THREE.Vector3(), []);
  const targetQuat = useMemo(() => new THREE.Quaternion(), []);
  const targetScale = useMemo(() => new THREE.Vector3(1, 1, 1), []);

  useXRHitTest((results, getWorldMatrix) => {
    if (results.length > 0) {
      getWorldMatrix(matrixHelper, results[0]);
      targetPos.setFromMatrixPosition(matrixHelper);
      targetQuat.setFromRotationMatrix(matrixHelper);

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
      hitPositionRef.current = null;
      hasInitializedPose.current = false;
      if (foundRef.current) {
        foundRef.current = false;
        onSurfaceChange(false);
      }
    }
  }, 'viewer');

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
        group.position.lerp(targetPos, 0.4);
        group.quaternion.slerp(targetQuat, 0.4);
      }
      targetScale.set(1, 1, 1);
      group.scale.lerp(targetScale, 0.25);

      if (ringMatRef.current) ringMatRef.current.opacity = 0.92;
      if (dotMatRef.current) dotMatRef.current.opacity = 1;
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
