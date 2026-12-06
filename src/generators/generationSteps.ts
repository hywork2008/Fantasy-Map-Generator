import { appServices } from "@/context/appServices";
import { simulationContext } from "@/context/simulationContext";
import { viewContext } from "@/context/viewContext";
import { worldContext } from "@/context/worldContext";
import { isFantasyCulturesSet } from "@/data/raceCivicStance";
import { applyLabTerrain } from "@/debug/riverPortLab/labOptions";
import { bindExtensionStateSlices } from "@/runtime/extensionStateSlices";
import { bindSimulationBurgState } from "@/runtime/simulationBurgState";
import { bindSimulationMilitaryState } from "@/runtime/simulationMilitaryState";
import { bindSimulationStateState } from "@/runtime/simulationStateState";
import { type SettlementGeometrySession, settlementGeometrySession } from "@/services/settlementGeometrySession";
import { mapSetting, writeRequestedMapOptions } from "@/simulation/mapOptions";
import {
  type FixedGenerationValues,
  type GenerationRequest,
  generationRequestStore
} from "@/state/generationRequestStore";
import type { WorldState } from "@/types/WorldState";
import { scopedStatesNumber } from "@/utils/mapScope";
import { Biomes } from "./biomes";
import { Burgs } from "./burgs-generator";
import { generateCaveSystems } from "./caveSystems";
import { rankCells } from "./cellRanking";
import { Cultures } from "./cultures-generator";
import { spawnDeepWorms } from "./deepWormEcology";
import { applyHistoricalWarScars } from "./demography-simulator";
import { addLakesInDeepDepressions, DEPRESSION_LAKES_OFF_LIMIT, openNearSeaLakes } from "./depressionLakes";
import { Dungeons } from "./dungeons-generator";
import { Features } from "./features";
import { initializeForestStock } from "./forestStock";
import { FrontierForts } from "./frontierFortsGenerator";
import { getPreferredDispersedFrontierStarts } from "./frontierStartPlacement";
import { ensureFuneralRemainsSeeded } from "./funeralRites";
import { measureGenerationStep, measureGenerationStepAsync } from "./generationProfiler";
import { HeightmapGenerator } from "./heightmap-generator";
import { Ice } from "./ice";
import { Lakes } from "./lakes";
import { LavaFlows } from "./lavaFlows";
import { calculateMapCoordinates, defineMapSize, type MapExtent } from "./mapCoordinates";
import { Markers } from "./markers-generator";
import { Military } from "./military-generator";
import { Names } from "./names-generator";
import { preloadOceanCurrentClimate } from "./oceanCurrentClimateCorrection";
import { OceanCurrents } from "./oceanCurrents";
import { reGraph } from "./pack-generator";
import { generatePrecipitation } from "./precipitation-generator";
import { Provinces } from "./provinces-generator";
import { Religions } from "./religions-generator";
import { Rivers } from "./river-generator";
import { Routes } from "./routes-generator";
import { advanceSeasonalClimate } from "./seasonalClimate";
import { seedDwarfHoldOikoumene, withDwarfMountainRegion } from "./seedDwarfHoldOikoumene";
import { applyInitialSettlementPattern } from "./settlementPattern";
import { States } from "./states-generator";
import { generateSubsistenceCapacity } from "./subsistenceCapacity";
import { calculateTemperatures } from "./temperature-generator";
import { Threats } from "./threats-generator";
import { initSimulationClock } from "./timeEngine";
import { establishVassalage } from "./vassalage";
import { assignWildLandTags } from "./wildLandTags";
import { Zones } from "./zones-generator";

/**
 * Map generation as a declared list of steps (docs/plan/upstream-architecture-adoption.md §4 U2).
 *
 * The order of `GENERATION_STEPS` is the order the generators run in, and it fixes how the seeded
 * `Math.random` is consumed: reordering steps changes generated maps. The stages are the pauses of
 * the stage review (Generation Progress); the review itself, the seed and the options belong to
 * the caller (`main.ts`). Steps draw nothing: the caller renders after a stage.
 */
export const GENERATION_STAGES = [
  "landscape-outline",
  "climate-and-waterways",
  "cultures-and-settlements",
  "realms-and-routes",
  "finish-the-world"
] as const;

export type GenerationStageId = (typeof GENERATION_STAGES)[number];

