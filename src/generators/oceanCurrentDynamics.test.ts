import { describe, expect, it } from "vitest";
import {
  betaPlaneLattice,
  normalizeOceanCurrentDynamics,
  smoothedWindVector,
  tieredWindVector
} from "./oceanCurrentDynamics";

const WINDS = [225, 45, 225, 315, 135, 315];

describe("oceanCurrentDynamics", () => {
  it("reads absent or unknown values as the original wind-drag solve", () => {
    expect(normalizeOceanCurrentDynamics(undefined)).toBe("wind-drag");
    expect(normalizeOceanCurrentDynamics("spin")).toBe("wind-drag");
    expect(normalizeOceanCurrentDynamics("beta-gyre")).toBe("beta-gyre");
  });

  it("matches the tier at belt centres and cancels opposing zonal belts at their border", () => {
    expect(smoothedWindVector(15, WINDS)).toEqual(tieredWindVector(15, WINDS));
    expect(smoothedWindVector(45, WINDS)).toEqual(tieredWindVector(45, WINDS));
    // Trades blow westward, westerlies eastward: the zonal component crosses zero at 30°.
    expect(smoothedWindVector(30, WINDS)[0]).toBeCloseTo(0, 10);
    expect(smoothedWindVector(20, WINDS)[0]).toBeLessThan(0);
    expect(smoothedWindVector(40, WINDS)[0]).toBeGreaterThan(0);
    // Southern belts mirror them: trades westward (315° = toward NW), westerlies eastward (135°).
    expect(smoothedWindVector(-15, WINDS)[0]).toBeLessThan(0);
    expect(smoothedWindVector(-45, WINDS)[0]).toBeGreaterThan(0);
    // Bearings are "blows toward", screen y points south: 225° (toward SW) has a southward component.
    expect(tieredWindVector(15, WINDS)[1]).toBeGreaterThan(0);
  });

  it("matches the Stommel width in km, but never below the minimum cells or above the Rossby-crossing bound", () => {
    const base = { drag: 0.003, stommelWidthKm: 100, minWidthCells: 2, rossbyCrossingSteps: 0 };
    const small = { latticeWidth: 100, latticeHeight: 100 };
    expect(betaPlaneLattice({ ...base, ...small, cellKm: 30 })).toBeCloseTo(0.0009, 10);
    expect(betaPlaneLattice({ ...base, ...small, cellKm: 300 })).toBeCloseTo(0.0015, 10);
    const bounded = betaPlaneLattice({
      ...base,
      rossbyCrossingSteps: 2500,
      cellKm: 15,
      latticeWidth: 335,
      latticeHeight: 336
    });
    expect(bounded).toBeCloseTo(2500 / 3 / (335 * 167 * 167), 10);
  });
});
