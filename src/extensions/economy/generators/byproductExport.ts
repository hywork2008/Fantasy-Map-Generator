/**
 * Hides and tallow sold off the map from the port markets (docs/plan/byproduct-export.md §3), as
 * the staple ports shipped them to the Low Countries for cloth and wine. Each month a port market
 * sells `byproductExportShare` of its stock above `byproductExportReserveMonths` of its own use,
 * and takes foreign goods of the same value in return (STAPLE_RETURN_GOODS): no money comes in
 * from off the map. It sells only as much as it can take back in return goods that reach it from
 * nowhere on the map, up to `byproductReturnMonths` of its own use, the shortest first (§7.3):
 * bay salt for its hides would undersell the map's own saltworks. The same return goods pay for the wool
 * the port markets sell off the map (settleWoolBarter, docs/plan/wool-closed-market.md §6).
 */

import {
  getGoods,
  getMarkets,
  getOrCreateMarketGoodProductionTotals,
  getWorldContext
} from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { getMarketSettings } from "@/simulation/marketSettings";
import { goodInRole } from "@/simulation/regionGoodRoles";
import { postMarketCash } from "./accounts";
import { getCalibratedMonthlyLots } from "./craftDemandCalibration";
import { laborPeople } from "./craftScale";
import { isMoneySupplyEnabled } from "./currencySufficiency";
import { getMonthlyHouseholdDemand } from "./foodProcessingLedger";
import { isGoodEnabled } from "./goods-generator";
import { recordGoodFlow } from "./goodsBalanceLedger";
import type { Good } from "./goodsGeneratorTypes";
import { LUXURY_STOCK_CYCLES, luxuryBudgetByMarketTier, luxuryStockTarget } from "./luxuryDemand";
import type { Market } from "./marketTypes";
import { postStock } from "./stockMoves";
import {
  EXPORTED_WOOL,
  getInlandWoolKeep,
  getWoolExportPortIds,
  getWoolExportPrice,
  isWoolBarterEnabled,
  isWoolCoinSettlementEnabled
} from "./woolExport";

export const EXPORTED_BYPRODUCTS = ["Leather", "Tallow"] as const;
/** By-products that spoil beyond the months kept; wax keeps for years (docs/plan/wax-export.md). */
const SPOILING_BYPRODUCTS: ReadonlySet<string> = new Set(EXPORTED_BYPRODUCTS);
/** The Baltic and Russian wax of the Hanseatic trade, shipped with hides and tallow with `beeswaxExport` staple (docs/plan/wax-export.md). */
export const EXPORTED_WAX = "Beeswax";
/**
 * What the staple ships brought back from the Low Countries and Gascony: Flemish cloth, wine, bay
 * salt, and the spices and silk of Bruges (docs/plan/byproduct-export.md §3.2). Dyes, furs and iron
 * came back too (docs/plan/wool-closed-market.md §7): the woad of Picardy, the madder of the Low
 * Countries, the kermes of Portugal and Andalusia, and Cornish tin for the pewterers
 * (docs/plan/dyes-lead-pewter-1300.md). A good the map makes itself is never a shortage, so these enter
 * only where the map lacks them.
 */
export const STAPLE_RETURN_GOODS = [
  "Fine Wool Cloth",
  "Wine",
  "Salt",
  "Spices",
  "Silk",
  "Woad",
  "Madder",
  "Kermes",
  "Furs",
  "Iron Ingot",
  "Tin Ingot"
] as const;

/** Weight of the latest month in a market's running monthly use of a good. */
const USE_SMOOTHING = 0.2;

function portMarketIds(): Set<number> {
  const ids = new Set<number>();
  for (const burg of getWorldContext().pack.burgs ?? []) {
    if (burg?.i && !burg.removed && burg.port && burg.market) ids.add(burg.market);
  }
  return ids;
}

function findGoods(names: readonly string[]): Good[] {
  const goods = getGoods();
  return names
    .map(name => goods.find(good => good.name === name))
    .filter((good): good is Good => Boolean(good && isGoodEnabled(good)));
}

