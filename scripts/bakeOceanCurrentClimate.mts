/**
 * Bake the global ocean-current climate anomaly raster
 * (docs/plan/ocean-current-temperature-correction.md §4) from the effect table in
 * src/data/oceanCurrentClimate.ts.
 *
 * Inputs: Natural Earth 50m land (public domain, downloaded once into $OCEAN_CURRENT_CACHE, default
 * /tmp/ocean-current-climate) and the Earth-region elevation rasters in public/heightmaps/earth.
 *
 * Usage: npx tsx scripts/bakeOceanCurrentClimate.mts
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import https from "node:https";
import path from "node:path";
import {
  OCEAN_CURRENT_CLIMATE_EFFECTS,
  type OceanCurrentClimateEffect,
  oceanCurrentClimateTableHash
} from "../src/data/oceanCurrentClimate";
import { earthRegions } from "../src/data/earthRegions";
import { decodeEarthRaster, sampleElevation } from "../src/generators/earthRegionRaster";
import {
  encodeOceanCurrentClimateRaster,
  type OceanCurrentClimateRaster,
  sampleOceanCurrentClimateRaster
} from "../src/data/oceanCurrentClimateRaster";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT = path.join(ROOT, "public/climate/ocean-current-anomaly.bin");
const CACHE = process.env.OCEAN_CURRENT_CACHE ?? "/tmp/ocean-current-climate";
const LAND_URL =
  "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_50m_land.geojson";

const DEG = 0.25;
const WIDTH = 360 / DEG;
const HEIGHT = 180 / DEG;
const WEST = -180;
const NORTH = 90;
const EARTH_RADIUS_KM = 6371;
/** Weights below this are dropped (sea Gaussian tail and inland decay). */
const MIN_WEIGHT = 1e-3;
/** Allowed |raster − target| at the check sites (docs §6.2). */
const SITE_TOLERANCE_C = 1.5;

/** docs §6.1: target anomaly (measured − zonal mean). */
const SITES: readonly { name: string; lon: number; lat: number; target: number }[] = [
  { name: "Brest", lon: -4.49, lat: 48.39, target: 4.5 },
  { name: "London", lon: -0.13, lat: 51.51, target: 6.5 },
  { name: "Dublin", lon: -6.26, lat: 53.35, target: 6.3 },
  { name: "Bergen", lon: 5.32, lat: 60.39, target: 9.2 },
  { name: "Tromso", lon: 18.96, lat: 69.65, target: 13.9 },
  { name: "Warsaw", lon: 21.01, lat: 52.23, target: 4.2 },
  { name: "Moscow", lon: 37.62, lat: 55.76, target: 4.0 },
  { name: "San Francisco", lon: -122.42, lat: 37.77, target: -0.8 },
  { name: "Lima", lon: -77.04, lat: -12.05, target: -5.8 },
  { name: "Walvis Bay", lon: 14.51, lat: -22.96, target: -4.0 },
  { name: "Nouadhibou", lon: -17.03, lat: 20.94, target: -3.2 },
  { name: "Nain", lon: -61.69, lat: 56.54, target: -4.0 },
  { name: "Nemuro", lon: 145.58, lat: 43.33, target: -4.7 },
  { name: "Kagoshima", lon: 130.56, lat: 31.6, target: -0.6 },
  { name: "Durban", lon: 31.03, lat: -29.86, target: 2.4 },
  { name: "Rome", lon: 12.5, lat: 41.9, target: 3.4 },
  { name: "Athens", lon: 23.73, lat: 37.98, target: 3.3 }
];

const lonOf = (x: number) => WEST + (x + 0.5) * DEG;
const latOf = (y: number) => NORTH - (y + 0.5) * DEG;
const rad = (deg: number) => (deg * Math.PI) / 180;

function haversineKm(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

function sha256File(file: string): string {
  return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function download(url: string, dest: string): Promise<void> {
  return new Promise((resolve, reject) => {
    https
      .get(url, res => {
        if (res.statusCode === 301 || res.statusCode === 302) {
          res.resume();
          download(res.headers.location as string, dest).then(resolve, reject);
          return;
        }
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`${url} → ${res.statusCode}`));
          return;
        }
        const tmp = `${dest}.part`;
        const file = fs.createWriteStream(tmp);
        res.pipe(file);
        file.on("finish", () => file.close(() => (fs.renameSync(tmp, dest), resolve())));
        file.on("error", reject);
      })
      .on("error", reject);
  });
}

