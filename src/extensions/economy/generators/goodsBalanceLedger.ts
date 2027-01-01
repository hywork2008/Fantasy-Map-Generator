/**
 * Interval-scoped physical goods accounting for balance analysis.
 *
 * This is deliberately an aggregate ledger, not an event log: a long Advance Year can create
 * many individual market operations, while a balance report needs the net quantity by Good,
 * purpose and actor. Callers record every material stock mutation they own through
 * `recordGoodFlow`; the controller closes the interval after an Advance Time action.
 *
 * The stock is the markets' pools, with the staple food and the staple crops counted from the granaries
 * (`granaryStock`, as the annual balance does): their market rows only copy the part that may leave the granary.
 * `accountingGap` is the change that no stock move (stockMoves.ts) posted, which is 0 when every write goes through
 * it (docs/plan/economy/advance-time-economy-pipeline.md Phase 4); `unrecordedFlow` is the change the recorded
 * sources and sinks do not explain (a granary copy, salt in transit, rounding).
 */

import { getGoods, getMarkets } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { isCountedUse, recordClothUse } from "./clothUse";
import { recordGlassDraw } from "./forestGlasshouseLedger";
import { recordTarDraw } from "./forestTarKilnLedger";
import type { GoodFlowCategory, GoodFlowDirection, GoodFlowRecord } from "./goodFlowTypes";
import { isGoodEnabled, isMineOrFurnaceGood } from "./goods-generator";
import { granaryStock, recordAnnualGoodFlow } from "./goodsAnnualBalance";
import { recordAshUse } from "./hearthAshLedger";
import { recordLivestockLotFlow } from "./livestockLots";
import {
  getCirculation,
  isReturnableDrink,
  receiveShippedContainers,
  shipFilledContainers
} from "./returnableContainers";
import { addStockLedger } from "./stockMoves";
import { recordTownHaulage } from "./townHaulageLedger";

export type { GoodFlowCategory, GoodFlowDirection, GoodFlowRecord } from "./goodFlowTypes";

export interface GoodsBalancePoint {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly tickCount: number;
}

export interface GoodFlowAttribution extends GoodFlowRecord {
  readonly start: GoodsBalancePoint;
  readonly end: GoodsBalancePoint;
}

export interface GoodBalanceInterval {
  readonly start: GoodsBalancePoint;
  readonly end: GoodsBalancePoint;
  readonly elapsedDays: number;
  readonly goodId: number;
  readonly goodName: string;
  readonly types: string;
  readonly tags: string;
  /** Market pool stock (staples from the granaries); Burg inventory mirrors are excluded to avoid double-counting. */
  readonly openingStock: number;
  /** Market pool stock (staples from the granaries); Burg inventory mirrors are excluded to avoid double-counting. */
  readonly closingStock: number;
  readonly stockChange: number;
  readonly totalSources: number;
  readonly totalSinks: number;
  readonly ruralHarvest: number;
  readonly ruralCraft: number;
  readonly clearanceSupply: number;
  readonly mineSupply: number;
  readonly smelterSupply: number;
  readonly burgCraft: number;
  readonly importArrival: number;
  readonly householdFood: number;
  readonly householdTextiles: number;
  readonly householdHeating: number;
  readonly livestockFeed: number;
  readonly recipeInput: number;
  readonly construction: number;
  readonly smelting: number;
  readonly minting: number;
  readonly military: number;
  readonly marketInvestment: number;
  readonly shipbuilding: number;
  readonly exportDeparture: number;
  readonly spoilage: number;
  readonly navyExport: number;
  readonly navyImport: number;
  readonly luxuryPurchase: number;
  readonly characterLuxury: number;
  readonly lordHousehold: number;
  /**
   * A town's own shelf during its production cycle, outside the market stock (transfers): made onto it, used from it
   * as recipe inputs, and left unsold. Made = used + sold to the market (in `burgCraft`) + unsold.
   */
  readonly burgShelfMade: number;
  readonly burgShelfUse: number;
  readonly burgShelfUnsold: number;
  /** The stock change the stock moves posted: the granaries' moves for the staples, the rows' for the rest. */
  readonly postedChange: number;
  /** Positive means stock left without a stock move: opening + posted - closing. */
  readonly accountingGap: number;
  /** Opening + recorded sources - recorded sinks - closing: the change no recorded flow explains. */
  readonly unrecordedFlow: number;
}

