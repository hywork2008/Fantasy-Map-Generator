import { getBurgProductionRecords, getWorldContext } from "@/extensions/economy/economyContext";
import { getEconomyCalibrationState } from "@/extensions/economy/state/economyCalibrationStore";
import type { Burg } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { postBurgCash } from "../accounts";
import { getCraftMonthlySpend } from "../craftCredit";
import { getCalibratedMonthlyLots, getGoodDemandCalibration } from "../craftDemandCalibration";
import { laborPeople } from "../craftScale";
import { getMarketBuyerFactor, isCountrysideGood } from "../footwearDemand";
import { DEMAND_PRIORITY, type Good, getDemandTargets } from "../goods-generator";
import { recordGoodFlow } from "../goodsBalanceLedger";
import { openRuralTownBudget, recordRuralTownGoodsPaid } from "../householdWealth";
import { isLuxuryValueDemandEnabled } from "../luxuryDemand";
import { Markets } from "../markets-generator";
import type { ProductionRecord } from "../productionRecordTypes";
import { debitRuralHouseholdWealth } from "../ruralHouseholdWealth";
import { buyTownLuxuries } from "../townLuxuryPurchases";
import { scaleDemandTargets } from "./demandCoverage";
import type { DemandGoodCandidate, ProductionIndex } from "./productionTypes";

/**
 * Records a move on a town's own production shelf (`BurgProductionState.inventory`): what its workshops made onto it,
 * what they took from it as inputs, and what was left unsold. Transfers: the shelf is outside the market stock, and
 * these change no price or balance. Without them, a good made and used in the same town showed in no flow.
 */
export function recordBurgShelf(
  category: "burgShelfMade" | "burgShelfUse" | "burgShelfUnsold",
  goodId: number,
  units: number,
  marketId: number,
  burgId: number | undefined,
  relatedGoodId?: number
): void {
  if (!(units > 1e-9)) return;
  recordGoodFlow({ direction: "transfer", category, goodId, units, marketId, burgId, relatedGoodId });
}

export type RuralBudgetDemandEntry = {
  wantedUnits: number;
  availableStock: number;
  unitPrice: number;
};

/**
 * Water-filling scale factor in [0, 1] for countryside calibrated purchases in one market:
 * solves sum_g min(availableStock_g, scale * wantedUnits_g) * unitPrice_g = openBudget.
 * Goods whose scaled demand exceeds remaining stock take their full available stock and release
 * their unspendable demand back to the remaining budget, preventing scarce goods from depressing
 * the scale of abundant goods and leaving openRuralTownBudget unspent.
 */
export function solveRuralBudgetScale(openBudget: number, entries: readonly RuralBudgetDemandEntry[]): number {
  if (!(openBudget > 0)) return 0;
  const active = entries.filter(entry => entry.wantedUnits > 0 && entry.availableStock > 0.01 && entry.unitPrice > 0);
  if (!active.length) return 1;
  const maxBuyableBill = active.reduce(
    (sum, entry) => sum + Math.min(entry.availableStock, entry.wantedUnits) * entry.unitPrice,
    0
  );
  if (maxBuyableBill <= openBudget) return 1;

  let remainingBudget = openBudget;
  const uncapped = new Set(active);
  let scale = 1;
  while (uncapped.size > 0) {
    let uncappedBill = 0;
    for (const entry of uncapped) uncappedBill += entry.wantedUnits * entry.unitPrice;
    if (!(uncappedBill > 0)) return 0;
    scale = Math.min(1, remainingBudget / uncappedBill);
    let cappedAny = false;
    for (const entry of [...uncapped]) {
      if (scale * entry.wantedUnits > entry.availableStock) {
        remainingBudget = Math.max(0, remainingBudget - entry.availableStock * entry.unitPrice);
        uncapped.delete(entry);
        cappedAny = true;
      }
    }
    if (!cappedAny) break;
  }
  return scale;
}

