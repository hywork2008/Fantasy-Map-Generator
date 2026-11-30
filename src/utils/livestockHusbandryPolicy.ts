/**
 * Hybrid era-floor and technology-progression policy for livestock body size, carcass yields,
 * rendered tallow share, pasture improvement and period household demand.
 * Design: docs/plan/economy/livestock-era-and-tech-hybrid.md.
 *
 * Pure policy module (no worldContext/extension imports) shared by technologyProgress.ts and the
 * economy extension, mirroring src/utils/bridgeSkewPolicy.ts.
 */
import type { HistoricalPeriod } from "../types/historicalPeriod";

/** 0 = medieval (c.1300), 1 = early modern (c.1500-1700), 2 = agricultural revolution (c.1700-1830), 3 = modern (c.1850+). */
export type LivestockHusbandryTier = 0 | 1 | 2 | 3;

export const LIVESTOCK_ERA_FLOOR_MODES = ["byPeriod", "earlyModern", "improved", "modern"] as const;
export type LivestockEraFloorMode = (typeof LIVESTOCK_ERA_FLOOR_MODES)[number];

export type LivestockWeightSpecies = "Cattle" | "Sheep" | "Goats" | "Horses" | "Camels";
export type LivestockCarcassSpecies = "Cattle" | "Sheep" | "Goats";

export interface LivestockTierProfile {
  readonly liveWeightKg: Readonly<Record<LivestockWeightSpecies, number>>;
  readonly dressingShare: Readonly<Record<LivestockCarcassSpecies, number>>;
  readonly edibleCarcassShare: number;
  readonly pigEdibleMeatKg: number;
  readonly tallowShare: number;
  /** Model placeholder (calibration TBD): pasture dry-matter yield multiplier over c.1300 extensive grazing. */
  readonly pastureYieldMultiplier: number;
  readonly adultFleeceKg: number;
  readonly footwearPairsPerPerson: number;
  readonly candleKgPerPerson: number;
}

/** Maximum annual gain in a state's effective livestock progress (herd-generation lag; ~25 years per tier, model placeholder). */
export const LIVESTOCK_MAX_ANNUAL_PROGRESS_GAIN = 0.04;

/** Physical ceiling on effective rendered tallow share of live weight (matches MARKET_SETTING_LIMITS.tallowLiveWeightShare.max). */
export const LIVESTOCK_MAX_EFFECTIVE_TALLOW_SHARE = 0.06;

/** Minimum state husbandry progress required before market chemical-fertilizer stock lifts pastures toward Tier 3. */
export const LIVESTOCK_FERTILIZER_MIN_STATE_PROGRESS = 1.5;

/** Split of four-course arable fodder leys between summer clover and winter roots (model placeholders, calibration TBD). */
export const CLOVER_COURSE_SHARE = 0.6;
export const ROOT_COURSE_SHARE = 0.4;
export const CLOVER_LEY_DM_KG_PER_HA = 2400;
export const TURNIP_WINTER_DM_KG_PER_HA = 3200;

/**
 * Anchor profiles for continuous livestock progress in [0, 3].
 * Tier 0: England c.1300 (La Poutre 2017; Thomas, Holmes & Morris 2013; Rogers Vol. 1).
 * Tier 1: England c.1500-1700 (Gregory King 1696; Scottish reference carcass weights; Broadberry et al. 2015).
 * Tier 2: 18th-century agricultural revolution & selective breeding (Bakewell; Overton 1996; Lawes & Gilbert 1859).
 * Tier 3: Modern intensive husbandry (c.1850+ improved breeds and fertilized leys).
 */
export const LIVESTOCK_TIER_PROFILES: Readonly<Record<LivestockHusbandryTier, LivestockTierProfile>> = {
  0: {
    liveWeightKg: { Cattle: 177, Sheep: 20, Goats: 25, Horses: 300, Camels: 657 },
    dressingShare: { Cattle: 0.52, Sheep: 0.48, Goats: 0.48 },
    edibleCarcassShare: 0.78,
    pigEdibleMeatKg: 20.5,
    tallowShare: 0.029,
    pastureYieldMultiplier: 1,
    adultFleeceKg: 0.7,
    footwearPairsPerPerson: 1,
    candleKgPerPerson: 1
  },
  1: {
    liveWeightKg: { Cattle: 260, Sheep: 28, Goats: 30, Horses: 360, Camels: 657 },
    dressingShare: { Cattle: 0.55, Sheep: 0.5, Goats: 0.5 },
    edibleCarcassShare: 0.78,
    pigEdibleMeatKg: 25,
    tallowShare: 0.038,
    pastureYieldMultiplier: 1.45,
    adultFleeceKg: 0.85,
    footwearPairsPerPerson: 2,
    candleKgPerPerson: 2
  },
  2: {
    liveWeightKg: { Cattle: 380, Sheep: 42, Goats: 35, Horses: 450, Camels: 657 },
    dressingShare: { Cattle: 0.57, Sheep: 0.52, Goats: 0.52 },
    edibleCarcassShare: 0.8,
    pigEdibleMeatKg: 35,
    tallowShare: 0.048,
    pastureYieldMultiplier: 2.1,
    adultFleeceKg: 1.3,
    footwearPairsPerPerson: 2,
    candleKgPerPerson: 2.6
  },
  3: {
    liveWeightKg: { Cattle: 500, Sheep: 55, Goats: 40, Horses: 550, Camels: 657 },
    dressingShare: { Cattle: 0.6, Sheep: 0.54, Goats: 0.54 },
    edibleCarcassShare: 0.82,
    pigEdibleMeatKg: 48,
    tallowShare: 0.05,
    pastureYieldMultiplier: 2.85,
    adultFleeceKg: 2,
    footwearPairsPerPerson: 2.5,
    candleKgPerPerson: 2.6
  }
};

