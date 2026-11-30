/**
 * Unified livestock body-size, carcass yield, tallow share, pasture improvement and era household
 * demand policy for the economy extension (docs/plan/economy/livestock-era-and-tech-hybrid.md).
 *
 * Combines:
 * - Starting floor tier from HistoricalPeriod and MarketSettings.livestockEraFloor
 * - Smoothed per-state agrarian/breeding progress (herd-generation lag cap per year)
 * - Real market chemical-fertilizer stocks (fertilizerStock / nitrogenFertilizerStock) for Tier 2->3
 * - Tier 0 baseline user settings scaled without double-application (or fixed when livestockEraScaling="fixed")
 */

import { getMarketSettings, type MarketSettings } from "../../../simulation/marketSettings";
import {
  ERA_HOUSEHOLD_BYPRODUCT_DEMAND,
  getEraHouseholdByproductDemand,
  hayWorkDaysMultiplierForPastureYield,
  interpolateLivestockTierProfile,
  LIVESTOCK_FERTILIZER_MIN_STATE_PROGRESS,
  LIVESTOCK_MAX_ANNUAL_PROGRESS_GAIN,
  LIVESTOCK_MAX_EFFECTIVE_TALLOW_SHARE,
  LIVESTOCK_TIER_PROFILES,
  type LivestockHusbandryTier,
  type LivestockTierProfile,
  resolveLivestockFloorTier
} from "../../../utils/livestockHusbandryPolicy";
import { getStateLivestockTechTarget } from "../../hostCore";
import { ANNUAL_GATE, settleAnnualOnce } from "../context/annualGates";
import {
  getEconomySlice,
  getWorldContext,
  isEconomyContextReady,
  registerContextFallbackReset
} from "../context/economyApi";
import { getMarkets } from "../economyContext";

export interface LivestockBodyProfile {
  readonly liveWeightKg: number;
  readonly carcassKg: number;
  readonly edibleMeatKg: number;
  readonly leanMeatKg: number;
  readonly edibleFatKg: number;
  readonly tallowLiveWeightShare: number;
  readonly tallowKgPerHead: number;
}

const SLICE_PROGRESS_KEY = "livestockProgressByState";
const LEAN_SHARE_OF_EDIBLE = 0.85;
const PIG_EDIBLE_SHARE_OF_CARCASS = 0.7;
const PIG_LEAN_SHARE_OF_CARCASS = 0.6;
const PIG_FAT_SHARE_OF_CARCASS = 0.1;

let fallbackProgressByState: Record<number, number> = {};
let policyEpoch = 0;

let cacheSettings: MarketSettings | undefined;
let cachePeriod: string | undefined;
let cacheEpoch = -1;
let profileCache = new Map<string, LivestockTierProfile>();
let progressCache = new Map<string, number>();

registerContextFallbackReset(() => {
  fallbackProgressByState = {};
  invalidateLivestockBodyPolicyCache();
});

export function invalidateLivestockBodyPolicyCache(): void {
  policyEpoch++;
  cacheSettings = undefined;
  cachePeriod = undefined;
  cacheEpoch = -1;
  profileCache.clear();
  progressCache.clear();
}

function getHistoricalPeriod(): string | undefined {
  if (!isEconomyContextReady()) return undefined;
  try {
    return getWorldContext().options?.historicalPeriod;
  } catch {
    return undefined;
  }
}

function getOrCreateProgressTable(): Record<number, number> {
  if (isEconomyContextReady()) {
    const slice = getEconomySlice();
    if (slice) {
      const existing = slice[SLICE_PROGRESS_KEY];
      if (existing && typeof existing === "object" && !Array.isArray(existing)) {
        return existing as Record<number, number>;
      }
      const created: Record<number, number> = {};
      slice[SLICE_PROGRESS_KEY] = created;
      return created;
    }
  }
  return fallbackProgressByState;
}

function ensureCacheFresh(settings: MarketSettings, period: string | undefined): void {
  if (cacheSettings === settings && cachePeriod === period && cacheEpoch === policyEpoch) return;
  cacheSettings = settings;
  cachePeriod = period;
  cacheEpoch = policyEpoch;
  profileCache = new Map();
  progressCache = new Map();
}

export function getLivestockPolicyCacheKey(): string {
  const settings = getMarketSettings();
  const period = getHistoricalPeriod() ?? "";
  return [
    settings.livestockEraScaling,
    settings.livestockEraFloor,
    settings.grazingDryMatterIntakeShare,
    settings.sheepLiveWeightKg,
    settings.goatLiveWeightKg,
    settings.cattleLiveWeightKg,
    settings.horseLiveWeightKg,
    settings.horsePastureFeedShare,
    settings.camelLiveWeightKg,
    period,
    policyEpoch
  ].join(":");
}

/** Starting floor tier for the world (0 under fixed scaling). */
export function getActiveLivestockFloorTier(): LivestockHusbandryTier {
  const settings = getMarketSettings();
  if (settings.livestockEraScaling === "fixed") return 0;
  return resolveLivestockFloorTier(getHistoricalPeriod(), settings.livestockEraFloor);
}

