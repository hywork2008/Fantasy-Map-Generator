import { resolveVectorSettlementGroup } from "@/city-editor/generators/vector/generation/settlementGroup";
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

/** Whether a fort stands in the woods of its natural ground (`applyTerrainWoodland`): one with no land cover of its
 * own. */
export const keepsNaturalWoods = (settings: GenerationSettings): boolean =>
  isOnNaturalGround(settings) && !settings.landCover;
