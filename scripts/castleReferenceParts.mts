/**
 * The water, walls and structures of a reference castle (docs/plan/ce-meshless-real-castle-references.md §5.2, R2),
 * laid on the document `bakeCastleReference.mts` builds from the castle's `<id>.parts.json`.
 *
 * - Water comes from the source rasters: `no-return` takes the ground where neither the DTM nor the DSM has a return
 *   (LiDAR finds no ground on water), `below` the ground at or below a given level joined in large runs. `traced`
 *   takes hand-traced outlines, for sources that span water with a sloping surface between the banks (IGN's MNT over
 *   a river). The ground under the water is lowered by `depthMeters`, since LiDAR does not see the bed.
 * - Walls are traced by hand from the DSM − DTM image and the hillshade, in local metres (+y north): closed curtain
 *   walls (`role: "wall"`) with their circuits and gates. A gate takes a short road across its wall.
 * - Retaining walls stop level with the ground they hold (`retainingWalls`), drawn as massing.
 * - Dry bridges over a ditch or a valley (`dryBridges`), each on a road of its own at the deck's height.
 * - Structures (keep, towers, halls) are traced footprints drawn as massing (`display.provenance: "massing"`), as high
 *   as the DSM − DTM inside them unless the file gives a height.
 * - `buildings: "no-return-ground"` adds the houses a LiDAR source left as holes in the DTM but not in the DSM;
 *   `"planar-roofs"` the ground at least 2.5 m under a smooth DSM (roofs are planes, tree crowns are rough), for
 *   sources whose DTM is filled under buildings.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import { createVectorGate, rebuildRoadGraph, setWallCircuit } from "../src/city-editor/generators/vector/editing/network";
import { nearestRoadAnchor, validateGateGeometry } from "../src/city-editor/generators/vector/geometry/network";
import { withDeferredValidation } from "../src/city-editor/generators/vector/validation/document";
import { SHOW_CASTLES } from "../src/buildings/fortresses/showCastles";
import { showCastlePlacement } from "../src/city-editor/generators/vector/showCastles";
import type { HeightmapGrid } from "../src/city-editor/generators/vector/terrain/heightmapEngine";
import { extractWaterPolygonsFromCellMask } from "../src/city-editor/generators/vector/terrain/heightmapHydrology";
import type { Point } from "../src/city-editor/types/primitives";
import type { VectorCityDocument, VectorPath, VectorPlacement } from "../src/city-editor/types/vector/document";
import type { VectorReliefLatticePart } from "../src/city-editor/types/vector/relief";

const require = createRequire(import.meta.url);
const { PNG } = require("pngjs");

export type CastleWater =
  | { method: "no-return"; minAreaMeters2: number; depthMeters: number }
  | {
      method: "below";
      levelMeters: number;
      minAreaMeters2: number;
      depthMeters: number;
      /** Only the ground inside these outlines (a basin among lower ground elsewhere in the frame). */
      polygons?: Point[][];
    }
  | { method: "traced"; levelMeters: number; polygons: Point[][]; minAreaMeters2: number; depthMeters: number };

/**
 * Remove a bridge deck or overpass that the source LiDAR DTM kept as ground, by interpolating the
 * unobstructed cross-sections at `from` and `to` across the span and lowering only higher lattice points.
 */
export interface CastleTerrainCut {
  note?: string;
  from: Point;
  to: Point;
  halfWidthMeters: number;
}

