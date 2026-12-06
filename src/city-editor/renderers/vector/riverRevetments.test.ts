import { describe, expect, it } from "vitest";
import type { Point } from "@/city-editor/types/primitives";
import type { StreetHit } from "./reliefStreets";
import { planRiverRevetments } from "./riverRevetments";

// A river along the x axis, 10 m wide, its water at 10 m; the bank's edge 0.3 m over it, the land rising north.
const river = { centerline: [[0, 0] as Point, [100, 0] as Point], halfWidths: [5, 5] };
const waterAt = ([, y]: Point) => (Math.abs(y) < 5 ? 10 : null);
const groundAt = ([, y]: Point) => (Math.abs(y) < 5 ? 9 : 10.3 + 0.2 * (Math.abs(y) - 5));
/** A street 4 m wide along the north bank, its near edge `gap` metres from the water, at `z`. */
const street =
  (gap: number, z: number) =>
  ([, y]: Point): StreetHit | null =>
    y >= 5 + gap && y <= 9 + gap ? { z, kind: "street" } : null;

describe("revetments along a river through a town (P8i-3)", () => {
  it("walls the bank where a street runs close over the water, up to the street", () => {
    const prisms = planRiverRevetments([river], waterAt, groundAt, street(1.5, 12), () => false);
    expect(prisms.length).toBeGreaterThan(40);
    for (const prism of prisms) {
      // From the water's edge to the street's edge, its top at the street and its foot below the water.
      expect(Math.min(...prism.ring.map(p => p[1]))).toBeCloseTo(5, 0);
      expect(Math.max(...prism.ring.map(p => p[1]))).toBeCloseTo(6.5, 0);
      expect(prism.top.every(z => z === 12)).toBe(true);
      expect(prism.bottom.every(z => z < 10)).toBe(true);
    }
  });

  it("leaves a low street, a far one, one cut into the bank, and a held bank as they are", () => {
    expect(planRiverRevetments([river], waterAt, groundAt, street(1.5, 10.5), () => false)).toEqual([]);
    expect(planRiverRevetments([river], waterAt, groundAt, street(8, 14), () => false)).toEqual([]);
    const high = ([, y]: Point) => (Math.abs(y) < 5 ? 9 : 14);
    expect(planRiverRevetments([river], waterAt, high, street(1.5, 12), () => false)).toEqual([]);
    expect(planRiverRevetments([river], waterAt, groundAt, street(1.5, 12), () => true)).toEqual([]);
  });
});
