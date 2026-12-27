import * as THREE from "three";
import type { ForestPiece } from "@/buildings/landscape/forestAssetManifest";
import type { TreeSpecies } from "@/buildings/landscape/trees";
import type { ForestDensity } from "@/city-editor/generators/forestStand";
import type { Point } from "@/city-editor/types/primitives";
import type { ForestFloorLook, Rgb } from "./forestFloorLook";

/** Where the forest floor lies and what stands on it. Plan metres throughout. */

export interface ForestFloorRegion {
  outer: readonly (readonly [number, number])[];
  holes: readonly (readonly (readonly [number, number])[])[];
}

/** The distance to the wood's edge is kept up to this many metres on both sides. */
export const EDGE_REACH = 16;

export interface ForestEdgeMap {
  /** Metres inside the wood's edge, negative outside, from -EDGE_REACH to EDGE_REACH in one byte. */
  data: Uint8Array;
  size: number;
  /** South-west corner and side of the square it covers. */
  corner: Point;
  meters: number;
  at(x: number, y: number): number;
}

/** How deep in the wood every place of the frame lies, at about two metres a texel. */
export function forestEdgeMap(
  regions: readonly ForestFloorRegion[],
  center: readonly [number, number],
  meters: number
): ForestEdgeMap {
  const size = Math.min(1024, Math.max(128, 2 ** Math.ceil(Math.log2(meters / 2)))),
    cell = meters / size,
    corner: Point = [center[0] - meters / 2, center[1] - meters / 2],
    near = new Float32Array(size * size).fill(EDGE_REACH),
    inside = new Uint8Array(size * size),
    clamp = (value: number) => Math.max(0, Math.min(size - 1, value));
  for (const { outer, holes } of regions) {
    const rings = [outer, ...holes].map(ring =>
      ring.map(([x, y]) => [(x - corner[0]) / cell - 0.5, (y - corner[1]) / cell - 0.5])
    );
    const crossings: number[][] = [];
    for (const ring of rings)
      for (let i = 0; i < ring.length; i++) {
        const [ax, ay] = ring[i],
          [bx, by] = ring[(i + 1) % ring.length],
          [low, high] = ay < by ? [ay, by] : [by, ay];
        for (let row = Math.max(0, Math.ceil(low)); row < Math.min(size, high); row++) {
          crossings[row] ??= [];
          crossings[row].push(ax + ((row - ay) * (bx - ax)) / (by - ay));
        }
        const reach = EDGE_REACH / cell,
          [dx, dy] = [bx - ax, by - ay],
          square = dx * dx + dy * dy || 1;
        for (let row = clamp(Math.floor(low - reach)); row <= clamp(Math.ceil(high + reach)); row++) {
          // Only the band the edge can reach in this row: a long slanting edge has a large box.
          const t0 = dy ? (row - reach - ay) / dy : 0,
            t1 = dy ? (row + reach - ay) / dy : 1,
            [s0, s1] = [Math.max(0, Math.min(t0, t1)), Math.min(1, Math.max(t0, t1))],
            [x0, x1] = [ax + dx * s0, ax + dx * s1];
          for (
            let column = clamp(Math.floor(Math.min(x0, x1) - reach));
            column <= clamp(Math.ceil(Math.max(x0, x1) + reach));
            column++
          ) {
            const t = Math.max(0, Math.min(1, ((column - ax) * dx + (row - ay) * dy) / square)),
              distance = Math.hypot(column - ax - t * dx, row - ay - t * dy) * cell,
              i2 = row * size + column;
            if (distance < near[i2]) near[i2] = distance;
          }
        }
      }
    crossings.forEach((row, y) => {
      row.sort((a, b) => a - b);
      for (let i = 0; i + 1 < row.length; i += 2)
        inside.fill(1, y * size + Math.max(0, Math.ceil(row[i])), y * size + Math.min(size, Math.ceil(row[i + 1])));
    });
  }
  const data = new Uint8Array(size * size);
  for (let i = 0; i < data.length; i++)
    data[i] = Math.round(((inside[i] ? near[i] : -near[i]) / EDGE_REACH) * 127.5 + 127.5);
  return {
    data,
    size,
    corner,
    meters,
    at(x, y) {
      const column = Math.floor((x - corner[0]) / cell),
        row = Math.floor((y - corner[1]) / cell);
      if (column < 0 || row < 0 || column >= size || row >= size) return -EDGE_REACH;
      return ((data[row * size + column] - 127.5) / 127.5) * EDGE_REACH;
    }
  };
}