export interface CastleParts {
  /** Bridges/overpasses baked into the source DTM that should be cut back to the pass-through floor. */
  terrainCuts?: CastleTerrainCut[];
  /** One way of finding the water, or several (the first that wets a lattice point holds it). */
  water?: CastleWater | CastleWater[];
  buildings?: "no-return-ground" | "planar-roofs";
  /**
   * Only the houses inside this box ([west, south, east, north], local metres), or inside the walls' rings
   * (`"walls"`, for a hilltop whose wooded slopes would be read as roofs); absent: the whole frame.
   */
  buildingsWithin?: [number, number, number, number] | "walls";
  walls?: {
    id: string;
    points: Point[];
    halfWidthMeters: number;
    parent?: string;
    /** `false`: the wall ends where other works take over (a retaining wall, a castle), so it makes no circuit. */
    closed?: false;
    /** A gate on the wall segment whose middle is nearest `near`. */
    gates?: { near: Point; widthMeters: number; reachMeters?: number }[];
  }[];
  /**
   * Walls that hold ground up and stop level with it: each stretch stands on the low ground outside and its top is the
   * ground `insetMeters` in from the line, on the right of the way the points run. CE's own walls stand a fixed height
   * over their ground, so these are massing. The terrain keeps its heights. `levelMeters` is the level of the ground
   * held, where the lattice rounds its brink off: no stretch stops below it.
   */
  retainingWalls?: { id: string; points: Point[]; halfWidthMeters: number; insetMeters: number; levelMeters?: number }[];
  /**
   * Bridges over a ditch or a valley (docs/plan/ce-meshless-dry-bridge.md): `road` runs over them, and `from` and `to`
   * on it are the deck's ends, `deckMeters` its walking surface there.
   */
  dryBridges?: {
    id: string;
    road: Point[];
    from: Point;
    to: Point;
    deckMeters: [number, number];
    widthMeters: number;
    structure: "stone" | "timber";
  }[];
  /**
   * The castle as its Blender-built model (docs/plan/ce-meshless-show-castles.md), in place of `structures`: its origin
   * in local metres, on its court's ground, and its front's turn from south.
   */
  showCastle?: { id: string; position: Point; facingDegrees: number };
  structures?: {
    id: string;
    kind: "landmark" | "facility";
    polygon?: Point[];
    circle?: { center: Point; radiusMeters: number };
    heightMeters?: number;
    /**
     * The elevation its top reaches, in place of `heightMeters`: for parts that share a level over uneven ground (a
     * court or a bridge level with the ground across a ditch). The terrain keeps its heights.
     */
    topElevationMeters?: number;
  }[];
  /** What the structures were traced from, for their notes; absent: the LiDAR DSM − DTM. */
  structureNote?: string;
  /** The part of the frame the check image shows: [west, south, east, north] in local metres. */
  view?: [number, number, number, number];
}

/** A north-up raster in local metres (+y north), as `bakeCastleReference.mts` reads its sources. */
export interface LocalRaster {
  at: (x: number, y: number) => number;
  /** True where the source had no height before its holes were filled. */
  hole: (x: number, y: number) => boolean;
  /** Pixel centres of the window, in local metres, for searches over the raster. */
  pixel: number;
  west: number;
  north: number;
  width: number;
  height: number;
}

export interface PartsReport {
  waterBodies: number;
  waterAreaMeters2: number;
  walls: number;
  gates: number;
  bridges: number;
  structures: number;
  buildings: number;
}

// --- Geometry ----------------------------------------------------------------------------------------------------

const signedArea = (ring: readonly Point[]) =>
  ring.reduce((sum, [x, y], i) => {
    const [nx, ny] = ring[(i + 1) % ring.length];
    return sum + x * ny - nx * y;
  }, 0) / 2;

function inside(ring: readonly Point[], [x, y]: Point): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i],
      [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

function centroid(ring: readonly Point[]): Point {
  const a = signedArea(ring);
  let cx = 0,
    cy = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x, y] = ring[i],
      [nx, ny] = ring[(i + 1) % ring.length],
      cross = x * ny - nx * y;
    cx += (x + nx) * cross;
    cy += (y + ny) * cross;
  }
  return [cx / (6 * a), cy / (6 * a)];
}

