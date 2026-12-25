import type { Good } from "../goods-generator";
import type { Market } from "../marketTypes";
import type { MarketTradeRouteCache } from "./tradeRouteCache";

/** Finds the listed markets by id. */
export interface MarketLookup {
  /** The markets as last indexed, by id; `get()` also finds one listed since. */
  readonly marketById: readonly Market[];
  get(marketId: number | undefined): Market | undefined;
}

/** What the parts of the market module need of it: the markets and the routes between them. */
export interface MarketNetwork extends MarketLookup {
  readonly tradeRoutes: MarketTradeRouteCache;
  collectLandedCostFloors(
    goods: Good[],
    works?: ReadonlyMap<number, ReadonlySet<string>>
  ): Map<number, Map<number, number>>;
}
