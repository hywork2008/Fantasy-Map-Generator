import { describe, expect, it } from "vitest";
import { createVectorDocument } from "@/city-editor/generators/vector/document";
import { earthworkHeight } from "@/city-editor/generators/vector/relief";
import { validateVectorDocument } from "@/city-editor/generators/vector/validation/document";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorEarthwork } from "@/city-editor/types/vector/relief";
import { CASTLE_SCARP_SPECS, scarpDrop, scarpHeight, type VectorScarp } from "./scarp";

/** A 100 m square curtain centred on the origin, counter-clockwise, every 10 m. */
function square(): Point[] {
  const out: Point[] = [];
  const corners: Point[] = [
    [-50, -50],
    [50, -50],
    [50, 50],
    [-50, 50]
  ];
  for (let i = 0; i < 4; i++) {
    const a = corners[i],
      b = corners[(i + 1) % 4];
    for (let k = 0; k < 10; k++) out.push([a[0] + ((b[0] - a[0]) * k) / 10, a[1] + ((b[1] - a[1]) * k) / 10]);
  }
  return out;
}

function scarp(over: Partial<VectorScarp> = {}): VectorScarp {
  const ring = over.ring ?? square();
  return {
    kind: "scarp",
    id: "feature:castle:scarp",
    ownerId: "feature:castle",
    ring,
    levelsMeters: ring.map(() => 100),
    toeMeters: ring.map(() => 80),
    bermMeters: 4,
    faceDegrees: 60,
    faceMeters: 10,
    slopeDegrees: 36,
    ...over
  };
}

const tan = (deg: number) => Math.tan((deg * Math.PI) / 180);