/**
 * The market's running monthly use of a good: what came into its stock and its own staple imports,
 * less what it shipped out and what its stock grew. Undefined in the first month it is seen.
 */
function updateUse(market: Market, good: Good, intake: Record<string, number>): { use?: number; inflow?: number } {
  if (!market.byproductUse) market.byproductUse = {};
  const ledger = market.byproductUse;
  const stock = Math.max(0, market.goods[good.i]?.stock ?? 0);
  const came = intake[`${market.i}:${good.i}`] ?? 0;
  const entry = ledger[good.i];
  let use = entry?.use;
  let inflow = entry?.inflow;
  if (entry) {
    const arrived = Math.max(0, came - entry.intake);
    const used = Math.max(0, arrived - (stock - entry.stock) - entry.shipped);
    use = use === undefined ? used : use + USE_SMOOTHING * (used - use);
    inflow = inflow === undefined ? arrived : inflow + USE_SMOOTHING * (arrived - inflow);
  }
  ledger[good.i] = { intake: came, stock, shipped: 0, use, inflow };
  return { use, inflow };
}

/** Each market's monthly need of each return good, by market id then good id (getReturnGoodNeeds). */
type ReturnGoodNeeds = ReadonlyMap<number, ReadonlyMap<number, number>>;

/**
 * Each market's monthly need of each return good: its household demand, its towns' calibrated lots and their
 * monthly luxury budget for it (spices, silk, fine cloth; docs/plan/byproduct-export.md §7.4). A good no one
 * sends shows no use of its own, so its need sets the target instead. The towns are walked once for all the
 * markets and goods, not once per market and good.
 */
function getReturnGoodNeeds(returns: readonly Good[]): ReturnGoodNeeds {
  const world = getWorldContext();
  const rate = Math.max(1, world.populationRate ?? 1000);
  const burgs = world.pack.burgs ?? [];
  const luxuryBudgets = luxuryBudgetByMarketTier(burgs);
  const markets = new Map<number, Market>();
  for (const market of getMarkets()) if (market) markets.set(market.i, market);
  const needs = new Map<number, Map<number, number>>();
  for (const market of markets.values()) {
    const byGood = new Map<number, number>();
    const budgets = luxuryBudgets.get(market.i);
    for (const good of returns) {
      const price = market.goods[good.i]?.price || good.value;
      byGood.set(
        good.i,
        getMonthlyHouseholdDemand(market, good.name) + luxuryStockTarget(budgets, good, price) / LUXURY_STOCK_CYCLES
      );
    }
    needs.set(market.i, byGood);
  }
  for (const burg of burgs) {
    if (!burg?.i || burg.removed || !burg.market) continue;
    const market = markets.get(burg.market);
    const byGood = needs.get(burg.market);
    if (!market || !byGood) continue;
    const people = laborPeople(burg.population ?? 0, rate);
    for (const good of returns) {
      const lots = getCalibratedMonthlyLots({
        goodName: good.name,
        laborPeopleBurg: people,
        port: Boolean(burg.port),
        capital: Boolean(burg.capital),
        market
      });
      if (lots) byGood.set(good.i, (byGood.get(good.i) ?? 0) + lots);
    }
  }
  return needs;
}

/** A market's monthly need of a return good, from the table getReturnGoodNeeds built. */
function returnGoodNeed(needs: ReturnGoodNeeds, market: Market, good: Good): number {
  return Math.max(0, needs.get(market.i)?.get(good.i) ?? 0);
}

/**
 * Records a staple shipment (positive out, negative in) against this month's use snapshot. The stock is
 * not re-read here: `updateUse` measures the stock change from the snapshot, and the shipment is
 * subtracted once through `shipped`.
 */
function recordShipped(market: Market, good: Good, units: number): void {
  const entry = market.byproductUse?.[good.i];
  if (!entry) return;
  entry.shipped = rn(entry.shipped + units, 4);
}

