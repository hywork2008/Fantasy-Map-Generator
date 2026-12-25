import {
  getDeals,
  getMarkets,
  getOrCreateCumulativeGoodsSales,
  getOrCreateMarketGoodProductionTotals,
  getWorldContext
} from "@/extensions/economy/economyContext";
import type { Burg } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { setBurgCash, setMarketCash } from "../accounts";
import { recordCraftIncome } from "../craftCredit";
import { observeCraftMoney } from "../craftMoneyObserver";
import { recordFoodMarketIntake } from "../foodProcessingLedger";
import { type Good, isGoodEnabled } from "../goods-generator";
import { recordGoodFlow } from "../goodsBalanceLedger";
import { getCraftDomainForGood } from "../guildKnowledgeTypes";
import { addCraftClaim, craftClaims, ensureCraftClaims } from "../marketClaims";
import { observeMarketGoodMoney } from "../marketGoodMoney";
import {
  applyMarketPressure,
  CUSTOMER_PRICE_DIGITS,
  hasSettledPrice,
  isPricedByHouseholdDemand
} from "../marketPricing";
import { getMarketGood } from "../marketPurchases";
import type { Deal, Market } from "../marketTypes";
import { payRemovedTown } from "../orphanedAssets";
import { settlePayables } from "../payables";
import { roundMarketPrice } from "../priceElasticity";
import { addWholesaleGoodStock } from "../retailInventory";
import { setStock } from "../stockMoves";
import { customerSellPrice } from "./customerPrices";
import type { MarketLookup } from "./marketNetwork";
import { getCraftSaleToll } from "./tradeTerms";

export function sell(
  network: MarketLookup,
  {
    burg,
    good,
    units,
    taxRate,
    budget = Infinity,
    exactUnits = false
  }: {
    burg: Burg;
    good: Good;
    units: number;
    taxRate: number;
    /** Producer-purchase cash reserved for this Burg in the current production cycle. */
    budget?: number;
    exactUnits?: boolean;
  }
): Deal | null {
  if (!isGoodEnabled(good)) return null;
  const market = network.get(burg.market);
  if (!market || units <= 0) return null;

  const marketGood = getMarketGood(market, good);
  const price = customerSellPrice(marketGood.price, burg.i, good.i);
  // A price of nothing buys nothing: dividing an empty budget by it made the market's cash NaN (docs/analytics/bulk-building-materials-20261222.md).
  if (!(price > 0)) return null;
  const treasury = market.marketTreasury ?? { balance: 0 };
  // General-goods sales are actual wholesale purchases. A Market cannot create a
  // producer's revenue merely by accepting inventory: it needs cash on hand first.
  // `budget` additionally prevents an earlier Burg from consuming another Burg's
  // population-weighted share of that cash.
  const maintenanceReach = 0.25 + 0.75 * (market.maintenanceCondition ?? 1);
  const available = Math.min(units, budget / price, (treasury.balance * maintenanceReach) / price);
  const actualUnits = exactUnits ? available : rn(available, 2);
  if (actualUnits < (exactUnits ? 1e-12 : 0.01)) return null;
  const grossRevenue = exactUnits ? actualUnits * price : rn(actualUnits * price, 2);
  const tax = exactUnits ? actualUnits * price * taxRate : rn(actualUnits * price * taxRate, 2);
  setMarketCash(
    treasury,
    exactUnits ? Math.max(0, treasury.balance - grossRevenue) : rn(Math.max(0, treasury.balance - grossRevenue), 2),
    "market.burgSale"
  );
  market.marketTreasury = treasury;
  observeMarketGoodMoney({
    marketId: market.i,
    goodId: good.i,
    channel: "market.burgSale",
    amount: -grossRevenue,
    units: actualUnits
  });
  const deals = getDeals();
  const deal: Deal = {
    i: deals.length,
    seller: burg.i!,
    sellerType: "burg",
    buyer: market.i,
    buyerType: "market",
    good: good.i,
    units: actualUnits,
    price,
    tax
  };
  deals.push(deal);
  receiveBurgGoods(market, marketGood, burg, good, actualUnits, exactUnits);

  return deal;
}

/**
 * Takes a town's units into the market's stock, sold or consigned: the stock and its depot, the
 * flow and food records, the price pressure and the sales counters.
 */
export function receiveBurgGoods(
  market: Market,
  marketGood: Market["goods"][number],
  burg: Burg,
  good: Good,
  actualUnits: number,
  exactUnits: boolean
): void {
  setStock(
    marketGood,
    good.i,
    exactUnits ? marketGood.stock + actualUnits : rn(marketGood.stock + actualUnits, 2),
    "burg.receive"
  );
  recordGoodFlow({
    direction: "source",
    category: "burgCraft",
    goodId: good.i,
    units: actualUnits,
    marketId: market.i,
    burgId: burg.i,
    guildDomain: getCraftDomainForGood(good.name) ?? undefined
  });
  recordFoodMarketIntake(market, good.name, actualUnits);
  // A burg's automatic production reaches its own collection/wholesale depot first.
  // Market.goods remains the canonical market-wide total; this records its physical location.
  addWholesaleGoodStock(burg.i!, market.i, good.i, actualUnits);

  if (!isPricedByHouseholdDemand(good) && !hasSettledPrice(good))
    marketGood.price = roundMarketPrice(applyMarketPressure(good.value, marketGood.price, -actualUnits));

  // Cumulative-sales counter for the Goods Editor (docs/temp/0807-alcoholic.md's Balance History
  // investigation surfaced the need for a session-long "units sold" figure distinct from the
  // per-cycle `production` snapshot and the deals list, which is wiped every cycle). Persists until
  // explicitly reset. addRuralOutput() below records the same counter for rural/biome-produced goods,
  // which never reach the market through this burg-manufacture path.
  const salesTable = getOrCreateCumulativeGoodsSales();
  if (salesTable) salesTable[good.i] = rn((salesTable[good.i] ?? 0) + actualUnits, 2);

  // Market-scoped counterpart of the above, keyed "marketId:goodId" — see
  // getOrCreateMarketGoodProductionTotals()'s doc-comment for the consumer (faunaPopulation.ts's
  // §4.5 demand sampling) that needs per-market granularity the world-wide table above can't give.
  const marketProductionTable = getOrCreateMarketGoodProductionTotals();
  if (marketProductionTable) {
    const key = `${market.i}:${good.i}`;
    marketProductionTable[key] = rn((marketProductionTable[key] ?? 0) + actualUnits, 2);
  }
}

