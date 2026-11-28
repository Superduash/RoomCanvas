import { useRef, useMemo } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { formatDistanceAuto, getDistanceInMeters, type MeasureUnit } from '../../lib/arMath';

export interface CompletedMeasurement {
  id: number;
  pointA: THREE.Vector3;
  pointB: THREE.Vector3;
  distanceMeters: number;
}

interface MeasurementLineProps {
  pointA: THREE.Vector3;
  pointB?: THREE.Vector3;
  hitPositionRef?: React.MutableRefObject<THREE.Vector3 | null>;
  isLive?: boolean;
  unit?: MeasureUnit;
  liveDistanceTextRef?: React.RefObject<HTMLSpanElement | null>;
  isSelected?: boolean;
}

export function MeasurementLine({
  pointA,
  pointB,
  hitPositionRef,
  isLive,
  unit = 'metric',
  liveDistanceTextRef,
  isSelected = false,
}: MeasurementLineProps) {
  const lineRef = useRef<THREE.Mesh>(null);

  // Responsive line and marker sizing: crisp and thin on mobile, clean and visible on desktop
  const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
  const lineRadius = isMobile ? 0.0022 : 0.0040;
  const markerRadius = isMobile ? 0.0065 : 0.0095;

  // Reusable geometry and materials
  const geometry = useMemo(() => new THREE.CylinderGeometry(lineRadius, lineRadius, 1, 10), [lineRadius]);
  const material = useMemo(
    () => new THREE.MeshBasicMaterial({
      color: isSelected ? '#ff7e47' : '#ffffff',
      transparent: true,
      opacity: 0.95,
      depthTest: false
    }),
    [isSelected]
  );
  const markerGeo = useMemo(() => new THREE.SphereGeometry(markerRadius, 16, 16), [markerRadius]);
  const markerMat = useMemo(
    () => new THREE.MeshBasicMaterial({
      color: isSelected ? '#ff7e47' : '#ffffff',
      depthTest: false
    }),
    [isSelected]
  );

  // Pre-allocated math helpers
  const midpoint = useMemo(() => new THREE.Vector3(), []);
  const orientation = useMemo(() => new THREE.Matrix4(), []);
  const upVector = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const rotationOffset = useMemo(
    () =>
      new THREE.Matrix4().set(
        1, 0, 0, 0,
        0, 0, 1, 0,
        0, -1, 0, 0,
        0, 0, 0, 1
      ),
    []
  );

  useFrame(() => {
    const mesh = lineRef.current;
    if (!mesh) return;

    const currentB = isLive ? hitPositionRef?.current : pointB;
    if (!currentB) {
      mesh.visible = false;
      if (isLive && liveDistanceTextRef?.current) {
        liveDistanceTextRef.current.textContent = 'Aim at end point';
      }
      return;
    }

    const distance = getDistanceInMeters(pointA, currentB);
    if (distance < 0.005) {
      mesh.visible = false;
      if (isLive && liveDistanceTextRef?.current) {
        liveDistanceTextRef.current.textContent = formatDistanceAuto(0, unit);
      }
      return;
    }

    midpoint.copy(pointA).lerp(currentB, 0.5);
    mesh.position.copy(midpoint);
    mesh.scale.set(1, distance, 1);

    orientation.lookAt(pointA, currentB, upVector);
    orientation.multiply(rotationOffset);
    mesh.quaternion.setFromRotationMatrix(orientation);
    mesh.visible = true;

    if (isLive && liveDistanceTextRef?.current) {
      liveDistanceTextRef.current.textContent = formatDistanceAuto(distance, unit);
    }
  });

  return (
    <group>
      <mesh position={pointA} geometry={markerGeo} material={markerMat} renderOrder={15} />
      {!isLive && pointB && (
        <mesh position={pointB} geometry={markerGeo} material={markerMat} renderOrder={15} />
      )}
      <mesh ref={lineRef} geometry={geometry} material={material} visible={false} renderOrder={12} />
    </group>
  );
}
