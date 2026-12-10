// Iron Ingot demand the markets count for the towns' calibrated metal goods (addCalibratedMetalInputDemand
// in markets-generator.ts), split by good: lots a month, Ingot per lot, tonnes and kg per person a year.
// Usage (repo root): npx tsx <this> <map.fmg>
import { readFileSync } from "node:fs";
import { getEconomyCalibrationState } from "../../../src/extensions/economy/state/economyCalibrationStore";
import { getGoods } from "../../../src/extensions/economy/context/trade";
import { getWorldContext } from "../../../src/extensions/economy/economyContext";
import {
  getCalibratedMonthlyLots,
  getGoodDemandCalibration,
  recipesForIndustrialDemand
} from "../../../src/extensions/economy/generators/craftDemandCalibration";
import { laborPeople } from "../../../src/extensions/economy/generators/craftScale";
import { getGoodUnitsPerTon } from "../../../src/extensions/economy/generators/goodUnits";
import { createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";

const host = createNodeSimulationHost();
const bytes = readFileSync(process.argv[2]);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
const world = getWorldContext() as any;
const goods = getGoods();
const byId = new Map(goods.map(g => [g.i, g]));
const ingot = goods.find(g => g.name === "Iron Ingot")!;
const recipeCost = (recipe: Record<string, number>) =>
  Object.entries(recipe).reduce((s, [id, a]) => s + a * (byId.get(+id)?.value ?? 0), 0);
const populationRate = Math.max(0, world.populationRate ?? 0) || 1;
let townPeople = 0;
let allPoints = 0;
const rows = new Map<string, { lots: number; ingotPerLot: number; unit: string; recipe: string }>();
for (const burg of world.pack.burgs) {
  if (!burg?.i || burg.removed || !burg.market || !(burg.population > 0)) continue;
  townPeople += laborPeople(burg.population, populationRate);
}
for (const cell of world.pack.cells.i) allPoints += world.pack.cells.pop?.[cell] ?? 0;
for (const good of goods) {
  if (!getGoodDemandCalibration(good.name)) continue;
  const [recipe] = recipesForIndustrialDemand(good, true, recipeCost);
  const amount = recipe?.[ingot.i];
  if (!amount) continue;
  let lots = 0;
  for (const burg of world.pack.burgs) {
    if (!burg?.i || burg.removed || !burg.market || !(burg.population > 0)) continue;
    lots += getCalibratedMonthlyLots({
      goodName: good.name,
      laborPeopleBurg: laborPeople(burg.population, populationRate),
      port: Boolean(burg.port),
      capital: Boolean(burg.capital)
    });
  }
  rows.set(good.name, {
    lots,
    ingotPerLot: amount,
    unit: good.unit,
    recipe: Object.entries(recipe!).map(([id, a]) => `${byId.get(+id)?.name}×${a}`).join(" + ")
  });
}
const ingotTons = (units: number) => units / getGoodUnitsPerTon(ingot);
const ruralPeople = allPoints * populationRate;
console.log(`applyCalibration=${getEconomyCalibrationState().applyCalibration} populationRate=${populationRate} townPeople=${Math.round(townPeople)} ruralPeople=${Math.round(ruralPeople)} ingotUnit=${ingot.unit} ingotUnitsPerTon=${getGoodUnitsPerTon(ingot)}`);
let total = 0;
for (const [name, r] of rows) {
  const t = ingotTons(r.lots * r.ingotPerLot);
  total += t;
  console.log(`${name} (${r.unit}): lots/month=${r.lots.toFixed(1)} recipe=[${r.recipe}] ingot t/month=${t.toFixed(2)} kg/townPerson/yr=${((t * 12000) / townPeople).toFixed(3)}`);
}
console.log(`total ingot t/month=${total.toFixed(1)} kg/townPerson/yr=${((total * 12000) / townPeople).toFixed(3)} kg/allPerson/yr=${((total * 12000) / (townPeople + ruralPeople)).toFixed(3)}`);
