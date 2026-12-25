/**
 * Urban water and sanitation (Phase 1–4).
 *
 * Owns simulation.extensions.economy.urbanWaterSystems and writes the host
 * civic score `burg.sanitation` (0–100).
 *
 * Phase 1: geography, demand, flood/mud/odor, cultural weights.
 * Phase 2: demand-signal-driven public works, maintenance vs construction, clogging.
 * Phase 3: institutions, organic pathways, intake/outfall mixing, river pollution.
 * Phase 4: waterLifting / municipalSanitation / sanitaryEngineering stocks,
 * tier 4–5 works, separate foul-water routes, interstate pollution compensation.
 *
 * This file keeps the public entry and the order of the steps; each step is in `urbanWater/`.
 *
 * Design: docs/plan/urban-water-and-sanitation-system.md §4–8, §11.
 */

import {
  ANNUAL_GATE,
  getSimulationYear,
  getUrbanWaterSystems,
  getWorldContext,
  setAnnualGateYear,
  settleAnnualOnce,
  setUrbanWaterSystems
} from "@/extensions/economy/economyContext";
import { getRegionalSchemeConnectedBurgIds } from "./regionalWaterAuthority";
import { settleAnnualBurg } from "./urbanWater/annualSettlement";
import { ambientTemperatureForBurg, cultureTypeForBurg } from "./urbanWater/burgReadings";
import {
  rollupProvinceAndStateCivicScores,
  sanitationScoreFromSystem,
  waterSecurityScoreFromSystem
} from "./urbanWater/civicScores";
import { computeUrbanWaterSystem } from "./urbanWater/computeSystem";
import { giantRomanWaterworksSeed, modernWaterworksGenerationSeed } from "./urbanWater/generationSeeds";
import { geographyOfBurg } from "./urbanWater/geography";
import { applyPollutionDiplomacy } from "./urbanWater/pollutionDiplomacy";
import { applyRiverPollutionExternalities } from "./urbanWater/riverPollution";
import { actualUrbanPeople } from "./urbanWater/waterMath";
import type { UrbanWaterSystem } from "./urbanWaterTypes";

export { sanitationScoreFromSystem, waterSecurityScoreFromSystem } from "./urbanWater/civicScores";
export { initialTier, tierBaseCapacities } from "./urbanWater/civicWaterworks";
export { computeUrbanWaterSystem } from "./urbanWater/computeSystem";
export { WATER_CONSTRUCTION_BUDGET_SHARE } from "./urbanWater/construction";
export { evaluateWaterDemandSignals, primaryDemandSignal } from "./urbanWater/demandSignals";
export { type BurgWaterGeography, readBurgWaterGeography } from "./urbanWater/geography";
export { culturalHygieneProfile } from "./urbanWater/hygieneProfile";
export { WATER_MAINTENANCE_BUDGET_SHARE } from "./urbanWater/institutionsAndUpkeep";
export { settleBurgWaterInvestment } from "./urbanWater/investment";
export { WATER_PROJECT_URGENCY_THRESHOLD } from "./urbanWater/investmentDemand";
export { annualMaintenanceNeed, applyMaintenanceYear } from "./urbanWater/maintenance";
export {
  COVERED_CULVERT_MASONRY_STOCK_MIN,
  canStartProject,
  projectForUpgrade,
  projectMaterialNeeds,
  projectTreasuryCost,
  targetTierForProject
} from "./urbanWater/projects";
export { ELECTRIC_PUMP_MIN_COVERAGE } from "./urbanWater/waterConnections";
export type { RiverBasinKind, WaterEffluentDestination } from "./urbanWaterClimate";
export { maxInvestableTier, waterTechCeilings } from "./urbanWaterTech";
export type {
  CulturalHygieneProfile,
  RegionalWaterScheme,
  UrbanWaterSystem,
  WaterDemandSignal,
  WaterDemandSignalId,
  WaterSanitationTier,
  WaterWorksProjectKind
} from "./urbanWaterTypes";
export {
  ABSOLUTE_MAX_WATER_TIER,
  MAX_INVESTABLE_TIER,
  WATER_DEMAND_SIGNAL_LABELS,
  WATER_SANITATION_TIER_LABELS,
  WATER_WORKS_PROJECT_LABELS
} from "./urbanWaterTypes";

