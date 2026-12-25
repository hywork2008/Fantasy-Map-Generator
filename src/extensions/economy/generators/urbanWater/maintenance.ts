import { rn } from "@/extensions/hostUtils";
import type { WaterSanitationTier } from "../urbanWaterTypes";
import { clamp01 } from "./waterMath";

/** Annual maintenance cash need for the installed tier and clogging. */
export function annualMaintenanceNeed(args: {
  tier: WaterSanitationTier;
  people: number;
  clogging: number;
  product: number;
}): number {
  const { tier, people, clogging, product } = args;
  if (tier <= 0) {
    // Individual handling still needs well / cesspit labor.
    return rn(Math.max(2, people * 0.0004 + product * 0.005), 2);
  }
  const base = people * (0.0012 + tier * 0.0009) + product * (0.01 + tier * 0.004);
  return rn(base * (1 + clogging * 0.75), 2);
}

/**
 * Update maintenance condition and clogging from paid coverage and demand deficits.
 * Pure; used by settle and tests.
 */
export function applyMaintenanceYear(args: {
  maintenanceCondition: number;
  clogging: number;
  coverage: number;
  stormDeficit: number;
  wasteDeficit: number;
  tier: WaterSanitationTier;
}): { maintenanceCondition: number; clogging: number } {
  const { coverage, stormDeficit, wasteDeficit, tier } = args;
  let { maintenanceCondition, clogging } = args;

  // Paid maintenance repairs structure; underfunding decays it.
  maintenanceCondition = clamp01(maintenanceCondition + (coverage - 0.55) * 0.12 + (tier >= 2 ? 0.01 : 0));
  if (coverage < 0.4) maintenanceCondition = clamp01(maintenanceCondition - (0.4 - coverage) * 0.1);

  // Deficits and neglect clog channels; good maintenance digs them out.
  const clogPressure = stormDeficit * 0.2 + wasteDeficit * 0.25 + (1 - coverage) * 0.12;
  const unclog = coverage * 0.18 + (tier >= 2 ? 0.03 : 0);
  clogging = clamp01(clogging + clogPressure - unclog);

  // Catastrophic neglect slowly undermines higher tiers' effective operation via condition.
  if (coverage < 0.15 && tier >= 2) {
    maintenanceCondition = clamp01(maintenanceCondition - 0.04);
  }

  return {
    maintenanceCondition: rn(maintenanceCondition, 4),
    clogging: rn(clogging, 4)
  };
}