/** A return good the ports can take back this month, with the room it has to the target and its shortage order. */
interface ReturnShortage {
  good: Good;
  price: number;
  room: number;
}

/**
 * The return goods no one on the map sends the market, the fewest months of stock first, and the room each
 * has up to `byproductReturnMonths` of its use. Reads the running use the month's `updateUse` left behind.
 */
function getReturnShortages(
  market: Market,
  returns: readonly Good[],
  needs: ReturnGoodNeeds,
  settings: ReturnType<typeof getMarketSettings>,
  shortInMap: ReadonlySet<number>,
  includeMonthUse = false
): ReturnShortage[] {
  return returns
    .filter(good => shortInMap.has(good.i))
    .map(good => {
      const entry = market.byproductUse?.[good.i];
      const use = Math.max(entry?.use ?? 0, returnGoodNeed(needs, market, good));
      return { good, use };
    })
    .filter(({ use }) => use > 0)
    .map(({ good, use }) => {
      const row = market.goods[good.i];
      const price = row?.price ?? good.value;
      const stock = Math.max(0, row?.stock ?? 0);
      // At month start, return stocks were just filled by last month's export; project this month's consumption.
      const projectedStock = includeMonthUse ? Math.max(0, stock - use) : stock;
      const room = Math.max(0, use * settings.byproductReturnMonths - projectedStock);
      return { good, price, room, months: projectedStock / use };
    })
    .filter(entry => entry.room > 1e-6 && entry.price > 0)
    .sort((a, b) => a.months - b.months)
    .map(({ good, price, room }) => ({ good, price, room }));
}

/**
 * The return goods the map itself lacks this month: its stock in all markets is below `byproductReturnMonths` of
 * the map's need for it. A port brings in a return good only while the map is short of it, so a good the map
 * makes in surplus is never imported to undersell it (docs/plan/wool-closed-market.md §6).
 */
function getReturnGoodsShortInMap(
  returns: readonly Good[],
  needs: ReturnGoodNeeds,
  settings: ReturnType<typeof getMarketSettings>,
  includeMonthUse = false
): Set<number> {
  const short = new Set<number>();
  for (const good of returns) {
    let stock = 0;
    let need = 0;
    for (const market of getMarkets()) {
      if (!market) continue;
      stock += Math.max(0, market.goods[good.i]?.stock ?? 0);
      need += Math.max(market.byproductUse?.[good.i]?.use ?? 0, returnGoodNeed(needs, market, good));
    }
    const projectedStock = includeMonthUse ? Math.max(0, stock - need) : stock;
    if (need > 0 && projectedStock < need * settings.byproductReturnMonths) short.add(good.i);
  }
  return short;
}

/** Share of a port with no unsold wool whose return room may be lent to ports with unsold wool next month. */
const PORT_RETURN_ROOM_LEND_SHARE = 0.5;

/** A port market's wool barter this month: the barter price, return goods it can take, and their value. */
interface WoolBarterPort {
  market: Market;
  /** Effective barter unit price: market price capped at the export ceiling price (docs/plan/sheep-target-setting.md §20). */
  price: number;
  shortages: ReturnShortage[];
  /** Total value of return goods this port can absorb this month (0 when local wool is dearer than the ceiling). */
  returnValue: number;
  dearAtHome: boolean;
  /** Wool this port's own return goods can take this month; 0 when local wool is dearer than the export ceiling. */
  take: number;
}

