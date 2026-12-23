// Every land cell of a map with its people and what limits them (docs/plan/population-japan.md §3): one JSON file,
// { rate, urbanization, cells: [{ lon, lat, area, h, km2, s, pop, town, terrain, food, other, fieldHa, arableHa (terrain and biome ceiling), kgHa, biome, river, sea, lake }] }.
// pop, town: people; terrain, food, other: people the terrain score, the fields and the other livelihoods allow.
// Usage (repo root): npx tsx <this> <map.fmg> <out.json>
import { readFileSync, writeFileSync } from "node:fs";
import * as A from "../../../src/extensions/economy/context/agriculture";
import { getWorldContext } from "../../../src/extensions/economy/context/economyApi";
import { getCroplandConstraints } from "../../../src/extensions/economy/generators/agriculturalLandUse";
import { getCellArea } from "../../../src/generators/earthRegionPeople";
import { createNodeSimulationHost } from "../../../src/simulation/adapters/node";

const [input, output] = process.argv.slice(2);
const host = createNodeSimulationHost();
await host.loadArchive(new Uint8Array(readFileSync(input)));
await host.prepare();
const world = getWorldContext() as any;
const { cells, burgs, features } = world.pack;
const { populationRate: rate, urbanization, mapCoordinates: map } = world;
const r = (value: number, digits = 1) => Math.round((value || 0) * 10 ** digits) / 10 ** digits;
const rows = [];
for (const i of cells.i) {
  if (cells.h[i] < 20) continue;
  const burg = burgs[cells.burg[i]];
  rows.push({
    lon: r(map.lonW + (cells.p[i][0] / world.graphWidth) * map.lonT, 3),
    lat: r(map.latN - (cells.p[i][1] / world.graphHeight) * map.latT, 3),
    area: getCellArea(world, i)?.name,
    h: cells.h[i],
    km2: r(cells.area[i] * world.distanceScale ** 2),
    s: cells.s[i],
    pop: r(cells.pop[i] * rate),
    town: burg?.i && !burg.removed ? r(burg.population * rate * urbanization) : 0,
    terrain: r(cells.capacity[i] * rate),
    food: r((A.getRuralFoodCapacity()[i] ?? 0) * rate),
    other: r((cells.subsistenceNonAgriculturalCapacity?.[i] ?? 0) * rate),
    fieldHa: r(A.getCultivatedArea()[i]),
    arableHa: r(getCroplandConstraints(world, i)?.terrainAndBiomeCeiling ?? 0),
    kgHa: r(A.getFoodPotential()[i] > 0 ? (A.getFoodPotential()[i] * 465.1) / A.getCultivableArea()[i] : 0),
    biome: world.biomesData.name[cells.biomeCode[i]],
    river: Boolean(cells.r[i]),
    flux: cells.fl[i],
    sea: cells.t[i] === 1,
    lake: (cells.c[i] as number[]).some(n => features[cells.f[n]]?.type === "lake")
  });
}
writeFileSync(output, JSON.stringify({ rate, urbanization, cells: rows }));
process.exit(0);
