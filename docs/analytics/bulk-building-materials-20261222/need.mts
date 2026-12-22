// Stone and brick the towns' construction asks for a year at load (Decision 4A formula), split by quarry access,
// against the town people. Usage (repo root): npx tsx <this> <map.fmg>
import { readFileSync } from "node:fs";
import { getConstructionOperations } from "../../../src/extensions/economy/context/industry";
import { getWorldContext } from "../../../src/extensions/economy/economyContext";
import {
  getConstructionRequiredPeople,
  getHousingRecipe,
  getMasonryTonnesPerMasonYear,
  getRequiredDwellings,
  isBrickGoodAvailable
} from "../../../src/extensions/economy/generators/constructionEmployment";
import { getMarketSettings } from "../../../src/simulation/marketSettings";
import { createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { getBurgDemographics, mapSetting } from "../../../src/extensions/hostCore";

const [input] = process.argv.slice(2);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
const { pack } = getWorldContext();
const rate = Number((getWorldContext() as any).populationRate ?? 1000);
const perMason = getMasonryTonnesPerMasonYear(getMarketSettings().townMasonryKgPerPerson);
const brickAvailable = isBrickGoodAvailable();
const highFantasy = mapSetting("culturesSet") === "highFantasy";
const sum = { people: 0, stoneT: 0, brickT: 0, masons: 0, quarryTowns: 0, towns: 0, peopleWithQuarry: 0 };
for (const op of getConstructionOperations()) {
  const burg: any = pack.burgs?.[op.burgId];
  if (!op.active || !burg?.i || burg.removed || burg.group === "fort") continue;
  const cultureType = pack.cultures?.[burg.culture]?.type ?? "Generic";
  const recipe = getHousingRecipe({ cultureType, hasQuarryAccess: op.hasQuarryAccess, highFantasy, brickAvailable });
  const d = getBurgDemographics(burg);
  const adults = (d?.maleAdults ?? 0) + (d?.femaleAdults ?? 0);
  const requiredDwellings = getRequiredDwellings(burg.population ?? 0, rate);
  const req = getConstructionRequiredPeople({ ...op, requiredDwellings }, adults, rate, { cultureType, highFantasy, brickAvailable });
  const load = req.mason * perMason;
  const mm = recipe.stone + recipe.brick;
  sum.towns++;
  sum.people += (burg.population ?? 0) * rate;
  sum.masons += req.mason;
  if (op.hasQuarryAccess) {
    sum.quarryTowns++;
    sum.peopleWithQuarry += (burg.population ?? 0) * rate;
  }
  if (mm > 0) {
    sum.stoneT += (load * recipe.stone) / mm;
    sum.brickT += (load * recipe.brick) / mm;
  }
}
console.log(
  JSON.stringify({
    map: input.split("/").pop(),
    perMasonT: Math.round(perMason * 1000) / 1000,
    towns: sum.towns,
    quarryTowns: sum.quarryTowns,
    people: Math.round(sum.people),
    peopleWithQuarry: Math.round(sum.peopleWithQuarry),
    masons: Math.round(sum.masons),
    stoneNeedT: Math.round(sum.stoneT),
    brickNeedT: Math.round(sum.brickT),
    brickNeedWains: Math.round((sum.brickT * 1000) / 465.1),
    kgPerPerson: Math.round(((sum.stoneT + sum.brickT) * 1000) / sum.people * 10) / 10
  })
);
process.exit(0);