function segmentDistance([x, y]: Point, [ax, ay]: Point, [bx, by]: Point): number {
  const dx = bx - ax,
    dy = by - ay,
    t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

const counterClockwise =(ring: Point[]): Point[] => (signedArea(ring) < 0 ? [...ring].reverse() : ring);

function circle(center: Point, radius: number, sides = 16): Point[] {
  return Array.from({ length: sides }, (_, i) => {
    const a = (2 * Math.PI * i) / sides;
    return [center[0] + radius * Math.cos(a), center[1] + radius * Math.sin(a)] as Point;
  });
}

function convexHull(points: Point[]): Point[] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Point[] = [],
    upper: Point[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower.at(-2)!, lower.at(-1)!, q) <= 0) lower.pop();
    lower.push(q);
  }
  for (const q of [...p].reverse()) {
    while (upper.length >= 2 && cross(upper.at(-2)!, upper.at(-1)!, q) <= 0) upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** The smallest rectangle round the points, grown by `pad` on each side (a house's walls round its pixel centres). */
function minAreaRectangle(points: Point[], pad: number): Point[] {
  const hull = convexHull(points);
  let best: { area: number; ring: Point[] } | undefined;
  for (let i = 0; i < hull.length; i++) {
    const [ax, ay] = hull[i],
      [bx, by] = hull[(i + 1) % hull.length],
      len = Math.hypot(bx - ax, by - ay);
    if (len < 1e-9) continue;
    const ux = (bx - ax) / len,
      uy = (by - ay) / len;
    let minU = Infinity,
      maxU = -Infinity,
      minV = Infinity,
      maxV = -Infinity;
    for (const [x, y] of hull) {
      const u = x * ux + y * uy,
        v = -x * uy + y * ux;
      minU = Math.min(minU, u);
      maxU = Math.max(maxU, u);
      minV = Math.min(minV, v);
      maxV = Math.max(maxV, v);
    }
    minU -= pad;
    maxU += pad;
    minV -= pad;
    maxV += pad;
    const area = (maxU - minU) * (maxV - minV);
    if (best && best.area <= area) continue;
    const corner = (u: number, v: number): Point => [u * ux - v * uy, u * uy + v * ux];
    best = { area, ring: [corner(minU, minV), corner(maxU, minV), corner(maxU, maxV), corner(minU, maxV)] };
  }
  return best!.ring.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]);
}

const round2 = (p: Point): Point => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100];

// --- Water -------------------------------------------------------------------------------------------------------

function layWater(
  doc: VectorCityDocument,
  lattice: VectorReliefLatticePart,
  dtm: LocalRaster,
  dsm: LocalRaster,
  waters: CastleWater[]
): { bodies: number; area: number; waterAt: (p: Point) => boolean } {
  const n = lattice.columns,
    s = lattice.spacingMeters,
    e = lattice.elevationsMeters;
  const node = (i: number): Point => [lattice.origin[0] + (i % n) * s, lattice.origin[1] + Math.floor(i / n) * s];
  const wets = (water: CastleWater, [x, y]: Point): boolean =>
    water.method === "no-return"
      ? dtm.hole(x, y) && dsm.hole(x, y)
      : water.method === "below"
        ? dtm.at(x, y) <= water.levelMeters && (!water.polygons || water.polygons.some(ring => inside(ring, [x, y])))
        : water.polygons.some(ring => inside(ring, [x, y]));
  // 1 + the index of the water that wets each lattice point, 0 where it is dry.
  const wet = new Uint8Array(n * n);
  for (let i = 0; i < wet.length; i++) {
    const c = i % n,
      r = (i - c) / n;
    // The frame's edge points stay dry: the contour of a run touching the edge does not close, and the extraction
    // drops it (a lake or sea that runs out of the frame, as at Bled).
    if (c === 0 || r === 0 || c === n - 1 || r === n - 1) continue;
    const p = node(i);
    wet[i] = waters.findIndex(water => wets(water, p)) + 1;
  }
  // Runs of wet ground large enough to be water, each at the level of its ground (the filled DTM keeps a hole at
  // the lowest height round it, the water's edge).
  const seen = new Uint8Array(n * n),
    byLevel = new Map<number, { cells: number[]; water: CastleWater }>();
  for (let start = 0; start < wet.length; start++) {
    if (!wet[start] || seen[start]) continue;
    const kind = wet[start],
      water = waters[kind - 1],
      run: number[] = [start];
    seen[start] = 1;
    for (let k = 0; k < run.length; k++) {
      const i = run[k],
        c = i % n,
        r = (i - c) / n;
      for (const j of [c > 0 ? i - 1 : -1, c < n - 1 ? i + 1 : -1, r > 0 ? i - n : -1, r < n - 1 ? i + n : -1])
        if (j >= 0 && wet[j] === kind && !seen[j]) {
          seen[j] = 1;
          run.push(j);
        }
    }
    if (run.length * s * s < water.minAreaMeters2) continue;
    const heights = run.map(i => e[i]).sort((a, b) => a - b);
    const level =
      water.method === "no-return" ? Math.round(heights[Math.floor(heights.length / 2)] * 10) / 10 : water.levelMeters;
    const same = byLevel.get(level);
    if (same) same.cells.push(...run);
    else byLevel.set(level, { cells: run, water });
  }
  const grid: HeightmapGrid = {
    origin: [...lattice.origin],
    spacingMeters: s,
    columns: n,
    rows: n,
    elevations: Float32Array.from(e)
  };
  let bodies = 0,
    area = 0;
  const kept = new Uint8Array(n * n);
  for (const [level, { cells, water }] of [...byLevel].sort((a, b) => b[1].cells.length - a[1].cells.length).slice(0, 64)) {
    const mask = new Uint8Array(n * n);
    for (const i of cells) mask[i] = 1;
    const extracted = extractWaterPolygonsFromCellMask(grid, mask, level, {
      minAreaMeters2: water.minAreaMeters2,
      maxRingVertices: 400
    });
    if (!extracted) continue;
    const id = `water:${bodies}`;
    doc.site!.water.push({ id, polygons: extracted.polygons.slice(0, 100) });
    doc.environment!.relief!.waterLevels![id] = level;
    for (const i of cells) {
      e[i] = Math.round((Math.min(e[i], level) - water.depthMeters) * 10) / 10;
      kept[i] = 1;
    }
    bodies++;
    area += extracted.areaMeters2;
  }
  const waterAt = ([x, y]: Point) => {
    const c = Math.round((x - lattice.origin[0]) / s),
      r = Math.round((y - lattice.origin[1]) / s);
    return c >= 0 && r >= 0 && c < n && r < n && kept[r * n + c] === 1;
  };
  return { bodies, area, waterAt };
}

