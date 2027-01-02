import { describe, expect, it } from "vitest";
import { DEFAULT_MARKET_SETTINGS, setMarketSettings } from "@/simulation/marketSettings";
import { sharedGoodOf } from "@/simulation/regionGoodRoles";
import {
  calibratedReserveFactor,
  consumerCoverageForCategory,
  domainShare,
  getAnnualLotsPerTownPerson,
  getCalibratedMonthlyLots,
  getGoodDemandCalibration,
  getGoodDemandCalibrations,
  laborPointsForLots,
  recipesForIndustrialDemand,
  setForgeCharcoalProvider,
  setHorseGoodFloorProvider
} from "./craftDemandCalibration";
import { laborPeople } from "./craftScale";
import { WAIN_KG } from "./goodMeasureCatalog";
import { OCCUPATIONAL_CALIBRATION, referenceFixtureExpectedPeople } from "./occupationalCalibration";

describe("craftDemandCalibration", () => {
  it("authors barrel labor at one cooper-day a barrel", () => {
    expect(getGoodDemandCalibration("Barrels")?.laborPointsPerLotAtDefaultRate).toBeCloseTo(12 / 250 / 1000, 8);
    const lots = getCalibratedMonthlyLots({ goodName: "Barrels", laborPeopleBurg: 9000, port: false });
    expect(lots).toBeCloseTo(58.5, 2);
    expect(laborPointsForLots("Barrels", 58.5, 1000)).toBeCloseTo((58.5 * 12) / 250 / 1000, 6);
    expect(laborPointsForLots("Barrels", 58.5, 1000)).not.toBeCloseTo(58.5, 1);
  });

  it("keeps Lab Glassware labor as an authored floor, not a runtime solve", () => {
    expect(getGoodDemandCalibration("Lab Glassware")?.laborPointsPerLotAtDefaultRate).toBe(0.108);
  });

  it("uses Liquor annualLotsPerPerson so 9000 people yield 0.25 lots/month", () => {
    expect(getGoodDemandCalibration("Liquor")?.annualLotsPerPerson).toBeCloseTo(0.000333, 6);
    expect(getCalibratedMonthlyLots({ goodName: "Liquor", laborPeopleBurg: 9000, port: false })).toBeCloseTo(
      0.24975,
      4
    );
  });

  it("has a numeric row for every guild-mapped good", () => {
    const names = OCCUPATIONAL_CALIBRATION.filter(row => row.guildDomain)
      .flatMap(row => row.goodNames)
      // Another region's own goods have their rows on its maps (goodRoles).
      .filter(name => sharedGoodOf(name) === name);
    for (const name of names) {
      const row = getGoodDemandCalibration(name);
      expect(row, name).toBeDefined();
      expect(row?.laborPointsPerLotAtDefaultRate, name).toBeGreaterThan(0);
      expect(row?.fixtureLotsPerMonth, name).toBeGreaterThan(0);
    }
    expect(getGoodDemandCalibrations().filter(row => row.domain)).toHaveLength(names.length);
  });

  it("does not treat occupational typical as identical to lots × laborPointsPerLot", () => {
    const expectedPeople = referenceFixtureExpectedPeople("cooperage");
    const barrelLaborPeople =
      laborPointsForLots(
        "Barrels",
        getCalibratedMonthlyLots({ goodName: "Barrels", laborPeopleBurg: 9000, port: false }),
        1000
      ) * 1000;
    // Cooperage typical 45 people at the fixture; at a cooper-day a barrel the town ale casks need
    // about a sixteenth of it (docs/plan/wage-multiple-1300.md).
    expect(barrelLaborPeople / expectedPeople).toBeCloseTo(0.0625, 2);
  });

  it("stops a per-head floor once the market holds three months of it", () => {
    expect(calibratedReserveFactor(0, 100)).toBe(1);
    expect(calibratedReserveFactor(200, 100)).toBe(1);
    expect(calibratedReserveFactor(250, 100)).toBeCloseTo(0.5, 6);
    expect(calibratedReserveFactor(20000, 100)).toBe(0);
    expect(calibratedReserveFactor(500, 0)).toBe(1);
  });

  it("scales laborPointsForLots inversely with populationRate", () => {
    const atDefault = laborPointsForLots("Ropes", 1, 1000);
    const at500 = laborPointsForLots("Ropes", 1, 500);
    expect(atDefault).toBeCloseTo(0.00396, 5);
    expect(at500).toBeCloseTo(0.00792, 5);
  });

  it("uses inland vs port domain shares", () => {
    expect(domainShare("Barrels", false)).toBe(0.5);
    expect(domainShare("Barrels", true)).toBe(0.3);
    expect(domainShare("Ropes", true)).toBe(0.5);
  });

  it("matches fixture labor people of 9000 from 9 points at rate 1000", () => {
    expect(laborPeople(9, 1000)).toBe(9000);
  });

  it("drops residualWeight-0 goods from consumer coverage when calibration is on", () => {
    const barrels = { name: "Barrels", demandCoverage: { utilities: 1 } };
    expect(consumerCoverageForCategory(barrels, "utilities", false)).toBe(1);
    expect(consumerCoverageForCategory(barrels, "utilities", true)).toBe(0);
  });

  it("keeps Arrows on hunting residual and zeros military when calibration is on", () => {
    const arrows = { name: "Arrows", demandCoverage: { military: 1, hunting: 0.5 } };
    expect(consumerCoverageForCategory(arrows, "military", true)).toBe(0);
    expect(consumerCoverageForCategory(arrows, "hunting", true)).toBe(0.5);
    expect(consumerCoverageForCategory(arrows, "military", false)).toBe(1);
  });

  it("keeps Garments clothing coverage when calibration is on", () => {
    const garments = { name: "Garments", demandCoverage: { clothing: 1 } };
    expect(consumerCoverageForCategory(garments, "clothing", true)).toBe(1);
  });

  it("collapses Beer's four grain recipes to one barrel charge when calibration is on", () => {
    const beer = {
      name: "Beer",
      recipes: [
        { 1: 1, 2: 0.08 },
        { 3: 1, 2: 0.08 },
        { 4: 1, 2: 0.08 },
        { 5: 1, 2: 0.08 }
      ]
    };
    const off = recipesForIndustrialDemand(beer, false, () => 1);
    expect(off).toHaveLength(4);
    const on = recipesForIndustrialDemand(beer, true, recipe => Object.values(recipe).reduce((sum, n) => sum + n, 0));
    expect(on).toHaveLength(1);
    expect(on[0]?.[2]).toBe(0.08);
  });

  it("sets the towns' Pewter floor from townPewterKgPerPerson, a lot of 100 kg", () => {
    const pewter = getGoodDemandCalibration("Pewter")!;
    expect(pewter.householdPurchase).toBe(true);
    try {
      setMarketSettings({ ...DEFAULT_MARKET_SETTINGS, townPewterKgPerPerson: 0.05 });
      expect(getAnnualLotsPerTownPerson(pewter)).toBeCloseTo(0.0005, 10);
    } finally {
      setMarketSettings(DEFAULT_MARKET_SETTINGS);
    }
  });

  it("has the towns buy the pottery their potters make for them, 2 kg a person", () => {
    const pottery = getGoodDemandCalibration("Ceramics")!;
    expect(pottery.householdPurchase).toBe(true);
    expect(getAnnualLotsPerTownPerson(pottery) * WAIN_KG).toBeCloseTo(2, 6);
  });

  it("sets the Bronze floor from bronzeCastingsKgPerPerson, a lot of 1 t, not the unused Tools/Arms routes", () => {
    const bronze = getGoodDemandCalibration("Bronze")!;
    expect(bronze.provenances).toEqual(["householdPerCapita"]);
    expect(getAnnualLotsPerTownPerson(bronze)).toBeCloseTo(0.003 / 1000, 12);
    try {
      setMarketSettings({ ...DEFAULT_MARKET_SETTINGS, bronzeCastingsKgPerPerson: 0.01 });
      expect(getCalibratedMonthlyLots({ goodName: "Bronze", laborPeopleBurg: 12000, port: false })).toBeCloseTo(
        0.01,
        10
      );
    } finally {
      setMarketSettings(DEFAULT_MARKET_SETTINGS);
    }
  });

  it("sets the towns' Tools floor and its forging charcoal from townToolsKgPerPerson", () => {
    const tools = getGoodDemandCalibration("Tools")!;
    const charcoal = getGoodDemandCalibration("Charcoal")!;
    try {
      setMarketSettings({ ...DEFAULT_MARKET_SETTINGS, townToolsKgPerPerson: 10 });
      expect(getAnnualLotsPerTownPerson(tools)).toBeCloseTo(0.02);
      expect(getAnnualLotsPerTownPerson(charcoal)).toBeCloseTo(0.0232);
      setMarketSettings({ ...DEFAULT_MARKET_SETTINGS, townToolsKgPerPerson: 1.4 });
      expect(getAnnualLotsPerTownPerson(tools)).toBeCloseTo(0.0028);
      expect(getAnnualLotsPerTownPerson(charcoal)).toBeCloseTo(0.006);
    } finally {
      setMarketSettings(DEFAULT_MARKET_SETTINGS);
    }
  });

  it("sets a market's Charcoal floor from its forged goods' floors times their recipes' Charcoal", () => {
    const charcoal = getGoodDemandCalibration("Charcoal")!;
    try {
      setMarketSettings({ ...DEFAULT_MARKET_SETTINGS, townToolsKgPerPerson: 1.4 });
      setHorseGoodFloorProvider((_marketId, goodName) => (goodName === "Horseshoes" ? 0.12 : 0));
      setForgeCharcoalProvider(() => [
        { goodName: "Tools", sacksPerLot: 1 },
        { goodName: "Horseshoes", sacksPerLot: 0.2 }
      ]);
      // Tools 0.0028 sets a sack each, and the budget's 0.12 lots of shoes a fifth of a sack each.
      expect(getAnnualLotsPerTownPerson(charcoal, { i: 1 })).toBeCloseTo(0.0028 + 0.024, 10);
      // Without a market it stays on the Tools floor.
      expect(getAnnualLotsPerTownPerson(charcoal)).toBeCloseTo(0.006);
    } finally {
      setForgeCharcoalProvider(undefined);
      setHorseGoodFloorProvider(undefined);
      setMarketSettings(DEFAULT_MARKET_SETTINGS);
    }
  });
});
