import { afterEach, describe, expect, it, vi } from "vitest";
import { worldContext } from "@/context/worldContext";
import { PER_PERSON_NEEDS, type PerPersonNeed } from "@/data/perPersonNeeds";
import { getGrainRation } from "@/generators/grainRation";
import { DEFAULT_MARKET_SETTINGS, getDefaultMarketSettings } from "@/simulation/marketSettings";
import { getPerPersonNeeds } from "@/simulation/regionalNeeds";
import { getTownSoapKilograms } from "@/simulation/townSoapSettings";
import type { EconomyRegionProfile } from "@/types/economyRegion";
import { getGoodDemandCalibration } from "./generators/craftDemandCalibration";
import { getFieldCropping, getRegionalCropShares } from "./generators/cropAcreageShares";
import { getAleTargets, getDairyTargets } from "./generators/foodLots";
import { getBaseHeatingUnitsPer1000ResidentsMonth } from "./generators/heating";
import { getHouseholdSaltKgPerPersonYear } from "./generators/saltLogistics";
import { getUrbanMeatKgPerPersonYear } from "./generators/slaughter";
import { getBlanketReplacementYears } from "./generators/textileHouseholdPolicy";

/** Values Japan would change, whatever its real tables say (docs/plan/economy-region-profile.md §4 G2). */
vi.mock("@/simulation/economyRegionData", () => {
  const own = (amount: number, more = {}) => ({ amount, certainty: "provisional", reference: "test", ...more });
  return {
    ECONOMY_REGION_DATA: {
      europe1300: { marketSettings: {}, needs: {} },
      japanSengoku: {
        marketSettings: { footwearPairsPerPerson: 3 },
        needs: {
          staple: own(1000),
          urbanMeat: own(1),
          fixedCheese: own(0),
          townAle: own(30),
          householdSalt: own(7),
          heatingFuel: own(1.2),
          blankets: own(1, { lifetimeYears: 4 }),
          townSoap: own(0),
          townPewter: own(0.01),
          footwear: own(2),
          nails: own(0.1),
          harness: own(1, { lifetimeYears: 5 })
        },
        fieldCropping: { temperateWarm: { Rice: 60, Barley: 50, Millet: 10 } }
      }
    }
  };
});

const setRegion = (economyRegionProfile: EconomyRegionProfile) => {
  worldContext.options = { economyRegionProfile } as typeof worldContext.options;
};

/** Everything below, for the live map's region. */
const readAll = () => ({
  ration: getGrainRation(),
  meat: getUrbanMeatKgPerPersonYear(),
  cheese: getDairyTargets().cheeseKilogramsPerPersonYear,
  ale: getAleTargets().urbanLitersPerAdultYear,
  salt: getHouseholdSaltKgPerPersonYear(),
  heating: getBaseHeatingUnitsPer1000ResidentsMonth(),
  blanketYears: getBlanketReplacementYears(),
  soap: getTownSoapKilograms(),
  pewter: getGoodDemandCalibration("Pewter")?.annualLotsPerPerson,
  nails: getGoodDemandCalibration("Nails")?.annualLotsPerPerson
});

afterEach(() => {
  worldContext.options = {} as typeof worldContext.options;
});

describe("tables by economy region", () => {
  it("reads a region's own needs and everything worked out from them, and Europe's again after it", () => {
    setRegion("europe1300");
    const european = readAll();
    setRegion("japanSengoku");
    const japanese = readAll();
    expect(japanese).toMatchObject({ meat: 1, cheese: 0, ale: 30, salt: 7, blanketYears: 4, soap: 0 });
    expect(japanese.ration.ruralNeedKg).toBeCloseTo(european.ration.ruralNeedKg / 2, 6);
    expect(japanese.heating).toBeCloseTo(european.heating / 2, 6);
    expect(japanese.pewter).toBeCloseTo(european.pewter! / 2, 6);
    expect(japanese.nails).toBeCloseTo(european.nails! * 2, 6);
    setRegion("europe1300");
    expect(readAll()).toEqual(european);
  });

  it("takes the needs a region does not list from the European table", () => {
    expect(getPerPersonNeeds("europe1300")).toEqual(PER_PERSON_NEEDS);
    expect(getPerPersonNeeds("japanSengoku").cider).toEqual(PER_PERSON_NEEDS.cider);
  });

  it("starts the settings that stand for a need from the region's need", () => {
    const defaults = getDefaultMarketSettings("japanSengoku");
    expect(defaults).toMatchObject({ townPewterKgPerPerson: 0.01, harnessLifetimeYears: 5 });
    // A setting the region names itself wins over its need.
    expect(defaults.footwearPairsPerPerson).toBe(3);
    expect(getDefaultMarketSettings("europe1300")).toEqual(DEFAULT_MARKET_SETTINGS);
  });

  it("names for every need the market setting whose default it is", () => {
    const settings = DEFAULT_MARKET_SETTINGS as unknown as Record<string, unknown>;
    for (const need of Object.values(PER_PERSON_NEEDS) as PerPersonNeed[]) {
      if (need.setting && !need.setting.startsWith("fmg-")) expect(settings[need.setting]).toBe(need.amount);
      if (need.lifetimeSetting) expect(settings[need.lifetimeSetting]).toBe(need.lifetimeYears);
    }
  });

  it("crops a region's fields by its own table, more than once a year, and leaves Europe its fallow", () => {
    const crops = ["Rice", "Barley", "Wheat", "Rye", "Oats", "Millet"].map((name, index) => ({
      name,
      legume: false,
      suitability: name === "Millet" ? 0 : name === "Barley" ? 0.5 : 1,
      score: 1 - index / 10
    }));
    const field = getFieldCropping("temperateWarm", crops, "japanSengoku")!;
    // The land of millet, which cannot grow here, stays empty; poor barley keeps its land.
    expect(field.sownShare).toBeCloseTo(1.1, 9);
    expect([...field.shares.keys()]).toEqual(["Rice", "Barley"]);
    expect(field.shares.get("Rice")).toBeCloseTo(60 / 110, 9);
    expect(getFieldCropping("temperateWarm", crops, "europe1300")).toBeUndefined();
    expect(getRegionalCropShares("temperateWarm", crops).has("Rice")).toBe(false);
  });
});
