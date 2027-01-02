/**
 * A market whose countryside has no cash is dissolved into the market that takes over its centre
 * (docs/plan/market-founding-viability.md §3.2). Its money, debts and stock move with it; nothing
 * is created or destroyed. Its own towns' deliveries go to the absorbing market. Cargo between it and
 * other markets either winds down first (no new bookings) or is handed over (world setting).
 */

import { getSlaughterLedger } from "@/extensions/economy/context/slaughter";
import {
  getCaravans,
  getExportStagingLots,
  getMarketCellColumn,
  getMarketShipments,
  getMarkets,
  getMerchantOrganizations,
  getMerchantTransportLedgers,
  getMerchantVesselOwnerships,
  getMineOperations,
  getOverseasExpeditions,
  getOverseasRelationLedgers,
  getRailwayLinks,
  getSaltShipments,
  getSaltworks,
  getSmelterOperations,
  getStrategicLaborMarkets,
  getStrategicProcurementOrders,
  getTransportAssetOrders,
  getTransportReservations,
  getWorldContext,
  setMerchantTransportLedgers,
  setRailwayLinks,
  setStrategicLaborMarkets
} from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { simEvents } from "@/simulation/events";
import {
  postLordPurseCash,
  postMarketCash,
  postTradeCapital,
  postTradeEscrow,
  reportMarketTreasuryGone,
  setRuralHouseholdCash
} from "./accounts";
import { getFarmToolStock } from "./farmToolsDemand";
import { reportGranary } from "./granaryMoves";
import { getLivestockLotLedger } from "./livestockLots";
import { parishPurseKey } from "./lordsDues";
import {
  claimsBy,
  dropKeyedClaim,
  mergeClaims,
  mergeCraftClaims,
  readClaim,
  writeClaim,
  writeKeyedClaim
} from "./marketClaims";
import type { Caravan, FoodLedger, Market, MarketTreasury } from "./marketTypes";
import { getLordPurses } from "./rightsOwnership";
import { transferStapleCropShare } from "./stapleCropInventory";
import { reportStockGone, setStock } from "./stockMoves";
import { getTownToolStock } from "./townToolStock";

/**
 * Claims that stopped being claims because debtor and creditor became one market, by kind (the regeneration check's
 * `cancelledClaims`, regenerationBalance.ts): merchant cargo bought on credit, and grain units consigned.
 */
export type CancelledClaims = { trade: number; grainTrade: number; consignedGrain: number };

export const noCancelledClaims = (): CancelledClaims => ({ trade: 0, grainTrade: 0, consignedGrain: 0 });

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
 * market's own deliveries are not counted (they are handed over): its towns' caravans and the
 * transport they booked. Merchant ships stay with their market in Shipbuilding, so a market owning
 * any is never dissolved. Null when nothing.
 */
export function marketTrafficInFlight(market: Market): string | null {
  const id = market.i;
  const ledger = getMerchantTransportLedgers().find(entry => entry.marketId === id);
  if (ledger?.waterAssets.length) return "merchantShips";
  const treasury = market.marketTreasury;
  if ((treasury?.tradeEscrow ?? 0) > 0) return "tradeEscrow";
  if ((treasury?.tradeCapitalLocked ?? 0) > 0) return "tradeCapitalLocked";
  const caravans = getCaravans().filter(caravan => isLive(caravan) && caravanNamesMarket(caravan, id));
  if (caravans.some(isMarketTrade)) return "caravan";
  if (getExportStagingLots().some(lot => lot.marketId === id || lot.destinationMarketId === id)) return "exportStaging";
  const townCaravans = new Set(caravans.filter(caravan => !isMarketTrade(caravan)).map(caravan => caravan.i));
  const bookings = getTransportReservations().filter(
    reservation =>
      reservation.dispatcherMarketId === id && (reservation.state === "reserved" || reservation.state === "inTransit")
  );
  if (bookings.some(reservation => !townCaravans.has(reservation.caravanId))) return "transportReservation";
  if (getOverseasExpeditions().some(expedition => expedition.portMarketId === id && !expedition.outcome))
    return "overseasExpedition";
  // Vehicles out with the towns' caravans are counted in the ledger too; they go with it.
  if (
    !bookings.length &&
    ledger &&
    [...ledger.landAssets, ...ledger.riverAssets].some(asset => asset.reserved > 0 || asset.inTransit > 0)
  )
    return "transportInUse";
  return null;
}

