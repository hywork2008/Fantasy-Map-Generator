import { describe, expect, it } from "vitest";
import { pointInPolygon } from "@/city-editor/generators/geom";
import { makeRng } from "@/city-editor/generators/prng";
import { homesteadBuildings } from "@/city-editor/generators/vector/generation/homestead";
import { JP_HOMESTEAD_PROFILE } from "./profiles";
import { planRoadsideBlocks, unevenWidths } from "./roadsideBlocks";

describe("Japanese homesteads", () => {
  it("divides any length it can into widths within bounds", () => {
    const rng = makeRng("widths");
    for (let length = 20; length < 200; length += 3.7) {
      const widths = unevenWidths(length, [20, 45], rng)?.map(w => w.width);
      expect(widths, String(length)).toBeDefined();
      expect(widths!.reduce((n, w) => n + w, 0)).toBeCloseTo(length, 6);
      for (const w of widths!) {
        expect(w).toBeGreaterThanOrEqual(20 - 1e-6);
        expect(w).toBeLessThanOrEqual(45 + 1e-6);
      }
    }
    expect(unevenWidths(15, [20, 45], rng)).toBeUndefined();
  });

  it("lays homesteads of 20-45 m by 25-45 m with their buildings inside them", () => {
    for (const seed of ["a", "b", "c"]) {
      const plan = planRoadsideBlocks({
        seed,
        need: 90,
        profile: JP_HOMESTEAD_PROFILE,
        arms: [
          {
            id: "n",
            points: [
              [0, 0],
              [0, 700]
            ]
          },
          {
            id: "e",
            points: [
              [0, 0],
              [700, 60]
            ]
          },
          {
            id: "w",
            points: [
              [0, 0],
              [-700, -90]
            ]
          }
        ]
      });
      expect(plan.shortfall).toBe(0);
      for (const plot of plan.blocks.flatMap(b => b.plots)) {
        expect(plot.frontageMeters).toBeGreaterThanOrEqual(20 - 1e-6);
        expect(plot.frontageMeters).toBeLessThanOrEqual(45 + 1e-6);
        expect(plot.depthMeters).toBeGreaterThanOrEqual(25 - 1e-6);
        expect(plot.depthMeters).toBeLessThanOrEqual(45 + 1e-6);
        const buildings = homesteadBuildings(plot, seed);
        expect(buildings[0].outbuilding).toBeUndefined();
        for (const { polygon } of buildings)
          for (const p of polygon) expect(pointInPolygon(p, plot.ring), plot.id).toBe(true);
      }
    }
  });
});
