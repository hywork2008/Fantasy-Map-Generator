import { getEconomyCalibrationState } from "@/extensions/economy/state/economyCalibrationStore";
import { minmax, rn } from "@/extensions/hostUtils";
import { getEconomyRegionProfile } from "@/simulation/economyRegion";
import { ECONOMY_REGION_DATA } from "@/simulation/economyRegionData";
import { getMarketSettings } from "@/simulation/marketSettings";
import { goodInRole } from "@/simulation/regionGoodRoles";
import { getBurgMarketLedger } from "./burgMarketLedgers";
import { isHarvestYearGood } from "./clothUse";
import { getGoodDemandCalibration } from "./craftDemandCalibration";
import { getMintPriceFloor } from "./currencySufficiency";
import { GOODS_DATA, Goods } from "./goods-generator";
import type { Good } from "./goodsGeneratorTypes";
import { isTownSoapDemandGood } from "./townSoap";

export const MARKET_MARGIN = 0.1;

/**
 * Minimum raw-material share of base value (`avgBaseCost / good.value`) for narrow-margin crafts
 * (e.g. Leather Goods 0.80, Tallow Candles 0.83) whose equilibrium markup is thinner than the
 * market's round-trip spread plus sales toll (docs/plan/economy/goods-balance-and-byproduct-audit.md §5 Phase 2).
 */
export const NARROW_MARGIN_MATERIAL_SHARE = 0.65;
/** Multiplier over the round-trip market spread to cover local craft sales tolls (~5–10%). */
export const NARROW_MARGIN_TOLL_BUFFER = 1.1;
/** Share of `demandMarkup` added above the round-trip break-even floor while stock is below demand. */
export const NARROW_MARGIN_MARKUP_SHARE = 0.25;

export function getWarPriceModifier(burgId: number | undefined, goodId: number | undefined): number {
  if (!burgId || goodId === undefined || goodId === null) {
    return 1;
  }
  const ledger = getBurgMarketLedger(burgId);
  if (!ledger) {
    return 1;
  }

  const good = Goods.get(goodId);
  if (!good) {
    return 1;
  }

  const intensity = ledger.warIntensity || 0;
  if (intensity === 0) {
    return 1;
  }

  const durationTicks = ledger.warDurationTicks || 0;
  const durationFactor = Math.min(1.0, durationTicks / 10);

  let warType = good.warEconomyType;
  if (!warType) {
    const defaultGood = GOODS_DATA.find((g: { name: string; warEconomyType?: string }) => g.name === good.name);
    warType = defaultGood?.warEconomyType;
  }

  if (!warType) {
    return 1;
  }

  let baseMultiplier = 0;
  switch (warType) {
    case "military":
      baseMultiplier = 1.5;
      break;
    case "essential":
      baseMultiplier = 1.2;
      break;
    case "strategic":
      baseMultiplier = 0.8;
      break;
    case "luxury": {
      const dropFactor = 0.3;
      const luxuryMod = Math.max(0.1, 1 - dropFactor * intensity);
      return luxuryMod; // food stress does not apply to luxuries
    }
    default:
      return 1;
  }

  const warMod = 1 + baseMultiplier * intensity * (1 + durationFactor);
  return warMod;
}

/**
 * Decimals of a customer's price, those of a low-value good's market price (roundMarketPrice). In cents, a 0.01 wain
 * of Clay below half its value cost nothing and could be neither bought nor sold (docs/plan/bulk-building-materials-1300.md
 * §9, Decision 10A). What is paid for a deal is still rounded to cents.
 */
export const CUSTOMER_PRICE_DIGITS = 4;

export function customerBuyPrice(midPrice: number, burgId?: number, goodId?: number): number {
  const warMod = getWarPriceModifier(burgId, goodId);
  return rn(midPrice * warMod * (1 + MARKET_MARGIN), CUSTOMER_PRICE_DIGITS);
}

