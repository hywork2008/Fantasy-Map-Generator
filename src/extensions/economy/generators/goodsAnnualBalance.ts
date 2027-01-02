/**
 * Goods annual balance (docs/plan/goods-annual-balance.md): the last twelve months of every good's
 * supply and uses, by month, for the world and for each state, kept in the economy slice so the
 * in-game chart and the measurement scripts read the same numbers.
 *
 * Record-only: no system reads this ledger, so it never changes the simulation. Every recorded
 * good flow (`recordGoodFlow`) is added under its direction and category with its quantity and its
 * value at the market's price; the farms' wool and goods the markets did not buy, and the demand
 * each market priced a good from, are added directly (they never enter a market stock). The farms'
 * own stores (staple larders, kept wool, cell food reserves) are read with the market stocks, so what
 * the farm families keep, eat and spin without a market closes the balance too.
 */

import { getRuralHouseholdFoodStock } from "@/extensions/economy/context/agriculture";
import { getMarketCellColumn } from "@/extensions/economy/context/cellTables";
import {
  getEconomySlice,
  getSimulationMonth,
  getSimulationYear,
  getWorldContext,
  isEconomyContextReady,
  peekEconomySlice
} from "@/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import type { GoodFlowCategory, GoodFlowDirection, GoodFlowRecord } from "./goodFlowTypes";
import type { FoodLedger, Market } from "./marketTypes";
import { recordTownHaulage } from "./townHaulageLedger";

/** Quantity in the good's unit and value at the market price, by entry key. */
type Amounts = Record<string, [number, number]>;
/** By good id. */
type GoodAmounts = Record<number, Amounts>;

export interface GoodsAnnualBalanceMonth {
  year: number;
  month: number;
  world: GoodAmounts;
  /** By state id (0 = no state). */
  states: Record<number, GoodAmounts>;
  /** Monthly demand each market priced a good from, last value of the month, by market id then good id. */
  demand: Record<number, Record<number, number>>;
  /**
   * Monthly use the farm families met from their own stock outside the market (the wool they keep), by market id
   * then good id; never priced (labor-per-good.md §10.16). Absent on months saved before it.
   */
  homeDemand?: Record<number, Record<number, number>>;
  /** The state each market belonged to when its demand was recorded. */
  marketStates: Record<number, number>;
  /** Market stock by good when the month opened, for the world and by state (absent on the first month of an old save). */
  openingStock?: { world: Record<number, number>; states: Record<number, Record<number, number>> };
}

export interface GoodsAnnualBalanceLedger {
  months: GoodsAnnualBalanceMonth[];
}

/** Twelve complete months and the month now running. */
const KEPT_MONTHS = 13;
const SLICE_KEY = "goodsAnnualBalance";

/** Supply not recorded as a flow: what the farms offered and the market did not buy. */
export const UNSOLD_ENTRY = "source:ruralUnsold";

export type GoodsBalanceGroup =
  | "harvested"
  | "made"
  | "fromOffMap"
  | "unsold"
  | "usedAsIs"
  | "processed"
  | "toOffMap"
  | "lost"
  | "tradeIn"
  | "tradeOut"
  | "other";

/** Chart groups of the flow categories. A category missing here shows as `other`. */
export const GOODS_BALANCE_GROUPS: Readonly<Record<GoodFlowCategory, GoodsBalanceGroup>> = {
  ruralHarvest: "harvested",
  clearanceSupply: "harvested",
  mineSupply: "harvested",
  hearthAsh: "harvested",
  vesselSalvage: "harvested",
  collectionSale: "other",
  containerReturn: "harvested",
  farmReturn: "harvested",
  farmRetention: "usedAsIs",
  burgCraft: "made",
  ruralCraft: "made",
  smelterSupply: "made",
  forestGlass: "made",
  forestTar: "made",
  stapleImport: "fromOffMap",
  navyImport: "fromOffMap",
  householdFood: "usedAsIs",
  householdTextiles: "usedAsIs",
  householdHeating: "usedAsIs",
  livestockFeed: "usedAsIs",
  construction: "usedAsIs",
  military: "usedAsIs",
  funeral: "usedAsIs",
  luxuryPurchase: "usedAsIs",
  characterLuxury: "usedAsIs",
  lordHousehold: "usedAsIs",
  burgDemand: "usedAsIs",
  shipbuilding: "usedAsIs",
  marketInvestment: "usedAsIs",
  recipeInput: "processed",
  smelting: "processed",
  minting: "processed",
  stapleExport: "toOffMap",
  navyExport: "toOffMap",
  waxTithe: "toOffMap",
  spoilage: "lost",
  theft: "lost",
  importArrival: "tradeIn",
  exportDeparture: "tradeOut",
  // A town's own shelf is recorded as transfers, which the annual balance skips.
  burgShelfMade: "other",
  burgShelfUse: "other",
  burgShelfUnsold: "other"
};

