import { beforeEach, describe, expect, it } from "vitest";
import { worldContext } from "@/context/worldContext";
import { STAPLE_CROP_LIST, STAPLE_CROP_PROFILES } from "@/data/stapleCrops";
import type { ExtensionAPI } from "@/extensions/hostTypes";
import { resolveGrainRation } from "@/generators/grainRation";
import { applyEconomyPreset, getEconomyPresetIds } from "@/simulation/economyPresets";
import { DEFAULT_MARKET_SETTINGS, getMarketSettings, setMarketSettings } from "@/simulation/marketSettings";
import { getPerPersonNeeds } from "@/simulation/regionalNeeds";
import type { CropClimateBand } from "@/types/cropAcreage";
import { HISTORICAL_PERIODS } from "@/types/historicalPeriod";
import { getGoods, initEconomyContext, setGoods } from "./economyContext";
import { getGoodDemandCalibrations, UNCALIBRATED_LABOR_POINTS_PER_LOT } from "./generators/craftDemandCalibration";
import { CHILD_LABOUR_EQUIVALENT } from "./generators/craftWorkforce";
import { getRegionalCropShares } from "./generators/cropAcreageShares";
import { PERIOD_RELIEF_MULTIPLIER } from "./generators/famineRelief";
import {
  getAleTargets,
  getDairyTargets,
  getGrapeTargets,
  getOrchardTargets,
  getWineTargets,
  MEAD_TARGETS
} from "./generators/foodLots";
import { Goods } from "./generators/goods-generator";
import {
  getBaseCookingUnitsPer1000ResidentsMonth,
  getBaseHeatingUnitsPer1000ResidentsMonth
} from "./generators/heating";
import { getHorseshoeLotsPerHorse } from "./generators/horseshoeDemand";
import { getHorseDraughtShare } from "./generators/livestockHerdTargetPolicy";
import {
  getRegionalHarvestMobility,
  getRuralRestDaysPerYear,
  getUrbanHarvestHelpShare
} from "./generators/ruralOccupationAllocation";
import { getHouseholdSaltKgPerPersonYear } from "./generators/saltLogistics";
import { getUrbanMeatKgPerPersonYear } from "./generators/slaughter";
import { getBlanketReplacementYears, getBlanketsPerHousehold } from "./generators/textileHouseholdPolicy";
import { TOWN_SOAP_PERIOD_SHARES } from "./generators/townSoap";
import { getSheepAnnualWoolKg } from "./generators/woolProductionPolicy";

/**
 * The c.1300 European calibration, value by value (docs/plan/economy-region-profile.md §4 G1): work on
 * another region's economy must leave every file in `__baselines__` as it is. Update one (`vitest -u`)
 * only when the European calibration itself is changed on purpose, and say why in the commit.
 */
const CLIMATE_BANDS: readonly CropClimateBand[] = [
  "polar",
  "arid",
  "tropical",
  "mediterranean",
  "humidSubtropical",
  "boreal",
  "continental",
  "temperateWarm",
  "temperateCool",
  "wetMaritime"
];

function expectBaseline(name: string, value: unknown): Promise<void> {
  return expect(`${JSON.stringify(value, null, 2)}\n`).toMatchFileSnapshot(`./__baselines__/europe-${name}.json`);
}

const byPeriod = <T>(read: (period: string) => T): Record<string, T> =>
  Object.fromEntries(HISTORICAL_PERIODS.map(period => [period, read(period)]));

