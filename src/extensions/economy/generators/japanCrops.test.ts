import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { worldContext } from "@/context/worldContext";
import { getGoods, initEconomyContext, setGoods } from "@/extensions/economy/economyContext";
import type { ExtensionAPI } from "@/extensions/hostTypes";
import { ECONOMY_REGION_DATA } from "@/simulation/economyRegionData";
import { getDefaultMarketSettings } from "@/simulation/marketSettings";
import type { EconomyRegionProfile } from "@/types/economyRegion";
import { calculateAgriculturalLandProfile, getCropMix, getFieldSownShare } from "./agriculturalLandUse";
import { getAleDemandMultiplier, getDrinkPlentyMultiplier } from "./aleDemand";
import { getBrewingGrains, getMainStapleGood } from "./cropAcreageShares";
import { Goods } from "./goods-generator";
import { breadShareOfCrop } from "./grainDietForms";
import { JAPAN_CROP_OVERRIDES } from "./japanCrops";
import { getSubsistenceWage } from "./subsistenceWage";

/** One 100 km² lowland cell of loam with 1,500 mm of rain a year and 1,000 people. */
function useWorld(economyRegionProfile: EconomyRegionProfile, monthly: number[]) {
  Object.assign(worldContext, {
    seed: "japan-crops",
    populationRate: 1000,
    urbanization: 1,
    distanceScale: 1,
    options: { economyRegionProfile },
    biomesData: { habitability: [0, 100], tags: [[], ["grassland"]] },
    grid: { cells: { prec: new Uint8Array([15]), temp: new Int8Array([12]) } },
    pack: {
      burgs: [],
      cultures: [],
      cells: {
        i: new Uint32Array([0]),
        g: new Uint32Array([0]),
        h: new Uint8Array([25]),
        area: new Float32Array([100]),
        biomeCode: new Uint8Array([1]),
        burg: new Uint16Array(1),
        culture: new Uint16Array(1),
        state: new Uint16Array(1),
        pop: new Float32Array([1]),
        r: new Uint16Array(1),
        maleAdults: new Float32Array([0.25]),
        femaleAdults: new Float32Array([0.25]),
        children: new Float32Array([0.4])
      }
    }
  });
  Goods.restoreDefaults();
  const cropGoods = getGoods().filter(good => good.crop);
  return { cropGoods, climateByCell: () => ({ year: 1550, monthlyMeanTemperatureC: monthly }) };
}
const KYOTO = [2, 3, 6, 11, 16, 20, 24, 25, 21, 15, 10, 4];
const SAPPORO = [-6, -5, -2, 4, 10, 14, 18, 19, 15, 9, 2, -4];