export function forestEdgeTexture({ data, size }: ForestEdgeMap): THREE.DataTexture {
  const map = new THREE.DataTexture(data, size, size, THREE.RedFormat);
  map.name = "forest-edge";
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

/** Groves of one species apart from the rest of the wood: the crowns drawn on the floor keep to them too. */
export interface ForestGroves {
  species: TreeSpecies;
  at(x: number, y: number): boolean;
}

/** Metres a texel of the groves' map. */
const GROVE_CELL = 6;
export function forestGroveTexture({ at }: ForestGroves, { corner, meters }: ForestEdgeMap): THREE.DataTexture {
  const size = Math.min(512, Math.max(16, 2 ** Math.ceil(Math.log2(meters / GROVE_CELL)))),
    place = (index: number, from: number) => from + ((index + 0.5) * meters) / size,
    data = Uint8Array.from({ length: size * size }, (_, i) =>
      at(place(i % size, corner[0]), place(Math.floor(i / size), corner[1])) ? 255 : 0
    ),
    map = new THREE.DataTexture(data, size, size, THREE.RedFormat);
  map.name = "forest-groves";
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

/** Daylight that reaches the floor well inside a wood of each density; dense: under closed crowns, and under low trees. */
const FLOOR_LIGHT = { sparse: 0.55, standard: 0.32, dense: { closed: 0.04, open: 0.12 } } as const;
export function floorLight(density: ForestDensity, { low }: Pick<ForestFloorLook, "low">): number {
  if (density !== "dense") return FLOOR_LIGHT[density];
  const { closed, open } = FLOOR_LIGHT.dense;
  return closed + (open - closed) * low;
}

/** Things on the floor are made in squares of this side; the camera sees each kind up to its range. */
export const FLOOR_TILE = 32;
export const FLOOR_ITEM_FLOATS = 12;
/** Place and turn; size, range, flatness and lean; colour. */
export const FLOOR_ITEM_ATTRIBUTES = { itemPlace: 4, itemShape: 4, itemTint: 4 } as const;
export const FLOOR_ITEM_RANGE = 240;

export interface FloorItem {
  piece: ForestPiece;
  x: number;
  y: number;
  turn: number;
  size: number;
  /** Distance at which it has shrunk away. */
  range: number;
  flat: number;
  tint: Rgb;
}

/** The litter thins out over this many metres at the wood's edge: nothing stands on the bare ground there. */
const EDGE_FRAY = 2.2;
/** Boulders show most where nothing grows over them. */
const STONY: Record<ForestDensity, number> = { sparse: 0.6, standard: 1, dense: 1.6 };

/** A small fast generator, seeded by square and wood. */
function generator(seed: number, x: number, y: number) {
  let state = (seed ^ Math.imul(x, 0x9e3779b1) ^ Math.imul(y, 0x85ebca6b)) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
  };
}

/** Smooth noise of 0..1 over some `scale` metres, for things that keep together. */
function clumps(seed: number, x: number, y: number, scale: number): number {
  const [gx, gy] = [Math.floor(x / scale), Math.floor(y / scale)],
    ease = (t: number) => t * t * (3 - 2 * t),
    [u, v] = [ease(x / scale - gx), ease(y / scale - gy)],
    corner = (i: number, j: number) => generator(seed ^ 0x5bd1e995, gx + i, gy + j)();
  return (corner(0, 0) * (1 - u) + corner(1, 0) * u) * (1 - v) + (corner(0, 1) * (1 - u) + corner(1, 1) * u) * v;
}

/** Half the width of each piece where it meets the ground, for one of size 1: that far it keeps from a trunk. */
const REACH: Record<ForestPiece, number> = {
  rock0: 0.5,
  rock1: 0.5,
  rock2: 0.5,
  log: 1.5,
  fern: 0.35,
  shrub: 0.3,
  grass: 0.12
};

/** Tries a hectare. What grows needs light, boulders come in groups. */
const TRIES = { rock: 26, stone: 95, log: 5, fern: 420, shrub: 170, grass: 520 } as const;

/**
 * What lies and grows in one square of the floor, the same whenever it is asked for. `edge` gives the metres inside the
 * wood's edge, `trunk` whether a tree stands within some metres of a place.
 */
export function floorItems(
  seed: number,
  ix: number,
  iy: number,
  edge: (x: number, y: number) => number,
  density: ForestDensity,
  look: Pick<ForestFloorLook, "ground" | "autumn" | "bare" | "low">,
  trunk: (x: number, y: number, reach: number) => boolean = () => false
): FloorItem[] {
  const random = generator(seed, ix, iy),
    items: FloorItem[] = [],
    light = floorLight(density, look),
    { dry, needles } = look.ground,
    // Plants that die back are brown in autumn and mostly gone once the trees are bare.
    dying = Math.min(1, look.autumn + look.bare),
    hectares = FLOOR_TILE ** 2 / 10000;
  const scatter = (
    tries: number,
    chance: (x: number, y: number, inside: number) => number,
    make: (r: () => number) => Omit<FloorItem, "x" | "y" | "turn">
  ) => {
    const expected = tries * hectares,
      count = Math.floor(expected) + (random() < expected % 1 ? 1 : 0);
    for (let i = 0; i < count; i++) {
      const x = (ix + random()) * FLOOR_TILE,
        y = (iy + random()) * FLOOR_TILE,
        turn = random() * Math.PI * 2,
        luck = random(),
        made = make(random),
        inside = edge(x, y);
      if (inside > made.size + EDGE_FRAY && luck < chance(x, y, inside) && !trunk(x, y, REACH[made.piece] * made.size))
        items.push({ x, y, turn, ...made });
    }
  };
  const grey = (r: () => number): Rgb => {
      const shade = 0.5 + r() * 0.3;
      return [shade * (dry ? 1.2 : 1), shade, shade * (dry ? 0.85 : 0.97)];
    },
    rock = (r: () => number) => `rock${Math.floor(r() * 3)}` as ForestPiece,
    stony = (x: number, y: number) => Math.max(0, clumps(seed, x, y, 46) - 0.45) * 2.4,
    lit = (inside: number) => light + 0.6 * Math.max(0, 1 - inside / 13);
  scatter(TRIES.rock * STONY[density], stony, r => {
    const size = 0.7 + 1.9 * r() ** 2.2;
    return {
      piece: rock(r),
      size,
      range: Math.min(FLOOR_ITEM_RANGE, 90 + size * 75),
      flat: 0.7 + r() * 0.45,
      tint: grey(r)
    };
  });
  scatter(
    TRIES.stone,
    (x, y) => 0.12 + stony(x, y),
    r => {
      const size = 0.16 + 0.4 * r() ** 2;
      return { piece: rock(r), size, range: 30 + size * 110, flat: 0.6 + r() * 0.4, tint: grey(r) };
    }
  );
  scatter(
    TRIES.log,
    () => 0.75 * (1 - dry),
    r => ({
      piece: "log",
      size: 0.7 + r() * 0.7,
      range: 120,
      flat: 1,
      tint: [0.9 + r() * 0.2, 0.95, 0.95]
    })
  );
  const patch = (x: number, y: number, shift: number) =>
    Math.max(0, Math.min(1, (clumps(seed + shift, x, y, 19) - 0.42) * 3.2));
  scatter(
    TRIES.fern,
    (x, y, inside) => lit(inside) * 0.9 * patch(x, y, 1) * (1 - dry) * (1 - 0.7 * look.bare),
    r => {
      const k = 0.8 + r() * 0.35;
      return {
        piece: "fern",
        size: (0.6 + r() * 0.55) * (1 - 0.3 * look.bare),
        range: 60,
        flat: 1 - 0.55 * look.bare,
        // Bracken turns fox-red and lies down.
        tint: [k * (1 + 1.3 * dying), k * (1 - 0.35 * dying), k * (1 - 0.1 * dying)]
      };
    }
  );
  scatter(
    TRIES.shrub,
    (x, y, inside) => lit(inside) * 0.8 * patch(x, y, 2) * (1 - dry) * (1 - look.bare * (1 - needles)),
    r => {
      const k = 0.8 + r() * 0.4;
      return {
        piece: "shrub",
        size: 0.7 + r() * 0.9,
        range: 55,
        flat: 0.85 + r() * 0.3,
        tint: [k * (1 + 1.6 * look.autumn), k, k * (1 - 0.3 * look.autumn)]
      };
    }
  );
  scatter(
    TRIES.grass,
    (x, y, inside) => lit(inside) * patch(x, y, 3),
    r => {
      const k = 0.8 + r() * 0.4,
        straw = Math.max(dry, 0.65 * dying);
      return {
        piece: "grass",
        size: 0.6 + r() * 0.6,
        range: 45,
        flat: 0.8 + r() * 0.3,
        tint: [k * (1 + 0.9 * straw), k * (1 + 0.25 * straw), k * (1 + 0.1 * straw)]
      };
    }
  );
  return items;
}
