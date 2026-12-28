/**
 * How much wine the people of the vineyard cells could drink from their own vines (docs/plan/wine-buyers.md), and what
 * the undetailed lords' households spend a month, for their wine: vineyards.mts <map.fmg> <out.json> <months>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods } from "../../../src/extensions/economy/context/trade";
import { GRAPES_LOTS_PER_WINE_LOT, getWineTargets, LITERS_PER_WINE_LOT } from "../../../src/extensions/economy/generators/foodLots";
import { Goods } from "../../../src/extensions/economy/generators/goods-generator";
import { getRuralCellPopulation, getRuralProductionContributions, getSeasonalFoodProductionMultiplier } from "../../../src/extensions/economy/generators/production-utils";
import { getLordPurses } from "../../../src/extensions/economy/generators/rightsOwnership";
import { advanceWorld, createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { getMarketSettings } from "../../../src/simulation/marketSettings";

const [input, output, monthsArg] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
applyConflictAutonomyFromEnv();
await host.prepare();
const lordSpend: number[] = [];
for (let month = 1; month <= Number(monthsArg); month++) {
  await advanceWorld(host, { months: 1 });
  lordSpend.push(Object.values(getLordPurses()).reduce((sum, purse) => sum + purse, 0) * getMarketSettings().lordPurseMonthlySpend);
}
const { pack, populationRate } = getWorldContext();
const grapes = getGoods().find(good => good.name === "Grapes")!;
const biomes = Goods.getBiomesProduction();
const cells = [];
for (const cell of pack.cells.i) {
  let lots = 0;
  for (const row of getRuralProductionContributions(cell, biomes, { excludeLiveAnimals: true }))
    if (row.goodId === grapes.i)
      for (let month = 1; month <= 12; month++) lots += row.amount * getSeasonalFoodProductionMultiplier(grapes, cell, month);
  const people = getRuralCellPopulation(cell) * Math.max(1, populationRate || 1);
  if (lots > 0 && people > 0) cells.push({ people, wine: lots / GRAPES_LOTS_PER_WINE_LOT });
}
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const own = (litres: number) =>
  Math.round(sum(cells.map(cell => Math.min(cell.wine, (cell.people * getWineTargets().adultShare * litres) / LITERS_PER_WINE_LOT))));
const result = {
  input,
  vineyardCells: cells.length,
  vineyardPeople: Math.round(sum(cells.map(cell => cell.people))),
  possibleWineCasks: Math.round(sum(cells.map(cell => cell.wine))),
  ownDrinkingCasksByLitresPerAdult: Object.fromEntries([8, 16, 50, 100, 200].map(litres => [litres, own(litres)])),
  lordSpend: lordSpend.map(Math.round)
};
console.log(JSON.stringify(result));
writeFileSync(output, JSON.stringify(result, null, 2));
