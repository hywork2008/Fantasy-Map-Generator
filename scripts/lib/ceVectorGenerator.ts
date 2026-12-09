import crypto from "node:crypto";
import { createGridDocument } from "@/city-editor/generators/document";
import { defaultGenerationSettings } from "@/city-editor/generators/generation/settings";
import { defaultPopulationSettings } from "@/city-editor/generators/populationPlan";
import { dispatchVectorGeneration } from "@/city-editor/generators/vector/generation/dispatch";
import { defaultVectorCityChoices, vectorCityRequest } from "@/city-editor/generators/vector/generation/editorCity";
import { vectorInputFromEditor } from "@/city-editor/generators/vector/generation/editorInput";
import { RESOLVED_SETTLEMENT_GROUPS } from "@/city-editor/generators/vector/generation/settlementGroup";
import { DEFAULT_VECTOR_GENERATION, generateVectorSkeleton } from "@/city-editor/generators/vector/generation/pipeline";
import {
  DEFAULT_VECTOR_URBAN,
  generateVectorUrban,
  vectorUrbanLandUse,
  withVectorLandUse
} from "@/city-editor/generators/vector/generation/urban";
import type { PlotFabric } from "@/city-editor/types/contracts/burgage";
import type { CoastKind, RiverKind } from "@/city-editor/types/generation";
import type { ResolvedSettlementGroup } from "@/city-editor/types/generationSettings";
import type { HistoricalPeriod } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { VectorGenerationSettings } from "@/city-editor/types/vector/generation";

export type WallOption = "none" | "ellipse" | "rectangle" | "polygon" | "bastioned";
export type LayoutOption = "organic" | "circulade" | "bram" | "classic";

/** A settlement group to generate as, or `mixed` for one drawn per seed. */
export type GroupOption = ResolvedSettlementGroup | "mixed";

export interface CeMeshlessGenerateOptions {
  seed?: string;
  /** Generate as an FMG settlement group through the dispatcher (docs/plan/ce-meshless-burg-group-generation.md);
   * absent: the town engine as before, with no group. */
  group?: GroupOption;
  population?: number;
  historicalPeriod?: HistoricalPeriod;
  wall?: WallOption;
  rivers?: RiverKind[] | "none";
  coast?: CoastKind;
  port?: boolean;
  castle?: boolean;
  plaza?: boolean;
  temple?: boolean;
  shanty?: boolean;
  layout?: LayoutOption;
  plotFabric?: PlotFabric;
  facilityLayout?: "population" | "default";
  lotOccupancy?: number;
  landUse?: boolean;
}

export interface ResolvedCeMeshlessParams {
  seed: string;
  group?: ResolvedSettlementGroup;
  population: number;
  historicalPeriod: HistoricalPeriod;
  wall: WallOption;
  rivers: RiverKind[];
  coast: CoastKind;
  port: boolean;
  castle: boolean;
  plaza: boolean;
  temple: boolean;
  shanty: boolean;
  layout: LayoutOption;
  plotFabric: PlotFabric;
  facilityLayout: "population" | "default";
  lotOccupancy: number;
  landUse: boolean;
}

export interface CeMeshlessGenerateResult {
  document: VectorCityDocument;
  resolvedParams: ResolvedCeMeshlessParams;
  generationMs: number;
}

const PERIODS: readonly HistoricalPeriod[] = [
  "earlyMedieval",
  "highMedieval",
  "lateMedieval",
  "ageOfExploration"
];
const WALLS: readonly WallOption[] = ["none", "ellipse", "rectangle", "polygon", "bastioned"];
const RIVER_PRESETS: readonly RiverKind[][] = [[], ["through"], ["bend"], ["fork"]];
const COASTS: readonly CoastKind[] = ["none", "none", "bay", "straight"];
const LAYOUTS: readonly LayoutOption[] = ["organic"];
const PLOT_FABRICS: readonly PlotFabric[] = ["compact", "compact-medium", "burgage"];