// --- Walls, gates, structures, buildings -------------------------------------------------------------------------

function wallPath(id: string, points: Point[], halfWidth: number, closed: boolean): VectorPath {
  return {
    id,
    revision: 0,
    role: "wall",
    origin: "manual",
    editPolicy: "editable",
    source: {
      kind: "curve",
      closed,
      segments: (closed ? points : points.slice(0, -1)).map((p, i) => ({
        id: `s${i}`,
        kind: "line",
        from: p,
        to: points[(i + 1) % points.length]
      }))
    },
    width: { leftMeters: halfWidth, rightMeters: halfWidth, stations: [] }
  };
}

/** The 90th percentile of DSM − DTM inside a footprint: the height a ruin's best-kept walls still stand to. */
function standingHeight(ring: Point[], dtm: LocalRaster, dsm: LocalRaster): number {
  const xs = ring.map(p => p[0]),
    ys = ring.map(p => p[1]),
    heights: number[] = [];
  for (let x = Math.min(...xs); x <= Math.max(...xs); x += 1)
    for (let y = Math.min(...ys); y <= Math.max(...ys); y += 1)
      if (inside(ring, [x, y])) heights.push(dsm.at(x, y) - dtm.at(x, y));
  heights.sort((a, b) => a - b);
  return heights.length ? Math.max(2.5, Math.round(heights[Math.floor(heights.length * 0.9)] * 10) / 10) : 6;
}

/** The highest ground under a footprint, where CE stands a building's floor on relief. */
function highestGround(ring: Point[], dtm: LocalRaster): number {
  const xs = ring.map(p => p[0]),
    ys = ring.map(p => p[1]);
  let high = Math.max(...ring.map(([x, y]) => dtm.at(x, y)));
  for (let x = Math.min(...xs); x <= Math.max(...xs); x += 1)
    for (let y = Math.min(...ys); y <= Math.max(...ys); y += 1) if (inside(ring, [x, y])) high = Math.max(high, dtm.at(x, y));
  return high;
}

function massing(
  id: string,
  ring: Point[],
  heightMeters: number,
  kind: "landmark" | "facility" | "housing",
  origin: VectorPlacement["origin"],
  note: string
): VectorPlacement {
  const outer = counterClockwise(ring.map(round2));
  return {
    id,
    modelId: "reference:massing",
    position: round2(centroid(outer)),
    facingDegrees: 0,
    origin,
    editPolicy: "editable",
    site: { outer, holes: [] },
    accesses: [],
    display: { kind, heightMeters, footprint: [{ outer, holes: [] }], provenance: "massing", note }
  };
}