const isLive = (caravan: Caravan) => caravan.state !== "arrived" && caravan.state !== "lost";
/** Cargo between two markets; a caravan with a town at one end is a market's own delivery. */
const isMarketTrade = (caravan: Caravan) => caravan.sellerType === "market" && caravan.buyerType === "market";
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

/** Re-addresses everything that names the dissolved market to the one that absorbed it (readdressMarketHoldings). */
export function handOverLocalDeliveries(from: Market, into: Market, cancelled = noCancelledClaims()): CancelledClaims {
  return readdressMarketHoldings(id => (id === from.i ? into.i : id), [from.i], cancelled);
}

const holderRef = (ref: string, next: (marketId: number) => number): string => {
  const match = /^(market|fleet):(\d+)(.*)$/.exec(ref);
  if (!match) return ref;
  const id = next(Number(match[2]));
  return `${match[1]}:${id}${match[3]}`;
};

/**
 * Re-addresses what names a market by its id and stays with it, not with the territory: its towns' deliveries, salt
 * on the way, transport build orders, standing records, merchant ships, the livestock and carcass records, the mines
 * and smelters left idle, the saltworks (to the market whose territory holds them), the parishes' purses, and the
 * other markets' claims on it. Each id becomes `next(id)`; `moved` lists the ids that change. A claim whose creditor
 * becomes its debtor is dropped and added to `cancelled`.
 */
export function readdressMarketHoldings(
  next: (marketId: number) => number,
  moved: readonly number[],
  cancelled = noCancelledClaims()
): CancelledClaims {
  if (!moved.length) return cancelled;
  const movedSet = new Set(moved);
  const to = (id: number) => (movedSet.has(id) ? next(id) : id);
  for (const shipment of getMarketShipments()) shipment.marketId = to(shipment.marketId);
  for (const shipment of getSaltShipments()) {
    shipment.fromMarketId = to(shipment.fromMarketId);
    shipment.toMarketId = to(shipment.toMarketId);
  }
  for (const order of getTransportAssetOrders()) order.marketId = to(order.marketId);
  readdressStandingRecords(to);

  for (const owner of getMerchantVesselOwnerships())
    if (owner.ownerKind === "market") owner.ownerId = to(owner.ownerId);
  for (const organization of getMerchantOrganizations()) organization.homeMarketId = to(organization.homeMarketId);
  // Mines and smelters at work are re-anchored by their territory (MineOperations.reanchorOperations); idle ones keep
  // a market that exists.
  for (const mine of getMineOperations()) mine.marketId = to(mine.marketId);
  for (const smelter of getSmelterOperations()) smelter.marketId = to(smelter.marketId);
  const column = getMarketCellColumn();
  const listed = new Set(getMarkets().map(market => market.i));
  for (const works of getSaltworks()) {
    const territory = column[works.cellId];
    works.marketId = territory && listed.has(territory) ? territory : to(works.marketId);
  }

  const lots = getLivestockLotLedger();
  if (lots) {
    for (const lot of Object.values(lots.lots)) {
      lot.marketId = to(lot.marketId);
      lot.locationId = holderRef(lot.locationId, to);
      if (lot.ownerId) lot.ownerId = holderRef(lot.ownerId, to);
    }
    for (const shipment of Object.values(lots.shipments)) shipment.marketId = to(shipment.marketId);
    // The lookup index is keyed by the lots object: a new one is indexed afresh by market and owner.
    lots.lots = { ...lots.lots };
  }
  const slaughter = getSlaughterLedger();
  if (slaughter) {
    for (const record of [...Object.values(slaughter.portions), ...Object.values(slaughter.receipts)]) {
      record.locationId = holderRef(record.locationId, to);
      record.ownerId = holderRef(record.ownerId, to);
    }
  }

  const purses = getLordPurses();
  for (const id of moved) {
    const amount = purses[parishPurseKey(id)];
    if (amount === undefined) continue;
    if (amount) {
      postLordPurseCash(purses, parishPurseKey(id), -amount, "market.dissolution");
      postLordPurseCash(purses, parishPurseKey(to(id)), amount, "market.dissolution");
    }
    delete purses[parishPurseKey(id)];
  }

  for (const market of getMarkets()) {
    const treasury = market.marketTreasury;
    for (const kind of ["trade", "grainTrade"] as const) {
      const payables = claimsBy(treasury, kind);
      if (!payables || !treasury) continue;
      for (const [key, owed] of Object.entries(payables)) {
        const creditor = to(Number(key));
        if (creditor === Number(key) && creditor !== market.i) continue;
        dropKeyedClaim(treasury, kind, key);
        if (creditor === market.i) cancelled[kind] = rn(cancelled[kind] + Math.max(0, owed), 2);
        else
          writeKeyedClaim(treasury, kind, creditor, rn((claimsBy(treasury, kind)?.[String(creditor)] ?? 0) + owed, 2));
      }
    }
    const consigned = market.foodLedger?.consignedGrain;
    if (consigned)
      for (const [key, units] of Object.entries(consigned)) {
        const creditor = to(Number(key));
        if (creditor === Number(key) && creditor !== market.i) continue;
        delete consigned[key];
        if (creditor === market.i) cancelled.consignedGrain = rn(cancelled.consignedGrain + Math.max(0, units), 4);
        else consigned[String(creditor)] = rn((consigned[String(creditor)] ?? 0) + units, 4);
      }
  }

  // Shipbuilding keys the merchant hulls a market asked for by its id.
  simEvents.dispatchEvent(
    new CustomEvent("fmg:economy-markets-readdressed", { detail: { moves: moved.map(id => [id, to(id)]) } })
  );
  return cancelled;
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

/**
 * Re-addresses a dissolved market's cargo on the way: its trade with other markets (the `handOver` setting) and its
 * towns' caravans with the transport they booked (both settings; with `windDown` nothing else is left).
 */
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
  for (const kind of ["ruralSaltReceivable", "ruralGoodsReceivable"] as const) {
    const receivable = readClaim(from, kind);
    if (receivable) writeClaim(target, kind, rn((readClaim(target, kind) ?? 0) + receivable, 2));
  }
  for (const kind of ["salt", "trade", "grainTrade", "townGoods"] as const)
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
  "fertilizerStock",
  "nitrogenFertilizerStock",
  "potashFertilizerStock",
  "electricityStock"
] as const;

