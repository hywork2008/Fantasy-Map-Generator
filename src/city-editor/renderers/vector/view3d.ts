import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { WebGPURenderer } from "three/webgpu";
import type { ModelQuality } from "@/buildings/modelQuality";
import type { DirtyGridBounds } from "@/city-editor/generators/vector/editing/terrainSculpt";
import type { HeightmapGrid } from "@/city-editor/generators/vector/terrain/heightmapEngine";
import { firstVisibleHit, zoomBySurfaceDistance } from "@/city-editor/renderers/cursorZoom";
import { type FogSettings, readFogSettings } from "@/city-editor/renderers/fogControls";
import { ForestAutoQuality } from "@/city-editor/renderers/forestAutoQuality";
import {
  type City3dPerformanceSnapshot,
  type City3dRenderMetrics,
  collectSceneMetrics
} from "@/city-editor/renderers/renderMetrics";
import { readScenerySettings, type ScenerySettings } from "@/city-editor/renderers/sceneryControls";
import type { SeasonSettings } from "@/city-editor/renderers/seasonControls";
import { createSkyBackdrop } from "@/city-editor/renderers/skyBackdrop";
import { readSunSettings, type SunSettings, updateSun } from "@/city-editor/renderers/sunLighting";
import type { ForestQualityPreference } from "@/city-editor/types/contracts/forest";
import type { SimplificationPreferences } from "@/city-editor/types/contracts/simplification";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorWaterSource } from "@/city-editor/types/vector/relief";
import { fortificationPartsAvailable, setFortificationRenderer } from "@/city3d/three/fortificationAssets";
import { createOpaqueCanvas } from "@/city3d/three/opaqueCanvas";

/** Thinner than this, a mesh is a ground piece and casts no shadow. */
const FLAT_RISE_METERS = 0.3;

/** The mesh editor's lighting settings, as its view and the meshless view share them (P9j-2). */
export interface VectorLighting {
  sun: SunSettings;
  fog: FogSettings;
  scenery: ScenerySettings;
}

import { vectorPickHouse, vectorPickOwner } from "./picking";
import type { VectorRenderData } from "./renderDataTypes";
import { createVectorScene, VectorSceneLayers } from "./scene3d";
import { createVectorSculptOverlay, patchGroundGeometryFromGrid, type VectorSculptBrushCursor } from "./sculptPreview";

export interface Vector3dSculptCallbacks {
  mode: "off" | "sculpt" | "water-source";
  onHover?: (point: Point | null, event: PointerEvent) => void;
  onStrokeStart?: (point: Point, event: PointerEvent) => void;
  onStrokeMove?: (point: Point, event: PointerEvent) => void;
  onStrokeEnd?: (cancelled: boolean) => void;
  onWaterSourceClick?: (point: Point, hitSourceId: string | null, event: PointerEvent) => void;
}

/** A north-up plan view: its center in plan metres and the half-size fitted to the viewport's shorter side. */
export interface VectorPlanView {
  center: readonly [number, number];
  halfView: number;
}

