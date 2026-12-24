import Alea from "alea";
import { initRng } from "@/context/appServices";
import {
  createEmptyFrontierSimulationState,
  createEmptyWildernessEcologyState,
  simulationContext
} from "@/context/simulationContext";
import { type WorldContext, worldContext } from "@/context/worldContext";
import {
  getHeightmapTemplateWeights,
  getInitialSettlementPatternPreset,
  INITIAL_SETTLEMENT_PATTERN_PRESETS
} from "@/data";
import { DEFAULT_WINDS, EARTH_AXIAL_TILT_DEG, EARTH_TEMPERATURE_PRESET, earthRegionFitGraph } from "@/data/earthConfig";
import { getEarthRegion } from "@/data/earthRegions";
import { resetExtensionStateSlices } from "@/runtime/extensionStateSlices";
import { resetSimulationBurgState } from "@/runtime/simulationBurgState";
import { resetSimulationMilitaryState } from "@/runtime/simulationMilitaryState";
import { resetSimulationStateState } from "@/runtime/simulationStateState";
import { writeRequestedMapOptions, writeStoredMapOptions } from "@/simulation/mapOptions";
import { takeGenerationReports } from "@/simulation/viewPort";
import { resetWorldSettingsFromHost } from "@/simulation/worldSettings";
import { fixedGenerationValues, generationRequestStore } from "@/state/generationRequestStore";
import { locked, readStoredOption, writeStoredOption } from "@/state/optionLocks";
import type { Grid } from "@/types/Grid";
import { HISTORICAL_PERIOD_YEARS } from "@/types/historicalPeriod";
import type { BurgGroup } from "@/types/models";
import type { InitialSettlementPattern } from "@/types/WorldState";
import { gauss, generateSeed, P, rand, rn, rw, safeParseJSON } from "@/utils";
import { isValidCanvasSize } from "@/utils/canvasSize";
import { normalizeConflictAutonomy } from "@/utils/conflictAutonomy";
import { defaultGunpowderEraEnabled } from "@/utils/gunpowderEra";
import { densityCellsForPoints, normalizeMapScope, resolveGridMapScope } from "@/utils/mapScope";
import { Biomes } from "./biomes";
import { Burgs } from "./burgs-generator";
import { buildClimateVariabilityOptions } from "./climateVariabilityOptions";
import { createGenerationRunContext, GENERATION_STAGES, runGenerationStage } from "./generationSteps";
import { generateGrid, type ScopedGridRequest, shouldRegenerateGrid } from "./grid-generator";
import { beginInitialLandUse } from "./landUse";
import { Military } from "./military-generator";
import { Names } from "./names-generator";
import { buildOceanCurrentClimateOptions } from "./oceanCurrentClimateCorrection";
import { normalizeOceanCurrentDynamics } from "./oceanCurrentDynamics";
import { resetTechnologyProgress } from "./technologyProgress";
import { culturesSetUsesFrontierSettlement, getThreatOptionDefaults } from "./threatProfiles";

/**
 * Preparing a map generation without DOM (docs/plan/dom-free-generation.md §4.1): the world's initial
 * values, the seed, the canvas size, the randomized request and the fresh grid. The browser reads what only
 * it has (the window size, the URL) and passes it in as a `GenerationEnvironment`; drawing and UI clean-up
 * stay with the caller. The order of the seeded `Math.random` draws is the order these functions run in.
 */

export interface GenerationEnvironment {
  /** The canvas size used when the request has no valid one (the browser: its window). */
  readonly defaultCanvasSize: { readonly mapWidth: number; readonly mapHeight: number };
  /** `?options=default`: every option is randomized, locks included. */
  readonly randomizeLocked?: boolean;
}

export interface GenerationPrepareRequest {
  /** The seed to use; a new one is made when missing. */
  seed?: string;
  /** A grid to use instead of generating one (Submap/Transform/heightmap editor). */
  graph?: Grid | null;
}

/** The values a world starts with before its first generation (they were main.ts module state). */
export function createInitialWorldValues(): Pick<
  WorldContext,
  "mapHistory" | "options" | "biomesData" | "nameBases"
