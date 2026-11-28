import { Vector3 } from 'three';

export type MeasureUnit = 'metric' | 'imperial';

/**
 * Calculates the Euclidean distance between two points in 3D space.
 * WebXR hit-test points are returned in meters.
 */
export function getDistanceInMeters(p1: Vector3, p2: Vector3): number {
  return p1.distanceTo(p2);
}

/**
 * Formats a distance in meters to a readable centimeter string.
 */
export function formatDistanceToCm(distanceMeters: number): string {
  const cm = distanceMeters * 100;
  return `${cm.toFixed(1)} cm`;
}

/**
 * Formats a distance in meters using either metric (cm / m) or imperial (in / ft in).
 */
export function formatDistanceAuto(distanceMeters: number, unit: MeasureUnit = 'metric'): string {
  if (unit === 'imperial') {
    const totalInches = distanceMeters * 39.3700787;
    if (totalInches < 12) {
      return `${totalInches.toFixed(1)} in`;
    }
    const feet = Math.floor(totalInches / 12);
    const inches = totalInches % 12;
    return `${feet} ft ${inches.toFixed(1)} in`;
  }

  if (distanceMeters >= 1) {
    return `${distanceMeters.toFixed(2)} m`;
  }
  return formatDistanceToCm(distanceMeters);
}
