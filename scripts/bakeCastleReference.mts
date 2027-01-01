#!/usr/bin/env -S npx tsx
/**
 * Bake a real castle's ground into a CE meshless reference document
 * (docs/plan/ce-meshless-real-castle-references.md, R1).
 *
 * For one castle of src/city-editor/data/references/castles/index.json:
 * 1. fetch the bare-earth model (DTM) and the surface model (DSM) round the castle from its national source,
 * 2. fill the DTM's holes (buildings, water) with the lowest height round each hole,
 * 3. sample the DTM at the lattice points (`spacingMeters`) of a frame centred on the castle (+y north),
 * 4. write a document whose relief is that one lattice part, validated by `assertVectorDocument`,
 * 5. write a hillshade of the DTM and a DSM − DTM image (heights of walls and buildings) to trace the castle by.
 *
 * Sources done here: `ign-lidar-hd` (IGN WMS-R, Lambert-93) and `ahn4` (PDOK WCS, reprojected by the server to
 * ETRS89 / UTM 32N). The others in the index are for later steps.
 *
 * Downloads are cached in temp/castle-reference-cache/<id>/ (Git-ignored); images go to temp/castle-reference/<id>/.
 *
 * Usage: npx tsx scripts/bakeCastleReference.mts --castle gaillard [--castle bourtange] [--refresh]
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createVectorDocument } from "../src/city-editor/generators/vector/document";
import { assertVectorDocument } from "../src/city-editor/generators/vector/validation/document";
import { detectWallWaterViolations } from "../src/city-simulator/core/ceImportVerify";
import type { FortTerrainArchetype, TerrainArchetype, TerrainReliefClass } from "../src/city-editor/types/generationSettings";
import type { VectorReliefLatticePart } from "../src/city-editor/types/vector/relief";
import { type CastleParts, type LocalRaster, layCastleParts, writePartsImage } from "./castleReferenceParts.mts";

const require = createRequire(import.meta.url);
const { PNG } = require("pngjs");

const ROOT = path.resolve(import.meta.dirname, "..");
const INDEX = path.join(ROOT, "src/city-editor/data/references/castles/index.json");
const OUT_DIR = path.join(ROOT, "src/city-editor/data/references/castles");
const CACHE_DIR = path.join(ROOT, "temp/castle-reference-cache");
const IMAGE_DIR = path.join(ROOT, "temp/castle-reference");
const USER_AGENT = "fmg-castle-reference/1.0";
/** How far a wall may reach into still water (AGENTS.md「水辺の都市と城壁」). */
const WALL_WATER_DEPTH_METERS = 2;
/** Ground beyond the frame fetched so the lattice's edge points sample inside the raster. */
const MARGIN_METERS = 20;
/** Resolution of the fetched rasters, before they are sampled at the lattice spacing. */
const SOURCE_METERS = 1;

interface CastleEntry {
  id: string;
  name: string;
  wikidata: string;
  archetype: FortTerrainArchetype;
  center: [number, number];
  frameOffsetMeters?: [number, number];
  frameMeters: number;
  spacingMeters: number;
  source: string;
  /** Source files to fetch, for sources not split in a grid the script can name (Land Salzburg: municipality numbers). */
  sourceTiles?: string[];
  baked?: unknown;
}
interface SourceEntry {
  name: string;
  licence: string;
  attribution: string;
  notice?: string;
}
interface CastleIndex {
  plan: string;
  castles: CastleEntry[];
  sources: Record<string, SourceEntry>;
}

/** A north-up raster in a projected system: `values[row * width + col]`, NaN where the source has no height. */
interface Raster {
  minX: number;
  maxY: number;
  pixel: number;
  width: number;
  height: number;
  values: Float32Array;
}

/** The Terrain-mode landform a reference stands for: a document without a town needs a terrain summary. */
const TERRAIN_OF: Record<FortTerrainArchetype, TerrainArchetype> = {
  "spur-fort": "rolling-hills",
  "summit-crag": "isolated-crag",
  "ridge-crest": "mountain-range",
  "mountain-pass": "mountain-pass",
  "river-bend": "omega-meander",
  "escarpment-edge": "escarpment-cliff",
  "coastal-headland": "coastal-headland",
  "lowland-moated": "alluvial-plain",
  "crag-and-tail": "isolated-crag",
  "cuesta-crest": "escarpment-cliff",
  mesa: "isolated-crag",
  pinnacle: "isolated-crag"
};

/** The Terrain mode's relief classes by the ground's range (`classifyReliefRange` in terrainGeneration.ts). */
const reliefClassOf = (range: number): TerrainReliefClass =>
  range < 24 ? "lowland" : range < 60 ? "hill" : range < 115 ? "upland" : "mountain";

// --- Projections -------------------------------------------------------------------------------------------------

const GRS80 = { a: 6378137, f: 1 / 298.257222101 };

/** Lambert-93 (EPSG:2154): Lambert conformal conic, 2 standard parallels, on GRS80 (RGF93 is WGS84 within a metre). */
function lambert93(lat: number, lon: number): [number, number] {
  const { a, f } = GRS80,
    e = Math.sqrt(2 * f - f * f),
    rad = Math.PI / 180;
  const m = (phi: number) => Math.cos(phi) / Math.sqrt(1 - (e * Math.sin(phi)) ** 2);
  const t = (phi: number) =>
    Math.tan(Math.PI / 4 - phi / 2) / ((1 - e * Math.sin(phi)) / (1 + e * Math.sin(phi))) ** (e / 2);
  const phi1 = 49 * rad,
    phi2 = 44 * rad,
    phi0 = 46.5 * rad,
    lon0 = 3 * rad;
  const n = (Math.log(m(phi1)) - Math.log(m(phi2))) / (Math.log(t(phi1)) - Math.log(t(phi2)));
  const F = m(phi1) / (n * t(phi1) ** n);
  const r0 = a * F * t(phi0) ** n,
    r = a * F * t(lat * rad) ** n,
    theta = n * (lon * rad - lon0);
  return [700000 + r * Math.sin(theta), 6600000 + r0 - r * Math.cos(theta)];
}

/** Transverse Mercator (UTM) on GRS80 (ETRS89 is WGS84 within a metre), by the Redfearn series. */
function utm(lat: number, lon: number, zone: number): [number, number] {
  const { a, f } = GRS80,
    rad = Math.PI / 180,
    k0 = 0.9996;
  const b = a * (1 - f),
    e2 = 1 - (b * b) / (a * a),
    n = (a - b) / (a + b);
  const phi = lat * rad,
    dl = (lon - (zone * 6 - 183)) * rad;
  const s = Math.sin(phi),
    c = Math.cos(phi),
    tn = Math.tan(phi);
  const nu = (a * k0) / Math.sqrt(1 - e2 * s * s),
    rho = (a * k0 * (1 - e2)) / (1 - e2 * s * s) ** 1.5,
    eta2 = nu / rho - 1;
  const M =
    b *
    k0 *
    ((1 + n + (5 / 4) * n ** 2 + (5 / 4) * n ** 3) * phi -
      (3 * n + 3 * n ** 2 + (21 / 8) * n ** 3) * Math.sin(phi) * Math.cos(phi) +
      ((15 / 8) * n ** 2 + (15 / 8) * n ** 3) * Math.sin(2 * phi) * Math.cos(2 * phi) -
      (35 / 24) * n ** 3 * Math.sin(3 * phi) * Math.cos(3 * phi));
  const II = (nu / 2) * s * c,
    III = (nu / 24) * s * c ** 3 * (5 - tn * tn + 9 * eta2),
    IIIA = (nu / 720) * s * c ** 5 * (61 - 58 * tn * tn + tn ** 4),
    IV = nu * c,
    V = (nu / 6) * c ** 3 * (nu / rho - tn * tn),
    VI = (nu / 120) * c ** 5 * (5 - 18 * tn * tn + tn ** 4 + 14 * eta2 - 58 * tn * tn * eta2);
  return [500000 + IV * dl + V * dl ** 3 + VI * dl ** 5, M + II * dl ** 2 + III * dl ** 4 + IIIA * dl ** 6];
}

// --- Downloads ---------------------------------------------------------------------------------------------------

async function cached(file: string, url: string, refresh: boolean): Promise<Buffer> {
  if (!refresh && fs.existsSync(file)) return fs.readFileSync(file);
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
    if (response.ok) {
      const bytes = Buffer.from(await response.arrayBuffer());
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, bytes);
      return bytes;
    }
    if (attempt >= 3 || (response.status !== 429 && response.status < 500))
      throw new Error(`${response.status} ${response.statusText} for ${url}`);
    await new Promise(done => setTimeout(done, 5000 * (attempt + 1)));
  }
}

