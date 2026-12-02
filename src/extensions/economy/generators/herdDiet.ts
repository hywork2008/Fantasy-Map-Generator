/**
 * Milk and meat the herds actually give a wet-land household (docs/plan/wet-region-pastoral-economy.md
 * §3.8). The rainfall share (ruralDiet.ts getWetPastoralDietShare) says how much of the diet the
 * people would take from their herds; the herds standing in the cell say how much they can. The
 * smaller of the two is eaten, so a cell whose herds are short asks the Food Ledger for grain instead.
 *
 * Milk sold as the Milk good is not subtracted: households eat their own milk first and sell the rest
 * (a known overlap with the market, small next to the grain it replaces).
 */

import { LIVESTOCK_TIER_PROFILES } from "../../../utils/livestockHusbandryPolicy";
import { ANNUAL_LITERS_PER_LACTATING_FEMALE, LACTATING_SHARE_OF_BREEDING_COHORT } from "./dairyProductionPolicy";
import type { FaunaCohorts } from "./faunaPopulationTypes";
import { getLivestockBodyProfile } from "./livestockBodyPolicy";
import type { Market } from "./marketTypes";
import { DAILY_CALORIC_NEED_KCAL, MILK_KCAL_PER_LITER } from "./nutritionAudit";
import { WINTER_SLAUGHTER_POLICY } from "./winterSlaughterPolicy";

const DAYS_PER_YEAR = 365.2425;

const TIER0 = LIVESTOCK_TIER_PROFILES[0];

/**
 * Yearly slaughter as a share of the standing herd and Tier 0 (c.1300) baseline edible meat per head.
 * Live calculations read getLivestockBodyProfile(species, stateId, marketId).edibleMeatKg so meat
 * yields follow the same era/tech policy as feed and tallow (docs/plan/economy/livestock-era-and-tech-hybrid.md §7.2).
 */
export const HERD_MEAT_OFFTAKE: Readonly<Record<string, { readonly share: number; readonly edibleKg: number }>> = {
  Cattle: {
    share: 0.15,
    edibleKg: TIER0.liveWeightKg.Cattle * TIER0.dressingShare.Cattle * TIER0.edibleCarcassShare
  },
  Sheep: {
    share: 0.25,
    edibleKg: TIER0.liveWeightKg.Sheep * TIER0.dressingShare.Sheep * TIER0.edibleCarcassShare
  },
  Goats: {
    share: 0.25,
    edibleKg: TIER0.liveWeightKg.Goats * TIER0.dressingShare.Goats * TIER0.edibleCarcassShare
  }
};

/**
 * Share of a market's slaughtered meat its towns bought: the last complete year, or this year's
 * so far before one has closed (docs/plan/livestock-meat-sales.md §3.3).
 */
export function getMeatSoldShare(market: Pick<Market, "meatSales">): number {
  const sales = market.meatSales;
  if (!sales) return 0;
  if (sales.lastSoldShare !== undefined) return sales.lastSoldShare;
  return sales.producedKg > 0 ? Math.min(1, sales.soldKg / sales.producedKg) : 0;
}

/**
 * Food energy a cell's herds give in a year, in kcal. `meatKept` is the share of the meat that stays
 * at home, the rest sold to the towns.
 */
export function getHerdFoodKcal(
  herds: Readonly<Record<string, FaunaCohorts | undefined>>,
  meatKept = 1,
  stateId = 0,
  marketId?: number
): number {
  let kcal = 0;
  for (const [species, herd] of Object.entries(herds)) {
    if (!herd) continue;
    const liters = ANNUAL_LITERS_PER_LACTATING_FEMALE[species] ?? 0;
    kcal += Math.max(0, herd.breeding) * LACTATING_SHARE_OF_BREEDING_COHORT * liters * MILK_KCAL_PER_LITER;
    const meat = HERD_MEAT_OFFTAKE[species];
    if (meat) {
      const edibleKg = getLivestockBodyProfile(species, stateId, marketId).edibleMeatKg;
      kcal +=
        Math.max(0, herd.young + herd.breeding + herd.old) *
        meat.share *
        edibleKg *
        meatKept *
        WINTER_SLAUGHTER_POLICY.dietaryKcalPerKg;
    }
  }
  return kcal;
}

/**
 * Milk-and-meat diet share the herds can carry, never above the rainfall share. Without a herd table
 * (simplified rural ecosystem) the rainfall share stands as before. `meatSoldShare` is the share of a
 * cell's meat sold to the towns, which the household no longer eats.
 */
export function calculateHerdDietShare(
  wetPastoralDietShare: ArrayLike<number>,
  realPeople: (cellId: number) => number,
  stock: Readonly<Record<string, FaunaCohorts>> | null,
  meatSoldShare: (cellId: number) => number = () => 0,
  cellLocation?: (cellId: number) => { stateId: number; marketId?: number }
): Float32Array {
  const shares = Float32Array.from(wetPastoralDietShare);
  if (!stock) return shares;
  for (let cellId = 0; cellId < shares.length; cellId++) {
    if (!(shares[cellId] > 0)) continue;
    const need = realPeople(cellId) * DAILY_CALORIC_NEED_KCAL * DAYS_PER_YEAR;
    const herds = Object.fromEntries(
      Object.keys(HERD_MEAT_OFFTAKE).map(species => [species, stock[`${cellId}:${species}`]])
    );
    const loc = cellLocation?.(cellId);
    shares[cellId] =
      need > 0
        ? Math.min(
            shares[cellId],
            getHerdFoodKcal(herds, 1 - meatSoldShare(cellId), loc?.stateId, loc?.marketId) / need
          )
        : 0;
  }
  return shares;
}