describe("Japanese crops", () => {
  const { options, grid, pack, biomesData } = worldContext;
  beforeEach(() => initEconomyContext({ worldContext } as unknown as ExtensionAPI));
  afterEach(() => {
    setGoods([]);
    Object.assign(worldContext, { options, grid, pack, biomesData });
  });

  it("gives every crop of the field tables a Japanese profile, and no other", () => {
    const tables = Object.values(ECONOMY_REGION_DATA.japanSengoku.fieldCropping!);
    const crops = new Set(tables.flatMap(table => Object.keys(table)));
    expect([...crops].sort()).toEqual(Object.keys(JAPAN_CROP_OVERRIDES).sort());
  });

  it("follows the rice with winter grain where it is warm, and leaves cold paddies empty", () => {
    const { cropGoods, climateByCell } = useWorld("japanSengoku", KYOTO);
    const mix = getCropMix(worldContext, 0, cropGoods, { climateByCell });
    expect(getFieldSownShare(worldContext, 0, cropGoods, { climateByCell })).toBeCloseTo(1.36, 6);
    expect(mix.find(entry => entry.good.name === "Rice")!.share).toBeCloseTo(62 / 136, 6);

    const cold = useWorld("japanSengoku", SAPPORO);
    const names = getCropMix(worldContext, 0, cold.cropGoods, cold).map(entry => entry.good.name);
    expect(names).toContain("Barley");
    expect(names).not.toContain("Rice");
    expect(getFieldSownShare(worldContext, 0, cold.cropGoods, cold)).toBeLessThan(0.6);
  });

  it("brews from rice alone, the crop its markets keep back for the brewers", () => {
    useWorld("japanSengoku", KYOTO);
    const goods = getGoods();
    const sake = goods.find(good => good.name === "Sake")!;
    const crops = sake.recipes!.flatMap(recipe =>
      Object.keys(recipe).flatMap(id => goods.filter(good => good.i === Number(id) && good.crop).map(good => good.name))
    );
    expect(new Set(crops)).toEqual(new Set(["Rice"]));
    expect([...getBrewingGrains()]).toEqual(["Rice"]);
    // The granaries start with rice too: the brewers have nothing else until the first harvest.
    expect(getMainStapleGood(goods)!.name).toBe("Rice");
    expect(getBrewingGrains("europe1300").has("Rice")).toBe(false);
  });

  it("pays its towns about 5.9 kg of rice a day, with a wain of rice at 1 SP", () => {
    useWorld("japanSengoku", KYOTO);
    const rice = getGoods().find(good => good.name === "Rice")!;
    const daily = ((getSubsistenceWage(undefined) / 1000) * 12) / 250;
    const riceKg = (daily / rice.value) * (200 / 0.43);
    expect(rice.value).toBe(1);
    expect(riceKg / 5.9).toBeGreaterThan(0.9);
    expect(riceKg / 5.9).toBeLessThan(1.1);
  });

  it("drinks no more sake where a town's water is bad, unlike the ale of European towns", () => {
    useWorld("japanSengoku", KYOTO);
    expect(getAleDemandMultiplier(1)).toBe(1);
    useWorld("europe1300", KYOTO);
    expect(getAleDemandMultiplier(1)).toBeCloseTo(1.5, 9);
  });

  it("drinks sake of the rice there is to spare: more while rice is cheap, less while it is dear", () => {
    useWorld("japanSengoku", KYOTO);
    expect(getDrinkPlentyMultiplier(1, 1)).toBe(1);
    expect(getDrinkPlentyMultiplier(2, 1)).toBe(0.25);
    expect(getDrinkPlentyMultiplier(0.5, 1)).toBe(1.5);
    useWorld("europe1300", KYOTO);
    expect(getDrinkPlentyMultiplier(2, 1)).toBe(1);
  });

  it("takes its own days for every sowing, most of them in the rice's planting and threshing", () => {
    const { cropGoods, climateByCell } = useWorld("japanSengoku", KYOTO);
    const profile = calculateAgriculturalLandProfile(
      worldContext,
      undefined,
      undefined,
      {},
      { cropGoods, climateByCell }
    );
    const days = Array.from(profile.cropLaborDaysByMonth.slice(0, 12));
    const total = days.reduce((sum, value) => sum + value, 0);
    // Warm fields: rice 62 at 250 days, winter grain 39 at 175, millet and beans 30 at 100, buckwheat 5 at 60.
    expect(total / profile.cultivatedArea[0]).toBeCloseTo((62 * 250 + 39 * 175 + 30 * 100 + 5 * 60) / 100, 0);
    // April and May, when the paddies are ploughed, puddled and planted, outweigh the average month.
    expect(days[3] + days[4]).toBeGreaterThan((total / 12) * 2 * 1.5);
  });

  it("grinds no grain for bread, in town or village", () => {
    useWorld("japanSengoku", KYOTO);
    expect(["Wheat", "Barley", "Rice", undefined].map(breadShareOfCrop)).toEqual([0, 0, 0, 0]);
    expect(getDefaultMarketSettings("japanSengoku").townBreadDietShare).toBe(0);
    useWorld("europe1300", KYOTO);
    expect(["Wheat", undefined].map(breadShareOfCrop)).toEqual([1, 1]);
  });

  it("counts both harvests of the year in the people a field feeds", () => {
    const { cropGoods, climateByCell } = useWorld("japanSengoku", KYOTO);
    const profile = calculateAgriculturalLandProfile(
      worldContext,
      undefined,
      undefined,
      {},
      { cropGoods, climateByCell }
    );
    const kgPerFieldHa = profile.yieldPerArea[0] * 1.36;
    // The tables' own sum for warm Japan is about 1,740 kg net of seed at full suitability (§4.3).
    expect(kgPerFieldHa).toBeGreaterThan(1450);
    expect(kgPerFieldHa).toBeLessThan(1800);

    const europe = useWorld("europe1300", KYOTO);
    expect(getFieldSownShare(worldContext, 0, europe.cropGoods, europe)).toBeUndefined();
  });
});
