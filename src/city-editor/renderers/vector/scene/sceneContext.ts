import * as THREE from "three";
import type { ModelQuality } from "@/buildings/modelQuality";
import { DEFAULT_SEASON_SETTINGS, type SeasonSettings } from "@/city-editor/renderers/seasonControls";
import type { SimplificationPreferences } from "@/city-editor/types/contracts/simplification";
import type { Point } from "@/city-editor/types/primitives";
import { type BvDefinition, createBvPrototypeCache } from "@/city3d/three/bvInstances";
import type { GroundCover } from "@/city3d/three/forestGroundTexture";
import type { Forest3dQuality } from "@/city3d/three/forestMeshes";
import { createGroundCovers } from "@/city3d/three/groundCoverMaterials";
import { groundWinter } from "@/city3d/three/groundWinter";
import { treeSeason } from "@/city3d/treeSeason";
import type { VectorRenderData } from "../renderDataTypes";
import { SceneGround } from "./groundCovers";
import { GROUND_TONES, seasonedTones } from "./groundLooks";

export type CameraUpdate = (
  camera: THREE.PerspectiveCamera,
  height: number
) => {
  changed: boolean;
  pending: boolean;
  detailedHouses?: number;
  /** What now holds models new to the scene, which the view has not lit yet. */
  laid?: THREE.Object3D;
};
export interface VectorSceneLayer {
  stamp: string;
  object: THREE.Object3D;
  dispose(): void;
  cameraUpdate?: CameraUpdate;
  resolve?: (hit: THREE.Intersection) => string | undefined;
  /** Lays at once what the layer left for later frames; what holds it, when some was missing. */
  finish?: () => THREE.Object3D | undefined;
  /** Ids and kinds whose plan surfaces the layer's models replace, and structure owners it draws. */
  bvOwners?: readonly string[];
  bvKinds?: readonly string[];
  massed?: readonly string[];
  /** The forest layer's quality switch, kept with the layer so a reused forest still takes it. */
  setQuality?: (quality: Forest3dQuality) => boolean;
  /** Shows another month without building the layer again. */
  setSeason?: (season: ReturnType<typeof treeSeason>) => void;
  /** Shows how far the open ground has withered, 0..1, without building the layer again. */
  setWinter?: (share: number) => void;
  /** Takes the scene's flat surfaces the layer stands on, new in every scene. */
  cover?: (flat: readonly THREE.Object3D[], land?: GroundCover) => void;
}

/** Compact content key of a layer's inputs (FNV-1a over the JSON, two lanes). */
export function stampOf(...parts: unknown[]): string {
  const value = JSON.stringify(parts);
  let a = 0x811c9dc5,
    b = 0x9e3779b9;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x85ebca6b);
  }
  return `${(a >>> 0).toString(16)}${(b >>> 0).toString(16)}${value.length}`;
}

/**
 * The 3D layers a view keeps between redraws, as the mesh editor's view keeps its layers by stamp: a redraw of the
 * same view rebuilds only the layers whose inputs changed (houses, forest, open spaces, facilities, religious houses,
 * water, piers, wells, roads and each wall or bridge owner). The BV prototype cache lives here too, so a kept layer's
 * shared models outlive the scene that built it.
 */
export class VectorSceneLayers {
  readonly cache = createBvPrototypeCache();
  /** Heights of the authored models measured so far, so a redraw does not build them only to measure them again. */
  readonly modelHeights = new WeakMap<BvDefinition, number>();
  /** The view's fields still being laid, one at a time. */
  readonly fieldTurns = new Set<object>();
  /** The materials of the ground, kept so that a redraw compiles none again. */
  readonly groundCovers = createGroundCovers();
  private layers = new Map<string, VectorSceneLayer>();
  private used = new Set<string>();
  /** What the present scene does with the height of a model that is still to be built. */
  private heightWaiters = new Map<BvDefinition, ((height: number) => void)[]>();
  /** Layers built (not reused) by the last scene, for tests and diagnostics. */
  built: string[] = [];
  begin() {
    this.used.clear();
    this.heightWaiters.clear();
    this.built = [];
  }
  take(key: string, stamp: string, build: () => Omit<VectorSceneLayer, "stamp">): VectorSceneLayer {
    this.used.add(key);
    const kept = this.layers.get(key);
    if (kept?.stamp === stamp) return kept;
    // Built before the kept one goes, so the models both have are not baked again.
    const layer = { ...build(), stamp };
    kept?.dispose();
    this.layers.set(key, layer);
    this.built.push(key);
    return layer;
  }
  /** Runs `use` once the model's height is known. */
  onHeight(definition: BvDefinition, use: (height: number) => void) {
    const waiting = this.heightWaiters.get(definition) ?? [];
    waiting.push(use);
    this.heightWaiters.set(definition, waiting);
  }
  setHeight(definition: BvDefinition, height: number) {
    this.modelHeights.set(definition, height);
    for (const use of this.heightWaiters.get(definition) ?? []) use(height);
    this.heightWaiters.delete(definition);
  }
  /** Lays at once what the layers left for later frames; what holds it, for the layers that missed some. */
  finish(): THREE.Object3D[] {
    return [...this.layers.values()].flatMap(layer => layer.finish?.() ?? []);
  }
  /** Releases the layers the last scene did not use. */
  end() {
    for (const [key, layer] of this.layers)
      if (!this.used.has(key)) {
        layer.object.removeFromParent();
        layer.dispose();
        this.layers.delete(key);
      }
  }
  dispose() {
    for (const layer of this.layers.values()) layer.dispose();
    this.layers.clear();
    this.groundCovers.dispose();
  }
}