/**
 * Holds town goods the market's cash could not buy on consignment (Simulation settings
 * `craftSalePayment`, docs/plan/market-goods-settlement.md §2.2): they join the stock now, and
 * the town is paid what they were worth once they have sold (`settleCraftConsignments`). Returns
 * the units taken.
 */
export function consign(
  network: MarketLookup,
  {
    burg,
    good,
    units,
    exactUnits = false
  }: {
    burg: Burg;
    good: Good;
    units: number;
    exactUnits?: boolean;
  }
): number {
  if (!isGoodEnabled(good) || !burg.i) return 0;
  const market = network.get(burg.market);
  if (!market || !(units > 0)) return 0;
  const marketGood = getMarketGood(market, good);
  const price = customerSellPrice(marketGood.price, burg.i, good.i);
  const actualUnits = exactUnits ? units : rn(units, 2);
  if (!(price > 0) || actualUnits < (exactUnits ? 1e-12 : 0.01)) return 0;
  market.marketTreasury ??= { balance: 0 };
  const treasury = market.marketTreasury;
  treasury.craftConsigned ??= {};
  const byBurg = treasury.craftConsigned[good.i] ?? {};
  treasury.craftConsigned[good.i] = byBurg;
  const held = byBurg[burg.i] ?? [0, 0];
  byBurg[burg.i] = [held[0] + actualUnits, rn(held[1] + actualUnits * price, 2)];
  // Owed to the town once sold, at this price: counted as the market's cost when it takes the goods.
  observeMarketGoodMoney({
    marketId: market.i,
    goodId: good.i,
    channel: "craft.consign",
    amount: -actualUnits * price,
    units: actualUnits
  });
  receiveBurgGoods(market, marketGood, burg, good, actualUnits, exactUnits);
  return actualUnits;
}

/**
 * Consigned goods sell first. What of each good's consigned units is no longer in stock has
 * sold, and its worth is owed to the towns; the market pays what it owes from its cash as a sale
 * with its sales tax. Runs twice per cycle: at cycle start (before procurement budgets) and
 * after demand/household steps (before craft-credit settlement and market surplus payout). When
 * `shareCashWithRuralPayables` is set, limited cash is split pro-rata with rural payables due
 * this month.
 */
export function settleCraftConsignments(options?: { shareCashWithRuralPayables?: boolean }): void {
  const burgs = getWorldContext().pack.burgs;
  const shareWithRural = Boolean(options?.shareCashWithRuralPayables);
  for (const market of getMarkets()) {
    const treasury = market.marketTreasury;
    if (!treasury || (!treasury.craftConsigned && !craftClaims(treasury))) continue;
    ensureCraftClaims(treasury);
    for (const [goodIdStr, byBurg] of Object.entries(treasury.craftConsigned ?? {})) {
      const goodId = +goodIdStr;
      const rows = Object.entries(byBurg);
      const consigned = rows.reduce((total, [, row]) => total + row[0], 0);
      if (!(consigned > 1e-9)) {
        delete treasury.craftConsigned![goodId];
        continue;
      }
      const sold = consigned - Math.min(consigned, Math.max(0, market.goods[goodId]?.stock ?? 0));
      if (!(sold > 0)) continue;
      const share = sold / consigned;
      for (const [burgIdStr, row] of rows) {
        addCraftClaim(treasury, +burgIdStr, goodId, row[0] * share, row[1] * share);
        row[0] -= row[0] * share;
        row[1] = rn(row[1] * (1 - share), 2);
        if (!(row[0] > 1e-9)) delete byBurg[+burgIdStr];
      }
      if (!Object.keys(byBurg).length) delete treasury.craftConsigned![goodId];
    }

    const deals = getDeals();
    settlePayables(market, {
      phase: "craftConsignment",
      shareWithRural,
      burgs,
      payTown: (burg, goodId, pay, units) => {
        if (burg.removed) {
          // A removed town's money goes back to whoever chartered it (orphaned-asset-attribution.md §3.4).
          setMarketCash(treasury, rn(Math.max(0, treasury.balance - pay), 2), "craft.consignmentSettle");
          payRemovedTown(burg, pay, "craft.consignmentSettle");
          return;
        }
        const tax = rn(pay * getCraftSaleToll(burg), 2);
        setMarketCash(treasury, rn(Math.max(0, treasury.balance - pay), 2), "craft.consignmentSettle");
        setBurgCash(burg, rn((burg.treasury ?? 0) + pay - tax, 2), "craft.consignmentSettle");
        recordCraftIncome(burg.i, pay - tax);
        observeCraftMoney({ kind: "consignmentPay", burgId: burg.i ?? 0, goodId, units, revenue: pay - tax });
        deals.push({
          i: deals.length,
          seller: burg.i!,
          sellerType: "burg",
          buyer: market.i,
          buyerType: "market",
          good: goodId,
          units: rn(units, 2),
          price: rn(pay / units, CUSTOMER_PRICE_DIGITS),
          tax
        });
      }
    });
  }
}
