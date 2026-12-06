import { describe, expect, it } from "vitest";
import { curveSource } from "@/city-editor/generators/vector/editing/paths";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorPath } from "@/city-editor/types/vector/document";
import { samplePath } from "./sampling";
import { pathSurface } from "./surfaces";

const path = (source: VectorPath["source"], halfWidth = 2.5): VectorPath => ({
  id: "probe",
  role: "road",
  revision: 0,
  origin: "imported",
  editPolicy: "fixed",
  source,
  width: { leftMeters: halfWidth, rightMeters: halfWidth, stations: [] }
});

describe("vector path sampling", () => {
  it("samples a cubic whose first control lies on its start (an FMG crossing witness)", () => {
    const from: Point = [-10.99, -75.2],
      cubic = path(
        {
          kind: "curve",
          closed: false,
          segments: [{ id: "w", kind: "cubic", from, control1: from, control2: [400, -120], to: [600, -90] }]
        },
        20
      );
    const samples = samplePath(cubic);
    expect(samples.at(-1)!.point).toEqual([600, -90]);
    expect(() => pathSurface(cubic)).not.toThrow();
  });
  it("draws a band through a vertex on a nearly straight line", () => {
    // Directions differ by 7e-9 degrees: the offset points at the vertex are 3e-10 m apart.
    const road = path(
      curveSource(
        [
          [31.823360111792827, -65.59332370667711],
          [30.72352098823128, -75.532657381654],
          [15.12818115206092, -216.46898457990358]
        ],
        "polyline",
        false
      )
    );
    expect(pathSurface(road).outer.length).toBeGreaterThanOrEqual(4);
  });
});
