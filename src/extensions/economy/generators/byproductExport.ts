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
import { getMarketSettings } from "../../../simulation/marketSettings";
import { rn } from "../../hostUtils";
import { getGoods, getMarkets, getOrCreateMarketGoodProductionTotals, getWorldContext } from "../economyContext";
import { getCalibratedMonthlyLots } from "./craftDemandCalibration";
import { laborPeople } from "./craftScale";
import { getMonthlyHouseholdDemand } from "./foodProcessingLedger";
import { isGoodEnabled } from "./goods-generator";
import { recordGoodFlow } from "./goodsBalanceLedger";
import type { Good } from "./goodsGeneratorTypes";
import { LUXURY_STOCK_CYCLES, luxuryBudgetByMarketTier, luxuryStockTarget } from "./luxuryDemand";
import type { Market } from "./marketTypes";
import { EXPORTED_WOOL, getInlandWoolKeep, getWoolExportPortIds, getWoolExportPrice } from "./woolExport";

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
  shortInMap: ReadonlySet<number>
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
      const room = Math.max(0, use * settings.byproductReturnMonths - stock);
      return { good, price, room, months: stock / use };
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
  settings: ReturnType<typeof getMarketSettings>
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
    if (need > 0 && stock < need * settings.byproductReturnMonths) short.add(good.i);
  }
  return short;
}

/** A port market's wool barter this month: the export price, the return goods it can take, and their value. */
interface WoolBarterPort {
  market: Market;
  price: number;
  shortages: ReturnShortage[];
  /** Wool the foreign buyers take this month: the return goods' value over the export price; 0 when the port's wool is dearer than the export price. */
  take: number;
}

/** Each port's wool barter for this month, with the wool and the inland keep the ports hold (docs/plan/wool-closed-market.md §2.2, §6). */
function planWoolBarter(): { wool: Good; inlandKeep: Map<number, number>; ports: WoolBarterPort[] } | undefined {
  const settings = getMarketSettings();
  const wool = findGoods([EXPORTED_WOOL])[0];
  if (!wool) return undefined;
  const portIds = getWoolExportPortIds();
  if (!portIds.size) return undefined;
  const returns = findGoods(STAPLE_RETURN_GOODS);
  const needs = getReturnGoodNeeds(returns);
  const inlandKeep = getInlandWoolKeep(wool, portIds);
  const shortInMap = getReturnGoodsShortInMap(returns, needs, settings);
  const ports: WoolBarterPort[] = [];
  for (const market of getMarkets()) {
    if (!market || !portIds.has(market.i)) continue;
    const price = getWoolExportPrice(market, wool);
    if (!(price > 0)) continue;
    const shortages = getReturnShortages(market, returns, needs, settings, shortInMap);
    const returnValue = shortages.reduce((sum, entry) => sum + entry.room * entry.price, 0);
    // The port does not sell its wool abroad while it fetches more at home (§2.2 の2).
    const dearAtHome = (market.goods[wool.i]?.price ?? 0) > price;
    ports.push({ market, price, shortages, take: dearAtHome ? 0 : rn(returnValue / price, 4) });
  }
  return { wool, inlandKeep, ports };
}

/**
 * The wool each port market holds beyond its own months of demand: what the foreign buyers take this month
 * and the inland markets' keep. The port buys the farms' wool up to its own target plus this, and no more,
 * so wool the barter cannot ship stays with the farms as unsold instead of piling up at the port
 * (docs/plan/wool-closed-market.md §2.2 の3).
 */
export function getWoolBarterPortRoom(): Map<number, number> {
  const room = new Map<number, number>();
  const plan = planWoolBarter();
  if (!plan) return room;
  for (const { market, take } of plan.ports) {
    room.set(market.i, rn(take + (plan.inlandKeep.get(market.i) ?? 0), 4));
  }
  return room;
}

/**
 * Ships the ports' wool surplus for the return goods, not coin (docs/plan/wool-closed-market.md §6). It
 * sells only as far as the return goods fill their `byproductReturnMonths` target, so the sink follows the
 * map's need for foreign goods, and not while the port's own price is above the export price (§2.2 の2).
 * Returns the value exported.
 */
export function settleWoolBarter(): number {
  return shipWoolBarter().value;
}

/**
 * The wool barter of settleWoolBarter, with the value of the wool still waiting for each port's return goods
 * after it: the port's surplus it could not ship, its farms' unsold wool, and a share of the inland farms' unsold
 * wool by the port's return room. Ports whose wool is dearer than the export price wait for none.
 */
function shipWoolBarter(): { value: number; woolWaiting: Map<number, number> } {
  const settings = getMarketSettings();
  const woolWaiting = new Map<number, number>();
  const plan = planWoolBarter();
  if (!plan) return { value: 0, woolWaiting };
  const { wool, inlandKeep } = plan;
  let total = 0;
  for (const { market, price, shortages, take } of plan.ports) {
    const row = market.goods[wool.i];
    const demand = market.rawGoodDemand?.[wool.i];
    if (!row || demand === undefined || !(take > 0)) continue;
    const surplus = rn(
      Math.max(0, row.stock - demand * settings.ruralGoodsStockMonths - (inlandKeep.get(market.i) ?? 0)),
      4
    );
    const units = rn(Math.min(surplus, take), 4);
    const unsold = Math.max(0, market.unsoldRuralGoods?.[wool.i] ?? 0);
    const waiting = surplus - units + unsold;
    if (waiting > 1e-6) woolWaiting.set(market.i, waiting * price);
    if (!(units > 0)) continue;
    row.stock = rn(row.stock - units, 4);
    recordGoodFlow({ direction: "sink", category: "stapleExport", goodId: wool.i, units, marketId: market.i });
    const value = rn(units * price, 4);
    takeForeignGoods(market, shortages, value);
    total += value;
  }
  shareInlandWoolWaiting(plan, woolWaiting);
  return { value: rn(total, 4), woolWaiting };
}

/** The inland farms' unsold wool, at each port's export price, shared by the ports' return value. */
function shareInlandWoolWaiting(
  plan: NonNullable<ReturnType<typeof planWoolBarter>>,
  woolWaiting: Map<number, number>
): void {
  const portIds = new Set(plan.ports.map(port => port.market.i));
  let inlandUnsold = 0;
  for (const market of getMarkets()) {
    if (market && !portIds.has(market.i)) inlandUnsold += Math.max(0, market.unsoldRuralGoods?.[plan.wool.i] ?? 0);
  }
  if (!(inlandUnsold > 0)) return;
  const open = plan.ports.filter(port => port.take > 0);
  const takes = open.reduce((sum, port) => sum + port.take, 0);
  if (!(takes > 0)) return;
  for (const { market, price, take } of open) {
    woolWaiting.set(market.i, (woolWaiting.get(market.i) ?? 0) + ((inlandUnsold * take) / takes) * price);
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
  const returns = findGoods(STAPLE_RETURN_GOODS);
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
      row.stock = rn(row.stock - units, 4);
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
    row.stock = rn(row.stock - units, 4);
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
    row.stock = rn(row.stock + units, 4);
    market.goods[good.i] = row;
    recordShipped(market, good, -units);
    recordGoodFlow({ direction: "source", category: "stapleImport", goodId: good.i, units, marketId: market.i });
  }
}