/**
 * Downloads a large file in parallel ranges (servers that pace each connection), into `file` through a `.part` file.
 */
async function cachedParallel(
  file: string,
  url: string,
  refresh: boolean,
  range?: [number, number],
  chunk = 16e6,
  lanes = 12
): Promise<void> {
  if (!refresh && fs.existsSync(file)) return;
  let from = 0,
    length: number;
  if (range) [from, length] = [range[0], range[1] - range[0]];
  else {
    const head = await fetch(url, { method: "HEAD", headers: { "User-Agent": USER_AGENT } });
    length = Number(head.headers.get("content-length"));
    if (!head.ok || !length) throw new Error(`${head.status} ${head.statusText} (length ${length}) for ${url}`);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const part = `${file}.part`,
    handle = await fs.promises.open(part, "w");
  const starts = Array.from({ length: Math.ceil(length / chunk) }, (_, i) => i * chunk);
  let done = 0;
  async function lane(): Promise<void> {
    for (let start = starts.shift(); start !== undefined; start = starts.shift()) {
      const end = Math.min(length, start + chunk) - 1;
      for (let attempt = 0; ; attempt++) {
        try {
          const response = await fetch(url, {
            headers: { "User-Agent": USER_AGENT, Range: `bytes=${from + start}-${from + end}` }
          });
          if (response.status !== 206) throw new Error(`${response.status} ${response.statusText}`);
          const bytes = Buffer.from(await response.arrayBuffer());
          if (bytes.length !== end - start + 1) throw new Error(`short range ${bytes.length}`);
          await handle.write(bytes, 0, bytes.length, start);
          break;
        } catch (error) {
          if (attempt >= 3) throw new Error(`${url} bytes ${start}-${end}: ${error}`);
          await new Promise(wait => setTimeout(wait, 5000 * (attempt + 1)));
        }
      }
      done += end - start + 1;
      process.stdout.write(`\r${path.basename(file)} ${((done / length) * 100).toFixed(0)}%`);
    }
  }
  try {
    await Promise.all(Array.from({ length: lanes }, lane));
  } finally {
    await handle.close();
  }
  process.stdout.write("\n");
  fs.renameSync(part, file);
}

async function rangeBytes(url: string, start: number, end: number): Promise<Buffer> {
  const response = await fetch(url, { headers: { "User-Agent": USER_AGENT, Range: `bytes=${start}-${end}` } });
  if (response.status !== 206) throw new Error(`${response.status} ${response.statusText} for ${url} bytes ${start}-${end}`);
  return Buffer.from(await response.arrayBuffer());
}

/**
 * Where one file of a remote ZIP (ZIP64 too) lies, read from its central directory by HTTP ranges: the byte range of
 * its packed data and whether it is deflated.
 */
async function remoteZipEntry(url: string, match: RegExp): Promise<{ range: [number, number]; deflated: boolean; name: string }> {
  const head = await fetch(url, { method: "HEAD", headers: { "User-Agent": USER_AGENT } });
  const length = Number(head.headers.get("content-length"));
  const tail = await rangeBytes(url, Math.max(0, length - 65536), length - 1),
    base = Math.max(0, length - 65536);
  let directory: number;
  const locator = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 0x06, 0x07]));
  if (locator >= 0) {
    const record = Number(tail.readBigUInt64LE(locator + 8));
    const at = record >= base ? tail.subarray(record - base) : await rangeBytes(url, record, record + 55);
    directory = Number(at.readBigUInt64LE(48));
  } else directory = tail.readUInt32LE(tail.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06])) + 16);
  const dir = directory >= base ? tail.subarray(directory - base) : await rangeBytes(url, directory, length - 1);
  for (let i = 0; dir.readUInt32LE(i) === 0x02014b50; ) {
    const method = dir.readUInt16LE(i + 10),
      nameLength = dir.readUInt16LE(i + 28),
      extraLength = dir.readUInt16LE(i + 30),
      commentLength = dir.readUInt16LE(i + 32);
    const name = dir.toString("latin1", i + 46, i + 46 + nameLength),
      extra = dir.subarray(i + 46 + nameLength, i + 46 + nameLength + extraLength);
    // ZIP64 sizes and offset replace the 32-bit fields that read 0xFFFFFFFF, in this order.
    const wide: number[] = [];
    for (let k = 0; k + 4 <= extra.length; k += 4 + extra.readUInt16LE(k + 2))
      if (extra.readUInt16LE(k) === 1)
        for (let v = 0; v < extra.readUInt16LE(k + 2) / 8; v++) wide.push(Number(extra.readBigUInt64LE(k + 4 + v * 8)));
    const field = (value: number) => (value === 0xffffffff ? (wide.shift() as number) : value);
    field(dir.readUInt32LE(i + 24));
    const packed = field(dir.readUInt32LE(i + 20)),
      local = field(dir.readUInt32LE(i + 42));
    if (match.test(name)) {
      const header = await rangeBytes(url, local, local + 29);
      const start = local + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
      return { range: [start, start + packed], deflated: method === 8, name };
    }
    i += 46 + nameLength + extraLength + commentLength;
  }
  throw new Error(`${url}: no entry matches ${match}`);
}

/** One file of a remote ZIP, fetched in parallel ranges and unpacked to `file`. */
async function cachedZipEntry(file: string, url: string, match: RegExp, refresh: boolean): Promise<void> {
  if (!refresh && fs.existsSync(file)) return;
  const entry = await remoteZipEntry(url, match),
    packed = `${file}.packed`;
  await cachedParallel(packed, url, refresh, entry.range);
  const { pipeline } = await import("node:stream/promises"),
    { createInflateRaw } = await import("node:zlib");
  if (entry.deflated) await pipeline(fs.createReadStream(packed), createInflateRaw(), fs.createWriteStream(`${file}.part`));
  else fs.copyFileSync(packed, `${file}.part`);
  fs.renameSync(`${file}.part`, file);
  fs.rmSync(packed);
}

/** The fetched window: a square of `size` pixels of `SOURCE_METERS` whose top-left corner is (minX, maxY). */
interface Window {
  minX: number;
  maxY: number;
  size: number;
}

function windowFor(center: [number, number], frameMeters: number): Window {
  const span = frameMeters + 2 * MARGIN_METERS;
  return { minX: center[0] - span / 2, maxY: center[1] + span / 2, size: Math.round(span / SOURCE_METERS) };
}

/** IGN WMS-R: raw 32-bit heights (BIL, little-endian) in Lambert-93. */
async function fetchIgn(layer: "MNT" | "MNS", win: Window, cache: string, refresh: boolean): Promise<Raster> {
  const span = win.size * SOURCE_METERS;
  const bbox = [win.minX, win.maxY - span, win.minX + span, win.maxY].join(",");
  const url =
    "https://data.geopf.fr/wms-r/wms?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&STYLES=&CRS=EPSG:2154" +
    `&LAYERS=IGNF_LIDAR-HD_${layer}_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93` +
    `&BBOX=${bbox}&WIDTH=${win.size}&HEIGHT=${win.size}&FORMAT=image/x-bil;bits=32`;
  const bytes = await cached(path.join(cache, `${layer.toLowerCase()}.bil`), url, refresh);
  if (bytes.length !== win.size * win.size * 4)
    throw new Error(`IGN ${layer}: ${bytes.length} bytes, expected ${win.size * win.size * 4}`);
  const values = new Float32Array(win.size * win.size);
  for (let i = 0; i < values.length; i++) {
    const v = bytes.readFloatLE(i * 4);
    values[i] = v > -1000 && v < 9000 ? v : Number.NaN;
  }
  return { minX: win.minX, maxY: win.maxY, pixel: SOURCE_METERS, width: win.size, height: win.size, values };
}

