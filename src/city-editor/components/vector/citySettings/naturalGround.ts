import { resolveVectorSettlementGroup } from "@/city-editor/generators/vector/generation/settlementGroup";
import type { ForestSettings } from "@/city-editor/types/contracts/forest";
import type { GenerationSettings } from "@/city-editor/types/generation";

/** Whether the city is a fort laid on natural ground (docs/plan/ce-meshless-natural-fort-terrain.md §8): not one whose
 * terrain is turned off, or chosen by a template. */
export function isOnNaturalGround(settings: GenerationSettings): boolean {
  const { mode, fortTerrain = "auto", terrainField } = settings;
  return (
    mode !== "terrain" &&
    resolveVectorSettlementGroup(settings) === "fort" &&
    fortTerrain !== "off" &&
    (fortTerrain !== "auto" || !terrainField?.template || terrainField.template === "cells")
  );
}

/** The forest mode a city is generated with while none is chosen: Terrain mode and a fort's natural ground grow their
 * woodland by default (`applyTerrainWoodland`), a town none. */
export function defaultForestMode(settings: GenerationSettings): ForestSettings["mode"] {
  return settings.mode === "terrain" || isOnNaturalGround(settings) ? "surroundings" : "legacy";
}
