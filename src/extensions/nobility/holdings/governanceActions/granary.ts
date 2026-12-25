/** The grain a lord keeps for bad years. */

import { isEconomyContextReady } from "@/extensions/economy/economyContext";
import { postMarketCash } from "@/extensions/economy/generators/accounts";
import { drawFoodForExport, returnFoodExportToLedger } from "@/extensions/economy/generators/foodCoLoad";
import { trackGranary } from "@/extensions/economy/generators/granaryMoves";
import type { FoodLedger } from "@/extensions/economy/generators/marketTypes";
import { nominal } from "@/extensions/economy/generators/moneyScale";
import { getRightOwnerAccount } from "@/extensions/economy/generators/rightsOwnership";
import { getTradeableStapleCropUnits } from "@/extensions/economy/generators/stapleCropInventory";
import { rn } from "@/extensions/hostUtils";
import type { NobleHoldingGovernanceState } from "../governanceTypes";
import type { NobleHolding } from "../types";
import { findPrimaryMarketForHolding } from "./holdingSurroundings";

/** Fallback price per staple wain bought into a lord's granary when the market's stock has no cost yet. */
const GRANARY_FALLBACK_UNIT_PRICE = 0.6;
/** Key of an aggregate-only Food Ledger's grain, which has no crop identity. */
const AGGREGATE_GRAIN_KEY = "0";

/** Staple wains physically held in the lord's granary. A legacy count without lots holds no grain. */
export function getGranaryReserveUnits(gov: Pick<NobleHoldingGovernanceState, "granaryReserveByGood">): number {
  let total = 0;
  for (const units of Object.values(gov.granaryReserveByGood ?? {})) total += Math.max(0, units);
  return rn(total, 2);
}

function hasCropLots(ledger: FoodLedger): boolean {
  return !!ledger.stapleCropInventories && Object.keys(ledger.stapleCropInventories).length > 0;
}

/**
 * Buys up to `budget` of staple grain out of the holding's market granary into the lord's reserve.
 * The grain is drawn from the market's tradeable stock (crop by crop, keeping each crop's identity)
 * and the lord pays the market treasury for exactly what was drawn.
 */
export function purchaseGranaryGrain(
  holding: NobleHolding,
  budget: number
): { units: number; paid: number; unitCost: number; byGood: Record<string, number> } {
  const none = { units: 0, paid: 0, unitCost: 0, byGood: {} };
  if (!(budget > 0) || !isEconomyContextReady()) return none;
  const market = findPrimaryMarketForHolding(holding);
  const ledger = market?.foodLedger;
  const treasury = market?.marketTreasury;
  const account = getRightOwnerAccount({ kind: "holding", id: holding.id }, holding.stateId);
  if (!ledger || !treasury || !account) return none;
  const affordable = rn(Math.min(budget, Math.max(0, account.balance)), 2);
  if (!(affordable > 0)) return none;
  const price = Math.max(nominal(GRANARY_FALLBACK_UNIT_PRICE), ledger.foodStockAge0UnitCost || 0, 0.01);
  const wanted = rn(affordable / price, 2);

  const byGood: Record<string, number> = {};
  let units = 0;
  trackGranary(ledger, "governance.granary.stockpile", () => {
    const goodIds = hasCropLots(ledger)
      ? Object.keys(ledger.stapleCropInventories ?? {})
          .map(Number)
          .sort(
            (a, b) =>
              (getTradeableStapleCropUnits(ledger, b) ?? 0) - (getTradeableStapleCropUnits(ledger, a) ?? 0) || a - b
          )
      : [Number(AGGREGATE_GRAIN_KEY)];
    for (const goodId of goodIds) {
      const remaining = rn(wanted - units, 2);
      if (!(remaining > 0)) break;
      const drawn = drawFoodForExport(ledger, goodId, remaining);
      if (!(drawn.units > 0)) continue;
      byGood[String(goodId)] = rn((byGood[String(goodId)] ?? 0) + drawn.units, 2);
      units = rn(units + drawn.units, 2);
    }
  });
  if (!(units > 0)) return none;
  const paid = rn(Math.min(affordable, units * price), 2);
  account.change(-paid, "governance.granary_relief");
  postMarketCash(treasury, paid, "governance.granary_relief");
  return { units, paid, unitCost: rn(price, 2), byGood };
}

export function addGranaryReserve(
  gov: NobleHoldingGovernanceState,
  byGood: Readonly<Record<string, number>>,
  unitCost: number
): NobleHoldingGovernanceState {
  const before = getGranaryReserveUnits(gov);
  const reserve: Record<string, number> = { ...(gov.granaryReserveByGood ?? {}) };
  let added = 0;
  for (const [key, units] of Object.entries(byGood)) {
    if (!(units > 0)) continue;
    reserve[key] = rn((reserve[key] ?? 0) + units, 2);
    added += units;
  }
  const total = rn(before + added, 2);
  const previousCost = gov.granaryReserveUnitCost ?? unitCost;
  return {
    ...gov,
    granaryReserveByGood: reserve,
    granaryReserveWains: total,
    granaryReserveUnitCost: total > 0 ? rn((before * previousCost + added * unitCost) / total, 2) : 0
  };
}

/**
 * Returns `share` of the lord's reserve to the holding's market granary as relief. Grain goes back
 * as the crop it was bought as; aggregate grain lands in the largest crop lot once the market keeps lots.
 */
export function releaseGranaryReserve(
  holding: NobleHolding,
  gov: NobleHoldingGovernanceState,
  share: number
): NobleHoldingGovernanceState {
  const market = findPrimaryMarketForHolding(holding);
  const ledger = market?.foodLedger;
  const reserve: Record<string, number> = { ...(gov.granaryReserveByGood ?? {}) };
  if (!ledger) return gov;
  const unitCost = gov.granaryReserveUnitCost ?? 0;
  trackGranary(ledger, "governance.granary.release", () => {
    const largestCrop = hasCropLots(ledger)
      ? Object.entries(ledger.stapleCropInventories ?? {})
          .map(([id, inventory]) => ({
            id: Number(id),
            stored: inventory.age0 + inventory.age1 + inventory.age2 + (inventory.age3 ?? 0)
          }))
          .sort((a, b) => b.stored - a.stored || a.id - b.id)[0]?.id
      : undefined;
    for (const [key, held] of Object.entries(reserve)) {
      const units = rn(Math.min(held, held * share), 2);
      if (!(units > 0)) continue;
      let goodId = Number(key);
      if (hasCropLots(ledger) && (key === AGGREGATE_GRAIN_KEY || !ledger.stapleCropInventories?.[goodId])) {
        if (largestCrop === undefined) continue;
        goodId = largestCrop;
      }
      returnFoodExportToLedger(ledger, goodId, units, unitCost);
      const left = rn(held - units, 2);
      if (left > 0) reserve[key] = left;
      else delete reserve[key];
    }
  });
  const total = getGranaryReserveUnits({ granaryReserveByGood: reserve });
  return { ...gov, granaryReserveByGood: reserve, granaryReserveWains: total };
}
