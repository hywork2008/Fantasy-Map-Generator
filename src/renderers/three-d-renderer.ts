import * as THREE from "three";
import { MapControls } from "three/examples/jsm/controls/MapControls.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { OBJExporter } from "three/examples/jsm/exporters/OBJExporter.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { LineSegments2 } from "three/examples/jsm/lines/webgpu/LineSegments2.js";
import {
  atan,
  clamp,
  dot,
  Fn,
  float,
  floor,
  fract,
  If,
  materialColor,
  materialReference,
  mix,
  pow,
  sin,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
  vec3
} from "three/tsl";
import { Line2NodeMaterial, MeshLambertNodeMaterial, WebGPURenderer } from "three/webgpu";
import { LoopSubdivision } from "three-subdivide";
import i18n from "@/i18n";
import { layerIsOn } from "@/runtime/layerVisibility";
import {
  buildCampaignMesh,
  CAMPAIGN_LINE_LIFT,
  CAMPAIGN_MAX_SAMPLES_PER_SIDE,
  type CampaignBuildInput,
  type CampaignCellInput,
  type CampaignFocus,
  type CampaignMarker,
  type CampaignPolyline,
  type CampaignRegimentSource,
  campaignGridSpacingPx,
  campaignRegimentPlacements
} from "./campaignMesh";
import { campaignWindow, kmPerMapPixel } from "./campaignWindow";
import {
  disposeRiverFlowTexture,
  disposeSatelliteTexture,
  generateRiverFlowTexture,
  generateSatelliteTexture
} from "./draw-satellite-texture";
import * as ErosionBake from "./erosion-bake";

THREE.ColorManagement.enabled = false;

import { cloudImage } from "@/assets/cloud-image";
import { viewContext } from "@/context/viewContext";
import type { WorldContext } from "@/context/worldContext";
import { worldContext } from "@/context/worldContext";
import { getEarthRegion } from "@/data/earthRegions";
import { Rivers } from "@/generators/river-generator";
import { getMapURL } from "@/io/export";
import { downloadFile, getFileName } from "@/io/fileTransfer";
import { tip } from "@/services/tooltipService";
import { findCell } from "@/services/worldCellLookup";
import { mapSetting } from "@/simulation/mapOptions";
import { revokeObjectURL, rn, throttle } from "@/utils";
import { meshHeightFromIndex, normalizeHeightExponent } from "@/utils/height";
import {
  createLocalTerrainField,
  createLocalTerrainSampler,
  getLocalTerrainTuning,
  heightScaleExaggeration,
  type LocalTerrainField,
  type LocalTerrainFieldStats,
  type LocalTerrainSampler,
  localMetersToWorldY
} from "./localTerrainSampler";
import { getNightscapeBeamPose, getNightscapePopulationGlow } from "./nightscapeGlow";
import { TerrainTileLayer, type TerrainTileStats } from "./terrainTiles/terrainTileLayer";
import { ALPINE_TILE_PALETTE, JAPAN_TILE_PALETTE } from "./terrainTiles/tileMesh";
import { createTileTerrainSampler } from "./terrainTiles/tileTerrainSampler";
import {
  ALPINE_VALLEY_TABLES,
  createValleyField,
  JAPAN_VALLEY_TABLES,
  sampleValleyRivers,
  type ValleyProfileTables
} from "./valleyProfile";
import {
  buildLowPolyBurgSymbols,
  buildRoutePaths,
  type DeckPath,
  type LowPolyBurgShape
} from "./webgl/adapters/deckDataAdapters";
import { getBurgIconStyle, getLabelStyle, getPathDashStyles, getPathPaintStyles } from "./webgl/webglStyleExtractors";

export interface CellValleyStats {
  rivers: number;
  points: number;
  gorgePoints: number;
  /** Points 300 m deep or more (the gorge depth). */
  deepPoints: number;
  maxDepthM: number;
  maxReachM: number;
  buildMs: number;
}

interface ThreeDOptions {
  scale: number;
  lightness: number;
  shadow: number;
  sun: { x: number; y: number; z: number };
  rotateMesh: number;
  rotateGlobe: number;
  skyColor: string;
  waterColor: string;
  sunColor: string;
  extendedWater: number;
  labels3d: number;
  wireframe: number;
  resolution: number;
  resolutionScale: number;
  subdivide: number;
  erosion: boolean;
  erosionDetail: number;
  erosionStrength: number;
  erosionRiverDepth: number;
  erosionOctaves: number;
  satellite: boolean;
  sceneOnly: boolean;
  nightscapeBeamEnabled: boolean;
  nightscapeBeamReversed: boolean;
  nightscapeRouteGlowEnabled: boolean;
  isOn?: boolean;
  isGlobe?: boolean;
}

interface TimeOfDayPreset {
  sun: { x: number; y: number; z: number };
  sunColor: string;
  lightness: number;
  skyColor: string;
  waterColor: string;
}

// biome-ignore lint/suspicious/noExplicitAny: TSL node types are not exported from three/tsl; this is a pure GLSL-to-TSL port always called with the same shapes GLSL used.
type TslNode = any;
type LabelSprite = THREE.Sprite & { size: number };
type IconBatch = THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshPhongMaterial>;
type LowPolyBurgSymbol = ReturnType<typeof buildLowPolyBurgSymbols>[number];
type NightscapeGlowBatch = THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
type FloatingRouteBatch =
  | THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial | THREE.LineDashedMaterial>
  | LineSegments2;
// @types/three currently omits Line2NodeMaterial.linewidth, though the Three.js implementation
// exposes it (inherited from LineDashedMaterial's default-value shape, see setDefaultValues).
type ScreenLineMaterial = Line2NodeMaterial & { linewidth: number };
interface ThreeDBurgPointerStart {
  pointerId: number;
  clientX: number;
  clientY: number;
}
interface NightscapeGlowInstance {
  position: THREE.Vector3;
  intensity: number;
  level: number;
}
interface RouteLineBatch {
  positions: number[];
  colors: number[];
  opacity: number;
  dashSize: number;
  gapSize: number;
  /** Scale for Nightscape's screen-space glow line widths. */
  glowWidthScale: number;
}

/** The 2D/WebGL path width used by roads, the brightest reference route type. */
const NIGHTSCAPE_REFERENCE_ROUTE_WIDTH = 1.1;

/**
 * In Nightscape, make trails and sea routes as wide as roads without changing the SVG or
 * canvas renderers. The larger additive glow halo makes these secondary route types legible
 * alongside roads on the dark terrain.
 */
export function getNightscapeRouteGlowWidthScale(route: Pick<DeckPath, "group" | "width">): number {
  if ((route.group !== "trails" && route.group !== "searoutes") || route.width <= 0) return 1;
  return NIGHTSCAPE_REFERENCE_ROUTE_WIDTH / route.width;
}

interface IconBatchBuild {
  shape: LowPolyBurgShape;
  opacity: number;
  glowLevel: number;
  symbols: LowPolyBurgSymbol[];
  mesh: IconBatch;
}

interface MeshRebuildOptions {
  /** Re-render the 2D map bitmap before rebuilding the 3D geometry. */
  refreshTerrainTexture: boolean;
  /** Keep scene overlays at their previous heights while a terrain-only change is processed. */
  preserveTerrainOverlays: boolean;
  /** Drives the 3D options lock while the latest erosion request is running. */
  erosionBuild: boolean;
}

const SEA_LEVEL = 20;
/** Vertical lift above the sampled terrain surface so route lines stay visually distinct from relief. */
const ROUTE_SURFACE_CLEARANCE = 0.75;
const ICONS_PER_FRAME = 24;
const ROUTES_PER_FRAME = 12;
const PORT_BURG_LIFT_MULTIPLIER = 3;
/**
 * 2D map zoom gates hide most burg groups at the default scale (capital ≥ 1.5, town ≥ 4.5, …).
 * The viewMesh camera is a whole-map overview that does not change `viewContext.scale`, so reuse
 * a high effective scale so settlements appear when Icons/Labels are on without requiring a 2D zoom.
 */
const THREE_D_SETTLEMENT_VISIBILITY_SCALE = 8;

/**
 * Resolves a water vertex to its visual surface height. The grid feature is
 * authoritative here: reGraph intentionally omits most ocean cells from the
 * packed graph, so using the packed-cell lookup to classify an ocean makes
 * the same sea switch between height 0 and height 20 near islands.
 */
export function getWaterSurfaceHeight(
  world: Readonly<Pick<WorldContext, "grid" | "pack">>,
  gridCellId: number,
  gridToPackCellMap: ReadonlyMap<number, number>
): number {
  const gridFeature = world.grid.features[world.grid.cells.f[gridCellId]];
  if (gridFeature?.type !== "lake") return SEA_LEVEL;

  const packCellId = gridToPackCellMap.get(gridCellId);
  if (packCellId === undefined) return SEA_LEVEL;

  const featureId = world.pack.cells.f?.[packCellId];
  const feature = featureId === undefined ? undefined : world.pack.features?.[featureId];
  return feature?.type === "lake" && feature.height > SEA_LEVEL ? feature.height : SEA_LEVEL;
}

/** Opaque 8-bit output. The default half-float target exists for HDR, and this view does not tone-map. */
function createMapWebGPURenderer(canvas: HTMLCanvasElement): WebGPURenderer {
  return new WebGPURenderer({
    canvas,
    antialias: true,
    alpha: false,
    outputBufferType: THREE.UnsignedByteType
  });
}

class ThreeDModule {
  options: ThreeDOptions = {
    scale: 50,
    lightness: 0.6,
    shadow: 0.5,
    sun: { x: 100, y: 800, z: 1000 },
    rotateMesh: 0,
    rotateGlobe: 0.5,
    skyColor: "#9ecef5",
    waterColor: "#466eab",
    sunColor: "#cccccc",
    extendedWater: 0,
    labels3d: 0,
    wireframe: 0,
    resolution: 2,
    resolutionScale: 2048,
    subdivide: 0,
    erosion: false,
    // Erosion also runs a CPU river-bed correction pass. Start at a density that remains
    // responsive with the hybrid Deck context alive; higher densities remain available in 3D
    // options for users who need them.
    erosionDetail: 512,
    erosionStrength: 30,
    erosionRiverDepth: 10,
    erosionOctaves: 2,
    satellite: false,
    sceneOnly: false,
    nightscapeBeamEnabled: true,
    nightscapeBeamReversed: false,
    nightscapeRouteGlowEnabled: false
  };

  readonly timeOfDayPresets: Record<string, TimeOfDayPreset> = {
    dawn: {
      sun: { x: -500, y: 400, z: 800 },
      sunColor: "#ff9a56",
      lightness: 0.4,
      skyColor: "#ffccaa",
      waterColor: "#2d4d6b"
    },
    noon: {
      sun: { x: 100, y: 800, z: 1000 },
      sunColor: "#cccccc",
      lightness: 0.6,
      skyColor: "#9ecef5",
      waterColor: "#466eab"
    },
    evening: {
      sun: { x: 500, y: 400, z: 800 },
      sunColor: "#ff6b35",
      lightness: 0.5,
      skyColor: "#ff8c42",
      waterColor: "#1e3a52"
    },
    night: {
      sun: { x: 0, y: -500, z: 1000 },
      sunColor: "#4a5568",
      lightness: 0.2,
      skyColor: "#1a1a2e",
      waterColor: "#0f1419"
    }
  };

  private Renderer: WebGPURenderer | undefined;
  private scene: THREE.Scene | undefined;
  private camera: THREE.PerspectiveCamera | undefined;
  private controls: MapControls | OrbitControls | undefined;
  private animationFrame: number = 0;
  private material: MeshLambertNodeMaterial | THREE.MeshBasicMaterial | undefined;
  private texture: THREE.Texture | undefined;
  private geometry: THREE.BufferGeometry | undefined;
  private mesh: THREE.Mesh | undefined;
  private ambientLight: THREE.AmbientLight | undefined;
  private spotLight: THREE.SpotLight | undefined;
  private nightscapeBeamLight: THREE.SpotLight | undefined;
  private nightscapeBeamTarget: THREE.Object3D | undefined;
  private readonly nightscapeBeamDirection = new THREE.Vector3();
  private waterPlane: THREE.PlaneGeometry | undefined;
  private waterMaterial: THREE.MeshBasicMaterial | undefined;
  private waterMesh: THREE.Mesh | undefined;
  private raycaster: THREE.Raycaster | undefined;
  private labels: LabelSprite[] = [];
  private iconBatches: IconBatch[] = [];
  private floatingRoutes: FloatingRouteBatch[] = [];
  private burgPickCanvas: HTMLCanvasElement | null = null;
  private burgPointerStart: ThreeDBurgPointerStart | null = null;
  private readonly burgPickRaycaster = new THREE.Raycaster();
  private readonly burgPickPointer = new THREE.Vector2();
  private nightscapeGlowBatches: NightscapeGlowBatch[] = [];
  private nightscapeGlowTexture: THREE.CanvasTexture | undefined;
  private gridToPackCellMap: Map<number, number> | null = null;
  private viewType = "viewMesh";
  private campaignFocus: CampaignFocus | null = null;
  private campaignFocusKey = "";
  /** Real-DEM sampler for the current map, keyed by seed and georef. Null = checked and refused. */
  private localTerrain: { key: string; sampler: LocalTerrainSampler | null } | null = null;
  /** Region-only and prefecture-level samplers of the current map, by key. */
  private localTerrainSamplers = new Map<string, LocalTerrainSampler | null>();
  private localTerrainLoadingKeys = new Set<string>();
  private localTerrainLoading = "";
  /** Window whose DEM levels were last requested, so one window asks once. */
  private localTerrainLevelsKey = "";
  /** Camera is near the ground: the window carries the contact rings (100 m). */
  private campaignContact = false;
  private campaignContactTimer: ReturnType<typeof setTimeout> | undefined;
  /** Dev measurement of the last real-DEM window (pads, carved rivers, moved tokens). */
  private localTerrainStats: LocalTerrainFieldStats | null = null;
  private valleyStats: CellValleyStats | null = null;
  /** Quadtree DEM tiles in place of the window ground (`tiles.enabled` tuning, Japan only). */
  private terrainTiles: TerrainTileLayer | undefined;
  private localTerrainField: LocalTerrainField | null = null;
  private tileFieldSampler:
    | { layer: TerrainTileLayer; base: LocalTerrainSampler; sampler: LocalTerrainSampler }
    | undefined;
  private campaignTileDataVersion = -1;
  private campaignTileRefreshTimer: ReturnType<typeof setTimeout> | undefined;
  private tileStateColorCache:
    | { key: string; at: (x: number, y: number) => readonly [number, number, number] | null }
    | undefined;
  private campaignCameraDirty = false;
  private campaignGroup: THREE.Group | undefined;
  private campaignSphere: THREE.SphereGeometry | undefined;
  private campaignDiamond: THREE.OctahedronGeometry | undefined;
  /** False until WebGPURenderer.init() resolves, and again after stop(). */
  private rendererReady = false;
  private erosionBakeActive: boolean = false;
  private erosionBakeData: ErosionBake.ErosionBakeResult | null = null;
  // A full map texture is rendered by a short-lived deck.gl instance. Keep at most one such
  // render in flight: rapidly enabling several layers must resolve to one final bitmap, rather
  // than competing GPU renders that can temporarily exhaust the shared WebGL resources.
  private textureUpdateInFlight: boolean = false;
  private textureUpdateQueued: boolean = false;
  // Layer changes can arrive while the initial full-map bitmap is still rendering and before
  // `material` exists. Preserve the latest request rather than silently losing it.
  private textureRefreshPendingDuringMeshBuild: boolean = false;
  private textureRetryTimer: number | null = null;
  private textureRetryCount: number = 0;
  // Mesh creation waits on a Deck full-map capture. Multiple controls can be used while that
  // capture is pending, so serialize builds and let only the newest request commit a scene.
  private meshBuildRequestId: number = 0;
  private meshBuildQueue: Promise<void> = Promise.resolve();
  private erosionBuildPending: boolean = false;
  // Terrain must appear before CPU-projected scene overlays. Building the latter in small frames
  // keeps the camera and the Erode terrain controls responsive on dense maps.
  private terrainOverlayBuildToken: number = 0;
  private terrainOverlayBuildFrame: number | null = null;
  private waterAnimationFrame: number | null = null;
  private readonly waterTime = uniform(0);
  private labelBuildToken = 0;
  private labelsBuildFrame: number | null = null;
  private lastLabelVisibilityCamera = {
    x: Number.NaN,
    y: Number.NaN,
    z: Number.NaN,
    qx: Number.NaN,
    qy: Number.NaN,
    qz: Number.NaN,
    qw: Number.NaN
  };
  private renderThrottled: () => void;

  constructor() {
    this.renderThrottled = throttle(() => this.doWorkOnRender(), 200);
  }

  async create(canvas: HTMLCanvasElement, type = "viewMesh"): Promise<boolean> {
    this.options.isOn = true;
    this.options.isGlobe = type === "viewGlobe";
    this.viewType = type;
    return this.options.isGlobe ? this.newGlobe(canvas) : this.newMesh(canvas);
  }

  /**
   * Shows the week-of-march window on the next viewMesh draw. Passing null restores the
   * full-world mesh. The focus survives leaving 3D. The map menu sets the clicked point
   * before opening viewMesh. The Layers viewMesh button clears it on entry. Heightmap
   * preview and the globe ignore it.
   */
  setCampaignFocus(focus: CampaignFocus | null): void {
    const next = focus && Number.isFinite(focus.x) && Number.isFinite(focus.y) ? focus : null;
    const key = next ? `${next.cellId}|${next.x}|${next.y}` : "";
    if (key !== this.campaignFocusKey) {
      this.campaignCameraDirty = true;
      this.campaignContact = false;
    }
    this.campaignFocus = next;
    this.campaignFocusKey = key;
    if (!this.options.isOn || this.viewType !== "viewMesh") return;
    if (!next) {
      this.restoreMeshCameraLimits();
      this.terrainTiles?.setHeightModifier(null);
    }
    this.redraw({ refreshTerrainTexture: next === null });
  }

