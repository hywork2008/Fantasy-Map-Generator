import { expect, it } from "vitest";
import { getEconomyRegionProfile } from "./economyRegion";
import { checkLoadedSettings } from "./loadedSettings";

it("reads a map without the option, or with an unknown one, as c.1300 Europe", () => {
  expect(getEconomyRegionProfile({})).toBe("europe1300");
  expect(getEconomyRegionProfile({ options: {} })).toBe("europe1300");
  expect(getEconomyRegionProfile({ options: { economyRegionProfile: "atlantis" } })).toBe("europe1300");
  expect(getEconomyRegionProfile({ options: { economyRegionProfile: "japanSengoku" } })).toBe("japanSengoku");
});

it("keeps a loaded map's region, leaves a missing one missing and repairs an unknown one", () => {
  const load = (options: Record<string, unknown>) => {
    checkLoadedSettings({ world: { options }, simulation: { worldSettings: {} } });
    return options;
  };
  expect(load({ economyRegionProfile: "japanSengoku" })).toEqual({ economyRegionProfile: "japanSengoku" });
  expect(load({})).toEqual({});
  expect(load({ economyRegionProfile: "atlantis" })).toEqual({ economyRegionProfile: "europe1300" });
});
