import { describe, expect, it } from "vitest";
import type { Point } from "@/city-editor/types/primitives";
import type { RoadRibbon } from "@/utils/roadSurface";
import { reliefStreetMetrics } from "./reliefStreetMetrics";
import { MAX_CROSS_FALL, vectorStreetSurface } from "./reliefStreets";

const street = (centerline: Point[], widthMeters: number): RoadRibbon => ({
  centerline,
  widthMeters,
  surface: "packed-earth" as RoadRibbon["surface"]
});
const town: Point[] = [];
for (let x = -200; x <= 200; x += 20) for (let y = -200; y <= 200; y += 20) town.push([x, y]);

describe("town streets on natural relief (P8e)", () => {
  it("lays crossing streets on the smoothed ground, one level at their junction, leaning no more than a street may", () => {
    // A 6% slope rising to +Y with a ripple: one street up it, one along it.
    const ground = (p: Point) => 0.06 * p[1] + 0.4 * Math.sin(p[0] / 7);
    const ribbons = [
        street(
          [
            [0, -100],
            [0, 100]
          ],
          8
        ),
        street(
          [
            [-100, 10],
            [100, 10]
          ],
          8
        )
      ],
      streets = vectorStreetSurface(ribbons, ground, { townPoints: town });
    const metrics = reliefStreetMetrics({
      ribbons,
      surfaceAt: p => streets.surfaceAt(p),
      faces: streets.faces(ground, () => false)
    });
    expect(metrics.surfaceSteps.count).toBe(0);
    // The street along the slope leans with it, held to the limit; the one up the slope climbs it.
    const across = streets.surfaceAt([60, 13.5])!.z - streets.surfaceAt([60, 6.5])!.z;
    expect(across / 7).toBeGreaterThan(0.04);
    expect(across / 7).toBeLessThanOrEqual(MAX_CROSS_FALL + 1e-6);
    expect(streets.surfaceAt([0, 80])!.z - streets.surfaceAt([0, -80])!.z).toBeCloseTo(9.6, 0);
    expect(streets.junctionAt([0, 10], 0)).toBeCloseTo(streets.surfaceAt([2, 12])!.z, 6);
    // Gentle ground: no stone faces, and the ground beside the street is eased to its edge.
    expect(Object.values(metrics.faces).reduce((sum, f) => sum + f.areaSquareMeters, 0)).toBe(0);
    expect(
      Math.abs(streets.finishGround([60, 14.3], ground([60, 14.3])) - streets.surfaceAt([60, 13.9])!.z)
    ).toBeLessThan(0.15);
  });

  it("raises a footway on the uphill side where the ground falls too steeply across a street, and doors meet it", () => {
    // A 30% slope rising to +Y: a wide street along it.
    const ground = (p: Point) => 0.3 * p[1];
    const streets = vectorStreetSurface(
      [
        street(
          [
            [-100, 0],
            [100, 0]
          ],
          10
        )
      ],
      ground,
      { townPoints: town }
    );
    expect(streets.footways.length).toBe(1);
    const footway = streets.surfaceAt([0, 4.5])!,
      carriage = streets.surfaceAt([0, 0])!;
    expect(footway.kind).toBe("footway");
    expect(footway.z - carriage.z).toBeGreaterThan(0.5);
    // The downhill edge stays on the ground; a door uphill opens on the footway.
    expect(streets.surfaceAt([0, -4.9])!.z).toBeCloseTo(ground([0, -5]), 0);
    expect(streets.entranceLevel([0, 7])).toBeCloseTo(footway.z, 1);
    // No face is left on the uphill edge: the footway's own sides hold the step.
    expect(streets.faces(ground, () => false).find(f => f.kind === "cut")).toBeUndefined();
  });

  it("lays a market place as one plane no steeper than a street leans, met by its streets, walled where it parts", () => {
    // A 15% slope rising to +Y; a 48 m square, and a street running up into it.
    const ground = (p: Point) => 0.15 * p[1];
    const square: Point[] = [
        [-24, -24],
        [24, -24],
        [24, 24],
        [-24, 24]
      ],
      ribbons = [
        street(
          [
            [0, -120],
            [0, 0]
          ],
          6
        )
      ],
      streets = vectorStreetSurface(ribbons, ground, { townPoints: town, squares: [square] });
    const fall = (streets.squareAt([0, 20])! - streets.squareAt([0, -20])!) / 40;
    expect(fall).toBeCloseTo(MAX_CROSS_FALL, 3);
    expect(streets.squareAt([30, 0])).toBeNull();
    // The street climbs into the square without a step at its edge.
    const metrics = reliefStreetMetrics({ ribbons, surfaceAt: p => streets.surfaceAt(p), faces: [] });
    expect(metrics.surfaceSteps.count).toBe(0);
    expect(streets.surfaceAt([0, -10])!.kind).toBe("square");
    expect(Math.abs(streets.surfaceAt([0, -24.3])!.z - streets.surfaceAt([0, -23.7])!.z)).toBeLessThan(0.15);
    // Its uphill side is cut into the slope, its downhill side retained: stone faces along its edges.
    const faces = streets.faces(ground, () => false).find(f => f.kind === "square");
    expect(faces?.triangles.length).toBeGreaterThan(0);
  });
});
