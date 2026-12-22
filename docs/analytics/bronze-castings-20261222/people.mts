// The map's town and country people, and the Bronze floor its markets' towns ask a year (docs/analytics/bronze-castings-20261222.md).
// Usage (repo root): npx tsx <this> <map.fmg>
import { readFileSync } from "node:fs";
import { getMarkets, getWorldContext } from "../../../src/extensions/economy/economyContext";
import { getCalibratedMonthlyLots } from "../../../src/extensions/economy/generators/craftDemandCalibration";
import { getMarketRuralPopulation } from "../../../src/extensions/economy/generators/marketPopulation";
import { createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";

const [input] = process.argv.slice(2);
const host = createNodeSimulationHost();
const bytes = readFileSync(input);
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
const world = getWorldContext();
const rate = Math.max(1, world.populationRate ?? 1);
let town = 0;
let country = 0;
let bronze = 0;
for (const market of getMarkets()) {
  country += getMarketRuralPopulation(world, market.i);
  for (const burg of world.pack.burgs) {
    if (!burg?.i || burg.removed || burg.market !== market.i) continue;
    const people = (burg.population ?? 0) * rate;
    town += people;
    bronze += getCalibratedMonthlyLots({ goodName: "Bronze", laborPeopleBurg: people, port: false, market }) * 12;
  }
}
console.log(JSON.stringify({ map: input.split("/").pop(), townPeople: Math.round(town), countryPeople: Math.round(country), bronzeFloorTonsYear: Number(bronze.toFixed(1)) }));