/**
 * Moves everything `from` owns or owes to `into`: treasury, debts both ways, goods, stored crops,
 * the rural purse left over, merchant transport and the houses based there.
 */
export function absorbMarketHoldings(from: Market, into: Market, cancelled = noCancelledClaims()): CancelledClaims {
  if (from.marketTreasury) mergeTreasury(from.marketTreasury, into);
  if (from.gardenFlaxStock) into.gardenFlaxStock = (into.gardenFlaxStock ?? 0) + from.gardenFlaxStock;
  if (from.homeWoolStock) into.homeWoolStock = (into.homeWoolStock ?? 0) + from.homeWoolStock;
  if (from.homeCheeseStock) into.homeCheeseStock = (into.homeCheeseStock ?? 0) + from.homeCheeseStock;
  // What `into` and `from` owed each other is now owed to itself.
  // `grainTrade` is part of `trade`, so it follows it.
  for (const kind of ["trade", "grainTrade"] as const) {
    for (const key of [from.i, into.i]) {
      const owed = claimsBy(into.marketTreasury, kind)?.[String(key)];
      if (owed !== undefined) cancelled[kind] = rn(cancelled[kind] + Math.max(0, owed), 2);
      dropKeyedClaim(into.marketTreasury, kind, key);
    }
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
  if (from.farmToolsYear) {
    const year = into.farmToolsYear ?? [0, 0];
    into.farmToolsYear = [year[0] + from.farmToolsYear[0], year[1] + from.farmToolsYear[1]];
  }
  // The farm tool stock is a share of the tools the fields need, so the joined fields hold the mean.
  if (from.agTechStock !== undefined || into.agTechStock !== undefined)
    into.agTechStock = rn((getFarmToolStock(from) + getFarmToolStock(into)) / 2, 4);
  if (from.townToolsYear) {
    const year = into.townToolsYear ?? [0, 0];
    into.townToolsYear = [year[0] + from.townToolsYear[0], year[1] + from.townToolsYear[1]];
  }
  // As the farm tool stock: the joined towns hold the mean (townToolStock.ts).
  if (from.townToolStock !== undefined || into.townToolStock !== undefined)
    into.townToolStock = rn((getTownToolStock(from) + getTownToolStock(into)) / 2, 4);

  if (from.foodLedger) {
    if (into.foodLedger) {
      transferStapleCropShare(from.foodLedger, into.foodLedger, 1);
      mergeFoodLedgerRecords(from.foodLedger, into.foodLedger);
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
    // Grain `into` had consigned to `from` is in its own granary now.
    const consigned = into.foodLedger.consignedGrain;
    for (const key of [String(from.i), String(into.i)])
      if (consigned?.[key] !== undefined) {
        cancelled.consignedGrain = rn(cancelled.consignedGrain + Math.max(0, consigned[key]), 4);
        delete consigned[key];
      }
  }
  if (from.returnableContainerLedger) {
    if (into.returnableContainerLedger) addCounts(into.returnableContainerLedger, from.returnableContainerLedger);
    else into.returnableContainerLedger = from.returnableContainerLedger;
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
        if (asset.assetId === "river-barge" && target.assetId === "river-barge" && asset.ropeCoils)
          target.ropeCoils = (target.ropeCoils ?? 0) + asset.ropeCoils;
        target.recoveryDays = Math.max(target.recoveryDays, asset.recoveryDays);
      }
      // Shipbuilding owns the hulls; the references follow their market.
      intoLedger.waterAssets.push(...fromLedger.waterAssets);
      setMerchantTransportLedgers(ledgers.filter(entry => entry !== fromLedger));
    }
  }
  for (const organization of getMerchantOrganizations())
    if (organization.homeMarketId === from.i) organization.homeMarketId = into.i;
  // Recomputed from the market's towns every cycle.
  setStrategicLaborMarkets(getStrategicLaborMarkets().filter(entry => entry.marketId !== from.i));
  return cancelled;
}

