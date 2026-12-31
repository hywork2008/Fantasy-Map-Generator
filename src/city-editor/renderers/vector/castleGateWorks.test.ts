import { describe, expect, it } from "vitest";
import { pointInPolygon } from "@/city-editor/generators/geom";
import type { Point } from "@/city-editor/types/primitives";
import { castleInnerCurtainSurfaces } from "./castleGateWorks";
import type { VectorRenderSurface } from "./renderDataTypes";

const ring: Point[] = [
  [-20, -20],
  [20, -20],
  [20, 20],
  [-20, 20]
];
const covers = ({ polygons }: VectorRenderSurface, p: Point) =>
  polygons.some(({ outer, holes }) => pointInPolygon(p, outer) && !holes.some(h => pointInPolygon(p, h)));

describe("the inner curtain in the plan view", () => {
  it("runs round the inner ward, open between its gatehouse's piers", () => {
    const [curtain, gatehouse] = castleInnerCurtainSurfaces({ ring, gate: [3, -20] }, 3, false);
    for (const p of [
      [0, 20],
      [20, 0],
      [-20, -20],
      [-10, -20]
    ] as Point[])
      expect(covers(curtain, p)).toBe(true);
    expect(covers(curtain, [0, 0])).toBe(false);
    expect(covers(curtain, [3, -20])).toBe(false);
    expect(covers(gatehouse, [3, -20])).toBe(false);
    expect(covers(gatehouse, [6.5, -20])).toBe(true);
    // The castle kit raises both in 3D.
    expect([curtain.hidden3d, gatehouse.hidden3d]).toEqual([true, true]);
  });

  it("shows a Japanese castle's turret gate by its roof, and a curtain without a gate whole", () => {
    const [, roof] = castleInnerCurtainSurfaces({ ring, gate: [3, -20] }, 3, true);
    expect(covers(roof, [3, -20])).toBe(true);
    const whole = castleInnerCurtainSurfaces({ ring }, 3, false);
    expect(whole).toHaveLength(1);
    expect(covers(whole[0], [3, -20])).toBe(true);
  });
});
