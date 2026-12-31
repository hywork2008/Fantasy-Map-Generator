/** Rural households own paid materials and receive private products; cities earn only the processing fee. */

import {
  getGoods,
  getOrCreateTextileCommissionTable,
  getSimulationMonth,
  getSimulationYear,
  getStrategicLaborMarkets
} from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { postMarketCash } from "./accounts";
import { creditHouseholdWealth } from "./burgMarketLedgers";
import { laborPointsForLots } from "./craftDemandCalibration";
import { putDyeTurnFirst } from "./dyeColours";
import { isGoodEnabled } from "./goods-generator";
import { recordGoodFlow } from "./goodsBalanceLedger";
import type { Market } from "./marketTypes";
import { debitRuralHouseholdWealth, getRuralHouseholdWealth } from "./ruralHouseholdWealth";
import { getRuralTextileChains } from "./ruralTextileChains";
import type { RuralTextileProduction } from "./ruralTextileProduction";
import { setStock } from "./stockMoves";
import { getManufactureWageRate } from "./strategicLaborMarkets";
import { getSubsistenceWage } from "./subsistenceWage";
import type { TextileCommissionLedger } from "./textileCommissionTypes";
import { getBeddingCashBudget } from "./textileHouseholdPolicy";
import { HOUSEHOLD_GARMENT_NAMES } from "./textileRecipeContracts";
import { getUrbanCraftCapacityRecords } from "./urbanCraftCapacity";

export interface TextileCommissionRequest {
  budget: number;
  garmentNeed: number;
  wardrobeNeed: number;
  wardrobePrice: number;
  blanketNeed: number;
  blanketStock: number;
  blanketPrice: number;
}

