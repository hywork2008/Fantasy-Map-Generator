/**
 * The share of the iron goods a people asks, and of the farm tools' shortfall labour it bears, by its state's stage of
 * `ironToolsAndDraftAnimals` (docs/plan/iron-distribution.md §5 J-1 option D1, §5 J-1.8). No economy imports, so the
 * land use (developmentPotential.ts) reads it without an import cycle; the markets' shares are in ironToolsDemand.ts.
 */

import { getPeriodStartStage, getTechnologyStage, IRON_TOOLS_TECHNOLOGY_ID } from "@/generators/technologyProgress";
import type { TechnologyStage } from "@/generators/technologyTypes";
import { getMarketSettings } from "@/simulation/marketSettings";

export function getIronToolsDemandShareForStage(stage: TechnologyStage): number {
  if (stage === "adopted" || stage === "diffused") return 1;
  const settings = getMarketSettings();
  if (stage === "demonstrated") return Math.max(0, Math.min(1, settings.ironToolsDemonstratedDemandShare));
  if (stage === "known") return Math.max(0, Math.min(1, settings.ironToolsKnownDemandShare));
  return 0;
}

/** The share for a state's people; state 0 (no state) reads the map's period. */
export function getIronToolsDemandShareForState(stateId: number): number {
  const stage = stateId
    ? getTechnologyStage(IRON_TOOLS_TECHNOLOGY_ID, stateId)
    : getPeriodStartStage(IRON_TOOLS_TECHNOLOGY_ID);
  return getIronToolsDemandShareForStage(stage);
}
