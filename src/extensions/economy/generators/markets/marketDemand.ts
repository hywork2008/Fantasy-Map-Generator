import { getGoods, getMarkets, getWorldContext } from "@/extensions/economy/economyContext";
import { getEconomyCalibrationState } from "@/extensions/economy/state/economyCalibrationStore";
import { consumerCoverageForCategory, recipesForIndustrialDemand } from "../craftDemandCalibration";
import { getMarketPriceLevel } from "../currencySufficiency";
import {
  DEMAND_PRIORITY,
  DEMAND_TARGET_FACTORS,
  type DemandCategory,
  type Good,
  Goods,
  isGoodEnabled
} from "../goods-generator";
import { getFodderSeasonDemandLots } from "../livestockFeed";
import { luxuryStockTarget } from "../luxuryDemand";
import { isLuxuryDemandGood } from "../luxuryTiers";
import { applyPriceElasticity } from "../priceElasticity";
import { cheapestContainerChoiceCosts, isDrinkContainer, isReturnableDrink } from "../returnableContainers";
import { getMarketTextileDemandProfile, getTextileMarketOrders, type TextileMarketOrders } from "../textileDemand";
import { isTownSoapDemandGood } from "../townSoap";
import type { GlobalTradeContext } from "./globalTradeTypes";
import type { MarketLookup } from "./marketNetwork";

/** A cask, pot or bottle a drink goes out in (returnableContainers.ts). */
export function isDrinkContainerId(goodId: number): boolean {
  return isDrinkContainer(Goods.get(goodId)?.name ?? "");
}

/** Real townspeople of the market's burgs. */
export function getTownPeople(marketId: number): number {
  const world = getWorldContext();
  const rate = Math.max(1, world.populationRate ?? 1);
  const urbanization = Math.max(1, world.urbanization ?? 1);
  let people = 0;
  for (const burg of world.pack.burgs)
    if (burg.i && !burg.removed && burg.market === marketId) people += (burg.population ?? 0) * rate * urbanization;
  return people;
}

export function getStrategicFinishedGoodDemand(ctx: GlobalTradeContext, marketId: number, goodId: number): number {
  return ctx.strategicDemandByMarket.get(marketId)?.get(goodId) || 0;
}

export function calculateMarketTradeDemand(
  network: MarketLookup,
  good: Good,
  marketId: number,
  population: number,
  textilePopulation: number,
  consumerDemandFactor: number,
  industrialDemandFactor: number,
  ctx: GlobalTradeContext
): number {
  const market = network.get(marketId);
  const laggedPrice = market?.goods[good.i]?.price;
  // The wool the families' wheels went without last month, as the market's own buying from its farms
  // counts it: without it a market with no sheep and no stock showed no wool demand to the trade
  // (docs/plan/sheep-target-setting.md §8).
  const homeWoolShort = good.name === "Wool" ? Math.max(0, market?.ruralTextileProduction?.woolShortLots ?? 0) : 0;
  return (
    homeWoolShort +
    calculateGoodDemand(
      network,
      good,
      population,
      textilePopulation,
      consumerDemandFactor,
      industrialDemandFactor,
      laggedPrice,
      marketId,
      ctx.textileOrdersByMarket?.get(marketId)
    ) +
    getStrategicFinishedGoodDemand(ctx, marketId, good.i) +
    getLuxuryBudgetDemand(network, ctx, marketId, good)
  );
}

/**
 * Units of a luxury the market keeps for its towns: each tier's budget, split by the good's share
 * of the tier's coverage, at the market price, for LUXURY_STOCK_CYCLES cycles
 * (docs/plan/luxury-value-demand.md §3.5). Budget over price already falls as the price rises, so
 * no further elasticity is applied.
 */
export function getLuxuryBudgetDemand(
  network: MarketLookup,
  ctx: GlobalTradeContext,
  marketId: number,
  good: Good
): number {
  if (!ctx.luxuryBudgets || !isLuxuryDemandGood(good)) return 0;
  const price = network.get(marketId)?.goods[good.i]?.price || good.value;
  return luxuryStockTarget(ctx.luxuryBudgets.get(marketId), good, price);
}

