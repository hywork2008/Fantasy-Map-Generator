// The world's herds at load, before any month (labor-per-good.md §10.8): heads by species and the sheep target.
// Usage (repo root): npx tsx <this> <map.fmg>
import { readFileSync } from "node:fs";
import { getOrCreateFaunaStockTable, getWorldContext } from "../../../src/extensions/economy/economyContext";
import { getLivestockHerdTargets } from "../../../src/extensions/economy/generators/husbandry";
import { createNodeSimulationHost, loadWorld } from "../../../src/simulation/adapters/node";

const bytes = readFileSync(process.argv[2]);
const host = createNodeSimulationHost();
await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
const herds: Record<string, number> = {};
for (const [key, c] of Object.entries(getOrCreateFaunaStockTable() ?? {})) {
  const species = key.slice(key.indexOf(":") + 1);
  herds[species] = (herds[species] ?? 0) + c.young + c.breeding + c.old;
}
const world = getWorldContext();
const targets: Record<string, number> = {};
for (const cellId of world.pack.cells.i)
  for (const [name, heads] of Object.entries(getLivestockHerdTargets(world, cellId)))
    targets[name] = (targets[name] ?? 0) + heads;
const m = (v: number) => Math.round(v / 1e4) / 100;
console.log(JSON.stringify({ herds: Object.fromEntries(Object.entries(herds).map(([k, v]) => [k, m(v)])), targets: Object.fromEntries(Object.entries(targets).map(([k, v]) => [k, m(v)])) }));
process.exit(0);