/** Each port's wool barter for this month, with the wool and the inland keep the ports hold (docs/plan/wool-closed-market.md §2.2, §6). */
function planWoolBarter(
  includeMonthUse = false
): { wool: Good; inlandKeep: Map<number, number>; ports: WoolBarterPort[] } | undefined {
  const settings = getMarketSettings();
  const wool = findGoods([EXPORTED_WOOL])[0];
  if (!wool) return undefined;
  const portIds = getWoolExportPortIds();
  if (!portIds.size) return undefined;
  const withBarter = isWoolBarterEnabled();
  const returns = withBarter ? findGoods(STAPLE_RETURN_GOODS.map(name => goodInRole(name))) : [];
  const needs = withBarter ? getReturnGoodNeeds(returns) : undefined;
  const inlandKeep = getInlandWoolKeep(wool, portIds);
  const shortInMap =
    withBarter && needs ? getReturnGoodsShortInMap(returns, needs, settings, includeMonthUse) : undefined;
  const ports: WoolBarterPort[] = [];
  for (const market of getMarkets()) {
    if (!market || !portIds.has(market.i)) continue;
    const ceilingPrice = getWoolExportPrice(market, wool);
    if (!(ceilingPrice > 0)) continue;
    const marketPrice = market.goods[wool.i]?.price ?? 0;
    // The port does not sell its wool abroad while it fetches more at home (§2.2 の2).
    const dearAtHome = marketPrice > ceilingPrice;
    // Value wool at its market price (capped at the export ceiling), on the same footing as the return goods,
    // so surplus-depressed wool clears more lots per unit of return value and self-corrects toward equilibrium.
    const price = marketPrice > 0 ? Math.min(ceilingPrice, marketPrice) : ceilingPrice;
    const shortages =
      withBarter && needs && shortInMap
        ? getReturnShortages(market, returns, needs, settings, shortInMap, includeMonthUse)
        : [];
    const returnValue = dearAtHome ? 0 : shortages.reduce((sum, entry) => sum + entry.room * entry.price, 0);
    ports.push({
      market,
      price,
      shortages,
      returnValue,
      dearAtHome,
      take: dearAtHome ? 0 : rn(returnValue / price, 4)
    });
  }
  return { wool, inlandKeep, ports };
}

/** Allocates projected monthly wool barter take across ports, lending spare return room to ports with unsold wool. */
function allocateWoolBarterPortTakes(plan: NonNullable<ReturnType<typeof planWoolBarter>>): Map<number, number> {
  const takes = new Map<number, number>();
  const allocated = new Map<number, number>();
  const lenders: { id: number; cap: number }[] = [];
  const borrowers: { id: number; need: number }[] = [];
  for (const port of plan.ports) {
    allocated.set(port.market.i, port.returnValue);
    if (port.dearAtHome) continue;
    const prevUnsold = Math.max(0, port.market.unsoldRuralGoods?.[plan.wool.i] ?? 0);
    if (prevUnsold > 1e-6) borrowers.push({ id: port.market.i, need: prevUnsold * port.price });
    else if (port.returnValue > 1e-6)
      lenders.push({ id: port.market.i, cap: port.returnValue * PORT_RETURN_ROOM_LEND_SHARE });
  }
  const totalCap = lenders.reduce((sum, entry) => sum + entry.cap, 0);
  const totalNeed = borrowers.reduce((sum, entry) => sum + entry.need, 0);
  const transfer = Math.min(totalCap, totalNeed);
  if (transfer > 1e-6) {
    for (const entry of lenders) {
      allocated.set(entry.id, (allocated.get(entry.id) ?? 0) - (entry.cap / totalCap) * transfer);
    }
    for (const entry of borrowers) {
      allocated.set(entry.id, (allocated.get(entry.id) ?? 0) + (entry.need / totalNeed) * transfer);
    }
  }
  const withCoin = isWoolCoinSettlementEnabled();
  for (const port of plan.ports) {
    if (port.dearAtHome) {
      takes.set(port.market.i, 0);
      continue;
    }
    const barterTake = rn((allocated.get(port.market.i) ?? 0) / port.price, 4);
    if (!withCoin) {
      takes.set(port.market.i, barterTake);
      continue;
    }
    // Under barterAndCoin, foreign buyers absorb all surplus wool up to the export ceiling (return goods
    // first, then silver/coin), so pricing demand reflects the full realized export flow (Pass 1-3)
    // rather than only the port's own barter room (docs/plan/sheep-target-setting.md §22).
    const realizedTake = rn(
      Math.max(0, port.market.woolExportShipped ?? 0) + Math.max(0, port.market.unsoldRuralGoods?.[plan.wool.i] ?? 0),
      4
    );
    takes.set(port.market.i, Math.max(barterTake, realizedTake));
  }
  return takes;
}

