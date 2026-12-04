import { describe, expect, it } from "vitest";
import { meanderRiverPoints, physicalRiverWidth, riverDrawOffset, riverDrawZoom, riverExitPoint } from "./riverShape";

describe("drawn river width (docs/plan/fmg-harbour-model.md §6.4, H2b)", () => {
  it("draws the display width at zoom 1 and below", () => {
    for (const offset of [0.1, 0.5, 1.5, 3]) {
      expect(riverDrawOffset(offset, 1)).toBe(offset);
      expect(riverDrawOffset(offset, 0.5)).toBe(offset);
    }
  });

  it("keeps the zoom-1 screen thickness until the physical width is wider", () => {
    // offset 0.5: physical width ~0.14 map units, display half-width 0.5.
    expect(riverDrawOffset(0.5, 2)).toBeCloseTo(0.25, 10);
    expect(riverDrawOffset(0.5, 2) * 2).toBeCloseTo(0.5, 10); // the same on screen as at zoom 1
    expect(riverDrawOffset(0.5, 64)).toBe(physicalRiverWidth(0.5) / 2);
  });

  it("never draws a river narrower than its physical water", () => {
    for (const offset of [0.1, 0.5, 1.5, 3, 6, 8])
      for (const zoom of [1, 1.19, 4, 20, 100])
        expect(riverDrawOffset(offset, zoom)).toBeGreaterThanOrEqual(physicalRiverWidth(offset) / 2);
  });

  it("redraws only at quarter-octave zoom levels", () => {
    expect(riverDrawZoom(0.3)).toBe(1);
    expect(riverDrawZoom(1)).toBe(1);
    expect(riverDrawZoom(1.05)).toBe(1);
    expect(riverDrawZoom(2)).toBe(2);
    expect(riverDrawZoom(2.1)).toBe(2);
    expect(riverDrawZoom(2.4)).toBeCloseTo(2 ** 1.25, 10);
    expect(riverDrawZoom(Number.NaN)).toBe(1);
  });
});

describe("riverExitPoint (docs/plan/fmg-harbour-model.md §21.3)", () => {
  it("drops the perpendicular to the nearest border by default", () => {
    expect(riverExitPoint([12, 1], [16, 5], 100, 50)).toEqual([12, 0]);
  });
  it("continues the last reach to the border on harbour-model maps", () => {
    expect(riverExitPoint([12, 1], [16, 5], 100, 50, true)).toEqual([11, 0]);
  });
  it("keeps the perpendicular when the reach runs nearly along the border", () => {
    expect(riverExitPoint([50, 1], [60, 1.5], 100, 50, true)).toEqual([50, 0]);
  });
  it("returns the centre itself for a centre on the border", () => {
    expect(riverExitPoint([30, 50], [32, 40], 100, 50, true)).toEqual([30, 50]);
  });
});

describe("meanderRiverPoints dropCoincidentExit", () => {
  const input = {
    cells: [0, 1, -1],
    points: [
      [0, 0],
      [3, 3],
      [3, 3]
    ] as [number, number][],
    flux: [10, 20],
    heights: [30, 25]
  };
  it("keeps a zero-length exit by default", () => {
    expect(meanderRiverPoints(input).at(-1)).toEqual([3, 3, 20]);
    expect(meanderRiverPoints(input).at(-2)?.slice(0, 2)).toEqual([3, 3]);
  });
  it("ends the river at the last centre when asked", () => {
    const points = meanderRiverPoints({ ...input, dropCoincidentExit: true });
    expect(points.at(-1)).toEqual([3, 3, 20]);
    expect(points.at(-2)?.slice(0, 2)).not.toEqual([3, 3]);
  });
});