  /** Measurements of the last real-DEM campaign window (tuning harness). */
  getLocalTerrainStats(): LocalTerrainFieldStats | null {
    return this.localTerrainStats;
  }

  /** Valleys of the last cell-bilinear campaign window (docs/plan/fmg-cell-valleys.md, V1). */
  getValleyStats(): CellValleyStats | null {
    return this.valleyStats;
  }

  /** The sampler the last window read (tuning harnesses). */
  getLocalTerrainSampler(): LocalTerrainSampler | null {
    return this.localTerrain?.sampler ?? null;
  }

  /** The last real-DEM field (snapped rivers, coast) for the T7 comparison harness. */
  getLocalTerrainField(): LocalTerrainField | null {
    return this.localTerrainField;
  }

  /** Tile layer measurements (docs/plan/japan-terrain-tiles.md harness). */
  getTerrainTileStats(): TerrainTileStats | null {
    return this.terrainTiles?.getStats() ?? null;
  }

  isErosionBuildPending(): boolean {
    return this.erosionBuildPending;
  }

  private setErosionBuildPending(pending: boolean): void {
    if (this.erosionBuildPending === pending) return;
    this.erosionBuildPending = pending;
    document.dispatchEvent(new CustomEvent<boolean>("fmg:3d-erosion-build-state", { detail: pending }));
  }

  redraw({
    refreshTerrainTexture = true,
    preserveTerrainOverlays = false,
    erosionBuild = false
  }: Partial<MeshRebuildOptions> = {}): void {
    // Keep the controls locked through a follow-up terrain request (for example a scale change
    // made after turning erosion off), until the newest queued geometry has committed.
    const locksErosionControls = erosionBuild || this.options.erosion || this.erosionBuildPending;
    if (!preserveTerrainOverlays) {
      this.deleteLabels();
      this.cancelTerrainOverlayBuild();
      this.deleteLowPolyBurgIcons();
      this.deleteFloatingRoutes();
    }
    if (locksErosionControls) this.setErosionBuildPending(true);
    this.Renderer!.setSize(this.Renderer!.domElement.width, this.Renderer!.domElement.height);
    if (this.options.isGlobe) this.updateGlobeTexure();
    else this.queueMeshBuild({ refreshTerrainTexture, preserveTerrainOverlays, erosionBuild: locksErosionControls });
    this.render();
  }

  update(): void {
    if (this.options.isGlobe) this.updateGlobeTexure();
    else if (this.campaignMeshEnabled()) this.redraw({ refreshTerrainTexture: false });
    else {
      this.cancelTerrainOverlayBuild();
      this.deleteLowPolyBurgIcons();
      this.deleteFloatingRoutes();
      this.scheduleTerrainOverlays();
      this.updateTerrainTexture();
      // Map Labels layer alone must not force 3D labels — only Options3d "Show 3D labels".
      if (this.options.labels3d && !this.isSatelliteTerrainMode()) this.createLabels();
      else this.clearLabelSprites();
    }
  }

  /** Icon styles for viewMesh: ignore low 2D zoom so settlement markers are visible on the overview. */
  private get3dBurgIconStyle(): ReturnType<typeof getBurgIconStyle> {
    const scale = Math.max(viewContext.scale || 1, THREE_D_SETTLEMENT_VISIBILITY_SCALE);
    return getBurgIconStyle(worldContext, { ...viewContext, scale });
  }

  /** Refreshes only the terrain bitmap; layer toggles must not rebuild every 3D burg icon batch. */
  updateTerrainTexture(): void {
    if (this.options.isGlobe) {
      this.updateGlobeTexure();
      return;
    }
    if (this.campaignMeshEnabled()) {
      this.redraw({ refreshTerrainTexture: false });
      return;
    }
    if (this.options.sceneOnly) this.render();
    else if (!this.material || !this.Renderer) this.textureRefreshPendingDuringMeshBuild = true;
    else this.update3dTexture();
  }

  stop(): void {
    this.rendererReady = false;
    // Clear this before dispose(). dispose() awaits init(), and newMesh continues after that
    // same init. The mesh must see the view as already stopped.
    this.options.isOn = false;
    this.detachBurgPicking();
    if (this.controls) this.controls.dispose();
    if (this.textureRetryTimer !== null) window.clearTimeout(this.textureRetryTimer);
    this.textureRetryTimer = null;
    this.textureRetryCount = 0;
    this.textureUpdateQueued = false;
    this.textureRefreshPendingDuringMeshBuild = false;
    // An in-flight terrain texture capture cannot be cancelled, but it must never attach its
    // result to a renderer that has already been stopped.
    this.meshBuildRequestId++;
    this.setErosionBuildPending(false);
    this.cancelTerrainOverlayBuild();
    cancelAnimationFrame(this.animationFrame);
    this.deleteLabels();
    this.deleteLowPolyBurgIcons();
    this.deleteFloatingRoutes();
    this.disposeCampaignGroup();
    this.disposeTerrainTiles();
    this.campaignSphere?.dispose();
    this.campaignDiamond?.dispose();
    this.campaignSphere = undefined;
    this.campaignDiamond = undefined;
    if (this.texture) this.texture.dispose();
    if (this.geometry) this.geometry.dispose();
    if (this.material) this.material.dispose();
    if (this.waterPlane) this.waterPlane.dispose();
    if (this.waterMaterial) this.waterMaterial.dispose();
    ErosionBake.dispose();
    disposeSatelliteTexture();
    disposeRiverFlowTexture();
    this.stopWaterAnimation();
    this.erosionBakeActive = false;
    this.erosionBakeData = null;

    // WebGPURenderer's dispose() already frees its internal render lists; there is no public
    // `renderLists` accessor to call separately (unlike WebGLRenderer).
    this.Renderer!.dispose();
    this.scene!.remove(this.mesh!);
    this.scene!.remove(this.spotLight!);
    this.scene!.remove(this.ambientLight!);
    this.scene!.remove(this.nightscapeBeamLight!);
    this.scene!.remove(this.nightscapeBeamTarget!);
    this.scene!.remove(this.waterMesh!);

    this.Renderer = undefined;
    this.scene = undefined;
    this.controls = undefined;
    this.camera = undefined;
    this.material = undefined;
    this.texture = undefined;
    this.geometry = undefined;
    this.mesh = undefined;
    this.nightscapeBeamLight = undefined;
    this.nightscapeBeamTarget = undefined;
  }

  setScale(scale: number): void {
    this.options.scale = scale;
    // Campaign positions store height in Y. The full-world plane stores it in Z after Rx(-90°).
    const geometry = this.geometry;
    const rotatedPlane = this.mesh !== undefined && Math.abs(this.mesh.rotation.x + Math.PI / 2) < 1e-6;
    if (!geometry || (this.viewType === "viewMesh" && (this.campaignFocus || !rotatedPlane))) {
      if (this.options.isOn && this.viewType === "viewMesh" && this.Renderer) this.redraw();
      return;
    }
    const vertices = geometry.getAttribute("position");
    for (let i = 0; i < vertices.count; i++) {
      vertices.setZ(i, this.getMeshHeight(i));
    }
    geometry.setAttribute("position", vertices);
    geometry.computeVertexNormals();

    this.redraw();
  }

  setSunColor(color: string): void {
    this.options.sunColor = color;
    this.spotLight!.color = new THREE.Color(color);
    this.render();
  }

  setResolutionScale(scale: number): void {
    this.options.resolutionScale = scale;
    this.redraw();
  }

  setLightness(intensity: number): void {
    this.options.lightness = intensity;
    this.syncNightscapeLighting();
    this.render();
  }

  setSun(x: number, y: number, z: number): void {
    this.options.sun = { x, y, z };
    this.spotLight!.position.set(x, y, this.getHemisphereSunZ(z));
    this.render();
  }

  // Scene +z is south. The sun's stored z is the northern-hemisphere (south-side) value;
  // on a southern-hemisphere map the sun stands to the north, so mirror it.
  private getHemisphereSunZ(z: number): number {
    const { latN, latS } = worldContext.mapCoordinates;
    const isSouthern = latN !== undefined && latS !== undefined && (latN + latS) / 2 < 0;
    return isSouthern ? -Math.abs(z) : z;
  }

  setRotation(speed: number): void {
    if (this.options.isGlobe) this.options.rotateGlobe = speed;
    else this.options.rotateMesh = speed;
    this.controls!.autoRotateSpeed = speed;

    const startAnimation = !this.controls!.autoRotate && Boolean(speed);
    const endAnimation = this.controls!.autoRotate && !speed;

    this.controls!.autoRotate = Boolean(speed);

    if (startAnimation) this.animate();
    if (endAnimation) cancelAnimationFrame(this.animationFrame);
  }

  toggleSky(): void {
    if (this.options.extendedWater) {
      this.scene!.background = null;
      this.scene!.fog = null;
      this.scene!.remove(this.waterMesh!);
    } else this.extendWater(worldContext.graphWidth, worldContext.graphHeight);

    this.options.extendedWater = this.options.extendedWater ? 0 : 1;
    this.redraw();
  }

  toggleLabels(): void {
    this.options.labels3d = this.options.labels3d ? 0 : 1;
    if (this.campaignMeshEnabled()) return;

    if (this.options.labels3d && !this.isSatelliteTerrainMode()) {
      this.invalidateLabelVisibilityCache();
      // Always rebuild so style/layer changes while labels were off are picked up. Safe now that
      // Sprite shared geometry is never disposed (see clearLabelSprites).
      this.createLabels();
    } else {
      this.clearLabelSprites();
    }

    // Make label toggle feel immediate. Map Labels-layer flat texture is independent of this
    // option and is not re-baked here.
    this.render();
  }

  /**
   * Rebuilds 3D labels when the map Labels layer changes while Options3d "Show 3D labels" is on
   * (burg sprites follow the map layer; state sprites stay when 3D labels is enabled).
   */
  syncLabelsFromMapLayers(): void {
    if (!this.options.isOn || this.isSatelliteTerrainMode() || this.campaignMeshEnabled()) return;
    if (!this.options.labels3d) {
      this.clearLabelSprites();
      this.render();
      return;
    }
    this.invalidateLabelVisibilityCache();
    this.createLabels();
    this.render();
  }

  /** Shows only the floating low-poly scene objects against the existing dark scene background. */
  toggleNightscape(): void {
    this.options.sceneOnly = !this.options.sceneOnly;
    this.notifySatelliteTerrainMode();
    this.syncNightscapeLighting();
    if (this.options.sceneOnly) {
      if (this.texture) this.texture.dispose();
      this.texture = undefined;
      if (this.material) {
        this.material.map = null;
        // applyWaterAnimation()'s colorNode unconditionally samples material.map (there is no TSL
        // equivalent of the classic pipeline's `#ifdef USE_MAP` guard) — clearing it here prevents
        // a null-texture crash if this now-map-less material renders again (mesh.visible=false
        // below normally prevents that, but redraw()'s render() on the *next* toggle-back can fire
        // synchronously before the async mesh rebuild has restored `.map`, see toggleNightscape()'s
        // other branch). queueMeshBuild() reassigns a fresh colorNode once satellite mode rebuilds.
        if ("colorNode" in this.material) this.material.colorNode = null;
        // NodeMaterial caches its compiled pipeline; mutating .colorNode alone does not invalidate
        // it. Without this, a render before the async rebuild completes (see below) can still use
        // the stale pipeline built against the old, now-disposed map texture.
        this.material.needsUpdate = true;
      }
      if (this.mesh) this.mesh.visible = false;
      if (this.waterMesh) this.waterMesh.visible = false;
      if (this.scene) this.scene.background = new THREE.Color("#03050b");
      // Icons were initially built for the terrain scene. Rebuild them now so their per-city
      // emissive bands and halo batches use the newly enabled Nightscape presentation.
      this.cancelTerrainOverlayBuild();
      this.deleteLowPolyBurgIcons();
      this.deleteFloatingRoutes();
      this.scheduleTerrainOverlays();
      this.render();
      return;
    }

    // Do not restore mesh.visible here: this.material still has the map=null/colorNode=null state
    // set above, and redraw() below triggers a synchronous render() before its async
    // queueMeshBuild() has rebuilt the mesh/material — rendering the stale mesh in between crashes
    // the water-animation colorNode's texture reference (and the derived shadow pass) against a
    // null map. queueMeshBuild() sets mesh.visible = !sceneOnly itself once the new mesh is ready.
    if (this.waterMesh) this.waterMesh.visible = Boolean(this.options.extendedWater);
    if (this.scene) this.scene.background = this.options.extendedWater ? new THREE.Color(this.options.skyColor) : null;
    this.redraw();
  }

  setNightscapeBeamEnabled(enabled: boolean): void {
    this.options.nightscapeBeamEnabled = enabled;
    this.syncNightscapeLighting();
    this.render();
  }

  setNightscapeBeamReversed(reversed: boolean): void {
    this.options.nightscapeBeamReversed = reversed;
    this.updateNightscapeBeam();
    this.render();
  }

  setNightscapeRouteGlowEnabled(enabled: boolean): void {
    this.options.nightscapeRouteGlowEnabled = enabled;
    if (!this.options.sceneOnly) return;

    this.deleteFloatingRoutes();
    this.scheduleFloatingRoutes();
    this.render();
  }

  private syncNightscapeLighting(): void {
    const ambientIntensity = this.options.lightness * Math.PI;
    if (this.ambientLight) {
      // A nearly black ambient term leaves the camera-aligned beam responsible for visible facets.
      this.ambientLight.intensity = this.options.sceneOnly ? Math.min(ambientIntensity, 0.12) : ambientIntensity;
    }
    if (this.spotLight) this.spotLight.visible = !this.options.sceneOnly;
    const beamVisible = this.options.sceneOnly && this.options.nightscapeBeamEnabled;
    if (this.nightscapeBeamLight) this.nightscapeBeamLight.visible = beamVisible;
    if (beamVisible) this.updateNightscapeBeam();
  }

  toggle3dSubdivision(): void {
    this.options.subdivide = this.options.subdivide ? 0 : 1;
    this.redraw({ refreshTerrainTexture: false });
  }

  toggleErosion(): void {
    this.options.erosion = !this.options.erosion;
    // Erosion changes only terrain height. Keeping the already-composited map bitmap avoids
    // a second full-map Deck render while the hidden hybrid Deck and Three.js renderer coexist.
    this.redraw({ refreshTerrainTexture: false, preserveTerrainOverlays: true, erosionBuild: true });
  }

  setErosionStrength(value: number): void {
    this.options.erosionStrength = value;
    this.redraw({ refreshTerrainTexture: false, preserveTerrainOverlays: true, erosionBuild: true });
  }

  setErosionRiverDepth(value: number): void {
    this.options.erosionRiverDepth = value;
    this.redraw({ refreshTerrainTexture: false, preserveTerrainOverlays: true, erosionBuild: true });
  }

  setErosionDetail(value: number): void {
    this.options.erosionDetail = value;
    this.redraw({ refreshTerrainTexture: false, preserveTerrainOverlays: true, erosionBuild: true });
  }

  setErosionOctaves(value: number): void {
    this.options.erosionOctaves = value;
    this.redraw({ refreshTerrainTexture: false, preserveTerrainOverlays: true, erosionBuild: true });
  }

  toggleSatellite(): void {
    this.options.satellite = !this.options.satellite;
    this.notifySatelliteTerrainMode();
    // Satellite replaces only the terrain texture; burg and route heights remain valid.
    this.redraw({ refreshTerrainTexture: false, preserveTerrainOverlays: true });
  }

  toggleWireframe(): void {
    this.options.wireframe = this.options.wireframe ? 0 : 1;
    this.notifySatelliteTerrainMode();
    this.redraw({ refreshTerrainTexture: false });
  }

  setColors(sky: string, water: string): void {
    this.options.skyColor = sky;
    this.scene!.background = (this.scene!.fog as THREE.Fog).color = new THREE.Color(sky);
    this.options.waterColor = water;
    this.waterMaterial!.color = new THREE.Color(water);
    if (this.campaignMeshEnabled()) this.redraw({ refreshTerrainTexture: false });
    else this.render();
  }

  setTimeOfDay(presetName: string): void {
    const preset = this.timeOfDayPresets[presetName];
    if (!preset) return;

    this.setSun(preset.sun.x, preset.sun.y, preset.sun.z);
    this.setSunColor(preset.sunColor);
    this.setLightness(preset.lightness);
    if (this.options.extendedWater) this.setColors(preset.skyColor, preset.waterColor);
  }

  setResolution(resolution: number): void {
    this.options.resolution = resolution;
    this.update();
  }

  async saveScreenshot(): Promise<void> {
    const URL = this.Renderer!.domElement.toDataURL("image/jpeg");
    const link = document.createElement("a");
    link.download = `${getFileName()}.jpeg`;
    link.href = URL;
    link.click();
    tip(i18n.t("messages.threeD.screenshotSaved"), true, "success", 7000);
    revokeObjectURL(URL, 5000);
  }

  saveOBJ(): void {
    const objexporter = new OBJExporter();
    const obj = objexporter.parse(this.mesh!);
    downloadFile(obj, `${getFileName()}.obj`, "text/plain;charset=UTF-8");
  }