type ActiveInterval = {
  start: GoodsBalancePoint;
  openingStock: ReadonlyMap<number, number>;
  flows: Map<string, GoodFlowRecord>;
  posted: Map<number, number>;
};

let activeInterval: ActiveInterval | null = null;
let detachStockLedger: (() => void) | null = null;

/**
 * The staple food and the staple crops: the interval counts them in the granaries, not in their market rows (a
 * market without a granary in its row). The monthly settlement report counts them the same way.
 */
export function granaryGoodIds(): Set<number> {
  return new Set(
    getGoods()
      .filter(good => good.tags?.includes("stapleFood") || good.tags?.includes("stapleCrop"))
      .map(good => good.i)
  );
}

function attachStockLedger(): void {
  let granaryGoods = granaryGoodIds();
  detachStockLedger ??= addStockLedger({
    post(goodId, _channel, delta, store) {
      if (!activeInterval) return;
      // A staple's market row only copies its granary: the granary's own moves count for it.
      if ((store === "granary") !== granaryGoods.has(goodId)) {
        // A Good added since the interval began (the goods list is loaded once per map).
        granaryGoods = granaryGoodIds();
        if ((store === "granary") !== granaryGoods.has(goodId)) return;
      }
      activeInterval.posted.set(goodId, (activeInterval.posted.get(goodId) ?? 0) + delta);
    }
  });
}

export type GoodFlowObserver = (flow: GoodFlowRecord) => void;
let flowObserver: GoodFlowObserver | null = null;

/**
 * Read-only tap on every recorded flow, active with or without an open interval. Headless
 * observation (scripts/lib/observeViews.mts) uses it; the observer must not touch the world.
 */
export function setGoodFlowObserver(observer: GoodFlowObserver | null): void {
  flowObserver = observer;
}

function copyPoint(point: GoodsBalancePoint): GoodsBalancePoint {
  return { year: point.year, month: point.month, day: point.day, tickCount: point.tickCount };
}

/**
 * Every Good's stock, the staple food and crops in the granaries (granaryGoodIds). A switched-off Good's stock
 * stays on the shelves, so it is counted too: otherwise switching the gunpowder era off, or a technology
 * enabling a Good within a period, read as goods lost or made (docs/plan/economy/regeneration-balance.md §12).
 */
export function currentStocks(): Map<number, number> {
  const goods = getGoods();
  const stocks = new Map<number, number>(goods.map(good => [good.i, 0]));
  const granaryGoods = new Set(
    goods.filter(good => good.tags?.includes("stapleFood") || good.tags?.includes("stapleCrop")).map(good => good.i)
  );
  for (const market of getMarkets()) {
    if (!market?.goods) continue;
    const ledger = market.foodLedger;
    for (const good of goods) {
      if (ledger && granaryGoods.has(good.i)) continue;
      stocks.set(good.i, stocks.get(good.i)! + (market.goods[good.i]?.stock ?? 0));
    }
    if (!ledger) continue;
    for (const [goodId, units] of Object.entries(granaryStock(ledger))) {
      const id = Number(goodId);
      if (stocks.has(id)) stocks.set(id, stocks.get(id)! + units);
    }
  }
  return stocks;
}

function flowKey(flow: GoodFlowRecord): string {
  return [
    flow.direction,
    flow.category,
    flow.goodId,
    flow.marketId ?? "",
    flow.burgId ?? "",
    flow.guildDomain ?? "",
    flow.relatedGoodId ?? ""
  ].join(":");
}

function calendarOrdinal(point: GoodsBalancePoint): number {
  return point.year * 365 + (point.month - 1) * 30 + (point.day - 1);
}