> & {
  readonly style: { burgLabels: object; burgIcons: object; anchors: object };
} {
  const options = {
    winds: [...DEFAULT_WINDS],
    temperatureEquator: EARTH_TEMPERATURE_PRESET.equator,
    temperatureNorthPole: EARTH_TEMPERATURE_PRESET.northPole,
    temperatureSouthPole: EARTH_TEMPERATURE_PRESET.southPole,
    axialTilt: EARTH_AXIAL_TILT_DEG,
    stateLabelsMode: "auto",
    // Phase 0 compatibility baseline. Phase 1 makes this drive settlement placement.
    initialSettlementPattern: "standard" as const,
    biomeRegionProfile: "global" as const,
    volcanicSoilStrength: 50,
    ruralEcosystemDetail: "detailed" as const,
    winterLivestockSlaughter: "off" as const,
    ironDepositsPerState: 0.4,
    mineralDepositMode: "historical" as const,
    burgs: {
      groups: (safeParseJSON(readStoredOption("burg-groups") ?? "") as BurgGroup[] | null) || Burgs.getDefaultGroups()
    }
  };
  return {
    mapHistory: [],
    options: options as unknown as WorldContext["options"],
    style: { burgLabels: {}, burgIcons: {}, anchors: {} },
    biomesData: Biomes.getDefault(),
    nameBases: Names.getNameBases()
  };
}

/** Sets the world's seed and resets the seeded generators to it. */
export function applyGenerationSeed(seed: string): void {
  worldContext.seed = seed;
  generationRequestStore.getState().setRequest("seed", seed);
  Math.random = Alea(seed);
  initRng(seed);
}

/** The graph size for the requested canvas (the default when it has none). Callers resize view rects. */
export function applyCanvasSize(defaultCanvasSize: GenerationEnvironment["defaultCanvasSize"]): void {
  const request = generationRequestStore.getState();
  const canvasSize = isValidCanvasSize(request)
    ? { mapWidth: request.mapWidth, mapHeight: request.mapHeight }
    : { mapWidth: defaultCanvasSize.mapWidth, mapHeight: defaultCanvasSize.mapHeight };
  if (!isValidCanvasSize(request)) request.setRequests(canvasSize);
  const earthRegion = getEarthRegion(request.template);
  const graphSize = earthRegion
    ? earthRegionFitGraph(earthRegion, canvasSize.mapWidth, canvasSize.mapHeight)
    : { width: canvasSize.mapWidth, height: canvasSize.mapHeight };
  worldContext.graphWidth = graphSize.width;
  worldContext.graphHeight = graphSize.height;
}

/**
 * Shrinks the graph applyCanvasSize() just set to the Province/Islet scope, keeping the cell spacing of
 * a full map at the current density (src/utils/mapScope.ts). Returns the scoped grid request, or null on
 * the world scope. Callers resize view rects.
 */
export function applyGenerationMapScope(): ScopedGridRequest | null {
  const { mapScope, mapScopeCells, points } = generationRequestStore.getState();
  const resolved = resolveGridMapScope(
    normalizeMapScope(mapScope),
    mapScopeCells,
    densityCellsForPoints(points),
    worldContext.graphWidth,
    worldContext.graphHeight
  );
  if (!resolved) return null;
  worldContext.graphWidth = resolved.width;
  worldContext.graphHeight = resolved.height;
  return { cellsDesired: resolved.cellsDesired, scope: resolved.scope };
}

/**
 * The culture set's defaults for the settlement, danger and war options: fantasy sets use marches and
 * the threat profile; others keep the war disparity cap on. Locked values keep their lock in step.
 */
export function applyCultureSetDefaults(): void {
  const request = generationRequestStore.getState();
  const { culturesSet } = request;
  const isFantasy = culturesSetUsesFrontierSettlement(culturesSet);

  if (!isFantasy) {
    if (!locked("maxWarDisparityRatioEnabled") && !generationRequestStore.getState().maxWarDisparityRatioEnabled) {
      generationRequestStore.getState().setRequest("maxWarDisparityRatioEnabled", true);
    }
    if (!locked("maxWarDisparityRatio") && generationRequestStore.getState().maxWarDisparityRatio === 1) {
      generationRequestStore.getState().setRequest("maxWarDisparityRatio", 8);
    }
    return;
  }

  const threatDefaults = getThreatOptionDefaults(culturesSet);
  generationRequestStore.getState().setRequests({
    initialSettlementPattern: "marches",
    oikoumeneLandShare: 0.45,
    initialPopulationSaturation: 45,
    // Danger is on by default for fantasy sets but stays user-toggleable.
    // A lock keeps the stored choice; do not force it back on.
    ...(!locked("dangerEnabled") ? { dangerEnabled: true } : {}),
    fireSpiritsEnabled: true,
    gremlinsEnabled: true,
    ...(!locked("maxWarDisparityRatioEnabled") ? { maxWarDisparityRatioEnabled: false } : {}),
    ...(!locked("maxWarDisparityRatio") && generationRequestStore.getState().maxWarDisparityRatio === 1
      ? { maxWarDisparityRatio: 8 }
      : {}),
    ...(threatDefaults ?? {})
  });
  // Keep lock keys in sync with the new fantasy defaults when they were already locked.
  if (locked("initialSettlementPattern")) writeStoredOption("initialSettlementPattern", "marches");
  if (locked("oikoumeneLandShare")) writeStoredOption("oikoumeneLandShare", "0.45");
  if (locked("initialPopulationSaturation")) writeStoredOption("initialPopulationSaturation", "45");
  if (locked("fireSpiritsEnabled")) writeStoredOption("fireSpiritsEnabled", "true");
  if (locked("gremlinsEnabled")) writeStoredOption("gremlinsEnabled", "true");
  // Profiles no longer seed this mode. Paint ignores the saved value.
  // Keep the lock apply so a culture-set change does not clear an old locked key.
  if (threatDefaults?.threatCalculation && locked("threatCalculation")) {
    writeStoredOption("threatCalculation", threatDefaults.threatCalculation);
  }
}

