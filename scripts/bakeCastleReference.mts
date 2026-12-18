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
import { fromArrayBuffer } from "geotiff";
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
  const tiff = await fromArrayBuffer(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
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
  fetch: (kind: "dtm" | "dsm", win: Window, cache: string, refresh: boolean) => Promise<Raster>;
}

const ADAPTERS: Record<string, SourceAdapter> = {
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
function writeImages(id: string, dtm: Raster, dsm: Raster, center: [number, number], frameMeters: number): void {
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
  const dtm = await adapter.fetch("dtm", win, cache, refresh),
    dsm = await adapter.fetch("dsm", win, cache, refresh);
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
  assertVectorDocument(built);
  const doc2 = built;

  const text = `${JSON.stringify(doc2)}\n`;
  fs.writeFileSync(path.join(OUT_DIR, `${castle.id}.json`), text);
  writeImages(castle.id, dtm, dsm, center, castle.frameMeters);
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
    filledShare: { dtm: Math.round(filledDtm * 1000) / 1000, dsm: Math.round(filledDsm * 1000) / 1000 },
    ...(report ? { parts: report } : {}),
    documentBytes: Buffer.byteLength(text),
    documentSha256: sha256(text),
    sourceSha256: Object.fromEntries(
      fs.readdirSync(cache).map(file => [file, sha256(fs.readFileSync(path.join(cache, file)))])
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