/**
 * Salt is priced once a month from its need and stock (saltFinance.ts `priceSalt`, which smooths from
 * the last price). Trade and purchase pressure must not move it, or one large deal carried a
 * collapsed price into the following months (docs/plan/salt-supply-calibration.md §3.12). Fresh
 * Meat is sold the month it is killed and never stands in stock (slaughter.ts), so an empty shelf
 * is not a shortage; it is priced at sale (docs/plan/livestock-meat-sales.md §4.4). The staple food is
 * priced monthly by the food ledger from its stock against the need to the next harvest; grain trade
 * pushed it to 3x or 0.25x of its value between settlements, and the quarter's farmgate price read
 * that pushed price (docs/plan/staple-price-harvest-coverage.md §3.4).
 */
export function hasSettledPrice(good: Pick<Good, "name"> & { tags?: readonly string[] }): boolean {
  // Flour follows the market's grain price each month (foodLedgerConsumption.ts settleFlourPrice).
  return (
    good.name === "Salt" || good.name === "Meat" || good.name === "Flour" || good.tags?.includes("stapleFood") === true
  );
}

/**
 * Food processing goods with a monthly household demand of their own (foodProcessingLedger.ts):
 * their price is set each cycle from that demand against stock, and a sale or purchase does not
 * push it. A tun of ale sold took 1% of its value off the price, so a brewing town's own beer fell
 * to the floor, below its barley (docs/plan/urban-craft-staffing.md §10.6).
 */
const HOUSEHOLD_DEMAND_PRICED_GOODS: ReadonlySet<string> = new Set([
  "Beer",
  "Sake",
  "Cider",
  "Perry",
  "Mead",
  "Wine",
  "Cheese",
  "Raisins",
  // Priced from the casks its drinks wear out (getMonthlyHouseholdContainerDemand): at 1% of the value a cask, the
  // thousands a market's coopers sell in a month held them at the floor whatever the demand.
  "Barrels",
  // Priced from what the towns and the farms wear out (ironwareTradeDemand.ts): the smiths' sales pushed it down and the
  // households' purchases never up, to the floor in Japan, where the smiths then made a seventh less
  // (docs/analytics/tools-supply-20270102.md).
  "Tools",
  // The same: a month the smiths made more or fewer moved it by half (docs/analytics/price-jumps-20270102.md §2).
  "Nails"
]);

export function isPricedByHouseholdDemand(good: Pick<Good, "name">): boolean {
  // The towns' soap, while their soap need is on (docs/plan/town-soap.md §3.3).
  return (
    HOUSEHOLD_DEMAND_PRICED_GOODS.has(good.name) ||
    isTownSoapDemandGood(good) ||
    isPricedByTownTargets(good) ||
    isPricedByStock(good) ||
    isGardenFibre(good) ||
    // At 1% of the value a bag, the 78 bags of Indigo a market's painters drew in a month held it at 2.7 times its value
    // on a year's stock (docs/analytics/indigo-price-20270101.md).
    isHarvestYearGood(good) ||
    isTownMasonryDemandGood(good)
  );
}

/**
 * A good the region prices by its stock alone (`pricedByStock`). Elsewhere each unit sold lifts it by 1% of its value
 * and the monthly pricing takes back two fifths, so the price follows the size of the market
 * (docs/plan/iron-supply.md §26.12, option W2; docs/plan/iron-production-japan.md §4, tools-iron-japan.md §4).
 */
export function isPricedByStock(good: Pick<Good, "name">): boolean {
  return ECONOMY_REGION_DATA[getEconomyRegionProfile()].pricedByStock?.includes(good.name) ?? false;
}

/**
 * The flax (in Japan the ramie) the farm families sell from their gardens as far as the towns' weavers want it
 * (gardenFlax.ts): priced each month from that want against the months of it the market keeps. At 1% of the value a
 * bundle, the thousands the weavers buy in a month held it at the ceiling over a full stock
 * (docs/analytics/town-linen-20261230.md).
 */
export function isGardenFibre(good: Pick<Good, "name">): boolean {
  return good.name === goodInRole("Flax");
}

const TOWN_MASONRY_GOODS: ReadonlySet<string> = new Set(["Brick", "Clay", "Stone"]);

/**
 * Months of the towns' need the quarries keep cut in the market. A town draws at most 0.3 of the stock a month
 * (constructionEmployment.ts MATERIAL_STOCK_SHARE), so a lone town needs over three to get its month.
 */