export const SUPPLY_GROUPS: readonly GoodsBalanceGroup[] = ["harvested", "made", "fromOffMap", "unsold"];
export const USE_GROUPS: readonly GoodsBalanceGroup[] = ["usedAsIs", "processed", "toOffMap", "lost"];

function ledger(create: boolean): GoodsAnnualBalanceLedger | null {
  const slice = create ? getEconomySlice() : peekEconomySlice();
  if (!slice) return null;
  const existing = slice[SLICE_KEY] as GoodsAnnualBalanceLedger | undefined;
  if (existing && Array.isArray(existing.months)) return existing;
  if (!create) return null;
  const fresh: GoodsAnnualBalanceLedger = { months: [] };
  slice[SLICE_KEY] = fresh;
  return fresh;
}

/** The bucket of the month now running, opening it (and dropping the oldest) on a new month. */
function currentMonth(): GoodsAnnualBalanceMonth | null {
  const book = ledger(true);
  if (!book) return null;
  const year = getSimulationYear();
  const month = getSimulationMonth();
  const last = book.months[book.months.length - 1];
  if (last && last.year === year && last.month === month) return last;
  const next: GoodsAnnualBalanceMonth = {
    year,
    month,
    world: {},
    states: {},
    demand: {},
    homeDemand: {},
    marketStates: {},
    openingStock: marketStocks()
  };
  book.months.push(next);
  while (book.months.length > KEPT_MONTHS) book.months.shift();
  return next;
}

function stapleFoodGoodId(): number | undefined {
  const goods = getGoods();
  return (
    goods.find(good => good.name === "Grain" && good.tags?.includes("stapleFood")) ??
    goods.find(good => good.tags?.includes("stapleFood"))
  )?.i;
}

function hasCropLots(ledger: FoodLedger): boolean {
  return !!ledger.stapleCropInventories && Object.keys(ledger.stapleCropInventories).length > 0;
}

/**
 * The good a granary amount is booked under: the named crop when the ledger keeps crop lots,
 * otherwise the staple food good of an aggregate-only ledger.
 */
export function granaryGoodId(ledger: FoodLedger, cropGoodId: number): number | undefined {
  return hasCropLots(ledger) ? cropGoodId : stapleFoodGoodId();
}

/**
 * Units held in a market's granary by good, overflow included. The staple crops' market rows only
 * show the part that may leave the granary, so their stock is read here instead.
 */
export function granaryStock(ledger: FoodLedger | undefined): Record<number, number> {
  const stock: Record<number, number> = {};
  if (!ledger) return stock;
  if (hasCropLots(ledger)) {
    for (const [goodId, lot] of Object.entries(ledger.stapleCropInventories!)) {
      stock[Number(goodId)] =
        Math.max(0, lot.age0) +
        Math.max(0, lot.age1) +
        Math.max(0, lot.age2) +
        Math.max(0, lot.age3 ?? 0) +
        Math.max(0, lot.overflow);
    }
    return stock;
  }
  const staple = stapleFoodGoodId();
  if (staple !== undefined)
    stock[staple] =
      Math.max(0, ledger.foodStockAge0) +
      Math.max(0, ledger.foodStockAge1) +
      Math.max(0, ledger.foodStockAge2) +
      Math.max(0, ledger.foodStockAge3 ?? 0) +
      Math.max(0, ledger.storageOverflow ?? 0);
  return stock;
}

/**
 * Market pool stock by good, for the world and by the state of each market's centre. Staple food
 * and the staple crops are counted from the granary (`granaryStock`), not from their market rows.
 */
