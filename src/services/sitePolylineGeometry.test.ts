import { describe, expect, it } from "vitest";
import { clipWeightedPolylineToBox } from "./sitePolylineGeometry";

describe("clipWeightedPolylineToBox", () => {
  it("never repeats a point that two spans round to the same 0.1 m", () => {
    // 103.06 and 103.14 both round to 103.1: kept raw, they made a zero-length span CE rejects (`short-path`).
    const [run] = clipWeightedPolylineToBox(
      [
        { x: -750, y: 677.5, w: 1 },
        { x: 103.06, y: 104.04, w: 1 },
        { x: 103.14, y: 103.96, w: 1 },
        { x: 750, y: -704.9, w: 1 }
      ],
      800
    );
    expect(run.points).toEqual([
      [-750, 677.5],
      [103.1, 104],
      [750, -704.9]
    ]);
    expect(run.widthsMeters).toHaveLength(run.points.length);
  });
});