async function cached(url: string, name: string): Promise<string> {
  fs.mkdirSync(CACHE, { recursive: true });
  const dest = path.join(CACHE, name);
  if (!fs.existsSync(dest)) {
    console.log("GET", url);
    await download(url, dest);
  }
  return dest;
}

type Ring = readonly (readonly [number, number])[];

function rasterizeLand(geojson: { features: { geometry: { type: string; coordinates: unknown } }[] }): Uint8Array {
  const land = new Uint8Array(WIDTH * HEIGHT);
  const buckets: number[][] = Array.from({ length: HEIGHT }, () => []);
  for (const feature of geojson.features) {
    const { type, coordinates } = feature.geometry;
    const polygons = (type === "Polygon" ? [coordinates] : type === "MultiPolygon" ? coordinates : []) as Ring[][];
    for (const polygon of polygons) {
      for (const row of buckets) row.length = 0;
      for (const ring of polygon) {
        for (let i = 0; i < ring.length - 1; i++) {
          let [x0, y0] = [(ring[i][0] - WEST) / DEG, (NORTH - ring[i][1]) / DEG];
          let [x1, y1] = [(ring[i + 1][0] - WEST) / DEG, (NORTH - ring[i + 1][1]) / DEG];
          if (y0 === y1) continue;
          if (y0 > y1) [x0, y0, x1, y1] = [x1, y1, x0, y0];
          const slope = (x1 - x0) / (y1 - y0);
          const yStart = Math.max(0, Math.ceil(y0 - 0.5));
          const yEnd = Math.min(HEIGHT - 1, Math.ceil(y1 - 0.5) - 1);
          for (let y = yStart; y <= yEnd; y++) buckets[y].push(x0 + (y + 0.5 - y0) * slope);
        }
      }
      for (let y = 0; y < HEIGHT; y++) {
        const xs = buckets[y];
        if (xs.length < 2) continue;
        xs.sort((a, b) => a - b);
        for (let i = 0; i + 1 < xs.length; i += 2) {
          const a = Math.max(0, Math.ceil(xs[i] - 0.5));
          const b = Math.min(WIDTH - 1, Math.ceil(xs[i + 1] - 0.5) - 1);
          for (let x = a; x <= b; x++) land[y * WIDTH + x] = 1;
        }
      }
    }
  }
  return land;
}

/**
 * Mean height of each land cell (3×3 sub-samples) from the baked Earth-region rasters
 * (public/heightmaps/earth/*.bin), finest raster first. The correction is only sampled inside those
 * templates, so their union covers every place a barrier can matter; land outside them counts as 0 m.
 */
function loadElevation(land: Uint8Array): { elevation: Float32Array; covered: number; inputs: string[] } {
  const rasters = Object.values(earthRegions)
    .map(region => {
      const file = path.join(ROOT, "public", region.raster.path.replace(/^\.\//, ""));
      return { file, raster: decodeEarthRaster(new Uint8Array(fs.readFileSync(file))) };
    })
    .sort(
      (a, b) =>
        (a.raster.east - a.raster.west) / a.raster.width - (b.raster.east - b.raster.west) / b.raster.width
    );
  const elevation = new Float32Array(WIDTH * HEIGHT);
  let covered = 0;
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const id = y * WIDTH + x;
      if (!land[id]) continue;
      let sum = 0;
      let count = 0;
      for (let sy = -1; sy <= 1; sy++) {
        for (let sx = -1; sx <= 1; sx++) {
          const lon = lonOf(x) + (sx * DEG) / 3;
          const lat = latOf(y) + (sy * DEG) / 3;
          for (const { raster } of rasters) {
            const value = sampleElevation(raster, lon, lat);
            if (value === null) continue;
            sum += Math.max(0, value);
            count++;
            break;
          }
        }
      }
      if (count) covered++;
      elevation[id] = count ? sum / count : 0;
    }
  }
  return { elevation, covered, inputs: rasters.map(({ file }) => `${path.basename(file)} ${sha256File(file)}`) };
}