/** A step of PRODUCTION_CYCLE_STEPS. */
export function fillBurgsDemand(sortedBurgs: Burg[], index: ProductionIndex): void {
  const calibratedPurchases = getEconomyCalibrationState().applyCalibration
    ? index.goods.filter(good => getGoodDemandCalibration(good.name)?.householdPurchase)
    : [];
  // Precompute each market's water-filling rural budget scale across all towns and countryside
  // goods (Boots, Candles, Leather Goods), tracking remaining market stock after towns' own
  // purchases so scarce goods never over-count stock across burgs and leave openBudget unspent.
  // Note: this pre-pass is an approximation (it deducts all burgs' urban purchases upfront and
  // ignores later category-demand stock draws and intra-loop price moves); openRuralTownBudget()
  // still enforces the exact remaining budget ceiling on each individual purchase.
  const ruralBudgetScaleByMarket = new Map<number, number>();
  if (calibratedPurchases.length) {
    const rate = Math.max(0, getWorldContext().populationRate ?? 0) || 1;
    const remainingStockByMarket = new Map<number, Map<number, number>>();
    const ruralDemandByMarket = new Map<number, Map<number, { wantedUnits: number; wantedBill: number }>>();
    for (const burg of sortedBurgs) {
      if (!burg.i || burg.removed || !burg.market) continue;
      const market = Markets.get(burg.market);
      if (!market) continue;
      const laborPeopleBurg = laborPeople(rn(burg.population || 0, 2), rate);
      let remainingTreasury = burg.treasury || 0;
      let marketStocks = remainingStockByMarket.get(market.i);
      if (!marketStocks) {
        marketStocks = new Map<number, number>();
        remainingStockByMarket.set(market.i, marketStocks);
      }
      for (const good of calibratedPurchases) {
        const marketGood = market.goods[good.i];
        if (!marketStocks.has(good.i)) marketStocks.set(good.i, Math.max(0, marketGood?.stock ?? 0));
        const stock = marketStocks.get(good.i) ?? 0;
        if (!(stock > 0.01) || !marketGood) continue;
        const units = getCalibratedMonthlyLots({
          goodName: good.name,
          laborPeopleBurg,
          port: Boolean(burg.port),
          capital: Boolean(burg.capital),
          market
        });
        if (!(units > 0.001)) continue;
        const price = Markets.customerBuyPrice(marketGood.price, burg.i, good.i);
        if (!(price > 0)) continue;
        const ruralShare = isCountrysideGood(good.name) ? 1 - 1 / getMarketBuyerFactor(market) : 0;
        const ruralUnits = units * ruralShare;
        const urbanUnits = units - ruralUnits;
        if (remainingTreasury > 0.01 && urbanUnits > 0.001) {
          const urbanBought = rn(Math.min(urbanUnits, stock, remainingTreasury / price), 2);
          if (urbanBought >= 0.01) {
            marketStocks.set(good.i, rn(Math.max(0, stock - urbanBought), 2));
            remainingTreasury = rn(Math.max(0, remainingTreasury - urbanBought * price), 2);
          }
        }
        if (!(ruralUnits > 0.001)) continue;
        let goodDemands = ruralDemandByMarket.get(market.i);
        if (!goodDemands) {
          goodDemands = new Map();
          ruralDemandByMarket.set(market.i, goodDemands);
        }
        const row = goodDemands.get(good.i) ?? { wantedUnits: 0, wantedBill: 0 };
        row.wantedUnits += ruralUnits;
        row.wantedBill += ruralUnits * price;
        goodDemands.set(good.i, row);
      }
    }
    for (const [marketId, goodDemands] of ruralDemandByMarket) {
      const market = Markets.get(marketId);
      if (!market) continue;
      const marketStocks = remainingStockByMarket.get(marketId);
      const entries: RuralBudgetDemandEntry[] = [];
      for (const [goodId, row] of goodDemands) {
        const availableStock = marketStocks?.get(goodId) ?? 0;
        if (row.wantedUnits > 0 && row.wantedBill > 0 && availableStock > 0.01) {
          entries.push({
            wantedUnits: row.wantedUnits,
            availableStock,
            unitPrice: row.wantedBill / row.wantedUnits
          });
        }
      }
      if (!entries.length) continue;
      ruralBudgetScaleByMarket.set(marketId, solveRuralBudgetScale(openRuralTownBudget(market), entries));
    }
  }
  for (const burg of sortedBurgs) {
    if (!burg.i || burg.removed || !burg.market) continue;
    const demandTargets = scaleDemandTargets(getDemandTargets(burg.population || 0), index);
    // Clothing is consumed by the textile household ledger below, which includes rural residents
    // and avoids charging a city Burg treasury for the whole market's countryside.
    const clothingIndex = DEMAND_PRIORITY.indexOf("clothing");
    if (clothingIndex >= 0) demandTargets[clothingIndex] = 0;
    fillDemandFromMarket({
      burg,
      demandCoverageByGood: index.demandCoverageByGood,
      demandGoodsByCategory: index.demandGoodsByCategory,
      demandTargets,
      records: getBurgProductionRecords(burg),
      calibratedPurchases,
      ruralBudgetScale: ruralBudgetScaleByMarket.get(burg.market) ?? 1
    });
  }
}