/** PDOK AHN WCS: GeoTIFF, reprojected by the server to ETRS89 / UTM 32N and scaled to the window. */
async function fetchAhn(coverage: "dtm" | "dsm", win: Window, cache: string, refresh: boolean): Promise<Raster> {
  const span = win.size * SOURCE_METERS,
    crs = "http://www.opengis.net/def/crs/EPSG/0/25832";
  const url =
    "https://service.pdok.nl/rws/ahn/wcs/v1_0?service=WCS&version=2.0.1&request=GetCoverage" +
    `&CoverageId=${coverage}_05m&format=image/tiff&subsettingCrs=${crs}&outputCrs=${crs}` +
    `&subset=x(${win.minX},${win.minX + span})&subset=y(${win.maxY - span},${win.maxY})` +
    `&scalesize=x(${win.size}),y(${win.size})`;
  const bytes = await cached(path.join(cache, `${coverage}.tif`), url, refresh);
  const { fromArrayBuffer } = await import("geotiff"),
    tiff = await fromArrayBuffer(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const image = await tiff.getImage();
  const [minX, , maxX, maxY] = image.getBoundingBox();
  const width = image.getWidth(),
    height = image.getHeight();
  if (width !== height || Math.abs((maxX - minX) / width - SOURCE_METERS) > 0.01)
    throw new Error(`AHN ${coverage}: ${width}×${height} over ${maxX - minX} m`);
  const raw = (await image.readRasters())[0] as Float32Array;
  const values = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i++) values[i] = Number.isFinite(raw[i]) && Math.abs(raw[i]) < 1e4 ? raw[i] : Number.NaN;
  return { minX, maxY, pixel: (maxX - minX) / width, width, height, values };
}

interface SourceAdapter {
  project: (lat: number, lon: number) => [number, number];
  crs: string;
  /** The source has no surface model: the reference is ground only, with no DSM − DTM to trace the castle by. */
  groundOnly?: true;
  fetch: (kind: "dtm" | "dsm", win: Window, cache: string, refresh: boolean, castle: CastleEntry) => Promise<Raster>;
}

/** British National Grid (EPSG:27700): WGS84 to OSGB36 by the OS 7-parameter Helmert shift (a few metres), then
 * transverse Mercator on Airy 1830. */
function bng(lat: number, lon: number): [number, number] {
  const a2 = 6377563.396,
    b2 = 6356256.909;
  const [phi, lam] = shiftDatum(lat, lon, [-446.448, 125.157, -542.06], [-0.1502, -0.247, -0.8421], 20.4894, a2, 1 - b2 / a2);
  return transverseMercator(phi, lam, a2, 1 - b2 / a2, 49, -2, 0.9996012717, 400000, -100000);
}

/**
 * Austrian MGI / Gauss-Krüger M31 (EPSG:31258), Land Salzburg's grid: WGS84 to MGI by the inverse of EPSG's
 * 7-parameter shift (EPSG:1618, about 1 m), then transverse Mercator on Bessel 1841.
 */
function mgiM31(lat: number, lon: number): [number, number] {
  const a2 = 6377397.155,
    f2 = 1 / 299.1528128;
  const [phi, lam] = shiftDatum(lat, lon, [-577.326, -90.129, -463.919], [-5.137, -1.474, -5.297], -2.4232, a2, f2);
  return transverseMercator(phi, lam, a2, f2, 0, 40 / 3, 1, 450000, -5000000);
}

/**
 * WGS84 latitude and longitude to another datum by a 7-parameter Helmert shift (position-vector convention:
 * translations in metres, rotations in arc seconds, scale in ppm), returned on the target ellipsoid in degrees.
 */
function shiftDatum(
  lat: number,
  lon: number,
  [tx, ty, tz]: number[],
  rotations: number[],
  ppm: number,
  a2: number,
  f2: number
): [number, number] {
  const rad = Math.PI / 180,
    a = 6378137,
    f = 1 / 298.257223563,
    e2 = 2 * f - f * f;
  const phi = lat * rad,
    lam = lon * rad,
    nu = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
  const x = nu * Math.cos(phi) * Math.cos(lam),
    y = nu * Math.cos(phi) * Math.sin(lam),
    z = nu * (1 - e2) * Math.sin(phi);
  const s = ppm * 1e-6,
    [rx, ry, rz] = rotations.map(v => (v / 3600) * rad);
  const x2 = tx + (1 + s) * x - rz * y + ry * z,
    y2 = ty + rz * x + (1 + s) * y - rx * z,
    z2 = tz - ry * x + rx * y + (1 + s) * z;
  const e22 = 2 * f2 - f2 * f2,
    p = Math.hypot(x2, y2);
  let phi2 = Math.atan2(z2, p * (1 - e22));
  for (let i = 0; i < 10; i++) {
    const nu2 = a2 / Math.sqrt(1 - e22 * Math.sin(phi2) ** 2);
    phi2 = Math.atan2(z2 + e22 * nu2 * Math.sin(phi2), p);
  }
  return [phi2 / rad, Math.atan2(y2, x2) / rad];
}

/** Swiss LV95 (EPSG:2056) by swisstopo's approximate formulas (about 1 m). */
function lv95(lat: number, lon: number): [number, number] {
  const p = (lat * 3600 - 169028.66) / 10000,
    l = (lon * 3600 - 26782.5) / 10000;
  return [
    2600072.37 + 211455.93 * l - 10938.51 * l * p - 0.36 * l * p * p - 44.54 * l ** 3,
    1200147.07 + 308807.95 * p + 3745.25 * l * l + 76.63 * p * p - 194.56 * l * l * p + 119.79 * p ** 3
  ];
}

/** Transverse Mercator on any ellipsoid (Redfearn series), as `utm` but with its own origin and scale. */
function transverseMercator(
  lat: number,
  lon: number,
  a: number,
  f: number,
  lat0: number,
  lon0: number,
  k0: number,
  e0: number,
  n0: number
): [number, number] {
  const rad = Math.PI / 180,
    b = a * (1 - f),
    e2 = 1 - (b * b) / (a * a),
    n = (a - b) / (a + b);
  const phi = lat * rad,
    phi0 = lat0 * rad,
    dl = (lon - lon0) * rad;
  const s = Math.sin(phi),
    c = Math.cos(phi),
    tn = Math.tan(phi);
  const nu = (a * k0) / Math.sqrt(1 - e2 * s * s),
    rho = (a * k0 * (1 - e2)) / (1 - e2 * s * s) ** 1.5,
    eta2 = nu / rho - 1;
  const M =
    b *
    k0 *
    ((1 + n + (5 / 4) * n ** 2 + (5 / 4) * n ** 3) * (phi - phi0) -
      (3 * n + 3 * n ** 2 + (21 / 8) * n ** 3) * Math.sin(phi - phi0) * Math.cos(phi + phi0) +
      ((15 / 8) * n ** 2 + (15 / 8) * n ** 3) * Math.sin(2 * (phi - phi0)) * Math.cos(2 * (phi + phi0)) -
      (35 / 24) * n ** 3 * Math.sin(3 * (phi - phi0)) * Math.cos(3 * (phi + phi0)));
  const II = (nu / 2) * s * c,
    III = (nu / 24) * s * c ** 3 * (5 - tn * tn + 9 * eta2),
    IIIA = (nu / 720) * s * c ** 5 * (61 - 58 * tn * tn + tn ** 4),
    IV = nu * c,
    V = (nu / 6) * c ** 3 * (nu / rho - tn * tn),
    VI = (nu / 120) * c ** 5 * (5 - 18 * tn * tn + tn ** 4 + 14 * eta2 - 58 * tn * tn * eta2);
  return [e0 + IV * dl + V * dl ** 3 + VI * dl ** 5, n0 + M + II * dl ** 2 + III * dl ** 4 + IIIA * dl ** 6];
}

/** The OS grid square letters of a BNG point (for example "NT"). */
function bngLetters(e: number, n: number): string {
  const e100 = Math.floor(e / 100000),
    n100 = Math.floor(n / 100000),
    letters = "ABCDEFGHJKLMNOPQRSTUVWXYZ";
  const l1 = 19 - n100 - ((19 - n100) % 5) + Math.floor((e100 + 10) / 5),
    l2 = (((19 - n100) * 5) % 25) + (e100 % 5);
  return letters[l1] + letters[l2];
}

/**
 * Reads a window of Cloud Optimised GeoTIFFs by HTTP ranges into one raster at `pixel`, cached as raw floats. Tiles
 * must share the window's projected system and pixel grid, at `pixel` or finer by a whole factor: a finer tile is
 * averaged over each output pixel (Bavaria's 20 cm surface model, read at 1 m).
 */
