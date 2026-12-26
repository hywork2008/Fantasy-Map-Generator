import type { Point } from "@/city-editor/types/primitives";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { type CropHabit, GROUND_PLANT_KINDS, WEED_KINDS, type WeedKind, wheatHabit } from "./cropPeriod";

/**
 * Where a crop stands on the open fields, from the ploughed strips alone (docs/plan/ce-meshless-crop-fields.md): the
 * canopy's surface, the crop's sides and the clumps of one tile. Plain numbers, the same for the same strips.
 */

/** The strips of one bundle sown with one crop, in plan metres. */
export interface CropFurlong {
  id: string;
  /** Direction of the strips, radians from the +x axis. */
  angle: number;
  strips: readonly VectorPolygon[];
}

/** Distances from the camera, in metres, over which clumps of cards give way to the canopy's surface alone. */
export const CROP_FADE = { start: 34, end: 60 } as const;
/** Distances over which modelled stalks give way to the cards alone. */
export const STAND_FADE = { start: 7, end: 11 } as const;
/** On open ground plants thin out over these distances: the ground's own picture goes on without them. */
export const GROUND_PLANT_FADE = { start: 24, end: 44 } as const;
/** A weed nearer than this is drawn as its model, further off as pictures of it. */
export const WEED_SWAP = 9;
/** Sides of the squares whose clumps are made, culled and released as one: clumps of cards, and modelled stalks. */
export const CROP_TILE_METERS = 16;
export const STAND_TILE_METERS = 4;
/** Spacing of the jittered grid the clumps grow on (both squares hold whole cells), and of the row along an open edge. */
const CLUMP_METERS = 0.8;
const EDGE_CLUMP_METERS = 0.5;
const EDGE_ROW_INSET = 0.36;
/** Room for a square's clumps: its grid, and the rows of the edges that cross it. */
export const cropTileRoom = (meters: number) =>
  Math.round(meters / CLUMP_METERS) ** 2 + Math.ceil((meters * 4) / EDGE_CLUMP_METERS);
/** Floats per clump: place and turn, size and lean, tint, and the soil's slope towards local +x and +z. */
export const CLUMP_ATTRIBUTES = { clumpPlace: 4, clumpShape: 4, clumpTint: 3, clumpSlope: 2 } as const;
export const CLUMP_FLOATS = Object.values(CLUMP_ATTRIBUTES).reduce((n, size) => n + size, 0);
/** Beside the camera the crop's side stands this far back from the strip's edge, among its outermost stalks. */
export const SIDE_PUSH = 0.14;
/** Room for a CROP_TILE_METERS square's weeds, and floats per plant: place and turn, height, lean and WEED_PLANTS number + tone. */
export const WEED_ROOM = 1024;
export const WEED_FLOATS = 8;
/** On open ground every plant stands whole, at `low` to `high` times the size of its model. */
const GROUND_PLANTS = {
  grass: {
    plants: [
      [0, 0.3],
      [1, 0.4],
      [2, 0.3]
    ],
    low: 0.55,
    high: 1.15,
    max: 2
  },
  mayweed: { plants: [[3, 1]], low: 0.7, high: 1.1, max: 2 },
  dock: { plants: [[4, 1]], low: 0.5, high: 0.9, max: 2 },
  thistle: { plants: [[5, 1]], low: 0.6, high: 1.1, max: 2 }
} as const;
/**
 * The manifest's plants of each kind and their shares: near the harvest many poppies stand in seed. Heights are shares of
 * the corn's, up to the tallest the plant grows (drawn up among the straw): most flower under the ears, a few beside them.
 */
export const WEED_PLANTS: Readonly<
  Record<
    WeedKind,
    { plants: readonly (readonly [plant: number, share: number])[]; low: number; high: number; max: number }
  >