/** Points every ~10 km along the axis with interpolated values. */
function densify(effect: OceanCurrentClimateEffect) {
  const points: { lon: number; lat: number; annual: number; amplitude: number }[] = [];
  for (let i = 0; i < effect.path.length - 1; i++) {
    const a = effect.path[i];
    const b = effect.path[i + 1];
    const steps = Math.max(1, Math.ceil(haversineKm(a.lon, a.lat, b.lon, b.lat) / 10));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      points.push({
        lon: a.lon + (b.lon - a.lon) * t,
        lat: a.lat + (b.lat - a.lat) * t,
        annual: a.annualC + (b.annualC - a.annualC) * t,
        amplitude: a.amplitudeC + (b.amplitudeC - a.amplitudeC) * t
      });
    }
  }
  const last = effect.path[effect.path.length - 1];
  points.push({ lon: last.lon, lat: last.lat, annual: last.annualC, amplitude: last.amplitudeC });
  return points;
}

/** Max-heap of cell ids keyed by weight. */
class WeightHeap {
  private ids: number[] = [];
  constructor(private readonly weight: Float32Array) {}
  get size() {
    return this.ids.length;
  }
  push(id: number) {
    const { ids, weight } = this;
    ids.push(id);
    let i = ids.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (weight[ids[parent]] >= weight[id]) break;
      ids[i] = ids[parent];
      i = parent;
    }
    ids[i] = id;
  }
  pop(): number {
    const { ids, weight } = this;
    const top = ids[0];
    const last = ids.pop() as number;
    if (ids.length) {
      let i = 0;
      for (;;) {
        let child = 2 * i + 1;
        if (child >= ids.length) break;
        if (child + 1 < ids.length && weight[ids[child + 1]] > weight[ids[child]]) child++;
        if (weight[ids[child]] <= weight[last]) break;
        ids[i] = ids[child];
        i = child;
      }
      ids[i] = last;
    }
    return top;
  }
}

/** Weight and carried values of one effect over the whole grid (docs §4-2). */
function bakeEffect(effect: OceanCurrentClimateEffect, land: Uint8Array, elevation: Float32Array) {
  const cells = WIDTH * HEIGHT;
  const weight = new Float32Array(cells);
  const annual = new Float32Array(cells);
  const amplitude = new Float32Array(cells);
  const points = densify(effect);
  const reachKm = effect.seaHalfWidthKm * Math.sqrt(-Math.log(MIN_WEIGHT));
  const reachDeg = reachKm / 111;
  const latMin = Math.min(...points.map(p => p.lat)) - reachDeg;
  const latMax = Math.max(...points.map(p => p.lat)) + reachDeg;
  for (let y = 0; y < HEIGHT; y++) {
    const lat = latOf(y);
    if (lat < latMin || lat > latMax) continue;
    const lonReach = reachDeg / Math.max(Math.cos(rad(lat)), 0.05);
    const near = points.filter(p => Math.abs(p.lat - lat) <= reachDeg);
    if (!near.length) continue;
    for (let x = 0; x < WIDTH; x++) {
      const id = y * WIDTH + x;
      if (land[id]) continue;
      const lon = lonOf(x);
      let best = Infinity;
      let nearest = near[0];
      for (const p of near) {
        const dLon = Math.abs(((p.lon - lon + 540) % 360) - 180);
        if (dLon > lonReach) continue;
        const d = haversineKm(lon, lat, p.lon, p.lat);
        if (d < best) {
          best = d;
          nearest = p;
        }
      }
      if (!Number.isFinite(best)) continue;
      const w = Math.exp(-((best / effect.seaHalfWidthKm) ** 2));
      if (w < MIN_WEIGHT) continue;
      weight[id] = w;
      annual[id] = nearest.annual;
      amplitude[id] = nearest.amplitude;
    }
  }
  // Inland: Dijkstra on the largest remaining weight, land cells only, 8-neighbourhood.
  const heap = new WeightHeap(weight);
  const done = new Uint8Array(cells);
  for (let id = 0; id < cells; id++) if (weight[id] > 0) heap.push(id);
  while (heap.size) {
    const id = heap.pop();
    if (done[id]) continue;
    done[id] = 1;
    const x = id % WIDTH;
    const y = (id - x) / WIDTH;
    for (let dy = -1; dy <= 1; dy++) {
      const ny = y + dy;
      if (ny < 0 || ny >= HEIGHT) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = (x + dx + WIDTH) % WIDTH;
        const next = ny * WIDTH + nx;
        if (!land[next] || done[next]) continue;
        const stepKm = haversineKm(lonOf(x), latOf(y), lonOf(x) + dx * DEG, latOf(ny));
        let w = weight[id] * Math.exp(-stepKm / effect.inlandReachKm);
        if (effect.barrierM !== undefined && elevation[next] > effect.barrierM) w *= effect.barrierFactor ?? 1;
        if (w < MIN_WEIGHT || w <= weight[next]) continue;
        weight[next] = w;
        annual[next] = annual[id];
        amplitude[next] = amplitude[id];
        heap.push(next);
      }
    }
  }
  return { weight, annual, amplitude };
}