async function cogMosaic(
  urls: string[],
  win: Window,
  pixel: number,
  file: string,
  refresh: boolean
): Promise<Raster> {
  const span = win.size * SOURCE_METERS,
    minX = Math.floor(win.minX / pixel) * pixel,
    maxY = Math.ceil(win.maxY / pixel) * pixel,
    size = Math.ceil((span + pixel) / pixel);
  const raster: Raster = { minX, maxY, pixel, width: size, height: size, values: new Float32Array(size * size).fill(Number.NaN) };
  if (!refresh && fs.existsSync(file)) {
    const bytes = fs.readFileSync(file);
    raster.values = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    return raster;
  }
  for (const url of urls) {
    for (let attempt = 0; ; attempt++) {
      try {
        await readTile(url);
        break;
      } catch (error) {
        // Object stores refuse a burst of range requests now and then (HTTP/2 REFUSED_STREAM): wait and try again.
        if (attempt >= 3) throw error;
        await new Promise(done => setTimeout(done, 5000 * (attempt + 1)));
      }
    }
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(raster.values.buffer));
  return raster;

  async function readTile(url: string): Promise<void> {
    const { fromFile, fromUrl } = await import("geotiff");
    const tiff = /^https?:/.test(url) ? await fromUrl(url, { headers: { "User-Agent": USER_AGENT } }) : await fromFile(url);
    const image = await tiff.getImage();
    const [tMinX, , , tMaxY] = image.getBoundingBox(),
      [resX] = image.getResolution(),
      factor = Math.round(pixel / resX);
    if (factor < 1 || Math.abs(resX * factor - pixel) > 1e-6) throw new Error(`${url}: pixel ${resX}, expected ${pixel}`);
    const noData = image.getGDALNoData();
    // The output pixels the tile covers, then the tile's own pixels under them.
    const c0 = Math.max(0, Math.round((tMinX - minX) / pixel)),
      r0 = Math.max(0, Math.round((maxY - tMaxY) / pixel)),
      c1 = Math.min(size, Math.round((tMinX + image.getWidth() * resX - minX) / pixel)),
      r1 = Math.min(size, Math.round((maxY - (tMaxY - image.getHeight() * resX)) / pixel));
    if (c1 <= c0 || r1 <= r0) return;
    const tc0 = Math.round((minX + c0 * pixel - tMinX) / resX),
      tr0 = Math.round((tMaxY - (maxY - r0 * pixel)) / resX),
      w = (c1 - c0) * factor,
      h = (r1 - r0) * factor;
    const data = (await image.readRasters({ window: [tc0, tr0, tc0 + w, tr0 + h] }))[0] as Float32Array;
    for (let r = r0; r < r1; r++)
      for (let c = c0; c < c1; c++) {
        let sum = 0,
          count = 0;
        for (let dr = 0; dr < factor; dr++)
          for (let dc = 0; dc < factor; dc++) {
            const v = data[((r - r0) * factor + dr) * w + (c - c0) * factor + dc];
            if (!Number.isFinite(v) || v === noData || v < -1000 || v > 9000) continue;
            sum += v;
            count++;
          }
        if (count) raster.values[r * size + c] = sum / count;
      }
  }
}

/** The 5 km Scottish LiDAR tiles (for example NT27SE) a window touches. */
function scottishTiles(win: Window): string[] {
  const span = win.size * SOURCE_METERS,
    names = new Set<string>();
  for (let e = Math.floor(win.minX / 5000) * 5000; e < win.minX + span; e += 5000)
    for (let n = Math.floor((win.maxY - span) / 5000) * 5000; n < win.maxY; n += 5000) {
      const tenE = Math.floor((e % 100000) / 10000),
        tenN = Math.floor((n % 100000) / 10000);
      names.add(
        `${bngLetters(e, n)}${tenE}${tenN}${(n % 10000) >= 5000 ? "N" : "S"}${(e % 10000) >= 5000 ? "E" : "W"}`
      );
    }
  return [...names];
}

/** The 1 km tiles a window touches, as [east, north] km of their south-west corners. */
function kmTiles(win: Window): [number, number][] {
  const span = win.size * SOURCE_METERS,
    tiles: [number, number][] = [];
  for (let e = Math.floor(win.minX / 1000); e * 1000 < win.minX + span; e++)
    for (let n = Math.floor((win.maxY - span) / 1000); n * 1000 < win.maxY; n++) tiles.push([e, n]);
  return tiles;
}

/** LiDAR for Scotland, one phase: its 5 km 0.5 m COGs on AWS share the names of `scottishTiles`. */
function scottishPhase(phase: number): SourceAdapter {
  return {
    project: bng,
    crs: "EPSG:27700",
    fetch: (kind, win, cache, refresh) =>
      cogMosaic(
        scottishTiles(win).map(
          name =>
            `https://srsp-open-data.s3.eu-west-2.amazonaws.com/lidar/phase-${phase}/${kind}/27700/gridded/${name}_50CM_${kind.toUpperCase()}_PHASE${phase}.tif`
        ),
        win,
        0.5,
        path.join(cache, `${kind}.f32`),
        refresh
      )
  };
}

/** swisstopo STAC: the newest 0.5 m tile of a collection for each 1 km square the window touches. */
async function swissTiles(collection: string, win: Window): Promise<string[]> {
  const span = win.size * SOURCE_METERS,
    newest = new Map<string, { year: number; href: string }>();
  for (let e = Math.floor(win.minX / 1000); e * 1000 < win.minX + span; e++)
    for (let n = Math.floor((win.maxY - span) / 1000); n * 1000 < win.maxY; n++) {
      const response = await fetch(
        `https://data.geo.admin.ch/api/stac/v0.9/collections/${collection}/items?limit=20&bbox=${swissBbox(e, n)}`,
        { headers: { "User-Agent": USER_AGENT } }
      );
      const items = (await response.json()) as {
        features: { id: string; assets: Record<string, { href: string; "eo:gsd"?: number }> }[];
      };
      for (const item of items.features) {
        const match = /_(\d{4})_(\d{4}-\d{4})$/.exec(item.id);
        if (!match || match[2] !== `${e}-${n}`) continue;
        const asset = Object.values(item.assets).find(a => a["eo:gsd"] === 0.5 && a.href.endsWith(".tif"));
        const year = Number(match[1]);
        if (asset && (newest.get(match[2])?.year ?? 0) < year) newest.set(match[2], { year, href: asset.href });
      }
    }
  return [...newest.values()].map(t => t.href);
}

/** A WGS84 box inside the 1 km LV95 square (e, n) km, by the inverse of `lv95` near its centre. */
function swissBbox(e: number, n: number): string {
  // One step of Newton on the approximate formulas is enough to land inside a 1 km square.
  let lat = 46.95 + ((n * 1000 + 500 - 1200000) / 111200),
    lon = 7.44 + ((e * 1000 + 500 - 2600000) / (111200 * Math.cos((46.95 * Math.PI) / 180)));
  for (let i = 0; i < 3; i++) {
    const [x, y] = lv95(lat, lon);
    lat += (n * 1000 + 500 - y) / 111200;
    lon += (e * 1000 + 500 - x) / (111200 * Math.cos((lat * Math.PI) / 180));
  }
  const d = 0.001;
  return [lon - d, lat - d, lon + d, lat + d].map(v => v.toFixed(6)).join(",");
}

/**
 * Environment Agency 5 km tiles: the survey search names the tiles a box touches, each a zip of one GeoTIFF, unpacked
 * into the cache. Their WCS refuses scripted reads (429); the tile service does not.
 */
async function eaTiles(product: string, win: Window, cache: string, refresh: boolean): Promise<string[]> {
  const span = win.size * SOURCE_METERS,
    files: string[] = [];
  for (let e = Math.floor(win.minX / 5000) * 5000; e < win.minX + span; e += 5000)
    for (let n = Math.floor((win.maxY - span) / 5000) * 5000; n < win.maxY; n += 5000) {
      const id = `${bngLetters(e, n)}${String(Math.floor((e % 100000) / 1000)).padStart(2, "0")}${String(Math.floor((n % 100000) / 1000)).padStart(2, "0")}`;
      const zip = path.join(cache, "ea", `${product}-${id}.zip`);
      await cached(zip, `https://environment.data.gov.uk/tiles/collections/survey/${product}/2022/1/${id}`, refresh);
      const dir = path.join(cache, "ea", `${product}-${id}`);
      if (refresh || !fs.existsSync(dir)) execFileSync("unzip", ["-o", "-q", zip, "-d", dir]);
      files.push(...fs.readdirSync(dir).filter(f => f.endsWith(".tif")).map(f => path.join(dir, f)));
    }
  return files;
}

/**
 * LGL Baden-Württemberg Open GeoData: 2 km tiles named by their south-west corner in UTM 32 km (odd eastings, even
 * northings, as the portal's grid `tiles/vts/2x2Gitter` names them), each a zip of four 1 km files: the DGM1 as XYZ
 * text (pixel centres), the DOM1 as GeoTIFF. Unpacked into the cache.
 */