export interface VectorSceneOptions {
  quality?: ModelQuality;
  layers?: VectorSceneLayers;
  /** The mesh editor's simplification: "off" draws every house and tree at full detail (no camera LOD budget). */
  simplification?: SimplificationPreferences;
  /** The forest's starting quality; the view's automatic quality changes it in place (`setForestQuality`). */
  forestQuality?: Forest3dQuality;
  /** The trees' display month, as the mesh editor's season controls set it (P9j-1); its default when omitted. */
  season?: SeasonSettings;
  /** Draws all land as surfaces of its own, for a file that cannot hold what the view paints on the ground. */
  unpainted?: boolean;
  /** Leaves the costliest models (the catalogue buildings, the religious houses) for the frames after the scene is
   * shown, a few milliseconds each (`updateCamera`), so that the view does not stand still meanwhile. */
  modelsLater?: boolean;
  /** Called when Blender-built wall parts that were still loading join the scene, so the view redraws. */
  onPartsLoaded?: () => void;
}

/** What the parts of one scene share: its data and display choices, its materials and the group they add to. */
export interface SceneContext {
  data: VectorRenderData;
  quality: ModelQuality;
  placementQuality: "low" | "high";
  /** Whether houses and trees may drop detail with the camera's distance. */
  urbanLod: boolean;
  outskirtsLod: boolean;
  forestQuality: Forest3dQuality | undefined;
  season: ReturnType<typeof treeSeason>;
  onPartsLoaded: (() => void) | undefined;
  unpainted: boolean;
  /** The scene's origin height. */
  datum: number;
  /** The mesh editor's parts stand on the relief through its height and foundation functions (P8b). */
  onRelief:
    | { relief: true; heightAt: (point: Point) => number; foundationAt: (ring: readonly Point[]) => number }
    | undefined;
  /** Whether the models that need level ground or a finished relief can be drawn. */
  drawsOn: boolean;
  group: THREE.Group;
  warnings: string[];
  disposers: (() => void)[];
  /** The prototypes of the BV models, shared by the layers. */
  prototypes: VectorSceneLayers["cache"];
  modelHeights: VectorSceneLayers["modelHeights"];
  fieldTurns: VectorSceneLayers["fieldTurns"];
  modelsLater: boolean;
  /** Heights of models that are still to be built. */
  lateHeights: Pick<VectorSceneLayers, "onHeight" | "setHeight">;
  /** Ids and kinds whose plan surfaces the layers' models replace, and structure owners they draw. */
  bvOwners: Set<string>;
  bvKinds: Set<string>;
  massed: Set<string>;
  cameraUpdates: CameraUpdate[];
  houseResolvers: ((hit: THREE.Intersection) => string | undefined)[];
  material: (color: string) => THREE.MeshStandardMaterial;
  groundMaterial: (color: string, order: number) => THREE.MeshStandardMaterial;
  waterMaterial: (color: string) => THREE.MeshStandardMaterial;
  /** The ground with its pictures; none for a file, which cannot hold them. */
  ground: SceneGround | undefined;
  covers: VectorSceneLayers["groundCovers"];
  /** How wintry the ground is, 0..1. */
  winter: number;
  /** The northern month of the fields of a Japanese town, which the paddies tell. */
  japaneseMonth: number | undefined;
  /** A kept or rebuilt layer, placed in this scene. */
  layer: (key: string, inputs: unknown[], build: () => Omit<VectorSceneLayer, "stamp">) => VectorSceneLayer;
}

/** How far the ground surfaces ride over the ground lattice on relief. */
export const RELIEF_LIFT_METERS = 0.12;

/**
 * Depth offset of a ground surface on relief. Stacked surfaces (land use, then furlongs, yards…) keep their plan order by
 * their elevation; all ride RELIEF_LIFT_METERS over the coarser ground lattice, whose chords would otherwise poke through them.
 */
export const groundOffsetUnits = (order: number) => -4 - Math.round(order * 1000);

