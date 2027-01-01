import { type SimulationContext, simulationContext } from "@/context/simulationContext";
import { type WorldContext, worldContext } from "@/context/worldContext";
import { withFrozenClimateInputs } from "@/generators/climateInputScope";
import type { Marker, Zone } from "@/types/models";
import type { UrbanMorphologyProfile } from "@/types/urbanMorphology";
import { LegacyWorldRuntime, type WorldRuntime } from "./legacyWorldRuntime";
import {
  createPresentationData,
  type PresentationData,
  type PresentationPatch,
  presentationData
} from "./presentationData";
import type { MoveBurgRequest, PatchBurgRequest, RemoveBurgRequest, RemoveBurgResult } from "./worldCommands/burgs";
import type { AssignCellsRequest } from "./worldCommands/cellAssignment";
import type { ImportChronicleRequest } from "./worldCommands/chronicle";
import type { LegacyMutationOutcome, WorldCommit } from "./worldCommands/commit";
import type { RemoveEntityRequest, RemoveEntityResult } from "./worldCommands/entityRemoval";
import type { ExtensionCommandRequest } from "./worldCommands/extensionCommands";
import type { FeaturePatchRequest, MoveFeatureVertexRequest } from "./worldCommands/features";
import type { GeoJsonImportHandler } from "./worldCommands/geoJsonImport";
import type { FinalizeHeightmapRequest, HeightmapFinalizeHandler } from "./worldCommands/heightmapCommands";
import type { MapOptionsPatch } from "./worldCommands/mapOptions";
import type {
  CreateMarkerRequest,
  InvertMarkerFlagsRequest,
  MoveMarkerRequest,
  PatchMarkerRequest,
  RemoveMarkerRequest
} from "./worldCommands/markers";
import type { MoveRegimentRequest } from "./worldCommands/regiments";
import type { PatchReligionRequest } from "./worldCommands/religions";
import type {
  ClearRiversResult,
  CreateRiverRequest,
  RemoveRiverRequest,
  RemoveRiverResult,
  ReplaceRiverGeometryRequest,
  RiverPatchRequest,
  SetRiverFluxRequest
} from "./worldCommands/rivers";
import type {
  CreateRouteRequest,
  RemoveRouteRequest,
  ReplaceRoutePointsRequest,
  RoutePatchRequest
} from "./worldCommands/routes";
import type {
  AdvanceSimulationRequest,
  SimulationAdvanceHandler,
  SimulationStepDayHandler,
  SimulationStepResult
} from "./worldCommands/simulationCommands";
import type {
  MergeStatesRequest,
  MergeStatesResult,
  PatchStateRequest,
  RemoveStateRequest,
  RemoveStateResult
} from "./worldCommands/states";
import type { GenerateRequest, GenerateWorldResult, WorldGenerateHandler } from "./worldCommands/worldReplacement";
import type { CreateZoneRequest, PatchZoneRequest, RemoveZoneRequest } from "./worldCommands/zones";