describe("European economy baseline", () => {
  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    worldContext.options = { historicalPeriod: "lateMedieval" } as typeof worldContext.options;
    localStorage.clear();
    setGoods([]);
  });

  it("keeps the goods catalogue of a new map", async () => {
    Goods.restoreDefaults();
    await expectBaseline("goods", getGoods());
  });

  it("keeps the period prices of the goods", async () => {
    const catalogue = byPeriod(period => {
      worldContext.options.historicalPeriod = period as typeof worldContext.options.historicalPeriod;
      Goods.restoreDefaults();
      return Object.fromEntries(getGoods().map(good => [good.name, good.value]));
    });
    const base = catalogue.ageOfExploration;
    const changed = byPeriod(period =>
      Object.fromEntries(Object.entries(catalogue[period]).filter(([name, value]) => value !== base[name]))
    );
    await expectBaseline("goods-period-values", changed);
  });

  it("keeps the needs of a person and what is worked out from them", async () => {
    await expectBaseline("needs", {
      needs: getPerPersonNeeds(),
      grainRation: [0, 0.5, 1].map(share => resolveGrainRation(share)),
      targets: {
        ALE_TARGETS: getAleTargets(),
        DAIRY_TARGETS: getDairyTargets(),
        GRAPE_TARGETS: getGrapeTargets(),
        MEAD_TARGETS,
        ORCHARD_TARGETS: getOrchardTargets(),
        WINE_TARGETS: getWineTargets()
      },
      heating: getBaseHeatingUnitsPer1000ResidentsMonth(),
      cooking: getBaseCookingUnitsPer1000ResidentsMonth(),
      horseshoeLotsPerHorse: getHorseshoeLotsPerHorse(),
      householdSaltKg: getHouseholdSaltKgPerPersonYear(),
      urbanMeatKg: getUrbanMeatKgPerPersonYear(),
      blanketYears: getBlanketReplacementYears(),
      blanketsByTemperature: Object.fromEntries([-5, 3, 15].map(celsius => [celsius, getBlanketsPerHousehold(celsius)]))
    });
  });

  it("keeps the craft demand and labour tables", async () => {
    await expectBaseline("craft-demand", {
      GOOD_DEMAND_CALIBRATION: getGoodDemandCalibrations(),
      UNCALIBRATED_LABOR_POINTS_PER_LOT
    });
  });

  it("keeps the crops and their sown shares by climate band", async () => {
    const candidates = Object.entries(STAPLE_CROP_PROFILES).map(([name, crop], index) => ({
      name,
      legume: crop.kind === "legume",
      suitability: 1,
      // Distinct scores fix the order the bands without a regional table fall back to.
      score: 1 - index / 100
    }));
    await expectBaseline("crops", {
      profiles: STAPLE_CROP_LIST,
      shares: Object.fromEntries(
        CLIMATE_BANDS.map(band => [band, Object.fromEntries(getRegionalCropShares(band, candidates))])
      )
    });
  });

  it("keeps the tables by historical period", async () => {
    await expectBaseline("periods", {
      CHILD_LABOUR_EQUIVALENT,
      PERIOD_RELIEF_MULTIPLIER,
      TOWN_SOAP_PERIOD_SHARES,
      horseDraughtShare: byPeriod(getHorseDraughtShare),
      sheepWoolKg: byPeriod(period => getSheepAnnualWoolKg(period)),
      urbanHarvestHelp: byPeriod(getUrbanHarvestHelpShare),
      harvestMobility: byPeriod(getRegionalHarvestMobility),
      ruralRestDays: byPeriod(getRuralRestDaysPerYear)
    });
  });

  it("keeps the market settings and the presets chosen from the defaults", async () => {
    expect(getMarketSettings()).toEqual(DEFAULT_MARKET_SETTINGS);
    const presets = Object.fromEntries(
      getEconomyPresetIds("europe1300").map(id => {
        setMarketSettings(DEFAULT_MARKET_SETTINGS);
        const settings = applyEconomyPreset(id);
        const changed = Object.entries(settings).filter(
          ([key, value]) => value !== DEFAULT_MARKET_SETTINGS[key as keyof typeof DEFAULT_MARKET_SETTINGS]
        );
        return [id, Object.fromEntries(changed)];
      })
    );
    setMarketSettings(DEFAULT_MARKET_SETTINGS);
    await expectBaseline("market-settings", { defaults: DEFAULT_MARKET_SETTINGS, presets });
  });
});