function totalBy(flow: readonly GoodFlowRecord[], direction: GoodFlowDirection, goodId: number): number {
  return flow.reduce(
    (total, entry) => total + (entry.direction === direction && entry.goodId === goodId ? entry.units : 0),
    0
  );
}

function categoryTotal(flow: readonly GoodFlowRecord[], category: GoodFlowCategory, goodId: number): number {
  return flow.reduce(
    (total, entry) => total + (entry.category === category && entry.goodId === goodId ? entry.units : 0),
    0
  );
}

/** Starts a new reporting interval at the current stock position. */
export function beginGoodsBalanceInterval(point: GoodsBalancePoint): void {
  activeInterval = { start: copyPoint(point), openingStock: currentStocks(), flows: new Map(), posted: new Map() };
  attachStockLedger();
}

/** Starts the active interval again, if there is one: what it opened with and recorded so far is dropped. */
export function restartGoodsBalanceInterval(point: GoodsBalancePoint): void {
  if (activeInterval) beginGoodsBalanceInterval(point);
}

/** Drops any active interval; used when a new map is generated or loaded. */
export function clearGoodsBalanceLedger(): void {
  activeInterval = null;
  detachStockLedger?.();
  detachStockLedger = null;
}

/** Records an aggregate physical stock movement. Calls before the first baseline are ignored. */
// First entry by id, as Array.find would return it. Every flow looks up its good and market, so
// the positions are kept per array and checked against the array before use.
const positionsByList = new WeakMap<readonly { i: number }[], { positions: Map<number, number>; length: number }>();

function findById<T extends { i: number }>(list: readonly T[], id: number): T | undefined {
  let index = positionsByList.get(list);
  if (index?.length !== list.length) {
    const positions = new Map<number, number>();
    list.forEach((item, at) => {
      if (!positions.has(item.i)) positions.set(item.i, at);
    });
    index = { positions, length: list.length };
    positionsByList.set(list, index);
  }
  const at = index.positions.get(id);
  if (at !== undefined && list[at]?.i === id) return list[at];
  return list.find(item => item.i === id);
}

/**
 * Flows that take Tar out of the market for the kilns to make good (forest-tar-kilns.md §3.2):
 * ropes, ships, river craft and shipments to other markets. Navy exports and merchants' orders are not counted.
 */
const TAR_DRAW_CATEGORIES: ReadonlySet<GoodFlowCategory> = new Set([
  "recipeInput",
  "shipbuilding",
  "marketInvestment",
  "exportDeparture"
]);
const GLASS_DRAW_CATEGORIES: ReadonlySet<GoodFlowCategory> = new Set([
  "recipeInput",
  "burgDemand",
  "luxuryPurchase",
  "characterLuxury",
  "lordHousehold",
  "construction"
]);