function marketStocks(): NonNullable<GoodsAnnualBalanceMonth["openingStock"]> {
  const world: Record<number, number> = {};
  const states: Record<number, Record<number, number>> = {};
  const staple = stapleFoodGoodId();
  const wool = getGoods().find(good => good.name === "Wool")?.i;
  const cheese = getGoods().find(good => good.name === "Cheese")?.i;
  const cropIds = new Set(
    getGoods()
      .filter(good => good.tags?.includes("stapleCrop"))
      .map(good => good.i)
  );
  const put = (state: number, id: number, stock: number) => {
    if (!(stock > 0)) return;
    world[id] = rn((world[id] ?? 0) + stock, 4);
    states[state][id] = rn((states[state][id] ?? 0) + stock, 4);
  };
  for (const market of getMarkets()) {
    if (!market?.goods) continue;
    const state = marketState(market);
    states[state] ??= {};
    const granary = market.foodLedger ? granaryStock(market.foodLedger) : null;
    for (const [goodId, row] of Object.entries(market.goods)) {
      const id = Number(goodId);
      if (granary && (id === staple || cropIds.has(id) || id in granary)) continue;
      put(state, id, Math.max(0, row?.stock ?? 0));
    }
    if (granary) for (const [goodId, stock] of Object.entries(granary)) put(state, Number(goodId), stock);
    if (wool !== undefined) put(state, wool, Math.max(0, market.homeWoolStock ?? 0));
    if (cheese !== undefined) put(state, cheese, Math.max(0, market.homeCheeseStock ?? 0));
  }
  for (const [marketId, stocks] of farmStocks(staple)) {
    const state = marketState(findMarket(marketId));
    states[state] ??= {};
    for (const [goodId, stock] of stocks) put(state, goodId, stock);
  }
  return { world, states };
}

/** The farms' staple larders and cell food reserves by market, then by good. */
function farmStocks(staple: number | undefined): Map<number, Map<number, number>> {
  const byMarket = new Map<number, Map<number, number>>();
  const column = getMarketCellColumn();
  const add = (cellId: number, goodId: number, units: number) => {
    const marketId = column[cellId];
    if (!marketId || !(units > 0)) return;
    const stocks = byMarket.get(marketId) ?? new Map<number, number>();
    byMarket.set(marketId, stocks);
    stocks.set(goodId, (stocks.get(goodId) ?? 0) + units);
  };
  const larders = getRuralHouseholdFoodStock();
  if (staple !== undefined && larders.length === column.length)
    for (let cellId = 0; cellId < larders.length; cellId++) add(cellId, staple, larders[cellId]);
  const reserves = peekEconomySlice()?.cellFoodReserves as Record<number, Record<number, number>> | undefined;
  for (const [cellId, reserve] of Object.entries(reserves ?? {}))
    for (const [goodId, units] of Object.entries(reserve ?? {})) add(Number(cellId), Number(goodId), units);
  return byMarket;
}

function findMarket(id: number | undefined): Market | undefined {
  if (id === undefined) return undefined;
  return getMarkets().find(market => market?.i === id);
}

function burgState(burgId: number | undefined): number | undefined {
  if (!burgId) return undefined;
  const burg = getWorldContext().pack?.burgs?.[burgId];
  return burg && !burg.removed ? (burg.state ?? 0) : undefined;
}

function marketState(market: Market | undefined): number {
  return (market && burgState(market.centerBurgId)) ?? 0;
}

function add(amounts: GoodAmounts, goodId: number, key: string, units: number, value: number): void {
  amounts[goodId] ??= {};
  const row = amounts[goodId];
  row[key] ??= [0, 0];
  const entry = row[key];
  entry[0] = rn(entry[0] + units, 4);
  entry[1] = rn(entry[1] + value, 2);
}

function addEntry(goodId: number, key: string, units: number, market: Market | undefined, state: number): void {
  if (!Number.isFinite(units) || units <= 0) return;
  const bucket = currentMonth();
  if (!bucket) return;
  const price = market?.goods?.[goodId]?.price;
  const value =
    units * (Number.isFinite(price) && price! > 0 ? price! : (getGoods().find(good => good.i === goodId)?.value ?? 0));
  add(bucket.world, goodId, key, units, value);
  bucket.states[state] ??= {};
  add(bucket.states[state], goodId, key, units, value);
}

/** Adds one recorded flow (called from `recordGoodFlow`). In-market transfers are not counted. */
export function recordAnnualGoodFlow(flow: GoodFlowRecord): void {
  if (flow.direction === "transfer") return;
  const market = findMarket(flow.marketId);
  const state = burgState(flow.burgId) ?? marketState(market);
  addEntry(flow.goodId, `${flow.direction}:${flow.category}`, flow.units, market, state);
}

/**
 * Adds a flow in or out of a market's granary (staple harvest, household eating, storage loss,
 * granary-to-granary shipments) or of its farms' own stores (larders, kept wool, cell food). These
 * never pass through `recordGoodFlow`: they are not the market's goods stock, so the interval
 * balance would read them as an accounting gap.
 */
export function recordAnnualGranaryFlow(
  market: Market,
  goodId: number | undefined,
  direction: Exclude<GoodFlowDirection, "transfer">,
  category: GoodFlowCategory,
  units: number
): void {
  // Isolated food-ledger tests run without an economy context, so there is no ledger to add to.
  if (goodId === undefined || !(units > 0) || !isEconomyContextReady()) return;
  addEntry(goodId, `${direction}:${category}`, units, market, marketState(market));
  const good = getGoods().find(entry => entry.i === goodId);
  if (good) recordTownHaulage(market, good, { direction, category, goodId, units, marketId: market.i });
}

