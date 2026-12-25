import { getWorldContext } from "@/extensions/economy/economyContext";
import type { Burg } from "@/extensions/hostTypes";
import { MODERN_WATER_MIN_POPULATION } from "../urbanWaterModernTreatment";
import { ABSOLUTE_MAX_WATER_TIER, type WaterSanitationTier } from "../urbanWaterTypes";
import { modernizationAffinityForBurg } from "./burgReadings";
import type { BurgWaterGeography } from "./geography";
import { asTier, clamp01 } from "./waterMath";

/** Baseline capacities for a tier before maintenance, clogging, and geography modifiers. */
export function tierBaseCapacities(tier: WaterSanitationTier): {
  stormwater: number;
  wastewater: number;
  service: number;
  irrigation: number;
  drinking: number;
} {
  switch (tier) {
    case 0:
      return { stormwater: 0.18, wastewater: 0.12, service: 0.25, irrigation: 0.15, drinking: 0.45 };
    case 1:
      return { stormwater: 0.4, wastewater: 0.22, service: 0.35, irrigation: 0.3, drinking: 0.5 };
    case 2:
      return { stormwater: 0.62, wastewater: 0.38, service: 0.48, irrigation: 0.42, drinking: 0.55 };
    case 3:
      return { stormwater: 0.78, wastewater: 0.55, service: 0.58, irrigation: 0.5, drinking: 0.58 };
    case 4:
      return { stormwater: 0.88, wastewater: 0.72, service: 0.7, irrigation: 0.55, drinking: 0.72 };
    case 5:
      return { stormwater: 0.95, wastewater: 0.9, service: 0.88, irrigation: 0.65, drinking: 0.9 };
  }
}

/**
 * §18.1 (docs/plan/modern-urban-water-treatment-and-governance.md): historical-period "civic
 * waterworks readiness" for initialTier()'s generation-time bonus below. `lateMedieval` (~1300-1500,
 * i18n label) is the earliest period included — the Black Death fell within this window and, in the
 * doc's own framing, is the plausible catalyst for later organized urban sanitation regulation (§10
 * still forbids retroactively giving these burgs a modern TREATMENT plant — this only ever raises
 * the legacy `tier` ladder's own top end: source protection, gravity waterworks, drainage). Earlier
 * periods (`earlyMedieval`/`highMedieval`) and no-selection (legacy saves) are intentionally absent
 * from this map so initialTier() falls back to its unmodified pre-existing behavior for them.
 */
export const CIVIC_WATERWORKS_TECH_LEVEL: Readonly<Partial<Record<string, number>>> = {
  lateMedieval: 2,
  ageOfExploration: 3,
  maritimeEra: 3,
  preIndustrialEra: 4,
  steamEra: 5,
  industrialChemistryEra: 6,
  petroleumEra: 7,
  rocketryEra: 8
};

const CIVIC_WATERWORKS_TECH_LEVEL_MIN = 2; // lateMedieval

export const CIVIC_WATERWORKS_TECH_LEVEL_MAX = 8; // rocketryEra

/** steamEra's rank in CIVIC_WATERWORKS_TECH_LEVEL above — the floor for
 * modernWaterworksGenerationSeed() (generationSeeds.ts), matching isModernWaterEraAvailable()'s own outer gate
 * for the ongoing annual investment mechanism (§4's Stage B / MODERN_WATER_ERA in
 * urbanWaterModernTreatment.ts). Deliberately narrower than initialTier()'s civic-waterworks bonus
 * (lateMedieval-onward, legacy `tier` ladder only) — §10 forbids retroactively giving a pre-
 * industrial-era city a modern TREATMENT plant, and seeding drinkingTreatmentTier/
 * wastewaterTreatmentTier below this floor would also be mechanically inert: settleModern
 * WaterTreatmentInvestment()'s own era gate forces treatmentOperationsFunding etc. to 0 every year
 * outside MODERN_WATER_ERA, so the seeded tier would show as a frozen, funding-less badge forever. */