/** State one generation attempt passes between its steps. */
export interface GenerationRunContext {
  /**
   * The values the settings model fixed for this run (docs/plan/options-three-sections.md §3.2): a
   * `null` one is the generator's to decide. Read when the step runs.
   */
  readonly fixed: () => FixedGenerationValues;
  readonly geometrySession: SettlementGeometrySession;
  /** The world the generators read; taken again at the start of every stage. */
  state: WorldState;
  /** The map extent `defineMapSize` decided; `calculateMapCoordinates` reads it. */
  mapExtent?: MapExtent;
  /** The request read once after cultures expand; the settlement steps share it. */
  settlementOptions?: GenerationRequest;
  subterraneanDomains?: ReturnType<typeof generateCaveSystems>;
  dwarfHold?: ReturnType<typeof seedDwarfHoldOikoumene>;
  preferredFrontierStarts?: ReturnType<typeof getPreferredDispersedFrontierStarts>;
  settlementPattern?: ReturnType<typeof applyInitialSettlementPattern>;
}

export interface GenerationStep {
  /** Unique in the list. */
  id: string;
  stage: GenerationStageId;
  /** Profiler label (`generationProfiler`); defaults to `id`. `false`: not measured. */
  profile?: string | false;
  /** The step returns a promise to await (measured with `measureGenerationStepAsync`). */
  async?: true;
  /** The step and its measurement are skipped when this returns false. */
  when?: (context: GenerationRunContext) => boolean;
  run: (context: GenerationRunContext) => unknown;
}

const isStandardSettlement = () => worldContext.options.initialSettlementPattern === "standard";

