/**
 * World-wide aggregate readers for Goods and Population — split out of goods-editor.ts (2026-08-08)
 * so they can be shared with the Goods Editor's table/CSV export *and* the Balance History snapshot
 * (balanceSnapshot.ts) without either depending on the other's controller-layer code. Pure reads
 * only: no mutation, no DOM/store side effects (`getAllStockData()` still reconciles retail
 * inventory into physical stock as a read-normalization step — see its own doc-comment).
 */

import {
  getBurgProductionRecords,
  getBurgRetailInventories,
  getBurgWholesaleInventories,
  getGoods,
  getMarketCellColumn,
  getMarkets,
  getMineOperations,
  getMineralDeposits,
  getSaltworks,
  getWorldContext
} from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { Goods, isGoodEnabled } from "./goods-generator";
import { granaryStock } from "./goodsAnnualBalance";
import { getGoodUnitsPerTon } from "./goodUnits";
import { getMineExtractionFactor } from "./mineOperations";
import { getMinedGoodName } from "./mineralResources";
import { Production } from "./production-generator";
import { getCellProduction } from "./production-utils";

export type StockSource = {
  name: string;
  type: "market" | "burg";
  x: number;
  y: number;
  id: number;
  stock: number;
};

export type GoodProduction = {
  burg: number;
  cell: number;
  industrial: number;
  market: Record<number, number>;
};

/**
 * Every enabled Good's current world-wide stock, broken down by where it physically sits
 * (market territory pools vs. burg retail/wholesale inventories), as the world holds it now.
 * Read-only: it used to reconcile retail inventory first, which made Balance History (UI) change
 * the simulated world (docs/plan/simulation-core-separation.md §23).
 */
export function getAllStockData(): Record<number, { total: number; sources: StockSource[] }> {
  const result: Record<number, { total: number; sources: StockSource[] }> = {};
  for (const good of getGoods().filter(isGoodEnabled)) {
    result[good.i] = { total: 0, sources: [] };
  }

  for (const market of getMarkets()) {
    const center = getWorldContext().pack.burgs[market.centerBurgId];
    const addMarketSource = (goodId: number, stock: number): void => {
      if (!result[goodId] || !(stock > 0)) return;
      result[goodId].total += stock;
      result[goodId].sources.push({
        name: market.name || center?.name || `Market ${market.i}`,
        type: "market",
        x: center?.x ?? 0,
        y: center?.y ?? 0,
        id: market.i,
        stock: rn(stock, 2)
      });
    };

    for (const [goodIdStr, { stock }] of Object.entries(market.goods)) {
      const goodId = +goodIdStr;
      if (!result[goodId] || stock <= 0) continue;
      const good = Goods.get(goodId);
      // The staple and its crops are held in the granary, read below: their market rows only copy the part
      // that may leave it, and read 0 while the granary holds its reserve.
      if (market.foodLedger && (good?.tags.includes("stapleFood") || good?.tags.includes("stapleCrop"))) continue;
      result[goodId].total += stock;
    }

    const ledger = market.foodLedger;
    if (!ledger) continue;
    // What the granary holds, overflow included (the annual balance's granaryStock): each crop, and the staple
    // food as their sum, the summary its row stands for.
    const granary = granaryStock(ledger);
    let held = 0;
    for (const [goodIdStr, units] of Object.entries(granary)) {
      const goodId = Number(goodIdStr);
      held += units;
      if (Goods.get(goodId)?.tags.includes("stapleCrop")) addMarketSource(goodId, rn(units, 2));
    }
    const staple = getGoods().find(good => good.tags.includes("stapleFood"));
    if (staple) addMarketSource(staple.i, rn(held, 2));
  }

  const stockByBurgAndGood = new Map<string, number>();
  const addPhysicalStock = (burgId: number, goodId: number, units: number): void => {
    if (!result[goodId] || !(units > 0.001)) return;
    const key = `${burgId}:${goodId}`;
    stockByBurgAndGood.set(key, (stockByBurgAndGood.get(key) ?? 0) + units);
  };
  for (const inventory of getBurgRetailInventories()) {
    for (const [goodId, stock] of Object.entries(inventory.goods)) {
      addPhysicalStock(inventory.burgId, Number(goodId), stock.onHand);
    }
  }
  for (const inventory of getBurgWholesaleInventories()) {
    for (const [goodId, units] of Object.entries(inventory.goods)) {
      addPhysicalStock(inventory.burgId, Number(goodId), units);
    }
  }
  for (const [key, stock] of stockByBurgAndGood) {
    const [burgIdString, goodIdString] = key.split(":");
    const burgId = Number(burgIdString);
    const goodId = Number(goodIdString);
    const burg = getWorldContext().pack.burgs[burgId];
    if (!burg || burg.removed || !result[goodId]) continue;
    result[goodId].sources.push({
      name: burg.name || `Burg ${burgId}`,
      type: "burg",
      x: burg.x ?? 0,
      y: burg.y ?? 0,
      id: burgId,
      stock: rn(stock, 2)
    });
  }

  for (const good of getGoods().filter(isGoodEnabled)) {
    result[good.i].total = rn(result[good.i].total, 2);
  }

  return result;
}