async function lglTiles(product: "dgm1" | "dom1", win: Window, cache: string, refresh: boolean): Promise<string[]> {
  const span = win.size * SOURCE_METERS,
    folder = product === "dgm1" ? "dgm" : "dom1",
    files: string[] = [];
  for (let e = Math.floor((win.minX - 1000) / 2000) * 2000 + 1000; e < win.minX + span; e += 2000)
    for (let n = Math.floor((win.maxY - span) / 2000) * 2000; n < win.maxY; n += 2000) {
      const name = `${product}_32_${e / 1000}_${n / 1000}_2_bw`,
        zip = path.join(cache, "lgl", `${name}.zip`);
      await cached(zip, `https://opengeodata.lgl-bw.de/data/${folder}/${name}.zip`, refresh);
      const dir = path.join(cache, "lgl", name);
      if (refresh || !fs.existsSync(dir)) execFileSync("unzip", ["-o", "-q", zip, "-d", dir]);
      const ext = product === "dgm1" ? ".xyz" : ".tif";
      files.push(
        ...fs
          .readdirSync(dir, { recursive: true, withFileTypes: true })
          .filter(f => f.isFile() && f.name.endsWith(ext))
          .map(f => path.join(f.parentPath, f.name))
      );
    }
  return files;
}

/** Reads XYZ text files (one pixel centre a line, `pixel` apart) into one raster over the window, cached as floats. */
function xyzMosaic(files: string[], win: Window, pixel: number, file: string, refresh: boolean): Raster {
  const span = win.size * SOURCE_METERS,
    minX = Math.floor(win.minX / pixel) * pixel,
    maxY = Math.ceil(win.maxY / pixel) * pixel,
    size = Math.ceil((span + pixel) / pixel);
  const raster: Raster = { minX, maxY, pixel, width: size, height: size, values: new Float32Array(size * size).fill(Number.NaN) };
  if (!refresh && fs.existsSync(file)) {
    const bytes = fs.readFileSync(file);
    raster.values = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    return raster;
  }
  for (const xyz of files)
    for (const line of fs.readFileSync(xyz, "utf8").split("\n")) {
      const [x, y, z] = line.trim().split(/\s+/).map(Number);
      if (!Number.isFinite(z) || z < -1000 || z > 9000) continue;
      const col = Math.round((x - minX) / pixel - 0.5),
        row = Math.round((maxY - y) / pixel - 0.5);
      if (col >= 0 && row >= 0 && col < size && row < size) raster.values[row * size + col] = z;
    }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(raster.values.buffer));
  return raster;
}

/**
 * Land Salzburg ALS: one zip a municipality (its number in `sourceTiles`) holding a single GeoTIFF of the whole
 * municipality, near 1 GB packed, so it comes down in parallel ranges and is unpacked into the cache.
 */
async function salzburgTiles(kind: "DGM" | "DOM", castle: CastleEntry, cache: string, refresh: boolean): Promise<string[]> {
  const files: string[] = [];
  for (const municipality of castle.sourceTiles ?? []) {
    const name = `${municipality}_${kind}_tif`,
      zip = path.join(cache, "salzburg", `${name}.zip`);
    await cachedParallel(zip, `https://static.salzburg.gv.at/sagisdaten_download/SAGIS_DATEN/ALS/${name}.zip`, refresh);
    const dir = path.join(cache, "salzburg", name);
    if (refresh || !fs.existsSync(dir)) execFileSync("unzip", ["-o", "-q", zip, "-d", dir]);
    files.push(...fs.readdirSync(dir).filter((f: string) => f.endsWith(".tif")).map((f: string) => path.join(dir, f)));
  }
  if (!files.length) throw new Error(`${castle.id}: salzburg-als needs sourceTiles (municipality numbers)`);
  return files;
}

/**
 * ÚGKK SR ALS, 2nd cycle (DMR 6.0 and DMP 2.0 at 0.5 m): one ZIP a lot (its number in `sourceTiles`), 7–14 GB, holding
 * one tiled GeoTIFF of the lot in ETRS89-TM34 with Baltic heights (Bpv). The TIFF is deflated inside the ZIP, so it cannot
 * be read by ranges: only its own entry is fetched (in parallel ranges) and unpacked into the cache.
 */
async function slovakTiles(kind: "DMR6" | "DMP2", castle: CastleEntry, cache: string, refresh: boolean): Promise<string[]> {
  const files: string[] = [];
  for (const lot of castle.sourceTiles ?? []) {
    const name = `LOT${lot}_${kind}_etrs89_tm34`,
      tif = path.join(cache, "slovakia", `${name}.tif`);
    await cachedZipEntry(
      tif,
      `https://opendata.skgeodesy.sk/static/LLS/2_cyklus/LOT${lot}/${name}.zip`,
      /\.tif$/,
      refresh
    );
    files.push(tif);
  }
  if (!files.length) throw new Error(`${castle.id}: slovakia-als needs sourceTiles (lot numbers)`);
  return files;
}

/**
 * Slovenia's CLSS 2023–2025 (GURS): 1 km tiles named by their south-west corner in D96/TM km, under the survey
 * area's folder (`sourceTiles`, for example `04-jesenice`). The DMR and DMP are LAZ files of a 0.5 m grid of points
 * (pixel centres), read with laz-perf into one raster over the window, cached as floats.
 */
async function sloveniaRaster(
  kind: "dmr" | "dmp",
  win: Window,
  cache: string,
  refresh: boolean,
  castle: CastleEntry
): Promise<Raster> {
  const pixel = 0.5,
    span = win.size * SOURCE_METERS,
    minX = Math.floor(win.minX / pixel) * pixel,
    maxY = Math.ceil(win.maxY / pixel) * pixel,
    size = Math.ceil((span + pixel) / pixel),
    file = path.join(cache, `${kind === "dmr" ? "dtm" : "dsm"}.f32`);
  const raster: Raster = { minX, maxY, pixel, width: size, height: size, values: new Float32Array(size * size).fill(Number.NaN) };
  if (!refresh && fs.existsSync(file)) {
    const bytes = fs.readFileSync(file);
    raster.values = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    return raster;
  }
  const area = castle.sourceTiles?.[0];
  if (!area) throw new Error(`${castle.id}: slovenia-clss needs sourceTiles (the survey area's folder)`);
  const { createLazPerf } = await import("laz-perf");
  const laz = await createLazPerf();
  for (let e = Math.floor(win.minX / 1000); e * 1000 < win.minX + span; e++)
    for (let n = Math.floor((win.maxY - span) / 1000); n * 1000 < win.maxY; n++) {
      const name = `${kind.toUpperCase()}_${e}_${n}.laz`;
      const bytes = await cached(
        path.join(cache, "slovenia", name),
        `https://assets.flycom.si/clss/raw/${area}/zls/${kind}/${name}`,
        refresh
      );
      // LAS 1.x header: point data offset, format and length, count, then scale and offset of x, y, z.
      const length = bytes.readUInt16LE(105),
        count = bytes.readUInt32LE(107) || Number(bytes.readBigUInt64LE(247));
      const [sx, sy, sz, ox, oy, oz] = [131, 139, 147, 155, 163, 171].map(at => bytes.readDoubleLE(at));
      const input = laz._malloc(bytes.length),
        point = laz._malloc(length);
      laz.HEAPU8.set(bytes, input);
      const reader = new laz.LASZip();
      try {
        reader.open(input, bytes.length);
        for (let i = 0; i < count; i++) {
          reader.getPoint(point);
          const view = new DataView(laz.HEAPU8.buffer, point, 12);
          const x = view.getInt32(0, true) * sx + ox,
            y = view.getInt32(4, true) * sy + oy,
            z = view.getInt32(8, true) * sz + oz;
          const col = Math.round((x - minX) / pixel - 0.5),
            row = Math.round((maxY - y) / pixel - 0.5);
          if (col >= 0 && row >= 0 && col < size && row < size && z > -1000 && z < 9000) raster.values[row * size + col] = z;
        }
      } finally {
        reader.delete();
        laz._free(input);
        laz._free(point);
      }
    }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(raster.values.buffer));
  return raster;
}

/** Slovenian D96/TM (EPSG:3794): transverse Mercator on GRS80 (ETRS89, taken as WGS84 here). */
const d96tm = (lat: number, lon: number) =>
  transverseMercator(lat, lon, 6378137, 1 / 298.257222101, 0, 15, 0.9999, 500000, -5000000);

/**
 * Spain's national 5 m DTM (IGN WCS): the window grown to whole 5 m cells, as an ArcGrid. The service's GeoTIFF rounds
 * heights to whole metres, which would terrace every slope; the ArcGrid keeps millimetres.
 */
