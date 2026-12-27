import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { WebGPURenderer } from "three/webgpu";
import { zoomBySurfaceDistance } from "@/city-editor/renderers/cursorZoom";
import { setFortificationRenderer } from "@/city3d/three/fortificationAssets";
import { createOpaqueCanvas } from "@/city3d/three/opaqueCanvas";

/** The renderer with its scene, camera, sun and ground: what the 3D view keeps from its first opening to its disposal. */
export interface CityStage {
  renderer: WebGPURenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  sun: THREE.DirectionalLight;
  ground: THREE.Mesh;
  dispose(): void;
}

interface CityStageOptions {
  viewport: HTMLElement;
  /** Drawn behind the city. */
  backdrop: THREE.Object3D;
  sunIntensity: number;
  /** The nearest building or ground point on a ray, which cursor zoom moves toward. */
  surfaceAt: (caster: THREE.Raycaster) => THREE.Vector3 | null;
  onCameraChange: () => void;
  /** Whether the view was disposed while the renderer was starting. */
  isCancelled: () => boolean;
}

function furnishStage(renderer: WebGPURenderer, canvas: HTMLCanvasElement, options: CityStageOptions): CityStage {
  setFortificationRenderer(renderer);
  // Shadows refresh from each light. The renderer flag only enables them.
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000);
  const scene = new THREE.Scene();
  scene.add(options.backdrop);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.5, 80000);
  scene.add(new THREE.HemisphereLight(0xf4f0e6, 0x6d7a62, 0.9));
  const sun = new THREE.DirectionalLight(0xffffff, options.sunIntensity);
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.autoUpdate = false;
  scene.add(sun, sun.target);
  const groundMaterial = new THREE.MeshLambertMaterial({ color: 0xd5cfbf });
  const ground = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(new THREE.CircleGeometry(20, 64), groundMaterial);
  ground.name = "ce-ground";
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.2;
  ground.receiveShadow = true;
  scene.add(ground);
  const opaqueCanvas = createOpaqueCanvas();
  scene.add(opaqueCanvas.mesh);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = false;
  controls.zoomToCursor = true;
  // Keep the target on its horizontal ground plane. Screen-space cursor zoom
  // can lift it into the air, collapsing dolly and pan distances above the city.
  controls.screenSpacePanning = false;
  controls.maxPolarAngle = Math.PI / 2 - 0.05;
  zoomBySurfaceDistance(controls, camera, canvas, options.surfaceAt);
  controls.addEventListener("change", options.onCameraChange);
  return {
    renderer,
    scene,
    camera,
    controls,
    sun,
    ground,
    dispose() {
      ground.geometry.dispose();
      groundMaterial.dispose();
      opaqueCanvas.dispose();
      controls.removeEventListener("change", options.onCameraChange);
      controls.dispose();
      sun.shadow.dispose();
      renderer.dispose();
    }
  };
}

/** Starts the renderer; null when the browser has none. A renderer that starts at once gives the stage at once. */
export function createCityStage(options: CityStageOptions): CityStage | null | Promise<CityStage | null> {
  const canvas = document.createElement("canvas");
  canvas.className = "ce-3d-canvas";
  options.viewport.appendChild(canvas);
  let created: WebGPURenderer;
  try {
    // Opaque 8-bit output. The default half-float target exists for HDR, and this view does not tone-map.
    created = new WebGPURenderer({
      canvas,
      antialias: true,
      alpha: false,
      outputBufferType: THREE.UnsignedByteType
    });
  } catch {
    canvas.remove();
    return null;
  }
  const fail = () => {
    created.dispose();
    canvas.remove();
    return null;
  };
  const finish = () => (options.isCancelled() ? fail() : furnishStage(created, canvas, options));
  const pending = created.init?.();
  if (pending && typeof (pending as Promise<unknown>).then === "function")
    return Promise.resolve(pending).then(finish, fail);
  return finish();
}
