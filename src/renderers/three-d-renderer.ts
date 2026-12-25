import * as THREE from "three";
import { MapControls } from "three/examples/jsm/controls/MapControls.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { OBJExporter } from "three/examples/jsm/exporters/OBJExporter.js";
import type { WebGPURenderer } from "three/webgpu";
import i18n from "@/i18n";
import { downloadFile, getFileName } from "@/io/fileTransfer";
import { tip } from "@/services/tooltipService";
import { revokeObjectURL, throttle } from "@/utils";
import type { CampaignFocus } from "./campaignMesh";
import { disposeRiverFlowTexture, disposeSatelliteTexture } from "./draw-satellite-texture";
import type { LocalTerrainField, LocalTerrainFieldStats, LocalTerrainSampler } from "./localTerrainSampler";
import type { TerrainTileStats } from "./terrainTiles/terrainTileLayer";
import { BurgIcons } from "./threeD/burgIcons";
import { BurgPicking } from "./threeD/burgPicking";
import { CampaignScene } from "./threeD/campaign/campaignScene";
import { CampaignTerrain } from "./threeD/campaign/campaignTerrain";
import { CampaignTiles } from "./threeD/campaign/campaignTiles";
import type { CellValleyStats } from "./threeD/campaign/campaignValleys";
import { FloatingRoutes } from "./threeD/floatingRoutes";
import { addGlobeMesh, updateGlobeTexture } from "./threeD/globe";
import { DEFAULT_THREE_D_OPTIONS, type ThreeDOptions, TIME_OF_DAY_PRESETS } from "./threeD/options";
import { SceneLabels } from "./threeD/sceneLabels";
import { SceneLights } from "./threeD/sceneLights";
import { SurroundingWater } from "./threeD/surroundingWater";
import { TerrainErosion } from "./threeD/terrainErosion";
import { setCellHeights } from "./threeD/terrainGeometry";
import { TerrainMeshBuilder } from "./threeD/terrainMesh";
import { TerrainOverlays } from "./threeD/terrainOverlays";
import { TerrainSurface } from "./threeD/terrainSurface";
import { TerrainTexture } from "./threeD/terrainTexture";
import {
  type CampaignViewState,
  campaignMeshEnabled,
  createMapWebGPURenderer,
  isSatelliteTerrainMode,
  type MeshRebuildOptions,
  type ThreeDView
} from "./threeD/threeDView";
import { WaterAnimation } from "./threeD/waterAnimation";

THREE.ColorManagement.enabled = false;

/** Terrain-only rebuild: neither the map bitmap nor what stands on the terrain changes until the bake is done. */
const EROSION_REBUILD = { refreshTerrainTexture: false, preserveTerrainOverlays: true, erosionBuild: true } as const;

/** The 3D views of the world map. The parts of the scene are in `threeD/`; this opens, changes and closes them. */
class ThreeDModule implements ThreeDView {
  readonly options: ThreeDOptions = { ...DEFAULT_THREE_D_OPTIONS };
  readonly timeOfDayPresets = TIME_OF_DAY_PRESETS;

  Renderer: WebGPURenderer | undefined;
  scene: THREE.Scene | undefined;
  camera: THREE.PerspectiveCamera | undefined;
  controls: MapControls | OrbitControls | undefined;
  mesh: ThreeDView["mesh"];
  geometry: ThreeDView["geometry"];
  material: ThreeDView["material"];
  texture: ThreeDView["texture"];
  viewType = "viewMesh";
  readonly campaign: CampaignViewState = { focus: null, cameraDirty: false, contact: false };
  /** False until WebGPURenderer.init() resolves, and again after stop(). */
  private rendererReady = false;
  private animationFrame = 0;
  private campaignFocusKey = "";
  private lights: SceneLights | undefined;