export type { ExtensionStateSliceSpec } from "./extensionStateSliceRegistry";
export type { WorldReadView, WorldRuntime } from "./legacyWorldRuntime";
export type {
  BurgFacility,
  InitializeBurgMorphologyCommand,
  MoveBurgCommand,
  MoveBurgRequest,
  PatchBurgCommand,
  PatchBurgRequest,
  RemoveBurgCommand,
  RemoveBurgRequest,
  RemoveBurgResult
} from "./worldCommands/burgs";
export { BURG_FACILITIES } from "./worldCommands/burgs";
export type {
  AssignCellsCommand,
  AssignCellsRequest,
  CellAssignment,
  CellAssignmentField
} from "./worldCommands/cellAssignment";
export type { ImportChronicleCommand, ImportChronicleRequest } from "./worldCommands/chronicle";
export type { CoreRemoval, CoreRemovalHandler } from "./worldCommands/commandTarget";
export type {
  LegacyMutationCommand,
  LegacyMutationOutcome,
  TopicChange,
  WorldChangeSet,
  WorldCommit
} from "./worldCommands/commit";
export type {
  RemovableEntityKind,
  RemoveEntityCommand,
  RemoveEntityRequest,
  RemoveEntityResult
} from "./worldCommands/entityRemoval";
export type {
  ExtensionCommand,
  ExtensionCommandDefinition,
  ExtensionCommandRequest
} from "./worldCommands/extensionCommands";
export type {
  FeaturePatchRequest,
  MoveFeatureVertexCommand,
  MoveFeatureVertexRequest,
  PatchFeatureCommand
} from "./worldCommands/features";
export type { GeoJsonImportHandler, ImportGeoJsonCommand } from "./worldCommands/geoJsonImport";
export type {
  FinalizeHeightmapCommand,
  FinalizeHeightmapRequest,
  HeightmapFinalizeHandler,
  HeightmapFinalizeMode
} from "./worldCommands/heightmapCommands";
export type { MapOptionsPatch, MapScaleKey, PatchMapOptionsCommand } from "./worldCommands/mapOptions";
export type {
  CreateMarkerCommand,
  CreateMarkerRequest,
  InvertMarkerFlagsCommand,
  InvertMarkerFlagsRequest,
  MoveMarkerCommand,
  MoveMarkerRequest,
  PatchMarkerCommand,
  PatchMarkerRequest,
  RemoveMarkerCommand,
  RemoveMarkerRequest,
  RemoveUnlockedMarkersCommand
} from "./worldCommands/markers";
export type { PresentationPatchCommand } from "./worldCommands/presentation";
export type { MoveRegimentCommand, MoveRegimentRequest } from "./worldCommands/regiments";
export type { PatchReligionCommand, PatchReligionRequest } from "./worldCommands/religions";
export type {
  ClearRiversCommand,
  ClearRiversResult,
  CreateRiverCommand,
  CreateRiverRequest,
  PatchRiverCommand,
  RemoveRiverCommand,
  RemoveRiverRequest,
  RemoveRiverResult,
  ReplaceRiverGeometryCommand,
  ReplaceRiverGeometryRequest,
  RiverPatchRequest,
  SetRiverFluxCommand,
  SetRiverFluxRequest
} from "./worldCommands/rivers";
export type {
  CreateRouteCommand,
  CreateRouteRequest,
  PatchRouteCommand,
  RemoveRouteCommand,
  RemoveRouteRequest,
  ReplaceRoutePointsCommand,
  ReplaceRoutePointsRequest,
  RoutePatchRequest
} from "./worldCommands/routes";
export type {
  AdvanceSimulationCommand,
  AdvanceSimulationRequest,
  SimulationAdvanceHandler,
  SimulationStepDayHandler,
  SimulationStepResult,
  StepDayCommand,
  StepDayRequest
} from "./worldCommands/simulationCommands";
export type {
  MergeStatesCommand,
  MergeStatesRequest,
  MergeStatesResult,
  PatchStateCommand,
  PatchStateRequest,
  RegimentMerge,
  RemoveStateCommand,
  RemoveStateRequest,
  RemoveStateResult
} from "./worldCommands/states";
export type { PositionCommand, WorldCommand } from "./worldCommands/worldCommand";
export type {
  GenerateRequest,
  GenerateWorldCommand,
  GenerateWorldResult,
  ReplaceWorldCommand,
  WorldGenerateHandler
} from "./worldCommands/worldReplacement";
export { FULL_REPLACE_TOPICS } from "./worldCommands/worldReplacement";
export type {
  CreateZoneCommand,
  CreateZoneRequest,
  PatchZoneCommand,
  PatchZoneRequest,
  RemoveZoneCommand,
  RemoveZoneRequest
} from "./worldCommands/zones";

/**
 * The public entry of the world runtime: its one instance and a function for each command. The commands
 * are in `worldCommands/`, the runtime itself is `legacyWorldRuntime.ts`.
 */

export function createWorldRuntime(
  world: WorldContext,
  simulation: SimulationContext,
  presentation: PresentationData = createPresentationData()
): WorldRuntime {
  return new LegacyWorldRuntime(world, simulation, presentation);
}

/** The one runtime instance for the current in-memory world. */
export const worldRuntime = createWorldRuntime(worldContext, simulationContext, presentationData);

/**
 * Transitional private mutation bridge. Existing synchronous writers use this
 * until they have a first-class typed command implementation.
 */
export function legacyMutation<T>(execute: () => LegacyMutationOutcome<T>): WorldCommit<T> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "legacy.mutation", execute });
}

/** Dispatches a registered extension command through the host's commit seam. */
export function dispatchExtensionCommand(request: ExtensionCommandRequest): WorldCommit<unknown> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "extension.command", payload: request });
}

