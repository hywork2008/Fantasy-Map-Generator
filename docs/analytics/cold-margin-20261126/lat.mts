/** Prints a map's latitude span and its land cells' annual temperature spread. */
import { readFileSync } from "node:fs";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { createNodeSimulationHost } from "../../../src/simulation/adapters/node";

const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(process.argv[2])));
await host.prepare();
const w = getWorldContext();
const t: number[] = [];
for (const c of w.pack.cells.i) if (w.pack.cells.h[c] >= 20 && (w.pack.cells.pop[c] ?? 0) > 0) t.push(w.grid.cells.temp[w.pack.cells.g[c]]);
t.sort((a, b) => a - b);
const q = (p: number) => t[Math.floor(p * (t.length - 1))];
console.log(JSON.stringify({ map: process.argv[2], coords: w.mapCoordinates, cv: w.options.climateVariability, year: w.options.year, peopled: t.length, temp: [q(0), q(0.05), q(0.25), q(0.5), q(0.75), q(0.95), q(1)] }));
process.exit(0);