> = {
  poppy: {
    plants: [
      [0, 0.27],
      [1, 0.24],
      [2, 0.14],
      [3, 0.35]
    ],
    low: 0.58,
    high: 0.93,
    max: 1.35
  },
  cornflower: {
    plants: [
      [4, 0.6],
      [5, 0.4]
    ],
    low: 0.6,
    high: 0.95,
    max: 1.4
  },
  corncockle: {
    plants: [
      [6, 0.55],
      [7, 0.45]
    ],
    low: 0.6,
    high: 0.97,
    max: 1.45
  },
  ...GROUND_PLANTS
};
/** Weeds: a jittered grid whose places are taken seldom, and often in a kind's patches (measured in squares of WEED_PATCH_METERS). */
export const WEED_METERS = 0.5;
export const WEED_PATCH_METERS = 2;
const WEED_CHANCE = { anywhere: 0.012, patch: 0.42 } as const;
/** Along the field's edge the corn is thinner and the weeds are more. */
const WEED_EDGE = { meters: 2, more: 0.8 } as const;
/** The canopy's surface lies this far under the tops of the ears. */
export const CANOPY_DEPTH = 0.15;
/** The picture of the crop's side reaches this far over the mean height, for the tallest ears. */
export const SIDE_RISE = 0.2;
/** Where straw has gone down, the share of its height it keeps, and how far it leans. */
const LODGED = { height: 0.5, lean: 1.5 } as const;
/**
 * A selion's ridge above its furrows. Surviving ridges are 0.5-0.6 m high; this keeps under them. The ground mesh stays
 * flat: the crop stands on the ridge, whose soil it hides.
 */
const RIDGE_METERS = 0.38;
/** A strip narrower than this has a lower ridge. */
const FULL_RIDGE_WIDTH = 5;
/** The wet furrow bears a shorter crop. */
const FURROW_LOSS = 0.16;
/** Where a strip ends in a point its facets can be steep; a clump leans its feet no further than this. */
const STEEPEST = 0.6;
/** The ridge runs out this far from the bundle's edge. */
const RIDGE_TAPER = 2.5;
/** No clump is rooted nearer to the bundle's edge. */
const EDGE_CLEARANCE = 0.2;
/** How far outside the crop `standingAt` still tells of it. */
const NEARBY = 2;
/** Longest side of the canopy's facets along the strip, and of a side's panel. */
const CANOPY_STEP = 5;
const SIDE_STEP = 2.4;
/** Where straw has gone down, a facet's length is split into so many, or neighbouring strips would part at the seam. */
const LODGED_SPLIT = 4;
const ACROSS = [0, 0.14, 0.5, 0.86, 1];
/** Spacing of the ground samples the crop follows. */
const GROUND_STEP = 4;

/** Part of a strip between two of its vertices: its sides are straight there. */
interface Column {
  u0: number;
  u1: number;
  low0: number;
  low1: number;
  high0: number;
  high1: number;
}
/** The soil's facets on a column: where it is cut along the strip, 0..1, and the height of each cut's points ACROSS. */
interface SoilFacets {
  along: number[];
  heights: number[];
}
type Edge = [ax: number, ay: number, bx: number, by: number];
interface Strip {
  serial: number;
  furlong: number;
  cos: number;
  sin: number;
  rings: readonly (readonly Point[])[];
  box: [number, number, number, number];
  columns: Column[];
  /** Edges with none of the crop beyond them. */
  open: Edge[];
}

/** Hash of two lattice coordinates and a salt, 0..1. */
export function cropHash(x: number, y: number, salt: number): number {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(salt | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth noise over the plan, -1..1, with features about `size` metres across. */
function noise(x: number, y: number, size: number, salt: number): number {
  const gx = x / size,
    gy = y / size,
    ix = Math.floor(gx),
    iy = Math.floor(gy),
    ease = (t: number) => t * t * (3 - 2 * t),
    fx = ease(gx - ix),
    fy = ease(gy - iy);
  const row = (j: number) => cropHash(ix, j, salt) * (1 - fx) + cropHash(ix + 1, j, salt) * fx;
  return (row(iy) * (1 - fy) + row(iy + 1) * fy) * 2 - 1;
}

const inRings = (x: number, y: number, rings: readonly (readonly Point[])[]) => {
  let inside = false;
  for (const ring of rings)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, ay] = ring[i],
        [bx, by] = ring[j];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    }
  return inside;
};

const contains = (s: Strip, x: number, y: number) =>
  x >= s.box[0] && y >= s.box[1] && x <= s.box[2] && y <= s.box[3] && inRings(x, y, s.rings);

const smooth = (t: number) => {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
};