function makeSeededRng(seedStr: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let state = h >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(arr: readonly T[], rand: () => number): T {
  return arr[Math.floor(rand() * arr.length)];
}

/** The people drawn for a group when none is given: its FMG range (plan §2.1, §5.1), kept small enough to measure. */
const GROUP_POPULATION: Readonly<Record<ResolvedSettlementGroup, readonly [number, number]>> = {
  capital: [2000, 6000],
  city: [5000, 7000],
  town: [800, 5000],
  fort: [50, 1000],
  monastery: [50, 800],
  caravanserai: [60, 800],
  trading_post: [30, 800],
  village: [100, 1000],
  hamlet: [20, 100]
};

export function resolveCeMeshlessParams(options: CeMeshlessGenerateOptions = {}): ResolvedCeMeshlessParams {
  const seed = options.seed?.trim() || crypto.randomBytes(4).toString("hex");
  const rand = makeSeededRng(`params:${seed}`);
  // The group is drawn on a stream of its own so a seed's other parameters stay those it had without a group.
  const group =
    options.group === "mixed"
      ? pick(RESOLVED_SETTLEMENT_GROUPS, makeSeededRng(`group:${seed}`))
      : (options.group ?? undefined);

  const [low, high] = group ? GROUP_POPULATION[group] : [800, 6000];
  const step = high - low >= 1000 ? 100 : 10;
  const population =
    options.population !== undefined && Number.isFinite(options.population) && options.population > 0
      ? Math.round(options.population)
      : Math.round((low + rand() * (high - low)) / step) * step;

  const historicalPeriod = options.historicalPeriod ?? pick(PERIODS, rand);
  const wall = options.wall ?? pick(WALLS, rand);
  const rivers: RiverKind[] =
    options.rivers === "none" ? [] : Array.isArray(options.rivers) ? options.rivers : pick(RIVER_PRESETS, rand);
  const coast = options.coast ?? pick(COASTS, rand);
  const port = options.port ?? (coast !== "none" ? rand() < 0.65 : false);
  const castle = options.castle ?? rand() < 0.45;
  const plaza = options.plaza ?? true;
  const temple = options.temple ?? true;
  const shanty = options.shanty ?? rand() < 0.5;
  // classic, bram, and circulade are blacklisted; keep RNG draw count stable and always use organic.
  if (!options.layout) pick(LAYOUTS, rand);
  const layout: LayoutOption = "organic";
  const plotFabric = options.plotFabric ?? pick(PLOT_FABRICS, rand);
  const facilityLayout = options.facilityLayout ?? "population";
  const lotOccupancy =
    options.lotOccupancy !== undefined && Number.isFinite(options.lotOccupancy)
      ? Math.max(0.2, Math.min(1, options.lotOccupancy))
      : 1;
  const landUse = options.landUse ?? false;

  return {
    seed,
    ...(group ? { group } : {}),
    population,
    historicalPeriod,
    wall,
    rivers,
    coast,
    port,
    castle,
    plaza,
    temple,
    shanty,
    layout,
    plotFabric,
    facilityLayout,
    lotOccupancy,
    landUse
  };
}

export function generateCeMeshlessCity(options: CeMeshlessGenerateOptions = {}): CeMeshlessGenerateResult {
  const params = resolveCeMeshlessParams(options);
  const t0 = performance.now();

  const settings = defaultGenerationSettings();
  settings.historicalPeriod = params.historicalPeriod;
  settings.facilityLayout = params.facilityLayout;
  settings.plotFabric = params.plotFabric;
  settings.population = defaultPopulationSettings(params.population);
  settings.config = {
    ...settings.config,
    coast: params.coast,
    rivers: params.rivers,
    layout: params.layout,
    features: {
      ...settings.config.features,
      walls: params.wall !== "none",
      plaza: params.plaza,
      temple: params.temple,
      citadel: params.castle,
      port: params.port,
      shanty: params.shanty
    }
  };

  const gridSize = params.population >= 6000 ? "medium" : "small";
  const grid = createGridDocument({ size: gridSize, grid: "voronoi" });
  if (params.group) return generateGroupCity(params, settings, grid.frame, t0);

  const input = vectorInputFromEditor({
    seed: params.seed,
    settings,
    frame: grid.frame,
    lotOccupancy: params.lotOccupancy
  });
  input.context.targetPopulation = params.population;

  const skeletonSettings: VectorGenerationSettings = {
    ...DEFAULT_VECTOR_GENERATION,
    seed: params.seed,
    wall: params.wall,
    ...(params.layout !== "organic" ? { layout: params.layout } : {}),
    ...(params.castle ? { castle: { position: "auto", size: "auto" } } : {}),
    ...(params.port ? { port: true } : {})
  };

  const skeleton = generateVectorSkeleton(input, skeletonSettings, undefined, undefined, { urbanFollows: true });

  const urban = generateVectorUrban(
    skeleton.document,
    {
      ...DEFAULT_VECTOR_URBAN,
      mode: params.facilityLayout === "population" ? "medieval-facilities" : "medieval",
      population: params.population,
      lotOccupancy: params.lotOccupancy,
      plotFabric: params.plotFabric
    },
    undefined,
    { landUse: false }
  );

  const document = params.landUse ? withVectorLandUse(urban, vectorUrbanLandUse(urban)) : urban;
  const generationMs = Number((performance.now() - t0).toFixed(1));

  return {
    document,
    resolvedParams: params,
    generationMs
  };
}

/**
 * A city of a settlement group, generated as the panel's Generate city does: the request resolves the group's wall,
 * castle and plot pattern, and the dispatcher picks the town and village engine or the compound engine.
 */
function generateGroupCity(
  params: ResolvedCeMeshlessParams,
  settings: ReturnType<typeof defaultGenerationSettings>,
  frame: ReturnType<typeof createGridDocument>["frame"],
  t0: number
): CeMeshlessGenerateResult {
  const editorInput = {
    seed: params.seed,
    settings: { ...settings, settlementGroup: params.group },
    frame,
    lotOccupancy: params.lotOccupancy
  };
  const request = vectorCityRequest(
    editorInput,
    {
      ...defaultVectorCityChoices(editorInput),
      seed: params.seed,
      targetPopulation: params.population,
      mode: params.facilityLayout === "population" ? "medieval-facilities" : "medieval",
      wall: params.wall,
      wallPicked: true
    },
    () => {
      throw new Error("editor input expected");
    }
  );
  const urban = dispatchVectorGeneration(request.source, { ...request.task, landUse: false }).document;
  const document = params.landUse ? withVectorLandUse(urban, vectorUrbanLandUse(urban)) : urban;
  return { document, resolvedParams: params, generationMs: Number((performance.now() - t0).toFixed(1)) };
}
