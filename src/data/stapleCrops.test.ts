import { describe, expect, it } from "vitest";
import {
  getDryFullYieldPrecipitation,
  getStapleCropSuitability,
  STAPLE_CROP_PROFILES,
  WET_TOLERANCE_AT_MAX
} from "./stapleCrops";

describe("staple crop precipitation profiles", () => {
  it("maps source annual-rainfall bands directly onto the 100 mm proxy scale", () => {
    expect(STAPLE_CROP_PROFILES).toMatchObject({
      Wheat: { precipitation: { min: 2.5, idealMin: 7.5, idealMax: 9, max: 16 } },
      Rye: { precipitation: { min: 4, idealMin: 6, idealMax: 10, max: 20 } },
      Barley: { precipitation: { min: 2, idealMin: 5, idealMax: 10, max: 20 } },
      Oats: { precipitation: { min: 2.5, idealMin: 6, idealMax: 10, max: 18 } },
      Millet: { precipitation: { min: 2, idealMin: 5, idealMax: 7.5, max: 10 } },
      Maize: { precipitation: { min: 4, idealMin: 8, idealMax: 15, max: 25 } },
      Rice: { precipitation: { min: 10, idealMin: 15, idealMax: 20, max: 40 } },
      Buckwheat: { precipitation: { min: 4, idealMin: 7, idealMax: 10, max: 13 } },
      Peas: { precipitation: { min: 3.5, idealMin: 8, idealMax: 12, max: 25 } },
      "Broad Beans": { precipitation: { min: 2.5, idealMin: 6.5, idealMax: 10, max: 26 } },
      Lentils: { precipitation: { min: 2.5, idealMin: 6, idealMax: 10, max: 25 } },
      Chickpeas: { precipitation: { min: 3, idealMin: 6, idealMax: 10, max: 18 } },
      Soybeans: { precipitation: { min: 4.5, idealMin: 6, idealMax: 15, max: 18 } },
      Turnips: { precipitation: { min: 2.5, idealMin: 5, idealMax: 8, max: 15 } },
      Potatoes: { precipitation: { min: 2.5, idealMin: 5, idealMax: 8, max: 20 } }
    });
  });

  it("screens spelt for cool temperate fields and rejects dry or hot land", () => {
    const crop = STAPLE_CROP_PROFILES.Spelt;
    expect(getStapleCropSuitability(crop, 12, 8, "loam")).toBe(1);
    expect(getStapleCropSuitability(crop, 12, 3, "loam")).toBe(0);
    expect(getStapleCropSuitability(crop, 24, 8, "loam")).toBe(0);
  });

  it("treats physically ideal wheat rainfall as fully suitable", () => {
    expect(getStapleCropSuitability(STAPLE_CROP_PROFILES.Wheat, 15, 8, "loam")).toBe(1);
  });

  it("keeps maize as a warm, wet cereal rather than a generic bonus good", () => {
    expect(getStapleCropSuitability(STAPLE_CROP_PROFILES.Maize, 24, 12, "alluvial")).toBe(1);
    expect(getStapleCropSuitability(STAPLE_CROP_PROFILES.Maize, 5, 12, "alluvial")).toBe(0);
  });

  it("keeps rice and soybeans within their FAO ECOCROP climate bands", () => {
    expect(getStapleCropSuitability(STAPLE_CROP_PROFILES.Rice, 25, 18, "alluvial")).toBe(1);
    expect(getStapleCropSuitability(STAPLE_CROP_PROFILES.Rice, 25, 9, "alluvial")).toBe(0);
    expect(getStapleCropSuitability(STAPLE_CROP_PROFILES.Soybeans, 25, 10, "loam")).toBe(1);
    expect(getStapleCropSuitability(STAPLE_CROP_PROFILES.Soybeans, 9, 10, "loam")).toBe(0);
  });

  it("does not treat wet-of-max rainfall as barren, and prefers the more rain-tolerant crop", () => {
    const wheatOnWet = getStapleCropSuitability(STAPLE_CROP_PROFILES.Wheat, 15, 17, "loam");
    const peasOnWet = getStapleCropSuitability(STAPLE_CROP_PROFILES.Peas, 15, 17, "loam");
    expect(wheatOnWet).toBeGreaterThan(0);
    expect(wheatOnWet).toBeLessThan(1);
    expect(peasOnWet).toBeGreaterThan(wheatOnWet);
    expect(getStapleCropSuitability(STAPLE_CROP_PROFILES.Wheat, 15, 45, "loam")).toBeCloseTo(
      WET_TOLERANCE_AT_MAX * Math.sqrt(16 / 45),
      5
    );
  });

  it("reaches low-input full yield a third of the way up ECOCROP's dry ramp", () => {
    const { Wheat, Barley } = STAPLE_CROP_PROFILES;
    expect(getDryFullYieldPrecipitation(Wheat.precipitation)).toBeCloseTo(2.5 + 5 / 3, 5);
    expect(getStapleCropSuitability(Wheat, 15, 2.5, "loam")).toBe(0);
    expect(getStapleCropSuitability(Wheat, 15, 3.5, "loam")).toBeCloseTo(0.6, 5);
    expect(getStapleCropSuitability(Wheat, 15, 4.5, "loam")).toBe(1);
    expect(getStapleCropSuitability(Barley, 10, 2.5, "loam")).toBeCloseTo(0.5, 5);
    expect(getStapleCropSuitability(Barley, 10, 3, "loam")).toBe(1);
  });

  it("still treats too-dry and too-cold cells as unsuitable", () => {
    expect(getStapleCropSuitability(STAPLE_CROP_PROFILES.Wheat, 15, 2, "loam")).toBe(0);
    expect(getStapleCropSuitability(STAPLE_CROP_PROFILES.Wheat, -5, 8, "loam")).toBe(0);
  });
});
