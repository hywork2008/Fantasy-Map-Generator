/**
 * What each market really uses of its cloths, for their price (docs/analytics/demand-vs-use-europe-20261226.md §3.1 A3).
 * The per-head factors asked the cloth of the clothes a town would wear if its tailors made them all, three to six
 * times what the tailors, the funerals and the lords took, so the price stayed up over a growing stock. The mean of
 * the last twelve months rather than the last month's use: a market out of cloth uses none, and a price that followed
 * one empty month would keep the weavers from making more.
 */
import { CALIBRATED_RESERVE_MONTHS, SPUN_CLOTH_GOODS } from "./craftDemandCalibration";
import type { GoodFlowRecord } from "./goodFlowTypes";
import type { Market } from "./marketTypes";

const CLOTH_USE_MONTHS = 12;

/** Sinks that are not a use of the cloth in this market. */
const NOT_USED_HERE: ReadonlySet<string> = new Set([
  "exportDeparture",
  "navyExport",
  "stapleExport",
  "spoilage",
  "theft"
]);

/**
 * Whether a flow is some cloth used from the market's stock. Not what a town's workshops use off their own shelf: the
 * price weighs the use against the market's stock, and that cloth is in neither.
 */
export function isClothUse(goodName: string, flow: GoodFlowRecord): boolean {
  return (
    SPUN_CLOTH_GOODS.has(goodName) && flow.direction === "sink" && !flow.offMarket && !NOT_USED_HERE.has(flow.category)
  );
}

/** Adds a use to the month's. The market's first pricing opens the count, so that every month in it is whole. */
export function recordClothUse(market: Market, flow: GoodFlowRecord): void {
  const use = market.clothUse?.[flow.goodId];
  if (use) use.month += flow.units;
}

/**
 * Closes the month of a cloth's use and returns the mean of the last twelve, for the monthly pricing; undefined for a
 * good that is no cloth and in a market's first pricing, before a month of use is known.
 */
export function takeMeanClothUse(market: Market, good: { i: number; name: string }): number | undefined {
  if (!SPUN_CLOTH_GOODS.has(good.name)) return undefined;
  market.clothUse ??= {};
  const use = market.clothUse[good.i];
  if (!use) {
    market.clothUse[good.i] = { month: 0, past: [] };
    return undefined;
  }
  use.past = [...use.past, use.month].slice(-CLOTH_USE_MONTHS);
  use.month = 0;
  return use.past.reduce((sum, units) => sum + units, 0) / use.past.length;
}

/**
 * Cloths whose town weavers stop at the market's use. Linen's floor is the cloth of all the linen the towns wear, many
 * times what is bought, so the reserve counted in months of that floor never stopped them
 * (docs/analytics/linen-value-1300-20261228.md §7).
 */
const WOVEN_TO_USE: ReadonlySet<string> = new Set(["Linen"]);

/** Units a month a market is taken to use at the least, so that weaving can start again where the shelves were bare. */
const MIN_MONTHLY_CLOTH_USE = 1;

/**
 * Units of a cloth a town may still weave for sale: CALIBRATED_RESERVE_MONTHS of the market's mean use, less its stock
 * and the town's own shelf. Infinity for other goods and before a month of use is known.
 */
export function getClothSaleHeadroom(
  market: Pick<Market, "clothUse" | "goods">,
  good: { i: number; name: string },
  localInventory: number
): number {
  const past = WOVEN_TO_USE.has(good.name) ? market.clothUse?.[good.i]?.past : undefined;
  if (!past?.length) return Number.POSITIVE_INFINITY;
  const monthlyUse = Math.max(MIN_MONTHLY_CLOTH_USE, past.reduce((sum, units) => sum + units, 0) / past.length);
  const stock = Math.max(0, market.goods[good.i]?.stock ?? 0) + Math.max(0, localInventory);
  return Math.max(0, monthlyUse * CALIBRATED_RESERVE_MONTHS - stock);
}