const addByKey = <K extends string | number>(into: Partial<Record<K, number>>, from: Partial<Record<K, number>>) => {
  for (const [key, value] of Object.entries(from) as [K, number][]) into[key] = rn((into[key] ?? 0) + (value ?? 0), 4);
};

/**
 * The granary records `transferStapleCropShare` leaves behind: the grain consigned by other markets, the parish's
 * tithe grain and alms, and the lords' dues accrued since the last settlement.
 */
function mergeFoodLedgerRecords(from: FoodLedger, into: FoodLedger): void {
  if (from.consignedGrain) {
    into.consignedGrain ??= {};
    addByKey(into.consignedGrain, from.consignedGrain);
  }
  if (from.landTaxStore) into.landTaxStore = rn((into.landTaxStore ?? 0) + from.landTaxStore, 2);
  if (from.parishGrainStore) {
    into.parishGrainStore ??= {};
    addByKey(into.parishGrainStore, from.parishGrainStore);
  }
  if (from.parishAlms) {
    const slots = into.parishAlms?.length === 12 ? into.parishAlms : new Array(12).fill(0);
    from.parishAlms.forEach((value, slot) => {
      slots[slot] = rn((slots[slot] ?? 0) + value, 2);
    });
    into.parishAlms = slots;
  }
  if (from.parishAlmsPending) into.parishAlmsPending = rn((into.parishAlmsPending ?? 0) + from.parishAlmsPending, 2);
  if (from.lordsDuesAccrual) {
    const accrual = into.lordsDuesAccrual ?? [0, 0];
    into.lordsDuesAccrual = [
      rn(accrual[0] + from.lordsDuesAccrual[0], 2),
      rn(accrual[1] + from.lordsDuesAccrual[1], 2)
    ];
  }
}

/** Adds every count of `from` into `into`, field by field (the returnable containers' ledger). */
function addCounts(into: Record<string, unknown>, from: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(from)) {
    if (typeof value === "number") into[key] = ((into[key] as number | undefined) ?? 0) + value;
    else if (value && typeof value === "object" && !Array.isArray(value)) {
      into[key] ??= {};
      addCounts(into[key] as Record<string, unknown>, value as Record<string, unknown>);
    }
  }
}