export function fillDemandFromMarket({
  burg,
  demandCoverageByGood,
  demandGoodsByCategory,
  demandTargets,
  records,
  calibratedPurchases = [],
  ruralBudgetScale = 1
}: {
  burg: Burg;
  demandCoverageByGood: number[][];
  demandGoodsByCategory: DemandGoodCandidate[][];
  demandTargets: number[];
  records: ProductionRecord[];
  calibratedPurchases?: readonly Good[];
  ruralBudgetScale?: number;
}): void {
  const market = Markets.get(burg.market);
  if (!market) return;

  const demandCoverage = new Array(DEMAND_PRIORITY.length).fill(0);
  const addCoverage = (goodId: number, units: number) => {
    const coverage = demandCoverageByGood[goodId];
    for (let categoryIndex = 0; categoryIndex < DEMAND_PRIORITY.length; categoryIndex++)
      if (coverage?.[categoryIndex]) demandCoverage[categoryIndex] += units * coverage[categoryIndex];
  };

  // Goods with a per-head floor the town wears out or burns each month (Boots, Candles) are bought
  // to that floor first; the cheapest utilities bought less, and the craft stopped on the unsold
  // stock (docs/plan/urban-craft-staffing.md §10.4). What they cover counts toward the categories.
  if (calibratedPurchases.length) {
    const rate = Math.max(0, getWorldContext().populationRate ?? 0) || 1;
    const laborPeopleBurg = laborPeople(rn(burg.population || 0, 2), rate);
    for (const good of calibratedPurchases) {
      const units = getCalibratedMonthlyLots({
        goodName: good.name,
        laborPeopleBurg,
        port: Boolean(burg.port),
        capital: Boolean(burg.capital),
        market
      });
      if (!(units > 0.001) || (market.goods[good.i]?.stock ?? 0) <= 0.01) continue;
      // Footwear and candles for everyone: the farm families' share is paid from their month in town
      // (docs/plan/leather-uses.md §4.1, rural-town-spending.md §4.2), the rest by the town.
      const ruralShare = isCountrysideGood(good.name) ? 1 - 1 / getMarketBuyerFactor(market) : 0;
      const ruralUnits = units * ruralShare;
      const budget = burg.treasury || 0;
      if (budget > 0.01) {
        const deal = Markets.buy({ burg, good, units: units - ruralUnits, budget, flow: { category: "burgDemand" } });
        if (deal) {
          records.push({ dealId: deal.i });
          postBurgCash(burg, -(deal.units * deal.price), "burg.demandPurchase");
          addCoverage(good.i, deal.units);
        }
      }
      if (ruralUnits > 0.001 && (market.goods[good.i]?.stock ?? 0) > 0.01) {
        const openBudget = openRuralTownBudget(market);
        const availableStock = market.goods[good.i]?.stock ?? 0;
        const itemPrice = Markets.customerBuyPrice(market.goods[good.i].price, burg.i, good.i);
        const targetUnits = Math.min(availableStock, ruralBudgetScale < 1 ? ruralUnits * ruralBudgetScale : ruralUnits);
        const ruralBudget =
          ruralBudgetScale < 1 && itemPrice > 0 ? Math.min(openBudget, rn(targetUnits * itemPrice, 2)) : openBudget;
        if (!(ruralBudget > 0.01)) continue;
        const deal = Markets.buy({
          burg,
          good,
          units: ruralUnits,
          budget: ruralBudget,
          flow: { category: "burgDemand" }
        });
        if (!deal) continue;
        records.push({ dealId: deal.i });
        const paid = debitRuralHouseholdWealth(market, rn(deal.units * deal.price, 2), "burg.demandPurchase");
        recordRuralTownGoodsPaid(market, paid);
      }
    }
  }

  // docs/plan/luxury-value-demand.md §3: with the value demand on, luxuries are bought from a
  // budget after every other category instead of by unit count.
  const luxuryIndex = isLuxuryValueDemandEnabled() ? DEMAND_PRIORITY.indexOf("luxury") : -1;

  // A good calibrated per head (Preserved food, Candles) is bought for the categories up to that
  // month's floor and no further: the cheapest left in a category otherwise took all that was made,
  // as it took the shipwrights' Tar while Tar had a household row (docs/plan/town-demand-coverage.md §4).
  const applyCalibration = getEconomyCalibrationState().applyCalibration;
  const perHeadLeft = new Map<number, number>();
  const perHeadCap = (good: Good): number => {
    const known = perHeadLeft.get(good.i);
    if (known !== undefined) return known;
    const row = applyCalibration ? getGoodDemandCalibration(good.name) : undefined;
    const cap = row?.provenances.includes("householdPerCapita")
      ? getCalibratedMonthlyLots({
          goodName: good.name,
          laborPeopleBurg: laborPeople(
            rn(burg.population || 0, 2),
            Math.max(0, getWorldContext().populationRate ?? 0) || 1
          ),
          port: Boolean(burg.port),
          capital: Boolean(burg.capital),
          market
        })
      : Number.POSITIVE_INFINITY;
    perHeadLeft.set(good.i, cap);
    return cap;
  };

  for (let categoryIndex = 0; categoryIndex < DEMAND_PRIORITY.length; categoryIndex++) {
    if (categoryIndex === luxuryIndex) continue;
    let shortage = Math.max(0, demandTargets[categoryIndex] - demandCoverage[categoryIndex]);
    if (shortage <= 0.001) continue;

    const candidates = demandGoodsByCategory[categoryIndex];
    const sortedCandidates: { candidate: DemandGoodCandidate; costPerCoverage: number }[] = [];
    for (const candidate of candidates) {
      const marketGood = market.goods[candidate.goodId];
      const stock = marketGood?.stock || 0;
      if (stock <= 0.01) continue;
      const price = Markets.customerBuyPrice(marketGood.price, market.centerBurgId, candidate.goodId);
      const costPerCoverage = price / candidate.coverageWeight;
      sortedCandidates.push({ candidate, costPerCoverage });
    }
    sortedCandidates.sort((a, b) => a.costPerCoverage - b.costPerCoverage);

    // Keep 1 month of trailing craft working capital in burg.treasury for non-food categories
    // so utilities/construction/luxury purchases do not drain workshops to 0 (food always stays unrestricted).
    const craftReserve = DEMAND_PRIORITY[categoryIndex] === "food" ? 0 : getCraftMonthlySpend(burg.i);
    for (const { candidate } of sortedCandidates) {
      if (shortage <= 0.001) break;

      const budget = Math.max(0, (burg.treasury || 0) - craftReserve);
      if (budget <= 0.01) break;

      const units = Math.min(shortage / candidate.coverageWeight, perHeadCap(candidate.good));
      if (!(units > 0.001)) continue;
      const deal = Markets.buy({ burg, good: candidate.good, units, budget, flow: { category: "burgDemand" } });
      if (!deal) continue;
      perHeadLeft.set(candidate.goodId, perHeadCap(candidate.good) - deal.units);

      records.push({ dealId: deal.i });
      const totalCost = deal.units * deal.price;
      postBurgCash(burg, -totalCost, "burg.demandPurchase");
      addCoverage(candidate.goodId, deal.units);

      shortage = Math.max(0, demandTargets[categoryIndex] - demandCoverage[categoryIndex]);
    }
  }

  if (luxuryIndex >= 0) for (const deal of buyTownLuxuries(burg).deals) records.push({ dealId: deal.i });
}