/** Registers the current synchronous simulation implementation with the runtime. */
export function registerSimulationAdvanceHandler(handler: SimulationAdvanceHandler): () => void {
  return worldRuntime.registerSimulationAdvanceHandler(handler);
}

/** Registers the one-day step implementation behind `simulation.stepDay`. */
export function registerSimulationStepDayHandler(handler: SimulationStepDayHandler): () => void {
  return worldRuntime.registerSimulationStepDayHandler(handler);
}

/**
 * Dispatches one canonical calendar day through `simulation.stepDay`, or a `days`-long stride
 * when Advance Time is running with a coarser tick (docs/plan/advance-time-history-mode.md §4).
 */
export function stepDaySimulation(days = 1): WorldCommit<SimulationStepResult> | null {
  // The step and its finalizers (economy settlement) never edit terrain or climate settings, so
  // climate caches validate once per step instead of once per read.
  return withFrozenClimateInputs(() => {
    const commit = (worldRuntime as LegacyWorldRuntime).execute<SimulationStepResult>(
      days === 1 ? { type: "simulation.stepDay" } : { type: "simulation.stepDay", payload: { days } }
    );
    if (commit) for (const finalize of [...dayFinalizers]) finalize();
    return commit;
  });
}

const dayFinalizers = new Set<() => void>();

/**
 * Runs `finalize` after every committed day, before the next day starts, so work an extension
 * defers out of the day's systems (Economy's production settlement) lands on its own day in a
 * multi-day advance too (docs/plan/ce-roadside-growth-observation.md §2.2).
 */
export function registerDayFinalizer(finalize: () => void): () => void {
  dayFinalizers.add(finalize);
  return () => dayFinalizers.delete(finalize);
}

/** Dispatches one compatibility simulation step through the named command seam. */
export function advanceSimulation(request: AdvanceSimulationRequest): WorldCommit<void> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "simulation.advance", payload: request });
}

export function registerHeightmapFinalizeHandler(handler: HeightmapFinalizeHandler): () => void {
  return worldRuntime.registerHeightmapFinalizeHandler(handler);
}

/** Registers the generators' side of `world.importGeoJson`. */
export function registerGeoJsonImportHandler(handler: GeoJsonImportHandler): () => void {
  return worldRuntime.registerGeoJsonImportHandler(handler);
}

export function finalizeHeightmap(request: FinalizeHeightmapRequest): WorldCommit<readonly number[]> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "heightmap.finalize", payload: request });
}

/** Registers the host map-generation pipeline behind `world.generate`. */
export function registerWorldGenerateHandler(handler: WorldGenerateHandler): () => void {
  return worldRuntime.registerWorldGenerateHandler(handler);
}

/** Dispatches full map generation through the staged `world.generate` command. */
export function dispatchWorldGenerate(request: GenerateRequest = {}): Promise<WorldCommit<GenerateWorldResult> | null> {
  return worldRuntime.dispatch({ type: "world.generate", payload: request });
}

/** Phase 2 compatibility commands for bounded, ID-addressed position edits. */
export function moveMarker(request: MoveMarkerRequest): WorldCommit<void> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "marker.move", payload: request });
}

export function createMarker(request: CreateMarkerRequest): WorldCommit<Marker> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "marker.create", payload: request });
}

/** Phase 5 commands for marker overview edits and note cascades. */
export function patchMarker(request: PatchMarkerRequest): WorldCommit<void> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "marker.patch", payload: request });
}

export function invertMarkerFlags(request: InvertMarkerFlagsRequest): WorldCommit<void> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "marker.invertFlags", payload: request });
}

export function removeMarker(
  request: RemoveMarkerRequest
): WorldCommit<{ removedMarkerIds: readonly number[] }> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "marker.remove", payload: request });
}

export function removeUnlockedMarkers(): WorldCommit<{ removedMarkerIds: readonly number[] }> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "marker.removeUnlocked" });
}

export function moveBurg(request: MoveBurgRequest): WorldCommit<void> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "burg.move", payload: request });
}

/** Commits non-positional burg editor fields through the settlement topic. */
export function patchBurg(request: PatchBurgRequest): WorldCommit<void> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "burg.patch", payload: request });
}

/** Removes a non-capital burg and its associated note through the settlement command seam. */
export function removeBurg(request: RemoveBurgRequest): WorldCommit<RemoveBurgResult> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "burg.remove", payload: request });
}

export function createZone(request: CreateZoneRequest): WorldCommit<Zone> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "zone.create", payload: request });
}

