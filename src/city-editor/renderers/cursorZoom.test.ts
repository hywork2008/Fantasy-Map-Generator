import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { afterEach, expect, it } from "vitest";
import { firstVisibleHit, zoomBySurfaceDistance } from "./cursorZoom";

let controls: OrbitControls;
afterEach(() => controls.dispose());

/** A flat ground with one distant wall, seen as the city views set their controls up. */
function setup() {
  const canvas = document.createElement("canvas");
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600 }) as DOMRect;
  const camera = new THREE.PerspectiveCamera(45, 800 / 600, 0.1, 20000);
  controls = new OrbitControls(camera, canvas);
  controls.zoomToCursor = true;
  controls.screenSpacePanning = false;
  controls.maxPolarAngle = Math.PI / 2 - 0.05;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000));
  ground.rotation.x = -Math.PI / 2;
  const wall = new THREE.Mesh(new THREE.BoxGeometry(400, 60, 10));
  wall.position.set(0, 30, -800);
  const hidden = new THREE.Mesh(new THREE.BoxGeometry(400, 60, 10));
  hidden.position.set(0, 30, -20);
  hidden.visible = false;
  const objects = [ground, wall, hidden];
  for (const object of objects) object.updateMatrixWorld();
  zoomBySurfaceDistance(controls, camera, canvas, ray => firstVisibleHit(ray.intersectObjects(objects, false)));
  const wheel = (deltaY: number, clientX = 400, clientY = 300) =>
    canvas.dispatchEvent(new WheelEvent("wheel", { deltaY, clientX, clientY, cancelable: true }));
  const look = (position: [number, number, number], target: [number, number, number]) => {
    camera.position.set(...position);
    controls.target.set(...target);
    controls.update();
  };
  return { camera, wheel, look, wall };
}

it("keeps zooming toward distant buildings after a close zoom and a tilt", () => {
  const { camera, wheel, look, wall } = setup();
  look([0, 600, 0.001], [0, 0, 0]);
  for (let i = 0; i < 80; i++) wheel(-100);
  expect(camera.position.y).toBeLessThan(12);
  // Orbiting down leaves the target a few metres ahead, with the wall 800 m away.
  look([0, 10, 12], [0, 9, 0]);
  const facing = camera.getWorldDirection(new THREE.Vector3());
  const before = camera.position.distanceTo(wall.position);
  // Above the middle of the view, where the wall stands behind the ground.
  for (let i = 0; i < 20; i++) wheel(-100, 400, 215);
  expect(camera.position.distanceTo(wall.position)).toBeLessThan(before * 0.5);
  // The view keeps its direction and does not go through the wall.
  expect(camera.getWorldDirection(new THREE.Vector3()).distanceTo(facing)).toBeLessThan(1e-6);
  for (let i = 0; i < 200; i++) wheel(-100, 400, 215);
  expect(camera.position.z).toBeGreaterThan(-800);
  wheel(100);
  expect(controls.screenSpacePanning).toBe(false);
});

it("keeps the point under the cursor in place at low and steep angles", () => {
  const { camera, wheel, look } = setup();
  for (const position of [
    [0, 40, 300],
    [0, 300, 200]
  ] as [number, number, number][]) {
    look(position, [0, 0, 0]);
    camera.updateMatrixWorld();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(0.25, -0.5), camera);
    const point = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3())!;
    for (const deltaY of [-100, -100, 100, -300]) {
      wheel(deltaY, 500, 450);
      camera.updateMatrixWorld();
      const seen = point.clone().project(camera);
      expect(seen.x).toBeCloseTo(0.25, 6);
      expect(seen.y).toBeCloseTo(-0.5, 6);
    }
  }
});