/** Houses as rectangles round their roof pixels and as high as their roofs (`CastleParts.buildings`). */
function houses(
  dtm: LocalRaster,
  dsm: LocalRaster,
  half: number,
  waterAt: (p: Point) => boolean,
  method: NonNullable<CastleParts["buildings"]>
): VectorPlacement[] {
  const { width: w, height: h, pixel, west, north } = dtm;
  const at = (c: number, r: number): Point => [west + (c + 0.5) * pixel, north - (r + 0.5) * pixel];
  const roofed = (c: number, r: number) => {
    const [x, y] = at(c, r);
    if (method === "no-return-ground") return dtm.hole(x, y) && !dsm.hole(x, y);
    const top = dsm.at(x, y);
    if (top - dtm.at(x, y) < 2.5) return false;
    // A 1 m Laplacian: a roof plane is near 0 (a ridge line is a thin exception), a crown swings by metres.
    const bend = dsm.at(x + 1, y) + dsm.at(x - 1, y) + dsm.at(x, y + 1) + dsm.at(x, y - 1) - 4 * top;
    return Math.abs(bend) < 1.2;
  };
  const seen = new Uint8Array(w * h),
    out: VectorPlacement[] = [];
  for (let start = 0; start < w * h; start++) {
    const c0 = start % w,
      r0 = (start - c0) / w;
    if (seen[start] || !roofed(c0, r0)) continue;
    const run = [start];
    seen[start] = 1;
    let edge = false,
      shore = false;
    for (let k = 0; k < run.length; k++) {
      const i = run[k],
        c = i % w,
        r = (i - c) / w;
      if (c === 0 || r === 0 || c === w - 1 || r === h - 1) edge = true;
      for (const [nc, nr] of [
        [c - 1, r],
        [c + 1, r],
        [c, r - 1],
        [c, r + 1]
      ]) {
        if (nc < 0 || nr < 0 || nc >= w || nr >= h) continue;
        const j = nr * w + nc;
        // A strip by the water is trees or a bridge leaning over it, not a house.
        if (waterAt(at(nc, nr))) shore = true;
        if (!seen[j] && roofed(nc, nr)) {
          seen[j] = 1;
          run.push(j);
        }
      }
    }
    const area = run.length * pixel * pixel;
    if (edge || shore || area < 25 || area > 3000) continue;
    const points = run.map(i => at(i % w, Math.floor(i / w)));
    const ring = minAreaRectangle(points, pixel / 2);
    // Houses are compact rectangles: a long thin or ragged run is a road under trees or a hedge.
    const sideA = Math.hypot(ring[1][0] - ring[0][0], ring[1][1] - ring[0][1]),
      sideB = Math.hypot(ring[2][0] - ring[1][0], ring[2][1] - ring[1][1]);
    if (Math.min(sideA, sideB) < 3 || Math.max(sideA, sideB) / Math.min(sideA, sideB) > 8) continue;
    if (area / (sideA * sideB) < 0.45) continue;
    if (ring.some(([x, y]) => Math.abs(x) > half - 2 || Math.abs(y) > half - 2)) continue;
    const roofs = points.map(([x, y]) => dsm.at(x, y) - dtm.at(x, y)).sort((a, b) => a - b);
    const height = Math.min(40, Math.max(2.5, Math.round(roofs[Math.floor(roofs.length / 2)] * 10) / 10));
    out.push(
      massing(
        `reference:house:${out.length}`,
        ring,
        height,
        area < 300 ? "housing" : "facility",
        "imported",
        method === "no-return-ground"
          ? "LiDAR roof footprint (DTM hole under a DSM return), drawn as massing."
          : "LiDAR roof footprint (smooth DSM at least 2.5 m over the DTM), drawn as massing."
      )
    );
  }
  return out;
}

function applyTerrainCuts(lattice: VectorReliefLatticePart, cuts: readonly CastleTerrainCut[]): void {
  const n = lattice.columns,
    rows = lattice.rows,
    s = lattice.spacingMeters,
    [ox, oy] = lattice.origin,
    e = lattice.elevationsMeters;
  const orig = Float64Array.from(e);
  const sampleOrig = (x: number, y: number): number => {
    const fx = (x - ox) / s,
      fy = (y - oy) / s;
    const c0 = Math.max(0, Math.min(n - 2, Math.floor(fx))),
      r0 = Math.max(0, Math.min(rows - 2, Math.floor(fy)));
    const tx = Math.max(0, Math.min(1, fx - c0)),
      ty = Math.max(0, Math.min(1, fy - r0));
    const z00 = orig[r0 * n + c0],
      z10 = orig[r0 * n + c0 + 1],
      z01 = orig[(r0 + 1) * n + c0],
      z11 = orig[(r0 + 1) * n + c0 + 1];
    return (z00 * (1 - tx) + z10 * tx) * (1 - ty) + (z01 * (1 - tx) + z11 * tx) * ty;
  };
  for (const cut of cuts) {
    const dx = cut.to[0] - cut.from[0],
      dy = cut.to[1] - cut.from[1],
      len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    const ux = dx / len,
      uy = dy / len,
      px = -uy,
      py = ux;
    for (let r = 0; r < rows; r++) {
      const y = oy + r * s;
      for (let c = 0; c < n; c++) {
        const x = ox + c * s;
        const rx = x - cut.from[0],
          ry = y - cut.from[1];
        const along = rx * ux + ry * uy;
        if (along <= 0 || along >= len) continue;
        const across = rx * px + ry * py;
        if (Math.abs(across) > cut.halfWidthMeters) continue;
        const t = along / len;
        const hStart = sampleOrig(cut.from[0] + px * across, cut.from[1] + py * across);
        const hEnd = sampleOrig(cut.to[0] + px * across, cut.to[1] + py * across);
        const interp = hStart + (hEnd - hStart) * t;
        const idx = r * n + c;
        if (e[idx] > interp) e[idx] = Math.round(interp * 10) / 10;
      }
    }
  }
}

