import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_MARKET_SETTINGS, setMarketSettings } from "@/simulation/marketSettings";
import { WAIN_KG } from "./goodMeasureCatalog";
import type { TownDietForms } from "./grainDietForms";
import { getTownServiceWorkPoints } from "./townServiceWork";
import { laborPointsForPersonDays } from "./tradeServiceWork";

const SETTINGS = [
  "laundryOutsourcedShare",
  "laundryLaborDaysPerPiece",
  "barberLaborDaysPerVisit",
  "waterCarriedLitersPerPersonDay",
  "waterCarryingLaborDaysPer1000L",
  "portageLaborDaysPerTonne"
] as const;

describe("townServiceWork", () => {
  afterEach(() => {
    setMarketSettings(Object.fromEntries(SETTINGS.map(key => [key, DEFAULT_MARKET_SETTINGS[key]])));
  });

  it("grows with the town and counts nothing with its settings at 0", () => {
    const small = getTownServiceWorkPoints({ populationPoints: 1, populationRate: 1000 });
    const large = getTownServiceWorkPoints({ populationPoints: 4, populationRate: 1000 });
    expect(small.laundry).toBeGreaterThan(0);
    expect(small.barbering).toBeGreaterThan(0);
    expect(small.waterCarrying).toBeGreaterThan(0);
    expect(large.total).toBeCloseTo(small.total * 4);

    setMarketSettings(Object.fromEntries(SETTINGS.map(key => [key, 0])));
    expect(getTownServiceWorkPoints({ populationPoints: 4, populationRate: 1000 }).total).toBe(0);
  });

  it("carries the grain the town ate and the fuel it burned", () => {
    setMarketSettings({ portageLaborDaysPerTonne: 2 });
    const diet: TownDietForms = { breadWanted: 1, millBread: 1, quernBread: 0.5, pottage: 0.5, quernHours: 0 };
    const work = getTownServiceWorkPoints({
      populationPoints: 1,
      populationRate: 1000,
      diet,
      fuelKgPerPersonMonth: 80
    });
    const tonnes = (2 * WAIN_KG + 1000 * 80) / 1000;
    expect(work.portage).toBeCloseTo(laborPointsForPersonDays(tonnes * 2, 1000));
  });
});