async function fetchIgnSpain(win: Window, cache: string, refresh: boolean): Promise<Raster> {
  const pixel = 5,
    span = win.size * SOURCE_METERS,
    minX = Math.floor(win.minX / pixel) * pixel,
    maxX = Math.ceil((win.minX + span) / pixel) * pixel,
    minY = Math.floor((win.maxY - span) / pixel) * pixel,
    maxY = Math.ceil(win.maxY / pixel) * pixel;
  const url =
    "https://servicios.idee.es/wcs-inspire/mdt?service=WCS&version=2.0.1&request=GetCoverage" +
    `&CoverageId=Elevacion25830_5&subset=x(${minX},${maxX})&subset=y(${minY},${maxY})&format=ArcGrid`;
  const text = (await cached(path.join(cache, "dtm.asc"), url, refresh)).toString("latin1");
  // The grid comes inside a multipart body: MIME headers, the ArcGrid header, its rows, a closing boundary.
  const field = (name: string) => Number(new RegExp(`^${name}\\s+(\\S+)`, "im").exec(text)?.[1]);
  const width = field("ncols"),
    height = field("nrows"),
    noData = field("NODATA_value");
  if (width !== (maxX - minX) / pixel || height !== (maxY - minY) / pixel || field("cellsize") !== pixel)
    throw new Error(`IGN Spain: ${width}×${height} cells of ${field("cellsize")} m, expected ${(maxX - minX) / pixel}`);
  if (Math.abs(field("xllcorner") - minX) > 0.01 || Math.abs(field("yllcorner") - minY) > 0.01)
    throw new Error(`IGN Spain: grid starts at ${field("xllcorner")}, ${field("yllcorner")}, expected ${minX}, ${minY}`);
  const rows = text.split(/\r?\n/).filter(line => /^\s*-?\d/.test(line));
  const heights = rows.join(" ").trim().split(/\s+/).map(Number);
  if (heights.length !== width * height) throw new Error(`IGN Spain: ${heights.length} heights for ${width}×${height}`);
  const values = Float32Array.from(heights, v => (v === noData || v < -1000 || v > 9000 ? Number.NaN : v));
  return { minX, maxY, pixel, width, height, values };
}

/** UTM zone of a longitude; Japan's castles lie in 52 to 54 (JGD2011 is WGS84 within a metre). */
const utmZone = (lon: number) => Math.floor((lon + 180) / 6) + 1;
const GSI_ZOOM = 17;

/**
 * GSI elevation tiles DEM1A (z 17, about 1 m, ground only), resampled from Web Mercator to the castle's UTM zone. The
 * decoding is the one GSI gives (maps.gsi.go.jp/development/demtile.html): 0.01 m steps, 2^23 is no data.
 */
async function fetchGsi(castle: CastleEntry, win: Window, cache: string, refresh: boolean): Promise<Raster> {
  const zone = utmZone(castle.center[1]),
    span = win.size * SOURCE_METERS,
    side = 256 * 2 ** GSI_ZOOM;
  /** The projected point's latitude and longitude, by Newton steps from the castle. */
  const inverse = (x: number, y: number): [number, number] => {
    let [lat, lon] = castle.center;
    for (let i = 0; i < 6; i++) {
      const [e, n] = utm(lat, lon, zone),
        d = 1e-4,
        [eLat, nLat] = utm(lat + d, lon, zone),
        [eLon, nLon] = utm(lat, lon + d, zone),
        a = (eLat - e) / d,
        b = (eLon - e) / d,
        c = (nLat - n) / d,
        f = (nLon - n) / d,
        det = a * f - b * c;
      lat += ((x - e) * f - b * (y - n)) / det;
      lon += (a * (y - n) - (x - e) * c) / det;
    }
    return [lat, lon];
  };
  const pixelOf = (x: number, y: number): [number, number] => {
    const [lat, lon] = inverse(x, y),
      phi = (lat * Math.PI) / 180;
    return [((lon + 180) / 360) * side, ((1 - Math.asinh(Math.tan(phi)) / Math.PI) / 2) * side];
  };
  // The mapping bends by centimetres over a frame: it is worked out every 50 m and is straight between.
  const step = 50,
    nodes = Math.ceil(span / step) + 1,
    grid = Array.from({ length: nodes * nodes }, (_, i) =>
      pixelOf(win.minX + (i % nodes) * step, win.maxY - Math.floor(i / nodes) * step)
    );
  const tiles = new Map<string, Buffer>(),
    xs = grid.map(p => p[0]),
    ys = grid.map(p => p[1]);
  const wanted: [number, number][] = [];
  for (let tx = Math.floor((Math.min(...xs) - 1) / 256); tx <= Math.floor((Math.max(...xs) + 1) / 256); tx++)
    for (let ty = Math.floor((Math.min(...ys) - 1) / 256); ty <= Math.floor((Math.max(...ys) + 1) / 256); ty++)
      wanted.push([tx, ty]);
  // A few small tiles at a time.
  for (let i = 0; i < wanted.length; i += 6)
    await Promise.all(
      wanted.slice(i, i + 6).map(async ([tx, ty]) => {
        const bytes = await cached(
          path.join(cache, `${GSI_ZOOM}-${tx}-${ty}.png`),
          `https://cyberjapandata.gsi.go.jp/xyz/dem1a_png/${GSI_ZOOM}/${tx}/${ty}.png`,
          refresh
        );
        tiles.set(`${tx}:${ty}`, PNG.sync.read(bytes).data);
      })
    );
  const heightAt = (px: number, py: number): number => {
    const data = tiles.get(`${Math.floor(px / 256)}:${Math.floor(py / 256)}`)!,
      i = ((py % 256) * 256 + (px % 256)) * 4,
      v = data[i] * 65536 + data[i + 1] * 256 + data[i + 2];
    return v === 8388608 ? Number.NaN : (v < 8388608 ? v : v - 16777216) * 0.01;
  };
  const values = new Float32Array(win.size * win.size);
  for (let row = 0; row < win.size; row++)
    for (let col = 0; col < win.size; col++) {
      const gx = ((col + 0.5) * SOURCE_METERS) / step,
        gy = ((row + 0.5) * SOURCE_METERS) / step,
        q = Math.min(nodes - 2, Math.floor(gx)),
        r = Math.min(nodes - 2, Math.floor(gy)),
        t = gx - q,
        u = gy - r,
        at = (k: 0 | 1) =>
          (grid[r * nodes + q][k] * (1 - t) + grid[r * nodes + q + 1][k] * t) * (1 - u) +
          (grid[(r + 1) * nodes + q][k] * (1 - t) + grid[(r + 1) * nodes + q + 1][k] * t) * u,
        fx = at(0) - 0.5,
        fy = at(1) - 0.5,
        x0 = Math.floor(fx),
        y0 = Math.floor(fy),
        tx = fx - x0,
        ty = fy - y0;
      values[row * win.size + col] =
        (heightAt(x0, y0) * (1 - tx) + heightAt(x0 + 1, y0) * tx) * (1 - ty) +
        (heightAt(x0, y0 + 1) * (1 - tx) + heightAt(x0 + 1, y0 + 1) * tx) * ty;
    }
  return { minX: win.minX, maxY: win.maxY, pixel: SOURCE_METERS, width: win.size, height: win.size, values };
}

