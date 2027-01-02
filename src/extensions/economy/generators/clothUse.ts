/**
 * What each market really uses of its cloths, for their price (docs/analytics/demand-vs-use-europe-20261226.md §3.1 A3),
 * and of the goods whose makers stop at that use (STOCK_LIMITED_GOODS, and the drinks the cells press for sale).
 * The per-head factors asked the cloth of the clothes a town would wear if its tailors made them all, three to six
 * times what the tailors, the funerals and the lords took, so the price stayed up over a growing stock. The mean of
 * the last twelve months rather than the last month's use: a market out of cloth uses none, and a price that followed
 * one empty month would keep the weavers from making more.
 */
import { CALIBRATED_RESERVE_MONTHS, SPUN_CLOTH_GOODS } from "./craftDemandCalibration";
import type { GoodFlowRecord } from "./goodFlowTypes";
import type { Market } from "./marketTypes";

const CLOTH_USE_MONTHS = 12;

/** What the lords' households order from the painters, carvers and weavers (lordHouseholds.ts). */
export const WORKS_OF_ART = ["Artworks", "Sculptures", "Tapestries"] as const;

/**
 * Goods made or bought in only up to `months` of the market's use, with the units a month a market is taken to use at
 * the least, so that the work can start again where the shelves were bare. Each had piled up for years:
 * - Linen: its floor is the cloth of all the linen the towns wear, many times what is bought, so the reserve counted in
 *   months of that floor never stopped the weavers (docs/analytics/linen-value-1300-20261228.md §7).
 * - Wool Cloth, Undyed Wool Cloth: the same floor, the cloth of every wardrobe in wool, kept its three months on the
 *   shelves while the tailors used next to none (docs/analytics/wool-cloth-stock-20261229.md). Their least use is
 *   Linen's bale of 200 kg, in lots of 4 t.
 * - Timber, Volcanic Ash: nothing looked at the stock (docs/plan/overstock-investigation-tasks.md §2). The dams and
 *   levees take a year's beams at once, two or three each, so Timber keeps a year: on three months, with twelve beams
 *   where the works asked up to 43, most of Japan's levees went without (docs/analytics/waterworks-materials-20270101.md).
 *   Its use falls in one month of the year, so it is read as the year's sum (`onceAYear`): a mean over the months known
 *   so far took the first month's draw for every month's and asked for twelve years of it.
 * - Honey: over its value the market bought every lot, and the towns pay for a fraction of what they would eat
 *   (docs/plan/wine-buyers.md §8).
 * - Volcanic Ash keeps a year: a few markets supply all the others, and on three months the ash they sent out, their own
 *   use and so their digging shrank together, a quarter of the Roman Concrete with them
 *   (docs/analytics/overstock-limits-20261228.md §4).
 * - The works of art: made as long as they paid, and a price of cost plus markup never fell to the half of the value
 *   that stops the workshops where the cloth or paper was dear: Japan's towns made up to ten times the pictures its
 *   lords took. Painters worked to a patron's order and kept few pieces for sale, so the orders the lords' households
 *   could not fill count as use (recordUnfilledOrder; docs/plan/artworks-patronage.md §2).
 * - Sails: bought only by the shipyards, whose orders are made on top of the room. The floor is a guess at what the towns
 *   might make, and its three months were laid in where no yard took any, and laid in again as the trade carried them
 *   off. The other rows stay on months of their floor: bounded by their use, goods the households buy lost the use with
 *   the stock, and all rows at once left the towns short of blankets (docs/analytics/stock-use-20270101.md).
 * - Bread, Egg, Slaked Lime, Spinning Wheel, Vinegar: little or no use from a market. The towns' baking is paid as a
 *   service (tradeServiceWork.ts), the rest wait for buyers the model lacks before its later periods.
 */
interface StockLimit {
  readonly leastUse: number;
  readonly months: number;
  readonly onceAYear?: boolean;
}
const STOCK_LIMITED_GOODS: ReadonlyMap<string, StockLimit> = new Map<string, StockLimit>([
  ["Linen", { leastUse: 1, months: CALIBRATED_RESERVE_MONTHS }],
  ["Wool Cloth", { leastUse: 0.05, months: CALIBRATED_RESERVE_MONTHS }],
  ["Undyed Wool Cloth", { leastUse: 0.05, months: CALIBRATED_RESERVE_MONTHS }],
  ["Timber", { leastUse: 1, months: 12, onceAYear: true }],
  ["Honey", { leastUse: 1, months: CALIBRATED_RESERVE_MONTHS }],
  ["Volcanic Ash", { leastUse: 1, months: 12 }],
  ["Sails", { leastUse: 0.1, months: CALIBRATED_RESERVE_MONTHS }],
  ...WORKS_OF_ART.map(name => [name, { leastUse: 0.1, months: CALIBRATED_RESERVE_MONTHS }] as const),
  ...["Bread", "Egg", "Slaked Lime", "Spinning Wheel", "Vinegar"].map(
    name => [name, { leastUse: 1, months: CALIBRATED_RESERVE_MONTHS }] as const
  )
]);

