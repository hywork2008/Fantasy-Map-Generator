/**
 * Read-only climate summary of a saved map: annual land temperature by latitude band, biome shares
 * by population, and sampled real-world sites (Earth-region templates). Never advances the world.
 * Usage: npx tsx scripts/inspectMapClimate.mts input.fmg output.json [lon,lat,name ...]
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { TemperatureThreshold } from "../src/data/constants";
import { getCellClimateNormals } from "../src/generators/cellClimateNormals";
import { createNodeSimulationHost } from "../src/simulation/adapters/node";

const [input, output, ...siteArgs] = process.argv.slice(2);
if (!input || !output) throw new Error("Usage: inspectMapClimate.mts input.fmg output.json [lon,lat,name ...]");
const sites = siteArgs.map(arg => {
  const [lon, lat, ...name] = arg.split(",");
  return { name: name.join(","), lon: Number(lon), lat: Number(lat) };
});
const bytes = readFileSync(input);
const hash = (value: string | Uint8Array) => createHash("sha256").update(value).digest("hex");
const host = createNodeSimulationHost();
try {
  await host.loadArchive(new Uint8Array(bytes));
  await host.prepare();
  const world = host.world;
  const { pack, grid, mapCoordinates: mc, graphWidth, graphHeight, biomesData } = world;
  const latN = mc.latN as number, latT = mc.latT as number, lonW = mc.lonW as number, lonT = mc.lonT as number;
  const latOf = (y: number) => latN - (y / graphHeight) * latT;
  const lonOf = (x: number) => lonW + (x / graphWidth) * lonT;
  const round = (v: number, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
  const townPop = new Float64Array(pack.cells.i.length);
  for (const burg of pack.burgs) if (burg?.i && !burg.removed) townPop[burg.cell] += (burg.population ?? 0) * world.populationRate * world.urbanization;

  type Acc = { cells: number; rural: number; town: number; tempW: number; latW: number; w: number };
  const acc = () => ({ cells: 0, rural: 0, town: 0, tempW: 0, latW: 0, w: 0 });
  const biomes = new Map<number, Acc>();
  const bands = new Map<number, Acc & { tempSum: number }>();
  let people = 0;
  for (const id of pack.cells.i) {
    if (pack.cells.h[id] < 20) continue;
    const [x, y] = pack.cells.p[id];
    const lat = latOf(y), temp = grid.cells.temp[pack.cells.g[id]];
    const rural = Math.max(0, pack.cells.pop[id]) * world.populationRate, town = townPop[id], w = rural + town;
    people += w;
    const b = biomes.get(pack.cells.biomeCode[id]) ?? acc();
    b.cells++; b.rural += rural; b.town += town; b.tempW += temp * w; b.latW += lat * w; b.w += w;
    biomes.set(pack.cells.biomeCode[id], b);
    const key = Math.floor(lat);
    const band = bands.get(key) ?? { ...acc(), tempSum: 0 };
    band.cells++; band.tempSum += temp; band.tempW += temp * w; band.w += w;
    bands.set(key, band);
  }
  const siteRows = sites.map(site => {
    let best = -1, bestD = Infinity;
    for (const id of pack.cells.i) {
      if (pack.cells.h[id] < 20) continue;
      const [x, y] = pack.cells.p[id];
      const dLat = latOf(y) - site.lat, dLon = (lonOf(x) - site.lon) * Math.cos((site.lat * Math.PI) / 180);
      const d = dLat * dLat + dLon * dLon;
      if (d < bestD) { bestD = d; best = id; }
    }
    const [x, y] = pack.cells.p[best];
    const normals = getCellClimateNormals(world, pack.cells.g[best], host.simulation.currentYear);
    const months = normals ? Array.from(normals.monthlyMeanTemperatureC) : [];
    const monthly = normals ? { coldestMonth: round(Math.min(...months)), warmestMonth: round(Math.max(...months)), amplitudeOffset: round(normals.amplitudeOffsetC ?? 0) } : {};
    return { ...site, cell: best, cellLat: round(latOf(y), 2), cellLon: round(lonOf(x), 2), height: pack.cells.h[best], temp: grid.cells.temp[pack.cells.g[best]], biome: biomesData.name[pack.cells.biomeCode[best]], ...monthly };
  });
  // Where the ice generator may place icebergs (open sea at or below ICEBERG_MAX_TEMP) and glaciers (land at or below
  // GLACIER_MAX_TEMP). Icebergs themselves are a random 20 % of the eligible cells, so count the eligible cells.
  let icebergCells = 0, glacierCells = 0, icebergSouthLat: number | null = null;
  for (const id of grid.cells.i) {
    const temp = grid.cells.temp[id], [, y] = grid.points[id];
    if (grid.cells.h[id] >= 20) {
      if (temp <= TemperatureThreshold.GLACIER_MAX_TEMP) glacierCells++;
      continue;
    }
    if (grid.features[grid.cells.f[id]]?.type === "lake" || temp > TemperatureThreshold.ICEBERG_MAX_TEMP) continue;
    icebergCells++;
    const lat = latOf(y);
    if (icebergSouthLat === null || Math.abs(lat) < Math.abs(icebergSouthLat)) icebergSouthLat = round(lat);
  }
  const ice = { icebergEligibleSeaCells: icebergCells, icebergEquatorwardLat: icebergSouthLat, glacierEligibleLandCells: glacierCells };
  writeFileSync(output, `${JSON.stringify({
    input, inputSha256: hash(bytes), inspectorSha256: hash(readFileSync("scripts/inspectMapClimate.mts")),
    mapCoordinates: mc, oceanCurrentClimate: world.options.oceanCurrentClimate ?? null, people: Math.round(people), ice,
    latitudeBands: [...bands.entries()].sort((a, b) => b[0] - a[0]).map(([lat, b]) => ({
      lat, landCells: b.cells, meanTemp: round(b.tempSum / b.cells), popWeightedTemp: b.w > 0 ? round(b.tempW / b.w) : null, people: Math.round(b.w)
    })),
    biomes: Object.fromEntries([...biomes.entries()].sort((a, b) => b[1].w - a[1].w).map(([id, b]) => [biomesData.name[id], {
      cells: b.cells, rural: Math.round(b.rural), town: Math.round(b.town), share: round((100 * b.w) / people),
      temp: b.w > 0 ? round(b.tempW / b.w) : null, lat: b.w > 0 ? round(b.latW / b.w) : null
    }])),
    sites: siteRows
  }, null, 1)}\n`);
} finally {
  await host.dispose?.();
}
