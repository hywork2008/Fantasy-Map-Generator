import { worldContext } from "@/context/worldContext";
import { measureGenerationStep } from "@/generators/generationProfiler";
import { initializeSettlementLandUse, isInitialLandUsePending } from "@/generators/landUse";
import { refreshEstimatedSubsistenceCapacity } from "@/generators/subsistenceCapacity";
// Its listener of the same event (the frontier budgets) runs first, as it did before this one moved here.
import "@/generators/timeEngine";
import { simEvents } from "./events";
import { isSimulationExtensionEnabled } from "./extensionEnablement";

/**
 * The world's data work once the map-ready tasks finished (docs/plan/dom-free-generation.md §4.1, G3).
 * It was a `document` listener in main.ts, so a run without DOM skipped it and saved a different world.
 */
simEvents.addEventListener("fmg:map-ready-tasks-completed", () =>
  measureGenerationStep("map-ready-completed", () => {
    // Economy publishes its own result; OFF uses the independently calibrated host estimate.
    // The pending mark is per world and dropped by the world teardown, so a map loaded before the generated
    // one finished its map-ready tasks is not given an estimated land use (world-teardown.md §9).
    if (isInitialLandUsePending(worldContext))
      measureGenerationStep("initializeSettlementLandUse", () =>
        initializeSettlementLandUse(worldContext, worldContext.options.year ?? 0)
      );
    if (!isSimulationExtensionEnabled("economy"))
      measureGenerationStep("refreshEstimatedSubsistenceCapacity", () =>
        refreshEstimatedSubsistenceCapacity(worldContext)
      );
  })
);

/** Gives a generated world its id and records it in the map history (the browser's history of this tab). */
export function recordGeneratedMap(history: WorldHistory, template: string): void {
  worldContext.mapId = Date.now();
  history.push({
    seed: worldContext.seed,
    width: worldContext.graphWidth,
    height: worldContext.graphHeight,
    template,
    created: worldContext.mapId
  });
}

type WorldHistory = typeof worldContext.mapHistory;
