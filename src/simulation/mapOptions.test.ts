import { afterEach, describe, expect, it } from "vitest";
import { removeStoredOption, writeStoredOption } from "@/state/optionLocks";
import { setTestSettings, testSettings } from "@/test-support/settings";
import {
  mapSetting,
  materializeMapOptions,
  REQUESTED_MAP_OPTION_KEYS,
  STORED_MAP_OPTION_KEYS,
  storedMapOptionValue
} from "./mapOptions";

const request = {
  culturesSet: "highFantasy",
  fireSpiritsEnabled: false,
  gremlinsEnabled: true,
  maxWarDisparityRatio: 5,
  maxWarDisparityRatioEnabled: false,
  romanceDiversityUpbringing: false,
  romanceDiversityCommitment: true,
  romanceDiversitySkills: true,
  romanceDiversityUniqueOffset: true,
  warFrequency: 2,
  threatCalculation: "max" as const,
  dangerEnabled: true,
  enclosureCalculationMode: "radius" as const,
  emblemShape: "random",
  prec: 140
};

describe("materializeMapOptions", () => {
  it("fills a map saved before the values were written with the host's request", () => {
    const options = {};
    expect(materializeMapOptions(options, request)).toEqual([...REQUESTED_MAP_OPTION_KEYS, ...STORED_MAP_OPTION_KEYS]);
    expect(options).toMatchObject(request);
    expect(options).toMatchObject({ simManpower: true, heightExponent: 1.8, distanceUnit: "km", heightUnit: "m" });
    expect(options).toMatchObject({ temperatureScale: "°C", goldToSilverRate: 12, silverToCopperRate: 12 });
  });

  it("keeps the map's own values once it has them", () => {
    const options = { culturesSet: "world", fireSpiritsEnabled: true };
    materializeMapOptions(options, request);
    expect(options).toMatchObject({ culturesSet: "world", fireSpiritsEnabled: true, gremlinsEnabled: true });
    expect(materializeMapOptions(options, { ...request, culturesSet: "darkFantasy" })).toEqual([]);
    expect(options).toMatchObject({ culturesSet: "world" });
  });
});

describe("mapSetting", () => {
  const before = testSettings().culturesSet;
  afterEach(() => setTestSettings({ culturesSet: before }));

  it("reads the map, not the next generation's request", () => {
    setTestSettings({ culturesSet: "world" });
    expect(mapSetting("culturesSet", { options: { culturesSet: "highFantasy" } })).toBe("highFantasy");
    expect(mapSetting("culturesSet", { options: {} })).toBe("world");
  });
});

describe("storedMapOptionValue", () => {
  afterEach(() => {
    removeStoredOption("simManpower");
    removeStoredOption("heightExponent");
    removeStoredOption("heightUnit");
  });

  it("takes the lock's value, or the default when there is none or it cannot be read", () => {
    expect(storedMapOptionValue("simManpower")).toBe(true);
    writeStoredOption("simManpower", "false");
    writeStoredOption("heightExponent", "high");
    expect(storedMapOptionValue("simManpower")).toBe(false);
    expect(storedMapOptionValue("heightExponent")).toBe(1.8);
    writeStoredOption("heightUnit", "ft");
    expect(storedMapOptionValue("heightUnit")).toBe("ft");
  });
});
