/** How many carts, wagons and pack trains a market starts with and its measured trade needs. */

import { getFlowCycleHistory, getMerchantTransportLedgers, getWorldContext } from "@/extensions/economy/economyContext";
import type { LandFleetSeedCounts } from "../marketFlowBudget";
import {
  landFleetCountsFromBurgScale,
  mergeLandFleetCounts,
  sizeLandFleetFromAnnualExportSlots
} from "../marketFlowBudget";
import { buildFlowReportSummary } from "../marketFlowReport";
import type { MerchantLandAssetBalance, MerchantTransportLedger } from "../marketTypes";
import { assertBalance, landAssetTotal, makeLandBalance } from "./balances";

/** Top-up fleets from measured A0 flow only after this many production cycles. */
const FLOW_FLEET_TOPUP_MIN_CYCLES = 3;

/**
 * Annual export cargo slots measured over the A0 flow cycles, 0 before they accumulate. The soft
 * estimate from retail stock that used to stand in sized markets for a million slots a year, and
 * gave every early market the largest fleet free; vehicles are now added only for trade that
 * has been seen (port-freight-queue-and-warehouses.md §10.13).
 */
export function estimateMarketAnnualExportCargoSlots(marketId: number): number {
  const history = getFlowCycleHistory();
  if (history.length < FLOW_FLEET_TOPUP_MIN_CYCLES) return 0;
  return buildFlowReportSummary(history)
    .rows.filter(row => row.marketId === marketId)
    .reduce((sum, row) => sum + row.exportSlots, 0);
}

/** Land fleet counts: max(burg floor, export-slot seed). */
export function computeLandFleetSeedCounts(marketId: number): LandFleetSeedCounts {
  const burgs = getWorldContext().pack.burgs ?? [];
  const burgCount = burgs.filter(burg => !burg.removed && burg.market === marketId).length;
  const burgFloor = landFleetCountsFromBurgScale(burgCount);
  const annualSlots = estimateMarketAnnualExportCargoSlots(marketId);
  const fromExport = sizeLandFleetFromAnnualExportSlots({ annualExportCargoSlots: annualSlots });
  return mergeLandFleetCounts(burgFloor, fromExport);
}

/**
 * The fleet a market's measured trade needs, one of each kind at least. A new market is seeded to
 * its burg floor, but only this many are topped up for free, kept through a slack season, or kept
 * back from sale (§10.13): the burg floor gave a fifty-burg market of the world map twenty-six carts
 * that never left the yard.
 */
export function computeLandFleetNeedCounts(marketId: number): LandFleetSeedCounts {
  const fromExport = sizeLandFleetFromAnnualExportSlots({
    annualExportCargoSlots: estimateMarketAnnualExportCargoSlots(marketId)
  });
  return mergeLandFleetCounts({ packTrain: 1, cart: 1, wagon: 1 }, fromExport);
}

export function createLandAssets(marketId: number): MerchantLandAssetBalance[] {
  const counts = computeLandFleetSeedCounts(marketId);
  return [
    makeLandBalance("pack-train", counts.packTrain),
    makeLandBalance("cart", counts.cart),
    makeLandBalance("wagon", counts.wagon)
  ];
}

export function topUpFleetsFromExportDemand(): void {
  const history = getFlowCycleHistory();
  if (history.length < FLOW_FLEET_TOPUP_MIN_CYCLES) return;

  for (const ledger of getMerchantTransportLedgers()) {
    topUpLandAssets(ledger);
  }
}

/**
 * Grow land fleets toward export-slot needs without shrinking or touching reserved/in-transit units.
 * Called after flow diagnostics accumulate so the seed can catch up with measured trade.
 */
function topUpLandAssets(ledger: MerchantTransportLedger): void {
  const desired = computeLandFleetNeedCounts(ledger.marketId);
  const targets: { assetId: MerchantLandAssetBalance["assetId"]; count: number }[] = [
    { assetId: "pack-train", count: desired.packTrain },
    { assetId: "cart", count: desired.cart },
    { assetId: "wagon", count: desired.wagon }
  ];

  for (const target of targets) {
    let balance = ledger.landAssets.find(asset => asset.assetId === target.assetId);
    if (!balance) {
      balance = makeLandBalance(target.assetId, 0);
      ledger.landAssets.push(balance);
    }
    const total = landAssetTotal(balance);
    if (target.count > total) {
      balance.available += target.count - total;
      assertBalance(balance);
    }
  }
}