/** Stands a show castle on the document, and takes away the houses read from its own roofs. */
export function layShowCastle(doc: VectorCityDocument, { id, position, facingDegrees }: NonNullable<CastleParts["showCastle"]>): VectorPlacement {
  const castle = SHOW_CASTLES.find(c => c.id === id);
  if (!castle) throw new Error(`No show castle ${id}`);
  const placement = showCastlePlacement(castle, `reference:${id}`, position, facingDegrees, "manual"),
    site = placement.site.outer;
  for (const p of Object.values(doc.placements))
    if (p.id.startsWith("reference:house:") && [p.position, ...p.site.outer].some(q => inside(site, q))) delete doc.placements[p.id];
  doc.placements[placement.id] = placement;
  return placement;
}

export function layCastleParts(
  doc: VectorCityDocument,
  parts: CastleParts,
  dtm: LocalRaster,
  dsm: LocalRaster
): { doc: VectorCityDocument; report: PartsReport } {
  const lattice = doc.environment!.relief!.parts[0] as VectorReliefLatticePart,
    half = doc.frame.extentMeters / 2;
  if (parts.terrainCuts?.length) applyTerrainCuts(lattice, parts.terrainCuts);
  const report: PartsReport = { waterBodies: 0, waterAreaMeters2: 0, walls: 0, gates: 0, bridges: 0, structures: 0, buildings: 0 };
  let waterAt = (_: Point) => false;
  if (parts.water) {
    const laid = layWater(doc, lattice, dtm, dsm, Array.isArray(parts.water) ? parts.water : [parts.water]),
      { bodies, area } = laid;
    waterAt = laid.waterAt;
    report.waterBodies = bodies;
    report.waterAreaMeters2 = Math.round(area);
    doc.context.terrainSummary!.lakeCount = bodies;
  }
  let next = doc;
  // Parents first, so a circuit's parent exists when it is set.
  const walls = [...(parts.walls ?? [])].sort((a, b) => Number(Boolean(a.parent)) - Number(Boolean(b.parent)));
  const circuitOf = new Map<string, string>();
  for (const wall of walls) {
    const points = counterClockwise(wall.points.map(round2)),
      pathId = `wall:${wall.id}`;
    next = structuredClone(next);
    const closed = wall.closed !== false;
    next.paths[pathId] = wallPath(pathId, points, wall.halfWidthMeters, closed);
    if (closed) {
      next = setWallCircuit(next, pathId, wall.parent ? circuitOf.get(wall.parent) : undefined);
      circuitOf.set(wall.id, Object.values(next.connections.circuits).find(c => c.pathId === pathId)!.id);
    }
    report.walls++;
    for (const gate of wall.gates ?? []) {
      // The point is counter-clockwise, so the outside is to the right of each segment.
      const segment = points
        .map((a, i) => {
          const b = points[(i + 1) % points.length];
          return { i, d: Math.hypot((a[0] + b[0]) / 2 - gate.near[0], (a[1] + b[1]) / 2 - gate.near[1]) };
        })
        .slice(0, closed ? undefined : -1)
        .sort((x, y) => x.d - y.d)[0].i;
      const a = points[segment],
        b = points[(segment + 1) % points.length];
      const mid: Point = round2([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]),
        len = Math.hypot(b[0] - a[0], b[1] - a[1]),
        out: Point = [(b[1] - a[1]) / len, -(b[0] - a[0]) / len],
        // A gate's road reaches this far beyond the wall's faces; shorter between two close walls, so it does not
        // cross the other wall.
        reach = wall.halfWidthMeters + (gate.reachMeters ?? 8);
      const roadId = `road:gate:${wall.id}:${segment}`;
      next = structuredClone(next);
      next.paths[roadId] = {
        id: roadId,
        revision: 0,
        role: "road",
        origin: "manual",
        editPolicy: "editable",
        source: {
          kind: "curve",
          closed: false,
          segments: [
            { id: "s0", kind: "line", from: round2([mid[0] + out[0] * reach, mid[1] + out[1] * reach]), to: mid },
            { id: "s1", kind: "line", from: mid, to: round2([mid[0] - out[0] * reach, mid[1] - out[1] * reach]) }
          ]
        },
        // The road must fit through its gate (`validateGateGeometry`).
        width: {
          leftMeters: Math.min(1.5, gate.widthMeters / 2 - 0.1),
          rightMeters: Math.min(1.5, gate.widthMeters / 2 - 0.1),
          stations: []
        }
      };
      const before = next;
      let laid: VectorCityDocument | undefined;
      try {
        next = withDeferredValidation(() => {
          laid = createVectorGate(
            before,
            { pathId, segmentId: `s${segment}`, t: 0.5 },
            { pathId: roadId, segmentId: "s0", t: 1 },
            gate.widthMeters,
            "passage"
          );
          return laid;
        });
      } catch (error) {
        // Say which rule the gate broke (the document check only names the gate).
        const why = laid
          ? Object.values(laid.connections.gates).map(g => {
              try {
                validateGateGeometry(laid!, g);
                return `${g.wallPathId}: ok`;
              } catch (e) {
                return `${g.wallPathId}: ${e instanceof Error ? e.message : e}`;
              }
            })
          : [];
        throw new Error(`${roadId}: ${error instanceof Error ? error.message : error} [${why.join("; ")}]`);
      }
      report.gates++;
    }
  }
  next = structuredClone(next);
  for (const bridge of parts.dryBridges ?? []) {
    const id = `road:${bridge.id}`,
      road: VectorPath = {
        ...wallPath(id, bridge.road, bridge.widthMeters / 2, false),
        role: "road"
      };
    next.paths[id] = road;
    next.connections.bridges[`bridge:${bridge.id}`] = {
      id: `bridge:${bridge.id}`,
      roadPathId: id,
      from: nearestRoadAnchor(road, bridge.from),
      to: nearestRoadAnchor(road, bridge.to),
      deckMeters: bridge.deckMeters,
      structure: bridge.structure,
      dryLandingMeters: 1,
      editPolicy: "editable"
    };
    report.bridges++;
  }
  if (parts.dryBridges?.length) rebuildRoadGraph(next);
  const structureRings = (parts.structures ?? []).map(s => s.polygon ?? circle(s.circle!.center, s.circle!.radiusMeters));
  for (const s of parts.structures ?? []) {
    const ring = s.polygon ?? circle(s.circle!.center, s.circle!.radiusMeters);
    const height =
      s.topElevationMeters !== undefined
        ? Math.round((s.topElevationMeters - highestGround(ring, dtm)) * 10) / 10
        : (s.heightMeters ?? standingHeight(ring, dtm, dsm));
    if (height <= 0) throw new Error(`${s.id}: its top ${s.topElevationMeters} m is not above its ground`);
    const p = massing(
      `reference:${s.id}`,
      ring,
      height,
      s.kind,
      "manual",
      parts.structureNote ?? "Traced from LiDAR DSM − DTM; massing only."
    );
    next.placements[p.id] = p;
    report.structures++;
  }
  if (parts.showCastle) {
    const p = layShowCastle(next, parts.showCastle);
    structureRings.push(p.site.outer);
    report.structures++;
  }
  for (const wall of parts.retainingWalls ?? [])
    wall.points.slice(0, -1).forEach((a, i) => {
      const b = wall.points[i + 1],
        len = Math.hypot(b[0] - a[0], b[1] - a[1]),
        along: Point = [(b[0] - a[0]) / len, (b[1] - a[1]) / len],
        right: Point = [along[1], -along[0]],
        w = wall.halfWidthMeters;
      // Each stretch runs half a width past its ends, so corners close.
      const corner = (end: Point, s: number, side: number): Point => [
        end[0] + along[0] * s * w + right[0] * side * w,
        end[1] + along[1] * s * w + right[1] * side * w
      ];
      const ring = [corner(a, -1, -1), corner(b, 1, -1), corner(b, 1, 1), corner(a, -1, 1)];
      const held = [0.15, 0.5, 0.85].map(t =>
        dtm.at(
          a[0] + (b[0] - a[0]) * t + right[0] * wall.insetMeters,
          a[1] + (b[1] - a[1]) * t + right[1] * wall.insetMeters
        )
      );
      const ground = highestGround(ring, dtm),
        // A little over the ground it holds, or the ground would hide its top.
        inner = held.reduce((sum, h) => sum + h, 0) / held.length + 0.3,
        height = Math.round((Math.max(ground + 0.3, inner, wall.levelMeters ?? 0) - ground) * 10) / 10;
      const p = massing(
        `reference:${wall.id}:${i}`,
        ring,
        height,
        "landmark",
        "manual",
        parts.structureNote ?? "Traced from LiDAR DSM − DTM; massing only."
      );
      next.placements[p.id] = p;
      report.structures++;
    });
  // A flat wall top or tower roof reads as a house roof; houses on the traced walls or structures would also block
  // their gates (`protected-land`).
  const onWallOrStructure = (q: Point) =>
    structureRings.some(ring => inside(ring, q)) ||
    (parts.walls ?? []).some(wall =>
      wall.points.slice(0, wall.closed === false ? -1 : undefined).some((a, i) => segmentDistance(q, a, wall.points[(i + 1) % wall.points.length]) <= wall.halfWidthMeters + 1)
    );
  if (parts.buildings)
    for (const p of houses(dtm, dsm, half, waterAt, parts.buildings)) {
      const box = parts.buildingsWithin;
      if (box === "walls" ? !(parts.walls ?? []).some(wall => inside(wall.points, p.position)) : box && !(p.position[0] >= box[0] && p.position[1] >= box[1] && p.position[0] <= box[2] && p.position[1] <= box[3]))
        continue;
      if ([p.position, ...(p.display?.footprint?.[0]?.outer ?? [])].some(onWallOrStructure)) continue;
      next.placements[p.id] = p;
      report.buildings++;
    }
  return { doc: next, report };
}