export function patchZone(request: PatchZoneRequest): WorldCommit<void> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "zone.patch", payload: request });
}

export function removeZone(request: RemoveZoneRequest): WorldCommit<void> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "zone.remove", payload: request });
}

export function patchState(request: PatchStateRequest): WorldCommit<void> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "state.patch", payload: request });
}

/** Commits religion metadata through the political map topic. */
export function patchReligion(request: PatchReligionRequest): WorldCommit<void> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "religion.patch", payload: request });
}

/** Puts an imported chronicle in the Relations history and the war records. */
export function importChronicle(request: ImportChronicleRequest): WorldCommit<void> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "chronicle.import", payload: request });
}

export function moveRegiment(request: MoveRegimentRequest): WorldCommit<void> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "regiment.move", payload: request });
}

/** Phase 5 command for atomic state / province / culture / religion cell ownership edits. */
export function assignCells(request: AssignCellsRequest): WorldCommit<{ changedCellIds: readonly number[] }> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "cells.assign", payload: request });
}

/** Phase 5 command for the data cascade of a state deletion. */
export function removeState(request: RemoveStateRequest): WorldCommit<RemoveStateResult> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "state.remove", payload: request });
}

/** Phase 5 command for the data cascade of merging states. */
export function mergeStates(request: MergeStatesRequest): WorldCommit<MergeStatesResult> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "state.merge", payload: request });
}

/** Phase 5 command for province / culture / religion deletion cascades. */
export function removeEntity(request: RemoveEntityRequest): WorldCommit<RemoveEntityResult> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "entity.remove", payload: request });
}

/** Phase 5 commands for route metadata and topology changes. */
export function patchRoute(request: RoutePatchRequest): WorldCommit<void> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "route.patch", payload: request });
}

export function createRouteCommand(request: CreateRouteRequest): WorldCommit<void> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "route.create", payload: request });
}

export function removeRouteCommand(request: RemoveRouteRequest): WorldCommit<void> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "route.remove", payload: request });
}

/** Phase 5 command for route control-point edits. */
export function replaceRoutePoints(request: ReplaceRoutePointsRequest): WorldCommit<void> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "route.replacePoints", payload: request });
}

/** Phase 5 command for river metadata and width changes. */
export function patchRiver(request: RiverPatchRequest): WorldCommit<void> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "river.patch", payload: request });
}

/** Phase 5 command for river control-point geometry edits. */
export function replaceRiverGeometry(request: ReplaceRiverGeometryRequest): WorldCommit<void> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "river.replaceGeometry", payload: request });
}

/** Creates a fully specified river and claims only currently unowned river cells. */
export function createRiverCommand(request: CreateRiverRequest): WorldCommit<void> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "river.create", payload: request });
}

/** Updates a river-creator flux value through the network topic. */
export function setRiverFlux(request: SetRiverFluxRequest): WorldCommit<void> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "river.setFlux", payload: request });
}

/** Removes a river and its tributaries through the network command seam. */
export function removeRiver(request: RemoveRiverRequest): WorldCommit<RemoveRiverResult> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "river.remove", payload: request });
}

/** Removes every river while resetting its owned cell columns in the same commit. */
export function clearRivers(): WorldCommit<ClearRiversResult> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "river.clear" });
}

/** Phase 5 command for persisted lake / coastline feature metadata. */
export function patchFeature(request: FeaturePatchRequest): WorldCommit<void> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "feature.patch", payload: request });
}

/** Phase 5 command for lake / coastline vertex geometry edits. */
export function moveFeatureVertex(request: MoveFeatureVertexRequest): WorldCommit<void> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "feature.vertexMove", payload: request });
}

/** Live edit of map options and world scale (docs/plan/options-sections.md O3). */
export function patchMapOptions(patch: MapOptionsPatch): WorldCommit<void> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "map.options.patch", payload: patch });
}

/** Phase 3 command for persisted style and layer-visibility changes. */
export function patchPresentation(patch: PresentationPatch): WorldCommit<void> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({ type: "presentation.patch", payload: patch });
}

/** Initializes lore once, through the archive/rollback-owned simulation command. */
export function initializeBurgMorphology(burgId: number, profile: UrbanMorphologyProfile): WorldCommit<void> | null {
  return (worldRuntime as LegacyWorldRuntime).execute({
    type: "burg.morphology.initialize",
    payload: { burgId, profile }
  });
}

export type { DataTopic } from "./worldTopics";