async function main() {
  const landFile = await cached(LAND_URL, "ne_50m_land.geojson");
  const land = rasterizeLand(JSON.parse(fs.readFileSync(landFile, "utf8")));
  console.log("land cells", land.reduce((s, v) => s + v, 0), `${WIDTH}x${HEIGHT}`);
  const { elevation, covered, inputs } = loadElevation(land);
  console.log("land cells with template elevation", covered);

  const cells = WIDTH * HEIGHT;
  const sumW = new Float64Array(cells);
  const sumAnnual = new Float64Array(cells);
  const sumAmplitude = new Float64Array(cells);
  for (const effect of OCEAN_CURRENT_CLIMATE_EFFECTS) {
    const started = Date.now();
    const baked = bakeEffect(effect, land, elevation);
    let touched = 0;
    for (let id = 0; id < cells; id++) {
      const w = baked.weight[id];
      if (!w) continue;
      touched++;
      sumW[id] += w;
      sumAnnual[id] += w * baked.annual[id];
      sumAmplitude[id] += w * baked.amplitude[id];
    }
    console.log(`effect ${effect.id}: ${touched} cells, ${Date.now() - started} ms`);
  }
  const annual = new Int16Array(cells);
  const amplitude = new Int16Array(cells);
  for (let id = 0; id < cells; id++) {
    if (!sumW[id]) continue;
    const denominator = Math.max(1, sumW[id]);
    annual[id] = Math.round((100 * sumAnnual[id]) / denominator);
    amplitude[id] = Math.round((100 * sumAmplitude[id]) / denominator);
  }
  const raster: OceanCurrentClimateRaster = {
    width: WIDTH,
    height: HEIGHT,
    west: WEST,
    north: NORTH,
    deg: DEG,
    tableHash: oceanCurrentClimateTableHash(),
    annual,
    amplitude
  };
  const bytes = encodeOceanCurrentClimateRaster(raster);
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, bytes);
  console.log("wrote", path.relative(ROOT, OUT), bytes.byteLength, "bytes");
  console.log("input ne_50m_land.geojson", sha256File(landFile));
  for (const input of inputs) console.log("input", input);
  console.log("table hash", raster.tableHash, "| raster sha256", createHash("sha256").update(bytes).digest("hex"));

  let failures = 0;
  console.log("site            target  raster  diff   amplitude");
  for (const site of SITES) {
    const value = sampleOceanCurrentClimateRaster(raster, "annual", site.lon, site.lat);
    const amp = sampleOceanCurrentClimateRaster(raster, "amplitude", site.lon, site.lat);
    const diff = value - site.target;
    const ok = Math.abs(diff) <= SITE_TOLERANCE_C;
    if (!ok) failures++;
    console.log(
      `${site.name.padEnd(15)} ${site.target.toFixed(1).padStart(6)} ${value.toFixed(1).padStart(7)} ${diff
        .toFixed(1)
        .padStart(5)} ${amp.toFixed(1).padStart(10)} ${ok ? "" : "  OUT"}`
    );
  }
  console.log(`${SITES.length - failures}/${SITES.length} sites within ±${SITE_TOLERANCE_C} °C`);
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