/** World bounds of one picked house's triangles in a batched house mesh. */
function houseBounds(mesh: THREE.Object3D, range: { firstTriangle: number; endTriangle: number }) {
  const position = (mesh as THREE.Mesh).geometry.getAttribute("position"),
    box = new THREE.Box3(),
    point = new THREE.Vector3();
  for (let v = range.firstTriangle * 3; v < range.endTriangle * 3; v++)
    box.expandByPoint(point.fromBufferAttribute(position, v));
  mesh.updateWorldMatrix(true, false);
  return box.applyMatrix4(mesh.matrixWorld);
}
/** The box of the one instance a hit on an instanced mesh found; undefined for any other hit. */
function instanceBounds({ object, instanceId }: THREE.Intersection): THREE.Box3 | undefined {
  if (!(object instanceof THREE.InstancedMesh) || instanceId === undefined) return;
  const matrix = new THREE.Matrix4();
  object.getMatrixAt(instanceId, matrix);
  if (!object.geometry.boundingBox) object.geometry.computeBoundingBox();
  object.updateWorldMatrix(true, false);
  return object.geometry.boundingBox!.clone().applyMatrix4(matrix.premultiply(object.matrixWorld));
}
export function mountVector3d(
  container: HTMLElement,
  data: VectorRenderData,
  onSelect?: (id: string) => void,
  quality: ModelQuality = "high",
  view: {
    simplification?: SimplificationPreferences;
    forestQuality?: ForestQualityPreference;
    /** The trees' display month and a standalone town's latitude (P9j-1). */
    season?: SeasonSettings;
    /** The mesh editor's sun, distance fog and scenery, shared with its view (P9j-2). Edited in place by the panel,
     * which then calls `relight`. */
    lighting?: VectorLighting;
    /** The 2D map's view: the 3D view opens straight above it at the same scale, as the mesh editor's view. */
    planView?: VectorPlanView | null;
  } = {}
) {
  // The mesh editor's forest quality: a fixed level, or automatic from the frame times while the camera moves.
  // Simplification off draws the forest at High, as there.
  const forestQuality = new ForestAutoQuality();
  forestQuality.setPreference(view.simplification?.outskirts === "off" ? "high" : (view.forestQuality ?? "auto"));
  const sceneOptions = () => ({
    quality,
    layers,
    simplification: view.simplification,
    forestQuality: forestQuality.effective,
    season: view.season,
    // Several parts often come at once: one frame shows them all.
    onPartsLoaded: () => requestFrame()
  });
  // Layers survive redraws of this view, so an edit rebuilds only the layers whose inputs changed.
  const layers = new VectorSceneLayers();
  let model = createVectorScene(data, sceneOptions()),
    current = data;
  let renderer: WebGPURenderer;
  try {
    // Opaque 8-bit output. Reversed depth covers the large range; logarithmic depth would run in every material.
    renderer = new WebGPURenderer({
      antialias: true,
      alpha: false,
      outputBufferType: THREE.UnsignedByteType,
      reversedDepthBuffer: true
    });
  } catch (error) {
    model.dispose();
    layers.dispose();
    throw error;
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.setClearColor("#dad6cb");
  renderer.domElement.dataset.vector3d = "true";
  renderer.domElement.dataset.vectorStage = data.stage;
  renderer.domElement.dataset.vectorBuildings = String(
    data.surfaces.reduce((n, s) => n + (s.kind !== "building" ? 0 : s.houses ? new Set(s.houses.ids).size : 1), 0)
  );
  renderer.domElement.dataset.vectorFacilities = String(
    data.surfaces.filter(s => s.kind === "building" && s.buildingKind === "facility").length
  );
  container.replaceChildren(renderer.domElement);
  const scene = new THREE.Scene(),
    camera = new THREE.PerspectiveCamera(45, 1, 1, Math.max(10000, data.extentMeters * 20));
  const sculptOverlay = createVectorSculptOverlay(data.extentMeters);
  scene.add(sculptOverlay.group);
  const opaqueCanvas = createOpaqueCanvas();
  scene.add(opaqueCanvas.mesh);
  const bounds = new THREE.Box3().setFromObject(model.group),
    targetHeight = (bounds.min.y + bounds.max.y) / 2;
  scene.add(model.group, new THREE.HemisphereLight(0xffffff, 0x706552, 2.3));
  const light = new THREE.DirectionalLight(0xffffff, 2);
  scene.add(light, light.target);
  // The mesh editor's sky, scenery and distance fog round the town, and its sun with shadows when set (P9j-2).
  const lighting = view.lighting ?? {
      sun: readSunSettings(),
      fog: readFogSettings(),
      scenery: readScenerySettings()
    },
    sky = createSkyBackdrop(() => draw()),
    atmosphere = new THREE.Fog(0xc5c5bf),
    atmosphereRange = Math.max(600, data.extentMeters / 2);
  scene.add(sky.group);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  light.shadow.mapSize.set(4096, 4096);
  /** The sun on the town's current scene: the mesh editor's sun when set, else this view's own light. */
  const relight = () => {
    const box = new THREE.Box3();
    castShadows(model.group);
    box.setFromObject(model.group);
    fitLight(box);
  };
  /** Lights models laid after the rest of the scene; the sun and the sky stay as they are where they reach round them. */
  const lightLaid = (laid: readonly THREE.Object3D[]) => {
    if (!laid.length) return;
    const box = lit.clone();
    for (const object of laid) {
      castShadows(object);
      box.expandByObject(object);
    }
    if (!box.equals(lit)) fitLight(box);
  };
  const lit = new THREE.Box3();
  const castShadows = (group: THREE.Object3D) => {
    group.updateWorldMatrix(true, true);
    group.traverse(object => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.receiveShadow = true;
      if (mesh.userData.castsNoShadow) return;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      // Flat ground pieces (fields, yards, the glacis) lie a little over the ground: they cast no shadow on it.
      const extent = new THREE.Box3().setFromObject(mesh);
      mesh.castShadow =
        !extent.isEmpty() &&
        extent.max.y - extent.min.y >= FLAT_RISE_METERS &&
        materials.some(m => !m.transparent || m.opacity >= 1);
    });
  };
  const fitLight = (box: THREE.Box3) => {
    lit.copy(box);
    sky.fitBounds(box.isEmpty() ? bounds : box);
    if (lighting.sun.enabled) updateSun(light, box.isEmpty() ? bounds : box, lighting.sun);
    else {
      light.intensity = 2;
      light.color.set(0xffffff);
      light.castShadow = false;
      light.position.set(
        data.center[0] - data.extentMeters,
        targetHeight + data.extentMeters * 2,
        -data.center[1] + data.extentMeters
      );
      light.target.position.set(data.center[0], targetHeight, -data.center[1]);
      light.target.updateMatrixWorld();
    }
  };
  relight();
  const controls = new OrbitControls(camera, renderer.domElement);
  // The mesh editor's controls: the wheel zooms toward the cursor and panning stays on the ground plane.
  controls.enableDamping = false;
  controls.zoomToCursor = true;
  controls.screenSpacePanning = false;
  controls.maxPolarAngle = Math.PI / 2 - 0.05;
  controls.maxDistance = data.extentMeters * 5;
  const groundAt = (x: number, z: number) => {
    const ray = new THREE.Raycaster(new THREE.Vector3(x, bounds.max.y + 1, z), new THREE.Vector3(0, -1, 0));
    // The ground alone answers almost every point; the whole city (every building and tree) only where the ground
    // has a hole, such as flat water cut out of the land.
    const ground = ray.intersectObject(model.ground, false);
    if (ground.length) return ground[ground.length - 1].point.y;
    const hits = ray.intersectObject(model.group, true);
    return hits.length ? hits[hits.length - 1].point.y : model.group.position.y;
  };
  // Orbiting can carry the camera into a hill, where the underside of the ground would stop it: no surface counts there.
  const upward = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
  zoomBySurfaceDistance(controls, camera, renderer.domElement, ray => {
    upward.ray.origin.copy(ray.ray.origin);
    if (upward.intersectObject(model.ground, false).length) return null;
    return firstVisibleHit(ray.intersectObject(model.group, true));
  });
  // Straight above the 2D view at its scale. A tiny +Z offset defines screen-up at the pole without a visible tilt.
  const framePlan = (plan: VectorPlanView) => {
    const halfView = Math.max(1, plan.halfView),
      elevation = groundAt(plan.center[0], -plan.center[1]),
      distance = halfView / Math.min(1, camera.aspect) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    camera.position.set(plan.center[0], elevation + distance, -plan.center[1] + 0.001);
    controls.target.set(plan.center[0], elevation, -plan.center[1]);
    camera.up.set(0, 1, 0);
    camera.lookAt(controls.target);
    controls.update();
  };
  const initialPlan =
    view.planView?.center.every(Number.isFinite) && view.planView.halfView > 0
      ? view.planView
      : { center: data.center, halfView: data.extentMeters / 2 };
  {
    // The camera aspect is known before the first frame, so the framing matches the 2D map's fit.
    const rect = container.getBoundingClientRect();
    camera.aspect = Math.max(1, rect.width) / Math.max(300, rect.height);
    camera.updateProjectionMatrix();
  }
  framePlan(initialPlan);
  let lastFrame: City3dRenderMetrics | null = null;
  let frame = 0,
    previousFrame: { at: number; endedAt: number } | undefined,
    moving = false,
    gpuReady = false,
    disposed = false;
  const draw = () => {
      if (!gpuReady) return;
      const start = performance.now();
      // Houses near the camera take their detailed models and façades before the frame is drawn.
      const lod = model.updateCamera(camera, renderer.domElement.clientHeight);
      renderer.domElement.dataset.vectorDetailedHouses = String(lod.detailedHouses);
      lightLaid(lod.laid);
      // The fog's onset follows the camera's focus, as in the mesh editor's view; its colour the haze before the hills.
      const focus = camera.position.distanceTo(controls.target);
      atmosphere.near = (focus * lighting.fog.startPercent) / 100;
      atmosphere.far =
        atmosphere.near + Math.max(atmosphereRange, focus * 0.75) * (100 / Math.max(1, lighting.fog.strength));
      scene.fog = lighting.fog.strength > 0 ? atmosphere : null;
      sky.update(camera, lighting.sun);
      sky.setScenery(lighting.scenery);
      atmosphere.color.copy(sky.haze);
      renderer.render(scene, camera);
      lastFrame = {
        calls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        lines: renderer.info.render.lines,
        points: renderer.info.render.points,
        geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures,
        width: renderer.domElement.width,
        height: renderer.domElement.height,
        cpuMs: performance.now() - start,
        sampledAt: performance.now()
      };
      // Consecutive camera frames are sampled, pauses between gestures are not (as the mesh editor's view).
      const cpuMs = performance.now() - start,
        previous = previousFrame;
      previousFrame = moving ? { at: start, endedAt: start + cpuMs } : undefined;
      if (!moving || !previous || start - previous.endedAt > 200 || document.hidden) forestQuality.interruptMotion();
      else if (
        forestQuality.sample(Math.max(cpuMs, start - previous.at), start) &&
        model.setForestQuality(forestQuality.effective) &&
        !frame
      )
        frame = requestAnimationFrame(() => {
          frame = 0;
          draw();
        });
      moving = false;
      if (lod.pending && !frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          draw();
        });
    },
    resize = () => {
      const rect = container.getBoundingClientRect(),
        width = Math.max(1, rect.width),
        height = Math.max(300, rect.height);
      renderer.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      draw();
    };
  // Camera events come faster than frames (every pointer move): like the mesh editor's view, they ask for one
  // frame, so the LOD and the render run once per display frame instead of once per event.
  const cameraMoved = () => {
    moving = true;
    requestFrame();
  };
  const requestFrame = () => {
    if (!frame && !disposed)
      frame = requestAnimationFrame(() => {
        frame = 0;
        draw();
      });
  };
  controls.addEventListener("change", cameraMoved);
  const observer = new ResizeObserver(resize);
  // Init is async. Draws before it finishes are skipped; a rejection is left for the caller of ready.
  const ready = renderer.init().then(() => {
    gpuReady = true;
    // Blender-built wall parts load once the renderer can say which compressed textures it takes.
    const partsBefore = fortificationPartsAvailable();
    setFortificationRenderer(renderer);
    if (!disposed && !partsBefore && fortificationPartsAvailable()) {
      const replacement = createVectorScene(current, sceneOptions());
      scene.remove(model.group);
      model.dispose();
      model = replacement;
      scene.add(model.group);
      relight();
    }
    if (!disposed) resize();
  });
  let sculptCallbacks: Vector3dSculptCallbacks | null = null;
  let sculptDragging = false;
  let sculptPointerId = -1;
  let sculptAltRotate = false;
  let sculptSources: readonly VectorWaterSource[] = [];
  let sculptSelectedSourceId: string | null = null;
  let sculptFloodLevel: number | null = null;
  let previewRaf = 0;

  const schedulePreviewDraw = () => {
    if (disposed || previewRaf) return;
    previewRaf = requestAnimationFrame(() => {
      previewRaf = 0;
      draw();
    });
  };
  const syncSculptControls = () => {
    const active = Boolean(sculptCallbacks && sculptCallbacks.mode !== "off");
    if (!active) {
      controls.mouseButtons = {
        LEFT: THREE.MOUSE.ROTATE,
        MIDDLE: THREE.MOUSE.DOLLY,
        RIGHT: THREE.MOUSE.PAN
      };
      renderer.domElement.style.cursor = "";
    } else {
      controls.mouseButtons = {
        LEFT: sculptAltRotate ? THREE.MOUSE.ROTATE : (null as unknown as THREE.MOUSE),
        MIDDLE: THREE.MOUSE.PAN,
        RIGHT: THREE.MOUSE.ROTATE
      };
      renderer.domElement.style.cursor = sculptAltRotate ? "grab" : "crosshair";
    }
  };
  const refreshSculptOverlays = () => {
    sculptOverlay.setWaterSources(sculptSources, sculptSelectedSourceId, p => groundAt(p[0], -p[1]));
    sculptOverlay.setFloodPreview(sculptFloodLevel, current.extentMeters, current.center);
  };
  const rayFromPointer = (event: PointerEvent): THREE.Raycaster | null => {
    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(
      new THREE.Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        (-(event.clientY - rect.top) / rect.height) * 2 + 1
      ),
      camera
    );
    return ray;
  };
  const raycastGroundPoint = (ray: THREE.Raycaster): Point | null => {
    const hits = ray.intersectObject(model.ground, false);
    if (hits.length) {
      const p = hits[0].point;
      return [p.x, -p.z];
    }
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -controls.target.y);
    const out = new THREE.Vector3();
    if (!ray.ray.intersectPlane(plane, out)) return null;
    const half = current.extentMeters / 2;
    if (Math.abs(out.x - current.center[0]) > half || Math.abs(-out.z - current.center[1]) > half) {
      return null;
    }
    return [out.x, -out.z];
  };

  let selection: THREE.Box3Helper | THREE.LineSegments | undefined;
  const clearSelection = () => {
    if (!selection) return;
    selection.geometry.dispose();
    for (const m of Array.isArray(selection.material) ? selection.material : [selection.material]) m.dispose();
    scene.remove(selection);
    selection = undefined;
  };
  let down: [number, number] | undefined;
  const pointerDown = (event: PointerEvent) => {
    if (sculptCallbacks && sculptCallbacks.mode !== "off" && event.button === 0) {
      if (event.altKey) {
        sculptAltRotate = true;
        syncSculptControls();
        return;
      }
      const ray = rayFromPointer(event);
      if (!ray) return;
      if (sculptCallbacks.mode === "water-source") {
        const hitSourceId = sculptOverlay.pickWaterSource(ray);
        const pt = raycastGroundPoint(ray);
        if (pt || hitSourceId) {
          event.preventDefault();
          event.stopPropagation();
          sculptCallbacks.onWaterSourceClick?.(pt ?? current.center, hitSourceId, event);
        }
        return;
      }
      const pt = raycastGroundPoint(ray);
      if (pt) {
        sculptDragging = true;
        sculptPointerId = event.pointerId;
        renderer.domElement.setPointerCapture?.(event.pointerId);
        event.preventDefault();
        event.stopPropagation();
        sculptCallbacks.onStrokeStart?.(pt, event);
      }
      return;
    }
    if (event.button === 0) down = [event.clientX, event.clientY];
  };
  const pointerMove = (event: PointerEvent) => {
    if (!sculptCallbacks || sculptCallbacks.mode === "off") return;
    const ray = rayFromPointer(event);
    if (!ray) return;
    const pt = raycastGroundPoint(ray);
    if (sculptDragging && event.pointerId === sculptPointerId) {
      if (pt) sculptCallbacks.onStrokeMove?.(pt, event);
      return;
    }
    if (!sculptAltRotate) {
      sculptCallbacks.onHover?.(pt, event);
    }
  };
  const endSculptDrag = (event: PointerEvent, cancelled: boolean) => {
    if (sculptAltRotate) {
      sculptAltRotate = false;
      syncSculptControls();
    }
    if (!sculptDragging || event.pointerId !== sculptPointerId) return false;
    sculptDragging = false;
    sculptPointerId = -1;
    if (renderer.domElement.hasPointerCapture?.(event.pointerId)) {
      renderer.domElement.releasePointerCapture(event.pointerId);
    }
    sculptCallbacks?.onStrokeEnd?.(cancelled);
    return true;
  };
  const pointerUp = (event: PointerEvent) => {
    if (endSculptDrag(event, false)) return;
    if (sculptCallbacks && sculptCallbacks.mode !== "off") return;
    const start = down;
    down = undefined;
    if (!start || Math.hypot(event.clientX - start[0], event.clientY - start[1]) > 4) return;
    const ray = rayFromPointer(event);
    if (!ray) return;
    const hit = ray.intersectObject(model.group, true)[0],
      detailed = hit ? model.pickHouse(hit) : undefined,
      house = hit && !detailed ? vectorPickHouse(hit.object, hit.faceIndex) : null,
      id = detailed ?? house?.id ?? (hit ? (vectorPickOwner(hit.object) ?? model.pickLand(hit)) : null);
    if (id) {
      renderer.domElement.dataset.vectorSelected = id;
      let owner = hit.object;
      for (let parent = owner.parent; parent; parent = parent.parent) if (parent.userData.id === id) owner = parent;
      clearSelection();
      // A flat surface kept only as a pick target (river, road) is outlined itself: its bounding box spans far
      // beyond a long diagonal river.
      if (!house && owner instanceof THREE.Mesh && !owner.visible) {
        owner.updateMatrixWorld(true);
        selection = new THREE.LineSegments(
          new THREE.EdgesGeometry(owner.geometry),
          new THREE.LineBasicMaterial({ color: 0xe48b32 })
        );
        selection.applyMatrix4(owner.matrixWorld);
      } else
        selection = new THREE.Box3Helper(
          house ? houseBounds(hit.object, house) : (instanceBounds(hit) ?? new THREE.Box3().setFromObject(owner, true)),
          0xe48b32
        );
      for (const material of Array.isArray(selection.material) ? selection.material : [selection.material])
        material.depthTest = false;
      scene.add(selection);
      draw();
      onSelect?.(id);
    }
  };
  const pointerCancel = (event: PointerEvent) => {
    endSculptDrag(event, true);
  };
  const pointerLeave = (event: PointerEvent) => {
    if (sculptCallbacks && sculptCallbacks.mode !== "off" && !sculptDragging) {
      sculptCallbacks.onHover?.(null, event);
    }
  };
  const lostPointerCapture = (event: PointerEvent) => {
    if (sculptDragging && event.pointerId === sculptPointerId) {
      endSculptDrag(event, false);
    }
  };
  renderer.domElement.addEventListener("pointerdown", pointerDown, { capture: true });
  renderer.domElement.addEventListener("pointermove", pointerMove);
  renderer.domElement.addEventListener("pointerup", pointerUp);
  renderer.domElement.addEventListener("pointercancel", pointerCancel);
  renderer.domElement.addEventListener("pointerleave", pointerLeave);
  renderer.domElement.addEventListener("lostpointercapture", lostPointerCapture);
  observer.observe(container);
  resize();
  return {
    get warnings() {
      return model.warnings;
    },
    /** Resolves when the WebGPU renderer has started. A rejection means the view could not start. */
    ready,
    /** The 3D view as a north-up 2D view: the target and the scale seen along the viewing ray, as the mesh
     * editor's view hands back to its 2D map. Null when the camera looks too flat to resolve a scale. */
    getPlanView(): VectorPlanView | null {
      const delta = camera.position.clone().sub(controls.target),
        distance = delta.length();
      if (!Number.isFinite(distance) || distance <= 0) return null;
      const direction = delta.normalize();
      if (direction.y <= 0.01) return null;
      const halfView =
        (distance *
          Math.max(0.01, direction.y) *
          Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) *
          Math.min(1, camera.aspect)) /
        camera.zoom;
      return Number.isFinite(halfView) && halfView > 0
        ? { center: [controls.target.x, -controls.target.z], halfView }
        : null;
    },
    /** Layer keys the last drawing rebuilt rather than kept. */
    get rebuiltLayers() {
      return [...layers.built];
    },
    /** Redraw the city from new render data in the same view: camera, controls and selection outline stay, and only
     * the layers whose inputs changed are rebuilt. */
    /** Apply the sun, fog and scenery after the panel changed them (P9j-2). */
    relight() {
      if (disposed) return;
      relight();
      draw();
    },
    /** The mesh editor's performance snapshot of this view (P9j-2). */
    getPerformance(): City3dPerformanceSnapshot {
      return {
        camera: {
          position: camera.position.toArray(),
          target: controls.target.toArray(),
          zoom: camera.zoom,
          fov: camera.fov
        },
        frame: lastFrame,
        forestQuality: forestQuality.snapshot,
        scene: collectSceneMetrics(scene),
        buildings: Number(renderer.domElement.dataset.vectorBuildings ?? 0),
        quality
      };
    },
    /** Redraw with other display settings, as the mesh editor's quality, simplification, forest and season controls
     * do (P9j-1): the camera stays, and only the layers they change are rebuilt. */
    setDisplay(next: {
      quality?: ModelQuality;
      simplification?: SimplificationPreferences;
      forestQuality?: ForestQualityPreference;
      season?: SeasonSettings;
    }) {
      if (disposed) return;
      if (next.quality) quality = next.quality;
      if (next.simplification) view.simplification = next.simplification;
      if (next.season) view.season = { ...next.season };
      if (next.forestQuality) view.forestQuality = next.forestQuality;
      forestQuality.setPreference(view.simplification?.outskirts === "off" ? "high" : (view.forestQuality ?? "auto"));
      this.update(current);
    },
    update(next: VectorRenderData) {
      if (disposed) return;
      current = next;
      // The town is shown at once, its costliest models in the frames after it.
      const replacement = createVectorScene(next, { ...sceneOptions(), modelsLater: true });
      clearSelection();
      sculptOverlay.clearFlatLivePreview();
      renderer.domElement.dataset.vectorStage = next.stage;
      renderer.domElement.dataset.vectorBuildings = String(
        next.surfaces.reduce((n, s) => n + (s.kind !== "building" ? 0 : s.houses ? new Set(s.houses.ids).size : 1), 0)
      );
      renderer.domElement.dataset.vectorFacilities = String(
        next.surfaces.filter(s => s.kind === "building" && s.buildingKind === "facility").length
      );
      scene.remove(model.group);
      model.dispose();
      model = replacement;
      scene.add(model.group);
      refreshSculptOverlays();
      relight();
      draw();
    },
    frameTopDown() {
      if (disposed) return;
      const distance = Math.max(40, camera.position.distanceTo(controls.target));
      camera.position.set(controls.target.x, controls.target.y + distance, controls.target.z + 0.01);
      camera.up.set(0, 1, 0);
      camera.lookAt(controls.target);
      controls.update();
      draw();
    },
    setSculptCallbacks(callbacks: Vector3dSculptCallbacks | null) {
      sculptCallbacks = callbacks;
      sculptDragging = false;
      sculptPointerId = -1;
      sculptAltRotate = false;
      if (callbacks?.mode !== "sculpt") sculptOverlay.updateBrushCursor(null);
      syncSculptControls();
      schedulePreviewDraw();
    },
    patchTerrainPreview(grid: HeightmapGrid, dirty: DirtyGridBounds) {
      if (disposed) return;
      if (model.ground.userData.hasReliefTerrain) {
        patchGroundGeometryFromGrid(model.ground, model.group.position, grid, dirty);
      } else {
        sculptOverlay.updateFlatLivePreview(grid);
      }
      schedulePreviewDraw();
    },
    clearTerrainPreview() {
      if (disposed) return;
      sculptOverlay.clearFlatLivePreview();
      schedulePreviewDraw();
    },
    updateBrushCursor(cursor: VectorSculptBrushCursor | null) {
      if (disposed) return;
      sculptOverlay.updateBrushCursor(cursor);
      schedulePreviewDraw();
    },
    setWaterSourcesOverlay(sources: readonly VectorWaterSource[], selectedId: string | null = null) {
      if (disposed) return;
      sculptSources = sources;
      sculptSelectedSourceId = selectedId;
      refreshSculptOverlays();
      schedulePreviewDraw();
    },
    setFloodPreviewLevel(levelMeters: number | null) {
      if (disposed) return;
      sculptFloodLevel = levelMeters;
      sculptOverlay.setFloodPreview(levelMeters, current.extentMeters, current.center);
      schedulePreviewDraw();
    },
    png: () =>
      ready.then(
        () =>
          new Promise<Blob>((resolve, reject) => {
            lightLaid(model.finishModels());
            draw();
            renderer.domElement.toBlob(b => (b ? resolve(b) : reject(new Error("vector-png"))), "image/png");
          })
      ),
    dispose() {
      if (disposed) return;
      disposed = true;
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
      if (previewRaf) cancelAnimationFrame(previewRaf);
      controls.removeEventListener("change", cameraMoved);
      renderer.domElement.removeEventListener("pointerdown", pointerDown, { capture: true });
      renderer.domElement.removeEventListener("pointermove", pointerMove);
      renderer.domElement.removeEventListener("pointerup", pointerUp);
      renderer.domElement.removeEventListener("pointercancel", pointerCancel);
      renderer.domElement.removeEventListener("pointerleave", pointerLeave);
      renderer.domElement.removeEventListener("lostpointercapture", lostPointerCapture);
      clearSelection();
      sculptOverlay.dispose();
      opaqueCanvas.dispose();
      sky.dispose();
      light.shadow.dispose();
      controls.dispose();
      model.dispose();
      layers.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    }
  };
}