/** The strip cut square to its direction at each of its vertices; holes and several arms are kept apart. */
function columnsOf(rings: readonly (readonly Point[])[], cos: number, sin: number): Column[] {
  const edges = rings.flatMap(ring => {
    const turned = ring.map(([x, y]): Point => [x * cos + y * sin, -x * sin + y * cos]);
    return turned.map((a, i) => [a, turned[(i + 1) % turned.length]] as const);
  });
  const stations = [...new Set(edges.map(([a]) => a[0]))]
    .sort((a, b) => a - b)
    .filter((u, i, all) => !i || u - all[i - 1] > 1e-6);
  const columns: Column[] = [];
  for (let i = 1; i < stations.length; i++) {
    const u0 = stations[i - 1],
      u1 = stations[i],
      mid = (u0 + u1) / 2;
    const crossing = edges
      .filter(([a, b]) => a[0] > mid !== b[0] > mid)
      .map(([a, b]) => {
        const at = (u: number) => a[1] + ((b[1] - a[1]) * (u - a[0])) / (b[0] - a[0]);
        return [at(u0), at(u1)] as const;
      })
      .sort((a, b) => a[0] + a[1] - b[0] - b[1]);
    for (let k = 1; k < crossing.length; k += 2) {
      const [low0, low1] = crossing[k - 1],
        [high0, high1] = crossing[k];
      if (high0 - low0 + high1 - low1 > 0.02) columns.push({ u0, u1, low0, low1, high0, high1 });
    }
  }
  return columns;
}

function readStrips(furlongs: readonly CropFurlong[]): Strip[] {
  const strips: Strip[] = [];
  furlongs.forEach((furlong, f) => {
    const cos = Math.cos(furlong.angle),
      sin = Math.sin(furlong.angle),
      bundle = furlong.strips
        .filter(({ outer }) => outer.length >= 3)
        .map(({ outer, holes }, i): Strip => {
          const xs = outer.map(p => p[0]),
            ys = outer.map(p => p[1]),
            rings = [outer, ...holes];
          return {
            serial: strips.length + i,
            furlong: f,
            cos,
            sin,
            rings,
            box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
            columns: columnsOf(rings, cos, sin),
            open: []
          };
        });
    for (const strip of bundle) {
      const { box } = strip,
        near = bundle.filter(
          s =>
            s !== strip &&
            s.box[0] <= box[2] + 1 &&
            s.box[2] >= box[0] - 1 &&
            s.box[1] <= box[3] + 1 &&
            s.box[3] >= box[1] - 1
        );
      for (const ring of strip.rings)
        ring.forEach(([ax, ay], i) => {
          const [bx, by] = ring[(i + 1) % ring.length],
            length = Math.hypot(bx - ax, by - ay);
          if (length < 1e-6) return;
          const nx = ((by - ay) / length) * 0.05,
            ny = (-(bx - ax) / length) * 0.05;
          const sown = (t: number) => {
            const x = ax + (bx - ax) * t,
              y = ay + (by - ay) * t;
            // One side of the edge is the strip itself; the other has to be a neighbour.
            return near.some(s => contains(s, x + nx, y + ny) || contains(s, x - nx, y - ny));
          };
          if (!(sown(0.1) && sown(0.5) && sown(0.9))) strip.open.push([ax, ay, bx, by]);
        });
    }
    strips.push(...bundle);
  });
  return strips;
}

/** Unit direction from an edge into its strip. */
function edgeNormal(strip: Strip, [ax, ay, bx, by]: Edge): Point {
  const length = Math.hypot(bx - ax, by - ay),
    nx = -(by - ay) / length,
    ny = (bx - ax) / length;
  return contains(strip, (ax + bx) / 2 + nx * 0.02, (ay + by) / 2 + ny * 0.02) ? [nx, ny] : [-nx, -ny];
}

/** Where a point on the open edge moves when the sides stand back; the edges of a corner add up. Local axes. */
function inward(strip: Strip, x: number, y: number): Point {
  let nx = 0,
    ny = 0;
  for (const edge of strip.open) {
    const [ax, ay, bx, by] = edge,
      t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
    if (Math.hypot(ax + (bx - ax) * t - x, ay + (by - ay) * t - y) > 0.05) continue;
    const [ex, ey] = edgeNormal(strip, edge),
      along = nx * ex + ny * ey;
    // Nearly straight on: the same side again. Round a corner: both sides count.
    if (along > 0.9) continue;
    // In a sharp corner the two directions nearly cancel out: go on until the point stands back from both sides.
    const reach = along < 0 ? Math.min(12, 1 / (1 + along)) : 1;
    nx = (nx + ex) * reach;
    ny = (ny + ey) * reach;
  }
  return [nx, -ny];
}

function openDistance(strip: Strip, x: number, y: number): number {
  let best = Infinity;
  for (const [ax, ay, bx, by] of strip.open) {
    const dx = bx - ax,
      dy = by - ay,
      t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
    best = Math.min(best, (ax + dx * t - x) ** 2 + (ay + dy * t - y) ** 2);
  }
  return Math.sqrt(best);
}

