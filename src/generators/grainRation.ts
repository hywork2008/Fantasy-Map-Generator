import { PER_PERSON_NEEDS } from "@/data/perPersonNeeds";
import { getMarketSettings, MARKET_SETTINGS_KEY } from "@/simulation/marketSettings";
import { worldSettings } from "@/simulation/worldSettings";
import type { GrainRation } from "./settlementClearance.types";

export type { GrainRation } from "./settlementClearance.types";

const KCAL_PER_DAY = PER_PERSON_NEEDS.staple.amount;
const DAYS_PER_YEAR = 365.24;
const GRAIN_KCAL_PER_KG = 3400;
/** Share of the grain calories drunk as ale (London c.1300, Campbell et al. 1993). */
const ALE_SHARE_OF_GRAIN_KCAL = 0.1;
/** Grain left after milling and baking (Broadberry et al. 2015: wheat and rye 20% lost). */
const BREAD_RETENTION = 0.8;
/** Grain calories left in ale (Broadberry et al. 2015: 70% lost in brewing). */
const ALE_RETENTION = 0.3;
const FULL_GRAIN_KG = (KCAL_PER_DAY * DAYS_PER_YEAR) / GRAIN_KCAL_PER_KG;

/** About 313 kg: all food as grain, bread and the household's ale. */
export const HISTORICAL_RURAL_GRAIN_NEED_KG =
  FULL_GRAIN_KG * ((1 - ALE_SHARE_OF_GRAIN_KCAL) / BREAD_RETENTION + ALE_SHARE_OF_GRAIN_KCAL / ALE_RETENTION);
/** About 0.77: the bread grain's share of the country person's ration, the rest brewed (grain-milling-methods.md §4.1). */
export const HISTORICAL_RURAL_STAPLE_SHARE =
  (1 - ALE_SHARE_OF_GRAIN_KCAL) /
  BREAD_RETENTION /
  ((1 - ALE_SHARE_OF_GRAIN_KCAL) / BREAD_RETENTION + ALE_SHARE_OF_GRAIN_KCAL / ALE_RETENTION);
/** About 242 kg: all food as grain, bread only. */
export const HISTORICAL_TOWN_FULL_GRAIN_NEED_KG = (FULL_GRAIN_KG * (1 - ALE_SHARE_OF_GRAIN_KCAL)) / BREAD_RETENTION;

/** About 72 kg: a tenth of the grain calories drunk as ale, as in the country household's ration. */
export const HISTORICAL_TOWN_ALE_GRAIN_KG = (FULL_GRAIN_KG * ALE_SHARE_OF_GRAIN_KCAL) / ALE_RETENTION;

export function resolveGrainRation(townGrainDietShare: number): GrainRation {
  return {
    ruralNeedKg: HISTORICAL_RURAL_GRAIN_NEED_KG,
    townNeedKg: HISTORICAL_TOWN_FULL_GRAIN_NEED_KG * townGrainDietShare,
    townAleGrainKg: HISTORICAL_TOWN_ALE_GRAIN_KG
  };
}

/**
 * A town person's grain, the brewers' ale included, against a country person's at a grain diet
 * share of 1: for the fields and the towns the land can feed (grain-ration-1300.md §3.1).
 */
export function getTownRationRatio(ration: GrainRation): number {
  return ration.ruralNeedKg > 0 ? (ration.townNeedKg + ration.townAleGrainKg) / ration.ruralNeedKg : 1;
}

let cached: { stored: string | null; ration: GrainRation } | undefined;

/** The ration of the current settings; cached on the stored settings text, so per-cell calls stay cheap. */
export function getGrainRation(): GrainRation {
  let stored: string | null = null;
  try {
    stored = worldSettings.getItem(MARKET_SETTINGS_KEY);
  } catch {
    // Blocked storage: the defaults apply.
  }
  if (cached && cached.stored === stored) return cached.ration;
  cached = { stored, ration: resolveGrainRation(getMarketSettings().townGrainDietShare) };
  return cached.ration;
}
