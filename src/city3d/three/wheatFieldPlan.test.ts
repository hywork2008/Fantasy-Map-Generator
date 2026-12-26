import { expect, it } from "vitest";
import type { Point } from "@/city-editor/types/primitives";
import {
  planWheat,
  WHEAT_CLUMP_FLOATS,
  WHEAT_STAND_TILE_METERS,
  WHEAT_TILE_METERS,
  WHEAT_WEED_FLOATS,
  WHEAT_WEED_ROOM,
  type WheatFurlong,
  wheatTileRoom
} from "./wheatFieldPlan";
import { WHEAT_BY_PERIOD, type WheatHabit } from "./wheatPeriod";

const inside = ([x, y]: Point, ring: readonly Point[]) => {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
    if (
      ring[i][1] > y !== ring[j][1] > y &&
      x < ((ring[j][0] - ring[i][0]) * (y - ring[i][1])) / (ring[j][1] - ring[i][1]) + ring[i][0]
    )
      hit = !hit;
  return hit;
};
const areaOf = (ring: readonly Point[]) =>
  Math.abs(
    ring.reduce((n, p, i) => n + p[0] * ring[(i + 1) % ring.length][1] - ring[(i + 1) % ring.length][0] * p[1], 0)
  ) / 2;

/** Two bending strips side by side, turned by 0.4; the second has a pond cut out of it. */
const ANGLE = 0.4;
const turn = ([u, v]: Point): Point => [
  30 + u * Math.cos(ANGLE) - v * Math.sin(ANGLE),
  -20 + u * Math.sin(ANGLE) + v * Math.cos(ANGLE)
];
const bend = (u: number) => 3 * Math.sin((u / 90 - 0.5) * Math.PI);
const strip = (from: number, to: number): Point[] => {
  const us = Array.from({ length: 13 }, (_, i) => (i * 90) / 12);
  return [...us.map((u): Point => [u, from + bend(u)]), ...us.reverse().map((u): Point => [u, to + bend(u)])].map(turn);
};
const POND: Point[] = (
  [
    [40, 11],
    [40, 15],
    [46, 15],
    [46, 11]
  ] as Point[]
).map(turn);
const FIELD: WheatFurlong = {
  id: "a",
  angle: ANGLE,
  strips: [
    { outer: strip(0, 8), holes: [] },
    { outer: strip(8, 18), holes: [POND] }
  ]
};
const sown = (p: Point) => FIELD.strips.some(s => inside(p, s.outer) && !s.holes.some(h => inside(p, h)));
const plan = (heightAt?: (p: Point) => number, habit?: WheatHabit, field = FIELD) =>
  planWheat([field], () => [1, 1, 1], heightAt, [0, 0], 0, habit);

/** Every clump of the field in plan metres, by tiles of the given side. */
function clumps(meters: number, wheat = plan()) {
  const out: number[][] = [],
    buffer = new Float32Array(wheatTileRoom(meters) * WHEAT_CLUMP_FLOATS);
  for (let ix = Math.floor(-60 / meters); ix * meters < 160; ix++)
    for (let iy = Math.floor(-60 / meters); iy * meters < 100; iy++) {
      if (!wheat.hasTile(ix, iy, meters)) continue;
      const { count, ground } = wheat.fillTile(ix, iy, meters, buffer);
      expect(count).toBeLessThanOrEqual(wheatTileRoom(meters));
      for (let i = 0; i < count; i++) {
        const [x, h, z, ...rest] = buffer.subarray(i * WHEAT_CLUMP_FLOATS, (i + 1) * WHEAT_CLUMP_FLOATS);
        out.push([(ix + 0.5) * meters + x, (iy + 0.5) * meters - z, h + ground, ...rest]);
      }
    }
  return out;
}

