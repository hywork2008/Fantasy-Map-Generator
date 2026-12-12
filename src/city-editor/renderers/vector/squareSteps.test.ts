import { describe, expect, it } from "vitest";
import type { Point } from "@/city-editor/types/primitives";
import { planSquareSteps } from "./squareSteps";

// A 40 m square on x, y in [0, 40] with a street along its west side (x in [-6, 0]).
const square = {
  ring: [
    [0, 0],
    [40, 0],
    [40, 40],
    [0, 40]
  ] as Point[],
  level: () => 10
};
const street = (z: number) => (p: Point) => (p[0] < 0 && p[0] > -6 ? z : null);
const tops = (prisms: { top: number[] }[]) => prisms.map(p => p.top[0]);

describe("steps at a square's edge (§5.3)", () => {
  it("lets a flight into a square above the street, from the street up to its plane", () => {
    const { notches, prisms } = planSquareSteps([square], street(7), () => false);
    expect(notches).toHaveLength(1);
    // Into the square from its west edge, the street's side left clear.
    for (const p of prisms) for (const v of p.ring) expect(v[0]).toBeGreaterThanOrEqual(-1e-9);
    expect(Math.min(...tops(prisms))).toBeLessThan(7.3);
    expect(Math.max(...tops(prisms))).toBeCloseTo(10, 5);
    expect(notches[0].level([0.1, notches[0].ring[0][1] + 1])).toBeLessThan(7.3);
  });

  it("runs a flight along a cut on a square below the street with top and mid landings", () => {
    const { notches, prisms } = planSquareSteps([square], street(13), () => false);
    expect(notches).toHaveLength(0);
    expect(prisms.length).toBeGreaterThan(10);
    for (const p of prisms) for (const v of p.ring) expect(v[0]).toBeGreaterThanOrEqual(-1e-9);
    expect(Math.max(...tops(prisms))).toBeCloseTo(13, 5);
    const topLanding = prisms.find(p => p.id.endsWith(":top-landing"));
    const midLanding = prisms.find(p => p.id.endsWith(":mid-landing"));
    expect(topLanding).toBeDefined();
    expect(midLanding).toBeDefined();
    expect(topLanding!.top[0]).toBeCloseTo(13, 5);
    // Landings are wider along the wall than a regular 0.3 m tread.
    const lengthAlongY = (ring: Point[]) => Math.max(...ring.map(v => v[1])) - Math.min(...ring.map(v => v[1]));
    expect(lengthAlongY(topLanding!.ring)).toBeGreaterThanOrEqual(1.35);
    expect(lengthAlongY(midLanding!.ring)).toBeGreaterThanOrEqual(1.15);
  });

  it("puts no flight where the edge meets the street, or on ground taken", () => {
    expect(planSquareSteps([square], street(9.8), () => false).prisms).toHaveLength(0);
    expect(planSquareSteps([square], street(7), p => p[0] < 12).prisms).toHaveLength(0);
  });
});
