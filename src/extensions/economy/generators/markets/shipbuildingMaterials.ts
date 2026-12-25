import { getGoods, getMarkets, getWorldContext } from "@/extensions/economy/economyContext";
import {
  SHIPBUILDING_MATERIAL_IDS,
  type ShipbuildingMaterialRequestResult,
  type ShipbuildingMaterialShortage,
  type ShipbuildingMaterials,
  type ShipbuildingOwner
} from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { getMarketSettings } from "@/simulation/marketSettings";
import { postStateCash } from "../accounts";
import { creditHouseholdWealth, debitHouseholdWealth, getHouseholdWealth } from "../burgMarketLedgers";
import { getFellableWood, harvestWood } from "../forestStock";
import { type Good, isGoodEnabled } from "../goods-generator";
import { recordGoodFlow } from "../goodsBalanceLedger";
import { applyMarketPressure, customerBuyPrice, hasSettledPrice, isPricedByHouseholdDemand } from "../marketPricing";
import type { Market } from "../marketTypes";
import { roundMarketPrice } from "../priceElasticity";
import {
  getShipwrightWagePerPersonMonth,
  noteShipwrightWagePayment,
  SHIPWRIGHT_WAGES_CHANNEL
} from "../shipwrightWages";
import { creditStockOwner, payForStockDraw, type StockDrawPayer } from "../stockDrawPayment";
import { setStock } from "../stockMoves";
import type { MarketLookup } from "./marketNetwork";

/**
 * Credits a hull's material bill to the owners of the stock it came from: the farms for firewood, the
 * market for the rest (docs/plan/market-stock-draw-payments.md §3.7). `paid` is shared by each
 * material's share of the bill.
 */
export function creditShipbuildingMaterials(
  market: Market,
  required: ReadonlyArray<{ good: Good; amount: number; stock: { price: number } }>,
  paid: number,
  payerBurgId: number | undefined
): void {
  const costs = required.map(({ good, amount, stock }) => amount * customerBuyPrice(stock.price, payerBurgId, good.i));
  const total = costs.reduce((sum, cost) => sum + cost, 0);
  if (!(total > 0) || !(paid > 0)) return;
  let left = paid;
  required.forEach(({ good, amount }, index) => {
    const share = index === required.length - 1 ? left : rn((paid * costs[index]) / total, 2);
    left = rn(left - share, 2);
    creditStockOwner(market, good, amount, share, "shipbuilding.materials");
  });
}

/**
 * Atomically consumes construction materials from one market for Shipbuilding. No Deal is made.
 * `timberCellId` is the woodland the shipyard fells for its own timber: Wood is cut there first
 * and only the rest is bought from the market (docs/plan/farm-labour-calibration.md §21).
 * `payerBurgId` is the town whose households own the hull, `payerStateId` the State that owns it:
 * either pays the market its buying price for what is bought, or nothing is drawn
 * (docs/plan/carrier-freight-payment.md §8.3, unpaid-payments.md §3.4). The same payer pays the
 * shipwrights of `shipwright.personMonths` into the households of the yard's town `shipwright.yardBurgId`
 * (docs/plan/ship-value.md §6.4): when it cannot pay both, it pays neither.
 */
