import type { WorldContext } from "@/context/worldContext";
import { createDefaultRaces } from "@/data/races";
import { simulationView } from "@/simulation/viewPort";
import { generationRequestStore } from "@/state/generationRequestStore";
import type { PackedGraph } from "@/types/PackedGraph";
import { WARN } from "@/utils/debug";
import { capScopedCount } from "@/utils/mapScope";

/** How many cultures the map takes, or `null` when it has too few livable cells for any. */
export function resolveCultureCount(world: WorldContext, populated: number): number | null {
  const requested = generationRequestStore.getState().cultures;
  let count = Math.min(requested, 100);
  // Province/Islet scope: a culture or two even on a handful of livable cells.
  const scope = world.grid.scope;
  if (scope) count = capScopedCount(scope, "cultures", count, populated);
  if (scope ? count : populated >= count * 25) return count;

  count = scope ? 0 : Math.floor(populated / 50);
  if (!count) return null;

  WARN && console.warn(`Not enough populated cells (${populated}). Will generate only ${count} cultures`);
  simulationView.report({
    title: { key: "messages.culturesGenerator.extremeClimate" },
    message: { key: "messages.culturesGenerator.fewPopulatedCells", values: { populated, count, requested } }
  });
  return count;
}

/** Leaves the whole map to the wildlands and tells the user why. */
export function leaveMapToWildlands(pack: PackedGraph, cultureIds: Uint16Array): void {
  WARN && console.warn(`There are no populated cells. Cannot generate cultures`);
  pack.cultures = [{ name: "Wildlands", i: 0, base: 1, shield: "round" }];
  pack.cells.culture = cultureIds;

  pack.races = createDefaultRaces();
  simulationView.report({
    title: { key: "messages.culturesGenerator.extremeClimate" },
    message: { key: "messages.culturesGenerator.noPopulatedCells" }
  });
}
