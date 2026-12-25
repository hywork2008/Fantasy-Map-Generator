/** Vehicles hired from local carriers on top of the market's own. */

import { getSimulationMonth, getWorldContext } from "@/extensions/economy/economyContext";
import { getLocalCarrierSeasonFactor } from "../harvestCarriers";
import { landFleetCountsFromBurgScale, mergeLandFleetCounts } from "../marketFlowBudget";
import { getMarketRuralPopulation } from "../marketPopulation";
import type { MerchantLandAssetBalance, MerchantTransportLedger } from "../marketTypes";
import { landAssetTotal } from "./balances";
import { findLedger } from "./ledgers";

/**
 * Carts and wagons a market may hire from local carriers on top of its own, as a share of its own
 * fleet. Merchants rarely owned their carts: carriers were hired, and peasants' teams pressed in
 * when trade ran high, so a short fleet raised freight rather than stopping trade
 * (docs/plan/port-freight-queue-and-warehouses.md §2.1, §3).
 */
export const LAND_HIRE_SHARE = 1;

/** Freight on hired vehicles relative to the market's own. Thin bulk trade stops on price. */
export const LAND_HIRE_FREIGHT_MULTIPLIER = 1.5;

/**
 * Vehicles of each kind a market's people lend for hire, per thousand rural people. One vehicle
 * here is a convoy of some twenty carts (§10.13). Peasants carted for hire between field work, and
 * town carters plied for any merchant: a market of a hundred and fifty thousand country people
 * could find thirty convoys of carts to hire without a merchant owning one (§10.14). Twenty beasts
 * on hire at once per thousand: Shinano's licensed peasant carriers (chūma, 1764) kept some 27
 * horses per thousand people, and England's farms about a hundred per thousand country people in
 * 1871 (§10.26).
 */
const LOCAL_CARRIERS_PER_THOUSAND_RURAL = { packTrain: 0.2, cart: 0.2, wagon: 0.1 } as const;

/**
 * Hired vehicles one kind may add: the market's own count of that kind times the hire share, and
 * at least what its local carriers lend (`refreshLocalCarriers`). Months of heavy field work take
 * part of both (§10.27).
 */
export function hireCap(balance: MerchantLandAssetBalance, ledger: MerchantTransportLedger | undefined): number {
  const local = ledger?.localCarriers;
  const localCount = !local
    ? 0
    : balance.assetId === "pack-train"
      ? local.packTrain
      : balance.assetId === "cart"
        ? local.cart
        : local.wagon;
  const season = ledger?.localCarrierSeasonFactor ?? 1;
  return Math.max(Math.floor(landAssetTotal(balance) * LAND_HIRE_SHARE * season), Math.floor(localCount * season));
}

export function refreshLocalCarriers(marketId: number): void {
  const ledger = findLedger(marketId);
  if (!ledger) return;
  const world = getWorldContext();
  const burgCount = (world.pack.burgs ?? []).filter(burg => !burg.removed && burg.market === marketId).length;
  const rural = world.pack.cells?.i ? getMarketRuralPopulation(world, marketId) / 1000 : 0;
  ledger.localCarriers = mergeLandFleetCounts(landFleetCountsFromBurgScale(burgCount), {
    packTrain: Math.floor(rural * LOCAL_CARRIERS_PER_THOUSAND_RURAL.packTrain),
    cart: Math.floor(rural * LOCAL_CARRIERS_PER_THOUSAND_RURAL.cart),
    wagon: Math.floor(rural * LOCAL_CARRIERS_PER_THOUSAND_RURAL.wagon)
  });
  const season = getLocalCarrierSeasonFactor(marketId, getSimulationMonth());
  ledger.localCarrierSeasonFactor = season < 1 ? season : undefined;
}

export function takeHiredVehicleAverage(
  marketId: number,
  assetId: MerchantLandAssetBalance["assetId"],
  cycleDays: number
): number {
  const balance = findLedger(marketId)?.landAssets.find(asset => asset.assetId === assetId);
  if (!balance) return 0;
  const days = balance.hiredDays ?? 0;
  balance.hiredDays = undefined;
  return cycleDays > 0 ? days / cycleDays : 0;
}