export function collectConsumerDemand(goods: Good[], excludeLuxury = false): number[] {
  const applyCalibration = getEconomyCalibrationState().applyCalibration;
  const categories = excludeLuxury ? DEMAND_PRIORITY.filter(category => category !== "luxury") : DEMAND_PRIORITY;
  // The towns' soap is asked for by each market's own need (addTownSoapDemand), not per head.
  const coverageOf = (good: Good, category: DemandCategory) =>
    isTownSoapDemandGood(good) ? 0 : consumerCoverageForCategory(good, category, applyCalibration);
  const totalCoverageByCategory = Object.fromEntries(
    categories.map(category => [category, goods.reduce((sum, g) => sum + coverageOf(g, category), 0) || 1])
  ) as Record<DemandCategory, number>;

  const demandFactor: number[] = [];
  for (const good of goods) {
    demandFactor[good.i] = categories.reduce((sum, category) => {
      const share = coverageOf(good, category) / (totalCoverageByCategory[category] || 1);
      return sum + share * DEMAND_TARGET_FACTORS[category];
    }, 0);
  }
  return demandFactor;
}

export function collectIndustrialDemand(goods: Good[], consumerDemandFactors: number[]): number[] {
  // Per-capita demand for ingredients driven by consumer demand for their manufactured outputs.
  const applyCalibration = getEconomyCalibrationState().applyCalibration;
  // A recipe with an ingredient not yet known to the world is never the typical one: production
  // skips it, and costing the unknown ingredient at nothing made Glass's soda-ash recipe "sand alone"
  // and Soap's caustic-soda recipe "tallow alone", so no Potash was asked for them
  // (docs/plan/barilla-soap.md §3.4).
  const recipeCost = (recipe: Record<string, number>): number => {
    let cost = 0;
    for (const [ingredientIdStr, amount] of Object.entries(recipe)) {
      const ingredient = Goods.get(+ingredientIdStr);
      if (!ingredient) continue;
      if (!isGoodEnabled(ingredient)) return Number.POSITIVE_INFINITY;
      cost += amount * ingredient.value;
    }
    return cost;
  };
  const demandFactor: number[] = [];
  for (const good of goods) {
    if (!good.recipes?.length) continue;
    const outputDemand = consumerDemandFactors[good.i] || 0;
    const recipes = recipesForIndustrialDemand(good, applyCalibration, recipeCost);
    for (const recipe of recipes) {
      for (const [ingredientIdStr, amount] of Object.entries(recipe)) {
        const ingredientId = +ingredientIdStr;
        const ingredient = Goods.get(ingredientId);
        if (!ingredient || !isGoodEnabled(ingredient)) continue;
        demandFactor[ingredientId] = (demandFactor[ingredientId] || 0) + amount * outputDemand;
      }
    }
  }
  return demandFactor;
}

/** Each good's recipes' ingredients at their values, one by one and averaged (a drink's containers as one choice). */
export function calculateAverageBaseCostByGood(goods: Good[]): { average: number[]; byRecipe: number[][] } {
  const avgBaseCostByGood = new Array(goods.length);
  const byRecipe: number[][] = [];
  for (const good of goods) {
    if (!good.recipes?.length) continue;
    const entries = good.recipes.map(recipe =>
      Object.entries(recipe).flatMap(([ingIdStr, amount]) => {
        const ing = Goods.get(+ingIdStr);
        return ing && isGoodEnabled(ing) ? [{ goodId: ing.i, amount }] : [];
      })
    );
    const costs = entries.map(recipe =>
      recipe.reduce((total, entry) => total + entry.amount * (Goods.get(entry.goodId)?.value ?? 0), 0)
    );
    // A drink's casks, pots and bottles are one choice, at the cheapest container.
    const choices = isReturnableDrink(good.name)
      ? cheapestContainerChoiceCosts(entries, costs, isDrinkContainerId)
      : costs;
    avgBaseCostByGood[good.i] = choices.reduce((total, cost) => total + cost, 0) / choices.length;
    byRecipe[good.i] = costs;
  }
  return { average: avgBaseCostByGood, byRecipe };
}

