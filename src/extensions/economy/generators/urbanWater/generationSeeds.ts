import { getWorldContext } from "@/extensions/economy/economyContext";
import { mapSetting } from "@/extensions/hostCore";
import type { Burg } from "@/extensions/hostTypes";
import { waterTechRaceBiasFor } from "../raceWaterTechBias";
import { raceKeyForBurgState } from "../resolveBurgCulture";
import { isModernWaterEraAvailable, MODERN_WATER_MIN_POPULATION } from "../urbanWaterModernTreatment";
import { ABSOLUTE_MAX_WATER_TIER, type UrbanWaterSystem, type WaterSanitationTier } from "../urbanWaterTypes";
import { modernizationAffinityForBurg } from "./burgReadings";
import {
  CIVIC_WATERWORKS_TECH_LEVEL,
  CIVIC_WATERWORKS_TECH_LEVEL_MAX,
  MODERN_WATERWORKS_SEED_TECH_LEVEL_MIN
} from "./civicWaterworks";
import { actualUrbanPeople, asTier, clamp01 } from "./waterMath";

export function systemDefaults(
  partial: Partial<UrbanWaterSystem> & Pick<UrbanWaterSystem, "burgId" | "tier">
): UrbanWaterSystem {
  return {
    drinkingTreatmentTier: 0,
    wastewaterTreatmentTier: 0,
    drinkingWaterSecurity: 0.5,
    serviceWaterCapacity: 0.3,
    irrigationCapacity: 0.2,
    stormwaterDrainageCapacity: 0.2,
    wastewaterCapacity: 0.15,
    maintenanceCondition: 0.75,
    sanitationBurden: 0.4,
    waterContamination: 0.3,
    floodExposure: 0.25,
    muddiness: 0.25,
    odor: 0.3,
    hasUpstreamIntake: false,
    hasDownstreamOutfall: false,
    // computeUrbanWaterSystem() always recomputes these three fresh from live geography — these
    // defaults only matter if a systemDefaults()/giantRomanWaterworksSeed() result is ever read
    // directly without going through it first. Kept consistent with hasDownstreamOutfall: false
    // above (no claimed outfall).
    basinKind: "openBasin",
    thermalRegime: "temperate",
    effluentDestination: "sealedStorageAndInfiltration",
    hasInheritedRomanWaterworks: false,
    hasInheritedRomanSewer: false,
    hasSeparateWastewaterRoute: false,
    stormwaterDemand: 0.3,
    wastewaterDemand: 0.3,
    clogging: 0,
    upgradeProgress: 0,
    activeProject: null,
    primaryDemandSignal: null,
    demandUrgency: 0,
    lastMaintenanceCoverage: 1,
    lastMaintenanceSpend: 0,
    lastConstructionSpend: 0,
    // As with basinKind et al. above: computeUrbanWaterSystem() always recomputes the Giant branch
    // fresh, and settleModernWaterTreatmentInvestment() drives the non-Giant one — these only
    // matter for a raw, un-recomputed read.
    sourceProtection: 0,
    drinkingTreatmentUpgradeProgress: 0,
    wastewaterTreatmentUpgradeProgress: 0,
    treatmentOperationsFunding: 0,
    wastewaterOperationsFunding: 0,
    chemicalTestCoverage: 0,
    coagulantStockCoverage: 0,
    limeStockCoverage: 0,
    chlorineStockCoverage: 0,
    sludgeBacklog: 0,
    effluentTestCoverage: 0,
    lastModernConstructionSpend: 0,
    connectionPermitCoverage: 0,
    cleaningTaxRate: 0,
    dischargeRegulation: 0,
    lastCleaningTaxRevenue: 0,
    organicStreetLoad: 0.3,
    compostingEfficiency: 0,
    pigToiletPractice: 0,
    upstreamPollutionImport: 0,
    downstreamPollutionExport: 0,
    coalSmokeExposure: 0,
    healthPressure: 0.3,
    localMixedIntakeOutfall: false,
    waterLifting: 0,
    municipalSanitation: 0,
    sanitaryEngineering: 0,
    lastPollutionCompensationPaid: 0,
    lastPollutionCompensationReceived: 0,
    pollutionDiplomaticStrain: 0,
    ...partial
  };
}

/**
 * Giant states in a Fantasy cultures set begin with functioning Roman-grade urban works.
 * The legacy trunk may run to a distant source/outfall, so the local cell need not itself be
 * river or coastal. This is only a generation seed: ordinary annual maintenance can still
 * degrade its effective capacity, while tier 5 sanitary engineering remains unavailable.
 */
export function giantRomanWaterworksSeed(burg: Burg): UrbanWaterSystem | null {
  const stateRace = raceKeyForBurgState(burg);
  const isGiantFantasyState =
    stateRace === "giant" && waterTechRaceBiasFor(stateRace, mapSetting("culturesSet")) !== null;
  if (!isGiantFantasyState) return null;

  return systemDefaults({
    burgId: burg.i!,
    tier: 4,
    drinkingTreatmentTier: 1,
    wastewaterTreatmentTier: 1,
    maintenanceCondition: 0.94,
    clogging: 0.03,
    connectionPermitCoverage: 0.86,
    cleaningTaxRate: 0.025,
    dischargeRegulation: 0.8,
    waterLifting: 0.72,
    municipalSanitation: 0.82,
    sourceProtection: 1,
    treatmentOperationsFunding: 0.9,
    wastewaterOperationsFunding: 0.9,
    hasInheritedRomanWaterworks: true,
    hasInheritedRomanSewer: true
  });
}

