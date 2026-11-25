import { describe, expect, it } from "vitest";
import { getColdExposure, getColdPopulationPenaltyPct } from "../../../utils/climateVariability";
import { getColdAnomalyYieldFactor, type SeasonalCropPlan } from "./seasonalCropClimate";

const plan = (growingMeanTemperatureC: number, growable: boolean[]): SeasonalCropPlan =>
  ({
    growingMeanTemperatureC,
    growingDegreeDays: 1000,
    calendar: { cropCycles: 1, growableMonths: growable, harvestWeights: [], labourWeights: [] }
  }) as unknown as SeasonalCropPlan;
const summer = [false, false, false, true, true, true, true, true, true, false, false, false];

describe("cold anomaly yield factor", () => {
  it("is 1 without an anomaly or a viable plan", () => {
    expect(getColdAnomalyYieldFactor({ year: 2001, monthlyMeanTemperatureC: [] }, plan(12, summer))).toBe(1);
    expect(
      getColdAnomalyYieldFactor(
        { year: 2001, monthlyMeanTemperatureC: [], climateAnomalyC: new Array(12).fill(-1) },
        undefined
      )
    ).toBe(1);
  });

  it("cuts yields by the historical loss per °C of growing-season cooling", () => {
    const climate = { year: 2001, monthlyMeanTemperatureC: [], climateAnomalyC: new Array(12).fill(-1) };
    // Iceland (Bergthorsson): 15% per °C; southern England (Kelly & Ó Gráda): 4.5%; warm seasons: none.
    expect(getColdAnomalyYieldFactor(climate, plan(8, summer))).toBeCloseTo(0.85, 6);
    expect(getColdAnomalyYieldFactor(climate, plan(12.5, summer))).toBeCloseTo(0.955, 6);
    expect(getColdAnomalyYieldFactor(climate, plan(10, summer))).toBeCloseTo(0.88, 6);
    expect(getColdAnomalyYieldFactor(climate, plan(22, summer))).toBe(1);
  });

  it("only counts growing months", () => {
    const winterOnly = [-5, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, -5];
    expect(
      getColdAnomalyYieldFactor(
        { year: 2001, monthlyMeanTemperatureC: [], climateAnomalyC: winterOnly },
        plan(10, summer)
      )
    ).toBe(1);
  });
});

describe("cold exposure and Fast-Forward penalty", () => {
  const months = [-10, -8, -2, 4, 9, 13, 15, 14, 10, 4, -3, -8];
  it("averages cooling over months at or above 5 °C and rates cool summers as marginal", () => {
    const e = getColdExposure(months, new Array(12).fill(-1));
    expect(e.cooling).toBeCloseTo(1, 6);
    expect(e.marginality).toBeCloseTo(0.7, 6);
    expect(getColdPopulationPenaltyPct(e)).toBeCloseTo(1.5 * (0.3 + 0.7 * 0.7), 6);
    expect(getColdPopulationPenaltyPct(getColdExposure(months, new Array(12).fill(0)))).toBe(0);
  });
});