it("roots every clump in a strip, clear of its open edges, and leaves no gap between neighbouring strips", () => {
  const all = clumps(WHEAT_TILE_METERS);
  expect(all.length).toBeGreaterThan(1.3 * (90 * 18 - 24));
  for (const [x, y] of all)
    for (const [dx, dy] of [
      [0.15, 0],
      [-0.15, 0],
      [0, 0.15],
      [0, -0.15]
    ])
      expect(sown([x + dx, y + dy])).toBe(true);
  const across = all.map(([x, y]) => {
    const u = (x - 30) * Math.cos(ANGLE) + (y + 20) * Math.sin(ANGLE);
    return -(x - 30) * Math.sin(ANGLE) + (y + 20) * Math.cos(ANGLE) - bend(u);
  });
  // The furrow at 8 m is sown as thickly as the rest.
  expect(across.filter(v => Math.abs(v - 8) < 0.5).length).toBeGreaterThan(90);
});

it("gives the same clumps on every call and in squares of either size", () => {
  const key = (c: number[]) => c.map(v => v.toFixed(3)).join();
  const large = clumps(WHEAT_TILE_METERS).map(key).sort();
  expect(clumps(WHEAT_TILE_METERS).map(key).sort()).toEqual(large);
  expect(clumps(WHEAT_STAND_TILE_METERS).map(key).sort()).toEqual(large);
});

it("covers the strips exactly with a canopy that follows the ground", () => {
  const slope = (p: Point) => 100 + p[0] * 0.1;
  const { surfaces } = plan(slope),
    { position, index } = surfaces[0].canopy;
  let covered = 0;
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k): Point => [position[index[t + k] * 3], -position[index[t + k] * 3 + 2]]);
    const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    // Every facet faces up.
    expect(cross).toBeGreaterThan(-1e-6);
    covered += cross / 2;
  }
  expect(covered).toBeCloseTo(FIELD.strips.reduce((n, s) => n + areaOf(s.outer), 0) - areaOf(POND), 1);
  for (let i = 0; i < position.length; i += 3) {
    const rise = position[i + 1] - slope([position[i], -position[i + 2]]);
    // Landraces 1.6 m tall, on ridges of up to 0.38 m.
    expect(rise).toBeGreaterThan(0.8);
    expect(rise).toBeLessThan(2);
  }
});

it("closes the crop's side round the field and the pond, not between neighbours", () => {
  const { edge, index } = plan().surfaces[0].sides;
  let length = 0;
  for (let t = 0; t < index.length; t += 6) length += edge[index[t + 1] * 2] - edge[index[t] * 2];
  const around = (ring: readonly Point[]) =>
    ring.reduce(
      (n, p, i) => n + Math.hypot(ring[(i + 1) % ring.length][0] - p[0], ring[(i + 1) % ring.length][1] - p[1]),
      0
    );
  const seam = strip(8, 8).slice(0, 13);
  const shared = seam.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - seam[i][0], p[1] - seam[i][1]), 0);
  expect(length).toBeCloseTo(FIELD.strips.reduce((n, s) => n + around(s.outer), 0) - 2 * shared + around(POND), 1);
});

it("follows the height of the time in canopy and sides, on the same roots", () => {
  const { highMedieval, rocketryEra } = WHEAT_BY_PERIOD,
    old = plan(() => 0, { ...highMedieval, lodges: false }),
    modern = plan(() => 0, rocketryEra);
  const top = (p: typeof old) => Math.max(...p.surfaces[0].canopy.push.filter((_, i) => i % 4 === 3));
  expect(top(old) - top(modern)).toBeGreaterThan(0.6);
  const sideTop = (p: typeof old) => Math.max(...p.surfaces[0].sides.edge.filter((_, i) => i % 2 === 1));
  expect(sideTop(old) - sideTop(modern)).toBeCloseTo(highMedieval.height - rocketryEra.height, 6);
  const roots = (p: typeof old) => clumps(WHEAT_TILE_METERS, p).map(c => c.slice(0, 3));
  expect(roots(modern)).toEqual(roots(old));
});