/** Draws every unlocked option of the request (all of them with `randomizeLocked`), then the era. */
export function randomizeGenerationRequest(randomizeLocked = false): void {
  const randomize = randomizeLocked;
  const request = () => generationRequestStore.getState();

  if (randomize || !locked("points")) request().setRequests({ points: 4 });
  if (randomize || !locked("mapScope")) request().setRequests({ mapScope: "world" });
  if (randomize || !locked("template")) randomizeHeightmapTemplate();
  if (randomize || !locked("statesNumber")) request().setRequests({ statesNumber: Math.round(gauss(18, 5, 2, 30)) });
  if (randomize || !locked("provincesRatio"))
    request().setRequests({ provincesRatio: Math.round(gauss(20, 10, 20, 100)) });
  if (randomize || !locked("manors")) request().setRequests({ manors: 1000 });
  if (randomize || !locked("religionsNumber"))
    request().setRequests({ religionsNumber: Math.round(gauss(6, 3, 2, 10)) });
  if (randomize || !locked("sizeVariety")) request().setRequests({ sizeVariety: gauss(4, 2, 0, 10, 1) });
  if (randomize || !locked("growthRate")) request().setRequests({ growthRate: rn(1 + Math.random(), 1) });
  if (randomize || !locked("cultures")) request().setRequests({ cultures: Math.round(gauss(12, 3, 5, 30)) });
  if (randomize || !locked("culturesSet")) randomizeCultureSet();
  randomizeInitialSettlementOptions(randomize);

  generateEra();
}

function randomizeHeightmapTemplate(): void {
  const { templateRandomization } = generationRequestStore.getState();
  const template = rw(getHeightmapTemplateWeights(templateRandomization));
  generationRequestStore.getState().setRequest("template", template);
}

function randomizeCultureSet(): void {
  const sets: Record<string, number> = {
    world: 10,
    european: 10,
    oriental: 2,
    english: 5,
    antique: 3,
    highFantasy: 11,
    darkFantasy: 3,
    random: 1
  };
  const chosen = rw(sets);
  generationRequestStore.getState().setRequest("culturesSet", chosen);
  applyCultureSetDefaults();
}

/**
 * Culture-set defaults are applied before this step. Re-select settlement options
 * afterwards so an unlocked High/Dark Fantasy result does not permanently pin
 * subsequent landscapes to Marches and its 45% land share.
 */
function randomizeInitialSettlementOptions(randomize: boolean): void {
  const shouldRandomizePattern = randomize || !locked("initialSettlementPattern");
  const shouldRandomizeLandShare = randomize || !locked("oikoumeneLandShare");
  if (!shouldRandomizePattern && !shouldRandomizeLandShare) return;

  const options = generationRequestStore.getState();
  const initialSettlementPattern = shouldRandomizePattern
    ? randomInitialSettlementPattern()
    : options.initialSettlementPattern;
  const oikoumeneLandShare = shouldRandomizeLandShare
    ? getInitialSettlementPatternPreset(initialSettlementPattern).settledFootprint
    : options.oikoumeneLandShare;

  options.setRequests({ initialSettlementPattern, oikoumeneLandShare });
}

function randomInitialSettlementPattern(): InitialSettlementPattern {
  const patternWeights = Object.fromEntries(INITIAL_SETTLEMENT_PATTERN_PRESETS.map(({ id }) => [id, 1])) as Record<
    InitialSettlementPattern,
    number
  >;
  return rw(patternWeights) as InitialSettlementPattern;
}

