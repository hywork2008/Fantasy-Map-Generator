import { describe, expect, it } from "vitest";
import { pointInPolygon } from "@/city-editor/generators/geom";
import type { Point } from "@/city-editor/types/primitives";
import { treeSeason } from "@/city3d/treeSeason";
import { planCrop } from "./cropFieldPlan";
import { isLateRice, paddyMonth } from "./japaneseFields";
import { paddyCrop, paddyRacks, planPaddies } from "./paddyPlan";
import { paddyWaterSurface } from "./paddyWaterSurface";

const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);
const field = (x0: number, x1: number): Point[] => [
  [x0, 0],
  [x1, 0],
  [x1, 12],
  [x0, 12]
];
const FURLONG = { id: "paddy-1", angle: 0, strips: [field(0, 40), field(40, 70)].map(outer => ({ outer, holes: [] })) };

describe("the year of the paddies", () => {
  it("floods them in spring and summer, ripens them in the autumn and leaves bare earth in the winter", () => {
    expect(MONTHS.filter(month => paddyMonth(month, false).flooded)).toEqual([3, 4, 5, 6, 7, 8]);
    for (const late of [false, true])
      for (const month of [1, 2, 12]) {
        expect(paddyMonth(month, late).flooded).toBe(false);
        expect(paddyMonth(month, late).crop).toBeUndefined();
      }
  });

  it("hangs the sheaves on racks in the month after each harvest alone", () => {
    for (const late of [false, true]) {
      const ripe = MONTHS.filter(month => paddyMonth(month, late).crop?.kind === "rice"),
        racks = MONTHS.filter(month => paddyMonth(month, late).racks);
      expect(racks).toEqual([ripe.at(-1)! + 1]);
    }
    const late = Array.from({ length: 400 }, (_, i) => isLateRice(`paddy-${i}`)).filter(Boolean).length / 400;
    expect(late).toBeGreaterThan(0.25);
    expect(late).toBeLessThan(0.45);
  });

  it("is half a year later south of the equator", () => {
    const at = (latitude: number, month: number) =>
      treeSeason(undefined, "descriptor", { latitude, month })!.northernMonth;
    expect([1, 7, 10].map(month => at(36, month))).toEqual([1, 7, 10]);
    expect([1, 7, 10].map(month => at(-36, month))).toEqual([7, 1, 4]);
  });
});

describe("the beds of the paddies", () => {
  const slope = ([x]: Point) => x * 0.05,
    [bundle] = planPaddies([FURLONG], slope);

  it("lie level, no lower than the land, within banks that keep to the outline", () => {
    expect(bundle.plots).toHaveLength(2);
    expect(bundle.plots.map(plot => plot.level)).toEqual([40 * 0.05, 70 * 0.05]);
    for (const [i, { inner }] of bundle.plots.entries())
      for (const p of inner) expect(pointInPolygon(p, FURLONG.strips[i].outer)).toBe(true);
  });

  it("bear rice on the level, not on the slope or a ridge", () => {
    const crop = paddyMonth(10, false).crop!,
      plan = planCrop([paddyCrop(bundle)], () => [1, 1, 1], slope, [0, 0], 0, crop.habit);
    for (const x of [5, 20, 35]) expect(plan.standingAt(x, 6)!.soil).toBeCloseTo(2, 6);
    expect(plan.standingAt(55, 3)!.soil).toBeCloseTo(3.5, 6);
  });

  it("have room for their racks", () => {
    const racks = paddyRacks(bundle);
    expect(racks.length).toBeGreaterThan(2);
    for (const { center, level } of racks)
      for (const end of [-2.5, 2.5])
        expect(bundle.plots.some(p => p.level === level && pointInPolygon([center[0] + end, center[1]], p.inner))).toBe(
          true
        );
  });

  it("hold water that faces up and knows the way and the distance to its bank", () => {
    const [water] = paddyWaterSurface([bundle], [0, 0], 0, 1000),
      [position, normal, bank] = ["position", "normal", "bank"].map(name => water.getAttribute(name));
    for (let i = 0; i < position.count; i++) {
      expect(normal.getY(i)).toBeCloseTo(1, 6);
      // Beside the first paddy's southern bank, which lies at y = 0.5 and so at z = -0.5.
      if (bank.getY(i) > 0.99 && position.getX(i) < 40) expect(-position.getZ(i) - 0.5).toBeCloseTo(bank.getZ(i), 5);
    }
  });
});