it("plants flowers in patches inside the strips, under the ears, and hardly any once there are weedkillers", () => {
  const field: WheatFurlong = {
    id: "square",
    angle: 0,
    strips: [
      {
        outer: [
          [0, 0],
          [160, 0],
          [160, 160],
          [0, 160]
        ],
        holes: []
      }
    ]
  };
  const flowers = (habit: WheatHabit) => {
    const wheat = plan(undefined, habit, field),
      buffer = new Float32Array(WHEAT_WEED_ROOM * WHEAT_WEED_FLOATS),
      squares: number[] = [];
    for (let ix = 0; ix < 10; ix++)
      for (let iy = 0; iy < 10; iy++) {
        const count = wheat.fillWeeds(ix, iy, buffer);
        squares.push(count);
        for (let o = 0; o < count * WHEAT_WEED_FLOATS; o += WHEAT_WEED_FLOATS) {
          for (const v of [
            (ix + 0.5) * WHEAT_TILE_METERS + buffer[o],
            (iy + 0.5) * WHEAT_TILE_METERS - buffer[o + 2]
          ]) {
            expect(v).toBeGreaterThan(0.15);
            expect(v).toBeLessThan(159.85);
          }
          expect(buffer[o + 4]).toBeGreaterThan(habit.height * 0.4);
          expect(buffer[o + 4]).toBeLessThan(habit.height * 1.1);
        }
      }
    return squares;
  };
  const sum = (squares: number[]) => squares.reduce((a, b) => a + b, 0),
    old = flowers(WHEAT_BY_PERIOD.highMedieval),
    modern = flowers(WHEAT_BY_PERIOD.rocketryEra);
  // About one plant a square metre, thick in some squares and nearly none in others.
  expect(sum(old) / 160 ** 2).toBeGreaterThan(0.3);
  expect(sum(old) / 160 ** 2).toBeLessThan(1.5);
  const sorted = [...old].sort((a, b) => a - b);
  expect(sorted[90]).toBeGreaterThan(4 * sorted[10]);
  expect(sum(modern)).toBeLessThan(0.05 * sum(old));
  expect(flowers(WHEAT_BY_PERIOD.highMedieval)).toEqual(old);
});

it("lays a small part of the tall straw flat, away from the edges, and none of the short", () => {
  const field: WheatFurlong = {
    id: "wide",
    angle: 0,
    strips: Array.from({ length: 40 }, (_, i) => ({
      outer: [
        [-200, i * 10 - 200],
        [200, i * 10 - 200],
        [200, i * 10 - 190],
        [-200, i * 10 - 190]
      ],
      holes: []
    }))
  };
  const fallen = (habit: WheatHabit) => {
    const wheat = plan(undefined, habit, field),
      buffer = new Float32Array(wheatTileRoom(WHEAT_TILE_METERS) * WHEAT_CLUMP_FLOATS);
    let all = 0,
      down = 0;
    for (let ix = -13; ix < 13; ix++)
      for (let iy = -13; iy < 13; iy++) {
        if (!wheat.hasTile(ix, iy, WHEAT_TILE_METERS)) continue;
        const { count } = wheat.fillTile(ix, iy, WHEAT_TILE_METERS, buffer);
        all += count;
        for (let o = 0; o < count * WHEAT_CLUMP_FLOATS; o += WHEAT_CLUMP_FLOATS) {
          if (Math.hypot(buffer[o + 6], buffer[o + 7]) < 0.5) continue;
          down++;
          const x = (ix + 0.5) * WHEAT_TILE_METERS + buffer[o],
            y = (iy + 0.5) * WHEAT_TILE_METERS - buffer[o + 2];
          expect(200 - Math.max(Math.abs(x), Math.abs(y))).toBeGreaterThan(1.5);
        }
      }
    return down / all;
  };
  const share = fallen(WHEAT_BY_PERIOD.highMedieval);
  expect(share).toBeGreaterThan(0.001);
  expect(share).toBeLessThan(0.05);
  expect(fallen(WHEAT_BY_PERIOD.rocketryEra)).toBe(0);
});
