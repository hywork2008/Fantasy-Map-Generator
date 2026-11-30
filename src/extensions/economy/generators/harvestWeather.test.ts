import { describe, expect, it } from "vitest";
import {
  advanceZoneWeather,
  drawZoneWeatherShocks,
  getCellHarvestVariability,
  getHarvestBaseVariability,
  getHarvestFloorMean,
  getHarvestWeatherFactor
} from "./harvestWeather";

describe("harvest weather", () => {
  it("widens the swing as land gets drier (§4.4)", () => {
    expect(getHarvestBaseVariability(9)).toBe(0.18);
    expect(getHarvestBaseVariability(6)).toBe(0.18);
    expect(getHarvestBaseVariability(5)).toBeCloseTo(0.24, 6);
    expect(getHarvestBaseVariability(4)).toBeCloseTo(0.3, 6);
    expect(getHarvestBaseVariability(3.5)).toBeCloseTo(0.4, 6);
    expect(getHarvestBaseVariability(2.5)).toBeCloseTo(0.6, 6);
    expect(getHarvestBaseVariability(1)).toBe(0.6);
    expect(getCellHarvestVariability(2, 1, 1, 0)).toBeCloseTo(0.12, 6);
    expect(getCellHarvestVariability(9, 0, 1, 1)).toBeCloseTo(0.27, 6);
    expect(getCellHarvestVariability(9, 0, 0, 0)).toBe(0);
  });

  it("keeps the long-run mean harvest at 1 despite the floor at 0", () => {
    expect(getHarvestFloorMean(0.4)).toBeCloseTo(1.0008, 4);
    expect(getHarvestFloorMean(0.6)).toBeCloseTo(1.012, 3);
    let z = new Float32Array(1);
    let sum = 0;
    const years = 20000;
    for (let year = 0; year < years; year++) {
      z = advanceZoneWeather(z, drawZoneWeatherShocks("mean", year, [[]]));
      sum += getHarvestWeatherFactor(0.6, z[0]);
    }
    expect(sum / years).toBeCloseTo(1, 1);
  });

  it("links adjacent zones and restarts history when the zones change", () => {
    let product = 0;
    let square = 0;
    for (let year = 0; year < 4000; year++) {
      const s = drawZoneWeatherShocks("link", year, [[1], [0, 2], [1]]);
      product += s[0] * s[1];
      square += s[0] * s[0];
    }
    expect(product / square).toBeGreaterThan(0.25);
    expect(product / square).toBeLessThan(0.5);
    expect([...advanceZoneWeather(new Float32Array([3, 3]), new Float64Array(3))]).toEqual([0, 0, 0]);
  });
});