describe("castle scarp (castle scarp §7)", () => {
  it("keeps the berm level, falls by the face, then by the slope below it", () => {
    const e = scarp(),
      east = (d: number) => scarpHeight(e, 100, [50 + d, 0]);
    expect(east(0)).toBe(100);
    expect(east(4)).toBe(100);
    const faceRun = 10 / tan(60);
    expect(100 - east(4 + faceRun / 2)).toBeCloseTo((faceRun / 2) * tan(60), 6);
    expect(100 - east(4 + faceRun)).toBeCloseTo(10, 6);
    expect(100 - east(4 + faceRun + 20)).toBeCloseTo(10 + 20 * tan(36), 6);
    expect(scarpDrop(e, 4 + faceRun + 20)).toBeCloseTo(10 + 20 * tan(36), 6);
  });

  it("never raises the ground and leaves the castle's inside as it is", () => {
    const e = scarp();
    // Ground already under the profile stays.
    expect(scarpHeight(e, 60, [60, 0])).toBe(60);
    // Inside the curtain: no cut, however high the ground.
    for (const p of [
      [0, 0],
      [49, 49],
      [-30, 45]
    ] as Point[])
      expect(scarpHeight(e, 130, p)).toBe(130);
    // Ground outside higher than the footing (a castle dug into its hill, §3.5) is cut down to the footing and below.
    expect(scarpHeight(e, 120, [52, 0])).toBe(100);
  });

  it("cuts outside a corner as outside an edge, whichever way the ring runs", () => {
    const ccw = scarp(),
      cw = scarp({ ring: [...square()].reverse() }),
      p: Point = [60, 60];
    const d = Math.hypot(10, 10);
    expect(100 - scarpHeight(ccw, 100, p)).toBeCloseTo(scarpDrop(ccw, d), 6);
    expect(scarpHeight(cw, 100, p)).toBeCloseTo(scarpHeight(ccw, 100, p), 6);
    expect(scarpHeight(cw, 130, [0, 0])).toBe(130);
  });

  it("hangs every wall's profile over a re-entrant corner, not only the nearest's (K3)", () => {
    // A low tier (90 m) west of x = 50 and a high one (100 m) south of y = 30: the corner's shelf by the high wall
    // stands square in front of the low wall, whose profile cuts it.
    const ring: Point[] = [
        [0, 0],
        [100, 0],
        [100, 30],
        [50, 30],
        [50, 31],
        [50, 50],
        [0, 50]
      ],
      e = scarp({ ring, levelsMeters: [90, 100, 100, 100, 90, 90, 90], toeMeters: ring.map(() => 80) });
    expect(scarpHeight(e, 100, [58, 33])).toBeCloseTo(90 - scarpDrop(e, 8), 6);
    // Past the low wall's end only the high wall hangs over the ground.
    expect(scarpHeight(e, 100, [75, 33])).toBe(100);
  });

  it("stops at its toe, easing back to the ground over its last metres", () => {
    const e = scarp({ toeMeters: square().map(() => 30) }),
      east = (d: number) => scarpHeight(e, 100, [50 + d, 0]);
    expect(east(30)).toBe(100);
    expect(east(40)).toBe(100);
    expect(east(28)).toBeGreaterThan(100 - scarpDrop(e, 28));
    expect(east(28)).toBeLessThan(100);
    expect(east(20)).toBeCloseTo(100 - scarpDrop(e, 20), 6);
  });

  it("holds its floor over still water and leaves its openings as they are", () => {
    expect(scarpHeight(scarp({ floorMeters: 95 }), 100, [70, 0])).toBe(95);
    const gate: Point[] = [
      [50, -6],
      [90, -6],
      [90, 6],
      [50, 6]
    ];
    const e = scarp({ openings: [gate] });
    expect(scarpHeight(e, 100, [60, 0])).toBe(100);
    // Past the ease the full cut returns.
    expect(scarpHeight(e, 100, [60, -20])).toBeCloseTo(100 - scarpDrop(e, 10), 6);
    const eased = scarpHeight(e, 100, [60, -10]);
    expect(eased).toBeGreaterThan(100 - scarpDrop(e, 10));
    expect(eased).toBeLessThan(100);
  });

  it("cuts a platform outside its curtain but not the roads graded across it", () => {
    const platform: VectorEarthwork = {
        kind: "platform",
        id: "apron",
        outline: [
          [50, -20],
          [80, -20],
          [80, 20],
          [50, 20]
        ],
        levelMeters: 100,
        edge: "slope",
        runMeters: 4
      },
      cut = scarp();
    expect(earthworkHeight([platform, cut], 90, [70, 0])).toBeCloseTo(100 - scarpDrop(cut, 20), 6);
    expect(earthworkHeight([platform], 90, [70, 0])).toBe(100);
  });

  it("passes the document check, and fails it when malformed", () => {
    const check = (e: VectorEarthwork) => {
      const doc = createVectorDocument("scarp-test", 1200);
      doc.environment = {
        ...(doc.environment ?? { features: {}, hidden: [] }),
        relief: { version: 1, source: "settings", seed: 1, parts: [], earthworks: [e] }
      };
      return validateVectorDocument(doc);
    };
    const spec = CASTLE_SCARP_SPECS.mountain;
    expect(
      check(
        scarp({
          faceDegrees: spec.faceDegrees,
          faceMeters: spec.faceMeters,
          slopeDegrees: spec.slopeDegrees,
          face: spec.face,
          floorMeters: 2
        })
      )
    ).toEqual([]);
    expect(check(scarp({ levelsMeters: [100] }))).not.toEqual([]);
    expect(check(scarp({ toeMeters: square().map(() => 500) }))).not.toEqual([]);
    expect(check(scarp({ faceDegrees: 90 }))).not.toEqual([]);
    const crossed = square();
    [crossed[3], crossed[25]] = [crossed[25], crossed[3]];
    expect(check(scarp({ ring: crossed }))).not.toEqual([]);
    expect(check(scarp({ dropLimitMeters: square().map((_, i) => (i < 5 ? 0 : null)) }))).toEqual([]);
    expect(check(scarp({ dropLimitMeters: [0] }))).not.toEqual([]);
    expect(check(scarp({ dropLimitMeters: square().map(() => -1) }))).not.toEqual([]);
  });

  it("bounds the profile's fall where it has a drop limit: a lower terrace, or the gentle side's berm (K6, §18)", () => {
    // The east side (ring points 10 to 19) a terrace at the face's height, the north side (20 to 29) gentle.
    const e = scarp({
        dropLimitMeters: square().map((_, i) => (i >= 10 && i < 20 ? 10 : i >= 20 && i < 30 ? 0 : null))
      }),
      faceRun = 10 / tan(60);
    // The terrace: the face falls as before, then the cut holds at the face's height instead of the slope below.
    expect(100 - scarpHeight(e, 100, [50 + 4 + faceRun / 2, 0])).toBeCloseTo((faceRun / 2) * tan(60), 6);
    expect(100 - scarpHeight(e, 100, [50 + 4 + faceRun + 20, 0])).toBeCloseTo(10, 6);
    // The gentle side: ground above the footing is cut to it, ground below it is left.
    expect(scarpHeight(e, 108, [0, 70])).toBe(100);
    expect(scarpHeight(e, 97, [0, 70])).toBe(97);
    // The west side keeps the unbounded profile.
    expect(100 - scarpHeight(e, 100, [-50 - 4 - faceRun - 20, 0])).toBeCloseTo(10 + 20 * tan(36), 6);
  });
});