/**
 * Projected wool export demand (lots/month) at each open port market, excluding inland domestic keep.
 * Used by market pricing so port wool prices reflect foreign barter demand alongside domestic use
 * (docs/plan/sheep-target-setting.md §21).
 */
export function getWoolBarterExportDemand(): Map<number, number> {
  const plan = planWoolBarter(true);
  return plan ? allocateWoolBarterPortTakes(plan) : new Map();
}

/**
 * The wool each port market holds beyond its own months of demand: what the foreign buyers take this month
 * (projecting this month's consumption of return goods so ports do not under-buy after last month's export
 * filled return stocks, and lending spare return-good room from ports without unsold wool to ports that had
 * unsold wool last month) and the inland markets' keep. Total allocated return value never exceeds the ports'
 * combined projected return room in pure barter mode (docs/plan/wool-closed-market.md §2.2 の3,
 * docs/plan/sheep-target-setting.md §20). Under barterAndCoin, open ports below the export ceiling accept
 * all farm wool offered so Pass 3 can settle any excess above return goods in silver/coin (§22).
 */
export function getWoolBarterPortRoom(): Map<number, number> {
  const room = new Map<number, number>();
  const plan = planWoolBarter(true);
  if (!plan) return room;
  const takes = allocateWoolBarterPortTakes(plan);
  const withCoin = isWoolCoinSettlementEnabled();
  for (const port of plan.ports) {
    if (withCoin && !port.dearAtHome) {
      room.set(port.market.i, Number.POSITIVE_INFINITY);
    } else {
      room.set(port.market.i, rn((takes.get(port.market.i) ?? 0) + (plan.inlandKeep.get(port.market.i) ?? 0), 4));
    }
  }
  return room;
}

/**
 * Ships the ports' wool surplus for the return goods, not coin (docs/plan/wool-closed-market.md §6). It
 * sells only as far as the return goods fill their `byproductReturnMonths` target, so the sink follows the
 * map's need for foreign goods, and not while the port's own price is above the export ceiling (§2.2 の2).
 * Returns the value exported.
 */
export function settleWoolBarter(): number {
  return shipWoolBarter().value;
}

/**
 * The wool barter of settleWoolBarter, with the value of the wool still waiting for each port's return goods
 * after it. Pass 1 matches each port's surplus wool with its own return room; Pass 2 lets foreign buyers pair
 * leftover wool at surplus ports with unused return room at other open ports (no coin moves). Remaining
 * unshipped and unsold wool (inland and port) is shared onto ports with leftover return room so hides and
 * tallow never take return room while wool is waiting elsewhere.
 */