function generateEra(): void {
  const store = generationRequestStore.getState();
  // The starting year falls within the map's historical period (HISTORICAL_PERIOD_YEARS).
  if (!readStoredOption("year")) {
    const [first, last] = HISTORICAL_PERIOD_YEARS[store.historicalPeriod] ?? HISTORICAL_PERIOD_YEARS.lateMedieval;
    store.setRequests({ year: rand(first, last) });
  }
  if (!readStoredOption("era"))
    store.setRequests({
      era: `${Names.getBaseShort(P(0.7) ? 1 : rand(worldContext.nameBases.length))} Era`
    });

  // Re-read after the conditional setRequests() calls above — `store` is a snapshot
  // taken before them, so store.year/era would still be the pre-randomization values.
  const { year, era } = generationRequestStore.getState();
  worldContext.options.year = year;
  worldContext.options.era = era;
  worldContext.options.eraShort = worldContext.options.era
    .split(" ")
    .map((w: string) => w[0].toUpperCase())
    .join("");
}

/**
 * The new map takes the request for the values only the map holds and the scale numbers, not the
 * values of the map shown before it (docs/plan/options-sections.md §12). The World Configurator and
 * Military Options store these when changed; the defaults stand in. Once per generation request:
 * edits made while reviewing a stage survive its restarts.
 */
export function writeStoredWorldRequests(): void {
  const storedNumber = (key: string): number | undefined => {
    const value = readStoredOption(key);
    return value !== null && value !== "" && Number.isFinite(+value) ? +value : undefined;
  };
  const winds = readStoredOption("winds")?.split(",").map(Number);
  const { options } = worldContext;
  options.winds =
    winds?.length === DEFAULT_WINDS.length && winds.every(Number.isFinite)
      ? (winds as typeof options.winds)
      : [...DEFAULT_WINDS];
  options.temperatureEquator = storedNumber("temperatureEquator") ?? EARTH_TEMPERATURE_PRESET.equator;
  options.temperatureNorthPole = storedNumber("temperatureNorthPole") ?? EARTH_TEMPERATURE_PRESET.northPole;
  options.temperatureSouthPole = storedNumber("temperatureSouthPole") ?? EARTH_TEMPERATURE_PRESET.southPole;
  options.axialTilt = storedNumber("axialTilt") ?? EARTH_AXIAL_TILT_DEG;
  const military = safeParseJSON(readStoredOption("military") ?? "");
  options.military = Array.isArray(military) ? military : Military.getDefaultOptions();
  // Map values with no request: the lock's value or the default (docs/plan/options-three-sections.md K3).
  writeStoredMapOptions(options);

  // An unlocked distance scale is drawn again by the map coordinates stage.
  const { distanceScale, populationRate, urbanization, urbanDensity } = generationRequestStore.getState();
  Object.assign(worldContext, { distanceScale, populationRate, urbanization, urbanDensity });
}

/** The request's values the map keeps, copied once the request is randomized. */
function writeRequestedWorldOptions(): void {
  const request = generationRequestStore.getState();
  const { options } = worldContext;
  options.gunpowderEraEnabled = request.gunpowderEraEnabled;
  options.initialFirearmsUnstocked = request.initialFirearmsUnstocked;
  options.historicalPeriod = request.historicalPeriod;
  options.forceIndustrialCultures = request.forceIndustrialCultures;
  options.conflictAutonomy = normalizeConflictAutonomy(request.conflictAutonomy);
  options.initialSettlementPattern = request.initialSettlementPattern;
  options.initialPolityRealmSize = request.initialPolityRealmSize;
  options.frontierStartMode = request.frontierStartMode;
  options.frontierPolitySpacing = request.frontierPolitySpacing;
  options.portCoastPlacement = request.portCoastPlacement;
  options.harbourQuayScope = request.harbourQuayScope;
  options.stateLabelsMode = request.stateLabelsMode;
  options.riverMouthAtCoast = true;
  options.harbourModel = true;
  options.biomeRegionProfile = request.biomeRegionProfile;
  options.volcanicSoilStrength = request.volcanicSoilStrength;
  options.climateVariability = buildClimateVariabilityOptions(request, request.year);
  options.oceanCurrentClimate = buildOceanCurrentClimateOptions(
    request.oceanCurrentClimateMode,
    request.oceanCurrentClimateStrength,
    request.template
  );
  options.oceanCurrentDynamics = normalizeOceanCurrentDynamics(request.oceanCurrentDynamics);
  options.ruralEcosystemDetail = request.ruralEcosystemDetail;
  options.winterLivestockSlaughter = request.winterLivestockSlaughter;
  options.economyRegionProfile = request.economyRegionProfile;
  options.economyStartMode = request.economyStartMode;
  options.moneyScaleBase = request.moneyScaleBase;
  options.startMoneyScale = request.startMoneyScale;
  options.ironDepositsPerState = request.ironDepositsPerState;
  options.mineralDepositMode = request.mineralDepositMode;
  writeRequestedMapOptions(options);
}

