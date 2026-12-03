/**
 * A market whose countryside has no cash is dissolved into the market that takes over its centre
 * (docs/plan/market-founding-viability.md §3.2). Its money, debts and stock move with it; nothing
 * is created or destroyed. Its own towns' deliveries go to the absorbing market. Cargo between it and
 * other markets either winds down first (no new bookings) or is handed over (world setting).
 */

import { rn } from "../../hostUtils";
import {
  getCaravans,
  getExportStagingLots,
  getMarketShipments,
  getMarkets,
  getMerchantOrganizations,
  getMerchantTransportLedgers,
  getOverseasExpeditions,
  getOverseasRelationLedgers,
  getRailwayLinks,
  getSaltShipments,
  getStrategicLaborMarkets,
  getStrategicProcurementOrders,
  getTransportAssetOrders,
  getTransportReservations,
  getWorldContext,
  setMerchantTransportLedgers,
  setRailwayLinks,
  setStrategicLaborMarkets
} from "../economyContext";
import {
  postMarketCash,
  postTradeCapital,
  postTradeEscrow,
  reportMarketTreasuryGone,
  setRuralHouseholdCash
} from "./accounts";
import { reportGranary } from "./granaryMoves";
import type { Caravan, Market, MarketTreasury } from "./marketTypes";
import {
  claimsBy,
  dropKeyedClaim,
  mergeClaims,
  mergeCraftClaims,
  readClaim,
  writeClaim,
  writeKeyedClaim
} from "./payables";
import { transferStapleCropShare } from "./stapleCropInventory";
import { reportStockGone, setStock } from "./stockMoves";

