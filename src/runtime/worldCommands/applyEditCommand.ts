import { initializeBurgMorphology, moveBurg, patchBurg, removeBurg } from "./burgs";
import { assignCells } from "./cellAssignment";
import { importChronicle } from "./chronicle";
import type { CommandTarget } from "./commandTarget";
import type { LegacyMutationOutcome } from "./commit";
import { removeEntity } from "./entityRemoval";
import { moveFeatureVertex, patchFeature } from "./features";
import { patchMapOptions } from "./mapOptions";
import {
  createMarker,
  invertMarkerFlags,
  moveMarker,
  patchMarker,
  removeMarker,
  removeUnlockedMarkers
} from "./markers";
import { patchPresentation } from "./presentation";
import { moveRegiment } from "./regiments";
import { patchReligion } from "./religions";
import { clearRivers, createRiver, patchRiver, removeRiver, replaceRiverGeometry, setRiverFlux } from "./rivers";
import { createRoute, patchRoute, removeRoute, replaceRoutePoints } from "./routes";
import { mergeStates, patchState, removeState } from "./states";
import type { EditCommand } from "./worldCommand";
import { createZone, patchZone, removeZone } from "./zones";

/** Applies one edit to the live world and returns its result with the topics it changed. */
export function applyEditCommand(target: CommandTarget, command: EditCommand): LegacyMutationOutcome<unknown> {
  const { world, simulation, presentation } = target;
  switch (command.type) {
    case "map.options.patch":
      return patchMapOptions(world, command.payload);
    case "presentation.patch":
      return patchPresentation(presentation, command.payload);
    case "marker.move":
      return moveMarker(world, command.payload);
    case "marker.create":
      return createMarker(world, command.payload);
    case "marker.patch":
      return patchMarker(world, command.payload);
    case "marker.invertFlags":
      return invertMarkerFlags(world, command.payload);
    case "marker.remove":
      return removeMarker(target, command.payload);
    case "marker.removeUnlocked":
      return removeUnlockedMarkers(target);
    case "burg.move":
      return moveBurg(world, command.payload);
    case "burg.morphology.initialize":
      return initializeBurgMorphology(world, simulation, command.payload);
    case "burg.patch":
      return patchBurg(world, command.payload);
    case "burg.remove":
      return removeBurg(target, command.payload);
    case "zone.create":
      return createZone(world, command.payload);
    case "zone.patch":
      return patchZone(world, command.payload);
    case "zone.remove":
      return removeZone(target, command.payload);
    case "state.patch":
      return patchState(world, command.payload);
    case "religion.patch":
      return patchReligion(world, command.payload);
    case "chronicle.import":
      return importChronicle(target, command.payload);
    case "cells.assign":
      return assignCells(world, command.payload);
    case "state.remove":
      return removeState(target, command.payload);
    case "state.merge":
      return mergeStates(target, command.payload);
    case "entity.remove":
      return removeEntity(target, command.payload);
    case "route.patch":
      return patchRoute(world, command.payload);
    case "route.create":
      return createRoute(world, command.payload);
    case "route.remove":
      return removeRoute(target, command.payload);
    case "route.replacePoints":
      return replaceRoutePoints(world, command.payload);
    case "river.patch":
      return patchRiver(world, command.payload);
    case "river.replaceGeometry":
      return replaceRiverGeometry(world, command.payload);
    case "river.create":
      return createRiver(world, command.payload);
    case "river.setFlux":
      return setRiverFlux(world, command.payload);
    case "river.remove":
      return removeRiver(target, command.payload);
    case "river.clear":
      return clearRivers(target);
    case "feature.patch":
      return patchFeature(world, command.payload);
    case "feature.vertexMove":
      return moveFeatureVertex(world, command.payload);
    default:
      return moveRegiment(world, command.payload);
  }
}