const ADAPTERS: Record<string, SourceAdapter> = {
  "gsi-dem1a": {
    project: (lat, lon) => utm(lat, lon, utmZone(lon)),
    crs: "JGD2011 / UTM zone of the castle's longitude (52 to 54)",
    groundOnly: true,
    fetch: (_kind, win, cache, refresh, castle) => fetchGsi(castle, win, cache, refresh)
  },
  "ign-es-mdt05": {
    project: (lat, lon) => utm(lat, lon, 30),
    crs: "EPSG:25830",
    groundOnly: true,
    fetch: (_kind, win, cache, refresh) => fetchIgnSpain(win, cache, refresh)
  },
  "slovenia-clss": {
    project: d96tm,
    crs: "EPSG:3794",
    fetch: (kind, win, cache, refresh, castle) => sloveniaRaster(kind === "dtm" ? "dmr" : "dmp", win, cache, refresh, castle)
  },
  "slovakia-als": {
    project: (lat, lon) => utm(lat, lon, 34),
    crs: "EPSG:3046",
    fetch: async (kind, win, cache, refresh, castle) => {
      const file = path.join(cache, `${kind}.f32`),
        reuse = !refresh && fs.existsSync(file);
      return cogMosaic(
        reuse ? [] : await slovakTiles(kind === "dtm" ? "DMR6" : "DMP2", castle, cache, refresh),
        win,
        0.5,
        file,
        refresh
      );
    }
  },
  "salzburg-als": {
    project: mgiM31,
    crs: "EPSG:31258",
    fetch: async (kind, win, cache, refresh, castle) => {
      const file = path.join(cache, `${kind}.f32`),
        reuse = !refresh && fs.existsSync(file);
      return cogMosaic(
        reuse ? [] : await salzburgTiles(kind === "dtm" ? "DGM" : "DOM", castle, cache, refresh),
        win,
        1,
        file,
        refresh
      );
    }
  },
  "lgl-bw": {
    project: (lat, lon) => utm(lat, lon, 32),
    crs: "EPSG:25832",
    fetch: async (kind, win, cache, refresh) => {
      const file = path.join(cache, `${kind}.f32`),
        reuse = !refresh && fs.existsSync(file);
      if (kind === "dtm") return xyzMosaic(reuse ? [] : await lglTiles("dgm1", win, cache, refresh), win, 1, file, refresh);
      return cogMosaic(reuse ? [] : await lglTiles("dom1", win, cache, refresh), win, 1, file, refresh);
    }
  },
  "ea-lidar": {
    project: bng,
    crs: "EPSG:27700",
    fetch: async (kind, win, cache, refresh) =>
      cogMosaic(
        await eaTiles(kind === "dtm" ? "lidar_composite_dtm" : "lidar_composite_last_return_dsm", win, cache, refresh),
        win,
        1,
        path.join(cache, `${kind}.f32`),
        refresh
      )
  },
  "andalucia-lidar": {
    project: (lat, lon) => utm(lat, lon, 30),
    crs: "EPSG:25830",
    // REDIAM's public share of the 2020–21 PNOA-LiDAR of Andalusia: one 1 m COG of the whole region per model, read
    // by HTTP ranges. Its DTM declares 255 as no-data, so a ground exactly 255 m high would be filled as a hole.
    fetch: (kind, win, cache, refresh) =>
      cogMosaic(
        [
          "https://portalrediam.cica.es/descargas/public.php/dav/files/mxHMWXyHfrCxyNK/01_CARACTERIZACION_TERRITORIO/" +
            "07_BASES_REF_ELEV/01_ELEVACIONES/01_PROYECTOS_REGIONALES/2020_AND_PNOA_LIDAR_V226_el/InfGeografica/InfRaster/" +
            `${kind === "dtm" ? "MDT" : "MDS"}/ETRS89_h30_Horto/COG/Mos_1m/Mos_${kind === "dtm" ? "MDT" : "MDS"}_1m_COG.tif`
        ],
        win,
        1,
        path.join(cache, `${kind}.f32`),
        refresh
      )
  },
  "bavaria-ldbv": {
    project: (lat, lon) => utm(lat, lon, 32),
    crs: "EPSG:25832",
    // Bavaria's open data: 1 km tiles named by their south-west corner in km, the DGM1 (1 m, LiDAR) and the DOM20
    // (20 cm surface from aerial images, averaged to 1 m here).
    fetch: (kind, win, cache, refresh) =>
      cogMosaic(
        kmTiles(win).map(([e, n]) =>
          kind === "dtm"
            ? `https://download1.bayernwolke.de/a/dgm/dgm1/${e}_${n}.tif`
            : `https://download1.bayernwolke.de/a/dom20/DOM/32${e}_${n}_20_DOM.tif`
        ),
        win,
        1,
        path.join(cache, `${kind}.f32`),
        refresh
      )
  },
  "scotland-phase4": scottishPhase(4),
  "scotland-phase5": scottishPhase(5),
  "wales-lidar": {
    project: bng,
    crs: "EPSG:27700",
    fetch: (kind, win, cache, refresh) =>
      cogMosaic(
        [`https://dmwproductionblob.blob.core.windows.net/cogs/lidar/wales_${kind}_32bit_cog.tif`],
        win,
        1,
        path.join(cache, `${kind}.f32`),
        refresh
      )
  },
  swissalti3d: {
    project: lv95,
    crs: "EPSG:2056",
    fetch: async (kind, win, cache, refresh) =>
      cogMosaic(
        fs.existsSync(path.join(cache, `${kind}.f32`)) && !refresh
          ? []
          : await swissTiles(kind === "dtm" ? "ch.swisstopo.swissalti3d" : "ch.swisstopo.swisssurface3d-raster", win),
        win,
        0.5,
        path.join(cache, `${kind}.f32`),
        refresh
      )
  },
  "ign-lidar-hd": {
    project: lambert93,
    crs: "EPSG:2154",
    fetch: (kind, win, cache, refresh) => fetchIgn(kind === "dtm" ? "MNT" : "MNS", win, cache, refresh)
  },
  ahn4: {
    project: (lat, lon) => utm(lat, lon, 32),
    crs: "EPSG:25832",
    fetch: fetchAhn
  }
};

// --- Raster work -------------------------------------------------------------------------------------------------

/** Fills each hole (4-connected run of NaN) with the lowest height on its rim: water at its shore, a house at its
 * foot. Returns the holes (1 where the source had no height). */
function fillHoles(r: Raster): Uint8Array {
  const { width: w, height: h, values } = r;
  const seen = new Uint8Array(w * h);
  const stack: number[] = [],
    hole: number[] = [];
  for (let start = 0; start < values.length; start++) {
    if (!Number.isNaN(values[start]) || seen[start]) continue;
    let rim = Number.POSITIVE_INFINITY;
    stack.push(start);
    seen[start] = 1;
    hole.length = 0;
    while (stack.length) {
      const i = stack.pop()!;
      hole.push(i);
      const x = i % w,
        y = (i - x) / w;
      for (const [nx, ny] of [
        [x - 1, y],
        [x + 1, y],
        [x, y - 1],
        [x, y + 1]
      ]) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (!Number.isNaN(values[j])) rim = Math.min(rim, values[j]);
        else if (!seen[j]) {
          seen[j] = 1;
          stack.push(j);
        }
      }
    }
    if (!Number.isFinite(rim)) throw new Error("raster has no heights");
    for (const i of hole) values[i] = rim;
  }
  return seen;
}

const share = (mask: Uint8Array) => mask.reduce((sum, v) => sum + v, 0) / mask.length;

/** A raster read in the frame's local metres (+y north) round the frame's centre in the source system. */
function localRaster(r: Raster, holes: Uint8Array, center: [number, number]): LocalRaster {
  return {
    at: (x, y) => sample(r, center[0] + x, center[1] + y),
    hole: (x, y) => {
      const c = Math.floor((center[0] + x - r.minX) / r.pixel),
        row = Math.floor((r.maxY - center[1] - y) / r.pixel);
      return c >= 0 && row >= 0 && c < r.width && row < r.height && holes[row * r.width + c] === 1;
    },
    pixel: r.pixel,
    west: r.minX - center[0],
    north: r.maxY - center[1],
    width: r.width,
    height: r.height
  };
}

/** Bilinear height at a projected point (pixel centres at half-pixel offsets). */
function sample(r: Raster, x: number, y: number): number {
  const fx = Math.min(r.width - 1, Math.max(0, (x - r.minX) / r.pixel - 0.5)),
    fy = Math.min(r.height - 1, Math.max(0, (r.maxY - y) / r.pixel - 0.5));
  const x0 = Math.min(r.width - 2, Math.floor(fx)),
    y0 = Math.min(r.height - 2, Math.floor(fy));
  const tx = fx - x0,
    ty = fy - y0,
    v = r.values,
    i = y0 * r.width + x0;
  return (
    (v[i] * (1 - tx) + v[i + 1] * tx) * (1 - ty) + (v[i + r.width] * (1 - tx) + v[i + r.width + 1] * tx) * ty
  );
}

function writePng(file: string, size: number, gray: (col: number, row: number) => number): void {
  const png = new PNG({ width: size, height: size });
  for (let row = 0; row < size; row++)
    for (let col = 0; col < size; col++) {
      const g = Math.max(0, Math.min(255, Math.round(gray(col, row)))),
        o = (row * size + col) * 4;
      png.data[o] = png.data[o + 1] = png.data[o + 2] = g;
      png.data[o + 3] = 255;
    }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, PNG.sync.write(png));
}