function shipWoolBarter(): { value: number; woolWaiting: Map<number, number> } {
  const settings = getMarketSettings();
  const woolWaiting = new Map<number, number>();
  const plan = planWoolBarter();
  if (!plan) return { value: 0, woolWaiting };
  const { wool, inlandKeep } = plan;

  // Pass 1: each port matches its own surplus wool against its own return room.
  const states = plan.ports.map(port => {
    const row = port.market.goods[wool.i];
    const demand = port.market.rawGoodDemand?.[wool.i];
    const surplus =
      row && demand !== undefined && !port.dearAtHome
        ? rn(Math.max(0, row.stock - demand * settings.ruralGoodsStockMonths - (inlandKeep.get(port.market.i) ?? 0)), 4)
        : 0;
    const localUnits = rn(Math.min(surplus, port.take), 4);
    const localValue = rn(localUnits * port.price, 4);
    return {
      port,
      row,
      shippedUnits: localUnits,
      coinShipped: 0,
      coinValue: 0,
      woolLeft: Math.max(0, surplus - localUnits),
      returnUsed: localValue,
      returnLeft: Math.max(0, port.returnValue - localValue)
    };
  });

  // Pass 2: match leftover surplus wool at wool-heavy ports with unused return room at other open ports.
  const totalWoolLeftValue = states.reduce((sum, s) => sum + s.woolLeft * s.port.price, 0);
  const totalReturnLeft = states.reduce((sum, s) => sum + s.returnLeft, 0);
  const crossMatched = Math.min(totalWoolLeftValue, totalReturnLeft);
  if (crossMatched > 1e-6) {
    let actualMatched = 0;
    for (const s of states) {
      const val = s.woolLeft * s.port.price;
      if (!(val > 1e-6)) continue;
      const takeValue = (val / totalWoolLeftValue) * crossMatched;
      const extraUnits = rn(Math.min(s.woolLeft, takeValue / s.port.price), 4);
      if (!(extraUnits > 0)) continue;
      s.shippedUnits = rn(s.shippedUnits + extraUnits, 4);
      s.woolLeft = Math.max(0, s.woolLeft - extraUnits);
      actualMatched += extraUnits * s.port.price;
    }
    if (actualMatched > 1e-6) {
      for (const s of states) {
        if (!(s.returnLeft > 1e-6)) continue;
        const giveValue = rn(Math.min(s.returnLeft, (s.returnLeft / totalReturnLeft) * actualMatched), 4);
        s.returnUsed = rn(s.returnUsed + giveValue, 4);
        s.returnLeft = Math.max(0, s.returnLeft - giveValue);
      }
    }
  }

  // Pass 3 (barterAndCoin only): settle surplus wool left after exhausting return goods in silver/coin.
  const withCoin = isWoolCoinSettlementEnabled();
  const useBullion = withCoin && isMoneySupplyEnabled();
  const silverGood = useBullion ? findGoods(["Silver Ingot"])[0] : undefined;
  if (withCoin) {
    for (const s of states) {
      if (s.port.dearAtHome || !(s.woolLeft > 1e-6)) continue;
      const coinUnits = rn(s.woolLeft, 4);
      const coinVal = rn(coinUnits * s.port.price, 4);
      if (!(coinUnits > 0) || !(coinVal > 0)) continue;
      s.shippedUnits = rn(s.shippedUnits + coinUnits, 4);
      s.coinShipped = coinUnits;
      s.coinValue = coinVal;
      s.woolLeft = 0;
    }
  }

  let total = 0;
  let overflowWaitingValue = 0;
  for (const s of states) {
    s.port.market.woolExportShipped = s.shippedUnits;
    s.port.market.woolExportCoinShipped = s.coinShipped;
    if (s.row && s.shippedUnits > 0) {
      postStock(s.row, wool.i, -s.shippedUnits, "export.wool", 4);
      recordGoodFlow({
        direction: "sink",
        category: "stapleExport",
        goodId: wool.i,
        units: s.shippedUnits,
        marketId: s.port.market.i
      });
    }
    if (s.returnUsed > 0) {
      takeForeignGoods(s.port.market, s.port.shortages, s.returnUsed);
      total += s.returnUsed;
    }
    if (s.coinValue > 0) {
      if (silverGood && silverGood.value > 0) {
        const silverUnits = rn(s.coinValue / silverGood.value, 4);
        if (silverUnits > 0) {
          const sRow = s.port.market.goods[silverGood.i] ?? { stock: 0, price: silverGood.value };
          postStock(sRow, silverGood.i, silverUnits, "export.woolCoin", 4);
          s.port.market.goods[silverGood.i] = sRow;
          recordGoodFlow({
            direction: "source",
            category: "stapleImport",
            goodId: silverGood.i,
            units: silverUnits,
            marketId: s.port.market.i
          });
        }
      } else {
        const treasury = s.port.market.marketTreasury ?? { balance: 0 };
        postMarketCash(treasury, s.coinValue, "byproductExport.coin");
        s.port.market.marketTreasury = treasury;
      }
      total += s.coinValue;
    }
    if (s.port.dearAtHome) continue;
    const unsold = Math.max(0, s.port.market.unsoldRuralGoods?.[wool.i] ?? 0);
    const waitingValue = (s.woolLeft + unsold) * s.port.price;
    if (waitingValue > 1e-6) {
      woolWaiting.set(s.port.market.i, waitingValue);
      // Any waiting wool beyond this port's own remaining return room also claims spare room at other ports.
      overflowWaitingValue += Math.max(0, waitingValue - s.returnLeft);
    }
  }
  shareWaitingWoolAcrossPorts(plan, states, woolWaiting, overflowWaitingValue);
  return { value: rn(total, 4), woolWaiting };
}