export const GENERATION_STEPS: readonly GenerationStep[] = [
  // ─── landscape-outline ───
  {
    id: "HeightmapGenerator.generate",
    stage: "landscape-outline",
    async: true,
    run: async context => {
      worldContext.grid.cells.h = await HeightmapGenerator.generate(
        worldContext,
        viewContext,
        appServices,
        worldContext.grid,
        { precreatedVolcanism: context.fixed().precreatedVolcanism }
      );
    }
  },
  {
    // River-Port Lab (docs/plan/river-port-lab.md): sea border, drainage basin, inland lakes.
    id: "applyLabTerrain",
    stage: "landscape-outline",
    profile: false,
    run: () => applyLabTerrain(worldContext.grid, worldContext.grid.cells.h as Uint8Array)
  },
  { id: "Features.markupGrid", stage: "landscape-outline", run: () => Features.markupGrid() },
  {
    id: "addLakesInDeepDepressions",
    stage: "landscape-outline",
    run: () => addLakesInDeepDepressions(DEPRESSION_LAKES_OFF_LIMIT)
  },
  { id: "openNearSeaLakes", stage: "landscape-outline", run: openNearSeaLakes },
  { id: "reGraph", stage: "landscape-outline", run: reGraph },
  { id: "Features.markupPack", stage: "landscape-outline", run: () => Features.markupPack() },

  // ─── climate-and-waterways ───
  {
    id: "defineMapSize",
    stage: "climate-and-waterways",
    run: context => {
      context.mapExtent = defineMapSize(context.fixed());
    }
  },
  {
    id: "calculateMapCoordinates",
    stage: "climate-and-waterways",
    run: context => calculateMapCoordinates(context.mapExtent!)
  },
  {
    // Ocean currents read no temperature; solving them first lets calculateTemperatures() use
    // them (docs/plan/ocean-current-gyre-climate.md §5.1). waterTemp is advected afterwards.
    id: "OceanCurrents.solveFlow",
    stage: "climate-and-waterways",
    run: ({ state }) => OceanCurrents.solveFlow(worldContext, viewContext, appServices, state)
  },
  {
    // calculateTemperatures() reads the ocean-current raster synchronously.
    id: "preloadOceanCurrentClimate",
    stage: "climate-and-waterways",
    profile: false,
    async: true,
    run: () => preloadOceanCurrentClimate(worldContext.options)
  },
  { id: "calculateTemperatures", stage: "climate-and-waterways", run: calculateTemperatures },
  { id: "generatePrecipitation", stage: "climate-and-waterways", run: generatePrecipitation },
  {
    id: "OceanCurrents.advectWaterTemp",
    stage: "climate-and-waterways",
    run: ({ state }) => OceanCurrents.advectWaterTemp(worldContext, state)
  },
  {
    // Options → Generation "Enclosure calculation" may prefer the current-speed-based score
    // over the fixed-radius heuristic markupPack() already assigned; Rivers/Biomes/Features
    // below read pack.cells.enclosure, so this must run before them.
    id: "Features.applyOceanCurrentEnclosure",
    stage: "climate-and-waterways",
    run: () => Features.applyOceanCurrentEnclosure()
  },
  {
    id: "Rivers.generate",
    stage: "climate-and-waterways",
    run: ({ state }) => Rivers.generate(worldContext, viewContext, appServices, state)
  },
  {
    id: "LavaFlows.generate",
    stage: "climate-and-waterways",
    run: ({ state }) => LavaFlows.generate(worldContext, viewContext, appServices, state)
  },
  { id: "Biomes.define", stage: "climate-and-waterways", run: ({ state }) => Biomes.define(state) },
  { id: "Features.defineGroups", stage: "climate-and-waterways", run: () => Features.defineGroups() },
  {
    id: "Ice.generate",
    stage: "climate-and-waterways",
    run: ({ state }) => Ice.generate(worldContext, viewContext, appServices, state)
  },

  // ─── cultures-and-settlements ───
  {
    // Generation Settings stays editable while earlier stages are paused for review, so the
    // snapshot the caller took before the first stage can be stale (e.g. Frontier picked by
    // randomization, then switched back to Standard). Settlement options are first consumed from here on.
    id: "syncSettlementOptions",
    stage: "cultures-and-settlements",
    profile: false,
    run: () => {
      const liveOptions = generationRequestStore.getState();
      worldContext.options.initialSettlementPattern = liveOptions.initialSettlementPattern;
      worldContext.options.initialPolityRealmSize = liveOptions.initialPolityRealmSize;
      worldContext.options.frontierStartMode = liveOptions.frontierStartMode;
      worldContext.options.frontierPolitySpacing = liveOptions.frontierPolitySpacing;
      worldContext.options.forceIndustrialCultures = liveOptions.forceIndustrialCultures;
      // The culture set and its fantasy switches are also editable during the review.
      writeRequestedMapOptions(worldContext.options, liveOptions);
    }
  },
  {
    id: "Threats.generate",
    stage: "cultures-and-settlements",
    run: ({ state }) => Threats.generate(worldContext, viewContext, appServices, state)
  },
  { id: "rankCells", stage: "cultures-and-settlements", run: () => rankCells() },
  {
    id: "generateSubsistenceCapacity",
    stage: "cultures-and-settlements",
    run: () => generateSubsistenceCapacity(worldContext)
  },
  {
    // Underground realm Phase 1 (docs/plan/underground-realm-and-supernatural-areas.md §3.1,
    // §3.3): cave systems must exist before Cultures.generate/expand so a Dwarf culture's
    // territory can be moved into one below, and non-Fantasy maps skip it entirely (empty
    // domains ⇒ every downstream reader treats it like a legacy save).
    id: "generateCaveSystems",
    stage: "cultures-and-settlements",
    when: () => isFantasyCulturesSet(mapSetting("culturesSet", worldContext)),
    run: context => {
      context.subterraneanDomains = generateCaveSystems(
        worldContext.seed,
        worldContext.pack.cells,
        worldContext.biomesData
      );
    }
  },
  {
    id: "subterraneanDomains",
    stage: "cultures-and-settlements",
    profile: false,
    run: context => {
      worldContext.pack.subterraneanDomains = context.subterraneanDomains ?? [];
    }
  },
  {
    // Phase 4 (docs §4.3a): Deep Worms are ordinary Monsters confined to underground domain
    // cells, so the generic danger field + player/threat-cull-job pipeline picks them up with
    // no further wiring. Spawned right after cave systems exist, before anything (Cultures'
    // expansion cost, Settlement Foundation's danger suitability) reads `cells.danger`.
    id: "Threats.appendMonstersAndRebuildDanger",
    stage: "cultures-and-settlements",
    run: context =>
      Threats.appendMonstersAndRebuildDanger(
        worldContext,
        spawnDeepWorms(context.subterraneanDomains ?? [], (worldContext.pack.monsters?.length ?? 0) + 1)
      )
  },
  {
    id: "Cultures.generate",
    stage: "cultures-and-settlements",
    run: ({ state }) => Cultures.generate(worldContext, viewContext, appServices, state)
  },
  { id: "Cultures.expand", stage: "cultures-and-settlements", run: ({ state }) => Cultures.expand(state) },
  {
    id: "readSettlementOptions",
    stage: "cultures-and-settlements",
    profile: false,
    run: context => {
      context.settlementOptions = generationRequestStore.getState();
    }
  },
  {
    // Phase 2 (docs §3.4): claims the best cave system for the Dwarf culture and computes its
    // underground food-web capacity, before Settlement Foundation runs below. `dwarfHold` is
    // spliced into the Foundation plan after it is built (§7.3 — must not wait until
    // Burgs.generate the way the Giant precedent does, or frontier/marches get a one-cell
    // Dwarf enclave with no capital).
    id: "seedDwarfHoldOikoumene",
    stage: "cultures-and-settlements",
    run: context => {
      const options = context.settlementOptions!;
      context.dwarfHold = seedDwarfHoldOikoumene(
        worldContext,
        mapSetting("culturesSet", worldContext),
        options.initialPopulationSaturation / 100
      );
    }
  },
  {
    id: "getPreferredDispersedFrontierStarts",
    stage: "cultures-and-settlements",
    when: ({ settlementOptions }) =>
      settlementOptions!.initialSettlementPattern === "frontier" &&
      settlementOptions!.frontierPolitySpacing === "dispersed",
    run: context => {
      const options = context.settlementOptions!;
      context.preferredFrontierStarts = getPreferredDispersedFrontierStarts({
        pack: worldContext.pack,
        realmSize: options.initialPolityRealmSize,
        polityCount: scopedStatesNumber(worldContext.grid, options.statesNumber),
        startMode: options.frontierStartMode,
        climate: { temperature: worldContext.grid.cells.temp, precipitation: worldContext.grid.cells.prec }
      });
    }
  },
  {
    id: "applyInitialSettlementPattern",
    stage: "cultures-and-settlements",
    run: context => {
      const options = context.settlementOptions!;
      context.settlementPattern = applyInitialSettlementPattern(
        worldContext.pack.cells,
        worldContext.options.initialSettlementPattern,
        options.initialPopulationSaturation / 100,
        Math.random,
        {
          temperature: worldContext.grid.cells.temp,
          precipitation: worldContext.grid.cells.prec,
          features: worldContext.pack.features
        },
        scopedStatesNumber(worldContext.grid, options.statesNumber),
        options.oikoumeneLandShare,
        options.frontierPolitySpacing,
        options.frontierStartMode,
        context.preferredFrontierStarts?.cells,
        context.preferredFrontierStarts?.landmassOrder
      );
    }
  },
  {
    id: "settlementFoundation",
    stage: "cultures-and-settlements",
    profile: false,
    run: ({ settlementPattern, dwarfHold }) => {
      if (settlementPattern?.plan)
        worldContext.pack.settlementFoundation = withDwarfMountainRegion(settlementPattern.plan, dwarfHold ?? null);
      else delete worldContext.pack.settlementFoundation;
    }
  },
  {
    id: "Burgs.generate",
    stage: "cultures-and-settlements",
    run: ({ state }) => Burgs.generate(worldContext, viewContext, appServices, state, { deferShift: true })
  },
  {
    id: "Burgs.shiftAsync",
    stage: "cultures-and-settlements",
    async: true,
    run: ({ geometrySession }) => Burgs.shiftAsync({ geometrySession })
  },

  // ─── realms-and-routes ───
  {
    // Non-standard settlement patterns route first, so states form along the roads.
    id: "Routes.generate(beforeStates)",
    stage: "realms-and-routes",
    profile: "Routes.generate",
    when: () => !isStandardSettlement(),
    run: ({ state }) => Routes.generate(worldContext, viewContext, appServices, state)
  },
  {
    id: "States.generate",
    stage: "realms-and-routes",
    run: ({ state }) => States.generate(worldContext, viewContext, appServices, state)
  },
  {
    id: "Burgs.shiftAsync(connected)",
    stage: "realms-and-routes",
    async: true,
    run: ({ geometrySession }) => Burgs.shiftAsync({ connectStateLandmasses: true, geometrySession })
  },
  {
    id: "Routes.generate",
    stage: "realms-and-routes",
    run: ({ state }) => Routes.generate(worldContext, viewContext, appServices, state)
  },
  {
    id: "Religions.generate",
    stage: "realms-and-routes",
    run: ({ state }) => Religions.generate(worldContext, viewContext, appServices, state)
  },
  {
    id: "Burgs.specify",
    stage: "realms-and-routes",
    run: ({ state }) => Burgs.specify(worldContext, viewContext, appServices, state)
  },
  { id: "States.collectStatistics", stage: "realms-and-routes", run: ({ state }) => States.collectStatistics(state) },
  { id: "States.defineStateForms", stage: "realms-and-routes", run: ({ state }) => States.defineStateForms(state) },
  {
    // Phase 3: classify unclaimed land after politics are painted.
    id: "assignWildLandTags",
    stage: "realms-and-routes",
    run: () => assignWildLandTags(worldContext.pack.cells)
  },
  {
    id: "Provinces.generate",
    stage: "realms-and-routes",
    run: ({ state }) => Provinces.generate(worldContext, viewContext, appServices, state)
  },
  { id: "Provinces.getPoles", stage: "realms-and-routes", run: ({ state }) => Provinces.getPoles(state) },
  {
    id: "Rivers.specify",
    stage: "realms-and-routes",
    run: ({ state }) => Rivers.specify(worldContext, viewContext, appServices, state)
  },
  { id: "Lakes.defineNames", stage: "realms-and-routes", run: ({ state }) => Lakes.defineNames(state) },

  // ─── finish-the-world ───
  {
    id: "Military.generate",
    stage: "finish-the-world",
    run: ({ state }) => Military.generate(worldContext, viewContext, appServices, state)
  },
  {
    id: "establishVassalage",
    stage: "finish-the-world",
    run: () => establishVassalage(worldContext.pack, worldContext.populationRate)
  },
  {
    id: "FrontierForts.generate",
    stage: "finish-the-world",
    run: ({ state }) => FrontierForts.generate(worldContext, viewContext, appServices, state)
  },
  {
    id: "Markers.generate",
    stage: "finish-the-world",
    run: ({ state }) => Markers.generate(worldContext, viewContext, appServices, state)
  },
  {
    // High Fantasy dungeon sites (boss + treasure); after markers so icons share the layer.
    id: "Dungeons.generate",
    stage: "finish-the-world",
    run: () => Dungeons.generate(worldContext, { year: worldContext.options.year ?? 0 })
  },
  {
    id: "Zones.generate",
    stage: "finish-the-world",
    run: ({ state }) => Zones.generate(worldContext, viewContext, appServices, state)
  },
  {
    // The graph's compatibility adapters are already installed by reGraph().
    // Seed the simulation-owned timber stock only after Biomes has assigned
    // each cell's static forest capacity and settlement generation has finished.
    id: "initializeForestStock",
    stage: "finish-the-world",
    run: () => initializeForestStock(worldContext.pack.cells)
  },
  { id: "initSimulationClock", stage: "finish-the-world", run: initSimulationClock },
  { id: "ensureFuneralRemainsSeeded", stage: "finish-the-world", run: ensureFuneralRemainsSeeded },
  {
    id: "advanceSeasonalClimate",
    stage: "finish-the-world",
    run: () => advanceSeasonalClimate({ world: worldContext, simulation: simulationContext })
  },
  {
    id: "bindSimulationState",
    stage: "finish-the-world",
    run: () => {
      bindSimulationBurgState(worldContext, simulationContext);
      bindSimulationStateState(worldContext, simulationContext);
      bindSimulationMilitaryState(worldContext, simulationContext);
      bindExtensionStateSlices(worldContext, simulationContext);
    }
  },
  { id: "applyHistoricalWarScars", stage: "finish-the-world", run: applyHistoricalWarScars },
  {
    id: "Threats.appendCasualtyNotes",
    stage: "finish-the-world",
    run: () => Threats.appendCasualtyNotes(worldContext)
  },
  {
    id: "Names.getMapName",
    stage: "finish-the-world",
    run: context => {
      // The name is a map value (docs/plan/options-sections.md §7 1.): a locked one is the request's,
      // otherwise a new one (the request's when no name base can make one). The request is not changed.
      const fixed = context.fixed().mapName;
      worldContext.options.mapName = fixed ?? Names.getMapName() ?? generationRequestStore.getState().mapName;
    }
  },
  {
    id: "mapId",
    stage: "finish-the-world",
    profile: false,
    run: () => {
      if (!worldContext.mapId) worldContext.mapId = Date.now();
    }
  }
];

function readWorldState(): WorldState {
  const { pack, grid, seed, options, nameBases, biomesData, notes } = worldContext;
  return { pack, grid, seed, options, nameBases, biomesData, notes } as WorldState;
}

/** A fresh context for one generation attempt; create it after the seed and options are set. */
export function createGenerationRunContext(options: { fixed: () => FixedGenerationValues }): GenerationRunContext {
  return {
    fixed: options.fixed,
    geometrySession: settlementGeometrySession(worldContext),
    state: readWorldState()
  };
}

/** Runs the steps of one stage in order. Synchronous steps are not awaited, so no task can interleave. */
export async function runGenerationStage(stage: GenerationStageId, context: GenerationRunContext): Promise<void> {
  context.state = readWorldState();
  for (const step of GENERATION_STEPS) {
    if (step.stage !== stage) continue;
    if (step.when && !step.when(context)) continue;
    const run = () => step.run(context);
    const label = step.profile ?? step.id;
    if (step.async) {
      if (label === false) await run();
      else await measureGenerationStepAsync(label, async () => run());
    } else if (label === false) run();
    else measureGenerationStep(label, run);
  }
}