/** Adds a flow in or out of a cell's farm store (larder, cell food reserve), booked to the cell's market. */
export function recordAnnualCellStoreFlow(
  cellId: number,
  goodId: number | undefined,
  direction: Exclude<GoodFlowDirection, "transfer">,
  category: GoodFlowCategory,
  units: number
): void {
  if (goodId === undefined || !(units > 0) || !isEconomyContextReady()) return;
  const market = findMarket(getMarketCellColumn()[cellId]);
  if (market) addEntry(goodId, `${direction}:${category}`, units, market, marketState(market));
}

/** Adds the wool the farm families kept from their clip for their own homes (`homeWoolStock`). */
export function recordAnnualKeptWool(market: Market, units: number): void {
  if (!(units > 0) || !isEconomyContextReady()) return;
  const wool = getGoods().find(good => good.name === "Wool");
  if (wool) addEntry(wool.i, "source:ruralHarvest", units, market, marketState(market));
}

/** Records what left each crop of a granary between two `granaryStock` reads. */
export function recordAnnualGranaryDraw(
  market: Market,
  before: Record<number, number>,
  after: Record<number, number>,
  category: GoodFlowCategory
): void {
  for (const [goodId, held] of Object.entries(before))
    recordAnnualGranaryFlow(market, Number(goodId), "sink", category, held - (after[Number(goodId)] ?? 0));
}

/** Adds what a market's farms offered of a good and the market did not buy. */
export function recordAnnualUnsold(market: Market, goodId: number, units: number): void {
  addEntry(goodId, UNSOLD_ENTRY, units, market, marketState(market));
}

/** Sets the month's demand a market priced a good from (the last pricing of the month counts). */
export function recordAnnualDemand(market: Market, goodId: number, demand: number): void {
  if (!Number.isFinite(demand) || demand < 0) return;
  const bucket = currentMonth();
  if (!bucket) return;
  bucket.demand[market.i] ??= {};
  bucket.demand[market.i][goodId] = rn(demand, 4);
  bucket.marketStates[market.i] = marketState(market);
}

/**
 * Sets the month's use the farm families met from their own stock (the wool they keep from the clip), for
 * setting beside the market's priced demand; the price does not use it (labor-per-good.md §10.16).
 */
export function recordAnnualHomeDemand(market: Market, goodId: number, demand: number): void {
  if (!Number.isFinite(demand) || demand < 0) return;
  const bucket = currentMonth();
  if (!bucket) return;
  bucket.homeDemand ??= {};
  bucket.homeDemand[market.i] ??= {};
  bucket.homeDemand[market.i][goodId] = rn(demand, 4);
  bucket.marketStates[market.i] = marketState(market);
}

export interface GoodsAnnualBalanceRow {
  goodId: number;
  goodName: string;
  /** Quantity and value by entry key (`direction:category`, or `source:ruralUnsold`). */
  entries: Amounts;
  /** Quantity and value by chart group. */
  groups: Record<GoodsBalanceGroup, [number, number]>;
  supply: [number, number];
  uses: [number, number];
  /**
   * Supply less uses and net trade out of the scope: what found no use (stock growth or left unsold).
   * The value is the quantity at the average supply price, since flows are priced in different markets.
   */
  unused: [number, number];
  /** Market stock at the end less at the start of the months read, or null without an opening record. */
  stockChange: number | null;
  /** `unused` less `stockChange` less what was left unsold: flows the ledger did not see (accounting gap). */
  unrecorded: number | null;
  /** Summed monthly priced demand, or null when no market priced the good from a demand. */
  demand: number | null;
  /** Summed monthly use met outside the market from the families' own stock, or null when none was recorded. */
  homeDemand: number | null;
}

export interface GoodsAnnualBalanceView {
  /** Complete months read (up to 12; the month now running is left out unless it is the only one). */
  months: { year: number; month: number }[];
  rows: GoodsAnnualBalanceRow[];
}

const emptyGroups = (): Record<GoodsBalanceGroup, [number, number]> => ({
  harvested: [0, 0],
  made: [0, 0],
  fromOffMap: [0, 0],
  unsold: [0, 0],
  usedAsIs: [0, 0],
  processed: [0, 0],
  toOffMap: [0, 0],
  lost: [0, 0],
  tradeIn: [0, 0],
  tradeOut: [0, 0],
  other: [0, 0]
});

