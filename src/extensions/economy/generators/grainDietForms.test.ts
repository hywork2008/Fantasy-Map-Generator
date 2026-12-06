import { describe, expect, it } from "vitest";
import { HISTORICAL_RURAL_STAPLE_SHARE } from "../../../generators/grainRation";
import { DEFAULT_MARKET_SETTINGS } from "../../../simulation/marketSettings";
import { WAIN_KG } from "./goodMeasureCatalog";
import type { Good } from "./goods-generator";
import { buildDietFormsRecord, getCropBreadShare, ruralDietForms, townDietForms } from "./grainDietForms";
import type { FoodLedger } from "./marketTypes";

const lot = (units: number) => ({
  age0: units,
  age1: 0,
  age2: 0,
  age0UnitCost: 1,
  age1UnitCost: 1,
  age2UnitCost: 1,
  overflow: 0
});
const goods = [
  { i: 1, name: "Wheat" },
  { i: 2, name: "Peas" },
  { i: 3, name: "Oats" }
] as Good[];

describe("getCropBreadShare", () => {
  it("weights each crop's bread share by its stock", () => {
    const ledger = { stapleCropInventories: { 1: lot(60), 2: lot(20), 3: lot(20) } } as unknown as FoodLedger;
    expect(getCropBreadShare(ledger, goods)).toBeCloseTo(0.6 + 0 + 0.04, 6);
  });

  it("counts an empty granary as wheat", () => {
    const ledger = { stapleCropInventories: { 1: lot(0) } } as unknown as FoodLedger;
    expect(getCropBreadShare(ledger, goods)).toBe(1);
  });
});

describe("ruralDietForms", () => {
  const S = HISTORICAL_RURAL_STAPLE_SHARE;

  it("leaves the country's ale grain out and, without village mills or a ban, grinds the bread on querns", () => {
    const diet = ruralDietForms({
      ruralNeed: 1000,
      ruralSupplied: 800,
      breadShare: 0.5,
      millWains: 0,
      quernsForbidden: false
    });
    expect(diet.breadWanted).toBeCloseTo(1000 * S * 0.5, 1);
    // Only the bread crops of the grain eaten make bread.
    expect(diet.quernBread).toBeCloseTo(800 * S * 0.5, 1);
    expect(diet.pottage).toBeCloseTo(800 * S * 0.5, 1);
  });

  it("grinds at the village mills first; under a ban, only handQuernSuppressedShare of the rest on querns", () => {
    const diet = ruralDietForms({
      ruralNeed: 1000,
      ruralSupplied: 1000,
      breadShare: 1,
      millWains: 500,
      quernsForbidden: true
    });
    const suppressed = DEFAULT_MARKET_SETTINGS.handQuernSuppressedShare;
    // The home share, cut by the ban, is ground first; of what the mills then leave, the suppressed share.
    const home = 1000 * S * DEFAULT_MARKET_SETTINGS.homeQuernShare * suppressed;
    const unmet = 1000 * S - home - 500;
    expect(diet.millBread).toBe(500);
    expect(diet.quernBread).toBeCloseTo(home + unmet * suppressed, 1);
    expect(diet.pottage).toBeCloseTo(1000 * S - 500 - diet.quernBread, 1);
    const record = buildDietFormsRecord({ towns: [], rural: diet, villageMillSacks: 10, villageMillers: 0.1 });
    expect(record.ruralBread).toBeCloseTo(500 + diet.quernBread, 1);
    expect(record.ruralBreadShortfall).toBeCloseTo(diet.pottage, 1);
  });
});

describe("townDietForms", () => {
  it("grinds on querns the bread the mills left, from the bread crops of the grain bought; the rest is pottage", () => {
    const diet = townDietForms(90, 50, 50, 0.6, false);
    // 40 still wanted, 30 of the 50 wains bought are bread crops.
    expect(diet.quernBread).toBe(30);
    expect(diet.pottage).toBe(20);
    expect(diet.quernHours).toBeCloseTo((30 * WAIN_KG) / DEFAULT_MARKET_SETTINGS.handQuernKgPerHour, 0);
  });

  it("grinds the home share on querns even where the mills grind the rest (§14, option A)", () => {
    const diet = townDietForms(100, 80, 100, 1, false);
    expect(diet.quernBread).toBeCloseTo(100 * DEFAULT_MARKET_SETTINGS.homeQuernShare, 6);
    expect(diet.pottage).toBeCloseTo(100 - diet.quernBread, 6);
  });

  it("where the lord forbids querns, grinds only handQuernSuppressedShare of the home share and of what the mills left", () => {
    const diet = townDietForms(90, 50, 50, 1, true);
    const suppressed = DEFAULT_MARKET_SETTINGS.handQuernSuppressedShare;
    const home = 90 * DEFAULT_MARKET_SETTINGS.homeQuernShare * suppressed;
    expect(diet.quernBread).toBeCloseTo(home + (90 - home - 50) * suppressed, 1);
    expect(diet.pottage).toBeCloseTo(50 - diet.quernBread, 1);
  });
});