const FLOOR_TIER_BY_PERIOD: Readonly<Record<HistoricalPeriod, LivestockHusbandryTier>> = {
  classicalAntiquity: 0,
  lateAntiquity: 0,
  earlyMedieval: 0,
  highMedieval: 0,
  lateMedieval: 0,
  ageOfExploration: 1,
  maritimeEra: 1,
  preIndustrialEra: 2,
  steamEra: 3,
  industrialChemistryEra: 3,
  petroleumEra: 3,
  rocketryEra: 3
};

const FLOOR_TIER_BY_MODE: Readonly<Record<Exclude<LivestockEraFloorMode, "byPeriod">, LivestockHusbandryTier>> = {
  earlyModern: 1,
  improved: 2,
  modern: 3
};

/** Missing or unknown periods use the conservative medieval Tier 0 floor. */
export function livestockFloorTierForPeriod(period?: string): LivestockHusbandryTier {
  return period && Object.hasOwn(FLOOR_TIER_BY_PERIOD, period) ? FLOOR_TIER_BY_PERIOD[period as HistoricalPeriod] : 0;
}

/** Starting floor tier from the map's HistoricalPeriod raised by any explicit preset floor. */
export function resolveLivestockFloorTier(
  period?: string,
  floorMode: LivestockEraFloorMode = "byPeriod"
): LivestockHusbandryTier {
  const periodFloor = livestockFloorTierForPeriod(period);
  if (floorMode === "byPeriod") return periodFloor;
  const presetFloor = FLOOR_TIER_BY_MODE[floorMode] ?? 0;
  return Math.max(periodFloor, presetFloor) as LivestockHusbandryTier;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Linearly interpolates LivestockTierProfile for continuous progress clamped to [0, 3]. */
export function interpolateLivestockTierProfile(progress: number): LivestockTierProfile {
  const clamped = Number.isFinite(progress) ? Math.max(0, Math.min(3, progress)) : 0;
  const lowIndex = Math.floor(clamped) as LivestockHusbandryTier;
  const highIndex = Math.min(3, lowIndex + 1) as LivestockHusbandryTier;
  const t = clamped - lowIndex;
  const low = LIVESTOCK_TIER_PROFILES[lowIndex];
  if (t <= 0 || lowIndex === highIndex) return low;
  const high = LIVESTOCK_TIER_PROFILES[highIndex];
  return {
    liveWeightKg: {
      Cattle: lerp(low.liveWeightKg.Cattle, high.liveWeightKg.Cattle, t),
      Sheep: lerp(low.liveWeightKg.Sheep, high.liveWeightKg.Sheep, t),
      Goats: lerp(low.liveWeightKg.Goats, high.liveWeightKg.Goats, t),
      Horses: lerp(low.liveWeightKg.Horses, high.liveWeightKg.Horses, t),
      Camels: lerp(low.liveWeightKg.Camels, high.liveWeightKg.Camels, t)
    },
    dressingShare: {
      Cattle: lerp(low.dressingShare.Cattle, high.dressingShare.Cattle, t),
      Sheep: lerp(low.dressingShare.Sheep, high.dressingShare.Sheep, t),
      Goats: lerp(low.dressingShare.Goats, high.dressingShare.Goats, t)
    },
    edibleCarcassShare: lerp(low.edibleCarcassShare, high.edibleCarcassShare, t),
    pigEdibleMeatKg: lerp(low.pigEdibleMeatKg, high.pigEdibleMeatKg, t),
    tallowShare: lerp(low.tallowShare, high.tallowShare, t),
    pastureYieldMultiplier: lerp(low.pastureYieldMultiplier, high.pastureYieldMultiplier, t),
    adultFleeceKg: lerp(low.adultFleeceKg, high.adultFleeceKg, t),
    footwearPairsPerPerson: lerp(low.footwearPairsPerPerson, high.footwearPairsPerPerson, t),
    candleKgPerPerson: lerp(low.candleKgPerPerson, high.candleKgPerPerson, t)
  };
}

/**
 * Work-days multiplier per tonne of hay DM on denser meadows (model placeholder):
 * mowing travel scales inversely with yield density (50%), while turning/loading/carting scales with mass (50%).
 */
export function hayWorkDaysMultiplierForPastureYield(pastureYieldMultiplier: number): number {
  const density = Number.isFinite(pastureYieldMultiplier) ? Math.max(1, pastureYieldMultiplier) : 1;
  return 0.5 / density + 0.5;
}

/**
 * Smooth 0..1 technology target from a stage and its adopted diffusion counter:
 * locked/known = 0, demonstrated = 0.25, adopted = 0.50..1.00 by diffusion, diffused = 1.
 */
export function continuousLivestockTechStageEffect(stage: string, diffusion = 0): number {
  if (stage === "diffused") return 1;
  if (stage === "adopted") {
    const clampedDiffusion = Number.isFinite(diffusion) ? Math.max(0, Math.min(1, diffusion)) : 0;
    return 0.5 + 0.5 * clampedDiffusion;
  }
  if (stage === "demonstrated") return 0.25;
  return 0;
}
