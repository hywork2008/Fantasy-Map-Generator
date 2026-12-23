import { getEconomyRegionProfile } from "@/simulation/economyRegion";
import { ECONOMY_REGION_DATA, type GrainUse } from "@/simulation/economyRegionData";
import { getMarketSettings, type MarketSettings } from "@/simulation/marketSettings";
import { byEconomyRegion, getPerPersonNeeds } from "@/simulation/regionalNeeds";
import type { GrainRation } from "./settlementClearance.types";

export type { GrainRation } from "./settlementClearance.types";

const DAYS_PER_YEAR = 365.24;
const GRAIN_KCAL_PER_KG = 3400;
/** Europe's bread and ale; another economy region brings its own (economyRegionData.ts `grainUse`). */
const EUROPEAN_GRAIN_USE: GrainUse = {
  /** London c.1300 (Campbell et al. 1993). */
  drinkShareOfKcal: 0.1,
  /** Broadberry et al. 2015: wheat and rye 20% lost in milling and baking. */
  foodRetention: 0.8,
  /** Broadberry et al. 2015: 70% lost in brewing. */
  drinkRetention: 0.3
};

const getGrainUse = byEconomyRegion(region => {
  const use = ECONOMY_REGION_DATA[region].grainUse ?? EUROPEAN_GRAIN_USE;
  /** Grain eaten in place of the calories lost: food and drink, over the grain calories they give. */
  const ruralFactor = (1 - use.drinkShareOfKcal) / use.foodRetention + use.drinkShareOfKcal / use.drinkRetention;
  return { ...use, ruralFactor };
});

/** Whether the region's ration is grain alone, to be eaten in full whatever else the household lives by. */
export function isRationGrainOnly(region = getEconomyRegionProfile()): boolean {
  return ECONOMY_REGION_DATA[region].rationIsGrainOnly === true;
}

/** The eaten grain's share of the country person's ration, the rest brewed: about 0.77 in Europe (grain-milling-methods.md §4.1). */
export const getRuralStapleShare = byEconomyRegion(region => {
  const { drinkShareOfKcal, foodRetention, ruralFactor } = getGrainUse(region);
  return (1 - drinkShareOfKcal) / foodRetention / ruralFactor;
});

/** Grain a person needs a year with all food as grain, kg, by the region's staple calories. */
export const getFullGrainNeeds = byEconomyRegion(region => {
  const { drinkShareOfKcal, foodRetention, drinkRetention, ruralFactor } = getGrainUse(region);
  const fullGrainKg = (getPerPersonNeeds(region).staple.amount * DAYS_PER_YEAR) / GRAIN_KCAL_PER_KG;
  return {
    /** About 313 kg in Europe, bread and the household's ale; about 217 kg in Japan. */
    ruralKg: fullGrainKg * ruralFactor,
    /** About 242 kg: bread only. */
    townKg: (fullGrainKg * (1 - drinkShareOfKcal)) / foodRetention,
    /** About 72 kg: a tenth of the grain calories drunk as ale, as in the country household's ration. */
    townAleKg: (fullGrainKg * drinkShareOfKcal) / drinkRetention
  };
});

export function resolveGrainRation(townGrainDietShare: number): GrainRation {
  const { ruralKg, townKg, townAleKg } = getFullGrainNeeds();
  return { ruralNeedKg: ruralKg, townNeedKg: townKg * townGrainDietShare, townAleGrainKg: townAleKg };
}

/**
 * A town person's grain, the brewers' ale included, against a country person's at a grain diet
 * share of 1: for the fields and the towns the land can feed (grain-ration-1300.md §3.1).
 */
export function getTownRationRatio(ration: GrainRation): number {
  return ration.ruralNeedKg > 0 ? (ration.townNeedKg + ration.townAleGrainKg) / ration.ruralNeedKg : 1;
}

let cached: { settings: MarketSettings; ration: GrainRation } | undefined;

/** The ration of the current settings; cached on the settings object, so per-cell calls stay cheap. */
export function getGrainRation(): GrainRation {
  const settings = getMarketSettings();
  if (cached?.settings !== settings) cached = { settings, ration: resolveGrainRation(settings.townGrainDietShare) };
  return cached.ration;
}
