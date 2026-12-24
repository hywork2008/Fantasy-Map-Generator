// Why the harvest a head is below the ration, and which goods make the crafts' value added (probe.mts companion).
// Prints JSON: the country's grain diet share and its parts, people-weighted, without Hokkaido ("main") and for the whole
// map; fields and harvest by height; and value made less inputs by category and good over <months>.
// Usage (repo root): FMG_CONFLICT_AUTONOMY=peace npx tsx <this> <map.fmg> <months>
import { readFileSync } from "node:fs";
import { applyConflictAutonomyFromEnv } from "../../../scripts/lib/conflictAutonomyFromEnv.mts";
import * as A from "../../../src/extensions/economy/context/agriculture";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getGoods, getMarkets } from "../../../src/extensions/economy/context/trade";
import { setGoodFlowObserver } from "../../../src/extensions/economy/generators/goodsBalanceLedger";
import { getRuralGrainDietShare } from "../../../src/extensions/economy/generators/ruralDiet";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";
import { setMarketSettings } from "../../../src/simulation/marketSettings";

const [input, months] = process.argv.slice(2);
const host = createNodeSimulationHost();
await loadWorld(host, new Uint8Array(readFileSync(input)));
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();
setMarketSettings({ harvestVariability: 0 });
const goods = new Map(getGoods().map(g => [g.i, g]));
const flows: Record<string, [number, number]> = {};
setGoodFlowObserver(flow => {
  if (!(flow.units > 0)) return;
  const good = goods.get(flow.goodId);
  const price = getMarkets().find(m => m.i === flow.marketId)?.goods?.[flow.goodId]?.price || good?.value || 0;
  const row = (flows[`${flow.direction}:${flow.category}:${good?.name}`] ??= [0, 0]);
  row[0] += flow.units;
  row[1] += flow.units * price;
});
for (let month = 1; month <= Number(months); month++) await advanceWorld(host, { months: 1 });
const world = getWorldContext() as any;
const cells = world.pack.cells;
const capacity = A.getRuralFoodCapacity();
const r = (v: number) => Math.round(v * 1000) / 1000;
for (const [label, maxLatitude] of [["main", 41.4], ["all", 90]] as const) {
  let people = 0, share = 0, wet = 0, herd = 0, other = 0;
  const heights: Record<string, number[]> = {};
  for (const i of cells.i) {
    const latitude = world.mapCoordinates.latN - (cells.p[i][1] / world.graphHeight) * world.mapCoordinates.latT;
    if (cells.h[i] < 20 || latitude > maxLatitude || !(cells.pop[i] > 0)) continue;
    const pop = cells.pop[i] * world.populationRate;
    people += pop;
    share += pop * getRuralGrainDietShare(cells, i, capacity);
    wet += pop * (cells.wetPastoralDietShare?.[i] ?? 0);
    herd += pop * (cells.herdDietShare?.[i] ?? 0);
    other += cells.subsistenceNonAgriculturalCapacity?.[i] > 0 ? pop : 0;
    const field = A.getCultivatedArea()[i];
    const kg = ((A.getFoodPotential()[i] * field) / Math.max(1, A.getCultivableArea()[i])) * (200 / 0.43);
    const row = (heights[cells.h[i] >= 44 ? "h44+" : cells.h[i] >= 30 ? "h30-43" : "h20-29"] ??= [0, 0, 0]);
    row[0] += pop; row[1] += field; row[2] += kg;
  }
  console.log(label, JSON.stringify({ people: r(people), grainShare: r(share / people), wetPastoral: r(wet / people), herdDiet: r(herd / people), withOtherFood: r(other / people), heights: Object.fromEntries(Object.entries(heights).map(([k, [p, f, kg]]) => [k, { people: r(p / people), fieldHa: Math.round(f), kgPerHa: Math.round(kg / f), haPerHead: r(f / p) }])) }));
}
console.log(Object.entries(flows).filter(([, v]) => v[1] > 1500).sort((a, b) => b[1][1] - a[1][1]).slice(0, 70).map(([k, v]) => `${k}\t${Math.round(v[0])}\t${Math.round(v[1])}`).join("\n"));
process.exit(0);