/**
 * Seeds, sizes and randomizes one generation attempt and gives it an empty pack and a grid. Returns the
 * request with the seed it used, so a restart of the attempt repeats it. Callers resize the view rects
 * (the graph size may change) and clear what they drew.
 */
export function prepareGeneration(
  request: GenerationPrepareRequest,
  environment: GenerationEnvironment
): GenerationPrepareRequest & { seed: string } {
  const { graph: precreatedGraph } = request;
  applyGenerationSeed(request.seed ?? generateSeed());

  applyCanvasSize(environment.defaultCanvasSize);
  randomizeGenerationRequest(environment.randomizeLocked ?? false);
  // After the randomization: an unlocked scope/density resets there before it shrinks the canvas.
  const scopedGrid = precreatedGraph ? null : applyGenerationMapScope();
  // An unset switch (the Military Options dialog stores it once the user changes it) follows the period.
  if (readStoredOption("gunpowderEraEnabled") === null)
    generationRequestStore
      .getState()
      .setRequest(
        "gunpowderEraEnabled",
        defaultGunpowderEraEnabled(generationRequestStore.getState().historicalPeriod)
      );
  writeRequestedWorldOptions();
  // Stages before initSimulationClock() already read settings (the grain ration of the subsistence capacity):
  // they take the new map's, not those of the map open before it (docs/plan/economy-region-profile.md L10).
  resetWorldSettingsFromHost(simulationContext);
  // Military.generate asks for the states' technologies before initSimulationClock() too: they are seeded then, for
  // this map's year, and not left over from the map before (docs/plan/technology-path-japan.md §2.4 B4).
  simulationContext.currentYear = worldContext.options.year ?? 0;
  resetTechnologyProgress();

  if (
    shouldRegenerateGrid(
      worldContext.grid,
      worldContext.seed,
      worldContext.graphWidth,
      worldContext.graphHeight,
      scopedGrid
    )
  ) {
    Object.keys(worldContext.grid).forEach(k => {
      delete (worldContext.grid as unknown as Record<string, unknown>)[k];
    });
    Object.assign(
      worldContext.grid,
      precreatedGraph || generateGrid(worldContext.seed, worldContext.graphWidth, worldContext.graphHeight, scopedGrid)
    );
  } else delete (worldContext.grid.cells as { h?: unknown }).h;

  Object.keys(worldContext.pack).forEach(k => {
    delete (worldContext.pack as unknown as Record<string, unknown>)[k];
  });
  worldContext.notes = [];
  // Clear project-bearing simulation slices immediately. Pack wipe leaves React
  // panels (e.g. FrontierStatusPanel) able to re-render before the late
  // initSimulationClock() at the end of generation; stale cull/frontier projects
  // would then index pack.states that no longer exist.
  delete simulationContext.landUse;
  beginInitialLandUse(worldContext);
  simulationContext.frontier = createEmptyFrontierSimulationState();
  simulationContext.wilderness = createEmptyWildernessEcologyState();
  resetExtensionStateSlices(simulationContext);
  resetSimulationBurgState(simulationContext);
  resetSimulationStateState(simulationContext);
  resetSimulationMilitaryState(simulationContext);
  // A run reports only its own messages (shown after the map is drawn).
  takeGenerationReports();
  return { ...request, seed: worldContext.seed };
}

/** The canvas a run without a window uses when the request has none (docs/plan/dom-free-generation.md §7 3.). */
export const HEADLESS_CANVAS_SIZE = { mapWidth: 1920, mapHeight: 1080 } as const;

/**
 * One whole generation without the stage review: the `world.generate` handler of a host without DOM.
 * The browser runs the same preparation and steps with its review in between (main.ts).
 */
export async function runWorldGeneration(
  request: GenerationPrepareRequest,
  environment: GenerationEnvironment = { defaultCanvasSize: HEADLESS_CANVAS_SIZE }
): Promise<void> {
  writeStoredWorldRequests();
  prepareGeneration(request, environment);
  const context = createGenerationRunContext({
    fixed: () => fixedGenerationValues(environment.randomizeLocked ?? false)
  });
  for (const stage of GENERATION_STAGES) await runGenerationStage(stage, context);
}
