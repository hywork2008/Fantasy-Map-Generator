import { describe, expect, it } from "vitest";
import { physicalRiverWidth, riverDrawOffset, riverDrawZoom } from "./riverShape";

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