export const QUARRY_STOCK_MONTHS = 4;

/**
 * Brick and Stone, while they are made and cut to what the towns' builders lay (townBrickFloor.ts, quarryOperations.ts),
 * and the Clay dug for the brick (clayPits.ts): priced each month from that need against the stock. At 1% of the value a wain, forty wains of Brick sold took every
 * market's price below the brickmakers' cost, whether it needed thirty a month or three hundred, and the Clay bought for
 * them held its price at the ceiling over a full stock (docs/plan/bulk-building-materials-1300.md §9, Decisions 11A and 12A).
 */
function isTownMasonryDemandGood(good: Pick<Good, "name">): boolean {
  return TOWN_MASONRY_GOODS.has(good.name) && getEconomyCalibrationState().applyCalibration;
}

/** Goods slaughter and the hunt give with the carcass, with no recipe and no cell distribution. */
export const SLAUGHTER_BYPRODUCTS: ReadonlySet<string> = new Set(["Leather", "Tallow", "Rennet"]);

/** Beeswax comes with the honey harvest, with no recipe and no cell distribution (docs/plan/wax-pricing.md). */
export const HARVEST_BYPRODUCTS: ReadonlySet<string> = new Set(["Beeswax"]);

/**
 * By-products priced each month from their stock against the towns' targets: the slaughter
 * by-products, and beeswax with `beeswaxPricing` stockAndDemand. Assumes `byproductPricing` is on.
 */
export function isStockPricedByproduct(good: Pick<Good, "name">): boolean {
  if (SLAUGHTER_BYPRODUCTS.has(good.name)) return true;
  return HARVEST_BYPRODUCTS.has(good.name) && getMarketSettings().beeswaxPricing === "stockAndDemand";
}

/**
 * With `byproductPricing` on, the slaughter by-products and the goods the towns buy to a target
 * are priced each month from their stock against the towns' targets, and a sale or purchase does
 * not push them: at 1% of the value a unit, the hides a market's shoemakers buy in a month put
 * Leather back at the ceiling whatever its stock (docs/plan/byproduct-prices.md §7).
 */
export function isPricedByTownTargets(good: Pick<Good, "name">): boolean {
  if (getMarketSettings().byproductPricing !== "stockAndDemand") return false;
  return isStockPricedByproduct(good) || Boolean(getGoodDemandCalibration(good.name)?.householdPurchase);
}

export const PRICE_FLOOR_FACTOR = 0.25;
export const PRICE_CEILING_FACTOR = 3.0;
/** Lots added to both demand and stock, so an empty market is dear rather than infinitely so. */
export const LAPLACE_PRICE_SMOOTHING = 5;

/** Lowest price a good falls to: a quarter of its value, or the mint price for minted metal. */
export function getPriceFloor(good: Pick<Good, "unit" | "value">, baseValue: number): number {
  const floor = baseValue * PRICE_FLOOR_FACTOR;
  const mintFloor = getMintPriceFloor(good);
  return mintFloor === undefined ? floor : Math.max(floor, mintFloor);
}

/** A raw good's price for its demand against its stock: value times their ratio, floor to ceiling. */
export function getRawGoodTargetPrice(
  good: Pick<Good, "unit" | "value">,
  baseValue: number,
  demand: number,
  stock: number
): number {
  const ratio = (demand + LAPLACE_PRICE_SMOOTHING) / (Math.max(0, stock) + LAPLACE_PRICE_SMOOTHING);
  return minmax(baseValue * ratio, getPriceFloor(good, baseValue), baseValue * PRICE_CEILING_FACTOR);
}
const MARKET_PRESSURE_FACTOR = 0.01;

export function applyMarketPressure(basePrice: number, currentPrice: number | undefined, units: number): number {
  const price = currentPrice ?? basePrice;
  const floor = basePrice * PRICE_FLOOR_FACTOR;
  const ceiling = basePrice * PRICE_CEILING_FACTOR;
  return minmax(floor, price + units * basePrice * MARKET_PRESSURE_FACTOR, ceiling);
}