/** Months from one harvest to the next: what a market lays in of a crop gathered once a year. */
const HARVEST_YEAR_MONTHS = 12;

/**
 * Field crops gathered once a year that no cell distribution or recipe priced
 * (docs/analytics/field-crop-stock-20261228.md). Every lot the presses drew raised their price and nothing brought it
 * down, so olives stood at three times their value on ten years of stock, and the markets bought all or nearly none of
 * the crop as the price level sat under or over 1. They are priced and bought in against a year of their need.
 * Indigo, Japan's woad, stood at the ceiling on thirty years of the dyers' use (docs/analytics/indigo-stock-20261229.md),
 * and woad at twice its value on some months of theirs, with a crop seven times their use (docs/analytics/woad-fields-20261231.md).
 */
const HARVEST_YEAR_GOODS: ReadonlySet<string> = new Set(["Madder", "Woad", "Indigo", "Olives", "Chestnuts", "Dates"]);

/** A crop gathered once a year, whose price follows a year of its need against its stock (HARVEST_YEAR_GOODS). */
export const isHarvestYearGood = (good: { readonly name: string }): boolean => HARVEST_YEAR_GOODS.has(good.name);

/**
 * Goods whose use is counted for a rule of their own: the drinks pressed in the cells (getFoodProcessingProductionHeadroom)
 * and the towns' pottery, nails and tools, sold in the month they are made (getPricedSupply).
 */
const USE_COUNTED_GOODS: ReadonlySet<string> = new Set(["Wine", "Cider", "Perry", "Ceramics", "Nails", "Tools"]);

const isUseBounded = (goodName: string): boolean =>
  STOCK_LIMITED_GOODS.has(goodName) || USE_COUNTED_GOODS.has(goodName) || HARVEST_YEAR_GOODS.has(goodName);

/** Sinks that are not a use of the good in this market. */
const NOT_USED_HERE: ReadonlySet<string> = new Set(["navyExport", "stapleExport", "spoilage", "theft"]);

/**
 * Whether a flow is a counted good used from the market's stock. Not what a town's workshops use off their own shelf: the
 * price weighs the use against the market's stock, and that cloth is in neither. Cloth sent to another market is no use
 * for its price; of the other goods it is, since a volcano's market supplies the rest.
 */
export function isCountedUse(goodName: string, flow: GoodFlowRecord): boolean {
  if (flow.direction !== "sink" || flow.offMarket || NOT_USED_HERE.has(flow.category)) return false;
  // Tools and nails carried off served none of this market's buyers.
  if (SPUN_CLOTH_GOODS.has(goodName) || goodName === "Tools" || goodName === "Nails")
    return flow.category !== "exportDeparture";
  return isUseBounded(goodName);
}

/** Adds a use to the month's. The market's first pricing opens the count, so that every month in it is whole. */
export function recordClothUse(market: Market, flow: GoodFlowRecord): void {
  const use = market.clothUse?.[flow.goodId];
  if (use) use.month += flow.units;
}

/** Counts what a buyer ordered and the market did not have as the month's use, so that the workshops make it. */
export function recordUnfilledOrder(market: Market, goodId: number, units: number): void {
  const use = market.clothUse?.[goodId];
  if (use && units > 0) use.month += units;
}

/** Closes the month of a good's use and returns the months kept; undefined in a market's first pricing. */
function closeUseMonth(market: Market, goodId: number): readonly number[] | undefined {
  market.clothUse ??= {};
  const use = market.clothUse[goodId];
  if (!use) {
    market.clothUse[goodId] = { month: 0, past: [] };
    return undefined;
  }
  use.past = [...use.past, use.month].slice(-CLOTH_USE_MONTHS);
  use.month = 0;
  return use.past;
}

const mean = (months: readonly number[]): number => months.reduce((sum, units) => sum + units, 0) / months.length;