/** Rural purse per rural population point. */
function ruralWealthPerHead(market: Market, ruralPopulation: ReadonlyMap<number, number>): number | null {
  const people = ruralPopulation.get(market.i) ?? 0;
  const wallet = market.foodLedger?.ruralHouseholdWealth;
  if (!(people > 0) || wallet === undefined) return null;
  return Math.max(0, wallet) / people;
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Counts each market's consecutive months below `share` of the median rural purse per head and
 * returns those that reached `months`. A state capital's market is never returned.
 */
export function updateLowRuralWealthMonths(
  ruralPopulation: ReadonlyMap<number, number>,
  share: number,
  months: number
): Market[] {
  const markets = getMarkets();
  const perHead = new Map<number, number>();
  for (const market of markets) {
    const value = ruralWealthPerHead(market, ruralPopulation);
    if (value !== null) perHead.set(market.i, value);
  }
  const threshold = median([...perHead.values()]) * share;
  const burgs = getWorldContext().pack.burgs;
  const due: Market[] = [];
  for (const market of markets) {
    const value = perHead.get(market.i);
    if (value === undefined || !(value < threshold)) {
      delete market.lowRuralWealthMonths;
      delete market.dissolving;
      continue;
    }
    market.lowRuralWealthMonths = (market.lowRuralWealthMonths ?? 0) + 1;
    if (market.lowRuralWealthMonths >= months && !burgs[market.centerBurgId]?.capital) due.push(market);
  }
  return due;
}

/**
 * Trade with other markets still on the way: cargo, bookings, transport and expeditions. The
 * market's own deliveries are not counted (they are handed over). Merchant ships stay with their
 * market in Shipbuilding, so a market owning any is never dissolved. Null when nothing.
 */
export function marketTrafficInFlight(market: Market): string | null {
  const id = market.i;
  const ledger = getMerchantTransportLedgers().find(entry => entry.marketId === id);
  if (ledger?.waterAssets.length) return "merchantShips";
  const treasury = market.marketTreasury;
  if ((treasury?.tradeEscrow ?? 0) > 0) return "tradeEscrow";
  if ((treasury?.tradeCapitalLocked ?? 0) > 0) return "tradeCapitalLocked";
  if (getCaravans().some(caravan => isLive(caravan) && caravanNamesMarket(caravan, id))) return "caravan";
  if (getExportStagingLots().some(lot => lot.marketId === id || lot.destinationMarketId === id)) return "exportStaging";
  if (
    getTransportReservations().some(
      reservation =>
        reservation.dispatcherMarketId === id && (reservation.state === "reserved" || reservation.state === "inTransit")
    )
  )
    return "transportReservation";
  if (getOverseasExpeditions().some(expedition => expedition.portMarketId === id && !expedition.outcome))
    return "overseasExpedition";
  if (ledger && [...ledger.landAssets, ...ledger.riverAssets].some(asset => asset.reserved > 0 || asset.inTransit > 0))
    return "transportInUse";
  return null;
}

const isLive = (caravan: Caravan) => caravan.state !== "arrived" && caravan.state !== "lost";
const caravanNamesMarket = (caravan: Caravan, id: number) =>
  (caravan.sellerType === "market" && caravan.seller === id) ||
  (caravan.buyerType === "market" && caravan.buyer === id) ||
  caravan.transportDispatcherMarketId === id;

/**
 * Re-addresses what stays tied to a market for years rather than until a cargo lands: the ports colonies ship to, the
 * railways and the states' open purchases. A railway whose two ends became one market is dropped.
 */
export function readdressStandingRecords(next: (marketId: number) => number): void {
  for (const ledger of getOverseasRelationLedgers())
    if (ledger.colonyPortMarketId) ledger.colonyPortMarketId = next(ledger.colonyPortMarketId);
  for (const order of getStrategicProcurementOrders()) {
    order.destinationMarketId = next(order.destinationMarketId);
    if (order.sourceMarketId !== undefined) order.sourceMarketId = next(order.sourceMarketId);
  }
  const links = getRailwayLinks();
  if (!links.length) return;
  for (const link of links) {
    link.fromMarketId = next(link.fromMarketId);
    link.toMarketId = next(link.toMarketId);
  }
  setRailwayLinks(links.filter(link => link.fromMarketId !== link.toMarketId));
}

/** Re-addresses the market's own towns' deliveries, its transport build orders and its standing records. */
export function handOverLocalDeliveries(from: Market, into: Market): void {
  for (const shipment of getMarketShipments()) if (shipment.marketId === from.i) shipment.marketId = into.i;
  for (const shipment of getSaltShipments()) {
    if (shipment.fromMarketId === from.i) shipment.fromMarketId = into.i;
    if (shipment.toMarketId === from.i) shipment.toMarketId = into.i;
  }
  for (const order of getTransportAssetOrders()) if (order.marketId === from.i) order.marketId = into.i;
  readdressStandingRecords(id => (id === from.i ? into.i : id));
}

/**
 * Re-addresses trade with other markets that is still on the way: each market id it names becomes `next(id)`. One pass,
 * so ids may swap.
 */
export function readdressTrade(next: (marketId: number) => number): void {
  for (const caravan of getCaravans()) {
    if (!isLive(caravan)) continue;
    if (caravan.sellerType === "market") caravan.seller = next(caravan.seller);
    if (caravan.buyerType === "market") caravan.buyer = next(caravan.buyer);
    if (caravan.transportDispatcherMarketId !== undefined)
      caravan.transportDispatcherMarketId = next(caravan.transportDispatcherMarketId);
  }
  for (const lot of getExportStagingLots()) {
    lot.marketId = next(lot.marketId);
    lot.destinationMarketId = next(lot.destinationMarketId);
  }
  for (const reservation of getTransportReservations())
    reservation.dispatcherMarketId = next(reservation.dispatcherMarketId);
  for (const expedition of getOverseasExpeditions()) expedition.portMarketId = next(expedition.portMarketId);
}

/** Re-addresses a dissolved market's trade with other markets (the `handOver` setting). */
export function handOverTrade(from: Market, into: Market): void {
  readdressTrade(id => (id === from.i ? into.i : id));
}

export function hasMarketTrafficInFlight(market: Market): boolean {
  return marketTrafficInFlight(market) !== null;
}

const addRecord = (into: Record<string, number>, from: Record<string, number> | undefined) => {
  for (const [key, value] of Object.entries(from ?? {})) into[key] = rn((into[key] ?? 0) + value, 2);
};

function mergeTreasury(from: MarketTreasury, into: Market): void {
  into.marketTreasury ??= { balance: 0 };
  const target = into.marketTreasury;
  // The dissolved market is dropped with its treasury: the money leaves it and arrives in the absorbing market's.
  reportMarketTreasuryGone(from, "market.dissolution");
  postMarketCash(target, from.balance, "market.dissolution");
  mergeClaims(from, target);
  if (from.ruralHayConsignedLots)
    target.ruralHayConsignedLots = (target.ruralHayConsignedLots ?? 0) + from.ruralHayConsignedLots;
  // The absorbing market holds the dissolved one's consigned town goods and owes what it owed.
  if (from.craftConsigned) {
    target.craftConsigned ??= {};
    const table = target.craftConsigned;
    for (const [outer, rows] of Object.entries(from.craftConsigned)) {
      const into = table[+outer] ?? {};
      table[+outer] = into;
      for (const [inner, row] of Object.entries(rows)) {
        const held = into[+inner] ?? [0, 0];
        into[+inner] = [held[0] + row[0], rn(held[1] + row[1], 2)];
      }
    }
  }
  mergeCraftClaims(from, target);
  if (from.tradeWorkingCapital) postTradeCapital(target, from.tradeWorkingCapital, "market.dissolution");
  if (from.tradeEscrow) postTradeEscrow(target, from.tradeEscrow, "market.dissolution");
  if (from.tradeCapitalLocked) {
    target.tradeCapitalLocked = rn((target.tradeCapitalLocked ?? 0) + from.tradeCapitalLocked, 2);
    target.tradeCapitalPaid ||= from.tradeCapitalPaid;
  }
  const receivable = readClaim(from, "ruralSaltReceivable");
  if (receivable)
    writeClaim(target, "ruralSaltReceivable", rn((readClaim(target, "ruralSaltReceivable") ?? 0) + receivable, 2));
  for (const kind of ["salt", "trade", "grainTrade"] as const)
    for (const [key, value] of Object.entries(claimsBy(from, kind) ?? {}))
      writeKeyedClaim(target, kind, key, rn((claimsBy(target, kind)?.[key] ?? 0) + value, 2));
  const account = from.tradeCapitalAccount;
  if (account) {
    target.tradeCapitalAccount ??= {
      marketPrincipal: 0,
      characterPrincipal: {},
      shortfall: 0,
      wanted: 0,
      bookedThisMonth: 0,
      demandMonthly: 0,
      demandMonths: 0
    };
    const merged = target.tradeCapitalAccount;
    merged.marketPrincipal = rn(merged.marketPrincipal + account.marketPrincipal, 2);
    addRecord(merged.characterPrincipal, account.characterPrincipal);
  }
}

/** Reports all the money and goods of a market that is removed with them (Markets.removeMarket). */
export function reportMarketHoldingsGone(market: Market, channel: string): void {
  reportMarketTreasuryGone(market.marketTreasury, channel);
  for (const [goodId, row] of Object.entries(market.goods)) reportStockGone(Number(goodId), row.stock, channel);
  reportGranary(market.foodLedger, channel, "gone");
  if (market.foodLedger?.ruralHouseholdWealth) setRuralHouseholdCash(market.foodLedger, 0, channel);
}

const STOCK_FIELDS = [
  "agTechStock",
  "fertilizerStock",
  "nitrogenFertilizerStock",
  "potashFertilizerStock",
  "electricityStock"
] as const;

/**
 * Moves everything `from` owns or owes to `into`: treasury, debts both ways, goods, stored crops,
 * the rural purse left over, merchant transport and the houses based there.
 */
export function absorbMarketHoldings(from: Market, into: Market): void {
  if (from.marketTreasury) mergeTreasury(from.marketTreasury, into);
  if (from.gardenFlaxStock) into.gardenFlaxStock = (into.gardenFlaxStock ?? 0) + from.gardenFlaxStock;
  if (from.homeWoolStock) into.homeWoolStock = (into.homeWoolStock ?? 0) + from.homeWoolStock;
  // What `into` and `from` owed each other is now owed to itself.
  // `grainTrade` is part of `trade`, so it follows it.
  for (const kind of ["trade", "grainTrade"] as const) {
    dropKeyedClaim(into.marketTreasury, kind, from.i);
    dropKeyedClaim(into.marketTreasury, kind, into.i);
    for (const market of getMarkets()) {
      const payables = claimsBy(market.marketTreasury, kind);
      const owed = payables?.[String(from.i)];
      if (!payables || market === from || market === into || owed === undefined) continue;
      writeKeyedClaim(market.marketTreasury!, kind, into.i, rn((payables[String(into.i)] ?? 0) + owed, 2));
      dropKeyedClaim(market.marketTreasury, kind, from.i);
    }
  }

  for (const [goodId, row] of Object.entries(from.goods)) {
    // The dissolved market is dropped with its rows: its stock leaves them and arrives in the absorbing market's.
    reportStockGone(Number(goodId), row.stock, "market.dissolution");
    const target = into.goods[Number(goodId)];
    if (!target) {
      into.goods[Number(goodId)] = { ...row, stock: 0 };
      setStock(into.goods[Number(goodId)], Number(goodId), row.stock, "market.dissolution");
      continue;
    }
    const stock = target.stock + row.stock;
    if (row.costBasis !== undefined && stock > 0)
      target.costBasis = rn(
        ((target.costBasis ?? row.costBasis) * target.stock + row.costBasis * row.stock) / stock,
        4
      );
    setStock(target, Number(goodId), rn(stock, 4), "market.dissolution");
  }
  for (const [goodId, ages] of Object.entries(from.weaponStockAge ?? {})) {
    into.weaponStockAge ??= {};
    into.weaponStockAge[Number(goodId)] ??= [];
    const target = into.weaponStockAge[Number(goodId)];
    ages.forEach((units, age) => {
      target[age] = (target[age] ?? 0) + units;
    });
  }
  for (const field of STOCK_FIELDS) if (from[field]) into[field] = (into[field] ?? 0) + (from[field] ?? 0);

  if (from.foodLedger) {
    if (into.foodLedger) {
      transferStapleCropShare(from.foodLedger, into.foodLedger, 1);
      // What the lots' transfer leaves (the overflow, an aggregate-only granary) goes with the dissolved market.
      reportGranary(from.foodLedger, "market.dissolution", "gone");
    } else into.foodLedger = from.foodLedger;
    const wallet = from.foodLedger.ruralHouseholdWealth ?? 0;
    if (into.foodLedger !== from.foodLedger && wallet > 0) {
      setRuralHouseholdCash(
        into.foodLedger,
        rn((into.foodLedger.ruralHouseholdWealth ?? 0) + wallet, 2),
        "market.dissolution"
      );
      setRuralHouseholdCash(from.foodLedger, 0, "market.dissolution");
    }
  }

  const ledgers = getMerchantTransportLedgers();
  const fromLedger = ledgers.find(entry => entry.marketId === from.i);
  if (fromLedger) {
    const intoLedger = ledgers.find(entry => entry.marketId === into.i);
    if (!intoLedger) fromLedger.marketId = into.i;
    else {
      for (const asset of [...fromLedger.landAssets, ...fromLedger.riverAssets]) {
        const target = [...intoLedger.landAssets, ...intoLedger.riverAssets].find(
          entry => entry.assetId === asset.assetId
        );
        if (!target) {
          if (asset.assetId === "river-barge") intoLedger.riverAssets.push({ ...asset });
          else intoLedger.landAssets.push({ ...asset });
          continue;
        }
        target.available += asset.available;
        target.reserved += asset.reserved;
        target.inTransit += asset.inTransit;
        target.maintenance += asset.maintenance;
        target.recoveryDays = Math.max(target.recoveryDays, asset.recoveryDays);
      }
      setMerchantTransportLedgers(ledgers.filter(entry => entry !== fromLedger));
    }
  }
  for (const organization of getMerchantOrganizations())
    if (organization.homeMarketId === from.i) organization.homeMarketId = into.i;
  // Recomputed from the market's towns every cycle.
  setStrategicLaborMarkets(getStrategicLaborMarkets().filter(entry => entry.marketId !== from.i));
}
