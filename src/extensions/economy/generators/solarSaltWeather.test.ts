import { describe, expect, it } from "vitest";
import { getHarvestWeatherFactor } from "./harvestWeather";
import { getSolarSaltYield, WET_BAD_YEAR_PRECIPITATION } from "./solarSaltWeather";

describe("getSolarSaltYield", () => {
  it("leaves the pans short in the wet year that spoils the corn, and more so", () => {
    const salt = getSolarSaltYield(8, 1, 0.5);
    expect(salt).toBeLessThan(getHarvestWeatherFactor(0.18, 1));
    expect(salt).toBeLessThan(0.6);
    expect(getSolarSaltYield(8, -1, 0.5)).toBeGreaterThan(1.4);
    expect(getSolarSaltYield(8, 3, 0.5)).toBe(0);
  });

  it("keeps the normal year where the bad years are droughts, and with no variability", () => {
    expect(getSolarSaltYield(WET_BAD_YEAR_PRECIPITATION - 1, 2, 0.5)).toBe(1);
    expect(getSolarSaltYield(8, 2, 0)).toBe(1);
  });
});