export function recordGoodFlow(flow: GoodFlowRecord): void {
  if (!Number.isFinite(flow.units) || flow.units <= 0) return;
  const good = findById(getGoods(), flow.goodId);
  if (
    flow.direction === "sink" &&
    flow.category === "recipeInput" &&
    flow.marketId !== undefined &&
    good?.name === "Salt"
  ) {
    const market = findById(getMarkets(), flow.marketId);
    if (market) market.saltProcessingInputBags = (market.saltProcessingInputBags ?? 0) + flow.units;
  }
  // Recipe draws on the market price a good in the next pass, raw or made (docs/plan/raw-good-processing-demand.md):
  // Potash, Woad and the cloths were asked for only by the per-head factors
  // (docs/analytics/demand-vs-use-europe-20261226.md §3.2 B2).
  if (
    flow.direction === "sink" &&
    flow.category === "recipeInput" &&
    flow.marketId !== undefined &&
    !flow.offMarket &&
    good
  ) {
    const market = findById(getMarkets(), flow.marketId);
    if (market) {
      market.rawProcessingUse ??= {};
      const use = market.rawProcessingUse;
      use[good.i] = (use[good.i] ?? 0) + flow.units;
    }
  }
  if (good && flow.marketId !== undefined) {
    const market = findById(getMarkets(), flow.marketId);
    if (market) recordTownHaulage(market, good, flow);
  }
  if (good && flow.marketId !== undefined && isCountedUse(good.name, flow)) {
    const market = findById(getMarkets(), flow.marketId);
    if (market) recordClothUse(market, flow);
  }
  // Ore and ingots shipped out price their market in the next pass (docs/plan/iron-supply.md §16.5 option J).
  if (
    flow.direction === "sink" &&
    flow.category === "exportDeparture" &&
    flow.marketId !== undefined &&
    good &&
    isMineOrFurnaceGood(good)
  ) {
    const market = findById(getMarkets(), flow.marketId);
    if (market) {
      market.mineralExports ??= {};
      market.mineralExports[good.i] = (market.mineralExports[good.i] ?? 0) + flow.units;
    }
  }
  // The market keeps as much town hearth ash as its recipes and towns draw.
  if (
    flow.direction === "sink" &&
    (flow.category === "recipeInput" || flow.category === "burgDemand") &&
    flow.marketId !== undefined &&
    good?.name === "Ash"
  ) {
    const market = findById(getMarkets(), flow.marketId);
    if (market) recordAshUse(market, flow.units);
  }
  // The market's glasshouses keep as much Glass as its towns and recipes draw.
  if (
    flow.direction === "sink" &&
    GLASS_DRAW_CATEGORIES.has(flow.category) &&
    flow.marketId !== undefined &&
    good?.name === "Glass"
  ) {
    const market = findById(getMarkets(), flow.marketId);
    if (market) recordGlassDraw(market, flow.units);
  }
  // The market's tar kilns keep as much Tar as its ropes, ships, river craft and shipments draw.
  if (
    flow.direction === "sink" &&
    TAR_DRAW_CATEGORIES.has(flow.category) &&
    flow.marketId !== undefined &&
    good?.name === "Tar"
  ) {
    const market = findById(getMarkets(), flow.marketId);
    if (market) recordTarDraw(market, flow.units);
  }
  // Casks travel with their drink and come back empty to the market that drinks it.
  if (
    good &&
    flow.marketId !== undefined &&
    (flow.category === "exportDeparture" || flow.category === "importArrival") &&
    isReturnableDrink(good.name)
  ) {
    const market = findById(getMarkets(), flow.marketId);
    const circulation = market ? getCirculation(market) : undefined;
    if (circulation) {
      if (flow.category === "exportDeparture") shipFilledContainers(circulation, good.name, flow.units);
      else receiveShippedContainers(getMarkets(), circulation, good.name, flow.units);
    }
  }
  const live = good?.tags?.includes("liveAnimal") ? good : undefined;
  if (live && flow.marketId !== undefined) {
    const market = findById(getMarkets(), flow.marketId);
    if (market) recordLivestockLotFlow(flow, live.name, market.goods[live.i]?.stock ?? 0);
  }
  flowObserver?.(flow);
  recordAnnualGoodFlow(flow);
  if (!activeInterval) return;
  const key = flowKey(flow);
  const previous = activeInterval.flows.get(key);
  activeInterval.flows.set(
    key,
    previous ? { ...previous, units: previous.units + flow.units } : { ...flow, units: rn(flow.units, 4) }
  );
}

/**
 * Closes the active interval and immediately opens the next one at the same end point.
 * Inventory transfers are intentionally kept out of the world stock identity: they appear in
 * attribution data, while only sources/sinks affect `accountingGap`.
 */
