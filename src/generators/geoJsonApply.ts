/**
 * Applies a planned GeoJSON import to the live map (docs/plan/geojson-importer.md §6): new states, their towns,
 * provinces, relations, roads and armies take the place of the old ones. Runs inside the runtime command
 * `world.importGeoJson`; `simulation/geoJsonImport.ts` wraps it with the extensions' rebuild and the rollback.
 */
import Alea from "alea";
import { appServices } from "@/context/appServices";
import { createEmptyFrontierSimulationState, simulationContext } from "@/context/simulationContext";
import { viewContext } from "@/context/viewContext";
import { type WorldContext, worldContext } from "@/context/worldContext";
import { bindSimulationBurgState } from "@/runtime/simulationBurgState";
import { bindSimulationMilitaryState } from "@/runtime/simulationMilitaryState";
import { bindSimulationStateState } from "@/runtime/simulationStateState";
import type { GeoJsonImportHandler } from "@/runtime/worldCommands/geoJsonImport";
import { registerGeoJsonImportHandler } from "@/runtime/worldRuntime";
import { updateAllBurgWaterAccess } from "@/services/burgWaterAccess";
import { markerNoteId, nextMarkerId } from "@/services/mapMarkerApi";
import type { GeoJsonApplyIssue, GeoJsonApplyRequest, GeoJsonApplyResult } from "@/types/geoJsonApply";
import type { WorldState } from "@/types/WorldState";
import { specifyImportedBurgs } from "./burgs/specifyImportedBurgs";
import { FrontierForts } from "./frontierFortsGenerator";
import { applyProvinces, applyRelations, applyStates, colorStates } from "./geoJsonApplyStates";
import { applyTowns } from "./geoJsonApplyTowns";
import { populateAllIndependentBurgs } from "./independentBurgGovernance";
import { Military } from "./military-generator";
import { resetPopulationLossTracker } from "./populationLossTracker";
import { Routes } from "./routes-generator";
import { addMissingStateLanguages } from "./stateLanguages";
import { States } from "./states-generator";
import { resetTechnologyProgress, seedTechnologyStartProfile } from "./technologyProgress";
import { syncSimulationClockFromOptions } from "./timeEngine";
import { establishVassalage } from "./vassalage";
import { assignWildLandTags } from "./wildLandTags";

const DEFAULT_MARKER_ICON = "📍";

/** Forgets what the simulation holds by the old states' numbers; the new states start without a past. */
function resetStateRecords(): void {
  simulationContext.states = {};
  simulationContext.military = {};
  simulationContext.intelligence = {};
  simulationContext.strategicGoals = {};
  simulationContext.navalTechBonus = {};
  simulationContext.frontier = createEmptyFrontierSimulationState(worldContext.pack.cells.i.length);
  simulationContext.wilderness.cullProjects = {};
  resetPopulationLossTracker();
  resetTechnologyProgress();
}

function applyMarkers(world: WorldContext, { document, plan }: GeoJsonApplyRequest): number[] {
  return document.markers.map((parsed, index) => {
    const place = plan.markers[index];
    if (!place) return 0;
    const i = nextMarkerId(world.pack.markers);
    const { cell, x, y } = place;
    world.pack.markers.push({
      i,
      type: parsed.type ?? "imported",
      icon: parsed.icon ?? DEFAULT_MARKER_ICON,
      cell,
      x,
      y
    });
    world.notes.push({ id: markerNoteId(i), name: parsed.name, legend: parsed.legend ?? parsed.name });
    return i;
  });
}

function applyImport(world: WorldContext, request: GeoJsonApplyRequest): GeoJsonApplyResult {
  const { document, plan, options } = request;
  const { pack } = world;
  const { cells } = pack;
  if (plan.states.owner.length !== cells.i.length) throw new Error("world.importGeoJson has a plan for another map");
  const issues: GeoJsonApplyIssue[] = [];
  Math.random = Alea(`${world.seed}-geojson`);

  if (document.year !== undefined) {
    world.options.year = document.year;
    if (document.historicalPeriod) world.options.historicalPeriod = document.historicalPeriod;
    syncSimulationClockFromOptions();
  }
  // Before the extensions' rebuild, which gives the towns their people and jobs by this setting.
  if (options.enableTownMigration && document.towns.some(town => (town.population ?? town.fmgPopulation) !== undefined))
    world.options.ruralUrbanMigration = "megacity";

  // The new states take the numbers after the old ones' (applyStates); one without land takes none.
  const placed = new Set(plan.states.owner);
  let nextId = pack.states.length;
  const stateIds = document.states.map((_, index) => (placed.has(index + 1) ? nextId++ : 0));
  cells.state = Uint16Array.from(plan.states.owner, owner => (owner ? stateIds[owner - 1] : 0));

  resetStateRecords();
  world.notes = world.notes.filter(note => !/^(state|province|regiment)\d/.test(note.id));
  if (pack.languageWorld) pack.languageWorld.states = [];
  // Roads and harbours lead to towns that may be gone.
  for (const key of ["harbours", "harbourSiting", "harbourLanes", "bankRoutes", "prunedRoutes"] as const)
    delete pack[key];
  pack.routes = [];

  const names = document.states.map(({ name }) => name);
  const towns = applyTowns(world, request, stateIds, names, issues);
  applyStates(world, request, stateIds, towns.capitals, issues);
  addMissingStateLanguages(pack);
  // The generators' own view of the world: the arrays above are new.
  const worldState = {
    pack,
    grid: world.grid,
    seed: world.seed,
    options: world.options,
    nameBases: world.nameBases,
    biomesData: world.biomesData,
    notes: world.notes
  } as WorldState;
  States.worldContext = world;
  States.getPoles(worldState);
  States.findNeighbors(world);
  colorStates(world);
  applyRelations(world, request, stateIds);

  Routes.generate(world, viewContext, appServices, worldState);
  specifyImportedBurgs(world, towns.imported);
  updateAllBurgWaterAccess(pack);
  States.collectStatistics(worldState);
  populateAllIndependentBurgs(world);
  const provinces = applyProvinces(world, worldState, request, stateIds, towns.ids);
  assignWildLandTags(cells);

  seedTechnologyStartProfile(simulationContext.currentYear);
  if (options.generateMilitary) {
    Military.generate(world, viewContext, appServices, worldState);
    establishVassalage(pack, world.populationRate);
  } else for (const state of pack.states) if (state.i && !state.removed) state.military = [];
  FrontierForts.generate(world, viewContext, appServices, worldState);
  const markers = applyMarkers(world, request);

  bindSimulationBurgState(world, simulationContext);
  bindSimulationStateState(world, simulationContext);
  bindSimulationMilitaryState(world, simulationContext);
  return { states: stateIds, provinces, towns: towns.ids, markers, foundedCapitals: towns.foundedCapitals, issues };
}

const handler: GeoJsonImportHandler = request => ({
  result: applyImport(worldContext, request),
  topics: [
    "map.identity",
    "map.politics",
    "map.settlements",
    "map.networks",
    "map.annotations",
    "simulation.clock",
    "simulation.cells",
    "simulation.states",
    "simulation.burgs",
    "simulation.military"
  ]
});

registerGeoJsonImportHandler(handler);
