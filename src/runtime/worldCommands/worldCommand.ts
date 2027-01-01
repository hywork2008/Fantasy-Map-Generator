import type { InitializeBurgMorphologyCommand, MoveBurgCommand, PatchBurgCommand, RemoveBurgCommand } from "./burgs";
import type { AssignCellsCommand } from "./cellAssignment";
import type { ImportChronicleCommand } from "./chronicle";
import type { LegacyMutationCommand } from "./commit";
import type { RemoveEntityCommand } from "./entityRemoval";
import type { ExtensionCommand } from "./extensionCommands";
import type { MoveFeatureVertexCommand, PatchFeatureCommand } from "./features";
import type { ImportGeoJsonCommand } from "./geoJsonImport";
import type { FinalizeHeightmapCommand } from "./heightmapCommands";
import type { PatchMapOptionsCommand } from "./mapOptions";
import type {
  CreateMarkerCommand,
  InvertMarkerFlagsCommand,
  MoveMarkerCommand,
  PatchMarkerCommand,
  RemoveMarkerCommand,
  RemoveUnlockedMarkersCommand
} from "./markers";
import type { PresentationPatchCommand } from "./presentation";
import type { MoveRegimentCommand } from "./regiments";
import type { PatchReligionCommand } from "./religions";
import type {
  ClearRiversCommand,
  CreateRiverCommand,
  PatchRiverCommand,
  RemoveRiverCommand,
  ReplaceRiverGeometryCommand,
  SetRiverFluxCommand
} from "./rivers";
import type { CreateRouteCommand, PatchRouteCommand, RemoveRouteCommand, ReplaceRoutePointsCommand } from "./routes";
import type { AdvanceSimulationCommand, StepDayCommand } from "./simulationCommands";
import type { MergeStatesCommand, PatchStateCommand, RemoveStateCommand } from "./states";
import type { GenerateWorldCommand, ReplaceWorldCommand } from "./worldReplacement";
import type { CreateZoneCommand, PatchZoneCommand, RemoveZoneCommand } from "./zones";

export type PositionCommand =
  | MoveMarkerCommand
  | CreateMarkerCommand
  | PatchMarkerCommand
  | InvertMarkerFlagsCommand
  | RemoveMarkerCommand
  | RemoveUnlockedMarkersCommand
  | MoveBurgCommand
  | PatchBurgCommand
  | InitializeBurgMorphologyCommand
  | RemoveBurgCommand
  | CreateZoneCommand
  | PatchZoneCommand
  | RemoveZoneCommand
  | PatchStateCommand
  | PatchReligionCommand
  | MoveRegimentCommand;

export type WorldCommand<T> =
  | LegacyMutationCommand<T>
  | ExtensionCommand
  | AdvanceSimulationCommand
  | StepDayCommand
  | FinalizeHeightmapCommand
  | ImportGeoJsonCommand
  | PositionCommand
  | AssignCellsCommand
  | RemoveStateCommand
  | MergeStatesCommand
  | RemoveEntityCommand
  | ImportChronicleCommand
  | PatchRouteCommand
  | CreateRouteCommand
  | RemoveRouteCommand
  | ReplaceRoutePointsCommand
  | PatchRiverCommand
  | ReplaceRiverGeometryCommand
  | CreateRiverCommand
  | SetRiverFluxCommand
  | RemoveRiverCommand
  | ClearRiversCommand
  | PatchFeatureCommand
  | MoveFeatureVertexCommand
  | PatchMapOptionsCommand
  | PresentationPatchCommand
  | ReplaceWorldCommand
  | GenerateWorldCommand;

/** The commands that edit records of the world; the rest replace it or run a registered handler. */
export type EditCommand = Exclude<
  WorldCommand<unknown>,
  | LegacyMutationCommand<unknown>
  | ExtensionCommand
  | AdvanceSimulationCommand
  | StepDayCommand
  | FinalizeHeightmapCommand
  | ImportGeoJsonCommand
  | ReplaceWorldCommand
  | GenerateWorldCommand
>;