export function getEntryGroup(key: string): GoodsBalanceGroup {
  if (key === UNSOLD_ENTRY) return "unsold";
  const category = key.slice(key.indexOf(":") + 1) as GoodFlowCategory;
  return GOODS_BALANCE_GROUPS[category] ?? "other";
}

/**
 * The balance of every good over the last complete months (default 12) for the world or a state.
 * In the world scope trade between markets cancels out and is left out of `unused`.
 */
export function getGoodsAnnualBalance(
  options: { scope?: "world" | number; months?: number } = {}
): GoodsAnnualBalanceView {
  const scope = options.scope ?? "world";
  const wanted = Math.max(1, Math.floor(options.months ?? 12));
  const all = ledger(false)?.months ?? [];
  const complete = all.length > 1 ? all.slice(0, -1) : all;
  const months = complete.slice(-wanted);
  const opening = months[0]?.openingStock;
  const closing =
    all.length > months.length ? all[all.indexOf(months[months.length - 1]) + 1]?.openingStock : marketStocks();
  const pickStock = (book: GoodsAnnualBalanceMonth["openingStock"]) =>
    book ? (scope === "world" ? book.world : (book.states[scope] ?? {})) : null;
  const openingStock = pickStock(opening);
  const closingStock = pickStock(closing);
  const totals: GoodAmounts = {};
  const demand = new Map<number, number>();
  const homeDemand = new Map<number, number>();
  for (const bucket of months) {
    const source = scope === "world" ? bucket.world : bucket.states[scope];
    for (const [goodId, row] of Object.entries(source ?? {}))
      for (const [key, [units, value]] of Object.entries(row)) add(totals, Number(goodId), key, units, value);
    for (const [marketId, goods] of Object.entries(bucket.demand)) {
      if (scope !== "world" && bucket.marketStates[Number(marketId)] !== scope) continue;
      for (const [goodId, units] of Object.entries(goods))
        demand.set(Number(goodId), (demand.get(Number(goodId)) ?? 0) + units);
    }
    for (const [marketId, goods] of Object.entries(bucket.homeDemand ?? {})) {
      if (scope !== "world" && bucket.marketStates[Number(marketId)] !== scope) continue;
      for (const [goodId, units] of Object.entries(goods))
        homeDemand.set(Number(goodId), (homeDemand.get(Number(goodId)) ?? 0) + units);
    }
  }
  const names = new Map(getGoods().map(good => [good.i, good.name]));
  const ids = new Set([...Object.keys(totals).map(Number), ...demand.keys()]);
  if (openingStock && closingStock)
    for (const id of [...Object.keys(openingStock), ...Object.keys(closingStock)]) ids.add(Number(id));
  const rows: GoodsAnnualBalanceRow[] = [...ids].map(goodId => {
    const entries = totals[goodId] ?? {};
    const groups = emptyGroups();
    for (const [key, [units, value]] of Object.entries(entries)) {
      const group = groups[getEntryGroup(key)];
      group[0] = rn(group[0] + units, 4);
      group[1] = rn(group[1] + value, 2);
    }
    const sum = (list: readonly GoodsBalanceGroup[], i: 0 | 1) => list.reduce((n, g) => n + groups[g][i], 0);
    const supply: [number, number] = [rn(sum(SUPPLY_GROUPS, 0), 4), rn(sum(SUPPLY_GROUPS, 1), 2)];
    const uses: [number, number] = [rn(sum(USE_GROUPS, 0), 4), rn(sum(USE_GROUPS, 1), 2)];
    const trade = (i: 0 | 1) => (scope === "world" ? 0 : groups.tradeOut[i] - groups.tradeIn[i]);
    const unusedUnits = rn(supply[0] - uses[0] - trade(0), 4);
    const price = supply[0] > 0 ? supply[1] / supply[0] : uses[0] > 0 ? uses[1] / uses[0] : 0;
    const unused: [number, number] = [unusedUnits, rn(unusedUnits * price, 2)];
    const stockChange =
      openingStock && closingStock ? rn((closingStock[goodId] ?? 0) - (openingStock[goodId] ?? 0), 4) : null;
    return {
      goodId,
      goodName: names.get(goodId) ?? String(goodId),
      entries,
      groups,
      supply,
      uses,
      unused,
      stockChange,
      unrecorded: stockChange === null ? null : rn(unusedUnits - stockChange - groups.unsold[0], 4),
      demand: demand.has(goodId) ? rn(demand.get(goodId)!, 4) : null,
      homeDemand: homeDemand.has(goodId) ? rn(homeDemand.get(goodId)!, 4) : null
    };
  });
  return { months: months.map(m => ({ year: m.year, month: m.month })), rows };
}
