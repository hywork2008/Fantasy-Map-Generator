/**
 * docs/plan/iron-distribution.md §5 J-1: who the markets are that the iron does not reach. For each market of a map, its
 * center town's culture type (`CultureType`) and culture name, the center cell's biome (`cells.biomeCode`), the State's
 * stage of `ironToolsAndDraftAnimals`, the market's town people (the towns' population points × 1000), the share of its
 * cells' people (`cells.pop`) by livelihood (`cells.livelihood`, subsistenceCapacity.ts), and whether it has an iron mine
 * or smelter.
 * Usage (repo root): npx tsx <this> <map.fmg>   (one JSON line per market)
 */
import { readFileSync } from "node:fs";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getMarkets } from "../../../src/extensions/economy/context/trade";
import { getMineOperations, getMineralDeposits, getSmelterOperations } from "../../../src/extensions/economy/economyContext";
import { worldContext } from "../../../src/extensions/hostCore";
import { getLivelihoodKind } from "../../../src/generators/subsistenceCapacity";
import { getTechnologyStage } from "../../../src/generators/technologyProgress";
import { createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";

const bytes = readFileSync(process.argv[2]);
const host = await createNodeSimulationHost();
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
const { pack } = getWorldContext() as any;
const biomesData = (worldContext as any).biomesData;
const ironDeposits = new Set(getMineralDeposits().filter(d => d.commodities.includes("iron")).map(d => d.i));
const works = new Set(
  [...getMineOperations(), ...getSmelterOperations()].filter(w => w.active && ironDeposits.has(w.depositId)).map(w => w.marketId)
);
const townPoints = new Map<number, number>();
for (const burg of pack.burgs) {
  if (!burg?.i || burg.removed || !burg.market) continue;
  townPoints.set(burg.market, (townPoints.get(burg.market) ?? 0) + (burg.population ?? 0));
}
const { cells } = pack;
const livelihoods = new Map<number, Record<string, number>>();
for (let cell = 0; cell < cells.i.length; cell++) {
  const marketId = cells.market?.[cell];
  const people = cells.pop?.[cell] ?? 0;
  if (!marketId || !(people > 0)) continue;
  const row = livelihoods.get(marketId) ?? {};
  const kind = getLivelihoodKind(cells.livelihood?.[cell]);
  row[kind] = (row[kind] ?? 0) + people;
  livelihoods.set(marketId, row);
}
const shares = (row: Record<string, number> = {}) => {
  const total = Object.values(row).reduce((a, b) => a + b, 0) || 1;
  return Object.fromEntries(Object.entries(row).map(([k, v]) => [k, Math.round((v / total) * 100) / 100]));
};
for (const market of getMarkets()) {
  if (!market) continue;
  const burg = pack.burgs[market.centerBurgId];
  const culture = pack.cultures[burg?.culture ?? 0];
  const biome = cells.biomeCode?.[burg?.cell ?? 0];
  console.log(
    JSON.stringify({
      market: market.i,
      cultureType: culture?.type,
      culture: culture?.name,
      biome: biomesData.name[biome],
      state: burg?.state ?? 0,
      ironTools: getTechnologyStage("ironToolsAndDraftAnimals", burg?.state ?? 0),
      townPeople: Math.round((townPoints.get(market.i) ?? 0) * 1000),
      livelihood: shares(livelihoods.get(market.i)),
      ironWorks: works.has(market.i)
    })
  );
}