/** The check image: the hillshade with the water (blue), walls (red), gates (green) and massing (yellow) over it. */
export function writePartsImage(
  file: string,
  hillshade: string,
  frameMeters: number,
  doc: VectorCityDocument,
  view: [number, number, number, number],
  scale = 3
): void {
  const src = PNG.sync.read(fs.readFileSync(hillshade)),
    half = frameMeters / 2;
  const [west, south, east, north] = view,
    w = Math.round((east - west) * scale),
    h = Math.round((north - south) * scale);
  const png = new PNG({ width: w, height: h });
  const walls = Object.values(doc.paths).filter(p => p.role === "wall" || p.role === "road");
  const waterRings = (doc.site?.water ?? []).flatMap(b => b.polygons);
  const masses = Object.values(doc.placements).map(p => p.site.outer);
  const nearLine = (p: Point, a: Point, b: Point, r: number) => {
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy) <= r;
  };
  for (let r = 0; r < h; r++)
    for (let c = 0; c < w; c++) {
      const p: Point = [west + (c + 0.5) / scale, north - (r + 0.5) / scale];
      const sc = Math.min(src.width - 1, Math.max(0, Math.floor(p[0] + half))),
        sr = Math.min(src.height - 1, Math.max(0, Math.floor(half - p[1])));
      const g = src.data[(sr * src.width + sc) * 4];
      let rgb = [g, g, g];
      if (waterRings.some(poly => inside(poly.outer, p) && !poly.holes.some(hole => inside(hole, p))))
        rgb = [g * 0.4, g * 0.6, 255];
      if (masses.some(ring => inside(ring, p))) rgb = [255, 210, g * 0.3];
      for (const path of walls)
        if (path.source.kind === "curve")
          for (const seg of path.source.segments)
            if (nearLine(p, seg.from, seg.to, path.width.leftMeters))
              rgb = path.role === "wall" ? [230, 30, 30] : [30, 190, 60];
      const o = (r * w + c) * 4;
      png.data[o] = rgb[0];
      png.data[o + 1] = rgb[1];
      png.data[o + 2] = rgb[2];
      png.data[o + 3] = 255;
    }
  fs.writeFileSync(file, PNG.sync.write(png));
}
