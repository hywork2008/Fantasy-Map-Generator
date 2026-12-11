/**
 * Town merchants carry grain between markets on the price gap (docs/plan/grain-price-integration.md
 * §7, §9.3). A house with agents in both markets ships from the cheap market's sellable grain to the
 * dear one while the gap its letters report pays the freight, port rent, tolls and duties and the
 * losses on the way. The grain moved counts in both markets' harvest supply (`tradedGrainNet`), so
 * the dear price falls and the cheap one rises; each shipment stops where the forecast gap no longer
 * pays, so a cheap market is never emptied into buying back dearer.
 *
 * Shipments arrive within the month, like the granary shortfall imports (foodImportNetwork.ts):
 * freight, rent and taxes are the same as the other goods' trade, but no cart, hull or house capital
 * is taken (a first stage, §9.3).
 */

import { getGoods, getMarkets, getWorldContext } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { getMarketSettings } from "@/simulation/marketSettings";
import { transferMarketCash } from "./accounts";
import { drawFoodForExport, foodDeliveredShare, receiveFoodImport, syncStapleFoodMarketStock } from "./foodCoLoad";
import { getExportCropGoodId, getSecurityRisk } from "./foodImportNetwork";
import { forecastStaplePrice } from "./foodLedgerConsumption";
import { getStapleFoodGood } from "./foodProduction";
import { granaryGoodId, recordAnnualGranaryFlow } from "./goodsAnnualBalance";
import type { Good } from "./goodsGeneratorTypes";
import type { FoodLedger, Market } from "./marketTypes";
import { claimsBy, sumClaims, writeKeyedClaim } from "./payables";

export interface GrainTradeQuote {
  durationDays: number;
  /** Freight, port rent, tolls and duties per unit loaded. */
  costPerUnit: number;
  /** The prices the house's letters give for the two markets. */
  knownExporterPrice: number;
  knownImporterPrice: number;
}

export interface GrainArbitrageContext {
  /** Null without a trade route or a house with agents in both markets. */
  quote(
    exporter: Market,
    importer: Market,
    cargo: Good,
    staple: Good,
    exporterPrice: number,
    importerPrice: number
  ): GrainTradeQuote | null;
  /**
   * What each market can still pay for inter-market cargo: cash and its merchants' credit, less what
   * it owes (merchantTradeCapital.ts `getImporterPurchaseRoom`, settled-questions.md).
   */
  purchaseRoom(): Map<number, number>;
}

export interface GrainArbitrageFlow {
  fromMarketId: number;
  toMarketId: number;
  goodId: number;
  loaded: number;
  delivered: number;
  exporterPrice: number;
  importerPrice: number;
  costPerUnit: number;
}

/** Below this a shipment is not worth booking (grain lots). */
const MIN_SHIPMENT_UNITS = 0.5;
const SEARCH_STEPS = 24;

let lastFlows: GrainArbitrageFlow[] = [];

/** The latest month's shipments, for diagnostics only. */
export function getGrainArbitrageFlows(): readonly GrainArbitrageFlow[] {
  return lastFlows;
}

function stockOf(ledger: FoodLedger): number {
  return ledger.foodStockAge0 + ledger.foodStockAge1 + ledger.foodStockAge2 + (ledger.foodStockAge3 ?? 0);
}

/** Grain the market can sell abroad now: stock above its reserve to the next sales and its brewers'. */
export function sellableGrain(ledger: FoodLedger): number {
  return Math.max(0, stockOf(ledger) - (ledger.exportReserve ?? 0) - (ledger.brewingReserve ?? 0));
}

function isDearthEmbargoed(exporter: Market, importer: Market): boolean {
  if (getMarketSettings().grainDearthEmbargo !== "on") return false;
  const { pack } = getWorldContext();
  const from = pack.burgs?.[exporter.centerBurgId]?.state ?? 0;
  const to = pack.burgs?.[importer.centerBurgId]?.state ?? 0;
  if (!from || from === to) return false;
  const stage = pack.states?.[from]?.droughtStage;
  return stage === "active" || stage === "severe";
}

/**
 * Credit the grain merchants give a buying market, less what it already owes for inter-market cargo:
 * `months` of its average monthly grain sales (`grainMerchantCreditBasis` "sales", §10.8), or of its
 * grain need at its price ("need", the earlier rule, §10.4).
 */
/** Units of other markets' merchants' grain a market holds on consignment (§10.10). */
export function getConsignedGrainTotal(ledger: FoodLedger): number {
  return Object.values(ledger.consignedGrain ?? {}).reduce((sum, v) => sum + Math.max(0, v), 0);
}

/**
 * How much more grain, in value, the merchants leave on consignment in a buying market: `months` of
 * its average monthly grain sales, less the value of what they already hold there (§10.10).
 */