/** Only current-cycle, calibrated, unused work can serve these immediate paid orders. */
function runTextileCommissions(
  market: Market,
  home: RuralTextileProduction,
  request: TextileCommissionRequest,
  estimate: boolean,
  onLaborUsed?: (burgId: number, points: number) => void
): TextileCommissionLedger {
  const year = getSimulationYear();
  const month = getSimulationMonth();
  const result: TextileCommissionLedger = {
    marketId: market.i,
    year,
    month,
    garments: 0,
    blankets: 0,
    garmentSpending: 0,
    blanketSpending: 0,
    materialSpending: 0,
    serviceSpending: 0,
    jobs: []
  };
  const table = getOrCreateTextileCommissionTable();
  if (!table || (table[market.i]?.year === year && table[market.i]?.month === month)) return result;
  if (!estimate) table[market.i] = result;
  const workers = getUrbanCraftCapacityRecords()
    .filter(
      row =>
        row.marketId === market.i && row.year === year && row.month === month && row.calibrated && row.unusedPoints > 0
    )
    .sort((a, b) => a.burgId - b.burgId)
    .map(row => (estimate ? { ...row } : row));
  const laborMarket = getStrategicLaborMarkets().find(row => row.marketId === market.i);
  const chains = getRuralTextileChains(getGoods().filter(isGoodEnabled));
  // A dyed cloth also costs its dye (docs/plan/dyes-lead-pewter-1300.md §2.2).
  const materialCost = (chain: (typeof chains)[number]) =>
    chain.clothPerProduct *
    (chain.inputPerCloth * (market.goods[chain.input.i]?.price ?? Infinity) +
      (chain.dye ? chain.dyePerCloth * (market.goods[chain.dye.i]?.price ?? Infinity) : 0));
  chains.sort(
    (a, b) =>
      Number(b.product.name !== "Wool Blankets") - Number(a.product.name !== "Wool Blankets") ||
      materialCost(a) - materialCost(b)
  );
  putDyeTurnFirst(market, chains);
  const previewStocks = new Map<number, { stock: number; price: number }>();
  const stockRow = (goodId: number) => {
    const row = market.goods[goodId];
    if (estimate && row && !previewStocks.has(goodId))
      previewStocks.set(goodId, {
        price: row.price,
        stock: Math.max(0, row.stock - (home.inputOrders?.[goodId] ?? 0))
      });
    return estimate ? previewStocks.get(goodId) : row;
  };
  // An estimate takes from its preview copies, which are no market stock: only a settlement posts to the stock ledger.
  const takeStock = (row: { stock: number }, goodId: number, units: number) => {
    const next = Math.max(0, row.stock - units);
    if (estimate) row.stock = next;
    else setStock(row, goodId, next, "textile.commission");
  };
  let cash = Math.max(
    0,
    getRuralHouseholdWealth(market) - (estimate ? home.garmentSpending + home.blanketSpending : 0)
  );
  for (const chain of chains) {
    const garment = HOUSEHOLD_GARMENT_NAMES.has(chain.product.name);
    for (const worker of workers) {
      const stock = stockRow(chain.input.i);
      if (!stock || !(stock.price > 0) || !Number.isFinite(stock.price)) continue;
      const dyeStock = chain.dye ? stockRow(chain.dye.i) : undefined;
      if (chain.dye && (!dyeStock || !(dyeStock.price > 0) || !Number.isFinite(dyeStock.price))) continue;
      const wage = getManufactureWageRate(laborMarket, chain.product, getSubsistenceWage(market));
      if (!(wage > 0) || !Number.isFinite(wage)) continue;
      const weavingWage = chain.weavesCloth
        ? getManufactureWageRate(laborMarket, chain.cloth, getSubsistenceWage(market))
        : 0;
      if (chain.weavesCloth && (!(weavingWage > 0) || !Number.isFinite(weavingWage))) continue;
      const tailoringWork = laborPointsForLots(chain.product.name, 1, worker.populationRate);
      const weavingWork = chain.weavesCloth
        ? chain.clothPerProduct * laborPointsForLots(chain.cloth.name, 1, worker.populationRate)
        : 0;
      const workPerLot = tailoringWork + weavingWork;
      const inputPerLot = chain.clothPerProduct * chain.inputPerCloth;
      const dyePerLot = chain.dye ? chain.clothPerProduct * chain.dyePerCloth : 0;
      const materialPerLot = stock.price * inputPerLot + (dyeStock ? dyeStock.price * dyePerLot : 0);
      const servicePerLot = tailoringWork * wage + weavingWork * weavingWage;
      const remainingBudget = Math.max(
        0,
        request.budget - home.garmentSpending - home.blanketSpending - result.garmentSpending - result.blanketSpending
      );
      const beddingBudget = Math.max(
        0,
        getBeddingCashBudget(
          request.budget,
          request.wardrobeNeed,
          request.wardrobePrice,
          home.garments + result.garments,
          home.garmentSpending + result.garmentSpending
        ) -
          home.blanketSpending -
          result.blanketSpending
      );
      const need = garment
        ? Math.max(0, request.garmentNeed - home.garments - result.garments)
        : Math.max(
            0,
            request.blanketNeed -
              home.blankets -
              result.blankets -
              Math.min(request.blanketStock, beddingBudget / request.blanketPrice)
          );
      const budget = Math.min(cash, remainingBudget, garment ? remainingBudget : beddingBudget);
      const units = Math.min(
        need,
        Math.max(0, stock.stock) / inputPerLot,
        dyeStock && dyePerLot > 0 ? Math.max(0, dyeStock.stock) / dyePerLot : Infinity,
        worker.unusedPoints / workPerLot,
        budget / (materialPerLot + servicePerLot)
      );
      let material = Math.floor(Math.max(0, units) * materialPerLot * 100 + 1e-9) / 100;
      let made = material / materialPerLot;
      let fee = Math.ceil(made * servicePerLot * 100 - 1e-9) / 100;
      while (material > 0 && material + fee > budget + 1e-9) {
        material = rn(material - 0.01, 2);
        made = material / materialPerLot;
        fee = Math.ceil(made * servicePerLot * 100 - 1e-9) / 100;
      }
      if (!(material > 0) || !(fee > 0)) continue;
      const bill = rn(material + fee, 2);
      if (!estimate && debitRuralHouseholdWealth(market, bill, "textile.commission") < bill - 1e-9)
        throw new Error("Textile commission cash changed during settlement");
      cash = Math.max(0, cash - bill);
      if (!estimate) {
        market.marketTreasury ??= { balance: 0 };
        postMarketCash(market.marketTreasury, material, "textileCommission.material");
        creditHouseholdWealth(worker.burgId, fee, "textile.commission");
      }
      const inputUnits = made * inputPerLot;
      const work = made * workPerLot;
      takeStock(stock, chain.input.i, inputUnits);
      const dyeUnits = made * dyePerLot;
      if (dyeStock && chain.dye && dyeUnits > 0) takeStock(dyeStock, chain.dye.i, dyeUnits);
      worker.chargedPoints += work;
      worker.unusedPoints = Math.max(0, worker.unusedPoints - work);
      worker.textilePoints += work;
      worker.commissionPoints = (worker.commissionPoints ?? 0) + work;
      if (!estimate) onLaborUsed?.(worker.burgId, work);
      result.materialSpending += material;
      result.serviceSpending += fee;
      if (garment) {
        result.garments += made;
        result.garmentSpending += bill;
      } else {
        result.blankets += made;
        result.blanketSpending += bill;
      }
      result.jobs.push({
        burgId: worker.burgId,
        inputGoodId: chain.input.i,
        inputUnits,
        productGoodId: chain.product.i,
        productUnits: made,
        materialPayment: material,
        servicePayment: fee,
        laborPoints: work,
        weavingLaborPoints: made * weavingWork,
        tailoringLaborPoints: made * tailoringWork,
        clothGoodId: chain.cloth.i,
        clothUnits: made * chain.clothPerProduct,
        ...(chain.dye && dyeUnits > 0 ? { dyeGoodId: chain.dye.i, dyeUnits } : {}),
        status: "delivered"
      });
      if (!estimate) {
        recordGoodFlow({
          direction: "sink",
          category: "recipeInput",
          goodId: chain.input.i,
          units: inputUnits,
          marketId: market.i,
          burgId: worker.burgId,
          relatedGoodId: chain.weavesCloth ? chain.cloth.i : chain.product.i
        });
        if (chain.dye && dyeUnits > 0)
          recordGoodFlow({
            direction: "sink",
            category: "recipeInput",
            goodId: chain.dye.i,
            units: dyeUnits,
            marketId: market.i,
            burgId: worker.burgId,
            relatedGoodId: chain.cloth.i
          });
        if (chain.weavesCloth) {
          recordGoodFlow({
            direction: "source",
            category: "burgCraft",
            goodId: chain.cloth.i,
            units: made * chain.clothPerProduct,
            marketId: market.i,
            burgId: worker.burgId
          });
          recordGoodFlow({
            direction: "sink",
            category: "recipeInput",
            goodId: chain.cloth.i,
            units: made * chain.clothPerProduct,
            marketId: market.i,
            burgId: worker.burgId,
            relatedGoodId: chain.product.i,
            offMarket: true
          });
        }
        recordGoodFlow({
          direction: "source",
          category: "burgCraft",
          goodId: chain.product.i,
          units: made,
          marketId: market.i,
          burgId: worker.burgId
        });
        recordGoodFlow({
          direction: "sink",
          category: "householdTextiles",
          goodId: chain.product.i,
          units: made,
          marketId: market.i,
          burgId: worker.burgId
        });
      }
    }
  }
  return result;
}

export function settleTextileCommissions(
  market: Market,
  home: RuralTextileProduction,
  request: TextileCommissionRequest,
  onLaborUsed?: (burgId: number, points: number) => void
): TextileCommissionLedger {
  return runTextileCommissions(market, home, request, false, onLaborUsed);
}

export function estimateTextileCommissions(
  market: Market,
  home: RuralTextileProduction,
  request: TextileCommissionRequest
): TextileCommissionLedger {
  return runTextileCommissions(market, home, request, true);
}
