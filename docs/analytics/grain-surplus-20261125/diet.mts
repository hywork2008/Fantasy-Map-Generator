/**
 * Grain eaten per person on a map at load (docs/analytics/grain-surplus-20261125.md): the rural grain
 * diet share (getRuralGrainDietShare) weighted by people, and the grain need of rural and town people.
 *
 *   npx tsx docs/analytics/grain-surplus-20261125/diet.mts <map.fmg>
 */
import { readFileSync } from "node:fs";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getRuralFoodCapacity } from "../../../src/extensions/economy/context/agriculture";
import { GROSS_FOOD_NEED } from "../../../src/extensions/economy/generators/foodConstants";
import { getRuralGrainDietShare } from "../../../src/extensions/economy/generators/ruralDiet";
import { createNodeSimulationHost } from "../../../src/simulation/adapters/node";

const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(process.argv[2])));
await host.prepare();
const { pack, populationRate = 1000, urbanization = 1 } = getWorldContext();
const capacity = getRuralFoodCapacity();
let people = 0;
let grainPeople = 0;
const bands = [0, 0, 0, 0, 0, 0, 0];
for (const cellId of pack.cells.i) {
  if (pack.cells.h[cellId] < 20) continue;
  const pop = Math.max(0, pack.cells.pop[cellId] ?? 0) * populationRate;
  const share = getRuralGrainDietShare(pack.cells, cellId, capacity);
  people += pop;
  grainPeople += pop * share;
  bands[Math.min(6, Math.floor((share - 0.4) / 0.1))] += pop;
}
const town = (pack.burgs ?? []).filter(b => b?.i && !b.removed).reduce((s, b) => s + (b.population ?? 0), 0) * populationRate * urbanization;
const kg = GROSS_FOOD_NEED * 465;
console.log(JSON.stringify({ populationRate, urbanization, ruralPeople: Math.round(people), townPeople: Math.round(town), ruralGrainShare: grainPeople / people, ruralKgPerHead: kg * (grainPeople / people), townKgPerHead: kg, allKgPerHead: (kg * grainPeople + kg * town) / (people + town), shareBands_0_4_to_1_0: bands.map(b => Math.round((b / people) * 1000) / 10) }));
