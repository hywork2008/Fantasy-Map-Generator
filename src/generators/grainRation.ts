import { getMarketSettings, type MarketSettings } from "@/simulation/marketSettings";
import { byRegionalNeeds } from "@/simulation/regionalNeeds";
import type { GrainRation } from "./settlementClearance.types";

export type { GrainRation } from "./settlementClearance.types";

const DAYS_PER_YEAR = 365.24;
const GRAIN_KCAL_PER_KG = 3400;
/** Share of the grain calories drunk as ale (London c.1300, Campbell et al. 1993). */
const ALE_SHARE_OF_GRAIN_KCAL = 0.1;
/** Grain left after milling and baking (Broadberry et al. 2015: wheat and rye 20% lost). */
const BREAD_RETENTION = 0.8;
/** Grain calories left in ale (Broadberry et al. 2015: 70% lost in brewing). */
const ALE_RETENTION = 0.3;

/** Grain eaten in place of the calories lost: bread and ale, over the grain calories they give. */
const RURAL_GRAIN_FACTOR = (1 - ALE_SHARE_OF_GRAIN_KCAL) / BREAD_RETENTION + ALE_SHARE_OF_GRAIN_KCAL / ALE_RETENTION;
/** About 0.77: the bread grain's share of the country person's ration, the rest brewed (grain-milling-methods.md §4.1). */
export const HISTORICAL_RURAL_STAPLE_SHARE = (1 - ALE_SHARE_OF_GRAIN_KCAL) / BREAD_RETENTION / RURAL_GRAIN_FACTOR;

/** Grain a person needs a year with all food as grain, kg, by the region's staple calories. */
export const getFullGrainNeeds = byRegionalNeeds(needs => {
  const fullGrainKg = (needs.staple.amount * DAYS_PER_YEAR) / GRAIN_KCAL_PER_KG;
  return {
    /** About 313 kg in Europe: bread and the household's ale. */
    ruralKg: fullGrainKg * RURAL_GRAIN_FACTOR,
    /** About 242 kg: bread only. */
    townKg: (fullGrainKg * (1 - ALE_SHARE_OF_GRAIN_KCAL)) / BREAD_RETENTION,
    /** About 72 kg: a tenth of the grain calories drunk as ale, as in the country household's ration. */
    townAleKg: (fullGrainKg * ALE_SHARE_OF_GRAIN_KCAL) / ALE_RETENTION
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
