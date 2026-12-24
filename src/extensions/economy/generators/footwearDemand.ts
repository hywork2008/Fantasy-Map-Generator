/**
 * Footwear and the other leather goods for the towns and the countryside (docs/plan/leather-uses.md §4).
 * A town's per-head floor of these goods counts its share of its market's farm families as well,
 * by its people among the market's towns.
 */

import {
  getMarkets,
  getSimulationMonth,
  getSimulationYear,
  getWorldContext
} from "@/extensions/economy/economyContext";
import { getMarketSettings } from "@/simulation/marketSettings";
import { getLaterGoodKgPerPerson, goodInRole } from "@/simulation/regionGoodRoles";
import { BOOTS_HIDES_PER_LOT } from "./leatherConstants";
import { getEffectiveCandleKgPerPerson, getEffectiveFootwearPairsPerPerson } from "./livestockBodyPolicy";
import { getMarketRuralPopulation } from "./marketPopulation";
import type { Market } from "./marketTypes";

/** Pairs of shoes in a lot of Boots (goodsUnitFlavor.ts). */
export const BOOTS_PAIRS_PER_LOT = 20;

const FOOTWEAR_GOODS = new Set(["Boots", "Leather Goods"]);

export function isFootwearGood(goodName: string): boolean {
  return FOOTWEAR_GOODS.has(goodName);
}

/** Whether the countryside buys footwear and leather goods (setting `footwearDemand`). */
export function isFootwearForEveryone(): boolean {
  return getMarketSettings().footwearDemand === "everyone";
}

/**
 * Lots a person wears out a year when everyone buys: Boots by `footwearPairsPerPerson`, the leather
 * goods by `leatherGoodsShare` of the shoes' hides (a lot is a hide). Undefined for other goods or
 * when only the towns buy, so the authored rate applies.
 */
export function getFootwearAnnualLotsPerPerson(goodName: string): number | undefined {
  if (!isFootwearGood(goodName) || !isFootwearForEveryone()) return undefined;
  const settings = getMarketSettings();
  const bootLots = getEffectiveFootwearPairsPerPerson() / BOOTS_PAIRS_PER_LOT;
  return goodName === "Boots" ? bootLots : bootLots * BOOTS_HIDES_PER_LOT * settings.leatherGoodsShare;
}

/** Kilograms of candles in a block (goods-generator.ts). */
export const CANDLE_KG_PER_LOT = 100;

/** Whether the countryside burns candles (setting `candleDemand`, docs/plan/candle-demand.md §4.1). */
export function isCandlesForEveryone(): boolean {
  return getMarketSettings().candleDemand === "everyone";
}

/**
 * Whether rural households dip their own tallow candles from slaughter tallow at home instead of
 * buying them through town chandlers (docs/plan/economy/goods-balance-and-byproduct-audit.md §5 Phase 2).
 */
export function isRuralTallowCandlesHomeDip(): boolean {
  return isCandlesForEveryone() && getMarketSettings().ruralTallowCandles === "homeDip";
}

/**
 * Whether a town's per-head floor of the good also counts its share of its market's countryside,
 * paid from the farm families' month in town: footwear and leather goods, and candles (tallow
 * candles only when `ruralTallowCandles` is `townWorkshop`).
 */
export function isCountrysideGood(goodName: string): boolean {
  if (isFootwearGood(goodName)) return isFootwearForEveryone();
  if (goodName === "Tallow Candles") return isCandlesForEveryone() && !isRuralTallowCandlesHomeDip();
  const light =
    goodName === goodInRole("Candles") || (goodName === "Candles" && getLaterGoodKgPerPerson(goodName) !== undefined);
  return light && isCandlesForEveryone();
}

/** Lots a person burns or wears out a year when the countryside buys too; undefined otherwise. */
export function getCountrysideAnnualLotsPerPerson(goodName: string): number | undefined {
  if (goodName === "Tallow Candles") {
    return isCountrysideGood("Tallow Candles") ? getEffectiveCandleKgPerPerson() / CANDLE_KG_PER_LOT : undefined;
  }
  // The wax of the parish lights, town and country alike (docs/plan/church-wax.md).
  if (goodName === goodInRole("Candles")) {
    return isCandlesForEveryone() ? getMarketSettings().waxCandleKgPerPerson / CANDLE_KG_PER_LOT : undefined;
  }
  const laterKg = goodName === "Candles" ? getLaterGoodKgPerPerson(goodName) : undefined;
  if (laterKg !== undefined) return isCandlesForEveryone() ? laterKg / CANDLE_KG_PER_LOT : undefined;
  return getFootwearAnnualLotsPerPerson(goodName);
}

/**
 * Village candle dippers counted in a town: its share of its market's farm people at
 * `ruralChandlersPerThousand`, when the countryside buys tallow candles from town workshops
 * (docs/plan/candle-demand.md §4.2). Zero when farms dip their own tallow candles at home.
 */
export function getRuralChandlerPeople(laborPeople: number, market: Pick<Market, "i"> | undefined): number {
  if (!market || !isCandlesForEveryone() || isRuralTallowCandlesHomeDip()) return 0;
  const ruralPeople = laborPeople * Math.max(0, getMarketBuyerFactor(market) - 1);
  return (ruralPeople / 1000) * getMarketSettings().ruralChandlersPerThousand;
}

/**
 * Village shoemakers counted in a town: its share of its market's farm people
 * (`laborPeople` × (buyer factor − 1)) at `ruralShoemakersPerThousand`, when everyone buys
 * footwear (docs/plan/footwear-capacity.md §5.3). They make the farm families' share of the town's
 * Boots, outside its workforce (docs/plan/labor-per-good.md §8 item 3).
 */
export function getRuralShoemakerPeople(laborPeople: number, market: Pick<Market, "i"> | undefined): number {
  if (!market || !isFootwearForEveryone()) return 0;
  const ruralPeople = laborPeople * Math.max(0, getMarketBuyerFactor(market) - 1);
  return (ruralPeople / 1000) * getMarketSettings().ruralShoemakersPerThousand;
}

let cacheKey = "";
const peopleFactor = new Map<number, number>();

/** Drops the buyer factors: keyed only by the date and the market count, which another world can share. */
export function clearMarketBuyerFactors(): void {
  cacheKey = "";
  peopleFactor.clear();
}

/** The market's towns and countryside over its towns alone (1 with no town people). */
export function getMarketBuyerFactor(market: Pick<Market, "i"> | undefined): number {
  if (!market) return 1;
  const key = `${getSimulationYear()}:${getSimulationMonth()}:${getMarkets().length}`;
  if (key !== cacheKey) {
    cacheKey = key;
    peopleFactor.clear();
  }
  const cached = peopleFactor.get(market.i);
  if (cached !== undefined) return cached;
  const world = getWorldContext();
  const rate = Math.max(1, world.populationRate ?? 1000);
  const urban = (world.pack.burgs ?? []).reduce(
    (sum, burg) => sum + (burg?.i && !burg.removed && burg.market === market.i ? Math.max(0, burg.population ?? 0) : 0),
    0
  );
  const urbanPeople = urban * rate;
  const factor = urbanPeople > 0 ? (urbanPeople + getMarketRuralPopulation(world, market.i)) / urbanPeople : 1;
  peopleFactor.set(market.i, factor);
  return factor;
}
