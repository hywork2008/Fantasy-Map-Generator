import { expect, it } from "vitest";
import type { Point } from "@/city-editor/types/primitives";
import { cropTileRoom, planCrop } from "./cropFieldPlan";
import { type CropHabit, WHEAT_BY_PERIOD } from "./cropPeriod";
import { CLUMP_FLOATS, CROP_TILE_METERS, STAND_TILE_METERS, WEED_FLOATS, WEED_ROOM } from "./cropPlanSettings";
import type { CropFurlong } from "./cropStrips";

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
const FIELD: CropFurlong = {
  id: "a",
  angle: ANGLE,
  strips: [
    { outer: strip(0, 8), holes: [] },
    { outer: strip(8, 18), holes: [POND] }
  ]
};
const sown = (p: Point) => FIELD.strips.some(s => inside(p, s.outer) && !s.holes.some(h => inside(p, h)));
const plan = (heightAt?: (p: Point) => number, habit?: CropHabit, field = FIELD) =>
  planCrop([field], () => [1, 1, 1], heightAt, [0, 0], 0, habit);

/** Every clump of the field in plan metres, by tiles of the given side. */
function clumps(meters: number, wheat = plan()) {
  const out: number[][] = [],
    buffer = new Float32Array(cropTileRoom(meters) * CLUMP_FLOATS);
  for (let ix = Math.floor(-60 / meters); ix * meters < 160; ix++)
    for (let iy = Math.floor(-60 / meters); iy * meters < 100; iy++) {
      if (!wheat.hasTile(ix, iy, meters)) continue;
      const { count, ground } = wheat.fillTile(ix, iy, meters, buffer);
      expect(count).toBeLessThanOrEqual(cropTileRoom(meters));
      for (let i = 0; i < count; i++) {
        const [x, h, z, ...rest] = buffer.subarray(i * CLUMP_FLOATS, (i + 1) * CLUMP_FLOATS);
        out.push([(ix + 0.5) * meters + x, (iy + 0.5) * meters - z, h + ground, ...rest]);
      }
    }
  return out;
}

it("roots every clump in a strip, clear of its open edges, and leaves no gap between neighbouring strips", () => {
  const all = clumps(CROP_TILE_METERS);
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
  const large = clumps(CROP_TILE_METERS).map(key).sort();
  expect(clumps(CROP_TILE_METERS).map(key).sort()).toEqual(large);
  expect(clumps(STAND_TILE_METERS).map(key).sort()).toEqual(large);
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
  const roots = (p: typeof old) => clumps(CROP_TILE_METERS, p).map(c => c.slice(0, 3));
  expect(roots(modern)).toEqual(roots(old));
});

it("plants flowers in patches inside the strips, under the ears, and hardly any once there are weedkillers", () => {
  const field: CropFurlong = {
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
  const flowers = (habit: CropHabit) => {
    const wheat = plan(undefined, habit, field),
      buffer = new Float32Array(WEED_ROOM * WEED_FLOATS),
      squares: number[] = [];
    for (let ix = 0; ix < 10; ix++)
      for (let iy = 0; iy < 10; iy++) {
        const count = wheat.fillWeeds(ix, iy, buffer);
        squares.push(count);
        for (let o = 0; o < count * WEED_FLOATS; o += WEED_FLOATS) {
          for (const v of [(ix + 0.5) * CROP_TILE_METERS + buffer[o], (iy + 0.5) * CROP_TILE_METERS - buffer[o + 2]]) {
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
  const field: CropFurlong = {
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
  const fallen = (habit: CropHabit) => {
    const wheat = plan(undefined, habit, field),
      buffer = new Float32Array(cropTileRoom(CROP_TILE_METERS) * CLUMP_FLOATS);
    let all = 0,
      down = 0;
    for (let ix = -13; ix < 13; ix++)
      for (let iy = -13; iy < 13; iy++) {
        if (!wheat.hasTile(ix, iy, CROP_TILE_METERS)) continue;
        const { count } = wheat.fillTile(ix, iy, CROP_TILE_METERS, buffer);
        all += count;
        for (let o = 0; o < count * CLUMP_FLOATS; o += CLUMP_FLOATS) {
          if (Math.hypot(buffer[o + 6], buffer[o + 7]) < 0.5) continue;
          down++;
          const x = (ix + 0.5) * CROP_TILE_METERS + buffer[o],
            y = (iy + 0.5) * CROP_TILE_METERS - buffer[o + 2];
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

it("roots every clump on the facets the soil is drawn with, and gives it their slope", () => {
  const hill = plan(([x, y]) => 20 + 3 * Math.sin(x / 25) + y * 0.08),
    { position, push, index } = hill.surfaces[0].canopy;
  // The soil's mesh is the canopy's, let down by the crop's height.
  const facets = Array.from({ length: index.length / 3 }, (_, t) =>
    [0, 1, 2].map(k => {
      const i = index[t * 3 + k];
      return [position[i * 3], -position[i * 3 + 2], position[i * 3 + 1] - push[i * 4 + 3]];
    })
  );
  const roots = clumps(CROP_TILE_METERS, hill);
  let checked = 0;
  for (const root of roots.filter((_, i) => i % 7 === 0)) {
    const [x, y, h] = root,
      [slopeX, slopeZ] = root.slice(-2);
    for (const [a, b, c] of facets) {
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (area < 0.01) continue;
      const heightAt = (px: number, py: number) => {
        const s = ((px - a[0]) * (c[1] - a[1]) - (py - a[1]) * (c[0] - a[0])) / area,
          t = ((b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0])) / area;
        return { within: s > 0.01 && t > 0.01 && s + t < 0.99, height: a[2] + s * (b[2] - a[2]) + t * (c[2] - a[2]) };
      };
      const here = heightAt(x, y);
      if (!here.within) continue;
      checked++;
      expect(h).toBeCloseTo(here.height, 3);
      expect(slopeX).toBeCloseTo(heightAt(x + 1, y).height - here.height, 3);
      expect(slopeZ).toBeCloseTo(heightAt(x, y - 1).height - here.height, 3);
    }
  }
  expect(checked).toBeGreaterThan(roots.length / 7 / 1.2);
});