  private async newMesh(canvas: HTMLCanvasElement): Promise<boolean> {
    this.rendererReady = false;
    this.scene = new THREE.Scene();

    this.ambientLight = new THREE.AmbientLight(0xcccccc, this.options.lightness * Math.PI);
    this.scene.add(this.ambientLight);
    this.spotLight = new THREE.SpotLight(this.options.sunColor, 0.8 * Math.PI, 2000, 0.8, 0, 0);
    this.spotLight.position.set(this.options.sun.x, this.options.sun.y, this.getHemisphereSunZ(this.options.sun.z));
    this.spotLight.castShadow = true;
    this.spotLight.shadow.mapSize.width = 2048;
    this.spotLight.shadow.mapSize.height = 2048;
    this.scene.add(this.spotLight);

    this.Renderer = createMapWebGPURenderer(canvas);
    await this.Renderer.init();
    // stop() during init leaves a disposed backend. Do not queue a mesh against it.
    if (!this.options.isOn) return false;
    this.rendererReady = true;
    // Matches updateGlobeTexure()'s renderer below: the terrain CanvasTexture is left at its
    // default colorSpace (untagged), so the output needs to be encoded to sRGB here for the
    // canvas pixels to land on-screen unmodified.
    this.Renderer.outputColorSpace = THREE.SRGBColorSpace;
    // The full-map deck texture always has a background layer. Treat it as opaque so areas
    // outside the tilted terrain cannot blend with the page's white background while layers are
    // being refreshed.
    this.Renderer.setClearColor(0x000000, 1);
    this.Renderer.setSize(canvas.width, canvas.height);
    this.Renderer.shadowMap.enabled = true;
    this.Renderer.shadowMap.type = THREE.PCFShadowMap;
    if (this.options.extendedWater) this.extendWater(worldContext.graphWidth, worldContext.graphHeight);

    this.camera = new THREE.PerspectiveCamera(70, canvas.width / canvas.height, 0.1, 2000);
    this.camera.position.set(0, 400, 500);
    this.controls = new MapControls(this.camera, canvas);

    if (this.controls.target) this.controls.target.set(0, 0, 0);

    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.05;
    this.controls.screenSpacePanning = false;
    this.controls.minDistance = 50;
    this.controls.maxDistance = 1000;
    this.controls.minZoom = 0.05;
    this.controls.maxZoom = 4;
    this.controls.zoomSpeed = 0.6;
    this.controls.panSpeed = 1.6;
    this.controls.enableRotate = true;
    this.controls.rotateSpeed = 0.5;
    this.controls.maxPolarAngle = Math.PI / 2;
    this.controls.minPolarAngle = 0;

    this.controls.autoRotate = Boolean(this.options.rotateMesh);
    this.controls.autoRotateSpeed = this.options.rotateMesh;
    this.attachBurgPicking(canvas);
    if (this.viewType === "viewMesh" && this.campaignFocus) this.campaignCameraDirty = true;
    this.createNightscapeBeamLight();
    this.syncNightscapeLighting();
    const erosionBuild = this.options.erosion;
    if (erosionBuild) this.setErosionBuildPending(true);
    this.queueMeshBuild({ refreshTerrainTexture: true, preserveTerrainOverlays: false, erosionBuild });
    this.animate();

    this.controls.addEventListener("change", () => {
      if (this.campaignFocus) {
        this.scaleCampaignMarkers();
        this.updateCampaignContact();
        this.updateTerrainTiles();
      }
      this.render();
    });
    return true;
  }

  private createNightscapeBeamLight(): void {
    if (!this.scene) return;

    this.nightscapeBeamTarget = new THREE.Object3D();
    this.nightscapeBeamLight = new THREE.SpotLight("#dcecff", 4.2, 0, 0.8, 0.88, 0);
    this.nightscapeBeamLight.castShadow = false;
    this.nightscapeBeamLight.visible = false;
    this.nightscapeBeamLight.target = this.nightscapeBeamTarget;
    this.scene.add(this.nightscapeBeamLight, this.nightscapeBeamTarget);
  }

  private textureToSprite(canvas: HTMLCanvasElement, width: number, height: number): THREE.Sprite {
    const map = new THREE.CanvasTexture(canvas);
    map.anisotropy = this.Renderer!.getMaxAnisotropy();
    const mat = new THREE.SpriteMaterial({ map });

    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(width, height, 1);
    sprite.renderOrder = 1;
    return sprite;
  }

  private createTextLabel({
    text,
    font,
    size,
    color,
    quality
  }: {
    text: string;
    font: string;
    size: number;
    color: string;
    quality: number;
  }): THREE.Sprite {
    // CanvasTexture keeps a reference to its source canvas. Reusing one canvas for every label
    // means a later `fillText` overwrites every existing sprite after the next GPU upload.
    // Allocate one small canvas per sprite so a label keeps its own city/state text forever.
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Unable to create the 3D label canvas");

    // WebGPU adapters commonly cap 2D textures at 8192px; long state names at high quality
    // (font px = size * quality) can exceed that and invalidate the entire render pass.
    const MAX_LABEL_TEXTURE_EDGE = 2048;
    let effectiveQuality = Math.max(1, quality);
    let fontPx = size * effectiveQuality;
    context.font = `${fontPx}px ${font}`;
    let textWidth = Math.max(1, Math.ceil(context.measureText(text).width));
    let textHeight = Math.max(1, Math.ceil(fontPx * 1.25));
    if (textWidth > MAX_LABEL_TEXTURE_EDGE || textHeight > MAX_LABEL_TEXTURE_EDGE) {
      const scale = Math.min(MAX_LABEL_TEXTURE_EDGE / textWidth, MAX_LABEL_TEXTURE_EDGE / textHeight, 1);
      effectiveQuality = Math.max(1, Math.floor(effectiveQuality * scale));
      fontPx = size * effectiveQuality;
      context.font = `${fontPx}px ${font}`;
      textWidth = Math.max(1, Math.ceil(context.measureText(text).width));
      textHeight = Math.max(1, Math.ceil(fontPx * 1.25));
    }

    canvas.width = Math.min(MAX_LABEL_TEXTURE_EDGE, textWidth);
    canvas.height = Math.min(MAX_LABEL_TEXTURE_EDGE, textHeight);
    // Setting canvas dimensions resets its 2D context state, including the font.
    context.font = `${fontPx}px ${font}`;
    context.fillStyle = color;
    context.fillText(text, 0, fontPx);

    return this.textureToSprite(canvas, canvas.width / effectiveQuality, canvas.height / effectiveQuality);
  }

  private get3dCoords(baseX: number, baseY: number): [number, number, number] {
    const surface = this.get3dSurface(baseX, baseY);
    return [surface.position.x, surface.position.y, surface.position.z];
  }

  private get3dSurface(baseX: number, baseY: number): { position: THREE.Vector3; normal: THREE.Vector3 } {
    const position = new THREE.Vector3(baseX - worldContext.graphWidth / 2, 0, baseY - worldContext.graphHeight / 2);
    const normal = new THREE.Vector3(0, 1, 0);
    if (!this.mesh) return { position, normal };

    this.raycaster ??= new THREE.Raycaster();
    this.raycaster.set(new THREE.Vector3(position.x, 10_000, position.z), new THREE.Vector3(0, -1, 0));
    const intersection = this.raycaster.intersectObject(this.mesh, false)[0];
    if (!intersection) return { position, normal };

    position.copy(intersection.point);
    if (intersection.face) {
      normal.copy(intersection.face.normal).transformDirection(this.mesh.matrixWorld).normalize();
    }
    return { position, normal };
  }

  private attachBurgPicking(canvas: HTMLCanvasElement): void {
    this.detachBurgPicking();
    this.burgPickCanvas = canvas;
    canvas.addEventListener("pointerdown", this.onBurgPointerDown);
    canvas.addEventListener("pointerup", this.onBurgPointerUp);
    canvas.addEventListener("pointercancel", this.onBurgPointerCancel);
  }

  private detachBurgPicking(): void {
    if (!this.burgPickCanvas) return;
    this.burgPickCanvas.removeEventListener("pointerdown", this.onBurgPointerDown);
    this.burgPickCanvas.removeEventListener("pointerup", this.onBurgPointerUp);
    this.burgPickCanvas.removeEventListener("pointercancel", this.onBurgPointerCancel);
    this.burgPickCanvas = null;
    this.burgPointerStart = null;
  }