export function tryConsumeShipbuildingMaterials(
  network: MarketLookup,
  marketId: number,
  materials: ShipbuildingMaterials,
  timberCellId?: number,
  payerBurgId?: number,
  payerStateId?: number,
  shipwright?: { yardBurgId: number; owner: ShipbuildingOwner; personMonths: number }
): ShipbuildingMaterialRequestResult {
  // `marketById` is populated during generation; saved maps can reach this path
  // before an explicit `Markets.sync()`, so retain a canonical pack fallback.
  const market = network.get(marketId) ?? getMarkets().find(candidate => candidate.i === marketId);
  if (!market) return { status: "noMarket" };

  const required: Array<{ good: Good; amount: number; stock: { stock: number; price: number } }> = [];
  const missing: ShipbuildingMaterialShortage = {};

  const fellable = timberCellId !== undefined ? getFellableWood(timberCellId) : 0;
  let felled = 0;
  for (const material of SHIPBUILDING_MATERIAL_IDS) {
    let amount = materials[material] ?? 0;
    // A material the hull does not take needs no good (a steamship's nails).
    if (amount <= 0.000001) continue;
    const good = getGoods().find(candidate => candidate.name === material);
    if (!good || !isGoodEnabled(good)) return { status: "missingGood" };
    if (material === "Wood") {
      felled = Math.min(amount, fellable);
      amount -= felled;
    }
    if (amount <= 0.000001) continue;

    // Do not call getMarketGood() while validating: creating an empty stock row
    // would itself violate the all-or-nothing contract on a failed request.
    const stock = market.goods[good.i];
    if (!stock || stock.stock + 0.000001 < amount) {
      missing[material] = rn(Math.max(0, amount - (stock?.stock ?? 0)), 2);
      continue;
    }
    required.push({ good, amount, stock });
  }

  // Validate every material before touching a single stock row.
  if (Object.keys(missing).length) return { status: "insufficientMaterials", missing };
  const bill = rn(
    required.reduce(
      (sum, { good, amount, stock }) => sum + amount * customerBuyPrice(stock.price, payerBurgId, good.i),
      0
    ),
    2
  );
  const wages =
    shipwright && shipwright.personMonths > 0
      ? rn(shipwright.personMonths * getShipwrightWagePerPersonMonth(market), 2)
      : 0;
  const due = rn(bill + wages, 2);
  const payerState = payerStateId ? getWorldContext().pack.states[payerStateId] : undefined;
  let payer: StockDrawPayer | undefined;
  if (payerBurgId !== undefined && due > 0) {
    if (getHouseholdWealth(payerBurgId) + 0.000001 < due) return { status: "insufficientFunds" };
    payer = { kind: "burg", burgId: payerBurgId };
    if (bill > 0) {
      const paid = debitHouseholdWealth(payerBurgId, bill, "shipbuilding.materials");
      creditShipbuildingMaterials(market, required, paid, payerBurgId);
    }
    if (wages > 0 && shipwright) {
      const paid = debitHouseholdWealth(payerBurgId, wages, SHIPWRIGHT_WAGES_CHANNEL);
      creditHouseholdWealth(shipwright.yardBurgId, paid, SHIPWRIGHT_WAGES_CHANNEL);
      noteShipwrightWagePayment({
        yardBurgId: shipwright.yardBurgId,
        marketId,
        owner: shipwright.owner,
        payer: "burg",
        amount: paid
      });
    }
  } else if (payerState && !payerState.removed && due > 0) {
    if ((payerState.treasury ?? 0) + 0.000001 < due) return { status: "insufficientFunds" };
    payer = { kind: "state", state: payerState };
    if (bill > 0) {
      postStateCash(payerState, -bill, "shipbuilding.materials");
      creditShipbuildingMaterials(market, required, bill, payerBurgId);
    }
    if (wages > 0 && shipwright) {
      postStateCash(payerState, -wages, SHIPWRIGHT_WAGES_CHANNEL);
      creditHouseholdWealth(shipwright.yardBurgId, wages, SHIPWRIGHT_WAGES_CHANNEL);
      noteShipwrightWagePayment({
        yardBurgId: shipwright.yardBurgId,
        marketId,
        owner: shipwright.owner,
        payer: "state",
        amount: wages
      });
    }
  }

  if (felled > 0 && timberCellId !== undefined) harvestWood(timberCellId, felled);
  let tarUsed = 0;
  for (const { good, amount, stock } of required) {
    setStock(stock, good.i, rn(Math.max(0, stock.stock - amount), 2), "shipbuilding.materials");
    if (!isPricedByHouseholdDemand(good) && !hasSettledPrice(good))
      stock.price = roundMarketPrice(applyMarketPressure(good.value, stock.price, amount));
    recordGoodFlow({ direction: "sink", category: "shipbuilding", goodId: good.i, units: amount, marketId });
    if (good.name === "Tar") tarUsed += amount;
  }
  // Historical graving / hull-tallowing and launchway grease (Exchequer K.R. shipbuilding accounts):
  // consumes available market Tallow alongside Tar without ever blocking shipyard progress.
  const tallowPerTar = getMarketSettings().shipbuildingTallowPerTar;
  if (tarUsed > 0 && tallowPerTar > 0) {
    const tallowGood = getGoods().find(candidate => candidate.name === "Tallow" && isGoodEnabled(candidate));
    const tallowRow = tallowGood ? market.goods[tallowGood.i] : undefined;
    const tallowWanted = rn(tarUsed * tallowPerTar, 2);
    let tallowUsed =
      tallowGood && tallowRow && tallowRow.stock > 0 ? rn(Math.min(tallowRow.stock, tallowWanted), 2) : 0;
    // The hull's payer buys the tallow too, as far as its money goes (docs/plan/market-stock-draw-payments.md §3.6).
    if (tallowGood && tallowUsed > 0 && payer)
      tallowUsed = rn(payForStockDraw(market, tallowGood, tallowUsed, payer, "shipbuilding.materials"), 2);
    if (tallowGood && tallowRow && tallowUsed > 0) {
      setStock(tallowRow, tallowGood.i, rn(Math.max(0, tallowRow.stock - tallowUsed), 2), "shipbuilding.tallow");
      if (!isPricedByHouseholdDemand(tallowGood) && !hasSettledPrice(tallowGood))
        tallowRow.price = roundMarketPrice(applyMarketPressure(tallowGood.value, tallowRow.price, tallowUsed));
      recordGoodFlow({
        direction: "sink",
        category: "shipbuilding",
        goodId: tallowGood.i,
        units: tallowUsed,
        marketId
      });
    }
  }

  return { status: "fulfilled" };
}
