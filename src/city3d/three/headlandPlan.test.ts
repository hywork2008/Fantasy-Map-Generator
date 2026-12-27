import { expect, it } from "vitest";
import type { VectorPolygon } from "@/city-editor/types/vector/generation";
import { SPRING_CROPS } from "./cropPeriod";
import { CROP_TILE_METERS, WEED_FLOATS, WEED_ROOM } from "./cropPlanSettings";
import { planHeadland } from "./headlandPlan";
import { SPRING_SHARES, springCropOf } from "./springCrops";

const box = (x0: number, y0: number, x1: number, y1: number, holes: VectorPolygon["holes"] = []): VectorPolygon => ({
  outer: [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1]
  ],
  holes
});

/** Arable with a pond in it, and two strips side by side that share an edge. */
const POND = box(70, 70, 90, 90),
  ARABLE = box(0, 0, 100, 100, [POND.outer]),
  STRIPS = [box(10, 10, 60, 20), box(10, 20, 60, 30)];

const plants = () => {
  const plan = planHeadland([ARABLE], STRIPS, ([x]) => x / 10),
    buffer = new Float32Array(WEED_ROOM * WEED_FLOATS),
    out: number[][] = [];
  for (let ix = -1; ix < 8; ix++)
    for (let iy = -1; iy < 8; iy++) {
      if (!plan.hasTile(ix, iy, CROP_TILE_METERS)) continue;
      const count = plan.fillWeeds(ix, iy, buffer),
        ground = plan.tileGround(ix, iy, CROP_TILE_METERS);
      expect(count).toBeLessThan(WEED_ROOM);
      for (let o = 0; o < count * WEED_FLOATS; o += WEED_FLOATS)
        out.push([
          (ix + 0.5) * CROP_TILE_METERS + buffer[o],
          (iy + 0.5) * CROP_TILE_METERS - buffer[o + 2],
          ground + buffer[o + 1]
        ]);
    }
  return out;
};

it("grows the headland's grass on the arable, off the strips and the holes, on the ground and always the same", () => {
  const all = plants(),
    within = ([x, y]: number[], p: VectorPolygon) =>
      x > p.outer[0][0] && x < p.outer[2][0] && y > p.outer[0][1] && y < p.outer[2][1];
  expect(all.length).toBeGreaterThan(0.3 * (10000 - 400 - 1000));
  for (const plant of all) {
    expect(within(plant, ARABLE)).toBe(true);
    expect([POND, ...STRIPS].some(p => within(plant, p))).toBe(false);
    expect(plant[2]).toBeCloseTo(plant[0] / 10, 3);
  }
  expect(plants()).toEqual(all);
});

it("shares the spring field out among the crops, in runs of a few strips", () => {
  const strips = Array.from({ length: 200 }, (_, f) => Array.from({ length: 30 }, (_, i) => springCropOf(`f${f}`, i))),
    all = strips.flat();
  for (const crop of SPRING_CROPS)
    expect(all.filter(c => c === crop).length / all.length).toBeCloseTo(SPRING_SHARES[crop], 1);
  // Neighbours often differ, and as often do not.
  const seams = strips.reduce((n, row) => n + row.filter((c, i) => i && c !== row[i - 1]).length, 0) / (200 * 29);
  expect(seams).toBeGreaterThan(0.2);
  expect(seams).toBeLessThan(0.5);
});
