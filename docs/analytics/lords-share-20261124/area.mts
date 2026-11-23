/**
 * Lords' share (lords-share-20261124.md §8): land area of map 2103 (all land, land inside states,
 * cultivable and cultivated cropland) and its people, to scale England c.1300's lord households by
 * area as well as by population.
 *
 *   npx tsx docs/analytics/lords-share-20261124/area.mts <world.fmg>
 */
import { readFileSync } from "node:fs";
import { createNodeSimulationHost } from "../../../src/simulation/adapters/node";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getCultivableArea, getCultivatedArea } from "../../../src/extensions/economy/context/agriculture";

const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(process.argv[2])));
await host.prepare();
const world = getWorldContext() as any;
const { cells } = world.pack;
const scale = Number(world.distanceScale ?? (globalThis as any).distanceScale ?? 1);
const cultivable = getCultivableArea();
const cultivated = getCultivatedArea();
let land = 0, stateLand = 0, cultivableHa = 0, cultivatedHa = 0, statePeople = 0;
for (const c of cells.i as ArrayLike<number>) {
  if (cells.h[c] < 20) continue;
  const km2 = (cells.area?.[c] ?? 0) * scale * scale;
  land += km2;
  if (cells.state[c]) {
    stateLand += km2;
    statePeople += (cells.pop[c] || 0) * (world.populationRate ?? 1000);
  }
  cultivableHa += cultivable[c] || 0;
  cultivatedHa += cultivated[c] || 0;
}
console.log(JSON.stringify({ distanceScale: scale, landKm2: land, stateLandKm2: stateLand, cultivable: cultivableHa, cultivated: cultivatedHa, stateRuralPeople: statePeople }));