/**
 * Closes the month of a cloth's use and returns the mean of the last twelve, for the monthly pricing; undefined for a
 * good that is no cloth and in a market's first pricing, before a month of use is known.
 */
export function takeMeanClothUse(market: Market, good: { i: number; name: string }): number | undefined {
  if (!SPUN_CLOTH_GOODS.has(good.name)) return undefined;
  const past = closeUseMonth(market, good.i);
  return past && mean(past);
}

/** Closes the month of the use-bounded goods that are no cloth: their use bounds their making, not their price. */
export function closeStockLimitedUse(market: Market, goods: readonly { i: number; name: string }[]): void {
  for (const good of goods)
    if (isUseBounded(good.name) && !SPUN_CLOTH_GOODS.has(good.name)) closeUseMonth(market, good.i);
}

/** The mean of a good's use over the last twelve months counted; 0 before a month of it is known. */
export function getMeanMonthlyUse(market: Pick<Market, "clothUse">, goodId: number): number {
  const past = market.clothUse?.[goodId]?.past;
  return past?.length ? mean(past) : 0;
}

/** A good's use in the last month counted; undefined before a month of it is known. */
export const getLastMonthUse = (market: Pick<Market, "clothUse">, goodId: number): number | undefined =>
  market.clothUse?.[goodId]?.past.at(-1);

/**
 * Lots a month a market needs of a crop gathered once a year: its mean use, or its recorded demand where that is more,
 * since a market that has none to sell uses none. Undefined for other goods.
 */
export function getHarvestYearNeed(
  market: Pick<Market, "clothUse" | "rawGoodDemand">,
  good: { i: number; name: string }
): number | undefined {
  if (!HARVEST_YEAR_GOODS.has(good.name)) return undefined;
  return Math.max(getMeanMonthlyUse(market, good.i), market.rawGoodDemand?.[good.i] ?? 0);
}

/** A stock of a yearly crop as the months of a harvest year share it, to weigh against a month's need in its price. */
export const getHarvestYearMonthlyStock = (stock: number): number => Math.max(0, stock) / HARVEST_YEAR_MONTHS;

/** Lots of a yearly crop a market still buys in: a year of its need less its stock. Undefined for other goods. */
export function getHarvestYearRoom(
  market: Pick<Market, "clothUse" | "goods" | "rawGoodDemand">,
  good: { i: number; name: string }
): number | undefined {
  const need = getHarvestYearNeed(market, good);
  if (need === undefined) return undefined;
  return Math.max(0, need * HARVEST_YEAR_MONTHS - Math.max(0, market.goods[good.i]?.stock ?? 0));
}

/** Units a month a market uses of a good with a stock limit, its least use at the least. */
const getLimitedUse = (limit: StockLimit, past: readonly number[]): number =>
  Math.max(
    limit.leastUse,
    limit.onceAYear ? past.reduce((sum, units) => sum + units, 0) / CLOTH_USE_MONTHS : mean(past)
  );

/**
 * A month's share of what a market uses of a good the works take once a year (Timber), to weigh in its price against the
 * same share of its stock (getHarvestYearMonthlyStock()): a year's beams weighed against a month's use sank to half their
 * value as they were laid in, and the sawyers stopped (docs/analytics/timber-sawyers-20270101.md). Undefined for other
 * goods and before a month of use is known.
 */
export function getYearlyWorksUse(
  market: Pick<Market, "clothUse">,
  good: { i: number; name: string }
): number | undefined {
  const limit = STOCK_LIMITED_GOODS.get(good.name);
  const past = market.clothUse?.[good.i]?.past;
  return limit?.onceAYear && past?.length ? getLimitedUse(limit, past) : undefined;
}

/**
 * Units of a good a market still has room for: the good's months of its mean use, less its stock and the maker's
 * own shelf. Infinity for other goods and before a month of use is known.
 */
export function getStockRoom(
  market: Pick<Market, "clothUse" | "goods">,
  good: { i: number; name: string },
  localInventory: number
): number {
  const limit = STOCK_LIMITED_GOODS.get(good.name);
  const past = limit && market.clothUse?.[good.i]?.past;
  if (!limit || !past?.length) return Number.POSITIVE_INFINITY;
  const stock = Math.max(0, market.goods[good.i]?.stock ?? 0) + Math.max(0, localInventory);
  return Math.max(0, getLimitedUse(limit, past) * limit.months - stock);
}