/** Hillshade (sun from the north-west, 45° up) and DSM − DTM (0–30 m, black to white) over the frame, north up. */
function writeImages(id: string, dtm: Raster, dsm: Raster | undefined, center: [number, number], frameMeters: number): void {
  const size = Math.round(frameMeters / SOURCE_METERS),
    left = center[0] - frameMeters / 2,
    top = center[1] + frameMeters / 2;
  const at = (r: Raster, col: number, row: number) =>
    sample(r, left + (col + 0.5) * SOURCE_METERS, top - (row + 0.5) * SOURCE_METERS);
  const zenith = Math.PI / 4,
    azimuth = (315 * Math.PI) / 180;
  writePng(path.join(IMAGE_DIR, id, "dtm-hillshade.png"), size, (col, row) => {
    const dx = (at(dtm, col + 1, row) - at(dtm, col - 1, row)) / (2 * SOURCE_METERS),
      dy = (at(dtm, col, row - 1) - at(dtm, col, row + 1)) / (2 * SOURCE_METERS);
    const slope = Math.atan(Math.hypot(dx, dy)),
      aspect = Math.atan2(dy, -dx);
    const shade =
      Math.cos(zenith) * Math.cos(slope) + Math.sin(zenith) * Math.sin(slope) * Math.cos(azimuth - Math.PI / 2 + aspect);
    return 255 * Math.max(0, shade);
  });
  if (!dsm) return;
  writePng(path.join(IMAGE_DIR, id, "ndsm.png"), size, (col, row) =>
    ((at(dsm, col, row) - at(dtm, col, row)) / 30) * 255
  );
}

function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0 || 1;
}

const sha256 = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");

// --- Main ----------------------------------------------------------------------------------------------------------

async function bake(castle: CastleEntry, refresh: boolean): Promise<void> {
  const adapter = ADAPTERS[castle.source];
  if (!adapter) throw new Error(`${castle.id}: source ${castle.source} is not done yet`);
  const projected = adapter.project(castle.center[0], castle.center[1]);
  const center: [number, number] = [
    projected[0] + (castle.frameOffsetMeters?.[0] ?? 0),
    projected[1] + (castle.frameOffsetMeters?.[1] ?? 0)
  ];
  const win = windowFor(center, castle.frameMeters),
    cache = path.join(CACHE_DIR, castle.id);
  const dtm = await adapter.fetch("dtm", win, cache, refresh, castle),
    // Without a surface model the ground stands in for it: DSM − DTM is 0 everywhere.
    dsm = adapter.groundOnly
      ? { ...dtm, values: dtm.values.slice() }
      : await adapter.fetch("dsm", win, cache, refresh, castle);
  const dtmHoles = fillHoles(dtm),
    dsmHoles = fillHoles(dsm),
    filledDtm = share(dtmHoles),
    filledDsm = share(dsmHoles);

  const columns = Math.round(castle.frameMeters / castle.spacingMeters) + 1,
    half = castle.frameMeters / 2;
  const elevationsMeters: number[] = new Array(columns * columns);
  for (let row = 0; row < columns; row++)
    for (let col = 0; col < columns; col++) {
      // Row 0 is the frame's south edge (local -y): the lattice counts its rows from its origin.
      const h = sample(dtm, center[0] - half + col * castle.spacingMeters, center[1] - half + row * castle.spacingMeters);
      elevationsMeters[row * columns + col] = Math.round(h * 10) / 10 || 0;
    }
  const lattice: VectorReliefLatticePart = {
    kind: "lattice",
    origin: [-half, -half],
    spacingMeters: castle.spacingMeters,
    columns,
    rows: columns,
    elevationsMeters
  };

  const doc = createVectorDocument(`castle-reference:${castle.id}`, castle.frameMeters);
  doc.site = {
    kind: "synthetic",
    id: `castle-reference:${castle.id}`,
    revision: 0,
    transform: { originMapUnits: [0, 0], metersPerMapUnit: 1, localAxes: "east-north" },
    center: [0, 0],
    domain: [],
    water: [],
    fixedPaths: [],
    crossings: []
  };
  const lows = elevationsMeters.reduce((m, v) => Math.min(m, v), Number.POSITIVE_INFINITY),
    highs = elevationsMeters.reduce((m, v) => Math.max(m, v), Number.NEGATIVE_INFINITY);
  doc.context.terrainSummary = {
    archetype: TERRAIN_OF[castle.archetype],
    reliefClass: reliefClassOf(highs - lows),
    minElevationMeters: lows,
    maxElevationMeters: highs,
    riverCount: 0,
    lakeCount: 0,
    hasCoast: false
  };
  doc.environment = {
    features: {},
    hidden: [],
    relief: {
      version: 1,
      source: "settings",
      seed: hashSeed(`castle-reference:${castle.id}`),
      channelMode: "follow-heightmap",
      shoreMode: "heightmap-level",
      waterLevels: {},
      parts: [lattice],
      earthworks: []
    }
  };
  doc.revision++;
  assertVectorDocument(doc);

  const partsFile = path.join(OUT_DIR, `${castle.id}.parts.json`);
  let built = doc,
    report: unknown;
  if (fs.existsSync(partsFile)) {
    const parts = JSON.parse(fs.readFileSync(partsFile, "utf8")) as CastleParts;
    const laid = layCastleParts(doc, parts, localRaster(dtm, dtmHoles, center), localRaster(dsm, dsmHoles, center));
    built = laid.doc;
    report = laid.report;
    const violations = detectWallWaterViolations(built, WALL_WATER_DEPTH_METERS);
    if (violations.length) throw new Error(`${castle.id}: walls over water ${JSON.stringify(violations).slice(0, 400)}`);
  }
  built.revision++;
  if (process.env.CASTLE_DEBUG) fs.writeFileSync(process.env.CASTLE_DEBUG, JSON.stringify(built));
  assertVectorDocument(built);
  const doc2 = built;

  const text = `${JSON.stringify(doc2)}\n`;
  fs.writeFileSync(path.join(OUT_DIR, `${castle.id}.json`), text);
  writeImages(castle.id, dtm, adapter.groundOnly ? undefined : dsm, center, castle.frameMeters);
  if (report) {
    const parts = JSON.parse(fs.readFileSync(partsFile, "utf8")) as CastleParts,
      h = castle.frameMeters / 2;
    writePartsImage(
      path.join(IMAGE_DIR, castle.id, "parts.png"),
      path.join(IMAGE_DIR, castle.id, "dtm-hillshade.png"),
      castle.frameMeters,
      doc2,
      parts.view ?? [-h, -h, h, h],
      parts.view ? 3 : 1
    );
  }

  castle.baked = {
    date: new Date().toISOString().slice(0, 10),
    crs: adapter.crs,
    frameCenter: center.map(v => Math.round(v * 10) / 10),
    lattice: `${columns}×${columns}`,
    elevationMeters: [lows, highs],
    filledShare: {
      dtm: Math.round(filledDtm * 1000) / 1000,
      ...(adapter.groundOnly ? {} : { dsm: Math.round(filledDsm * 1000) / 1000 })
    },
    ...(report ? { parts: report } : {}),
    documentBytes: Buffer.byteLength(text),
    documentSha256: sha256(text),
    // The downloads: raw rasters at the top, tile zips (Environment Agency, LGL, Salzburg) and LAZ tiles (Slovenia).
    sourceSha256: Object.fromEntries(
      fs
        .readdirSync(cache, { recursive: true, withFileTypes: true })
        .filter(f => f.isFile() && (f.parentPath === cache || f.name.endsWith(".zip") || f.name.endsWith(".laz")))
        .map(f => {
          const file = path.relative(cache, path.join(f.parentPath, f.name));
          return [file, sha256(fs.readFileSync(path.join(cache, file)))];
        })
    )
  };
  console.log(
    `${castle.id}: ${columns}×${columns} lattice, ${lows}–${highs} m, holes filled DTM ${(filledDtm * 100).toFixed(1)}% ` +
      `DSM ${(filledDsm * 100).toFixed(1)}%, ${(Buffer.byteLength(text) / 1e6).toFixed(2)} MB`
  );
}

async function main(): Promise<void> {
  const args = process.argv.slice(2),
    ids = args.flatMap((arg, i) => (arg === "--castle" ? [args[i + 1]] : [])),
    refresh = args.includes("--refresh");
  if (!ids.length) throw new Error("usage: --castle <id> [--castle <id>] [--refresh]");
  const index = JSON.parse(fs.readFileSync(INDEX, "utf8")) as CastleIndex;
  for (const id of ids) {
    const castle = index.castles.find(c => c.id === id);
    if (!castle) throw new Error(`unknown castle ${id}`);
    await bake(castle, refresh);
  }
  fs.writeFileSync(INDEX, `${JSON.stringify(index, null, 2)}\n`);
}

await main();