/** Shares inland unsold wool and overflow port waiting wool onto open ports that still have spare return room. */
function shareWaitingWoolAcrossPorts(
  plan: NonNullable<ReturnType<typeof planWoolBarter>>,
  states: readonly { port: WoolBarterPort; returnLeft: number }[],
  woolWaiting: Map<number, number>,
  overflowPortWaitingValue: number
): void {
  const portIds = new Set(plan.ports.map(port => port.market.i));
  let inlandUnsold = 0;
  for (const market of getMarkets()) {
    if (market && !portIds.has(market.i)) inlandUnsold += Math.max(0, market.unsoldRuralGoods?.[plan.wool.i] ?? 0);
  }
  const open = states.filter(s => !s.port.dearAtHome && s.returnLeft > 1e-6);
  const spareTotal = open.reduce((sum, s) => sum + s.returnLeft, 0);
  if (!(spareTotal > 1e-6)) return;
  for (const s of open) {
    const share = s.returnLeft / spareTotal;
    const extra = share * (inlandUnsold * s.port.price + overflowPortWaitingValue);
    if (extra > 1e-6) woolWaiting.set(s.port.market.i, (woolWaiting.get(s.port.market.i) ?? 0) + extra);
  }
}

/**
 * Ships the ports' wool for return goods (settleWoolBarter), then updates each market's running use of the
 * by-products and return goods and ships the ports' surplus. Wool has the first claim on the return goods:
 * hides and tallow take only the room the waiting wool leaves (docs/plan/wool-closed-market.md §9.1).
 * Returns the value exported.
 */
export function settleByproductExport(): number {
  const wool = shipWoolBarter();
  return rn(wool.value + settleHideAndTallowExport(wool.woolWaiting), 4);
}

function settleHideAndTallowExport(woolWaiting: ReadonlyMap<number, number> = new Map()): number {
  const settings = getMarketSettings();
  const withWax = settings.beeswaxExport === "staple" || settings.waxSurplus === "tithe";
  const byproducts = findGoods(withWax ? [...EXPORTED_BYPRODUCTS, EXPORTED_WAX] : EXPORTED_BYPRODUCTS);
  if (!byproducts.length) return 0;
  const returns = findGoods(STAPLE_RETURN_GOODS.map(name => goodInRole(name)));
  const intake = getOrCreateMarketGoodProductionTotals() ?? {};
  const ports = portMarketIds();
  const needs = getReturnGoodNeeds(returns);
  const shortInMap = getReturnGoodsShortInMap(returns, needs, settings);
  let total = 0;
  for (const market of getMarkets()) {
    if (!market) continue;
    const byproductUse = byproducts.map(good => ({ good, use: updateUse(market, good, intake).use }));
    for (const good of returns) updateUse(market, good, intake);
    spoilExcessByproducts(
      market,
      byproductUse.filter(({ good }) => SPOILING_BYPRODUCTS.has(good.name)),
      settings.byproductKeepMonths,
      settings.byproductExcessSpoil,
      "spoilage"
    );
    // The harvest tithe already includes the wax (docs/plan/lords-share.md §2.2).
    if (settings.waxSurplus === "tithe" && settings.harvestTithe !== "on") {
      spoilExcessByproducts(
        market,
        byproductUse.filter(({ good }) => good.name === EXPORTED_WAX),
        settings.waxKeepMonths,
        settings.waxTitheRate,
        "waxTithe"
      );
    }
    if (settings.byproductExport !== "staple" || !ports.has(market.i)) continue;
    // The return goods no one on the map sends it, the fewest months of stock first, and the value
    // that fills them to the target.
    const shortages = getReturnShortages(market, returns, needs, settings, shortInMap);
    // The room the wool still waiting for it holds stays for the wool: next month's barter takes it.
    let returnValue =
      shortages.reduce((sum, entry) => sum + entry.room * entry.price, 0) - (woolWaiting.get(market.i) ?? 0);
    if (!(returnValue > 0)) continue;
    let exportedValue = 0;
    for (const { good, use } of byproductUse) {
      if (good.name === EXPORTED_WAX && settings.beeswaxExport !== "staple") continue;
      const row = market.goods[good.i];
      if (!row || use === undefined || !(row.price > 0) || !(returnValue > 1e-9)) continue;
      const surplus = Math.max(0, row.stock - use * settings.byproductExportReserveMonths);
      const units = rn(Math.min(surplus * settings.byproductExportShare, returnValue / row.price), 4);
      if (!(units > 0)) continue;
      postStock(row, good.i, -units, "export.byproduct", 4);
      recordShipped(market, good, units);
      recordGoodFlow({ direction: "sink", category: "stapleExport", goodId: good.i, units, marketId: market.i });
      exportedValue += units * row.price;
      returnValue -= units * row.price;
    }
    if (exportedValue > 0) takeForeignGoods(market, shortages, exportedValue);
    total += exportedValue;
  }
  return rn(total, 4);
}