export const MODERN_WATERWORKS_SEED_TECH_LEVEL_MIN = 5; // steamEra

/**
 * Roman aqueducts, baths and covered drains (docs/plan/classical-antiquity-historical-period.md
 * §6.3): big and capital cities start with gravity water and covered culverts regardless of culture
 * affinity — the engineering belongs to the period, not to modernization. Late antiquity keeps the
 * capitals' works running but at a reduced level. Undefined outside antiquity. Kept separate from
 * CIVIC_WATERWORKS_TECH_LEVEL so antiquity never feeds the modern-treatment seeds that read it.
 */
function ancientCivicWaterworksFloor(
  period: string | undefined,
  people: number,
  isCapital: boolean
): WaterSanitationTier | undefined {
  const metropolis = people >= 15000 || (isCapital && people >= MODERN_WATER_MIN_POPULATION);
  if (period === "classicalAntiquity") return metropolis ? 3 : people >= 4000 ? 2 : 0;
  if (period === "lateAntiquity") return metropolis ? 2 : 0;
  return undefined;
}

/**
 * Initial tier from geography and settlement size (generation only assigns 0–2 on its own).
 * Large river / wetland / dry-irrigation towns start with more drainage practice.
 *
 * §18.1: when `historicalPeriod` is `lateMedieval` or later (docs/plan/modern-urban-water-treatment-
 * and-governance.md §18), a further bonus of up to +3 tiers is added, scaled by BOTH how far into
 * the lateMedieval->rocketryEra span the map's chosen backdrop sits AND the burg's own culture
 * (`modernizationAffinity`, §11) — reusing the exact "technology level" and "culture" readings this
 * plan's modern-ladder generation seed (modernWaterworksGenerationSeed()) established for
 * the newer drinkingTreatmentTier/wastewaterTreatmentTier ladder, applied here to the legacy ladder
 * across its full period range instead. Both factors are required multiplicatively — an
 * `Industrial`-affinity culture at `lateMedieval` (readiness 0, the era has not caught up yet) and a
 * `Nomadic`-affinity culture at `rocketryEra` (readiness near 0, the culture never settled into it)
 * both get essentially none of this bonus, only their unmodified population/geography baseTier.
 *
 * Gated on population alone (MODERN_WATER_MIN_POPULATION, same floor settleModernWaterTreatmentInvestment
 * uses), NOT on baseTier > 0 — deliberately: baseTier's score above rewards river/wetland/flood-risk
 * geography specifically ("drainage practice"), which is a different question from "is this
 * settlement big enough and in a late/culturally-modern-enough era for engineered civic waterworks
 * to make sense regardless of terrain". An early version of this gated on baseTier > 0 and, as a
 * result, silently gave zero bonus to any inland/flat/non-capital town — most ordinary settlements
 * on many maps — even at rocketryEra with a fully Industrial culture (regression found via user
 * report: petroleumEra + Industrial produced no visible development on such towns).
 */