export function closeGoodsBalanceInterval(point: GoodsBalancePoint): {
  intervals: GoodBalanceInterval[];
  attributions: GoodFlowAttribution[];
} {
  if (!activeInterval) {
    beginGoodsBalanceInterval(point);
    return { intervals: [], attributions: [] };
  }

  const end = copyPoint(point);
  const flows = [...activeInterval.flows.values()];
  const closingStock = currentStocks();
  const elapsedDays =
    Math.max(0, end.tickCount - activeInterval.start.tickCount) ||
    Math.max(0, calendarOrdinal(end) - calendarOrdinal(activeInterval.start));
  const intervals = getGoods()
    .filter(isGoodEnabled)
    .map(good => {
      const opening = activeInterval?.openingStock.get(good.i) ?? 0;
      const closing = closingStock.get(good.i) ?? 0;
      const sources = totalBy(flows, "source", good.i);
      const sinks = totalBy(flows, "sink", good.i);
      const posted = activeInterval?.posted.get(good.i) ?? 0;
      const types = [good.recipes && "MFG", good.distribution && "RAW"].filter(Boolean).join(";");
      return {
        start: activeInterval!.start,
        end,
        elapsedDays,
        goodId: good.i,
        goodName: good.name,
        types,
        tags: good.tags.join(";"),
        openingStock: opening,
        closingStock: closing,
        stockChange: closing - opening,
        totalSources: sources,
        totalSinks: sinks,
        ruralHarvest: categoryTotal(flows, "ruralHarvest", good.i),
        ruralCraft: categoryTotal(flows, "ruralCraft", good.i),
        clearanceSupply: categoryTotal(flows, "clearanceSupply", good.i),
        mineSupply: categoryTotal(flows, "mineSupply", good.i),
        smelterSupply: categoryTotal(flows, "smelterSupply", good.i),
        burgCraft: categoryTotal(flows, "burgCraft", good.i),
        importArrival: categoryTotal(flows, "importArrival", good.i),
        householdFood: categoryTotal(flows, "householdFood", good.i),
        householdTextiles: categoryTotal(flows, "householdTextiles", good.i),
        householdHeating: categoryTotal(flows, "householdHeating", good.i),
        livestockFeed: categoryTotal(flows, "livestockFeed", good.i),
        recipeInput: categoryTotal(flows, "recipeInput", good.i),
        construction: categoryTotal(flows, "construction", good.i),
        smelting: categoryTotal(flows, "smelting", good.i),
        minting: categoryTotal(flows, "minting", good.i),
        military: categoryTotal(flows, "military", good.i),
        marketInvestment: categoryTotal(flows, "marketInvestment", good.i),
        shipbuilding: categoryTotal(flows, "shipbuilding", good.i),
        exportDeparture: categoryTotal(flows, "exportDeparture", good.i),
        spoilage: categoryTotal(flows, "spoilage", good.i),
        navyExport: categoryTotal(flows, "navyExport", good.i),
        navyImport: categoryTotal(flows, "navyImport", good.i),
        luxuryPurchase: categoryTotal(flows, "luxuryPurchase", good.i),
        characterLuxury: categoryTotal(flows, "characterLuxury", good.i),
        lordHousehold: categoryTotal(flows, "lordHousehold", good.i),
        vesselSalvage: categoryTotal(flows, "vesselSalvage", good.i),
        containerReturn: categoryTotal(flows, "containerReturn", good.i),
        hearthAsh: categoryTotal(flows, "hearthAsh", good.i),
        forestGlass: categoryTotal(flows, "forestGlass", good.i),
        forestTar: categoryTotal(flows, "forestTar", good.i),
        theft: categoryTotal(flows, "theft", good.i),
        farmReturn: categoryTotal(flows, "farmReturn", good.i),
        farmRetention: categoryTotal(flows, "farmRetention", good.i),
        burgShelfMade: categoryTotal(flows, "burgShelfMade", good.i),
        burgShelfUse: categoryTotal(flows, "burgShelfUse", good.i),
        burgShelfUnsold: categoryTotal(flows, "burgShelfUnsold", good.i),
        postedChange: posted,
        accountingGap: opening + posted - closing,
        unrecordedFlow: opening + sources - sinks - closing
      };
    });
  const attributions = flows.map(flow => ({ ...flow, start: activeInterval!.start, end }));
  activeInterval = { start: end, openingStock: closingStock, flows: new Map(), posted: new Map() };
  return { intervals, attributions };
}