/**
 * Burgs that have already reached a modern-water-era generation option (steamEra or later —
 * MODERN_WATERWORKS_SEED_TECH_LEVEL_MIN) begin with modern drinking/wastewater treatment
 * already built, scaled by population, the burg's own culture (`modernizationAffinity`, §11), and
 * how far into the steamEra->rocketryEra span the map's chosen backdrop sits — a large,
 * culturally-modern metropolis late in that span should not spend the early centuries of play at
 * Tier 0 while settleModernWaterTreatmentInvestment() (urbanWaterModernTreatment.ts) slowly catches
 * up from scratch. The exact modern-ladder counterpart of initialTier()'s civic-waterworks bonus
 * (§18.2) — same "population band × techLevelProgress × modernizationAffinity, rounded" shape,
 * applied to drinkingTreatmentTier/wastewaterTreatmentTier instead of the legacy `tier` ladder, and
 * gated at the burg's own local culture (not the State's) for the same reason §18.2 reads Burg-level
 * — a Burg's OWN culture, not its owning State's, is what should decide how eagerly IT builds.
 *
 * Originally scoped to `historicalPeriod === "rocketryEra"` and State-level CultureType ===
 * "Industrial" only (a narrower precursor of this function). Generalized after a user report that
 * even petroleumEra + every culture forced Industrial (optionsState.ts's `forceIndustrialCultures`)
 * showed no water/sewer on the map — the map's "sewages" layer preset (drawSewerage.ts's
 * treatmentPlantMarkup()) draws its plant icon strictly from `wastewaterTreatmentTier >= 1`, a field
 * only THIS function (or annual play) ever seeds; §18's legacy-`tier` fix was invisible to it.
 *
 * Unlike the Giant branch (computeUrbanWaterSystem()'s isGiantState, re-asserted every year), this
 * is a pure generation-time head start: buildSystems()'s mode === "generate" branch reads it once as
 * `previous`, and ordinary annual maintenance/investment/culture-change governs the burg from there
 * on like any other — exactly what giantRomanWaterworksSeed()'s own doc comment says of itself,
 * except here nothing re-locks the tier back down afterward.
 *
 * Population bands reuse initialTier()'s own 4,000/15,000 breakpoints (civicWaterworks.ts) rather than
 * inventing new ones, and MODERN_WATER_MIN_POPULATION (urbanWaterModernTreatment.ts) as the floor
 * below which no seed applies — a hamlet-sized burg gets no head start, same as it would get no
 * annual modern investment either.
 */
export function modernWaterworksGenerationSeed(burg: Burg): UrbanWaterSystem | null {
  const world = getWorldContext();
  const period = world.options?.historicalPeriod;
  if (!isModernWaterEraAvailable(period)) return null;

  const people = actualUrbanPeople(burg, world.populationRate, world.urbanization);
  if (people < MODERN_WATER_MIN_POPULATION) return null;

  const techLevel = period ? CIVIC_WATERWORKS_TECH_LEVEL[period] : undefined;
  if (techLevel === undefined) return null; // isModernWaterEraAvailable guards this in practice
  const techLevelProgress = clamp01(
    (techLevel - MODERN_WATERWORKS_SEED_TECH_LEVEL_MIN) /
      (CIVIC_WATERWORKS_TECH_LEVEL_MAX - MODERN_WATERWORKS_SEED_TECH_LEVEL_MIN)
  );
  const affinity = clamp01(modernizationAffinityForBurg(burg));
  const readiness = techLevelProgress * affinity;
  const populationBand = people >= 15000 ? 3 : people >= 4000 ? 2 : 1;
  // 3 is drinkingTreatmentTier/wastewaterTreatmentTier's own ceiling (controlled chlorination /
  // activated sludge, §15/§16) — not MAX_INVESTABLE_TIER (deprecated, legacy-`tier`-ladder-only).
  const tier = asTier(Math.min(3, Math.round(populationBand * readiness))) as WaterSanitationTier;
  if (tier <= 0) return null;

  const funding = tier >= 3 ? 0.85 : tier >= 2 ? 0.7 : 0.5;

  return systemDefaults({
    burgId: burg.i!,
    tier: ABSOLUTE_MAX_WATER_TIER,
    drinkingTreatmentTier: tier,
    wastewaterTreatmentTier: tier,
    maintenanceCondition: 0.85,
    clogging: 0.05,
    connectionPermitCoverage: tier >= 3 ? 0.8 : tier >= 2 ? 0.68 : 0.55,
    dischargeRegulation: tier >= 3 ? 0.78 : tier >= 2 ? 0.65 : 0.5,
    municipalSanitation: tier >= 3 ? 0.78 : tier >= 2 ? 0.65 : 0.5,
    sanitaryEngineering: tier >= 3 ? 0.75 : tier >= 2 ? 0.6 : 0.45,
    waterLifting: 0.6,
    sourceProtection: 1,
    treatmentOperationsFunding: funding,
    wastewaterOperationsFunding: funding,
    chemicalTestCoverage: tier >= 2 ? funding : 0,
    coagulantStockCoverage: tier >= 2 ? funding : 0,
    limeStockCoverage: tier >= 2 ? funding : 0,
    chlorineStockCoverage: tier >= 3 ? funding : 0,
    effluentTestCoverage: tier >= 2 ? funding : 0
  });
}
