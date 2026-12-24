import { getMarketSettings } from "@/simulation/marketSettings";
import { DEFAULT_PEOPLE_PER_POPULATION_POINT } from "./craftScale";
import { GROSS_FOOD_NEED } from "./foodConstants";
import { getStapleFoodGood } from "./foodProduction";
import type { Market } from "./marketTypes";

/**
 * Craft wage as a multiple of a worker's own food bill (docs/plan/craft-wage-subsistence-scale.md).
 * The former default of the `wageSubsistenceMultiple` setting (now 5, the 1300 real wage:
 * docs/plan/wage-multiple-1300.md). Kept as the reference multiple for quantities that are
 * physical and must not follow the setting (`getReferenceSubsistenceWage`).
 */
export const WAGE_SUBSISTENCE_MULTIPLE = 1.5;

const MONTHS_PER_YEAR = 12;

/** The wage's multiple of the worker's own staple food bill, from Simulation settings. */
export function getWageSubsistenceMultiple(): number {
  return getMarketSettings().wageSubsistenceMultiple;
}

/** The staple's price at the market, or its base value without one. */
export function getLocalStaplePrice(market: Pick<Market, "goods"> | undefined): number {
  const staple = getStapleFoodGood();
  const basePrice = staple?.value ?? 1;
  const localPrice = staple && market ? market.goods?.[staple.i]?.price : undefined;
  return typeof localPrice === "number" && localPrice > 0 ? localPrice : basePrice;
}

function wageAt(multiple: number, market: Pick<Market, "goods"> | undefined): number {
  return (
    (multiple * GROSS_FOOD_NEED * DEFAULT_PEOPLE_PER_POPULATION_POINT * getLocalStaplePrice(market)) / MONTHS_PER_YEAR
  );
}

/**
 * Coins per labor point per month at the local grain retail price. A labor point is 1,000
 * person-months whatever the map's populationRate (`laborPointsForLots`), so this is a real-head
 * wage on the goods' price scale — the money scale K is deliberately not applied.
 */
export function getSubsistenceWage(market: Pick<Market, "goods"> | undefined): number {
  return wageAt(getWageSubsistenceMultiple(), market);
}

/**
 * The wage at the reference multiple, whatever the setting: for headcounts derived from output
 * value (a mine's crew), which are physical and must not shrink when wages rise.
 */
export function getReferenceSubsistenceWage(market: Pick<Market, "goods"> | undefined): number {
  return wageAt(WAGE_SUBSISTENCE_MULTIPLE, market);
}