function consignmentRoom(importer: Market, importerPrice: number, months: number): number {
  const ledger = importer.foodLedger;
  if (!ledger) return 0;
  const seen = (ledger.grainSalesByMonth ?? []).filter(value => value >= 0);
  const monthly = seen.length ? seen.reduce((sum, value) => sum + value, 0) / seen.length : 0;
  return Math.max(0, months * monthly - getConsignedGrainTotal(ledger) * importerPrice);
}

function merchantGrainCredit(importer: Market, importerPrice: number, months: number): number {
  const owed = sumClaims(importer.marketTreasury, ["trade"]);
  if (getMarketSettings().grainMerchantCreditBasis === "need") {
    const need = importer.foodLedger?.staplePriceTerms?.yearSupplyNeed ?? 0;
    return Math.max(0, (months * need * importerPrice) / 12 - owed);
  }
  // What its grain sales can repay: the merchants lend no more than `months` of what its people pay
  // for grain in an average month (§10.8). A market with no sales seen yet gets none.
  const seen = (importer.foodLedger?.grainSalesByMonth ?? []).filter(value => value >= 0);
  const monthly = seen.length ? seen.reduce((sum, value) => sum + value, 0) / seen.length : 0;
  return Math.max(0, months * monthly - owed);
}

export function settleGrainArbitrage(context: GrainArbitrageContext): GrainArbitrageFlow[] {
  lastFlows = [];
  if (getMarketSettings().grainArbitrage !== "merchants") return lastFlows;
  const staple = getStapleFoodGood();
  if (!staple) return lastFlows;
  const markets = getMarkets().filter(market => market?.i && market.foodLedger?.staplePriceTerms);
  const goodsById = new Map(getGoods().map(good => [good.i, good]));
  // Stock moved by this month's earlier shipments, which the month's price terms do not hold yet.
  const stockMoved = new Map<number, number>();
  const room = context.purchaseRoom();
  const { grainTradeFinance, grainMerchantCreditMonths, grainMerchantUnpaidLimit } = getMarketSettings();
  const merchantFinance = grainTradeFinance === "merchants";
  const consign = grainTradeFinance === "consign";
  // With merchant finance, the cash the exporting market's merchants can still lend this month.
  const lenderCash = new Map<number, number>();
  const grainCredit = new Map<number, number>();
  const price = (market: Market, net: number) =>
    forecastStaplePrice(market.foodLedger!, net, (stockMoved.get(market.i) ?? 0) + net) ?? 0;

  type Pair = { exporter: Market; importer: Market; cargo: Good; quote: GrainTradeQuote; share: number };
  const pairs: (Pair & { gap: number })[] = [];
  for (const exporter of markets) {
    const cropId = getExportCropGoodId(exporter);
    const cargo = cropId === null ? undefined : goodsById.get(cropId);
    if (!cargo || sellableGrain(exporter.foodLedger!) < MIN_SHIPMENT_UNITS) continue;
    const exporterPrice = price(exporter, 0);
    for (const importer of markets) {
      if (importer.i === exporter.i || isDearthEmbargoed(exporter, importer)) continue;
      // Merchants send no grain where the towns cannot pay for what is already there (§10.12).
      if (grainMerchantUnpaidLimit < 1 && (importer.foodLedger!.urbanUnpaidGrainShare ?? 0) >= grainMerchantUnpaidLimit)
        continue;
      const importerPrice = price(importer, 0);
      if (!(importerPrice > exporterPrice)) continue;
      const quote = context.quote(exporter, importer, cargo, staple, exporterPrice, importerPrice);
      if (!quote) continue;
      const share = foodDeliveredShare(quote.durationDays) * (1 - getSecurityRisk(importer, quote.durationDays));
      const gap = quote.knownImporterPrice * share - quote.knownExporterPrice - quote.costPerUnit;
      if (share > 0 && gap > 0) pairs.push({ exporter, importer, cargo, quote, share, gap });
    }
  }
  pairs.sort((a, b) => b.gap - a.gap || a.exporter.i - b.exporter.i || a.importer.i - b.importer.i);

  for (const { exporter, importer, cargo, quote, share } of pairs) {
    const from = exporter.foodLedger!;
    const to = importer.foodLedger!;
    // The gap after loading `units`: what the dear market will pay for what arrives, less the cheap
    // market's price and the way's costs.
    const gapAfter = (units: number) =>
      price(importer, units * share) * share - price(exporter, -units) - quote.costPerUnit;
    const exporterPrice = price(exporter, 0);
    const landed = exporterPrice + quote.costPerUnit;
    const buyerRoom = consign
      ? consignmentRoom(importer, price(importer, 0), grainMerchantCreditMonths)
      : Math.max(0, room.get(importer.i) ?? 0);
    if (merchantFinance && !grainCredit.has(importer.i))
      grainCredit.set(importer.i, merchantGrainCredit(importer, price(importer, 0), grainMerchantCreditMonths));
    if (merchantFinance && !lenderCash.has(exporter.i))
      lenderCash.set(exporter.i, Math.max(0, exporter.marketTreasury?.balance ?? 0));
    const lent = merchantFinance ? Math.min(grainCredit.get(importer.i) ?? 0, lenderCash.get(exporter.i) ?? 0) : 0;
    const purse = Math.max(0, buyerRoom) + lent;
    // On consignment the room is the value of the grain left there at the buyer's price (§10.10).
    const unitValue = consign ? price(importer, 0) * share : landed;
    const most = Math.min(sellableGrain(from), unitValue > 0 ? purse / unitValue : 0);
    if (most < MIN_SHIPMENT_UNITS || gapAfter(MIN_SHIPMENT_UNITS) <= 0) continue;
    let low = MIN_SHIPMENT_UNITS;
    let high = most;
    if (gapAfter(high) > 0) low = high;
    else
      for (let step = 0; step < SEARCH_STEPS; step++) {
        const mid = (low + high) / 2;
        if (gapAfter(mid) > 0) low = mid;
        else high = mid;
      }
    const drawn = drawFoodForExport(from, cargo.i, low);
    const loaded = drawn.units;
    if (!(loaded > 0)) continue;
    const delivered = loaded * share;
    // On consignment the grain stays the exporting merchants' own in the buyer's granary, and no money
    // moves until its people buy it (§10.10). Otherwise the importer pays the landed cost; the
    // exporting market keeps the freight and tolls for its carters and towns, so no money leaves the
    // map (a first stage, §9.3). What its cash does not cover it owes the exporter on account, repaid
    // with the other trade debts.
    const payment = Math.min(rn(loaded * landed, 2), purse);
    if (consign) {
      to.consignedGrain ??= {};
      to.consignedGrain[exporter.i] = rn((to.consignedGrain[exporter.i] ?? 0) + delivered, 2);
    }
    // The buyer's own room is used first, then the grain merchants' credit.
    const fromRoom = Math.min(payment, buyerRoom);
    if (!consign) room.set(importer.i, buyerRoom - fromRoom);
    const onCredit = payment - fromRoom;
    if (onCredit > 0) {
      grainCredit.set(importer.i, Math.max(0, (grainCredit.get(importer.i) ?? 0) - onCredit));
      lenderCash.set(exporter.i, Math.max(0, (lenderCash.get(exporter.i) ?? 0) - onCredit));
    }
    const buyer = importer.marketTreasury;
    const seller = exporter.marketTreasury;
    if (buyer && seller && !consign) {
      const paid = rn(Math.min(payment, Math.max(0, buyer.balance)), 2);
      transferMarketCash(buyer, seller, paid, "grain.arbitrage");
      const owed = rn(payment - paid, 2);
      if (owed > 0) {
        writeKeyedClaim(buyer, "trade", exporter.i, rn((claimsBy(buyer, "trade")?.[exporter.i] ?? 0) + owed, 2));
        writeKeyedClaim(
          buyer,
          "grainTrade",
          exporter.i,
          rn((claimsBy(buyer, "grainTrade")?.[exporter.i] ?? 0) + owed, 2)
        );
      }
    }
    receiveFoodImport(to, cargo.i, delivered, delivered > 0 ? rn(payment / delivered, 2) : 0);
    recordAnnualGranaryFlow(exporter, granaryGoodId(from, cargo.i), "sink", "exportDeparture", loaded);
    const booked = granaryGoodId(to, cargo.i);
    recordAnnualGranaryFlow(importer, booked, "source", "importArrival", loaded);
    recordAnnualGranaryFlow(importer, booked, "sink", "spoilage", loaded - delivered);
    from.tradedGrainNet = rn((from.tradedGrainNet ?? 0) - loaded, 2);
    to.tradedGrainNet = rn((to.tradedGrainNet ?? 0) + delivered, 2);
    stockMoved.set(exporter.i, (stockMoved.get(exporter.i) ?? 0) - loaded);
    stockMoved.set(importer.i, (stockMoved.get(importer.i) ?? 0) + delivered);
    syncStapleFoodMarketStock(exporter, staple.i, staple.value);
    syncStapleFoodMarketStock(importer, staple.i, staple.value);
    lastFlows.push({
      fromMarketId: exporter.i,
      toMarketId: importer.i,
      goodId: cargo.i,
      loaded: rn(loaded, 2),
      delivered: rn(delivered, 2),
      exporterPrice: rn(exporterPrice, 3),
      importerPrice: rn(price(importer, 0), 3),
      costPerUnit: rn(quote.costPerUnit, 3)
    });
  }
  return lastFlows;
}
