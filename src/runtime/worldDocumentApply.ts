import { restoreRngFromSimulation } from "@/context/appServices";
import type { SimulationContext } from "@/context/simulationContext";
import type { WorldContext } from "@/context/worldContext";
import { bindExtensionStateSlices } from "./extensionStateSlices";
import type { PresentationData } from "./presentationData";
import { bindSimulationBurgState } from "./simulationBurgState";
import { bindSimulationCellColumns } from "./simulationCellColumns";
import { bindSimulationMilitaryState } from "./simulationMilitaryState";
import { bindSimulationStateState } from "./simulationStateState";
import type { WorldDocument } from "./worldArchive";

/** Writes a document into the live world in place, so every reference to the world stays valid. */
export function applyWorldDocument(
  world: WorldContext,
  simulation: SimulationContext,
  presentation: PresentationData,
  document: WorldDocument
): void {
  const currentPack = world.pack as unknown as Record<string, unknown>;
  const currentGrid = world.grid as unknown as Record<string, unknown>;
  const nextWorld = document.world as unknown as Record<string, unknown>;
  const nextPack = nextWorld.pack as Record<string, unknown>;
  const nextGrid = nextWorld.grid as Record<string, unknown>;
  if (!nextPack || !nextGrid) throw new Error("world.replace requires pack and grid data");

  for (const key of Object.keys(world)) {
    if (key !== "pack" && key !== "grid") delete (world as unknown as Record<string, unknown>)[key];
  }
  Object.assign(world, nextWorld);
  world.pack = currentPack as unknown as typeof world.pack;
  world.grid = currentGrid as unknown as typeof world.grid;
  replaceRecordInPlace(currentPack, nextPack);
  replaceRecordInPlace(currentGrid, nextGrid);
  replaceRecordInPlace(
    simulation as unknown as Record<string, unknown>,
    document.simulation as unknown as Record<string, unknown>
  );
  // Archive map payloads intentionally omit the legacy pack.cells mirrors.
  // Recreate their accessors only after the simulation-owned arrays are live.
  bindSimulationCellColumns(world, simulation);
  bindSimulationBurgState(world, simulation);
  bindSimulationStateState(world, simulation);
  bindSimulationMilitaryState(world, simulation);
  bindExtensionStateSlices(world, simulation);
  // Older archives omit simulation.rng; materialise from the map seed then install.
  const seed = typeof world.seed === "string" && world.seed.length > 0 ? world.seed : "0";
  restoreRngFromSimulation(seed, simulation);
  replaceRecordInPlace(presentation.styles, document.presentation.styles);
  replaceRecordInPlace(presentation.activeLayers, document.presentation.activeLayers);
  replaceRecordInPlace(presentation.labels, document.presentation.labels);
  replaceRecordInPlace(presentation.overlays, document.presentation.overlays);
  presentation.layerOrder.splice(0, presentation.layerOrder.length, ...document.presentation.layerOrder);
  presentation.stylePreset = document.presentation.stylePreset ?? presentation.stylePreset;
}

function replaceRecordInPlace(target: Record<string, unknown>, source: Record<string, unknown>): void {
  for (const key of Object.keys(target)) delete target[key];
  Object.assign(target, source);
}