function getMarketChemicalFertilizerIndex(marketId: number | undefined): number {
  if (!(marketId && marketId > 0) || !isEconomyContextReady()) return 0;
  const market = getMarkets().find(entry => entry.i === marketId);
  if (!market) return 0;
  const phosphate = Math.max(0, Math.min(1, market.fertilizerStock ?? 0));
  const nitrogen = Math.max(0, Math.min(1, market.nitrogenFertilizerStock ?? 0));
  return 0.5 * phosphate + 0.5 * nitrogen;
}

/**
 * Annual herd-generation step: advances each live state's smoothed livestock progress toward its
 * floor/tech target by at most LIVESTOCK_MAX_ANNUAL_PROGRESS_GAIN per year (never regresses).
 * Must run after FertilizerInvestment / NitrogenFertilizerInvestment and before fauna/agriculture.
 */
export function settleAnnualLivestockProgress(): boolean {
  if (!isEconomyContextReady()) return false;
  if (!settleAnnualOnce(ANNUAL_GATE.livestockProgress)) return false;
  const settings = getMarketSettings();
  if (settings.livestockEraScaling === "fixed") {
    invalidateLivestockBodyPolicyCache();
    return true;
  }
  const world = getWorldContext();
  const floorTier = resolveLivestockFloorTier(world.options?.historicalPeriod, settings.livestockEraFloor);
  const floorStateCap = Math.min(2, floorTier);
  const table = getOrCreateProgressTable();
  for (const state of world.pack.states ?? []) {
    if (!state?.i || state.removed) continue;
    const techTarget = getStateLivestockTechTarget(state.i);
    const target = Math.max(floorStateCap, techTarget);
    const current = Number.isFinite(table[state.i]) ? table[state.i] : floorStateCap;
    const next = current < target ? Math.min(target, current + LIVESTOCK_MAX_ANNUAL_PROGRESS_GAIN) : current;
    table[state.i] = next;
  }
  invalidateLivestockBodyPolicyCache();
  return true;
}

/** Test helper to inspect or seed per-state smoothed livestock progress directly. */
export function setStateLivestockProgressForTests(stateId: number, progress: number): void {
  const table = getOrCreateProgressTable();
  table[stateId] = Math.max(0, Math.min(2, progress));
  invalidateLivestockBodyPolicyCache();
}

/** Effective continuous livestock progress in [0, 3] for a state and optional market. */
export function getEffectiveLivestockProgress(stateId = 0, marketId?: number): number {
  const settings = getMarketSettings();
  if (settings.livestockEraScaling === "fixed") return 0;
  const period = getHistoricalPeriod();
  ensureCacheFresh(settings, period);
  const key = `${stateId}:${marketId ?? 0}`;
  const cached = progressCache.get(key);
  if (cached !== undefined) return cached;

  const floorTier = resolveLivestockFloorTier(period, settings.livestockEraFloor);
  const floorStateCap = Math.min(2, floorTier);
  const table = getOrCreateProgressTable();
  const stateProgress =
    stateId > 0 && Number.isFinite(table[stateId]) ? Math.max(floorStateCap, table[stateId]) : floorStateCap;
  const chemFert =
    stateProgress >= LIVESTOCK_FERTILIZER_MIN_STATE_PROGRESS ? getMarketChemicalFertilizerIndex(marketId) : 0;
  const effective = Math.max(floorTier, Math.min(3, stateProgress + chemFert));
  progressCache.set(key, effective);
  return effective;
}

export function getEffectiveLivestockTierProfile(stateId = 0, marketId?: number): LivestockTierProfile {
  const settings = getMarketSettings();
  if (settings.livestockEraScaling === "fixed") return LIVESTOCK_TIER_PROFILES[0];
  const period = getHistoricalPeriod();
  ensureCacheFresh(settings, period);
  const key = `${stateId}:${marketId ?? 0}`;
  const cached = profileCache.get(key);
  if (cached) return cached;
  const profile = interpolateLivestockTierProfile(getEffectiveLivestockProgress(stateId, marketId));
  profileCache.set(key, profile);
  return profile;
}

function getBaselineLiveWeightSetting(settings: MarketSettings, species: string): number | undefined {
  switch (species) {
    case "Cattle":
      return settings.cattleLiveWeightKg;
    case "Sheep":
      return settings.sheepLiveWeightKg;
    case "Goats":
      return settings.goatLiveWeightKg;
    case "Horses":
      return settings.horseLiveWeightKg;
    case "Camels":
      return settings.camelLiveWeightKg;
    default:
      return undefined;
  }
}

/**
 * Effective live weight, carcass, edible meat and rendered tallow per slaughtered head.
 * Tier 0 baseline settings scale by (tier / base) so era presets never double-apply multipliers.
 */
