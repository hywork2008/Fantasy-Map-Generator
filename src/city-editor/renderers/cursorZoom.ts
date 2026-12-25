import * as THREE from "three";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

/** Below this angle under the horizon the view ray meets the ground too far away to orbit around. */
const MIN_GROUND_PIVOT_SLOPE = Math.sin(THREE.MathUtils.degToRad(20));
/** Wheel events this close in time and place are one gesture, which keeps its first surface point. */
const GESTURE_MS = 300;
const GESTURE_PIXELS = 3;

/** The nearest hit on an object that is drawn: raycasting also returns hidden ones. */
export function firstVisibleHit(hits: readonly THREE.Intersection[]): THREE.Vector3 | null {
  const drawn = (object: THREE.Object3D | null): boolean => !object || (object.visible && drawn(object.parent));
  return hits.find(hit => drawn(hit.object))?.point ?? null;
}

/**
 * Makes the wheel move the camera by a share of the distance to what is seen under the cursor. OrbitControls takes a
 * share of the distance to its target instead: after a close zoom the target is right in front of the camera, so once
 * the view was tilted toward distant buildings every further step was a few centimetres.
 *
 * `surfaceAt` returns the first point of the city or its ground on a ray, or null when the ray meets none.
 */
export function zoomBySurfaceDistance(
  controls: OrbitControls,
  camera: THREE.PerspectiveCamera,
  canvas: HTMLElement,
  surfaceAt: (ray: THREE.Raycaster) => THREE.Vector3 | null
): void {
  const raycaster = new THREE.Raycaster();
  const direction = new THREE.Vector3();
  let wheel: WheelEvent | null = null;
  let gesture: { at: number; x: number; y: number; surface: THREE.Vector3 } | null = null;
  let adjusted: { surface: THREE.Vector3; screenSpacePanning: boolean } | null = null;

  const seenAt = (x: number, y: number) => {
    raycaster.setFromCamera(new THREE.Vector2(x, y), camera);
    return surfaceAt(raycaster);
  };
  const surfaceUnder = (event: WheelEvent): THREE.Vector3 | null => {
    const sameGesture =
      gesture &&
      event.timeStamp - gesture.at < GESTURE_MS &&
      Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) <= GESTURE_PIXELS;
    if (gesture && sameGesture) {
      gesture.at = event.timeStamp;
      return gesture.surface;
    }
    const rect = canvas.getBoundingClientRect();
    if (!(rect.width > 0) || !(rect.height > 0)) return null;
    // Several events can come before the next frame updates the camera's matrices.
    camera.updateMatrixWorld();
    // Over the sky, the middle of the view tells how far the city is.
    const surface =
      seenAt(((event.clientX - rect.left) / rect.width) * 2 - 1, 1 - ((event.clientY - rect.top) / rect.height) * 2) ??
      seenAt(0, 0);
    gesture = surface && { at: event.timeStamp, x: event.clientX, y: event.clientY, surface: surface.clone() };
    return gesture?.surface ?? null;
  };

  canvas.addEventListener(
    "wheel",
    event => {
      wheel = event;
    },
    { capture: true, passive: true }
  );
  // OrbitControls sends "start" and "end" around each wheel event it handles, and none for those it ignores.
  controls.addEventListener("start", () => {
    // A recorded event that is no longer being dispatched did not cause this start (a drag did).
    if (!wheel || wheel.eventPhase === Event.NONE) {
      gesture = null;
      return;
    }
    const surface = surfaceUnder(wheel);
    if (!surface) return;
    const distance = Math.min(camera.position.distanceTo(surface), controls.maxDistance);
    direction.copy(controls.target).sub(camera.position);
    if (!(distance > 0) || !(direction.lengthSq() > 0)) return;
    // Same view direction, so the picture does not turn; only the length of the step changes.
    controls.target.copy(camera.position).addScaledVector(direction.normalize(), distance);
    adjusted = { surface, screenSpacePanning: controls.screenSpacePanning };
    // Keeps the direction at low angles too, where the ground-plane mode turns the camera back to the old target.
    controls.screenSpacePanning = true;
  });
  controls.addEventListener("end", () => {
    wheel = null;
    if (!adjusted) return;
    const { surface, screenSpacePanning } = adjusted;
    adjusted = null;
    controls.screenSpacePanning = screenSpacePanning;
    // Orbit and pan around the ground in the middle of the view, not a point in the air.
    direction.copy(controls.target).sub(camera.position).normalize();
    if (direction.y > -MIN_GROUND_PIVOT_SLOPE) return;
    const distance = (surface.y - camera.position.y) / direction.y;
    if (distance > 0) controls.target.copy(camera.position).addScaledVector(direction, distance);
  });
}
