import { afterEach, describe, expect, it } from "vitest";
import { worldContext } from "@/context/worldContext";
import { NEEDS_ADULT_SHARE } from "@/data/perPersonNeeds";
import { ECONOMY_REGION_DATA } from "@/simulation/economyRegionData";
import { getPerPersonNeeds } from "@/simulation/regionalNeeds";
import { getBlendedTownAleLiters } from "@/simulation/townAleSettings";
import { getFullGrainNeeds, getRuralStapleShare, getTownRationRatio, resolveGrainRation } from "./grainRation";
import { requiredFieldAreaHectares } from "./settlementClearance";

describe("Japan's grain ration (docs/plan/staple-crops-japan.md §4.4)", () => {
  const { options } = worldContext;
  afterEach(() => {
    worldContext.options = options;
  });

  it("feeds a person on about 217 kg, some 11 of them drunk as sake, and leaves Europe's as it was", () => {
    const { ruralKg, townAleKg } = getFullGrainNeeds("japanSengoku");
    expect(ruralKg).toBeCloseTo(217, 0);
    expect(townAleKg).toBeCloseTo(11, 0);
    expect(getRuralStapleShare("japanSengoku")).toBeCloseTo((ruralKg - townAleKg) / ruralKg, 9);
    expect(getRuralStapleShare("europe1300")).toBeCloseTo(0.77, 2);
  });

  it("has the towns drink the rice the ration sets aside for them", () => {
    worldContext.options = { economyRegionProfile: "japanSengoku" } as typeof options;
    const liters = getBlendedTownAleLiters(getPerPersonNeeds().townAle.amount);
    // Wains of 465 kg of rice in a 1,000 L tun, as the Sake recipe takes; the litres are rounded, so to the kilogram.
    const riceKg =
      (liters * NEEDS_ADULT_SHARE * ECONOMY_REGION_DATA.japanSengoku.grainLotsPerDrinkLot! * (200 / 0.43)) / 1000;
    expect(riceKg).toBeCloseTo(getFullGrainNeeds().townAleKg, 0);
  });
});

describe("grain ration (docs/plan/grain-ration-1300.md §3.1)", () => {
  it("derives the England c.1300 ration", () => {
    const ration = resolveGrainRation(0.75);
    expect(ration.ruralNeedKg).toBeCloseTo(313.3, 1);
    expect(ration.townNeedKg).toBeCloseTo(181.3, 1);
    expect(ration.townAleGrainKg).toBeCloseTo(71.6, 1);
    // Town bread and the brewers' ale against the country ration: about 0.81.
    expect(getTownRationRatio(ration)).toBeCloseTo((181.28 + 71.62) / 313.32, 3);
  });

  it("sizes fields on the net harvest without taking the seed off again", () => {
    // 313.3 kg ÷ (450 kg × 0.67) ≈ 1.04 ha.
    expect(requiredFieldAreaHectares(1, 450, 0.67, resolveGrainRation(0.75))).toBeCloseTo(1.039, 3);
  });
});
