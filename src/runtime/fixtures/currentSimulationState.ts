import JSZip from "jszip";
import {
  createEmptyFrontierSimulationState,
  createEmptyFuneralSimulationState,
  createEmptyPopulationLossState,
  createEmptyWildernessEcologyState,
  type SimulationContext
} from "@/context/simulationContext";
import { createEmptyTechnologySimulationState } from "@/generators/technologyTypes";
import { createSimulationRngState } from "../simulationRng";

/**
 * Test fixture: the simulation state every live world carries and the archive validator requires
 * (load-migration.md M7). Tests that build a partial SimulationContext by hand spread their own
 * values over it. `cellCount` sizes the frontier stage column to the test's pack.cells.i.
 */
export function withCurrentSimulationState<T extends Partial<SimulationContext>>(
  simulation: T,
  cellCount = 0,
  seed = "test-seed"
): SimulationContext {
  return {
    rng: createSimulationRngState(seed),
    populationLoss: createEmptyPopulationLossState(),
    funeral: createEmptyFuneralSimulationState(),
    navalTechBonus: {},
    frontier: createEmptyFrontierSimulationState(cellCount),
    wilderness: createEmptyWildernessEcologyState(),
    technology: createEmptyTechnologySimulationState(),
    ...simulation
  } as SimulationContext;
}

/**
 * Test fixture: rewrites one JSON file of an encoded `.fmg` archive, to make an archive in an
 * older shape than the current encoder (which validates, so it cannot write one) produces.
 */
export async function rewriteArchiveJson(
  archive: Blob,
  path: "map/world.json" | "simulation/core.json" | "presentation.json",
  rewrite: (value: Record<string, unknown>) => void
): Promise<Blob> {
  const zip = await JSZip.loadAsync(await archive.arrayBuffer());
  const file = zip.file(path);
  if (!file) throw new Error(`test archive has no ${path}`);
  const value = JSON.parse(await file.async("text")) as Record<string, unknown>;
  rewrite(value);
  zip.file(path, JSON.stringify(value));
  return zip.generateAsync({ type: "blob", compression: "DEFLATE" });
}