/**
 * The stock of all Goods in `getAllStockData()` together. A granary that holds named crops is listed there twice, as
 * each crop and as the staple food that sums them; here it counts once.
 */
export function getTotalStock(stockData: Readonly<Record<number, { readonly total: number }>>): number {
  let total = Object.values(stockData).reduce((sum, { total }) => sum + total, 0);
  const staple = getGoods().find(good => good.tags.includes("stapleFood"));
  if (!staple || !stockData[staple.i]) return total;
  for (const market of getMarkets()) {
    for (const [goodId, units] of Object.entries(granaryStock(market.foodLedger))) {
      if (stockData[+goodId] && Goods.get(+goodId)?.tags.includes("stapleCrop")) total -= rn(units, 2);
    }
  }
  return rn(total, 2);
}

/**
 * Every Good's current production (cell + burg, split out per market), by good id.
 * `preview: true` in `getCellProduction()` keeps this a read-only report — it must not cull fauna
 * stock (see `getRuralProductionContributions()`'s doc-comment in production-utils.ts), since it
 * runs from report/table contexts (Goods editor table, Balance History snapshot), not the real
 * production cycle.
 */
export function getProduction(): Record<number, GoodProduction> {
  const production: Record<number, GoodProduction> = {};
  const addProduction = (goodId: number, amount: number, type: "burg" | "cell" | "industrial", marketId?: number) => {
    if (!production[goodId]) production[goodId] = { burg: 0, cell: 0, industrial: 0, market: {} };
    production[goodId][type] += amount;
    if (marketId) production[goodId].market[marketId] = (production[goodId].market[marketId] ?? 0) + amount;
  };

  const productionByBiome = Goods.getBiomesProduction();
  const marketCells = getMarketCellColumn();
  for (const cellId of getWorldContext().pack.cells.i) {
    const produced = getCellProduction(cellId, productionByBiome, {
      preview: true
    });
    for (const goodId in produced) {
      addProduction(Number(goodId), produced[goodId] || 0, "cell", marketCells[cellId]);
    }
  }

  for (const burg of getWorldContext().pack.burgs) {
    if (!burg || burg.removed || !getBurgProductionRecords(burg).length) continue;
    const produced = Production.getBurgProduction(burg);
    for (const goodId in produced) {
      addProduction(Number(goodId), produced[goodId] || 0, "burg", burg.market);
    }
  }

  const saltGood = getGoods().find(good => good.name === "Salt" && isGoodEnabled(good));
  if (saltGood) {
    for (const saltworks of getSaltworks()) {
      if (!saltworks.active || saltworks.monthlyOutputBags <= 0) continue;
      addProduction(saltGood.i, saltworks.monthlyOutputBags, "industrial", saltworks.marketId);
    }
  }

  const goodsByName = new Map(getGoods().map(good => [good.name.toLowerCase(), good]));
  const depositsById = new Map(getMineralDeposits().map(deposit => [deposit.i, deposit]));
  for (const operation of getMineOperations()) {
    if (!operation.active) continue;
    const deposit = depositsById.get(operation.depositId);
    if (!deposit || deposit.exhausted) continue;
    const extractionFactor = getMineExtractionFactor(operation, deposit);
    if (!(extractionFactor > 0)) continue;
    for (const yieldInfo of deposit.yields) {
      const good = goodsByName.get(getMinedGoodName(yieldInfo.commodity));
      if (!good || !isGoodEnabled(good) || yieldInfo.reserveTons <= 0) continue;
      const units = (yieldInfo.annualCapacityTons * extractionFactor * getGoodUnitsPerTon(good)) / 12;
      addProduction(good.i, units, "industrial", operation.marketId);
    }
  }

  return production;
}

/**
 * Real (post-populationRate/urbanization) world population, split rural/urban. Rural comes from
 * `pack.cells.pop` (rural headcount points), urban from each Burg's `population` field — both are
 * scaled the same way the demographics/food systems scale them.
 */
export function getPopulationBreakdown(): {
  rural: number;
  urban: number;
  total: number;
} {
  const { pack, populationRate, urbanization } = getWorldContext();
  const rate = populationRate || 1;
  const urbanScale = rate * (urbanization || 1);
  let ruralPoints = 0;
  for (const cellId of pack.cells.i) ruralPoints += pack.cells.pop[cellId] ?? 0;
  const rural = ruralPoints * rate;
  const urban = pack.burgs.reduce((sum, burg) => sum + (burg?.removed ? 0 : (burg?.population ?? 0)), 0) * urbanScale;
  return { rural, urban, total: rural + urban };
}

/** Total world population — convenience wrapper around `getPopulationBreakdown()`. */
export function getTotalPopulation(): number {
  return getPopulationBreakdown().total;
}