/** The scene's materials, one per colour and use. */
function createSceneMaterials() {
  const materials = new Map<string, THREE.MeshStandardMaterial>();
  const material = (color: string) => {
    let m = materials.get(color);
    if (!m) {
      m = new THREE.MeshStandardMaterial({
        color,
        roughness: 0.9,
        side: THREE.DoubleSide
      });
      materials.set(color, m);
    }
    return m;
  };
  /** Ground surfaces on relief: pulled toward the camera in depth instead of lifted off the ground. */
  const groundMaterial = (color: string, order: number) => {
    const units = groundOffsetUnits(order),
      key = `ground:${color}:${units}`;
    let m = materials.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({
        color,
        roughness: 0.9,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: units / 2,
        polygonOffsetUnits: units
      });
      materials.set(key, m);
    }
    return m;
  };
  /** Water on relief: a slight offset over the bank where the two meet, the same at every distance. */
  const waterMaterial = (color: string) => {
    const key = `water:${color}`;
    let m = materials.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({
        color,
        roughness: 0.9,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -4
      });
      materials.set(key, m);
    }
    return m;
  };
  const disposeMaterials = () => {
    for (const m of materials.values()) m.dispose();
    materials.clear();
  };
  return { material, groundMaterial, waterMaterial, disposeMaterials };
}

/** Starts a scene of `data`: an empty group and the means to fill it. */
export function createSceneContext(
  data: VectorRenderData,
  options: VectorSceneOptions
): { ctx: SceneContext; layers: VectorSceneLayers; dispose: () => void } {
  const simplification = options.simplification ?? { urban: "auto", outskirts: "auto" };
  const quality = options.quality ?? "high";
  const group = new THREE.Group(),
    disposers: (() => void)[] = [];
  const layers = options.layers ?? new VectorSceneLayers(),
    ownLayers = !options.layers;
  layers.begin();
  const datum = data.terrain?.points[0]?.[1] ?? 0;
  group.position.set(data.center[0], datum, -data.center[1]);
  group.userData = {
    format: "fmg-vector-city-render",
    revision: data.revision,
    stage: data.stage,
    units: "meters",
    north: "-Z",
    originEastNorth: data.center,
    datumMeters: datum
  };
  const { material, groundMaterial, waterMaterial, disposeMaterials } = createSceneMaterials();
  const cameraUpdates: CameraUpdate[] = [],
    houseResolvers: ((hit: THREE.Intersection) => string | undefined)[] = [],
    bvOwners = new Set<string>(),
    bvKinds = new Set<string>(),
    massed = new Set<string>();
  /** A kept or rebuilt layer, placed in this scene. */
  const layer = (key: string, inputs: unknown[], build: () => Omit<VectorSceneLayer, "stamp">) => {
    const l = layers.take(key, stampOf(quality, data.center, datum, ...inputs), build);
    group.add(l.object);
    if (l.cameraUpdate) cameraUpdates.push(l.cameraUpdate);
    if (l.resolve) houseResolvers.push(l.resolve);
    for (const id of l.bvOwners ?? []) bvOwners.add(id);
    for (const kind of l.bvKinds ?? []) bvKinds.add(kind);
    for (const id of l.massed ?? []) massed.add(id);
    return l;
  };
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    group.clear();
    for (const release of disposers) release();
    if (ownLayers) layers.dispose();
    disposeMaterials();
  };
  // The trees' look in the descriptor's month, or for a standalone town the mesh editor's default display month
  // and latitude (July at 45°): leaf-out, autumn colours and bare branches (P2d-8). The viewer may pick another
  // month, and a standalone town's latitude, as in the mesh editor (P9j-1).
  const shown = options.season ?? DEFAULT_SEASON_SETTINGS,
    season = treeSeason(data.seasonDescriptor, shown.month, {
      latitude: shown.latitude,
      month: shown.standaloneMonth
    });
  const winter = groundWinter(season),
    japaneseMonth = data.paddies && (season?.northernMonth ?? DEFAULT_SEASON_SETTINGS.standaloneMonth),
    land = data.baseGround?.landClass ?? "temperate",
    covers = layers.groundCovers;
  covers.setLand(GROUND_TONES[land], seasonedTones(land, winter));
  if (!options.unpainted)
    cameraUpdates.push(() => {
      covers.load(options.onPartsLoaded);
      return { changed: false, pending: false };
    });
  const onRelief = data.ground
    ? { relief: true as const, heightAt: data.ground.heightAt, foundationAt: data.ground.foundationAt }
    : undefined;
  const ctx: SceneContext = {
    data,
    quality,
    placementQuality: quality === "low" ? "low" : "high",
    urbanLod: simplification.urban !== "off",
    outskirtsLod: simplification.outskirts !== "off",
    forestQuality: options.forestQuality,
    season,
    onPartsLoaded: options.onPartsLoaded,
    unpainted: !!options.unpainted,
    datum,
    onRelief,
    drawsOn: !data.terrain || !!onRelief,
    group,
    warnings: [...data.warnings],
    disposers,
    prototypes: layers.cache,
    modelHeights: layers.modelHeights,
    fieldTurns: layers.fieldTurns,
    modelsLater: !!options.modelsLater,
    lateHeights: layers,
    bvOwners,
    bvKinds,
    massed,
    cameraUpdates,
    houseResolvers,
    material,
    groundMaterial,
    waterMaterial,
    covers,
    ground: options.unpainted ? undefined : new SceneGround(covers, land, winter, japaneseMonth),
    winter,
    japaneseMonth,
    layer
  };
  return { ctx, layers, dispose };
}