export function getLivestockBodyProfile(species: string, stateId = 0, marketId?: number): LivestockBodyProfile {
  const settings = getMarketSettings();
  const tier = getEffectiveLivestockTierProfile(stateId, marketId);
  const base = LIVESTOCK_TIER_PROFILES[0];

  if (species === "Pig") {
    const edibleMeatKg = tier.pigEdibleMeatKg;
    const carcassKg = edibleMeatKg / PIG_EDIBLE_SHARE_OF_CARCASS;
    return {
      liveWeightKg: 0,
      carcassKg,
      edibleMeatKg,
      leanMeatKg: carcassKg * PIG_LEAN_SHARE_OF_CARCASS,
      edibleFatKg: carcassKg * PIG_FAT_SHARE_OF_CARCASS,
      tallowLiveWeightShare: 0,
      tallowKgPerHead: 0
    };
  }

  const baseSetting = getBaselineLiveWeightSetting(settings, species);
  if (baseSetting === undefined) {
    return {
      liveWeightKg: 0,
      carcassKg: 0,
      edibleMeatKg: 0,
      leanMeatKg: 0,
      edibleFatKg: 0,
      tallowLiveWeightShare: 0,
      tallowKgPerHead: 0
    };
  }

  const key = species as keyof LivestockTierProfile["liveWeightKg"];
  const weightScale = base.liveWeightKg[key] > 0 ? tier.liveWeightKg[key] / base.liveWeightKg[key] : 1;
  const liveWeightKg = Math.max(0, baseSetting * weightScale);

  if (species === "Cattle" || species === "Sheep" || species === "Goats") {
    const carcassKg = liveWeightKg * tier.dressingShare[species];
    const edibleMeatKg = carcassKg * tier.edibleCarcassShare;
    const tallowScale = base.tallowShare > 0 ? tier.tallowShare / base.tallowShare : 1;
    const tallowLiveWeightShare = Math.min(
      LIVESTOCK_MAX_EFFECTIVE_TALLOW_SHARE,
      Math.max(0, settings.tallowLiveWeightShare) * tallowScale
    );
    return {
      liveWeightKg,
      carcassKg,
      edibleMeatKg,
      leanMeatKg: edibleMeatKg * LEAN_SHARE_OF_EDIBLE,
      edibleFatKg: edibleMeatKg * (1 - LEAN_SHARE_OF_EDIBLE),
      tallowLiveWeightShare,
      tallowKgPerHead: liveWeightKg * tallowLiveWeightShare
    };
  }

  return {
    liveWeightKg,
    carcassKg: 0,
    edibleMeatKg: 0,
    leanMeatKg: 0,
    edibleFatKg: 0,
    tallowLiveWeightShare: 0,
    tallowKgPerHead: 0
  };
}

/** Pasture dry-matter yield multiplier over c.1300 extensive grazing (1 under fixed scaling or Tier 0). */
export function getLivestockPastureYieldMultiplier(stateId = 0, marketId?: number): number {
  return getEffectiveLivestockTierProfile(stateId, marketId).pastureYieldMultiplier;
}

/** Work-days multiplier per tonne of hay DM on denser meadows (0.5 / M + 0.5). */
export function getLivestockHayWorkDaysMultiplier(stateId = 0, marketId?: number): number {
  return hayWorkDaysMultiplierForPastureYield(getLivestockPastureYieldMultiplier(stateId, marketId));
}

/** Adult greasy fleece kg/year floor implied by livestock progress (0 under fixed scaling). */
export function getLivestockProgressAdultFleeceKg(stateId = 0, marketId?: number): number {
  if (getMarketSettings().livestockEraScaling === "fixed") return 0;
  return getEffectiveLivestockTierProfile(stateId, marketId).adultFleeceKg;
}

/** Effective footwear pairs/person/year: follows starting era floor only, never livestock tech. */
export function getEffectiveFootwearPairsPerPerson(): number {
  const settings = getMarketSettings();
  if (settings.livestockEraScaling === "fixed") return settings.footwearPairsPerPerson;
  const eraDemand = getEraHouseholdByproductDemand(getActiveLivestockFloorTier());
  const baseDemand = ERA_HOUSEHOLD_BYPRODUCT_DEMAND[0];
  return settings.footwearPairsPerPerson * (eraDemand.footwearPairsPerPerson / baseDemand.footwearPairsPerPerson);
}

/** Effective tallow candle kg/person/year: follows starting era floor only, never livestock tech. */
export function getEffectiveCandleKgPerPerson(): number {
  const settings = getMarketSettings();
  if (settings.livestockEraScaling === "fixed") return settings.candleKgPerPerson;
  const eraDemand = getEraHouseholdByproductDemand(getActiveLivestockFloorTier());
  const baseDemand = ERA_HOUSEHOLD_BYPRODUCT_DEMAND[0];
  return settings.candleKgPerPerson * (eraDemand.candleKgPerPerson / baseDemand.candleKgPerPerson);
}
