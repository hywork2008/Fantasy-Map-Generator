/** The fixed facts of the 16 actions: category, labour, base cost, duration and cooldown. */

import type { GovernanceActionId } from "../governanceTypes";
import type { GovernanceActionCategory, GovernanceActionOptions, GovernanceLaborMode } from "./actionTypes";

export const MILL_MULTURE_PRESETS = {
  lenient: 0.042,
  customary: 0.0625,
  heavy: 0.083
} as const;

export const INFRASTRUCTURE_ACTIONS = new Set<GovernanceActionId>([
  "build_levee",
  "build_irrigation",
  "dig_drainage",
  "urban_sanitation_roads"
]);

export const ACTION_CATEGORIES: Readonly<Record<GovernanceActionId, GovernanceActionCategory>> = {
  build_levee: "disaster_public",
  build_irrigation: "disaster_public",
  dig_drainage: "disaster_public",
  granary_relief: "disaster_public",
  urban_sanitation_roads: "disaster_public",
  chartered_assart: "reclamation",
  forced_reclamation: "reclamation",
  agtech_patronage: "reclamation",
  grant_market_charter: "economic_privilege",
  set_banality_mill: "economic_privilege",
  levy_extra_tallage: "economic_privilege",
  set_rent_and_remission: "tax_labor_forest",
  set_corvee_commutation: "tax_labor_forest",
  set_forest_policy: "tax_labor_forest",
  patrol_and_fortify: "security_justice",
  set_manorial_justice: "security_justice"
};

export const ACTION_SUPPORTS_LABOR_MODE = new Set<GovernanceActionId>([
  "build_levee",
  "build_irrigation",
  "dig_drainage",
  "urban_sanitation_roads"
]);

export function getBaseCostAndDuration(
  actionId: GovernanceActionId,
  laborMode: GovernanceLaborMode,
  options: GovernanceActionOptions
): { baseCost: number; durationMonths: number; cooldownMonths: number } {
  switch (actionId) {
    case "build_levee":
      return { baseCost: laborMode === "corvee" ? 10 : 35, durationMonths: 6, cooldownMonths: 0 };
    case "build_irrigation":
      return { baseCost: laborMode === "corvee" ? 9 : 30, durationMonths: 6, cooldownMonths: 0 };
    case "dig_drainage":
      return { baseCost: laborMode === "corvee" ? 7 : 24, durationMonths: 4, cooldownMonths: 0 };
    case "granary_relief":
      return { baseCost: options.granaryMode === "release" ? 0 : 18, durationMonths: 0, cooldownMonths: 0 };
    case "urban_sanitation_roads":
      return { baseCost: laborMode === "corvee" ? 8 : 28, durationMonths: 4, cooldownMonths: 0 };
    case "chartered_assart":
      return { baseCost: 20, durationMonths: 12, cooldownMonths: 0 };
    case "forced_reclamation":
      return { baseCost: 6, durationMonths: 9, cooldownMonths: 0 };
    case "agtech_patronage":
      return { baseCost: 22, durationMonths: 3, cooldownMonths: 0 };
    case "grant_market_charter":
      return { baseCost: options.autonomyCharter ? 30 : 20, durationMonths: 3, cooldownMonths: 60 };
    case "set_banality_mill":
      return { baseCost: 0, durationMonths: 0, cooldownMonths: 12 };
    case "levy_extra_tallage":
      return { baseCost: 0, durationMonths: 0, cooldownMonths: 24 };
    case "set_rent_and_remission":
      return { baseCost: 0, durationMonths: 0, cooldownMonths: 0 };
    case "set_corvee_commutation":
      return { baseCost: 0, durationMonths: 0, cooldownMonths: 0 };
    case "set_forest_policy":
      return { baseCost: 0, durationMonths: 0, cooldownMonths: 0 };
    case "patrol_and_fortify":
      return { baseCost: 18, durationMonths: 3, cooldownMonths: 12 };
    case "set_manorial_justice":
      return { baseCost: 0, durationMonths: 0, cooldownMonths: 12 };
  }
}
