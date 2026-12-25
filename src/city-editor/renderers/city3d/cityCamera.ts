import * as THREE from "three";
import type { City3dPerformanceSnapshot } from "../renderMetrics";
import type { CityStage } from "./cityStage";

type CameraRig = Pick<CityStage, "camera" | "controls">;
type SavedCamera = NonNullable<City3dPerformanceSnapshot["camera"]>;

/** Looks straight down on `center` at the scale of the 2D map. Stays on +Z: planVertex maps plan +y to -Z, so the far side matches SVG up. */
export function frameCamera(
  { camera, controls }: CameraRig,
  center: readonly [number, number],
  elevation: number,
  halfView: number
): void {
  // Perspective projection at nadir: distance * tan(fov/2) is the visible half-height.
  // SVG fits its square viewBox into the shorter viewport dimension.
  const distance = halfView / Math.min(1, camera.aspect) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  camera.zoom = 1;
  camera.updateProjectionMatrix();
  // Keep the OrbitControls world-up axis on +Y, as before the nadir view.
  // A tiny +Z offset defines screen-up at the pole without a visible tilt.
  camera.position.set(center[0], elevation + distance, -center[1] + 0.001);
  controls.target.set(center[0], elevation, -center[1]);
  camera.up.set(0, 1, 0);
  camera.lookAt(controls.target);
  controls.update();
}

/** The part of the plan in view, as the 2D map takes it over. */
export function planView({
  camera,
  controls
}: CameraRig): { center: readonly [number, number]; halfView: number } | null {
  const target = controls.target;
  const delta = camera.position.clone().sub(target);
  const distance = delta.length();
  if (!Number.isFinite(distance) || distance <= 0) return null;
  // Resolve the viewing ray against the plan plane, then discard its azimuth:
  // 2D always uses north-up and the same plan-space scale.
  const direction = delta.normalize();
  if (direction.y <= 0.01) return null;
  const height = distance * Math.max(0.01, direction.y);
  const halfView =
    (height * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.min(1, camera.aspect)) / camera.zoom;
  return Number.isFinite(halfView) && halfView > 0 ? { center: [target.x, -target.z], halfView } : null;
}

/** Half the width of the ground shown around the camera's target. */
export function visibleHalfExtent(camera: THREE.PerspectiveCamera, focusDistance: number): number {
  return (
    (Math.max(0.001, focusDistance) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.min(1, camera.aspect)) /
    camera.zoom
  );
}

export function saveCamera({ camera, controls }: CameraRig): SavedCamera {
  return {
    position: camera.position.toArray(),
    target: controls.target.toArray(),
    zoom: camera.zoom,
    fov: camera.fov
  };
}

export function restoreCamera({ camera, controls }: CameraRig, saved: SavedCamera): void {
  camera.position.fromArray(saved.position);
  controls.target.fromArray(saved.target);
  camera.zoom = saved.zoom;
  camera.fov = saved.fov;
  camera.updateProjectionMatrix();
  controls.update();
}