export function getUrbanWaterSystemForBurg(burgId: number): UrbanWaterSystem | undefined {
  return getUrbanWaterSystems().find(system => system.burgId === burgId);
}

/** Reads the water system of every burg, burg by burg, then what they do to each other downstream. */
function buildSystems(mode: "generate" | "annual"): UrbanWaterSystem[] {
  const world = getWorldContext();
  const previousByBurg = new Map<number, UrbanWaterSystem>();
  if (mode === "annual") {
    for (const system of getUrbanWaterSystems()) previousByBurg.set(system.burgId, system);
  }
  // Phase 3 (docs/plan/modern-urban-water-treatment-and-governance.md §9, §14): one year lagged,
  // same as PowerGridInvestment reading last year's Dam/PowerStation output — RegionalWaterAuthority.
  // settleAnnual() runs after UrbanWater.settleAnnual() in the same annual tick (index.tsx), so a
  // scheme that reaches "operating" this tick is only reflected in hasUpstreamIntake etc. starting
  // next year's buildSystems() call.
  const regionalSchemeConnectedBurgIds = getRegionalSchemeConnectedBurgIds();

  let systems: UrbanWaterSystem[] = [];
  for (const burg of world.pack.burgs) {
    if (!burg?.i || burg.removed) continue;
    const previous =
      mode === "annual"
        ? (previousByBurg.get(burg.i) ?? null)
        : (giantRomanWaterworksSeed(burg) ?? modernWaterworksGenerationSeed(burg));
    // Ordinary forts remain non-civic military sites, but Giant forts are supplied by the same
    // inherited aqueduct/trunk sewer network as their villages and cities.
    if (burg.group === "fort" && !previous?.hasInheritedRomanWaterworks) continue;

    const geography = geographyOfBurg(burg);
    const people = actualUrbanPeople(burg, world.populationRate, world.urbanization);
    const ambientTemperature = ambientTemperatureForBurg(burg);

    // First pass metrics (for demand / investment decisions).
    let draft = computeUrbanWaterSystem({
      burg,
      geography,
      people,
      cultureType: cultureTypeForBurg(burg),
      ambientTemperature,
      previous,
      hasRegionalSchemeConnection: regionalSchemeConnectedBurgIds.has(burg.i)
    });

    if (mode === "annual" && previous) {
      draft = settleAnnualBurg({
        burg,
        draft,
        previous,
        geography,
        people,
        ambientTemperature,
        hasRegionalSchemeConnection: regionalSchemeConnectedBurgIds.has(burg.i)
      });
    }

    systems.push(draft);
  }

  // Second pass: upstream outfalls pollute downstream intakes.
  systems = applyRiverPollutionExternalities(systems);
  // Third pass: interstate pollution compensation and diplomatic strain.
  if (mode === "annual") {
    systems = applyPollutionDiplomacy(systems);
  }

  for (const system of systems) {
    const burg = world.pack.burgs[system.burgId];
    if (burg?.i) {
      burg.sanitation = sanitationScoreFromSystem(system);
      burg.waterSecurity = waterSecurityScoreFromSystem(system);
    }
  }
  return systems;
}

class UrbanWaterSystemModule {
  /** Full rebuild after map generation or economy enable — assigns tiers 0–2, no spend. */
  generate(): void {
    setUrbanWaterSystems(buildSystems("generate"));
    rollupProvinceAndStateCivicScores();
    setAnnualGateYear(ANNUAL_GATE.urbanWater, getSimulationYear());
  }

  /**
   * Annual: pay maintenance, progress public works under demand signals, recompute civic sanitation.
   * Runs before GuildTreasury surplus sweep so investment can use working capital.
   */
  settleAnnual(): boolean {
    if (!settleAnnualOnce(ANNUAL_GATE.urbanWater)) return false;

    if (!getUrbanWaterSystems().length) {
      this.generate();
      return true;
    }

    setUrbanWaterSystems(buildSystems("annual"));
    rollupProvinceAndStateCivicScores();
    return true;
  }

  clear(): void {
    setUrbanWaterSystems([]);
    setAnnualGateYear(ANNUAL_GATE.urbanWater, -1);
  }
}

export const UrbanWater = new UrbanWaterSystemModule();
