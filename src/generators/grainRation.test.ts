import { describe, expect, it } from "vitest";
import { getTownRationRatio, resolveGrainRation } from "./grainRation";
import { requiredFieldAreaHectares } from "./settlementClearance";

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