/**
 * Hides and tallow beyond `keepMonths` of the market's own use spoil at `rate` a month: rancid
 * tallow and rotten hides went to the fields and the glue boilers (docs/plan/byproduct-disposal.md).
 * Wax keeps; its surplus is paid to the church as wax rent instead (docs/plan/wax-tithe.md).
 */
function spoilExcessByproducts(
  market: Market,
  byproducts: readonly { good: Good; use: number | undefined }[],
  keepMonths: number,
  rate: number,
  category: "spoilage" | "waxTithe"
): void {
  if (!(rate > 0)) return;
  for (const { good, use } of byproducts) {
    const row = market.goods[good.i];
    if (!row || use === undefined) continue;
    const units = rn(Math.max(0, row.stock - use * keepMonths) * rate, 4);
    if (!(units > 0)) continue;
    postStock(row, good.i, -units, "byproduct.spoilage", 4);
    recordShipped(market, good, units);
    recordGoodFlow({ direction: "sink", category, goodId: good.i, units, marketId: market.i });
  }
}

/**
 * The foreign goods of `value` the ship brings back. The value is split equally among the return goods
 * the map lacks, each capped at its room (room × price); what a capped good cannot take goes to the others.
 * The price drop from the return goods then spreads over the goods the map lacks, instead of falling on the
 * one with the largest room (wine).
 */
function takeForeignGoods(
  market: Market,
  shortages: readonly { good: Good; price: number; room: number }[],
  value: number
): void {
  const takes = shortages
    .filter(entry => entry.price > 0 && entry.room * entry.price > 1e-9)
    .map(entry => ({ ...entry, taken: 0 }));
  let left = value;
  let active = takes;
  while (left > 1e-9 && active.length) {
    const each = left / active.length;
    for (const entry of active) {
      const give = Math.min(entry.room * entry.price - entry.taken, each);
      entry.taken += give;
      left -= give;
    }
    active = active.filter(entry => entry.room * entry.price - entry.taken > 1e-9);
  }
  for (const { good, price, taken } of takes) {
    const units = rn(taken / price, 4);
    if (!(units > 0)) continue;
    const row = market.goods[good.i] ?? { stock: 0, price };
    postStock(row, good.i, units, "export.returnGoods", 4);
    market.goods[good.i] = row;
    recordShipped(market, good, -units);
    recordGoodFlow({ direction: "source", category: "stapleImport", goodId: good.i, units, marketId: market.i });
  }
}
