/**
 * Whether the north of a Japanese map has a market of its own (docs/plan/famine-mortality-japan.md §9, §10): the share of
 * the country people of the States whose capital lies north of 36.9 N who sell to a market most of whose people are of
 * the north. Without one a famine in the north alone hardly raises the price there, and kills too few.
 *
 *   npx tsx docs/analytics/japan-famine-20261231/north-market.mts <map.fmg>   (one map a process)
 */
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getMarketCellColumn } from "../../../src/extensions/economy/economyContext";
import { createNodeSimulationHost } from "../../../src/simulation/adapters/node";

const LINE = Number(process.env.FMG_STRUCK_NORTH_OF ?? 36.9);
const path = process.argv[2];
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(path)));
await host.prepare();
const { pack, mapCoordinates, graphHeight, populationRate } = getWorldContext();
const { latN = 0, latS = 0 } = mapCoordinates ?? {};
const north = new Set(
  pack.states
    .filter(state => state?.i && !state.removed)
    .filter(state => latN - ((pack.burgs[state.capital]?.y ?? graphHeight) / graphHeight) * (latN - latS) >= LINE)
    .map(state => state.i)
);
const marketOf = getMarketCellColumn();
const people = new Map<number, { north: number; all: number }>();
for (const cell of pack.cells.i) {
  if (pack.cells.h[cell] < 20) continue;
  const row = people.get(marketOf[cell]) ?? { north: 0, all: 0 };
  const count = pack.cells.pop[cell] * populationRate;
  row.all += count;
  if (north.has(pack.cells.state[cell])) row.north += count;
  people.set(marketOf[cell], row);
}
const rows = [...people].filter(([, row]) => row.all > 0);
const total = rows.reduce((sum, [, row]) => sum + row.north, 0);
const own = rows.filter(([, row]) => row.north > row.all / 2).reduce((sum, [, row]) => sum + row.north, 0);
const list = rows.map(([id, row]) => `${id}: ${Math.round((row.north / row.all) * 100)}% of ${Math.round(row.all / 1000)}k`);
console.log(`${basename(path)}: ${north.size} States, ${Math.round(total / 1000)}k in the north, ${Math.round((own / total) * 100)}% in a market of their own (${list.join(", ")})`);
process.exit(0);
