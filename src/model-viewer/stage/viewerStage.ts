import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

export type Point = readonly [x: number, y: number, z: number];

const LOWEST_ORBIT = Math.PI / 2 - 0.05;

/** The 3D scene shared by every study: renderer, lights, camera, orbit controls and the ground disc. */
export function createViewerStage(host: HTMLElement) {
  const canvas = document.createElement("canvas");
  host.append(canvas);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0xc5c5bf);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 5000);
  scene.add(new THREE.HemisphereLight(0xf4f0e6, 0x6d7a62, 0.9));
  const sun = new THREE.DirectionalLight(0xffffff, 1.15);
  sun.position.set(1, 1.6, 0.4);
  scene.add(sun);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(8, 48), new THREE.MeshLambertMaterial({ color: 0xd5cfbf }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.05;
  ground.visible = false;
  scene.add(ground);
  const controls = new OrbitControls(camera, canvas);
  controls.maxPolarAngle = LOWEST_ORBIT;

  const setGroundRadius = (radius: number) => {
    ground.geometry.dispose();
    ground.geometry = new THREE.CircleGeometry(radius, 48);
  };
  return {
    host,
    canvas,
    renderer,
    scene,
    camera,
    controls,
    ground,
    setGroundRadius,
    aim(position: Point, target: Point): void {
      camera.position.set(...position);
      controls.target.set(...target);
      controls.update();
    },
    /** Looks at the centre of a model from `direction`, scaled by the model's radius. */
    aimAround(center: THREE.Vector3, radius: number, [x, y, z]: Point): void {
      camera.position.copy(center).add(new THREE.Vector3(radius * x, radius * y, radius * z));
      controls.target.copy(center);
      controls.update();
    },
    /** Default view and ground disc for a model of this width, depth and height. */
    frame([width, depth, height]: Point): void {
      const radius = Math.max(width, depth, 8);
      camera.position.set(radius * 1.45, Math.max(height, 4) * 1.25, radius * 1.45);
      controls.target.set(0, height * 0.42, 0);
      controls.update();
      setGroundRadius(radius * 0.9);
    },
    /** Undo what the previous study set on the scene. */
    reset(): void {
      controls.maxPolarAngle = LOWEST_ORBIT;
      controls.minPolarAngle = 0;
      scene.environment = null;
      ground.position.set(0, -0.05, 0);
      ground.visible = false;
    },
    resize(): void {
      const rect = host.getBoundingClientRect();
      const width = Math.max(1, rect.width);
      const height = Math.max(1, rect.height);
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    }
  };
}

export type ViewerStage = ReturnType<typeof createViewerStage>;