export function initialTier(args: {
  people: number;
  geography: BurgWaterGeography;
  isCapital: boolean;
  hasMarket: boolean;
  historicalPeriod?: string;
  modernizationAffinity?: number;
}): WaterSanitationTier {
  const { people, geography, isCapital, hasMarket } = args;
  let score = 0;
  if (people >= 800) score += 1;
  if (people >= 4000) score += 1;
  if (people >= 15000) score += 1;
  if (geography.hasRiver) score += 1;
  if (geography.isWetland) score += 1;
  if (geography.isDry && geography.hasRiver) score += 1;
  if (geography.naturalFloodRisk >= 0.45) score += 1;
  if (isCapital) score += 1;
  if (hasMarket && people >= 1500) score += 1;
  if (geography.slopeAdvantage < 0.15 && !geography.hasRiver) score -= 1;

  const baseTier: WaterSanitationTier = score >= 5 ? 2 : score >= 2 ? 1 : 0;

  const ancientFloor = ancientCivicWaterworksFloor(args.historicalPeriod, people, isCapital);
  if (ancientFloor !== undefined) return asTier(Math.max(baseTier, ancientFloor));

  const techLevel = args.historicalPeriod ? CIVIC_WATERWORKS_TECH_LEVEL[args.historicalPeriod] : undefined;
  if (techLevel === undefined) return baseTier;
  // Same population bands modernWaterworksGenerationSeed() uses for its own Tier 1/2/3 split — city
  // scale directly sets how large a bonus is even possible, not just whether one applies at all.
  const populationBand = people >= 15000 ? 3 : people >= 4000 ? 2 : people >= MODERN_WATER_MIN_POPULATION ? 1 : 0;
  if (populationBand <= 0) return baseTier;

  const techLevelProgress = clamp01(
    (techLevel - CIVIC_WATERWORKS_TECH_LEVEL_MIN) / (CIVIC_WATERWORKS_TECH_LEVEL_MAX - CIVIC_WATERWORKS_TECH_LEVEL_MIN)
  );
  const affinity = clamp01(args.modernizationAffinity ?? 0);
  const readiness = techLevelProgress * affinity;
  const bonus = Math.round(populationBand * readiness);
  return asTier(Math.min(ABSOLUTE_MAX_WATER_TIER, baseTier + bonus));
}

/**
 * §22 (docs/plan/modern-urban-water-treatment-and-governance.md): general era-driven public-health
 * knowledge — keeping a well away from a latrine, informally boiling/treating water — for a Burg
 * that has no real drinking-treatment plant yet (drinkingTreatmentTier < 1). Answers the "medieval
 * vs. modern rural village" question for a village with no river/regional-scheme intake to ever
 * build a Tier 1 plant on: it can still slowly benefit from the era it lives in, just far less than
 * an actual filtration plant would give it (0.08/0.1 vs. Tier 1's own 0.12/0.2 — see
 * computeUrbanWaterSystem()'s waterContamination/modernDrinkingBonus terms that read this).
 *
 * Deliberately free — no treatmentOperationsFunding, Good purchase, or treasury spend of any kind,
 * unlike every drinkingTreatmentTier >= 1 term of the water system. This is a knowledge/behavior change,
 * not capital investment, so it does not compete with construction/operations budgets the way a
 * real plant does. Zero once drinkingTreatmentTier reaches 1 — at that point the real plant's own,
 * larger terms take over and this folk-knowledge term would be redundant.
 *
 * Reuses modernWaterworksGenerationSeed()'s (§20) exact era-progress scale (steamEra=0..
 * rocketryEra=1, CIVIC_WATERWORKS_TECH_LEVEL/MODERN_WATERWORKS_SEED_TECH_LEVEL_MIN above) so a
 * pre-steamEra map gets none of this either — §10's "no retroactive modern treatment" principle
 * applies to knowledge diffusion as much as to capital plants; germ theory and chlorination are
 * themselves steamEra-or-later ideas, not something a lateMedieval village could "just know".
 */
export function wellHygieneReadiness(burg: Burg, drinkingTreatmentTier: WaterSanitationTier): number {
  if (drinkingTreatmentTier >= 1) return 0;
  const period = getWorldContext().options?.historicalPeriod;
  const techLevel = period ? CIVIC_WATERWORKS_TECH_LEVEL[period] : undefined;
  if (techLevel === undefined) return 0;
  const techLevelProgress = clamp01(
    (techLevel - MODERN_WATERWORKS_SEED_TECH_LEVEL_MIN) /
      (CIVIC_WATERWORKS_TECH_LEVEL_MAX - MODERN_WATERWORKS_SEED_TECH_LEVEL_MIN)
  );
  return techLevelProgress * clamp01(modernizationAffinityForBurg(burg));
}