export function calculatePopulationByMarket(): number[] {
  const populationByMarket: number[] = [];
  for (const burg of getWorldContext().pack.burgs) {
    if (!burg.i || burg.removed || !burg.market || !burg.population) continue;
    if (!populationByMarket[burg.market]) populationByMarket[burg.market] = 0;
    populationByMarket[burg.market] += burg.population;
  }
  return populationByMarket;
}

/** Actual residents in thousand-person wardrobe lots, including every rural market cell. */
export function calculateTextilePopulationByMarket(): number[] {
  const populationByMarket: number[] = [];
  for (const market of getMarkets())
    populationByMarket[market.i] = getMarketTextileDemandProfile(market.i).populationLots;
  return populationByMarket;
}

/**
 * Ordinary consumer categories retain the established urban population-point scale. Clothing is
 * the exception: its four-year replacement demand is calculated from real urban and rural people
 * in textileDemand.ts, then normalized back to thousand-person market lots.
 */
export function calculateGoodDemand(
  network: MarketLookup,
  good: Good,
  urbanPopulation: number,
  textilePopulation: number,
  consumerDemand: number,
  industrialDemand: number,
  laggedPrice?: number,
  marketId?: number,
  textileOrders?: TextileMarketOrders
): number {
  const market = marketId === undefined ? undefined : network.get(marketId);
  if (good.name === "Fodder" && market) {
    // Migration removes only legacy defaults; retained custom demand still consumes market stock.
    const customDemand = applyPriceElasticity(urbanPopulation * (consumerDemand + industrialDemand), good, laggedPrice);
    const price = laggedPrice && laggedPrice > 0 ? laggedPrice : good.value * getMarketPriceLevel(market);
    return getFodderSeasonDemandLots(market, price) + customDemand;
  }
  const orders = market ? (textileOrders ?? getTextileMarketOrders(market)) : undefined;
  if (good.name === "Wool Blankets") return orders?.blankets ?? 0;
  const ruralInputDemand = orders?.inputs[good.i] ?? 0;
  const calibrated = getEconomyCalibrationState().applyCalibration;
  const clothingCoverage = consumerCoverageForCategory(good, "clothing", calibrated);
  const totalClothingCoverage =
    clothingCoverage > 0
      ? getGoods().reduce((sum, candidate) => sum + consumerCoverageForCategory(candidate, "clothing", calibrated), 0)
      : 0;
  const clothingFactor =
    totalClothingCoverage > 0 ? (DEMAND_TARGET_FACTORS.clothing * clothingCoverage) / totalClothingCoverage : 0;
  const nonClothingConsumerDemand = Math.max(0, consumerDemand - clothingFactor);
  const clothingDemand =
    market && totalClothingCoverage > 0
      ? ((orders?.wardrobes ?? 0) * clothingCoverage) / totalClothingCoverage
      : textilePopulation * clothingFactor;
  const baseDemand = urbanPopulation * (nonClothingConsumerDemand + industrialDemand) + clothingDemand;
  // 1-period lag: this cycle's demand uses last cycle's price (Stewardship-style).
  // docs/plan/economy-coupling-audit.md L1.
  if (market && clothingCoverage > 0) {
    return (
      ruralInputDemand +
      clothingDemand +
      applyPriceElasticity(urbanPopulation * (nonClothingConsumerDemand + industrialDemand), good, laggedPrice)
    );
  }
  // These orders already respond to actual input prices and wallet limits; do not apply elasticity twice.
  return ruralInputDemand + applyPriceElasticity(baseDemand, good, laggedPrice);
}
