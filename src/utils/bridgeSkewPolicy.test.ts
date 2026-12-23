import { describe, expect, it } from "vitest";
import {
  bridgeSkewCandidates,
  bridgeSkewDegrees,
  bridgeSkewLimitForPeriod,
  bridgeSkewPenaltyMeters,
  bridgeStructureForRouteGroup,
  resolveBridgeSkewLimit,
  withinBridgeSkewLimit
} from "./bridgeSkewPolicy";

describe("bridge skew policy", () => {
  it("raises the allowance by era: medieval stone 15°/timber 20°, early modern 25°, skew-arch age 30°", () => {
    expect(bridgeSkewLimitForPeriod("earlyMedieval")).toBe(15);
    expect(bridgeSkewLimitForPeriod("lateMedieval", "timber")).toBe(20);
    expect(bridgeSkewLimitForPeriod("ageOfExploration")).toBe(25);
    expect(bridgeSkewLimitForPeriod("maritimeEra")).toBe(25);
    expect(bridgeSkewLimitForPeriod("preIndustrialEra")).toBe(30);
    expect(bridgeSkewLimitForPeriod("rocketryEra")).toBe(30);
    expect(bridgeSkewLimitForPeriod(undefined)).toBe(15);
    expect(bridgeSkewLimitForPeriod("unknown")).toBe(15);
  });

  it("prefers an explicit state allowance exported by FMG", () => {
    expect(resolveBridgeSkewLimit("earlyMedieval", { maxBridgeSkewDegrees: 30 })).toBe(30);
    expect(resolveBridgeSkewLimit("steamEra", {})).toBe(30);
    expect(resolveBridgeSkewLimit("steamEra", { maxBridgeSkewDegrees: Number.NaN })).toBe(30);
  });

  it("measures the angle from the river normal, independent of direction and length", () => {
    expect(bridgeSkewDegrees([0, 5], [1, 0])).toBeCloseTo(0);
    expect(bridgeSkewDegrees([0, -1], [-3, 0])).toBeCloseTo(0);
    expect(bridgeSkewDegrees([1, 0], [1, 0])).toBeCloseTo(90);
    const thirty = (30 * Math.PI) / 180;
    expect(bridgeSkewDegrees([Math.sin(thirty), Math.cos(thirty)], [1, 0])).toBeCloseTo(30);
    expect(withinBridgeSkewLimit(15, 15)).toBe(true);
    expect(withinBridgeSkewLimit(15.1, 15)).toBe(false);
  });

  it("tries square first, then the preferred skew and each degree up to just inside the allowance, with a cost penalty beyond 10°", () => {
    expect(bridgeSkewCandidates(15)).toEqual([0, 10, -10, 11, -11, 12, -12, 13, -13, 14, -14, 14.5, -14.5]);
    expect(bridgeSkewCandidates(10)).toEqual([0, 9.5, -9.5]);
    expect(bridgeSkewCandidates(0)).toEqual([0]);
    expect(Math.max(...bridgeSkewCandidates(45))).toBe(29.5);
    expect(bridgeSkewPenaltyMeters(-10)).toBe(0);
    expect(bridgeSkewPenaltyMeters(25)).toBe(75);
  });

  it("builds main roads in masonry and other land routes in timber", () => {
    expect(bridgeStructureForRouteGroup("roads")).toBe("stone");
    expect(bridgeStructureForRouteGroup("trails")).toBe("timber");
    expect(bridgeStructureForRouteGroup(undefined)).toBe("timber");
  });
});

describe("absolute bridge skew ceiling", () => {
  it.each([45, 89, 120])("caps an exported allowance of %s degrees for every caller", degrees => {
    expect(resolveBridgeSkewLimit("highMedieval", { maxBridgeSkewDegrees: degrees })).toBe(30);
    expect(withinBridgeSkewLimit(31, degrees)).toBe(false);
  });
  it("rejects invalid angles and keeps restrictive explicit values", () => {
    expect(resolveBridgeSkewLimit("highMedieval", { maxBridgeSkewDegrees: 0 })).toBe(0);
    expect(withinBridgeSkewLimit(Number.NaN, 30)).toBe(false);
    expect(withinBridgeSkewLimit(-1, 30)).toBe(false);
    expect(withinBridgeSkewLimit(90, 120)).toBe(false);
  });
});