  private onBurgPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    this.burgPointerStart = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY };
  };

  private onBurgPointerUp = (event: PointerEvent): void => {
    const pointerStart = this.burgPointerStart;
    this.burgPointerStart = null;
    if (!pointerStart || pointerStart.pointerId !== event.pointerId || event.button !== 0) return;
    // MapControls uses the same canvas for drag panning. Treat only a stationary primary-button
    // gesture as a burg selection so releasing after a camera move never opens an editor.
    if (Math.hypot(event.clientX - pointerStart.clientX, event.clientY - pointerStart.clientY) > 5) return;
    this.pickBurgAt(event.clientX, event.clientY);
  };

  private onBurgPointerCancel = (): void => {
    this.burgPointerStart = null;
  };

  private pickBurgAt(clientX: number, clientY: number): void {
    const canvas = this.burgPickCanvas;
    if (!canvas || !this.camera || !this.iconBatches.length) return;

    const bounds = canvas.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return;
    this.burgPickPointer.set(
      ((clientX - bounds.left) / bounds.width) * 2 - 1,
      -((clientY - bounds.top) / bounds.height) * 2 + 1
    );
    this.burgPickRaycaster.setFromCamera(this.burgPickPointer, this.camera);

    for (const intersection of this.burgPickRaycaster.intersectObjects(this.iconBatches, false)) {
      const instanceId = intersection.instanceId;
      if (instanceId === undefined) continue;
      const burgIds: unknown = intersection.object.userData.burgIds;
      if (!Array.isArray(burgIds)) continue;
      const burgId = burgIds[instanceId];
      if (!Number.isInteger(burgId) || burgId <= 0) continue;
      document.dispatchEvent(new CustomEvent<{ burgId: number }>("fmg:3d-burg-select", { detail: { burgId } }));
      return;
    }
  }

  private createLowPolyBurgIcons(buildToken: number, onComplete: () => void): void {
    if (!this.scene || !layerIsOn("toggleBurgIcons")) {
      onComplete();
      return;
    }

    const symbols = buildLowPolyBurgSymbols(worldContext, viewContext.focusScope, this.get3dBurgIconStyle());
    const largestPopulation = Math.max(
      1,
      ...symbols
        .filter(symbol => symbol.type === "burg")
        .map(symbol => (Number.isFinite(symbol.population) ? (symbol.population ?? 0) : 0))
    );
    const portBurgIds = new Set(symbols.filter(symbol => symbol.type === "anchor").map(symbol => symbol.burgId));
    const batches = new Map<string, Omit<IconBatchBuild, "mesh">>();
    for (const symbol of symbols) {
      const glow =
        this.options.sceneOnly && symbol.type === "burg"
          ? getNightscapePopulationGlow(symbol.population, largestPopulation)
          : { intensity: 0, level: 0 };
      const key = `${symbol.shape}|${symbol.opacity}|${glow.level}`;
      const batch = batches.get(key) ?? {
        shape: symbol.shape,
        opacity: symbol.opacity,
        glowLevel: glow.level,
        symbols: []
      };
      batch.symbols.push(symbol);
      batches.set(key, batch);
    }

    const jobs: IconBatchBuild[] = [];
    for (const batch of batches.values()) {
      const glowIntensity = this.options.sceneOnly ? 0.06 + batch.glowLevel * 0.32 : 0;
      const material = new THREE.MeshPhongMaterial({
        color: "#ffffff",
        opacity: batch.opacity,
        transparent: batch.opacity < 1,
        emissive: "#ffdca0",
        emissiveIntensity: glowIntensity,
        specular: this.options.sceneOnly ? "#fff0c5" : "#111111",
        shininess: this.options.sceneOnly ? 84 : 30,
        wireframe: Boolean(this.options.wireframe)
      });
      const mesh = new THREE.InstancedMesh(this.createLowPolyIconGeometry(batch.shape), material, batch.symbols.length);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.burgIds = batch.symbols.map(symbol => symbol.burgId);
      // Allocate each style batch once, then reveal its instances over several animation frames.
      // This keeps the final scene at the same draw-call count as an eager instanced build.
      mesh.count = 0;
      // Three computes an instanced mesh's bounds before its first visible instance otherwise;
      // progressive population would leave that stale empty bound eligible for frustum culling.
      mesh.frustumCulled = false;
      this.iconBatches.push(mesh);
      this.scene.add(mesh);
      jobs.push({ ...batch, mesh });
    }

    const up = new THREE.Vector3(0, 1, 0);
    const matrix = new THREE.Matrix4();
    const quaternion = new THREE.Quaternion();
    const nightscapeGlowInstances: NightscapeGlowInstance[] = [];
    let batchIndex = 0;
    let symbolIndex = 0;

    const processChunk = (): void => {
      if (!this.isTerrainOverlayBuildCurrent(buildToken)) return;

      const deadline = performance.now() + 8;
      let processed = 0;
      const updatedMeshes = new Set<IconBatch>();
      while (batchIndex < jobs.length && processed < ICONS_PER_FRAME && performance.now() < deadline) {
        const job = jobs[batchIndex];
        const symbol = job.symbols[symbolIndex];
        const glow =
          this.options.sceneOnly && symbol.type === "burg"
            ? getNightscapePopulationGlow(symbol.population, largestPopulation)
            : { intensity: 0, level: 0 };
        const surface = this.get3dSurface(symbol.position[0], symbol.position[1]);
        // Lift from the sampled terrain along its normal. A port's anchor shares its burg's map
        // point, so reduce only the burg sphere/cube lift and leave the anchor's clearance intact.
        // This keeps the anchor from being visually swallowed by the larger city symbol.
        const isPortBurg = symbol.type === "burg" && portBurgIds.has(symbol.burgId);
        const clearance =
          Math.max(1.2, symbol.size * 0.35) + symbol.size * (isPortBurg ? PORT_BURG_LIFT_MULTIPLIER : 1);
        const position = surface.position.addScaledVector(surface.normal, clearance);
        quaternion.setFromUnitVectors(up, surface.normal);
        matrix.compose(position, quaternion, new THREE.Vector3(symbol.size, symbol.size, symbol.size));
        job.mesh.setMatrixAt(symbolIndex, matrix);

        const color = new THREE.Color(symbol.color);
        if (this.options.sceneOnly && symbol.type === "burg") {
          color.lerp(new THREE.Color("#fff1c4"), glow.intensity * 0.72);
          color.multiplyScalar(0.5 + glow.intensity * 0.9);
          if (glow.level > 0) {
            nightscapeGlowInstances.push({
              position: position.clone().addScaledVector(surface.normal, symbol.size * 0.35),
              intensity: glow.intensity,
              level: glow.level
            });
          }
        }
        job.mesh.setColorAt(symbolIndex, color);
        job.mesh.count = symbolIndex + 1;
        updatedMeshes.add(job.mesh);
        symbolIndex++;
        processed++;

        if (symbolIndex === job.symbols.length) {
          batchIndex++;
          symbolIndex = 0;
        }
      }

      for (const mesh of updatedMeshes) {
        mesh.instanceMatrix.needsUpdate = true;
        // setColorAt above creates instanceColor for every non-empty batch.
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      this.render();

      if (batchIndex < jobs.length) {
        this.terrainOverlayBuildFrame = requestAnimationFrame(processChunk);
        return;
      }

      this.terrainOverlayBuildFrame = null;
      this.createNightscapeBurgGlow(nightscapeGlowInstances);
      onComplete();
    };

    processChunk();
  }

  /** Satellite terrain uses a dedicated texture and suspends Deck; Three.js scene overlays still remain available. */
  private isSatelliteTerrainMode(): boolean {
    return Boolean(
      this.options.satellite && !this.options.isGlobe && !this.options.wireframe && !this.options.sceneOnly
    );
  }

  private notifySatelliteTerrainMode(): void {
    document.dispatchEvent(
      new CustomEvent<boolean>("fmg:viewmesh-satellite-terrain-mode-changed", {
        detail: this.isSatelliteTerrainMode()
      })
    );
  }

  private cancelTerrainOverlayBuild(): void {
    this.terrainOverlayBuildToken++;
    if (this.terrainOverlayBuildFrame !== null) {
      cancelAnimationFrame(this.terrainOverlayBuildFrame);
      this.terrainOverlayBuildFrame = null;
    }
  }

  /** Defers non-terrain scene work until the first terrain frame has been committed. */
  private scheduleTerrainOverlays(): void {
    if (!this.scene || !this.mesh) return;

    this.cancelTerrainOverlayBuild();
    const token = this.terrainOverlayBuildToken;
    this.terrainOverlayBuildFrame = requestAnimationFrame(() => {
      this.terrainOverlayBuildFrame = null;
      if (!this.isTerrainOverlayBuildCurrent(token)) return;

      this.createLowPolyBurgIcons(token, () => {
        if (!this.isTerrainOverlayBuildCurrent(token)) return;
        this.createFloatingRoutes(token);
      });
    });
  }

  /** Rebuilds only route batches when a route-specific display option changes. */
  private scheduleFloatingRoutes(): void {
    if (!this.scene || !this.mesh) return;

    this.cancelTerrainOverlayBuild();
    const token = this.terrainOverlayBuildToken;
    this.terrainOverlayBuildFrame = requestAnimationFrame(() => {
      this.terrainOverlayBuildFrame = null;
      if (this.isTerrainOverlayBuildCurrent(token)) this.createFloatingRoutes(token);
    });
  }

  private isTerrainOverlayBuildCurrent(token: number): boolean {
    return (
      token === this.terrainOverlayBuildToken &&
      this.options.isOn === true &&
      this.options.isGlobe !== true &&
      Boolean(this.scene && this.mesh)
    );
  }

  /**
   * Renders routes as lines floating above the terrain surface. Routes are grouped by dash pattern
   * and color within each animation-frame chunk, so a dense network becomes visible progressively
   * instead of blocking the terrain's first render.
   */
  private createFloatingRoutes(buildToken: number): void {
    if (
      !this.scene ||
      !this.mesh ||
      !layerIsOn("toggleRoutes") ||
      (this.options.sceneOnly && !this.options.nightscapeRouteGlowEnabled)
    ) {
      return;
    }

    const dashStyles = getPathDashStyles(viewContext);
    const paintStyles = getPathPaintStyles(viewContext);
    const routes = buildRoutePaths(
      worldContext,
      viewContext.focusScope,
      { roads: dashStyles.roads, trails: dashStyles.trails, searoutes: dashStyles.searoutes },
      { roads: paintStyles.roads, trails: paintStyles.trails, searoutes: paintStyles.searoutes }
    );

    let routeIndex = 0;

    const processRoute = (route: DeckPath, batches: Map<string, RouteLineBatch>): void => {
      const points = this.projectRoutePoints(route);
      if (points.length < 2) return;

      const [red, green, blue, alpha = 255] = route.color;
      // route.dashArray is normalized to multiples of path width (see getNormalizedDashArray in
      // deckDataAdapters.ts) for deck.gl's PathStyleExtension; convert back to world-space lengths.
      const [dashRatio = 0, gapRatio = 0] = route.dashArray ?? [];
      const dashSize = dashRatio * route.width;
      const gapSize = gapRatio * route.width;
      const glowWidthScale = getNightscapeRouteGlowWidthScale(route);
      const key = `${dashSize.toFixed(3)}|${gapSize.toFixed(3)}|${glowWidthScale.toFixed(3)}|${red}|${green}|${blue}|${alpha}`;
      let batch = batches.get(key);
      if (!batch) {
        batch = { positions: [], colors: [], opacity: alpha / 255, dashSize, gapSize, glowWidthScale };
        batches.set(key, batch);
      }

      const r = red / 255;
      const g = green / 255;
      const b = blue / 255;
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1];
        const c = points[i];
        batch.positions.push(a.x, a.y, a.z, c.x, c.y, c.z);
        batch.colors.push(r, g, b, r, g, b);
      }
    };

    const processChunk = (): void => {
      if (!this.isTerrainOverlayBuildCurrent(buildToken)) return;

      const deadline = performance.now() + 8;
      const routeBatches = new Map<string, RouteLineBatch>();
      let processed = 0;
      while (routeIndex < routes.length && processed < ROUTES_PER_FRAME && performance.now() < deadline) {
        processRoute(routes[routeIndex], routeBatches);
        routeIndex++;
        processed++;
      }

      for (const batch of routeBatches.values()) {
        if (batch.positions.length) this.addFloatingRouteBatch(batch);
      }
      this.render();

      if (routeIndex < routes.length) {
        this.terrainOverlayBuildFrame = requestAnimationFrame(processChunk);
        return;
      }

      this.terrainOverlayBuildFrame = null;
      if (!this.isTerrainOverlayBuildCurrent(buildToken)) return;
    };

    processChunk();
  }

  private projectRoutePoints(route: DeckPath): THREE.Vector3[] {
    return route.path.map(([x, y]) => {
      const height = this.sampleTerrainHeight(x, y) + ROUTE_SURFACE_CLEARANCE;
      return new THREE.Vector3(x - worldContext.graphWidth / 2, height, y - worldContext.graphHeight / 2);
    });
  }

  private addFloatingRouteBatch(batch: RouteLineBatch): void {
    if (!this.scene) return;

    if (this.options.sceneOnly) {
      this.addNightscapeRouteGlowBatch(batch);
      return;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(batch.positions, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(batch.colors, 3));

    const isDashed = batch.dashSize > 0 && batch.gapSize > 0;
    const material = isDashed
      ? new THREE.LineDashedMaterial({
          vertexColors: true,
          opacity: batch.opacity,
          transparent: batch.opacity < 1,
          dashSize: batch.dashSize,
          gapSize: batch.gapSize,
          depthWrite: false
        })
      : new THREE.LineBasicMaterial({
          vertexColors: true,
          opacity: batch.opacity,
          transparent: batch.opacity < 1,
          depthWrite: false
        });

    const line = new THREE.LineSegments(geometry, material);
    if (isDashed) line.computeLineDistances();
    line.renderOrder = 1;
    this.floatingRoutes.push(line);
    this.scene.add(line);
  }

  /**
   * Uses Three's screen-space line renderer instead of LineBasicMaterial so the soft halo remains
   * visible on devices that clamp native WebGL line widths to one pixel. Two batched passes keep
   * the route's original colour and dash rhythm while producing a city-light-like glow.
   */
  private addNightscapeRouteGlowBatch(batch: RouteLineBatch): void {
    if (!this.scene) return;
    const scene = this.scene;

    const isDashed = batch.dashSize > 0 && batch.gapSize > 0;
    const addPass = (linewidth: number, opacity: number, renderOrder: number): void => {
      const geometry = new LineSegmentsGeometry();
      geometry.setPositions(batch.positions);
      geometry.setColors(batch.colors);
      const material = new Line2NodeMaterial({
        vertexColors: true,
        transparent: true,
        opacity,
        dashed: isDashed,
        dashSize: batch.dashSize,
        gapSize: batch.gapSize,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false
      }) as ScreenLineMaterial;
      material.linewidth = linewidth;
      // Unlike the classic LineMaterial, Line2NodeMaterial/LineSegments2 (webgpu variant) derive
      // screen resolution automatically each frame from the renderer viewport in
      // LineSegments2.onBeforeRender() — there is no settable `resolution` property to mirror.

      const line = new LineSegments2(geometry, material);
      if (isDashed) line.computeLineDistances();
      line.renderOrder = renderOrder;
      this.floatingRoutes.push(line);
      scene.add(line);
    };

    addPass(5.5 * batch.glowWidthScale, batch.opacity * 0.22, 1);
    addPass(1.4 * batch.glowWidthScale, Math.min(1, batch.opacity * 1.8), 2);
  }

  /**
   * Height at arbitrary map coordinates without raycasting the dense terrain mesh: bilinearly
   * interpolates the same per-vertex heights the mesh geometry was built from (getMeshHeight),
   * or samples the erosion bake's own analytic field when that is the active height source —
   * mirroring erosion-bake.ts's heightAt(), which exists precisely to avoid raycasting the mesh.
   */
  private sampleTerrainHeight(baseX: number, baseY: number): number {
    if (this.erosionBakeActive) return ErosionBake.heightAt(baseX, baseY, this.options.scale);

    const cellsX = worldContext.grid.cellsX;
    const cellsY = worldContext.grid.cellsY;
    const fx = Math.min(Math.max((baseX / worldContext.graphWidth) * (cellsX - 1), 0), cellsX - 1);
    const fy = Math.min(Math.max((baseY / worldContext.graphHeight) * (cellsY - 1), 0), cellsY - 1);
    const col0 = Math.floor(fx);
    const row0 = Math.floor(fy);
    const col1 = Math.min(col0 + 1, cellsX - 1);
    const row1 = Math.min(row0 + 1, cellsY - 1);
    const tx = fx - col0;
    const ty = fy - row0;

    const topLeft = this.getMeshHeight(row0 * cellsX + col0);
    const topRight = this.getMeshHeight(row0 * cellsX + col1);
    const bottomLeft = this.getMeshHeight(row1 * cellsX + col0);
    const bottomRight = this.getMeshHeight(row1 * cellsX + col1);

    const top = topLeft * (1 - tx) + topRight * tx;
    const bottom = bottomLeft * (1 - tx) + bottomRight * tx;
    return top * (1 - ty) + bottom * ty;
  }

  private createNightscapeBurgGlow(instances: NightscapeGlowInstance[]): void {
    if (!this.scene || !this.options.sceneOnly || !instances.length) return;

    const byLevel = new Map<number, NightscapeGlowInstance[]>();
    for (const instance of instances) {
      const group = byLevel.get(instance.level) ?? [];
      group.push(instance);
      byLevel.set(instance.level, group);
    }

    const texture = this.getNightscapeGlowTexture();
    for (const [level, group] of byLevel) {
      const positions = new Float32Array(group.length * 3);
      const colors = new Float32Array(group.length * 3);
      for (let index = 0; index < group.length; index++) {
        const instance = group[index];
        positions.set(instance.position.toArray(), index * 3);
        const color = new THREE.Color("#ffe4a8").multiplyScalar(0.35 + instance.intensity * 0.9);
        colors.set([color.r, color.g, color.b], index * 3);
      }

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      const material = new THREE.PointsMaterial({
        map: texture,
        size: 2.5 + level * 2.2,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0.35 + level * 0.12,
        vertexColors: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
      const points = new THREE.Points(geometry, material);
      points.renderOrder = 1;
      this.nightscapeGlowBatches.push(points);
      this.scene.add(points);
    }
  }

  private getNightscapeGlowTexture(): THREE.CanvasTexture {
    if (this.nightscapeGlowTexture) return this.nightscapeGlowTexture;

    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Unable to create Nightscape glow texture");

    const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, "rgba(255, 250, 224, 1)");
    gradient.addColorStop(0.16, "rgba(255, 235, 172, 0.95)");
    gradient.addColorStop(0.48, "rgba(255, 204, 114, 0.32)");
    gradient.addColorStop(1, "rgba(255, 180, 80, 0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, canvas.width, canvas.height);

    this.nightscapeGlowTexture = new THREE.CanvasTexture(canvas);
    this.nightscapeGlowTexture.colorSpace = THREE.SRGBColorSpace;
    return this.nightscapeGlowTexture;
  }

  private createLowPolyIconGeometry(shape: LowPolyBurgShape): THREE.BufferGeometry {
    if (shape === "sphere") return new THREE.IcosahedronGeometry(1, 1);
    if (shape === "cube") return new THREE.BoxGeometry(1.6, 1.6, 1.6);

    const anchor = new THREE.Shape();
    anchor.moveTo(-0.12, 1.1);
    anchor.lineTo(0.12, 1.1);
    anchor.lineTo(0.12, 0.62);
    anchor.lineTo(0.38, 0.62);
    anchor.lineTo(0.38, 0.44);
    anchor.lineTo(0.16, 0.44);
    anchor.lineTo(0.16, -0.35);
    anchor.lineTo(0.55, -0.08);
    anchor.lineTo(0.72, -0.32);
    anchor.lineTo(0, -0.8);
    anchor.lineTo(-0.72, -0.32);
    anchor.lineTo(-0.55, -0.08);
    anchor.lineTo(-0.16, -0.35);
    anchor.lineTo(-0.16, 0.44);
    anchor.lineTo(-0.38, 0.44);
    anchor.lineTo(-0.38, 0.62);
    anchor.lineTo(-0.12, 0.62);
    anchor.closePath();
    const geometry = new THREE.ExtrudeGeometry(anchor, { depth: 0.35, bevelEnabled: false, curveSegments: 1 });
    geometry.center();
    return geometry;
  }

  private createLabels(): void {
    this.clearLabelSprites();
    if (!this.options.labels3d || this.isSatelliteTerrainMode() || !this.scene) return;

    const buildToken = this.labelBuildToken;
    this.raycaster = new THREE.Raycaster();
    this.raycaster.set(new THREE.Vector3(0, 1000, 0), new THREE.Vector3(0, -1, 0));

    const states = viewContext.viewbox.select("#labels #states");
    // Use the real 2D map scale for which burg groups are "in view" for labels — not the
    // elevated 3D icon scale — so far overview does not flood the scene with every town name.
    const labelStyle = getLabelStyle(worldContext, viewContext);

    const stateOptions = {
      font: states.attr("font-family") || labelStyle.state.fontFamily || "Almendra SC",
      size: (+states.attr("data-size") || labelStyle.state.size * 2) / 2,
      color: states.attr("fill") || labelStyle.state.fill || "#3e3e4b",
      elevation: 20,
      quality: 40
    };

    // Options3d master switch is on; map Labels layer further gates burg names (state labels always).
    const includeBurgLabels = layerIsOn("toggleLabels");

    const getBurgLabelOptions = (burg: {
      group?: string;
      name?: string;
    }): {
      font: string;
      size: number;
      color: string;
      elevation: number;
      quality: number;
    } | null => {
      if (!burg.group) return null;
      // Respect 2D zoom thresholds so far view does not show every settlement label.
      if (!labelStyle.visibleBurgGroups.has(burg.group)) return null;

      const labelGroup = viewContext.burgLabels.select(`#${burg.group}`);
      if (!labelGroup.empty()) {
        const font = labelGroup.attr("font-family") || "Arial";
        const size = +labelGroup.attr("data-size") || 10;
        const color = labelGroup.attr("fill") || "#000";
        return { font, size, color, elevation: Math.max(5, size * 0.5), quality: 24 };
      }

      const style = labelStyle.burgLabels[burg.group] ?? labelStyle.burgLabels.town;
      if (!style) return null;
      return {
        font: style.fontFamily || "Almendra SC",
        size: style.size || 4,
        color: style.fill || "#3e3e4b",
        elevation: Math.max(5, (style.size || 4) * 0.5),
        quality: 24
      };
    };

    let burgIndex = 1;
    let stateIndex = 1;
    const LABELS_FRAME_BUDGET_MS = 6;

    const flushFrame = (): void => {
      this.setLabelsVisibility(Boolean(this.options.labels3d));
      this.doWorkOnRender();
      this.render();
    };

    const processStatesChunk = (): void => {
      if (buildToken !== this.labelBuildToken || !this.options.labels3d || !this.scene) {
        this.labelsBuildFrame = null;
        return;
      }

      const deadline = performance.now() + LABELS_FRAME_BUDGET_MS;
      let processed = false;
      while (stateIndex < worldContext.pack.states.length && (!processed || performance.now() < deadline)) {
        const state = worldContext.pack.states[stateIndex++];
        if (state.removed) continue;

        const [x, y, z] = this.get3dCoords(state.pole![0], state.pole![1]);
        const text = states.select(`#stateLabel${state.i}`)?.text() || state.name;
        const stateSprite = this.createTextLabel({ text, ...stateOptions }) as LabelSprite;

        stateSprite.position.set(x, y + stateOptions.elevation, z);
        stateSprite.size = stateOptions.size;
        this.labels.push(stateSprite);
        this.scene.add(stateSprite);
        processed = true;
      }

      flushFrame();

      if (stateIndex < worldContext.pack.states.length) {
        this.labelsBuildFrame = requestAnimationFrame(processStatesChunk);
      } else {
        this.labelsBuildFrame = null;
      }
    };

    const processBurgsChunk = (): void => {
      if (buildToken !== this.labelBuildToken || !this.options.labels3d || !this.scene) {
        this.labelsBuildFrame = null;
        return;
      }

      const deadline = performance.now() + LABELS_FRAME_BUDGET_MS;
      let processed = false;
      while (burgIndex < worldContext.pack.burgs.length && (!processed || performance.now() < deadline)) {
        const burg = worldContext.pack.burgs[burgIndex++];
        if (burg.removed) continue;

        if (includeBurgLabels) {
          const burgOptions = getBurgLabelOptions(burg);
          if (burgOptions) {
            const [x, y, z] = this.get3dCoords(burg.x, burg.y);
            const burgSprite = this.createTextLabel({ text: burg.name ?? "", ...burgOptions }) as LabelSprite;
            burgSprite.position.set(x, y + burgOptions.elevation, z);
            burgSprite.size = burgOptions.size;
            this.labels.push(burgSprite);
            this.scene.add(burgSprite);
          }
        }

        processed = true;
      }

      flushFrame();

      if (burgIndex < worldContext.pack.burgs.length) {
        this.labelsBuildFrame = requestAnimationFrame(processBurgsChunk);
        return;
      }

      // State labels always when "Show 3D labels" is on (independent of map Labels for burgs).
      this.labelsBuildFrame = requestAnimationFrame(processStatesChunk);
    };

    flushFrame();
    this.labelsBuildFrame = requestAnimationFrame(processBurgsChunk);
  }

  private setLabelsVisibility(visible: boolean): void {
    for (const label of this.labels) label.visible = visible;
  }

  private invalidateLabelVisibilityCache(): void {
    this.lastLabelVisibilityCamera = {
      x: Number.NaN,
      y: Number.NaN,
      z: Number.NaN,
      qx: Number.NaN,
      qy: Number.NaN,
      qz: Number.NaN,
      qw: Number.NaN
    };
  }

  private orphanedLabelResources: Array<{
    map: THREE.Texture | null;
    material: THREE.Material;
  }> = [];
  private labelDisposeTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * Removes label sprites from the scene. GPU textures/materials are disposed later so WebGPU does
   * not submit command buffers that still reference destroyed resources (rapid Show 3D labels
   * toggles previously hit "Buffer used in submit while destroyed").
   *
   * IMPORTANT: never dispose `sprite.geometry` — Three.js Sprites all share one module-level
   * BufferGeometry. Disposing it permanently breaks every subsequent Sprite (and any still
   * referenced by an in-flight WebGPU command buffer).
   */
  private clearLabelSprites(): void {
    this.labelBuildToken += 1;
    if (this.labelsBuildFrame !== null) {
      cancelAnimationFrame(this.labelsBuildFrame);
      this.labelsBuildFrame = null;
    }

    const doomed = this.labels;
    this.labels = [];
    if (!doomed.length) return;

    for (const m of doomed) {
      this.scene?.remove(m);
      m.visible = false;
      const material = m.material as THREE.SpriteMaterial;
      this.orphanedLabelResources.push({
        map: material.map,
        material
      });
      // Detach texture reference so a later dispose of the map is not double-held by the material
      // while we wait — material.dispose() still owns the GPU binding until flush.
      material.map = null;
    }

    this.scheduleOrphanedLabelDisposal();
  }

  private scheduleOrphanedLabelDisposal(): void {
    if (this.labelDisposeTimer !== null) return;
    // Long enough that any in-flight WebGPU render/submit from animate()/toggle has completed.
    this.labelDisposeTimer = setTimeout(() => {
      this.labelDisposeTimer = null;
      this.flushOrphanedLabelResources();
    }, 750);
  }

  private flushOrphanedLabelResources(): void {
    const batch = this.orphanedLabelResources;
    this.orphanedLabelResources = [];
    for (const resource of batch) {
      try {
        resource.map?.dispose();
        resource.material.dispose();
      } catch {
        // Ignore double-dispose races if the renderer was torn down mid-timeout.
      }
    }
  }

  private deleteLabels(): void {
    this.clearLabelSprites();
    if (this.labelDisposeTimer !== null) {
      clearTimeout(this.labelDisposeTimer);
      this.labelDisposeTimer = null;
    }
    this.flushOrphanedLabelResources();
    this.raycaster = undefined;
    this.deleteLowPolyBurgIcons();
  }

  private deleteLowPolyBurgIcons(
    disposeMaterial?: (material: THREE.Material) => void,
    disposeGeometry?: (geometry: THREE.BufferGeometry) => void
  ): void {
    const releaseMaterial = disposeMaterial ?? ((material: THREE.Material) => material.dispose());
    const releaseGeometry = disposeGeometry ?? ((geometry: THREE.BufferGeometry) => geometry.dispose());
    for (const m of this.iconBatches) {
      this.scene!.remove(m);
      releaseMaterial(m.material as THREE.Material);
      releaseGeometry(m.geometry as THREE.BufferGeometry);
    }
    this.iconBatches = [];

    for (const glow of this.nightscapeGlowBatches) {
      this.scene!.remove(glow);
      releaseMaterial(glow.material);
      releaseGeometry(glow.geometry);
    }
    this.nightscapeGlowBatches = [];
    this.nightscapeGlowTexture?.dispose();
    this.nightscapeGlowTexture = undefined;
  }

  private deleteFloatingRoutes(): void {
    for (const route of this.floatingRoutes) {
      this.scene?.remove(route);
      route.geometry.dispose();
      route.material.dispose();
    }
    this.floatingRoutes = [];
  }

  private async createMeshTexture(): Promise<THREE.CanvasTexture | null> {
    // Same SVG-snapshot texture source viewGlobe already uses (updateGlobeTexure below), rather
    // than a deck.gl offscreen bake: without a live on-screen Deck to copy pixels from (i.e. the
    // user is in "svg" 2D render mode, not "webglHybrid"), the deck.gl offscreen-device path had
    // no choice but to construct its own raw WebGL2 context and hand it to a fresh Deck instance
    // via the `gl:` prop — bypassing Deck's own device setup. That produced land colors ~15%
    // darker than the true SVG fill (confirmed empirically: identical CPU-side fillColor input,
    // wrong GPU output, reproducing with or without the mask extension in the render). Going
    // through the browser's native SVG rasterization instead sidesteps that path entirely and is
    // pixel-correct by construction, matching what viewGlobe already relies on.
    // Map Labels bake flat into the terrain bitmap when the Labels layer is on (independent of
    // Options3d "Show 3D labels", which adds floating sprites). Icons stay out of the bake —
    // viewMesh draws low-poly 3D icons instead. Routes are floating 3D lines.
    const labelsLayerOn = layerIsOn("toggleLabels");
    const mapUrl = await getMapURL("mesh", {
      fullMap: true,
      // Labels layer → flat terrain texture. Independent of Options3d "Show 3D labels" sprites.
      noLabels: !labelsLayerOn,
      // Icons stay as low-poly 3D meshes (never bake SVG icons into the terrain bitmap).
      noIcons: true,
      noRoutes: true,
      noScaleBar: true
    });
    // Floor resolution so a stale store value of 1 does not produce a 1×1 blank texture.
    const maxDimension = Math.max(512, Math.min(this.options.resolutionScale || 2048, 8192));
    const aspect = worldContext.graphWidth / worldContext.graphHeight;
    const width = aspect >= 1 ? maxDimension : Math.round(maxDimension * aspect);
    const height = aspect >= 1 ? Math.round(maxDimension / aspect) : maxDimension;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    await new Promise<void>((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        // Opaque backdrop so any residual transparent SVG pixels do not composite with the
        // WebGPU clear colour (black) and read as a nightscape-like void.
        ctx.fillStyle = "#000000";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve();
      };
      img.onerror = () => reject(new Error("Failed to load mesh texture SVG"));
      img.src = mapUrl;
    });

    // No explicit colorSpace tag here, matching updateGlobeTexure()'s CanvasTexture below — both
    // now source from the same getMapURL SVG rasterization, and tagging this one SRGBColorSpace
    // while leaving the globe's at the default caused the two to decode differently and rendered
    // the mesh view's terrain noticeably darker than the globe/standard SVG view.
    const texture = new THREE.CanvasTexture(canvas);
    texture.needsUpdate = true;
    if (this.Renderer) texture.anisotropy = this.Renderer.getMaxAnisotropy();
    return texture;
  }

  private queueMeshBuild(options: MeshRebuildOptions): void {
    // create() sets isOn before init() resolves. A layer refresh in that gap must not render yet.
    if (!this.rendererReady) return;
    const requestId = ++this.meshBuildRequestId;
    const build = async (): Promise<void> => {
      if (!this.isMeshBuildCurrent(requestId)) return;
      try {
        // Let React paint the disabled erosion controls before a GPU readback / CPU terrain pass
        // can monopolize the main thread. The current request is checked again after that frame.
        if (options.erosionBuild) await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
        if (!this.isMeshBuildCurrent(requestId)) return;
        await this.createMesh(
          worldContext.graphWidth,
          worldContext.graphHeight,
          worldContext.grid.cellsX,
          worldContext.grid.cellsY,
          options,
          requestId
        );
      } finally {
        if (options.erosionBuild && requestId === this.meshBuildRequestId) this.setErosionBuildPending(false);
      }
    };

    this.meshBuildQueue = this.meshBuildQueue.then(build, build).catch(error => {
      console.error("3D mesh rebuild failed:", error);
    });
  }

  private isMeshBuildCurrent(requestId: number): boolean {
    return this.options.isOn === true && this.options.isGlobe !== true && requestId === this.meshBuildRequestId;
  }

  private async createMesh(
    width: number,
    height: number,
    segmentsX: number,
    segmentsY: number,
    { refreshTerrainTexture, preserveTerrainOverlays }: MeshRebuildOptions,
    requestId: number
  ): Promise<void> {
    this.stopWaterAnimation();
    this.gridToPackCellMap = new Map();
    if (worldContext.pack.cells?.g && worldContext.pack.cells?.i) {
      for (const packCellIndex of worldContext.pack.cells.i) {
        const gridCellIndex = worldContext.pack.cells.g[packCellIndex];
        if (!this.gridToPackCellMap.has(gridCellIndex)) {
          this.gridToPackCellMap.set(gridCellIndex, packCellIndex);
        }
      }
    }

    if (!this.isMeshBuildCurrent(requestId)) return;
    if (this.campaignMeshEnabled()) {
      await this.createCampaignMesh(requestId);
      return;
    }
    this.disposeCampaignGroup();
    this.disposeTerrainTiles();
    this.markCampaignCanvas(false);

    const sceneOnly = this.options.sceneOnly;
    const useSatellite = Boolean(
      this.options.satellite && !this.options.isGlobe && !this.options.wireframe && !sceneOnly
    );

    const usesTerrainTexture = !this.options.wireframe && !useSatellite && !sceneOnly;
    let nextTerrainTexture: THREE.CanvasTexture | undefined;
    if (usesTerrainTexture && (refreshTerrainTexture || !this.texture)) {
      nextTerrainTexture = (await this.createMeshTexture()) ?? undefined;
      if (!this.isMeshBuildCurrent(requestId)) {
        nextTerrainTexture?.dispose();
        return;
      }
    }

    if (!this.isMeshBuildCurrent(requestId)) return;

    const previousTexture = this.texture;
    const previousMaterial = this.material;
    if (nextTerrainTexture) this.texture = nextTerrainTexture;
    else if (useSatellite || sceneOnly) this.texture = undefined;

    // A terrain-only erosion rebuild keeps the previous mesh on-screen while the bake runs.
    // Its material and texture must stay alive until the replacement mesh is committed below.
    if (this.material && !preserveTerrainOverlays) this.material.dispose();
    // The map texture is already composited by deck.gl. Lighting it again makes overlapping,
    // semi-transparent layers clip to white, so preserve its 2D colours with an unlit material.
    // Satellite terrain remains lit because its procedural texture intentionally includes relief.
    // The satellite branch needs a Node material (MeshLambertNodeMaterial) rather than the classic
    // MeshLambertMaterial: applyWaterAnimation() drives its colorNode, and onBeforeCompile-style
    // GLSL patching has no equivalent in the WebGPURenderer node-material pipeline.
    this.material = useSatellite ? new MeshLambertNodeMaterial() : new THREE.MeshBasicMaterial();

    if (this.options.wireframe) {
      this.material.wireframe = true;
    } else if (usesTerrainTexture) {
      this.material.map = this.texture ?? null;
      this.material.transparent = false;
      this.material.depthWrite = true;
    }
    if (previousTexture && previousTexture !== this.texture && !preserveTerrainOverlays) previousTexture.dispose();

    const { current, bakeResult } = await this.bakeTerrainErosion(useSatellite, requestId);
    if (!current) return;

    if (this.geometry) this.geometry.dispose();
    this.removeTerrainMesh(previousMaterial);
    if (preserveTerrainOverlays) {
      previousMaterial?.dispose();
      if (previousTexture && previousTexture !== this.texture) previousTexture.dispose();
    }

    if (this.erosionBakeActive) {
      const segLong = this.options.erosionDetail;
      const segX = width >= height ? segLong : Math.max(2, Math.round((segLong * width) / height));
      const segY = width >= height ? Math.max(2, Math.round((segLong * height) / width)) : segLong;
      this.geometry = new THREE.PlaneGeometry(width, height, segX - 1, segY - 1);

      const vertices = this.geometry.getAttribute("position");
      for (let i = 0; i < vertices.count; i++) {
        const mapX = vertices.getX(i) + width / 2;
        const mapY = height / 2 - vertices.getY(i);
        vertices.setZ(i, ErosionBake.heightAt(mapX, mapY, this.options.scale));
      }
      this.geometry.computeVertexNormals();
      this.mesh = new THREE.Mesh(this.geometry, this.material);
    } else {
      this.geometry = new THREE.PlaneGeometry(width, height, segmentsX - 1, segmentsY - 1);

      const vertices = this.geometry.getAttribute("position");
      for (let i = 0; i < vertices.count; i++) {
        vertices.setZ(i, this.getMeshHeight(i));
      }

      this.geometry.setAttribute("position", vertices);
      this.geometry.computeVertexNormals();
      if (this.options.subdivide) {
        const subdivideParams = {
          split: true,
          uvSmooth: false,
          preserveEdges: true,
          flatOnly: false,
          maxTriangles: Infinity
        };
        const smoothGeometry = LoopSubdivision.modify(this.geometry, 1, subdivideParams);
        this.mesh = new THREE.Mesh(smoothGeometry, this.material);
      } else {
        this.mesh = new THREE.Mesh(this.geometry, this.material);
      }
    }

    if (useSatellite) {
      const satelliteTexture =
        bakeResult &&
        (await generateSatelliteTexture(this.Renderer!, bakeResult, {
          scale: this.options.scale,
          maxOutput: Math.max(512, Math.min(this.options.resolutionScale, 8192))
        }));
      if (satelliteTexture) {
        this.material.map = satelliteTexture;
        this.applyWaterAnimation(this.material as MeshLambertNodeMaterial, generateRiverFlowTexture());
        this.startWaterAnimation();
      } else
        console.warn("Satellite terrain texture generation failed; rendering the height mesh without a map texture");
    }

    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.visible = !sceneOnly;
    this.scene!.add(this.mesh);
    if (this.waterMesh) this.waterMesh.visible = !sceneOnly;
    this.mesh.updateMatrixWorld();
    if (!preserveTerrainOverlays) this.scheduleTerrainOverlays();
    this.render();

    // If the user changed a layer while `createMeshTexture()` awaited its first deck.gl frame,
    // the initial bitmap can reflect the old layer state. Immediately request one fresh bitmap
    // now that a material exists; update3dTexture coalesces further rapid toggles.
    if (this.textureRefreshPendingDuringMeshBuild) {
      this.textureRefreshPendingDuringMeshBuild = false;
      this.update3dTexture();
    }

    if (!preserveTerrainOverlays && this.options.labels3d && !useSatellite) {
      this.createLabels();
      this.render();
    }
  }

  /**
   * Takes the terrain mesh out of the scene and disposes what only the mesh holds: the subdivided
   * copy of `this.geometry`, and a material left on screen by a superseded rebuild that kept the
   * overlays. `this.geometry`, `this.material` and `keepMaterial` stay with their callers.
   */
  private removeTerrainMesh(keepMaterial?: THREE.Material): void {
    const mesh = this.mesh;
    if (!mesh) return;
    this.scene?.remove(mesh);
    if (mesh.geometry !== this.geometry) mesh.geometry.dispose();
    const material = mesh.material as THREE.Material;
    if (material !== this.material && material !== keepMaterial) material.dispose();
  }

  private getMeshHeight(i: number): number {
    const height = worldContext.grid.cells.h[i];
    // Only the water cell itself sits on the water surface. A land cell that merely
    // touches the sea keeps its own height, so a coastal cliff stays as tall as its contours.
    const surface =
      height < SEA_LEVEL ? getWaterSurfaceHeight(worldContext, i, this.gridToPackCellMap ?? new Map()) : height;
    return meshHeightFromIndex(surface, mapSetting("heightExponent"), this.options.scale);
  }

  private extendWater(width: number, height: number): void {
    this.scene!.background = new THREE.Color(this.options.skyColor);
    // Turning the sky off only detaches the water mesh, so turning it on again replaces it here.
    if (this.waterMesh) this.scene!.remove(this.waterMesh);
    this.waterPlane?.dispose();
    this.waterMaterial?.dispose();

    this.waterPlane = new THREE.PlaneGeometry(width * 10, height * 10, 1);
    this.waterMaterial = new THREE.MeshBasicMaterial({ color: this.options.waterColor });
    this.scene!.fog = new THREE.Fog(this.scene!.background as THREE.Color, 500, 3000);

    this.waterMesh = new THREE.Mesh(this.waterPlane, this.waterMaterial);
    this.waterMesh.rotation.x = -Math.PI / 2;
    this.waterMesh.position.y -= 3;
    this.scene!.add(this.waterMesh);
  }

  private update3dTexture(): void {
    if (!this.material || !this.Renderer) return;
    this.textureUpdateQueued = true;
    if (!this.textureUpdateInFlight) void this.flush3dTextureUpdates();
  }

  private async flush3dTextureUpdates(): Promise<void> {
    this.textureUpdateInFlight = true;
    try {
      while (this.textureUpdateQueued) {
        this.textureUpdateQueued = false;
        if (!this.material || !this.Renderer || !this.options.isOn || this.options.sceneOnly) continue;
        if (this.campaignMeshEnabled()) continue;

        if (this.isSatelliteTerrainMode()) {
          if (this.erosionBakeData) {
            const satelliteTexture = await generateSatelliteTexture(this.Renderer, this.erosionBakeData, {
              scale: this.options.scale,
              maxOutput: Math.max(512, Math.min(this.options.resolutionScale, 8192))
            });
            if (satelliteTexture) {
              this.material.map = satelliteTexture;
              this.render();
            }
          }
          // Satellite mode deliberately never falls back to a composited Deck bitmap.
          continue;
        }

        const material = this.material;
        const nextTexture = await this.createMeshTexture();
        // Keep the visible bitmap until the last requested deck.gl frame is ready. Any frame made
        // obsolete while it was rendering is discarded without touching the terrain material.
        if (
          this.material !== material ||
          !this.options.isOn ||
          this.options.sceneOnly ||
          this.textureUpdateQueued ||
          this.campaignMeshEnabled()
        ) {
          nextTexture?.dispose();
          continue;
        }
        if (!nextTexture) {
          this.retryTextureUpdate(material);
          continue;
        }

        const previousTexture = this.texture;
        this.texture = nextTexture;
        // CanvasTexture normally marks itself dirty in its constructor, but this canvas is fed
        // by a separate WebGL renderer. Mark it explicitly so Three uploads the replacement
        // bitmap even when the preceding texture used the same dimensions.
        nextTexture.needsUpdate = true;
        this.material.map = nextTexture;
        this.material.transparent = false;
        this.material.depthWrite = true;
        this.material.needsUpdate = true;
        previousTexture?.dispose();
        this.textureRetryCount = 0;
        this.render();
      }
    } finally {
      this.textureUpdateInFlight = false;
      // A layer toggle may land after the `while` condition observed an empty queue but before
      // the in-flight flag is cleared. Start one more pass so that final request is never lost.
      if (this.textureUpdateQueued) void this.flush3dTextureUpdates();
    }
  }

  private retryTextureUpdate(material: THREE.Material): void {
    if (this.textureRetryTimer !== null || this.textureRetryCount >= 2) return;
    this.textureRetryCount++;
    this.textureRetryTimer = window.setTimeout(() => {
      this.textureRetryTimer = null;
      if (this.material !== material || !this.options.isOn || this.options.sceneOnly) return;
      this.update3dTexture();
    }, 180);
  }

  private async newGlobe(canvas: HTMLCanvasElement): Promise<boolean> {
    this.rendererReady = false;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.TextureLoader().load(
      "https://i0.wp.com/azgaar.files.wordpress.com/2019/10/stars-1.png",
      () => this.render()
    );

    this.Renderer = createMapWebGPURenderer(canvas);
    await this.Renderer.init();
    if (!this.options.isOn) return false;
    this.rendererReady = true;
    this.Renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.Renderer.setSize(canvas.width, canvas.height);

    if (this.material) this.material.dispose();
    this.material = new THREE.MeshBasicMaterial({ transparent: true });
    this.updateGlobeTexure(true);

    this.camera = new THREE.PerspectiveCamera(45, canvas.width / canvas.height, 0.1, 1000).translateZ(5);

    this.controls = new OrbitControls(this.camera, this.Renderer.domElement);
    this.controls.zoomSpeed = 0.25;
    this.controls.minDistance = 1.5;
    this.controls.maxDistance = 10;
    this.controls.autoRotate = Boolean(this.options.rotateGlobe);
    this.controls.autoRotateSpeed = this.options.rotateGlobe;

    this.controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.PAN
    };
    this.controls.screenSpacePanning = true;
    this.controls.minPolarAngle = 0;
    this.controls.maxPolarAngle = Math.PI;

    this.controls.addEventListener("change", () => this.render());

    return true;
  }

  private async updateGlobeTexure(addMesh?: boolean): Promise<void> {
    const world = (worldContext.mapCoordinates.latT || 0) > 179;

    const scale = this.options.resolution;
    const height = 512 * scale;
    const width = 1024 * scale;

    const mapHeight = rn(((worldContext.mapCoordinates.latT || 0) / 180) * height);
    const mapWidth = world ? mapHeight * 2 : rn((worldContext.graphWidth / worldContext.graphHeight) * mapHeight);
    const dy = world ? 0 : ((90 - (worldContext.mapCoordinates.latN || 0)) / 180) * height;
    const dx = world ? 0 : mapWidth / 4;

    const ctx = document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D;
    ctx.canvas.width = width;
    ctx.canvas.height = height;

    if (!world) {
      await new Promise<void>(resolve => {
        const img = new Image();
        img.onload = () => {
          ctx.drawImage(img, 0, 0, width, height);
          resolve();
        };
        img.src = cloudImage;
      });
    }

    const mapUrl = await getMapURL("mesh", { noScaleBar: true, fullMap: true, noVignette: true });
    await new Promise<void>(resolve => {
      const img2 = new Image();
      img2.onload = () => {
        if (!this.Renderer || !this.material) {
          resolve();
          return;
        }
        ctx.drawImage(img2, dx, dy, mapWidth, mapHeight);
        if (this.texture) this.texture.dispose();
        this.texture = new THREE.CanvasTexture(ctx.canvas);
        this.material.map = this.texture;
        if (addMesh) this.addGlobe3dMesh();
        else this.render();
        resolve();
      };
      img2.src = mapUrl;
    });
  }

  private addGlobe3dMesh(): void {
    this.geometry = new THREE.SphereGeometry(1, 64, 64);
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.scene!.add(this.mesh!);
    if (this.controls!.autoRotate) this.animate();
    else this.render();
  }

  private render(): void {
    if (!this.Renderer || !this.rendererReady) return;
    this.updateNightscapeBeam();
    this.Renderer.render(this.scene!, this.camera!);
    this.renderThrottled();
  }

  private updateNightscapeBeam(): void {
    if (
      !this.options.sceneOnly ||
      !this.options.nightscapeBeamEnabled ||
      !this.camera ||
      !this.nightscapeBeamLight ||
      !this.nightscapeBeamTarget
    ) {
      return;
    }

    this.camera.getWorldDirection(this.nightscapeBeamDirection);
    const pose = getNightscapeBeamPose(
      [this.camera.position.x, this.camera.position.y, this.camera.position.z],
      [this.nightscapeBeamDirection.x, this.nightscapeBeamDirection.y, this.nightscapeBeamDirection.z],
      worldContext.graphWidth,
      worldContext.graphHeight,
      this.camera.fov,
      this.camera.aspect,
      this.options.nightscapeBeamReversed
    );
    this.nightscapeBeamLight.position.set(...pose.source);
    this.nightscapeBeamLight.angle = pose.angle;
    this.nightscapeBeamTarget.position.set(...pose.target);
    this.nightscapeBeamTarget.updateMatrixWorld();
  }

  private doWorkOnRender(): void {
    if (!this.options.labels3d) return;
    if (!this.camera) return;

    const cameraPos = this.camera.position;
    const cameraQuat = this.camera.quaternion;
    const prev = this.lastLabelVisibilityCamera;

    const dx = cameraPos.x - prev.x;
    const dy = cameraPos.y - prev.y;
    const dz = cameraPos.z - prev.z;
    const dPosSq = dx * dx + dy * dy + dz * dz;

    const dqx = cameraQuat.x - prev.qx;
    const dqy = cameraQuat.y - prev.qy;
    const dqz = cameraQuat.z - prev.qz;
    const dqw = cameraQuat.w - prev.qw;
    const dQuatSq = dqx * dqx + dqy * dqy + dqz * dqz + dqw * dqw;

    const firstRun = Number.isNaN(prev.x);
    const movedEnough = dPosSq > 4 || dQuatSq > 0.00001;
    if (!firstRun && !movedEnough) return;

    prev.x = cameraPos.x;
    prev.y = cameraPos.y;
    prev.z = cameraPos.z;
    prev.qx = cameraQuat.x;
    prev.qy = cameraQuat.y;
    prev.qz = cameraQuat.z;
    prev.qw = cameraQuat.w;

    // Distance band: hide labels that are camera-stuck (too close) or unreadably small (too far).
    // Use a wide max so the default orbit (≈640 units from origin) still keeps state labels visible.
    for (let i = 0; i < this.labels.length; i++) {
      const label = this.labels[i];
      const distSq = label.position.distanceToSquared(cameraPos);
      const maxDist = Math.max(2500, 200 * label.size);
      const minDist = Math.max(8, label.size * 3);
      label.visible = distSq < maxDist * maxDist && distSq > minDist * minDist;
    }
  }

  private animate(): void {
    this.animationFrame = requestAnimationFrame(() => this.animate());
    if (this.controls?.update) this.controls.update();
  }

  private startWaterAnimation(): void {
    if (this.waterAnimationFrame) return;
    const tick = (time: number) => {
      this.waterAnimationFrame = requestAnimationFrame(tick);
      this.waterTime.value = time / 1000;
      this.render();
    };
    this.waterAnimationFrame = requestAnimationFrame(tick);
  }

  private stopWaterAnimation(): void {
    if (this.waterAnimationFrame) cancelAnimationFrame(this.waterAnimationFrame);
    this.waterAnimationFrame = null;
  }

  // onBeforeCompile-style GLSL patching (the classic-pipeline approach this replaced) has no
  // equivalent in the WebGPURenderer node-material pipeline, so this builds an equivalent
  // colorNode graph instead. materialColor / materialReference("map", "texture") are the TSL
  // accessors for "material.color * material.map" and "material.map" respectively — both resolve
  // `mat.map` dynamically on every frame, so later `mat.map = newTexture` reassignments (see
  // flush3dTextureUpdates) are picked up automatically without rebuilding this colorNode.
  private applyWaterAnimation(mat: MeshLambertNodeMaterial, flowTexture: THREE.Texture): void {
    const fmgWaterHash = Fn(([p]: [TslNode]) => {
      const p3 = fract(vec3(p.x, p.y, p.x).mul(0.1031)).toVar();
      p3.addAssign(dot(p3, p3.yzx.add(33.33)));
      return fract(p3.x.add(p3.y).mul(p3.z));
    });

    const fmgWaterNoise = Fn(([pIn]: [TslNode]) => {
      const p = vec2(pIn).toVar();
      const i = floor(p).toVar();
      const f = fract(p).toVar();
      const u = f
        .mul(f)
        .mul(float(3.0).sub(f.mul(2.0)))
        .toVar();
      const a = fmgWaterHash(i);
      const b = fmgWaterHash(i.add(vec2(1.0, 0.0)));
      const c = fmgWaterHash(i.add(vec2(0.0, 1.0)));
      const d = fmgWaterHash(i.add(vec2(1.0, 1.0)));
      return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
    });

    const mapAlpha = (materialReference("map", "texture", mat) as TslNode).a;
    const uFlowTex = texture(flowTexture);
    const uTime = this.waterTime;

    mat.colorNode = Fn(() => {
      const vMapUv = uv().toVar();
      const diffuseA = mapAlpha.toVar();
      const color = materialColor.toVar();

      const waterMask = float(1.0)
        .sub(smoothstep(0.3, 0.38, diffuseA))
        .toVar();
      If(waterMask.greaterThan(0.001), () => {
        const wp = vMapUv.mul(vec2(140.0, 100.0));
        const n1 = fmgWaterNoise(wp.add(vec2(uTime.mul(0.6), uTime.mul(0.25)))).toVar();
        const n2 = fmgWaterNoise(wp.mul(2.3).sub(vec2(uTime.mul(0.45), uTime.mul(-0.7))));
        const waves = n1.mul(0.65).add(n2.mul(0.35));
        const crest = pow(waves, 4.0);
        const swell = sin(dot(vMapUv, vec2(36.0, 28.0)).add(uTime.mul(0.6))).mul(0.025);
        color.mulAssign(float(1.0).add(waterMask.mul(waves.sub(0.5).mul(0.12).add(swell))));
        color.addAssign(vec3(0.04, 0.09, 0.09).mul(waterMask).mul(crest));
        const shoreGlow = smoothstep(0.02, 0.3, diffuseA).mul(waterMask);
        const surf = shoreGlow.mul(
          float(0.5).add(
            float(0.5).mul(
              sin(
                uTime
                  .mul(1.5)
                  .add(n1.sub(0.5).mul(9.0))
                  .add(dot(vMapUv, vec2(420.0, 380.0)))
              )
            )
          )
        );
        color.addAssign(vec3(0.9, 1.0, 1.0).mul(surf).mul(0.08));
      });

      const lakeBand = smoothstep(0.64, 0.69, diffuseA)
        .mul(float(1.0).sub(smoothstep(0.71, 0.78, diffuseA)))
        .toVar();
      If(lakeBand.greaterThan(0.001), () => {
        const lp = vMapUv.mul(vec2(160.0, 115.0));
        const l1 = fmgWaterNoise(lp.add(vec2(uTime.mul(0.18), uTime.mul(0.12))));
        const l2 = fmgWaterNoise(lp.mul(2.1).sub(vec2(uTime.mul(0.14), uTime.mul(-0.21))));
        color.mulAssign(float(1.0).add(lakeBand.mul(l1.mul(0.6).add(l2.mul(0.4)).sub(0.5)).mul(0.05)));
      });

      const riverBand = smoothstep(0.36, 0.42, diffuseA)
        .mul(float(1.0).sub(smoothstep(0.5, 0.58, diffuseA)))
        .toVar();
      If(riverBand.greaterThan(0.001), () => {
        const flow = uFlowTex.sample(vMapUv).toVar();
        If(flow.b.greaterThan(0.1), () => {
          const steep = clamp(flow.b.mul(1.186).sub(0.186), 0.0, 1.0).toVar();
          const flowPhase = atan(flow.r.sub(0.5), flow.g.sub(0.5)).toVar();
          const speedMul = float(1.0).add(steep.mul(2.0)).toVar();
          const texNoise = fmgWaterNoise(vMapUv.mul(vec2(380.0, 280.0))).toVar();
          const fineNoise = fmgWaterNoise(vMapUv.mul(vec2(880.0, 640.0)));
          const flowWave = sin(flowPhase.sub(uTime.mul(2.2).mul(speedMul)).add(texNoise.mul(2.5)))
            .mul(0.6)
            .add(sin(flowPhase.mul(2.0).sub(uTime.mul(3.4).mul(speedMul)).add(1.7).add(texNoise.mul(3.5))).mul(0.4));
          color.mulAssign(
            float(1.0).add(
              riverBand
                .mul(flowWave)
                .mul(float(0.5).add(texNoise))
                .mul(mix(0.05, 0.11, steep))
            )
          );

          const fineRipple = sin(flowPhase.mul(30.0).sub(uTime.mul(24.0).mul(speedMul)).add(fineNoise.mul(4.0)));
          const aeration = pow(steep, 3.0)
            .mul(smoothstep(0.2, 0.8, fineRipple))
            .mul(fineNoise);
          color.assign(mix(color, vec3(1.0), riverBand.mul(aeration).mul(0.85)));
        });
      });

      // the original GLSL patch always forced diffuseColor.a = 1.0 here (the map alpha channel is
      // only ever used above as an internal water/lake/river band classifier, never as output
      // transparency); colorNode returning a vec3 keeps that behavior — NodeMaterial promotes it to
      // vec4 with alpha 1 automatically.
      return color;
    })();
  }

  private campaignMeshEnabled(): boolean {
    return this.viewType === "viewMesh" && this.campaignFocus !== null && this.options.isGlobe !== true;
  }

  private restoreMeshCameraLimits(): void {
    if (!this.camera || !this.controls || this.options.isGlobe) return;
    this.controls.minDistance = 50;
    this.controls.maxDistance = 1000;
    this.camera.near = 0.1;
    this.camera.far = 2000;
    this.camera.updateProjectionMatrix();
    this.controls.update();
  }

  private applyCampaignCamera(frame: {
    target: [number, number, number];
    position: [number, number, number];
    minDistance: number;
    maxDistance: number;
  }): void {
    if (!this.camera || !this.controls || !this.campaignCameraDirty) return;
    this.campaignCameraDirty = false;
    this.controls.target.set(frame.target[0], frame.target[1], frame.target[2]);
    this.camera.position.set(frame.position[0], frame.position[1], frame.position[2]);
    this.controls.minDistance = frame.minDistance;
    this.controls.maxDistance = frame.maxDistance;
    this.camera.near = 0.1;
    this.camera.far = Math.max(2000, frame.maxDistance * 4);
    this.camera.updateProjectionMatrix();
    this.controls.update();
  }

  private disposeCampaignGroup(): void {
    const group = this.campaignGroup;
    if (!group) return;
    group.traverse(object => {
      const drawable = object as THREE.Mesh;
      if (!drawable.geometry) return;
      if (drawable.geometry !== this.campaignSphere && drawable.geometry !== this.campaignDiamond)
        drawable.geometry.dispose();
      const material = drawable.material;
      if (Array.isArray(material)) for (const entry of material) entry.dispose();
      else material?.dispose();
    });
    this.scene?.remove(group);
    this.campaignGroup = undefined;
  }

  private async bakeTerrainErosion(
    useSatellite: boolean,
    requestId: number
  ): Promise<{ current: boolean; bakeResult: ErosionBake.ErosionBakeResult | null }> {
    let bakeResult: ErosionBake.ErosionBakeResult | null = null;
    if ((this.options.erosion || useSatellite) && !this.options.isGlobe) {
      // The old mapping silently amplified the selected mesh detail (1024 -> 2048 bake,
      // 2048 -> 4096 bake). The bake has a synchronous CPU post-process, so that amplification
      // can monopolize the UI thread after entering viewMesh from the hybrid renderer.
      const baseBakeResolution = Math.max(512, Math.min(this.options.erosionDetail, 2048));
      const satelliteBakeResolution =
        this.options.resolutionScale >= 8192 ? 8192 : this.options.resolutionScale >= 4096 ? 2048 : 1024;
      const desiredBakeResolution = useSatellite
        ? Math.max(baseBakeResolution, satelliteBakeResolution)
        : baseBakeResolution;
      // WebGPURenderer exposes no public max-texture-size query (WebGLRenderer's
      // `capabilities.maxTextureSize` has no equivalent); 8192 is safely below the texture
      // dimension limit on both the WebGPU and WebGL2-fallback backends.
      const maxBakeResolution = 8192;

      bakeResult = await ErosionBake.bake(this.Renderer!, {
        strength: this.options.erosion ? this.options.erosionStrength : 0,
        riverDepth: this.options.erosion ? this.options.erosionRiverDepth : 0,
        octaves: this.options.erosion ? this.options.erosionOctaves : 1,
        bakeResolution: Math.min(desiredBakeResolution, maxBakeResolution)
      });
      if (!this.isMeshBuildCurrent(requestId)) return { current: false, bakeResult: null };
      if (!bakeResult && this.options.erosion) {
        console.warn("3D erosion bake failed, falling back to standard mesh");
        tip(i18n.t("messages.threeD.erosionUnsupported"), false, "warn", 4000);
        this.options.erosion = false;
        document.dispatchEvent(new CustomEvent("fmg:sync-erosion-ui"));
      }
    }

    this.erosionBakeActive = Boolean(bakeResult) && Boolean(this.options.erosion);
    this.erosionBakeData = bakeResult;
    if (!useSatellite) {
      disposeSatelliteTexture();
      disposeRiverFlowTexture();
    }
    return { current: true, bakeResult };
  }

  /** Window mesh, cell borders, and the rivers, routes, regiments, and burgs inside it. No deck.gl capture. */
  private async createCampaignMesh(requestId: number): Promise<void> {
    if (!this.scene || !this.campaignFocus) return;
    const sceneOnly = this.options.sceneOnly;
    const useSatellite = Boolean(
      this.options.satellite && !this.options.isGlobe && !this.options.wireframe && !sceneOnly
    );

    const { current, bakeResult } = await this.bakeTerrainErosion(useSatellite, requestId);
    if (!current || !this.campaignMeshEnabled() || !this.campaignFocus) return;

    let satelliteTexture: THREE.Texture | null = null;
    if (useSatellite && bakeResult) {
      satelliteTexture = await generateSatelliteTexture(this.Renderer!, bakeResult, {
        scale: this.options.scale,
        maxOutput: Math.max(512, Math.min(this.options.resolutionScale, 8192))
      });
      if (!this.isMeshBuildCurrent(requestId) || !this.campaignMeshEnabled() || !this.campaignFocus) return;
      if (!satelliteTexture) {
        console.warn("Satellite terrain texture generation failed; rendering the campaign mesh with vertex colors");
      }
    }

    this.disposeCampaignGroup();
    this.deleteLabels();
    this.cancelTerrainOverlayBuild();
    this.deleteFloatingRoutes();
    this.removeTerrainMesh();
    this.mesh = undefined;
    if (this.texture) this.texture.dispose();
    this.texture = undefined;
    if (this.material) this.material.dispose();
    this.material = undefined;
    if (this.geometry) this.geometry.dispose();
    this.geometry = undefined;
    if (this.waterMesh) this.waterMesh.visible = false;

    // Real-DEM terrain tiles use their own vertex-colored heights; yield to the window mesh
    // when the user explicitly requests eroded terrain or the satellite texture.
    const disableTiles = this.erosionBakeActive || Boolean(satelliteTexture);
    if (disableTiles) this.disposeTerrainTiles();

    const source = this.campaignBuildInput(this.campaignFocus, Boolean(satelliteTexture));
    const built = buildCampaignMesh(source);
    const spacing = source.packSpacingPx > 0 ? source.packSpacingPx : 1;

    if (satelliteTexture) {
      const mat = new MeshLambertNodeMaterial();
      mat.map = satelliteTexture;
      this.applyWaterAnimation(mat, generateRiverFlowTexture());
      this.material = mat;
    } else {
      this.material = new THREE.MeshBasicMaterial({
        vertexColors: true,
        wireframe: Boolean(this.options.wireframe)
      });
    }
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute("position", new THREE.BufferAttribute(built.ground.positions, 3));
    if (!satelliteTexture) {
      this.geometry.setAttribute("color", new THREE.BufferAttribute(built.ground.colors, 3));
    }
    this.geometry.setAttribute("uv", new THREE.BufferAttribute(built.ground.uvs, 2));
    this.geometry.setIndex(new THREE.BufferAttribute(built.ground.indices, 1));
    this.geometry.computeVertexNormals();
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = "campaign-ground";
    if (satelliteTexture) {
      this.mesh.castShadow = true;
      this.mesh.receiveShadow = true;
    }
    this.mesh.visible = !sceneOnly;
    this.scene.add(this.mesh);
    this.mesh.updateMatrixWorld();
    if (satelliteTexture) this.startWaterAnimation();

    const group = new THREE.Group();
    group.name = "campaign-window";
    this.scene.add(group);
    this.campaignGroup = group;
    const { sphere, diamond } = this.campaignMarkerGeometries();
    const radius = Math.max(spacing * 0.12, 0.35);

    for (const line of built.polylines) this.addCampaignLine(group, line);
    for (const marker of built.markers) {
      this.addCampaignMarker(group, marker, marker.kind === "regiment" ? diamond : sphere, radius);
      if (marker.kind === "burg" && marker.name) this.addCampaignBurgLabel(marker, spacing);
    }

    this.applyCampaignCamera(built.camera);
    if (!disableTiles && this.syncTerrainTiles()) this.mesh.visible = false;
    this.scaleCampaignMarkers();
    this.markCampaignCanvas(true, built.ground.vertexCount);
    this.render();
  }

  /**
   * Creates or drops the tile layer for the current tuning; true while it replaces the ground.
   * The window ground stays visible until the tile index has loaded (or if it never does).
   */
  private syncTerrainTiles(): boolean {
    const regionId = worldContext.options?.earthRegion?.id;
    const tileDir = regionId ? getEarthRegion(regionId)?.localTerrain?.tileDir : undefined;
    const regionPalette = regionId ? getEarthRegion(regionId)?.localTerrain?.palette : undefined;
    const enabled = getLocalTerrainTuning().tiles.enabled && getLocalTerrainTuning().source === "dem" && tileDir;
    if (!enabled || !this.scene) {
      this.disposeTerrainTiles();
      return false;
    }
    // Another region's pyramid: start over.
    if (this.terrainTiles && this.terrainTiles.directory !== tileDir) this.disposeTerrainTiles();
    if (!this.terrainTiles) {
      const layer = new TerrainTileLayer(
        () => {
          this.render();
          this.refreshCampaignLinesOnTileData();
        },
        tileDir,
        regionPalette === "alpine" ? ALPINE_TILE_PALETTE : JAPAN_TILE_PALETTE
      );
      this.terrainTiles = layer;
      void layer.ready.then(ok => {
        if (ok && this.terrainTiles === layer) {
          if (this.mesh?.name === "campaign-ground") this.mesh.visible = false;
          this.updateTerrainTiles();
          this.render();
        }
      });
    }
    if (this.terrainTiles.group.parent !== this.scene) this.scene.add(this.terrainTiles.group);
    this.updateTerrainTiles();
    return this.terrainTiles.isLoaded();
  }

  /**
   * Lines and markers take their heights from the tiles loaded when the window was built. Once
   * loading settles with newer heights, rebuild them (no ground: the tiles draw it).
   */
  private refreshCampaignLinesOnTileData(): void {
    const layer = this.terrainTiles;
    if (!layer || !this.campaignFocus || layer.getStats().pendingBuilds > 0) return;
    if (layer.dataVersion === this.campaignTileDataVersion) return;
    clearTimeout(this.campaignTileRefreshTimer);
    this.campaignTileRefreshTimer = setTimeout(() => {
      if (this.terrainTiles === layer && layer.dataVersion !== this.campaignTileDataVersion && this.campaignFocus)
        this.redraw({ refreshTerrainTexture: false });
    }, 400);
  }

  /** `tiles.fieldSource: "tiles"` reads the field heights from the loaded tile layer. */
  private fieldSampler(
    base: LocalTerrainSampler,
    tuning: ReturnType<typeof getLocalTerrainTuning>
  ): LocalTerrainSampler {
    const layer = this.terrainTiles;
    if (tuning.tiles.fieldSource !== "tiles" || !tuning.tiles.enabled || !layer?.isLoaded()) return base;
    const cached = this.tileFieldSampler;
    if (cached?.layer === layer && cached.base === base) return cached.sampler;
    const sampler = createTileTerrainSampler(layer, base, worldContext.graphWidth, worldContext.graphHeight);
    this.tileFieldSampler = { layer, base, sampler };
    return sampler;
  }

  private updateTerrainTiles(): void {
    const layer = this.terrainTiles;
    if (!layer || !this.camera || !(this.camera instanceof THREE.PerspectiveCamera)) return;
    const tuning = getLocalTerrainTuning();
    const kmPerPx = kmPerMapPixel(worldContext.distanceScale, mapSetting("distanceUnit") || "km");
    const exaggeration = tuning.exaggeration ?? heightScaleExaggeration(this.options.scale);
    const canvas = this.Renderer?.domElement;
    layer.update(this.camera, canvas instanceof HTMLCanvasElement ? canvas.clientHeight || canvas.height : 800, {
      graphWidth: worldContext.graphWidth,
      graphHeight: worldContext.graphHeight,
      worldYPerMeter: localMetersToWorldY(1, kmPerPx, exaggeration),
      exaggeration,
      maxScreenErrorPx: tuning.tiles.maxScreenErrorPx,
      maxTiles: tuning.tiles.maxTiles,
      maxZoom: tuning.tiles.maxZoom,
      wireframe: Boolean(this.options.wireframe),
      focus: this.campaignFocus,
      farKm: tuning.tiles.farKm,
      farZoom: tuning.tiles.farZoom,
      prefectures: tuning.tiles.prefectures,
      mapColor: tuning.tiles.mapColors === "states" ? this.tileStateColors() : null
    });
  }

  /** State colours on a coarse map-pixel grid for the tile overlay (`tiles.mapColors`). */
  private tileStateColors(): { key: string; at: (x: number, y: number) => readonly [number, number, number] | null } {
    const { pack, graphWidth, graphHeight } = worldContext;
    const states = pack.states ?? [];
    const key = `states|${graphWidth}|${graphHeight}|${pack.cells.i.length}|${states.map(s => s?.color ?? "").join(",")}`;
    if (this.tileStateColorCache?.key === key) return this.tileStateColorCache;
    const step = 2;
    const width = Math.ceil(graphWidth / step);
    const height = Math.ceil(graphHeight / step);
    const grid = new Uint16Array(width * height);
    for (let j = 0; j < height; j++)
      for (let i = 0; i < width; i++) grid[j * width + i] = pack.cells.state[findCell(i * step, j * step)] ?? 0;
    const palette = states.map(state => {
      if (!state?.i || state.removed || !state.color?.startsWith("#")) return null;
      const color = new THREE.Color(state.color);
      return [color.r, color.g, color.b] as const;
    });
    const cache = {
      key,
      at: (x: number, y: number) => {
        const i = Math.min(width - 1, Math.max(0, Math.round(x / step)));
        const j = Math.min(height - 1, Math.max(0, Math.round(y / step)));
        return palette[grid[j * width + i]] ?? null;
      }
    };
    this.tileStateColorCache = cache;
    return cache;
  }

  private disposeTerrainTiles(): void {
    clearTimeout(this.campaignTileRefreshTimer);
    this.terrainTiles?.dispose();
    this.terrainTiles = undefined;
  }

  private markCampaignCanvas(active: boolean, vertexCount = 0): void {
    const canvas = this.Renderer?.domElement;
    if (!(canvas instanceof HTMLCanvasElement)) return;
    if (active) {
      canvas.dataset.campaign = "window";
      canvas.dataset.campaignVertices = String(vertexCount);
      return;
    }
    delete canvas.dataset.campaign;
    delete canvas.dataset.campaignVertices;
  }

  private campaignMarkerGeometries(): { sphere: THREE.SphereGeometry; diamond: THREE.OctahedronGeometry } {
    this.campaignSphere ??= new THREE.SphereGeometry(1, 10, 8);
    this.campaignDiamond ??= new THREE.OctahedronGeometry(1, 0);
    return { sphere: this.campaignSphere, diamond: this.campaignDiamond };
  }

  private addCampaignLine(group: THREE.Group, line: CampaignPolyline): void {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(line.positions, 3));
    const material = new THREE.LineBasicMaterial({
      color: new THREE.Color(line.color[0], line.color[1], line.color[2]),
      depthWrite: false
    });
    const segments = new THREE.LineSegments(geometry, material);
    segments.renderOrder = line.kind === "focus" ? 2 : 1;
    group.add(segments);
  }

  private addCampaignMarker(
    group: THREE.Group,
    marker: CampaignMarker,
    geometry: THREE.BufferGeometry,
    radius: number
  ): void {
    const material = new THREE.MeshBasicMaterial({
      color: new THREE.Color(marker.color[0], marker.color[1], marker.color[2])
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.scale.setScalar(radius);
    mesh.userData.baseRadius = radius;
    mesh.position.set(marker.position[0], marker.position[1], marker.position[2]);
    mesh.renderOrder = 2;
    group.add(mesh);
  }

  private addCampaignBurgLabel(marker: CampaignMarker, spacing: number): void {
    if (!this.scene || !marker.name) return;
    const sprite = this.createTextLabel({
      text: marker.name,
      font: "Almendra SC",
      size: 14,
      color: "#24180f",
      quality: 8
    }) as LabelSprite;
    const width = Math.max(spacing * 0.9, 1.5);
    const aspect = sprite.scale.y / Math.max(sprite.scale.x, 1e-6);
    sprite.scale.set(width, width * aspect, 1);
    sprite.center.set(0.5, 0);
    sprite.position.set(marker.position[0], marker.position[1], marker.position[2]);
    sprite.renderOrder = 3;
    sprite.size = width;
    sprite.userData.baseWidth = width;
    sprite.userData.aspect = aspect;
    this.labels.push(sprite);
    this.scene.add(sprite);
  }

  /**
   * Height source for the campaign window. A georeferenced Earth map reads the real DEM once the
   * raster has loaded and matched the stored heights; until then, and everywhere else, the cell
   * bilinear. See docs/plan/japan-local-war-terrain.md.
   */
  private campaignTerrainInput(
    kmPerPx: number,
    focus: CampaignFocus,
    burgs: CampaignBuildInput["burgs"],
    rivers: CampaignBuildInput["rivers"],
    gridSpacingPx: number,
    useSatellite: boolean
  ): Pick<
    CampaignBuildInput,
    | "heightAt"
    | "sampleStepKm"
    | "hillshade"
    | "footDays"
    | "maxSamplesPerSide"
    | "rings"
    | "waterAt"
    | "displayPoint"
    | "rivers"
    | "liftScale"
    | "drapeStepPx"
    | "skipGround"
  > {
    const tuning = getLocalTerrainTuning();
    const geo = worldContext.options?.earthRegion;
    this.localTerrainStats = null;
    this.valleyStats = null;
    const bilinear = () => this.cellValleyInput(kmPerPx, focus, rivers, gridSpacingPx, tuning, useSatellite);
    if (!geo || tuning.source === "cells" || this.erosionBakeActive) return bilinear();
    // Field from tiles: the base is the region raster only, so japan-local/ is not read at all.
    // Decided by the tuning alone, so the prefecture manifests are never fetched in this mode.
    const fromTiles = tuning.source === "dem" && tuning.tiles.enabled && tuning.tiles.fieldSource === "tiles";
    const baseSampler = this.localTerrainSamplerFor(geo, !fromTiles);
    if (!baseSampler) return bilinear();
    const sampler = this.fieldSampler(baseSampler, tuning);
    // `japanBin` reads only the region raster; `dem` asks for the level matching the local ground step.
    const dem = tuning.source === "dem";
    const outerStepKm = tuning.stepKm ?? 2;
    const contact = dem && this.campaignContact;
    const exaggeration = tuning.exaggeration ?? heightScaleExaggeration(this.options.scale);
    const bounds = campaignWindow({
      centerX: focus.x,
      centerY: focus.y,
      graphWidth: worldContext.graphWidth,
      graphHeight: worldContext.graphHeight,
      kmPerPx,
      spacingPx: 0,
      footDays: tuning.footDays
    });
    // Levels load per window: draw with what is loaded, then redraw once this window's levels arrive.
    if (dem && sampler.pendingLevels(bounds) > 0) {
      const key = `${focus.x}|${focus.y}|${tuning.footDays}`;
      if (this.localTerrainLevelsKey !== key) {
        this.localTerrainLevelsKey = key;
        void sampler.ensureLevels(bounds).then(loaded => {
          if (loaded && this.campaignFocus && this.options.isOn && this.viewType === "viewMesh")
            this.redraw({ refreshTerrainTexture: false });
        });
      }
    }
    // Rings finer than the finest installed level only add vertices (1 km / 500 m are distributed).
    const finestKm = sampler.levelSteps.length ? Math.min(...sampler.levelSteps) / 1000 : outerStepKm;
    const clampRings = (rings: { halfKm: number; stepKm: number }[]) =>
      rings.map(ring => ({ halfKm: ring.halfKm, stepKm: Math.max(ring.stepKm, finestKm) }));
    // Real rivers replace the FMG rivers in the window when they are baked.
    const realRivers =
      tuning.riverSource === "real" && sampler.realRivers.length
        ? sampler.realRivers.filter(river =>
            river.points.some(([x, y]) => x >= bounds.minX && x <= bounds.maxX && y >= bounds.minY && y <= bounds.maxY)
          )
        : null;
    // Valleys follow the FMG rivers where they are (docs/plan/fmg-cell-valleys.md): no snapping,
    // no narrow carve. Baked real rivers already lie in their valleys.
    const valleys = dem && tuning.valley.enabled && !realRivers;
    const field = dem
      ? createLocalTerrainField(sampler, {
          kmPerPx,
          bounds,
          burgs,
          rivers: realRivers ?? rivers,
          cellWaterAt: (x, y) => (worldContext.pack.cells.h[findCell(x, y)] ?? 20) < 20,
          burgPadKm: tuning.burgPadKm,
          riverCorridorM: tuning.riverCorridorM,
          riverMaxCarveM: valleys ? 0 : tuning.riverMaxCarveM,
          riverSnapKm: realRivers || valleys ? 0 : tuning.riverSnapKm
        })
      : null;
    if (field) this.localTerrainStats = field.stats;
    this.localTerrainField = field;
    // With terrain tiles drawing the ground, lines and markers sit on the tiles' own heights.
    const tiles = dem && this.terrainTiles?.isLoaded() ? this.terrainTiles : undefined;
    if (tiles) this.campaignTileDataVersion = tiles.dataVersion;
    const { graphWidth, graphHeight } = worldContext;
    const demMeters = (x: number, y: number, stepKm?: number) =>
      field
        ? field.metersAt(x, y, (stepKm ?? outerStepKm) * 1000)
        : sampler.metersAt(x, y, dem ? (stepKm ?? outerStepKm) * 1000 : undefined);
    const valleyField = valleys
      ? this.buildValleyField(
          kmPerPx,
          bounds,
          rivers,
          (x, y) => demMeters(x, y, 0.25),
          tuning.valley,
          this.valleyTables().probeKm
        )
      : null;
    // The tiles carve their own heights (every level of detail) with the same valleys.
    this.terrainTiles?.setHeightModifier(
      valleyField
        ? {
            key: `${focus.x}|${focus.y}|${tuning.footDays}|${JSON.stringify(tuning.valley)}|${kmPerPx}`,
            bounds: valleyField.boundsPx,
            at: (x, y, m) => Math.max(0.5, valleyField.carvePx(x, y, m))
          }
        : null
    );
    const fieldMeters = valleyField
      ? (x: number, y: number, stepKm?: number) => {
          const m = demMeters(x, y, stepKm);
          return m > 0.5 ? Math.max(0.5, valleyField.carvePx(x, y, m)) : m;
        }
      : demMeters;
    const meters = tiles
      ? (x: number, y: number, stepKm?: number) =>
          tiles.metersAt(x, y, graphWidth, graphHeight) ?? fieldMeters(x, y, stepKm)
      : fieldMeters;
    return {
      skipGround: Boolean(tiles),
      heightAt: (x, y, stepKm) => localMetersToWorldY(meters(x, y, stepKm), kmPerPx, exaggeration),
      sampleStepKm: outerStepKm,
      rings: clampRings(contact ? tuning.contact.rings : tuning.rings),
      maxSamplesPerSide: tuning.maxSamplesPerSide,
      hillshade: useSatellite ? false : tuning.hillshade,
      footDays: tuning.footDays,
      rivers: field?.rivers ?? realRivers ?? rivers,
      // CAMPAIGN_LINE_LIFT (0.75) becomes 15 m above the DEM; lines bend every 250 m with the ground.
      liftScale: localMetersToWorldY(15, kmPerPx, exaggeration) / CAMPAIGN_LINE_LIFT,
      drapeStepPx: kmPerPx > 0 ? 0.25 / kmPerPx : undefined,
      waterAt: field && tuning.demCoast ? field.waterAt : undefined,
      displayPoint: field && tuning.demCoast ? field.displayPoint : undefined
    };
  }

  /**
   * Cell-bilinear ground with valleys carved along the FMG rivers in the window
   * (docs/plan/fmg-cell-valleys.md). The mesh height is linear in meters, so the valley is cut
   * in meters and scaled back.
   */
  private cellValleyInput(
    kmPerPx: number,
    focus: CampaignFocus,
    rivers: CampaignBuildInput["rivers"],
    gridSpacingPx: number,
    tuning: ReturnType<typeof getLocalTerrainTuning>,
    useSatellite: boolean
  ): Pick<
    CampaignBuildInput,
    "heightAt" | "rivers" | "sampleStepKm" | "rings" | "maxSamplesPerSide" | "hillshade" | "drapeStepPx"
  > {
    if (this.erosionBakeActive) {
      const bakeStepPx =
        Math.max(worldContext.graphWidth, worldContext.graphHeight) / Math.max(1, this.options.erosionDetail);
      return {
        heightAt: (x: number, y: number) => this.sampleTerrainHeight(x, y),
        rivers,
        sampleStepKm: kmPerPx > 0 ? bakeStepPx * kmPerPx : undefined,
        maxSamplesPerSide: Math.max(CAMPAIGN_MAX_SAMPLES_PER_SIDE, Math.min(this.options.erosionDetail, 512)),
        hillshade: !useSatellite,
        drapeStepPx: Math.max(bakeStepPx, 0.25)
      };
    }
    const flat = { heightAt: (x: number, y: number) => this.sampleTerrainHeight(x, y), rivers };
    const valley = tuning.valley;
    if (!valley.enabled || !(kmPerPx > 0)) return flat;
    const exponent = normalizeHeightExponent(mapSetting("heightExponent"));
    const worldPerMeter = this.options.scale / 82 ** exponent;
    if (!(worldPerMeter > 0)) return flat;
    const bounds = campaignWindow({
      centerX: focus.x,
      centerY: focus.y,
      graphWidth: worldContext.graphWidth,
      graphHeight: worldContext.graphHeight,
      kmPerPx,
      spacingPx: 0,
      footDays: tuning.footDays
    });
    const groundM = (x: number, y: number) => this.sampleTerrainHeight(x, y) / worldPerMeter;
    const field = this.buildValleyField(kmPerPx, bounds, rivers, groundM, valley, gridSpacingPx * kmPerPx);
    return {
      heightAt: (x, y) => field.metersPx(x, y) * worldPerMeter,
      rivers,
      // A valley is a few km wide: sample the window like the DEM ground, and shade it so it reads.
      // Twice the DEM step: the cell ground has no detail of its own between valleys.
      sampleStepKm: (tuning.stepKm ?? 1) * 2,
      rings: tuning.rings.map(ring => ({ halfKm: ring.halfKm, stepKm: Math.max(0.5, ring.stepKm * 2) })),
      maxSamplesPerSide: tuning.maxSamplesPerSide,
      hillshade: useSatellite ? false : tuning.hillshade,
      // Lines bend with the valley walls instead of cutting under them.
      drapeStepPx: 0.25 / kmPerPx
    };
  }

  /**
   * Valleys along the rivers near the window, in map pixels. `groundM` is the uncarved ground
   * (meters at a map pixel); `defaultProbeKm` is used when `probeKm` is 0.
   */
  /** Measured valley sizes for the map's region (Alpine troughs on `alps`, Japanese valleys otherwise). */
  private valleyTables(): ValleyProfileTables {
    const id = worldContext.options?.earthRegion?.id;
    return (id && getEarthRegion(id)?.localTerrain?.valleyProfile) === "alpine"
      ? ALPINE_VALLEY_TABLES
      : JAPAN_VALLEY_TABLES;
  }

  private buildValleyField(
    kmPerPx: number,
    bounds: { minX: number; minY: number; maxX: number; maxY: number },
    rivers: CampaignBuildInput["rivers"],
    groundM: (x: number, y: number) => number,
    valley: ReturnType<typeof getLocalTerrainTuning>["valley"],
    defaultProbeKm: number
  ): {
    metersPx(x: number, y: number): number;
    carvePx(x: number, y: number, meters: number): number;
    boundsPx: { minX: number; minY: number; maxX: number; maxY: number };
  } {
    const started = performance.now();
    const mPerPx = kmPerPx * 1000;
    const probeM = (valley.probeKm > 0 ? valley.probeKm : defaultProbeKm) * 1000 || 0;
    const marginPx = (probeM + 6000) / mPerPx;
    const near = (x: number, y: number) =>
      x >= bounds.minX - marginPx &&
      x <= bounds.maxX + marginPx &&
      y >= bounds.minY - marginPx &&
      y <= bounds.maxY + marginPx;
    const groundAtM = (x: number, y: number) => groundM(x / mPerPx, y / mPerPx);
    const paths = rivers
      .filter(river => river.points.some(([x, y]) => near(x, y)))
      .map(river => ({
        points: river.points.map(([x, y]) => [x * mPerPx, y * mPerPx]),
        widths: river.widths?.map(w => w * mPerPx)
      }));
    const field = createValleyField(
      sampleValleyRivers(paths, groundAtM, { stepM: 250, probeM }),
      groundAtM,
      valley,
      this.valleyTables()
    );
    let maxDepth = 0;
    let gorges = 0;
    let deep = 0;
    let points = 0;
    for (const floors of field.floors) points += floors.length;
    for (const dims of field.dimensions)
      for (const d of dims) {
        maxDepth = Math.max(maxDepth, d.depthM);
        if (d.gorge) gorges++;
        if (d.depthM >= 300) deep++;
      }
    this.valleyStats = {
      rivers: paths.length,
      points,
      gorgePoints: gorges,
      deepPoints: deep,
      maxDepthM: maxDepth,
      maxReachM: field.maxReachM,
      buildMs: performance.now() - started
    };
    const r = field.reach;
    return {
      metersPx: (x, y) => field.valleyMetersAt(x * mPerPx, y * mPerPx),
      carvePx: (x, y, meters) => field.carve(x * mPerPx, y * mPerPx, meters),
      boundsPx: Number.isFinite(r.minX)
        ? { minX: r.minX / mPerPx, minY: r.minY / mPerPx, maxX: r.maxX / mPerPx, maxY: r.maxY / mPerPx }
        : { minX: 0, minY: 0, maxX: -1, maxY: -1 }
    };
  }

  /**
   * Contact mode follows the camera: closer than `enterKm` to the target rebuilds the window
   * with the 100 m ring, farther than `leaveKm` drops it. Debounced so a zoom gesture rebuilds once.
   */
  private updateCampaignContact(): void {
    if (!this.campaignFocus || !this.camera || !this.controls || this.viewType !== "viewMesh") return;
    const tuning = getLocalTerrainTuning();
    if (tuning.source !== "dem" || !worldContext.options?.earthRegion) return;
    // Tiles refine with the camera; rebuilding the window for contact would only redo the lines.
    if (this.terrainTiles?.isLoaded()) return;
    const kmPerPx = kmPerMapPixel(worldContext.distanceScale, mapSetting("distanceUnit") || "km");
    const distanceKm = this.camera.position.distanceTo(this.controls.target) * kmPerPx;
    const next = this.campaignContact ? distanceKm < tuning.contact.leaveKm : distanceKm < tuning.contact.enterKm;
    if (next === this.campaignContact) return;
    clearTimeout(this.campaignContactTimer);
    this.campaignContactTimer = setTimeout(() => {
      this.campaignContact = next;
      this.redraw({ refreshTerrainTexture: false });
    }, 300);
  }

  /** Keeps burg spheres, tokens and labels a steady size on screen instead of kilometres wide. */
  private scaleCampaignMarkers(): void {
    if (!this.campaignGroup || !this.camera || !this.controls) return;
    const distance = this.camera.position.distanceTo(this.controls.target);
    for (const child of this.campaignGroup.children) {
      const base = child.userData.baseRadius as number | undefined;
      if (base) child.scale.setScalar(Math.min(base, distance * 0.012));
    }
    for (const label of this.labels) {
      const base = label.userData.baseWidth as number | undefined;
      const aspect = label.userData.aspect as number | undefined;
      if (!base || !aspect) continue;
      const width = Math.min(base, distance * 0.1);
      label.scale.set(width, width * aspect, 1);
    }
  }

  private localTerrainSamplerFor(
    geo: NonNullable<typeof worldContext.options.earthRegion>,
    prefectureLevels = true
  ): LocalTerrainSampler | null {
    const key = `${worldContext.seed}|${geo.id}|${worldContext.graphWidth}x${worldContext.graphHeight}|${prefectureLevels ? "levels" : "region"}`;
    const cached = this.localTerrainSamplers.get(key);
    if (cached !== undefined) {
      this.localTerrain = { key, sampler: cached };
      return cached;
    }
    if (this.localTerrainLoadingKeys.has(key)) return null;
    this.localTerrainLoadingKeys.add(key);
    this.localTerrainLoading = key;
    void createLocalTerrainSampler(
      geo,
      worldContext.grid,
      worldContext.graphWidth,
      worldContext.graphHeight,
      mapSetting("heightExponent"),
      { prefectureLevels }
    )
      .catch(error => {
        console.warn("Local terrain DEM unavailable", error);
        return null;
      })
      .then(sampler => {
        this.localTerrainLoadingKeys.delete(key);
        if (this.localTerrainLoading === key) this.localTerrainLoading = "";
        // One map at a time: drop samplers of another seed or size.
        const prefix = key.slice(0, key.lastIndexOf("|"));
        for (const other of [...this.localTerrainSamplers.keys()])
          if (!other.startsWith(`${prefix}|`)) this.localTerrainSamplers.delete(other);
        this.localTerrainSamplers.set(key, sampler);
        this.localTerrain = { key, sampler };
        if (sampler && this.campaignFocus && this.options.isOn && this.viewType === "viewMesh") {
          this.campaignCameraDirty = true;
          this.redraw({ refreshTerrainTexture: false });
        }
      });
    return null;
  }

  private campaignBuildInput(focus: CampaignFocus, useSatellite = false): CampaignBuildInput {
    const kmPerPx = kmPerMapPixel(worldContext.distanceScale, mapSetting("distanceUnit") || "km");
    const graphWidth = worldContext.graphWidth;
    const graphHeight = worldContext.graphHeight;
    const gridSpacingPx = campaignGridSpacingPx(
      graphWidth,
      graphHeight,
      worldContext.grid?.cellsX ?? 0,
      worldContext.grid?.cellsY ?? 0
    );
    const cellCount = worldContext.pack.cells?.i?.length ?? 0;
    const packSpacingPx = cellCount > 0 ? Math.sqrt((graphWidth * graphHeight) / cellCount) : gridSpacingPx;
    const centroids = worldContext.pack.cells?.p;
    const burgs = this.campaignBurgs();
    const rivers = this.campaignRivers(centroids);
    const stateColors = new Map<number, string>();
    const regimentSources: CampaignRegimentSource[] = [];
    for (const state of worldContext.pack.states ?? []) {
      if (!state || typeof state !== "object") continue;
      if (!state.removed && state.i && state.color) stateColors.set(state.i, state.color);
      for (const regiment of state.military ?? []) {
        regimentSources.push({
          x: regiment.x,
          y: regiment.y,
          cell: regiment.cell,
          naval: Boolean(regiment.n),
          path: regiment.path,
          color: state.color
        });
      }
    }

    return {
      centerX: focus.x,
      centerY: focus.y,
      focusCellId: focus.cellId,
      graphWidth,
      graphHeight,
      kmPerPx,
      gridSpacingPx,
      packSpacingPx,
      ...this.campaignTerrainInput(kmPerPx, focus, burgs, rivers, gridSpacingPx, useSatellite),

      waterColor: this.options.waterColor,
      stateColors,
      cells: this.campaignCells(),
      routes: this.campaignRoutes(),
      regiments: campaignRegimentPlacements(regimentSources, cellId => {
        const point = centroids?.[cellId];
        return point ? [point[0], point[1]] : undefined;
      }),
      burgs
    };
  }

  private campaignCells(): CampaignCellInput[] {
    const packCells = worldContext.pack.cells;
    const ids = packCells?.i;
    const centroids = packCells?.p;
    if (!ids || !centroids || !packCells?.h || !packCells.state) return [];
    const vertexPoints = worldContext.pack.vertices?.p;
    const biomeColors = worldContext.biomesData?.color;
    const cells: CampaignCellInput[] = [];
    for (let index = 0; index < ids.length; index++) {
      const id = ids[index];
      const centroid = centroids[id];
      if (!centroid) continue;
      const ring: [number, number][] = [];
      const vertexIds = packCells.v?.[id];
      if (vertexIds && vertexPoints) {
        for (const vertexId of vertexIds) {
          const point = vertexPoints[vertexId];
          if (point) ring.push([point[0], point[1]]);
        }
      }
      const biomeCode = packCells.biomeCode?.[id];
      cells.push({
        id,
        x: centroid[0],
        y: centroid[1],
        height: packCells.h[id] ?? 0,
        state: packCells.state[id] ?? 0,
        biomeColor: biomeCode === undefined ? undefined : biomeColors?.[biomeCode],
        ring
      });
    }
    return cells;
  }

  /**
   * FMG rivers along the same meandered banks the 2D map draws, with the full width per point,
   * so a real-DEM window can paint them as water at their map width.
   */
  private campaignRivers(centroids: [number, number][] | undefined): CampaignBuildInput["rivers"] {
    const rivers: { points: [number, number][]; widths?: number[] }[] = [];
    for (const river of worldContext.pack.rivers ?? []) {
      if (!river) continue;
      if (river.cells && river.cells.length >= 2) {
        try {
          const points = river.points && river.points.length === river.cells.length ? river.points : null;
          const meandered = Rivers.addMeandering(river.cells, points);
          const banks = Rivers.getRiverBanks(meandered, river.widthFactor, river.sourceWidth);
          const drawn = meandered.map(([x, y]) => [x, y] as [number, number]);
          if (drawn.length >= 2) {
            rivers.push({ points: drawn, widths: banks.widths });
            continue;
          }
        } catch {
          // Corrupt river geometry: fall back to the stored points or cell centres below.
        }
      }
      const drawn = this.campaignPoints(river.points);
      if (drawn.length >= 2) {
        rivers.push({ points: drawn });
        continue;
      }
      const fromCells: [number, number][] = [];
      for (const cellId of river.cells ?? []) {
        const point = centroids?.[cellId];
        if (point) fromCells.push([point[0], point[1]]);
      }
      if (fromCells.length >= 2) rivers.push({ points: fromCells });
    }
    return rivers;
  }

  private campaignRoutes(): CampaignBuildInput["routes"] {
    const routes: { points: [number, number][] }[] = [];
    for (const route of worldContext.pack.routes ?? []) {
      const points = this.campaignPoints(route?.points);
      if (points.length >= 2) routes.push({ points });
    }
    return routes;
  }

  private campaignBurgs(): CampaignBuildInput["burgs"] {
    const burgs: { x: number; y: number; name?: string }[] = [];
    for (const burg of worldContext.pack.burgs ?? []) {
      if (!burg || typeof burg !== "object" || burg.removed) continue;
      if (!Number.isFinite(burg.x) || !Number.isFinite(burg.y)) continue;
      burgs.push({ x: burg.x, y: burg.y, name: burg.name });
    }
    return burgs;
  }

  private campaignPoints(points: ReadonlyArray<readonly number[]> | undefined): [number, number][] {
    if (!points) return [];
    const out: [number, number][] = [];
    for (const point of points) {
      if (!point || point.length < 2 || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) continue;
      out.push([point[0], point[1]]);
    }
    return out;
  }
}

export type { ThreeDAPI, ThreeDModule, ThreeDOptions };

interface ThreeDAPI {
  create: (canvas: HTMLCanvasElement, type?: string) => Promise<boolean>;
  redraw: () => void;
  update: () => void;
  stop: () => void;
  options: ThreeDOptions;
  setSunColor: (color: string) => void;
  setScale: (scale: number) => void;
  setResolutionScale: (scale: number) => void;
  setLightness: (intensity: number) => void;
  setSun: (x: number, y: number, z: number) => void;
  setRotation: (speed: number) => void;
  toggleLabels: () => void;
  /** Rebuild/hide 3D label sprites from map Labels layer + Options3d labels3d. */
  syncLabelsFromMapLayers: () => void;
  toggleNightscape: () => void;
  setNightscapeBeamEnabled: (enabled: boolean) => void;
  setNightscapeBeamReversed: (reversed: boolean) => void;
  toggle3dSubdivision: () => void;
  toggleWireframe: () => void;
  toggleSky: () => void;
  setResolution: (resolution: number) => void;
  setColors: (sky: string, water: string) => void;
  setTimeOfDay: (presetName: string) => void;
  timeOfDayPresets: Record<string, TimeOfDayPreset>;
  setCampaignFocus: (focus: CampaignFocus | null) => void;
  saveScreenshot: () => Promise<void>;
  saveOBJ: () => void;
  toggleErosion: () => void;
  isErosionBuildPending: () => boolean;
  setErosionStrength: (value: number) => void;
  setErosionRiverDepth: (value: number) => void;
  setErosionDetail: (value: number) => void;
  setErosionOctaves: (value: number) => void;
  toggleSatellite: () => void;
}
export const ThreeDRenderer = new ThreeDModule();