  private readonly erosion = new TerrainErosion(this, () =>
    tip(i18n.t("messages.threeD.erosionUnsupported"), false, "warn", 4000)
  );
  private readonly surface = new TerrainSurface(this, this.erosion);
  private readonly labels = new SceneLabels(this, this.surface);
  private readonly icons = new BurgIcons(this, this.surface);
  private readonly overlays = new TerrainOverlays(this, this.icons, new FloatingRoutes(this, this.surface));
  private readonly picking = new BurgPicking(this, this.icons);
  private readonly surroundings = new SurroundingWater(this);
  private readonly terrainTexture = new TerrainTexture(this, this.erosion);
  private readonly waterAnimation = new WaterAnimation(() => this.render());
  private readonly tiles = new CampaignTiles(this);
  private readonly campaignTerrain = new CampaignTerrain(this, this.surface, this.erosion, this.tiles);
  private readonly campaignScene = new CampaignScene(this, {
    erosion: this.erosion,
    labels: this.labels,
    overlays: this.overlays,
    surroundings: this.surroundings,
    terrain: this.campaignTerrain,
    tiles: this.tiles,
    waterAnimation: this.waterAnimation
  });
  private readonly meshBuilder = new TerrainMeshBuilder(this, {
    campaign: this.campaignScene,
    erosion: this.erosion,
    labels: this.labels,
    overlays: this.overlays,
    surface: this.surface,
    surroundings: this.surroundings,
    texture: this.terrainTexture,
    waterAnimation: this.waterAnimation
  });
  private readonly updateLabelVisibility: () => void = throttle(() => this.labels.updateVisibility(), 200);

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
      this.campaign.cameraDirty = true;
      this.campaign.contact = false;
    }
    this.campaign.focus = next;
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
    return this.campaignTerrain.fieldStats;
  }

  /** Valleys of the last cell-bilinear campaign window (docs/plan/fmg-cell-valleys.md, V1). */
  getValleyStats(): CellValleyStats | null {
    return this.campaignTerrain.valleyStats;
  }

  /** The sampler the last window read (tuning harnesses). */
  getLocalTerrainSampler(): LocalTerrainSampler | null {
    return this.localTerrain?.sampler ?? null;
  }

  /** The last real-DEM field (snapped rivers, coast) for the T7 comparison harness. */
  getLocalTerrainField(): LocalTerrainField | null {
    return this.campaignTerrain.field;
  }

  /** Tile layer measurements (docs/plan/japan-terrain-tiles.md harness). */
  getTerrainTileStats(): TerrainTileStats | null {
    return this.terrainTiles?.getStats() ?? null;
  }

  // Read by the harnesses in scripts/ (*Harness.js, japanFieldOverlay.js), which are not type-checked.
  get terrainTiles() {
    return this.tiles.layer;
  }
  get tileFieldSampler() {
    return this.tiles.cachedFieldSampler;
  }
  get localTerrain() {
    return this.campaignTerrain.localTerrain;
  }
  get localTerrainSamplers() {
    return this.campaignTerrain.samplers;
  }
  get localTerrainLoading() {
    return this.campaignTerrain.loading;
  }
  get campaignContact() {
    return this.campaign.contact;
  }

  isErosionBuildPending(): boolean {
    return this.meshBuilder.erosionBuildPending;
  }

  redraw({
    refreshTerrainTexture = true,
    preserveTerrainOverlays = false,
    erosionBuild = false
  }: Partial<MeshRebuildOptions> = {}): void {
    // Keep the controls locked through a follow-up terrain request (for example a scale change
    // made after turning erosion off), until the newest queued geometry has committed.
    const locksErosionControls = erosionBuild || this.options.erosion || this.meshBuilder.erosionBuildPending;
    if (!preserveTerrainOverlays) {
      this.labels.dispose();
      this.overlays.clear();
    }
    if (locksErosionControls) this.meshBuilder.setErosionBuildPending(true);
    this.Renderer!.setSize(this.Renderer!.domElement.width, this.Renderer!.domElement.height);
    if (this.options.isGlobe) void this.updateGlobe();
    else this.requestMesh({ refreshTerrainTexture, preserveTerrainOverlays, erosionBuild: locksErosionControls });
    this.render();
  }

  update(): void {
    if (this.options.isGlobe) void this.updateGlobe();
    else if (campaignMeshEnabled(this)) this.redraw({ refreshTerrainTexture: false });
    else {
      this.overlays.clear();
      this.overlays.schedule();
      this.updateTerrainTexture();
      // Map Labels layer alone must not force 3D labels — only Options3d "Show 3D labels".
      this.labels.create();
    }
  }

  /** Refreshes only the terrain bitmap; layer toggles must not rebuild every 3D burg icon batch. */
  updateTerrainTexture(): void {
    if (this.options.isGlobe) void this.updateGlobe();
    else if (campaignMeshEnabled(this)) this.redraw({ refreshTerrainTexture: false });
    else if (this.options.sceneOnly) this.render();
    else this.terrainTexture.requestWhenReady();
  }

  stop(): void {
    this.rendererReady = false;
    // Clear this before dispose(). dispose() awaits init(), and newMesh continues after that
    // same init. The mesh must see the view as already stopped.
    this.options.isOn = false;
    this.picking.detach();
    this.controls?.dispose();
    this.terrainTexture.reset();
    this.meshBuilder.cancel();
    cancelAnimationFrame(this.animationFrame);
    this.labels.dispose();
    this.overlays.clear();
    this.campaignScene.dispose();
    this.texture?.dispose();
    this.geometry?.dispose();
    this.material?.dispose();
    this.surroundings.dispose();
    this.erosion.dispose();
    disposeSatelliteTexture();
    disposeRiverFlowTexture();
    this.waterAnimation.stop();

    // WebGPURenderer's dispose() already frees its internal render lists; there is no public
    // `renderLists` accessor to call separately (unlike WebGLRenderer).
    this.Renderer!.dispose();
    if (this.mesh) this.scene!.remove(this.mesh);
    this.lights?.dispose();

    this.Renderer = undefined;
    this.scene = undefined;
    this.controls = undefined;
    this.camera = undefined;
    this.material = undefined;
    this.texture = undefined;
    this.geometry = undefined;
    this.mesh = undefined;
    this.lights = undefined;
  }

  setScale(scale: number): void {
    this.options.scale = scale;
    // Campaign positions store height in Y. The full-world plane stores it in Z after Rx(-90°).
    const { geometry, mesh } = this;
    const rotatedPlane = mesh !== undefined && Math.abs(mesh.rotation.x + Math.PI / 2) < 1e-6;
    if (!geometry || (this.viewType === "viewMesh" && (this.campaign.focus || !rotatedPlane))) {
      if (this.options.isOn && this.viewType === "viewMesh" && this.Renderer) this.redraw();
      return;
    }
    setCellHeights(geometry, this.surface);
    this.redraw();
  }

  setSunColor(color: string): void {
    this.options.sunColor = color;
    this.lights?.setSunColor(color);
    this.render();
  }

  setResolutionScale(scale: number): void {
    this.options.resolutionScale = scale;
    this.redraw();
  }

  setLightness(intensity: number): void {
    this.options.lightness = intensity;
    this.lights?.sync();
    this.render();
  }

  setSun(x: number, y: number, z: number): void {
    this.options.sun = { x, y, z };
    this.lights?.placeSun();
    this.render();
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
    if (this.options.extendedWater) this.surroundings.detach();
    else this.surroundings.add();

    this.options.extendedWater = this.options.extendedWater ? 0 : 1;
    this.redraw();
  }

  toggleLabels(): void {
    this.options.labels3d = this.options.labels3d ? 0 : 1;
    if (campaignMeshEnabled(this)) return;

    // Make label toggle feel immediate. Map Labels-layer flat texture is independent of this
    // option and is not re-baked here.
    this.rebuildLabels();
  }

  /**
   * Rebuilds 3D labels when the map Labels layer changes while Options3d "Show 3D labels" is on
   * (burg sprites follow the map layer; state sprites stay when 3D labels is enabled).
   */
  syncLabelsFromMapLayers(): void {
    if (!this.options.isOn || isSatelliteTerrainMode(this.options) || campaignMeshEnabled(this)) return;
    this.rebuildLabels();
  }

  /** Builds the labels again with the styles and layers of now, or removes them when they are off. */
  private rebuildLabels(): void {
    this.labels.invalidateVisibility();
    this.labels.create();
    this.render();
  }

  /** Shows only the floating low-poly scene objects against the existing dark scene background. */
  toggleNightscape(): void {
    this.options.sceneOnly = !this.options.sceneOnly;
    this.notifySatelliteTerrainMode();
    this.lights?.sync();
    if (this.options.sceneOnly) this.enterNightscape();
    else this.leaveNightscape();
  }

  private enterNightscape(): void {
    this.texture?.dispose();
    this.texture = undefined;
    if (this.material) {
      this.material.map = null;
      // WaterAnimation's colorNode unconditionally samples material.map (there is no TSL
      // equivalent of the classic pipeline's `#ifdef USE_MAP` guard) — clearing it here prevents
      // a null-texture crash if this now-map-less material renders again (mesh.visible=false
      // below normally prevents that, but redraw()'s render() on the *next* toggle-back can fire
      // synchronously before the async mesh rebuild has restored `.map`, see leaveNightscape()).
      // TerrainMeshBuilder assigns a fresh colorNode once satellite mode rebuilds.
      if ("colorNode" in this.material) this.material.colorNode = null;
      // NodeMaterial caches its compiled pipeline; mutating .colorNode alone does not invalidate
      // it. Without this, a render before the async rebuild completes (see below) can still use
      // the stale pipeline built against the old, now-disposed map texture.
      this.material.needsUpdate = true;
    }
    if (this.mesh) this.mesh.visible = false;
    this.surroundings.setVisible(false);
    if (this.scene) this.scene.background = new THREE.Color("#03050b");
    // Icons were initially built for the terrain scene. Rebuild them now so their per-city
    // emissive bands and halo batches use the newly enabled Nightscape presentation.
    this.overlays.clear();
    this.overlays.schedule();
    this.render();
  }

  private leaveNightscape(): void {
    // Do not restore mesh.visible here: this.material still has the map=null/colorNode=null state
    // set by enterNightscape(), and redraw() below triggers a synchronous render() before its async
    // mesh build has replaced the mesh/material — rendering the stale mesh in between crashes
    // the water-animation colorNode's texture reference (and the derived shadow pass) against a
    // null map. The build sets mesh.visible = !sceneOnly itself once the new mesh is ready.
    const { extendedWater, skyColor } = this.options;
    this.surroundings.setVisible(Boolean(extendedWater));
    if (this.scene) this.scene.background = extendedWater ? new THREE.Color(skyColor) : null;
    this.redraw();
  }

  setNightscapeBeamEnabled(enabled: boolean): void {
    this.options.nightscapeBeamEnabled = enabled;
    this.lights?.sync();
    this.render();
  }

  setNightscapeBeamReversed(reversed: boolean): void {
    this.options.nightscapeBeamReversed = reversed;
    this.render();
  }

  setNightscapeRouteGlowEnabled(enabled: boolean): void {
    this.options.nightscapeRouteGlowEnabled = enabled;
    if (!this.options.sceneOnly) return;

    this.overlays.scheduleRoutes();
    this.render();
  }

  toggle3dSubdivision(): void {
    this.options.subdivide = this.options.subdivide ? 0 : 1;
    this.redraw({ refreshTerrainTexture: false });
  }

  toggleErosion(): void {
    this.options.erosion = !this.options.erosion;
    // Erosion changes only terrain height. Keeping the already-composited map bitmap avoids
    // a second full-map Deck render while the hidden hybrid Deck and Three.js renderer coexist.
    this.redraw(EROSION_REBUILD);
  }

  setErosionStrength(value: number): void {
    this.options.erosionStrength = value;
    this.redraw(EROSION_REBUILD);
  }

  setErosionRiverDepth(value: number): void {
    this.options.erosionRiverDepth = value;
    this.redraw(EROSION_REBUILD);
  }

  setErosionDetail(value: number): void {
    this.options.erosionDetail = value;
    this.redraw(EROSION_REBUILD);
  }

  setErosionOctaves(value: number): void {
    this.options.erosionOctaves = value;
    this.redraw(EROSION_REBUILD);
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

  /** Tells the 2D map whether its Deck layers can rest. */
  private notifySatelliteTerrainMode(): void {
    const detail = isSatelliteTerrainMode(this.options);
    document.dispatchEvent(new CustomEvent<boolean>("fmg:viewmesh-satellite-terrain-mode-changed", { detail }));
  }

  setColors(sky: string, water: string): void {
    this.options.skyColor = sky;
    this.options.waterColor = water;
    this.surroundings.setColors(sky, water);
    if (campaignMeshEnabled(this)) this.redraw({ refreshTerrainTexture: false });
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
    const { options } = this;
    this.scene = new THREE.Scene();
    this.lights = new SceneLights(this, this.scene);

    this.Renderer = createMapWebGPURenderer(canvas);
    await this.Renderer.init();
    // stop() during init leaves a disposed backend. Do not queue a mesh against it.
    if (!options.isOn) return false;
    this.rendererReady = true;
    // Matches newGlobe()'s renderer below: the terrain CanvasTexture is left at its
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
    if (options.extendedWater) this.surroundings.add();

    this.camera = new THREE.PerspectiveCamera(70, canvas.width / canvas.height, 0.1, 2000);
    this.camera.position.set(0, 400, 500);
    this.controls = createMapControls(this.camera, canvas, options.rotateMesh);
    this.picking.attach(canvas);
    if (this.viewType === "viewMesh" && this.campaign.focus) this.campaign.cameraDirty = true;
    this.lights.sync();
    const erosionBuild = options.erosion;
    if (erosionBuild) this.meshBuilder.setErosionBuildPending(true);
    this.requestMesh({ refreshTerrainTexture: true, preserveTerrainOverlays: false, erosionBuild });
    this.animate();

    this.controls.addEventListener("change", () => {
      if (this.campaign.focus) this.campaignScene.onCameraMove();
      this.render();
    });
    return true;
  }

  private requestMesh(options: MeshRebuildOptions): void {
    // create() sets isOn before init() resolves. A layer refresh in that gap must not render yet.
    if (this.rendererReady) this.meshBuilder.request(options);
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

    this.material?.dispose();
    this.material = new THREE.MeshBasicMaterial({ transparent: true });
    void this.updateGlobe(true);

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

  private async updateGlobe(addMesh = false): Promise<void> {
    if (!(await updateGlobeTexture(this))) return;
    if (addMesh) addGlobeMesh(this);
    if (addMesh && this.controls!.autoRotate) this.animate();
    else this.render();
  }

  render(): void {
    if (!this.Renderer || !this.rendererReady) return;
    this.lights?.updateBeam();
    this.Renderer.render(this.scene!, this.camera!);
    this.updateLabelVisibility();
  }

  private animate(): void {
    this.animationFrame = requestAnimationFrame(() => this.animate());
    if (this.controls?.update) this.controls.update();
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
}

function createMapControls(camera: THREE.PerspectiveCamera, canvas: HTMLCanvasElement, rotation: number): MapControls {
  const controls = new MapControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.05;
  controls.screenSpacePanning = false;
  controls.minDistance = 50;
  controls.maxDistance = 1000;
  controls.minZoom = 0.05;
  controls.maxZoom = 4;
  controls.zoomSpeed = 0.6;
  controls.panSpeed = 1.6;
  controls.enableRotate = true;
  controls.rotateSpeed = 0.5;
  controls.maxPolarAngle = Math.PI / 2;
  controls.minPolarAngle = 0;

  controls.autoRotate = Boolean(rotation);
  controls.autoRotateSpeed = rotation;
  return controls;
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
  timeOfDayPresets: typeof TIME_OF_DAY_PRESETS;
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