const ALL_WEEDS: readonly WeedKind[] = [...WEED_KINDS, ...GROUND_PLANT_KINDS];
export const weedKinds = (habit: CropHabit) => ALL_WEEDS.filter(kind => (habit.weeds[kind] ?? 0) > 0);
/** How likely a plant of each kind is at a place of the grid. */
export const weedChances = (habit: CropHabit, kinds: readonly WeedKind[], x: number, y: number) =>
  kinds.map(kind => {
    const salt = 40 + ALL_WEEDS.indexOf(kind) * 2,
      patch = smooth((noise(x, y, 13, salt) + 0.5 * noise(x, y, 5, salt + 1) - 0.25) / 0.6);
    return habit.weeds[kind]! * (WEED_CHANCE.anywhere + WEED_CHANCE.patch * patch);
  });

/** Sampled once per lattice point and shared by canopy and clumps, so both follow one ground. */
export function latticeGround(heightAt: (p: Point) => number): (x: number, y: number) => number {
  const known = new Map<number, number>();
  const at = (i: number, j: number) => {
    const key = (i + 32768) * 65536 + (j + 32768);
    let h = known.get(key);
    if (h === undefined) {
      h = heightAt([i * GROUND_STEP, j * GROUND_STEP]);
      known.set(key, h);
    }
    return h;
  };
  return (x, y) => {
    const gx = x / GROUND_STEP,
      gy = y / GROUND_STEP,
      i = Math.floor(gx),
      j = Math.floor(gy),
      fx = gx - i,
      fy = gy - j;
    return (
      (at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fy) + (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fy
    );
  };
}

/** Flat arrays of one bundle's canopy and sides. Local axes: x east, y up, z south, about `origin` and `datum`. */
export interface CropSurface {
  furlong: number;
  /** `push`: inward direction at an open edge, how far across to the ridge's crown the point lies (0 furrow), and its height above the soil. */
  canopy: { position: number[]; push: number[]; crop: number[]; index: number[] };
  /** `push`: inward direction; `edge`: metres along the side and height above the soil. */
  sides: { position: number[]; push: number[]; edge: number[]; crop: number[]; index: number[] };
}

export interface CropPlan {
  surfaces: CropSurface[];
  /** How far inside the crop's outer edge a point is (negative outside), and the soil there; none far from the crop. */
  standingAt(x: number, y: number): { inside: number; soil: number } | undefined;
  /** Whether the square of side `meters` may hold any of the crop. */
  hasTile(ix: number, iy: number, meters: number): boolean;
  /** Writes a square's clumps about its centre and returns their number and heights; `out` has `cropTileRoom`. */
  fillTile(
    ix: number,
    iy: number,
    meters: number,
    out: Float32Array
  ): { count: number; low: number; high: number; ground: number };
  /** Writes the flowers of a CROP_TILE_METERS square, WEED_FLOATS each, and returns their number; `out` has WEED_ROOM. */
  fillWeeds(ix: number, iy: number, out: Float32Array): number;
  /** The ground under a square's centre, for its distance to the camera. */
  tileGround(ix: number, iy: number, meters: number): number;
}

export const cropTileKey = (ix: number, iy: number) => (ix + 32768) * 65536 + (iy + 32768);

export function planCrop(
  furlongs: readonly CropFurlong[],
  /** A tint per strip number, linear. */
  tintOf: (strip: number) => readonly [number, number, number],
  heightAt: ((p: Point) => number) | undefined,
  origin: readonly [number, number] = [0, 0],
  datum = 0,
  habit: CropHabit = wheatHabit(undefined),
  /** The share of its weeds a strip bears, 0..1. */
  weediness: (strip: number) => number = () => 1
): CropPlan {
  const strips = readStrips(furlongs),
    groundAt = heightAt ? latticeGround(heightAt) : () => datum;
  /** How far the crop has gone down, 0..1: a few patches some metres across, clear of the open edges. */
  const lodged = (x: number, y: number, open: number) => {
    if (!habit.lodges || open <= 1.5) return 0;
    // Most places are ruled out by the first of the three waves.
    const broad = noise(x, y, 14, 7);
    if (broad <= 0.1) return 0;
    const sum = broad + 0.35 * noise(x, y, 5, 8) + 0.5 * noise(x, y, 60, 9);
    return smooth((sum - 0.95) / 0.3) * smooth((open - 1.5) / 2);
  };
  /** The soil's rise above the ground, the crop's height as a share of `habit.height`, and its fall. */
  const crop = (strip: Strip, x: number, y: number, open: number) => {
    const u = x * strip.cos + y * strip.sin,
      v = -x * strip.sin + y * strip.cos;
    let t = 0.5,
      width = 0,
      miss = Infinity;
    for (const c of strip.columns) {
      const off = Math.max(c.u0 - u, u - c.u1, 0);
      if (off > miss) continue;
      const s = Math.max(0, Math.min(1, (u - c.u0) / (c.u1 - c.u0))),
        low = c.low0 + (c.low1 - c.low0) * s,
        high = c.high0 + (c.high1 - c.high0) * s,
        beside = off + Math.max(low - v, v - high, 0);
      if (beside >= miss) continue;
      miss = beside;
      width = high - low;
      t = width > 1e-6 ? (v - low) / width : 0.5;
      if (!beside) break;
    }
    const crown = 1 - (2 * Math.max(0, Math.min(1, t)) - 1) ** 2,
      down = lodged(x, y, open);
    return {
      down,
      ridge: RIDGE_METERS * Math.min(1, width / FULL_RIDGE_WIDTH) * crown * smooth(open / RIDGE_TAPER),
      height:
        (1 - FURROW_LOSS * (1 - crown) ** 2) *
        (1 + 0.07 * noise(x, y, 23, 1) + 0.045 * noise(x, y, 6, 2)) *
        (0.9 + 0.1 * smooth(open / 1.2)) *
        (1 - (1 - LODGED.height) * down)
    };
  };

  /** Where the canopy is cut across a column, 0..1 along it. */
  const canopyStations = (strip: Strip, c: Column): number[] => {
    const steps = Math.max(1, Math.ceil((c.u1 - c.u0) / CANOPY_STEP)),
      out = [0];
    const fallen = (s: number) =>
      ACROSS.some(t => {
        const u = c.u0 + (c.u1 - c.u0) * s,
          low = c.low0 + (c.low1 - c.low0) * s,
          v = low + (c.high0 + (c.high1 - c.high0) * s - low) * t;
        return lodged(u * strip.cos - v * strip.sin, u * strip.sin + v * strip.cos, Infinity) > 0;
      });
    for (let i = 0; i < steps; i++) {
      const split = habit.lodges && [0, 0.33, 0.67, 1].some(k => fallen((i + k) / steps)) ? LODGED_SPLIT : 1;
      for (let k = 1; k <= split; k++) out.push((i + k / split) / steps);
    }
    return out;
  };
  const facets = new Map<Column, SoilFacets>();
  /**
   * The soil as it is drawn, whose facets cut the ridge's round back: height over `datum`, and slope towards +x and +y.
   * Feet set on the round ridge itself would hang over it.
   */
  const soilAt = (strip: Strip, x: number, y: number): { height: number; slope: Point } | undefined => {
    const u = x * strip.cos + y * strip.sin,
      v = -x * strip.sin + y * strip.cos;
    for (const c of strip.columns) {
      if (u < c.u0 || u > c.u1) continue;
      const lowAt = (s: number) => c.low0 + (c.low1 - c.low0) * s,
        widthAt = (s: number) => c.high0 + (c.high1 - c.high0) * s - lowAt(s),
        s = (u - c.u0) / (c.u1 - c.u0),
        t = (v - lowAt(s)) / Math.max(1e-6, widthAt(s));
      if (t < -1e-6 || t > 1 + 1e-6) continue;
      const { along, heights } = facets.get(c)!,
        next = (stops: readonly number[], at: number) => {
          const k = stops.findIndex(stop => stop >= at);
          return Math.max(1, k < 0 ? stops.length - 1 : k);
        };
      const i = next(along, s),
        k = next(ACROSS, t);
      const corner = (di: number, dk: number) => {
        const cut = along[i - di];
        return [
          c.u0 + (c.u1 - c.u0) * cut,
          lowAt(cut) + widthAt(cut) * ACROSS[k - dk],
          heights[(i - di) * ACROSS.length + k - dk]
        ] as const;
      };
      // The two facets of a quad meet along the line from its first corner to the last, as in the canopy's index.
      const [au, av, ah] = corner(1, 1),
        [bu, bv, bh] = corner(0, 0),
        [cu, cv, ch] = (bu - au) * (v - av) - (bv - av) * (u - au) < 0 ? corner(0, 1) : corner(1, 0);
      const area = (bu - au) * (cv - av) - (bv - av) * (cu - au);
      if (Math.abs(area) < 1e-6) return { height: ah, slope: [0, 0] };
      const du = ((bh - ah) * (cv - av) - (ch - ah) * (bv - av)) / area,
        dv = ((ch - ah) * (bu - au) - (bh - ah) * (cu - au)) / area;
      return {
        height: ah + du * (u - au) + dv * (v - av),
        slope: [du * strip.cos - dv * strip.sin, du * strip.sin + dv * strip.cos]
      };
    }
  };
  const sideTop = habit.height + SIDE_RISE;
  const surfaces = furlongs.map(
    (_, furlong): CropSurface => ({
      furlong,
      canopy: { position: [], push: [], crop: [], index: [] },
      sides: { position: [], push: [], edge: [], crop: [], index: [] }
    })
  );
  const tiles = new Map<number, Strip[]>();
  for (const strip of strips) {
    const { canopy, sides } = surfaces[strip.furlong],
      tint = tintOf(strip.serial);
    const local = (x: number, y: number, h: number) => [x - origin[0], h - datum, origin[1] - y];
    for (const c of strip.columns) {
      const along = canopyStations(strip, c),
        steps = along.length - 1,
        base = canopy.position.length / 3,
        heights: number[] = [];
      facets.set(c, { along, heights });
      for (const s of along) {
        const u = c.u0 + (c.u1 - c.u0) * s,
          low = c.low0 + (c.low1 - c.low0) * s,
          high = c.high0 + (c.high1 - c.high0) * s;
        for (const t of ACROSS) {
          const v = low + (high - low) * t,
            x = u * strip.cos - v * strip.sin,
            y = u * strip.sin + v * strip.cos,
            open = openDistance(strip, x, y),
            { ridge, height } = crop(strip, x, y, open),
            rise = Math.max(0, habit.height - CANOPY_DEPTH) * height;
          heights.push(groundAt(x, y) + ridge - datum);
          canopy.push.push(...(open < 0.05 ? inward(strip, x, y) : [0, 0]), 1 - (2 * t - 1) ** 2, rise);
          canopy.position.push(...local(x, y, groundAt(x, y) + ridge + rise));
          canopy.crop.push(...tint, strip.serial);
        }
      }
      const across = ACROSS.length;
      for (let i = 0; i < steps; i++)
        for (let k = 0; k + 1 < across; k++) {
          const a = base + i * across + k,
            b = a + across;
          canopy.index.push(a, b, b + 1, a, b + 1, a + 1);
        }
    }
    for (const [ax, ay, bx, by] of habit.height ? strip.open : []) {
      const length = Math.hypot(bx - ax, by - ay),
        steps = Math.max(1, Math.ceil(length / SIDE_STEP)),
        base = sides.position.length / 3;
      const [nx, ny] = edgeNormal(strip, [ax, ay, bx, by]);
      // The picture starts elsewhere on every side.
      const start = cropHash(Math.round(ax * 10), Math.round(ay * 10), 3) * 2.4;
      for (let i = 0; i <= steps; i++) {
        const s = i / steps,
          x = ax + (bx - ax) * s,
          y = ay + (by - ay) * s,
          ground = groundAt(x, y),
          { height } = crop(strip, x, y, 0);
        for (const top of [0, 1]) {
          sides.position.push(...local(x, y, top ? ground + sideTop * height : ground - 0.12));
          sides.push.push(nx, -ny);
          sides.edge.push(start + length * s, top ? sideTop : -0.12 / height);
          sides.crop.push(...tint, strip.serial);
        }
      }
      for (let i = 0; i < steps; i++) {
        const a = base + i * 2;
        sides.index.push(a, a + 2, a + 3, a, a + 3, a + 1);
      }
    }
    for (let ix = Math.floor(strip.box[0] / CROP_TILE_METERS); ix * CROP_TILE_METERS <= strip.box[2]; ix++)
      for (let iy = Math.floor(strip.box[1] / CROP_TILE_METERS); iy * CROP_TILE_METERS <= strip.box[3]; iy++) {
        const key = cropTileKey(ix, iy),
          list = tiles.get(key);
        if (list) list.push(strip);
        else tiles.set(key, [strip]);
      }
  }

  const tileGround = (ix: number, iy: number, meters: number) =>
    groundAt((ix + 0.5) * meters, (iy + 0.5) * meters) - datum;
  const stripsAt = (ix: number, iy: number, meters: number) => {
    const k = meters / CROP_TILE_METERS;
    return tiles.get(cropTileKey(Math.floor((ix + 0.5) * k), Math.floor((iy + 0.5) * k)));
  };
  return {
    surfaces,
    tileGround,
    standingAt(x, y) {
      let best: { inside: number; soil: number } | undefined;
      const beside = new Set<Strip>();
      for (const dx of [-NEARBY, NEARBY])
        for (const dy of [-NEARBY, NEARBY])
          for (const strip of stripsAt(
            Math.floor((x + dx) / CROP_TILE_METERS),
            Math.floor((y + dy) / CROP_TILE_METERS),
            CROP_TILE_METERS
          ) ?? [])
            beside.add(strip);
      for (const strip of beside) {
        if (contains(strip, x, y))
          return { inside: openDistance(strip, x, y), soil: soilAt(strip, x, y)?.height ?? groundAt(x, y) - datum };
        const inside = -openDistance(strip, x, y);
        if (inside > -NEARBY && !(best && best.inside >= inside)) best = { inside, soil: groundAt(x, y) - datum };
      }
      return best;
    },
    hasTile: (ix, iy, meters) => !!stripsAt(ix, iy, meters),
    fillTile(ix, iy, meters, out) {
      const here = stripsAt(ix, iy, meters) ?? [],
        ground = tileGround(ix, iy, meters),
        cx = (ix + 0.5) * meters,
        cy = (iy + 0.5) * meters,
        room = Math.min(cropTileRoom(meters), Math.floor(out.length / CLUMP_FLOATS));
      let count = 0,
        low = Infinity,
        high = -Infinity;
      /** `hx`, `hy`: what the clump's random numbers hang on, so that both sizes of square draw the same clump. */
      const add = (strip: Strip, x: number, y: number, open: number, hx: number, hy: number) => {
        const { ridge, height, down } = crop(strip, x, y, open),
          soil = soilAt(strip, x, y),
          tone = 0.9 + 0.2 * cropHash(hx, hy, 13),
          tint = tintOf(strip.serial),
          bottom = (soil?.height ?? groundAt(x, y) + ridge - datum) - ground,
          steep = (slope: number) => Math.max(-STEEPEST, Math.min(STEEPEST, slope));
        low = Math.min(low, bottom);
        high = Math.max(high, bottom);
        // Wind and rain comb the crop the same way over some metres; single clumps differ a little.
        const comb = 0.2 * Math.max(0, noise(x, y, 31, 6) + 0.35),
          windX = noise(x, y, 17, 4),
          windY = noise(x, y, 17, 5),
          fall = (down * LODGED.lean) / Math.max(0.05, Math.hypot(windX, windY));
        const o = count++ * CLUMP_FLOATS;
        out[o] = x - cx;
        out[o + 1] = bottom;
        out[o + 2] = cy - y;
        out[o + 3] = cropHash(hx, hy, 14) * Math.PI * 2;
        // Beside the edge a clump is narrower, so its stalks keep inside the strip.
        out[o + 4] = Math.min(1, (habit.slimness ?? 0.35) + open);
        out[o + 5] = height * (0.94 + 0.12 * cropHash(hx, hy, 12));
        out[o + 6] = windX * (comb + fall) + (cropHash(hx, hy, 15) - 0.5) * 0.12;
        out[o + 7] = windY * (comb + fall) + (cropHash(hx, hy, 16) - 0.5) * 0.12;
        out[o + 8] = tint[0] * tone;
        out[o + 9] = tint[1] * tone;
        out[o + 10] = tint[2] * tone;
        out[o + 11] = steep(soil?.slope[0] ?? 0);
        out[o + 12] = -steep(soil?.slope[1] ?? 0);
      };
      const cells = Math.round(meters / CLUMP_METERS);
      for (let i = 0; i < cells; i++)
        for (let j = 0; j < cells; j++) {
          const gx = ix * cells + i,
            gy = iy * cells + j,
            x = (gx + cropHash(gx, gy, 10)) * CLUMP_METERS,
            y = (gy + cropHash(gx, gy, 11)) * CLUMP_METERS,
            strip = here.find(s => contains(s, x, y));
          if (!strip) continue;
          const open = openDistance(strip, x, y);
          if (open >= EDGE_CLEARANCE) add(strip, x, y, open, gx, gy);
        }
      // The outermost stalks, which one sees down to the soil, stand in a closer row.
      const x0 = ix * meters,
        y0 = iy * meters;
      for (const strip of habit.height ? here : [])
        strip.open.forEach((edge, e) => {
          const [ax, ay, bx, by] = edge,
            reach = EDGE_ROW_INSET + 0.2;
          if (
            Math.max(ax, bx) < x0 - reach ||
            Math.min(ax, bx) > x0 + meters + reach ||
            Math.max(ay, by) < y0 - reach ||
            Math.min(ay, by) > y0 + meters + reach
          )
            return;
          const length = Math.hypot(bx - ax, by - ay),
            steps = Math.floor(length / EDGE_CLUMP_METERS),
            [nx, ny] = edgeNormal(strip, edge);
          for (let k = 0; k < steps && count < room; k++) {
            const hx = strip.serial * 64 + e,
              s = (k + 0.2 + 0.6 * cropHash(hx, k, 20)) / steps,
              inset = EDGE_ROW_INSET + 0.15 * (cropHash(hx, k, 21) - 0.4),
              x = ax + (bx - ax) * s + nx * inset,
              y = ay + (by - ay) * s + ny * inset;
            if (x < x0 || y < y0 || x >= x0 + meters || y >= y0 + meters || !contains(strip, x, y)) continue;
            const open = openDistance(strip, x, y);
            if (open >= EDGE_CLEARANCE) add(strip, x, y, open, hx + 100000, k);
          }
        });
      return { count, low: count ? low : 0, high: count ? high : 0, ground };
    },
    fillWeeds(ix, iy, out) {
      const meters = CROP_TILE_METERS,
        here = stripsAt(ix, iy, meters) ?? [],
        ground = tileGround(ix, iy, meters),
        cx = (ix + 0.5) * meters,
        cy = (iy + 0.5) * meters,
        cells = meters / WEED_METERS,
        blocks = meters / WEED_PATCH_METERS,
        each = cells / blocks,
        kinds = weedKinds(habit);
      let count = 0;
      const plant = (gx: number, gy: number, chances: readonly number[]) => {
        const draw = cropHash(gx, gy, 30),
          total = chances.reduce((n, c) => n + c, 0);
        if (draw >= total * (1 + WEED_EDGE.more)) return;
        const x = (gx + cropHash(gx, gy, 31)) * WEED_METERS,
          y = (gy + cropHash(gx, gy, 32)) * WEED_METERS,
          strip = here.find(s => contains(s, x, y));
        if (!strip) return;
        const open = openDistance(strip, x, y),
          more = 1 + WEED_EDGE.more * (1 - smooth(open / WEED_EDGE.meters));
        const share = more * weediness(strip.serial);
        if (open < EDGE_CLEARANCE || draw >= total * share) return;
        const { ridge, height, down } = crop(strip, x, y, open);
        if (down > 0.2) return;
        let k = 0;
        for (let rest = draw / share - chances[0]; rest >= 0 && k < kinds.length - 1; rest -= chances[k]) k++;
        const { plants, ...reach } = WEED_PLANTS[kinds[k]];
        let i = 0;
        for (let rest = cropHash(gx, gy, 33) - plants[0][1]; rest >= 0 && i < plants.length - 1; rest -= plants[i][1])
          i++;
        const o = count++ * WEED_FLOATS;
        out[o] = x - cx;
        out[o + 1] = (soilAt(strip, x, y)?.height ?? groundAt(x, y) + ridge - datum) - ground;
        out[o + 2] = cy - y;
        out[o + 3] = cropHash(gx, gy, 34) * Math.PI * 2;
        out[o + 4] = Math.min(
          reach.max,
          (habit.height * height || 1) * (reach.low + (reach.high - reach.low) * cropHash(gx, gy, 35))
        );
        // They bend with the corn round them, less than it does.
        const comb = 0.12 * Math.max(0, noise(x, y, 31, 6) + 0.35);
        out[o + 5] = noise(x, y, 17, 4) * comb + (cropHash(gx, gy, 36) - 0.5) * 0.16;
        out[o + 6] = noise(x, y, 17, 5) * comb + (cropHash(gx, gy, 37) - 0.5) * 0.16;
        out[o + 7] = plants[i][0] + 0.999 * cropHash(gx, gy, 38);
      };
      const room = Math.min(WEED_ROOM, Math.floor(out.length / WEED_FLOATS));
      for (let bx = 0; kinds.length && bx < blocks; bx++)
        for (let by = 0; by < blocks; by++) {
          const x = cx + (bx + 0.5 - blocks / 2) * WEED_PATCH_METERS,
            y = cy + (by + 0.5 - blocks / 2) * WEED_PATCH_METERS,
            chances = weedChances(habit, kinds, x, y);
          for (let i = 0; i < each; i++)
            for (let j = 0; j < each && count < room; j++)
              plant(ix * cells + bx * each + i, iy * cells + by * each + j, chances);
        }
      return count;
    }
  };
}
