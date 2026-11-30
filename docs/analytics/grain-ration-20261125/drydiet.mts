/**
 * Grain share of the rural diet in the low-yield fields (grain-ration-20261125.md §5), split by biome:
 * how much herding, fishing and foraging already lower it (getRuralGrainDietShare).
 *
 *   npx tsx docs/analytics/grain-ration-20261125/drydiet.mts <map.fmg>
 */
import { readFileSync } from "node:fs";
import { getCultivatedArea, getYieldPerArea } from "../../../src/extensions/economy/context/agriculture";
import { getRuralFoodCapacity } from "../../../src/extensions/economy/context/agriculture";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getRuralGrainDietShare } from "../../../src/extensions/economy/generators/ruralDiet";
import { createNodeSimulationHost } from "../../../src/simulation/adapters/node";

const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(process.argv[2])));
await host.prepare();
const { pack, biomesData } = getWorldContext();
const c = pack.cells;
const ha = getCultivatedArea();
const y = getYieldPerArea();
const food = getRuralFoodCapacity();
const bands: Record<string, { people: number; share: number; nonAg: number; fields: number; cells: number }> = {};
for (const i of c.i) {
  if (c.h[i] < 20 || !(ha[i] > 0)) continue;
  const key = `${y[i] < 250 ? "low" : "high"}:${biomesData.name[c.biomeCode[i]]}`;
  const b = (bands[key] ??= { people: 0, share: 0, nonAg: 0, fields: 0, cells: 0 });
  const p = c.pop[i] ?? 0;
  b.people += p;
  b.share += p * getRuralGrainDietShare(c, i, food);
  b.nonAg += c.subsistenceNonAgriculturalCapacity?.[i] ?? 0;
  b.fields += food[i] ?? 0;
  b.cells++;
}
const out: Record<string, unknown> = {};
for (const [k, b] of Object.entries(bands).sort()) {
  out[k] = {
    cells: b.cells,
    grainShare: +(b.share / b.people).toFixed(3),
    nonAgOfAll: +(b.nonAg / (b.nonAg + b.fields)).toFixed(3)
  };
}
console.log(JSON.stringify(out, null, 1));
