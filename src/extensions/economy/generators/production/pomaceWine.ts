import {
  getGoods,
  getOrCreateCumulativeGoodsSales,
  getOrCreateMarketGoodProductionTotals
} from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import {
  getMarketPeople,
  POMACE_WINE_ANNUAL_LOTS_PER_PERSON,
  recordFoodMarketIntake,
  recordFoodProcessingConsumption
} from "../foodProcessingLedger";
import { isGoodEnabled } from "../goods-generator";
import { recordGoodFlow } from "../goodsBalanceLedger";
import type { Market } from "../marketTypes";
import { postStock, setStock } from "../stockMoves";

/** Converts accumulated wine-press residue into Pomace Wine at the local market. */
export function settlePomaceWineMarketProcessing(market: Market): number {
  const pomace = getGoods().find(good => good.name === "Pomace");
  const barrels = getGoods().find(good => good.name === "Barrels");
  const pomaceWine = getGoods().find(good => good.name === "Pomace Wine");
  if (!pomace || !barrels || !pomaceWine || !isGoodEnabled(pomaceWine)) return 0;

  const recipe = pomaceWine.recipes?.find(candidate => candidate[pomace.i] && candidate[barrels.i]);
  if (!recipe) return 0;
  const pomacePerCask = recipe[pomace.i];
  const barrelsPerCask = recipe[barrels.i];
  const pomaceStock = market.goods[pomace.i]?.stock ?? 0;
  const barrelStock = market.goods[barrels.i]?.stock ?? 0;
  const currentWineStock = Math.max(0, market.goods[pomaceWine.i]?.stock ?? 0);
  // Cap Pomace Wine stock at 3 months of the market's household piquette demand (scaling with population)
  // so wine-pressing residue does not pile up indefinitely when demand is low.
  const marketPeople = market.rawGoodDemand !== undefined ? getMarketPeople(market) : 0;
  const stockHeadroom =
    marketPeople > 0
      ? Math.max(0, Math.max(2, (marketPeople * POMACE_WINE_ANNUAL_LOTS_PER_PERSON) / 12) * 3 - currentWineStock)
      : Infinity;
  const casks = rn(Math.min(pomaceStock / pomacePerCask, barrelStock / barrelsPerCask, stockHeadroom), 2);
  if (casks <= 0) return 0;

  setStock(
    market.goods[pomace.i],
    pomace.i,
    rn(Math.max(0, pomaceStock - casks * pomacePerCask), 2),
    "production.pomaceWine"
  );
  setStock(
    market.goods[barrels.i],
    barrels.i,
    rn(Math.max(0, barrelStock - casks * barrelsPerCask), 2),
    "production.pomaceWine"
  );
  const output = market.goods[pomaceWine.i] ?? { stock: 0, price: pomaceWine.value };
  market.goods[pomaceWine.i] = output;
  postStock(output, pomaceWine.i, casks, "production.pomaceWine", 2);

  for (const [good, units] of [
    [pomace, casks * pomacePerCask],
    [barrels, casks * barrelsPerCask]
  ] as const) {
    recordGoodFlow({
      direction: "sink",
      category: "recipeInput",
      goodId: good.i,
      units,
      marketId: market.i,
      relatedGoodId: pomaceWine.i
    });
    recordFoodProcessingConsumption(market, good.name, units);
  }
  recordGoodFlow({
    direction: "source",
    category: "burgCraft",
    goodId: pomaceWine.i,
    units: casks,
    marketId: market.i
  });
  recordFoodMarketIntake(market, pomaceWine.name, casks);

  const marketIntake = getOrCreateCumulativeGoodsSales();
  if (marketIntake) marketIntake[pomaceWine.i] = rn((marketIntake[pomaceWine.i] ?? 0) + casks, 2);
  const marketProduction = getOrCreateMarketGoodProductionTotals();
  if (marketProduction) {
    const key = `${market.i}:${pomaceWine.i}`;
    marketProduction[key] = rn((marketProduction[key] ?? 0) + casks, 2);
  }
  return casks;
}
