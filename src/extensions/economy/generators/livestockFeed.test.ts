import { beforeEach, describe, expect, it, vi } from "vitest";

const climate = vi.hoisted(() => ({
  temperatures: Array(12).fill(12) as number[]
}));
vi.mock("./seasonalCropClimate", async original => ({
  ...(await original<typeof import("./seasonalCropClimate")>()),
  readAgriculturalClimate: () => ({
    year: 1000,
    monthlyMeanTemperatureC: climate.temperatures
  })
}));

import { getRuralHouseholdFoodStock, setRuralHouseholdFoodStock } from "@/extensions/economy/context/agriculture";
import { getCadencePhase, setCadencePhase } from "@/extensions/economy/context/cadencePhases";
import {
  getGoods,
  getMarkets,
  getMilitaryResourceLedgers,
  getOrCreateFaunaStockTable,
  getOrCreateLivestockFeedTable,
  initEconomyContext,
  setGoodCellColumn,
  setGoods,
  setHusbandryRequiredWorkers,
  setHusbandryWorkers,
  setMarketCellColumn,
  setMarkets,
  setMilitaryResourceLedgers,
  withSettlementMonth
} from "@/extensions/economy/economyContext";
import { simulationContext, worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import { getGrainRation } from "@/generators/grainRation";
import { setMarketSettings } from "@/simulation/marketSettings";
import { getMilkOutput } from "./dairy";
import { getDomesticatedCarryingCapacity } from "./faunaPopulation";
import { getRuralNeedLots } from "./foodConstants";
import { WAIN_KG } from "./goodMeasureCatalog";
import { type Good, Goods } from "./goods-generator";
import { type GoodFlowRecord, setGoodFlowObserver } from "./goodsBalanceLedger";
import { getGrazedCarryingCapacity } from "./husbandry";
import {
  GRAIN_FEED_HAY_EQUIVALENT,
  getFodderSeasonDemandLots,
  getLivestockFodderNeedLots,
  getLivestockMonthlyFeedNeedKg,
  getUnfedValuePerKg,
  harvestLivestockForage,
  settleLivestockFeed
} from "./livestockFeed";
import {
  FODDER_DM_KG_PER_LOT,
  PASTURE_ANNUAL_DM_KG_PER_HECTARE,
  PASTURE_FULL_GROWTH_DEGREE_MONTHS
} from "./livestockFeedPolicy";
import { scheduleLivestockFeedPeriods } from "./livestockFeedSchedule";
import {
  getAnnualLivestockFeedFactor,
  getLivestockFeedCoverage,
  getRecentlyFedHerdShare,
  livestockDispatchPeriod,
  livestockFeedMonth,
  livestockFeedPeriod,
  recordPreRenewalHerds,
  settlementsToHerdRenewal,
  withLivestockFeedPeriod
} from "./livestockFeedState";
import { ROUND_FEED_TEST_SETTINGS } from "./livestockFeedTestSettings";
import { FALLOW_GRAZING_DM_KG_PER_HA } from "./livestockHerdTargetPolicy";
import { Markets } from "./markets-generator";
import type { FoodLedger } from "./marketTypes";
import { MilitaryResources } from "./militaryResources";
import { getRuralProductionContributions } from "./production-utils";
import { getWoolOutput } from "./woolProduction";

const good = (name: string) => getGoods().find(good => good.name === name)!;
const rows = () => getOrCreateLivestockFeedTable()!;

describe("physical livestock feed budget", () => {
  let flows: GoodFlowRecord[];
  beforeEach(() => {
    // These cases pin the present-herd hay plan and the twelfth-a-month herd sales (docs/plan/hay-plan-herd.md, herd-offtake-spread.md).
    setMarketSettings({
      ...ROUND_FEED_TEST_SETTINGS,
      hayPlanHerd: "current",
      herdOfftakeSpread: "legacy",
      feedCrisisBudget: "worth",
      leanMilkLoss: 0.5
    });
    simulationContext.extensions = {};
    simulationContext.currentYear = 1000;
    simulationContext.currentMonth = 4;
    initEconomyContext({
      worldContext,
      simulationContext
    } as unknown as ExtensionAPI);
    worldContext.populationRate = 1;
    worldContext.urbanization = 1;
    worldContext.options = {
      ...worldContext.options,
      ruralEcosystemDetail: "detailed"
    };
    worldContext.pack = {
      cells: {
        i: Uint16Array.from([0, 1]),
        h: Uint8Array.from([30, 30]),
        biomeCode: Uint8Array.from([1, 1]),
        pop: Float32Array.from([100, 100]),
        g: Uint16Array.from([0, 1]),
        burg: Uint16Array.from([0, 0]),
        area: Float32Array.from([100, 100]),
        state: Uint16Array.from([1, 1]),
        c: [[], []]
      },
      burgs: [{ i: 0 }, { i: 1, cell: 0, market: 1, state: 1, population: 1 }],
      states: [{ i: 0 }, { i: 1, military: [] }],
      cultures: [],
      landUse: {
        cells: [0, 1].map(() => ({
          diagnostics: ["resolved-livestock-land"],
          allocatedAreaHa: 100,
          patches: [{ kind: "pasture", areaHa: 100 }]
        }))
      }
    } as unknown as PackedGraph;
    worldContext.biomesData = {
      tags: [[], ["grassland"]],
      habitability: [0, 100]
    } as never;
    climate.temperatures = Array(12).fill(12);
    setGoods(["Fodder", "Sheep", "Milk", "Wool"].map(name => Goods.getDefaultGood(name)!));
    Goods.sync();
    setHusbandryWorkers(Float32Array.from([100, 100]));
    setHusbandryRequiredWorkers(Float32Array.from([100, 100]));
    setMarketCellColumn(Uint16Array.from([1, 1]));
    setMarkets([
      {
        i: 1,
        centerBurgId: 1,
        color: "",
        goods: { [good("Fodder").i]: { stock: 0, price: 1 } },
        foodLedger: { ruralHouseholdWealth: 10_000 } as FoodLedger,
        marketTreasury: { balance: 10_000 }
      }
    ]);
    Markets.sync();
    const herds = getOrCreateFaunaStockTable()!;
    for (const cell of [0, 1]) herds[`${cell}:Sheep`] = { young: 15, breeding: 30, old: 15 };
    flows = [];
    setGoodFlowObserver(flow => flows.push(flow));
  });
  it("settles every deferred cadence period once, using its season rather than the execution month", () => {
    simulationContext.currentMonth = 1;
    const schedule = scheduleLivestockFeedPeriods;
    schedule(0);
    simulationContext.currentMonth = 4;
    const periods = schedule(3);
    expect(periods).toEqual([12001, 12002, 12003]);
    climate.temperatures = [0, 12, 22, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    for (const period of periods)
      withLivestockFeedPeriod(period, () => {
        expect(livestockFeedMonth()).toBe((period % 12) + 1);
        harvestLivestockForage();
        settleLivestockFeed();
        const row = rows()[0];
        // 100 ha of pasture plus 33 ha of grazed fallow, which in this short season grows as much as pasture.
        const forageHa = 133;
        const perDegreeMonth = PASTURE_ANNUAL_DM_KG_PER_HECTARE / PASTURE_FULL_GROWTH_DEGREE_MONTHS;
        const expectedGrowth =
          (period === 12001 ? 10 * perDegreeMonth : period === 12002 ? 20 * perDegreeMonth : 0) * forageHa;
        expect(row.pastureGrownKg).toBeCloseTo(expectedGrowth);
        const settled = structuredClone(row);
        harvestLivestockForage();
        settleLivestockFeed();
        expect(row).toEqual(settled);
      });
    expect(rows()[0].samples.map(sample => sample.period)).toEqual(periods);
    const final = structuredClone(rows()[0]);
    withLivestockFeedPeriod(periods[0], () => {
      harvestLivestockForage();
      settleLivestockFeed();
    });
    expect(rows()[0]).toEqual(final);
    expect(livestockFeedPeriod()).toBe(periods[2]);
  });

  it("feeds the settled month while the sales number moves on", () => {
    // December's settlement runs on 1 January, after the annual herd renewal.
    simulationContext.currentMonth = 12;
    scheduleLivestockFeedPeriods(0);
    simulationContext.currentYear = 1001;
    simulationContext.currentMonth = 1;
    withSettlementMonth(12, () => {
      expect(livestockFeedMonth()).toBe(12);
      scheduleLivestockFeedPeriods(1);
      expect([livestockFeedPeriod(), livestockFeedMonth()]).toEqual([12011, 12]);
      expect(livestockDispatchPeriod()).toBe(12012);
      expect(settlementsToHerdRenewal()).toBe(12);
    });
    expect([livestockFeedPeriod(), livestockFeedMonth()]).toEqual([12012, 1]);
  });

  it("feeds December's herd as it was before the renewal that runs ahead of December's settlement", () => {
    simulationContext.currentMonth = 12;
    scheduleLivestockFeedPeriods(0);
    simulationContext.currentYear = 1001;
    simulationContext.currentMonth = 1;
    const herds = getOrCreateFaunaStockTable()!;
    recordPreRenewalHerds(herds);
    // The renewal adds the year's young: half as many heads again.
    for (const cell of [0, 1]) herds[`${cell}:Sheep`] = { young: 45, breeding: 30, old: 15 };
    withSettlementMonth(12, () => {
      const december = getLivestockMonthlyFeedNeedKg(0);
      scheduleLivestockFeedPeriods(1);
      expect(livestockFeedPeriod()).toBe(12011);
      expect(december).toBeGreaterThan(0);
      withSettlementMonth(1, () => {
        withLivestockFeedPeriod(12012, () => expect(getLivestockMonthlyFeedNeedKg(0)).toBeCloseTo(december * 1.5));
      });
    });
  });

  it("continues the saved next period after reload and across the year boundary", () => {
    simulationContext.currentMonth = 11;
    const schedule = scheduleLivestockFeedPeriods;
    schedule(0);
    expect(schedule(2)).toEqual([12011, 12012]);
    // The cadence column is serialized on the Economy slice; reconstruct the scheduler
    // against its restored value rather than anchoring again to the execution date.
    const savedNext = getCadencePhase("livestockFeedNextPeriod");
    simulationContext.currentYear = 1001;
    simulationContext.currentMonth = 3;
    setCadencePhase("livestockFeedNextPeriod", savedNext);
    expect(scheduleLivestockFeedPeriods(2)).toEqual([12013, 12014]);
    expect(getCadencePhase("livestockFeedNextPeriod")).toBe(12015);
  });

  it("restores the active period when a production cycle throws", () => {
    const before = livestockFeedPeriod();
    expect(() =>
      withLivestockFeedPeriod(11999, () => {
        throw new Error("interrupted");
      })
    ).toThrow("interrupted");
    expect(livestockFeedPeriod()).toBe(before);
  });

  it("sells a grazed herd's increase and surplus rather than population x biome rate", () => {
    const sheep = good("Sheep");
    setGoodCellColumn(Uint16Array.from([sheep.i, 0]));
    const herd = { young: 0, breeding: 0, old: 3000 };
    getOrCreateFaunaStockTable()!["0:Sheep"] = { ...herd };
    const capacity = getDomesticatedCarryingCapacity(0, sheep, 0);
    // Old ewes die at 1/3 a year and do not breed; the rest above the supported flock is sold.
    const expected = Math.floor((3000 - 1000 - capacity) / 12);
    expect(expected).toBeGreaterThan(0);
    const contributions = getRuralProductionContributions(0, {
      1: [{ goodId: sheep.i, production: 0 }]
    });
    expect(contributions.filter(row => row.goodId === sheep.i)).toEqual([{ goodId: sheep.i, amount: expected }]);
    expect(getOrCreateFaunaStockTable()!["0:Sheep"].old).toBeCloseTo(3000 - expected, 8);
  });

  it("adds retained custom consumer and industrial demand to farm need and military Fodder", () => {
    const market = getMarkets()[0];
    const fodder = good("Fodder");
    fodder.demandCoverage = { utilities: 0.4, military: 0.6 };
    fodder.priceElasticity = -1;
    setMilitaryResourceLedgers([
      {
        stateId: 1,
        supplyMarketId: 1,
        annualDemand: { fodder: 120 },
        lastConsumed: {},
        unmetDemand: {}
      }
    ]);
    const demand = Markets as unknown as {
      calculateGoodDemand(
        good: Good,
        urban: number,
        textile: number,
        consumer: number,
        industrial: number,
        price: number,
        marketId: number
      ): number;
    };
    const season = (price: number) => getFodderSeasonDemandLots(market, price);
    // Farm need plus the army's monthly ration of 10, with no hay cut recorded yet.
    expect(season(fodder.value)).toBeGreaterThan(10);
    expect(demand.calculateGoodDemand(fodder, 10, 10, 0.4, 0.2, fodder.value, 1)).toBeCloseTo(season(fodder.value) + 6);
    expect(demand.calculateGoodDemand(fodder, 10, 10, 0.4, 0.2, fodder.value * 2, 1)).toBeCloseTo(
      season(fodder.value * 2) + 3
    );
    fodder.demandCoverage = {};
    expect(demand.calculateGoodDemand(fodder, 10, 10, 0, 0, fodder.value * 2, 1)).toBeCloseTo(season(fodder.value * 2));
  });

  it("prices hay against what farms spend until the next cut, not one month or their whole need", () => {
    const market = getMarkets()[0];
    market.foodLedger!.ruralHouseholdWealth = 100;
    // 5% of the purse a month at price 1.
    expect(getFodderSeasonDemandLots(market, 1)).toBeCloseTo(Math.min(getLivestockFodderNeedLots(market), 5), 8);
    market.foodLedger!.fodderCutPeriod = livestockFeedPeriod();
    expect(getFodderSeasonDemandLots(market, 1)).toBeCloseTo(Math.min(getLivestockFodderNeedLots(market), 60), 8);
    expect(getFodderSeasonDemandLots(market, 2)).toBeCloseTo(Math.min(getLivestockFodderNeedLots(market), 30), 8);
  });

  it("uses each pasture kilogram once and transfers real cash for surplus hay", () => {
    const market = getMarkets()[0];
    const beforeMoney = market.marketTreasury!.balance + market.foodLedger!.ruralHouseholdWealth!;
    harvestLivestockForage();
    for (const row of Object.values(rows())) {
      expect(row.pastureGrownKg + (row.standingInKg ?? 0)).toBeCloseTo(
        row.grazingReservedKg + row.harvestedKg + row.unharvestedKg + (row.standingKg ?? 0),
        8
      );
      expect(row.harvestedKg).toBeCloseTo(row.harvestLossKg + row.hayKg + row.soldKg, 8);
      expect(row.hayKg).toBeCloseTo(7500, 8);
    }
    expect(market.goods[good("Fodder").i].stock * FODDER_DM_KG_PER_LOT).toBeCloseTo(
      rows()[0].soldKg + rows()[1].soldKg,
      8
    );
    expect(market.marketTreasury!.balance + market.foodLedger!.ruralHouseholdWealth!).toBeCloseTo(beforeMoney, 8);
    settleLivestockFeed();
    expect(rows()[0].coverage).toBe(1);
    const snapshot = JSON.stringify({ rows: rows(), market });
    harvestLivestockForage();
    settleLivestockFeed();
    expect(JSON.stringify({ rows: rows(), market })).toBe(snapshot);
  });

  it("buys spare grass only up to the herds' last year of Fodder purchases above the stock", () => {
    const market = getMarkets()[0];
    market.goods[good("Fodder").i].stock = 1;
    market.foodLedger!.fodderAnnualUseLots = 3;
    harvestLivestockForage();
    // 3 lots decay by a month to 2.75; with 1 lot held, at most 1.75 more is bought (the bill is
    // rounded down to whole cents).
    expect(market.goods[good("Fodder").i].stock).toBeLessThanOrEqual(2.75);
    expect(market.goods[good("Fodder").i].stock).toBeCloseTo(2.75, 1);
    expect((rows()[0].soldKg + rows()[1].soldKg) / FODDER_DM_KG_PER_LOT).toBeCloseTo(
      market.goods[good("Fodder").i].stock - 1,
      8
    );
  });

  it("buys spare hay for farms short of their winter reserve even with no Fodder sales last year", () => {
    const market = getMarkets()[0];
    market.foodLedger!.fodderAnnualUseLots = 0;
    // The second cell has no hands to cut its own hay.
    setHusbandryWorkers(Float32Array.from([100, 0]));
    harvestLivestockForage();
    const stock = market.goods[good("Fodder").i].stock;
    expect(stock).toBeGreaterThan(0);
    expect(stock * FODDER_DM_KG_PER_LOT).toBeCloseTo(rows()[0].soldKg, 8);
    expect(rows()[1].hayKg).toBe(0);
  });

  it("buys the new crop at the price it clears at in stock, not at the empty market's dear price", () => {
    const market = getMarkets()[0];
    const fodder = market.goods[good("Fodder").i];
    fodder.price = 3;
    market.foodLedger!.fodderAnnualUseLots = 0;
    setHusbandryWorkers(Float32Array.from([100, 0]));
    // Only a cash purchase has a price at the cut; on credit the farms get what the hay sells for.
    setMarketSettings({ hayPayment: "cash" });
    try {
      harvestLivestockForage();
    } finally {
      setMarketSettings({ hayPayment: "onCredit" });
    }
    const soldLots = rows()[0].soldKg / FODDER_DM_KG_PER_LOT;
    expect(soldLots).toBeGreaterThan(0);
    expect(fodder.price).toBeLessThan(3);
    expect(rows()[0].revenue / soldLots).toBeCloseTo(fodder.price * 0.8, 2);
  });

  it("takes the cut on credit and pays the farms what their hay fetches as it sells", () => {
    const market = getMarkets()[0];
    market.foodLedger!.fodderAnnualUseLots = 3;
    const balance = market.marketTreasury!.balance;
    harvestLivestockForage();
    const consigned = market.marketTreasury!.ruralHayConsignedLots!;
    expect(consigned).toBeGreaterThan(0);
    expect(market.marketTreasury!.balance).toBe(balance);
    expect(market.marketTreasury!.claims?.ruralHay ?? 0).toBe(0);
  });

  it("pays cash for the cut when set, as far as the market holds", () => {
    setMarketSettings({ hayPayment: "cash" });
    try {
      const market = getMarkets()[0];
      market.foodLedger!.fodderAnnualUseLots = 3;
      harvestLivestockForage();
      expect(rows()[0].revenue + rows()[1].revenue).toBeGreaterThan(0);
      expect(market.marketTreasury!.claims?.ruralHay ?? 0).toBe(0);
      expect(market.marketTreasury!.balance).toBeCloseTo(10_000 - rows()[0].revenue - rows()[1].revenue, 2);
    } finally {
      setMarketSettings({ hayPayment: "onCredit" });
    }
  });

  it("moves spare hay from farm to farm first when set, with no cash moving", () => {
    setMarketSettings({ hayTrade: "farmsFirst" });
    try {
      const market = getMarkets()[0];
      const beforeMoney = market.marketTreasury!.balance + market.foodLedger!.ruralHouseholdWealth!;
      setHusbandryWorkers(Float32Array.from([100, 0]));
      harvestLivestockForage();
      expect(rows()[1].hayKg).toBeGreaterThan(0);
      expect(rows()[1].purchasedKg).toBeCloseTo(rows()[1].hayKg, 8);
      expect(rows()[0].harvestedKg).toBeCloseTo(rows()[0].harvestLossKg + rows()[0].hayKg + rows()[0].soldKg, 8);
      expect(rows()[0].soldKg).toBeCloseTo(
        rows()[1].purchasedKg + market.goods[good("Fodder").i].stock * FODDER_DM_KG_PER_LOT,
        8
      );
      expect(market.marketTreasury!.balance + market.foodLedger!.ruralHouseholdWealth!).toBeCloseTo(beforeMoney, 8);
    } finally {
      setMarketSettings({ hayTrade: "marketShortfall" });
    }
  });

  it("caps haymaking by assigned shared herder labor, with no population bonus Fodder source", () => {
    setHusbandryWorkers(Float32Array.from([0, 0]));
    harvestLivestockForage();
    expect(rows()[0].harvestedKg).toBe(0);
    expect(rows()[0].unharvestedKg).toBeGreaterThan(0);
    expect(getMarkets()[0].goods[good("Fodder").i].stock).toBe(0);
    setGoodCellColumn(Uint16Array.from([good("Fodder").i, 0]));
    const output = getRuralProductionContributions(
      0,
      { 1: [{ goodId: good("Fodder").i, production: 1000 }] },
      { preview: true }
    );
    expect(output.some(row => row.goodId === good("Fodder").i)).toBe(false);
  });

  it("carries actual summer hay into winter with one storage loss and no invented opening reserve", () => {
    climate.temperatures = [0, 0, 0, 4, 12, 20, 24, 24, 16, 8, 4, 0];
    // The main cut falls in June, the month before peak growth.
    simulationContext.currentMonth = 6;
    harvestLivestockForage();
    settleLivestockFeed();
    const before = rows()[0].hayKg;
    expect(before).toBeGreaterThan(0);
    simulationContext.currentMonth = 7;
    // A fresh array: pasture growth is cached by the temperature array (b5ca9fbf6).
    climate.temperatures = climate.temperatures.map((t, m) => (m === 6 ? 0 : t));
    getMarkets()[0].foodLedger!.ruralHouseholdWealth = 0;
    getMarkets()[0].goods[good("Fodder").i].stock = 0;
    harvestLivestockForage();
    settleLivestockFeed();
    expect(rows()[0].pastureGrownKg).toBe(0);
    expect(rows()[0].hayKg).toBeCloseTo(before * 0.99 - 2500, 8);
    expect(rows()[0].coverage).toBe(1);
    expect(rows()[0].storageLossKg).toBeCloseTo(before * 0.01, 8);
  });

  it("retains enough real harvest for a six-month winter and feeds it without purchases", () => {
    climate.temperatures = [...Array(6).fill(22), ...Array(6).fill(0)];
    simulationContext.currentMonth = 6;
    harvestLivestockForage();
    settleLivestockFeed();
    expect(rows()[0].hayKg).toBeGreaterThan(15000);
    const market = getMarkets()[0];
    market.foodLedger!.ruralHouseholdWealth = 0;
    market.goods[good("Fodder").i].stock = 0;
    for (let month = 7; month <= 12; month++) {
      simulationContext.currentMonth = month;
      harvestLivestockForage();
      settleLivestockFeed();
      expect(rows()[0].unmetKg).toBeLessThan(1e-8);
      expect(rows()[0].purchasedKg).toBe(0);
      expect(rows()[0].pastureGrownKg).toBe(0);
    }
    expect(rows()[0].hayKg).toBeCloseTo(0, 7);
  });

  it("shares scarce purchases across cells, pays from rural cash and gates milk/wool after actual shortage", () => {
    climate.temperatures = Array(12).fill(0);
    setMarketSettings({ feedCrisisBudget: "off", leanMilkLoss: 0 });
    const market = getMarkets()[0];
    market.goods[good("Fodder").i].stock = 10;
    market.foodLedger!.ruralHouseholdWealth = 1;
    const milk = getMilkOutput(0);
    const wool = getWoolOutput(0);
    harvestLivestockForage();
    settleLivestockFeed();
    expect(rows()[0].hayConsumedKg).toBeCloseTo(4.25, 8);
    expect(rows()[1].hayConsumedKg).toBeCloseTo(4.25, 8);
    expect(market.foodLedger!.ruralHouseholdWealth).toBe(0.95);
    expect(market.marketTreasury!.balance).toBe(10000.05);
    expect(getMilkOutput(0)).toBeCloseTo(milk * rows()[0].coverage, 10);
    expect(getWoolOutput(0)).toBeCloseTo(wool * rows()[0].coverage, 10);
    expect(rows()[0].unmetKg).toBeGreaterThan(0);
    const feed = flows.filter(flow => flow.category === "livestockFeed");
    expect(feed.reduce((sum, row) => sum + row.units, 0)).toBeCloseTo(0.05, 8);
    simulationContext.currentMonth++;
    expect(getLivestockFeedCoverage(0)).toBe(rows()[0].coverage);
    simulationContext.currentMonth++;
    expect(getLivestockFeedCoverage(0)).toBe(1);
  });

  it("feeds stock about to be sold beyond the month's purse, up to the crisis share of farm cash", () => {
    climate.temperatures = Array(12).fill(0);
    const market = getMarkets()[0];
    market.goods[good("Fodder").i].stock = 10;
    market.foodLedger!.ruralHouseholdWealth = 1;
    harvestLivestockForage();
    settleLivestockFeed();
    // 0.05 from the month's purse, then 15% of the 0.95 left.
    expect(market.foodLedger!.ruralHouseholdWealth).toBeCloseTo(0.81, 8);
    expect(rows()[0].hayConsumedKg + rows()[1].hayConsumedKg).toBeGreaterThan(8.5);
  });

  it("feeds the farms' own grain above a year's food to stock short of hay, and none when grain feed is off", () => {
    climate.temperatures = Array(12).fill(0);
    setMarketSettings({ feedCrisisBudget: "off" });
    // A year's food for 100 people, and 10 more units spare.
    const year = 100 * getRuralNeedLots(getGrainRation());
    setRuralHouseholdFoodStock(Float32Array.from([year + 10, 0]));
    harvestLivestockForage();
    settleLivestockFeed();
    const fed = (year + 10 - getRuralHouseholdFoodStock()[0]) * WAIN_KG * 0.87 * GRAIN_FEED_HAY_EQUIVALENT;
    expect(getRuralHouseholdFoodStock()[0]).toBeGreaterThanOrEqual(year - 1e-4);
    expect(fed).toBeGreaterThan(0);
    expect(rows()[0].ownGrainFeedKg).toBeCloseTo(fed, 2);
    expect(rows()[1].grainFeedKg ?? 0).toBe(0);

    setMarketSettings({ grainFeed: "off" });
    setRuralHouseholdFoodStock(Float32Array.from([year + 10, 0]));
    settleLivestockFeed();
    expect(getRuralHouseholdFoodStock()[0]).toBe(Math.fround(year + 10));
  });

  it("prices unfed feed by the carcass it takes off and the milk and wool it withholds", () => {
    const market = getMarkets()[0];
    const base = getUnfedValuePerKg(market, 0, 100);
    setMarketSettings({ leanMaxCarcassLoss: 0, leanMilkLoss: 0 });
    const withheld = getUnfedValuePerKg(market, 0, 100);
    expect(base).toBeGreaterThan(withheld);
    // This month's milk and wool spread over half the need doubles their part.
    expect(getUnfedValuePerKg(market, 0, 50)).toBeCloseTo(2 * withheld, 10);
    expect(getUnfedValuePerKg(market, 0, 0)).toBe(0);
  });

  it("lets army and farms draw only the remaining portion of the same stock", () => {
    climate.temperatures = Array(12).fill(0);
    worldContext.options.military = [{ name: "cavalry", type: "mounted" }] as never;
    worldContext.pack.states[1].military = [{ i: 1, u: { cavalry: 20 } }] as never;
    // The State buys the army's hay (docs/plan/market-stock-draw-payments.md §3.4).
    worldContext.pack.states[1].treasury = 1e6;
    const market = getMarkets()[0];
    market.goods[good("Fodder").i].stock = 1;
    harvestLivestockForage();
    MilitaryResources.generate();
    MilitaryResources.settleMonthly();
    const army = getMilitaryResourceLedgers()[0].lastConsumed.fodder ?? 0;
    expect(army).toBeGreaterThan(0);
    settleLivestockFeed();
    const farms = (rows()[0].purchasedKg + rows()[1].purchasedKg) / FODDER_DM_KG_PER_LOT;
    expect(army + farms + market.goods[good("Fodder").i].stock).toBeCloseTo(1, 8);
    expect(farms).toBeLessThanOrEqual(1 - army + 1e-8);
  });

  it("tracks a rolling 12-month annual feed budget without counting carried local hay as new forage", () => {
    const market = getMarkets()[0];
    market.marketTreasury!.balance = 0;
    market.foodLedger!.ruralHouseholdWealth = 0;
    let grown = 0;
    let pasture = 0;
    let harvested = 0;
    let loss = 0;
    let storageLoss = 0;
    let hayConsumed = 0;
    for (let month = 1; month <= 12; month++) {
      simulationContext.currentMonth = month;
      harvestLivestockForage();
      settleLivestockFeed();
      const row = rows()[0];
      grown += row.pastureGrownKg;
      pasture += row.pastureConsumedKg;
      harvested += row.harvestedKg;
      loss += row.harvestLossKg;
      storageLoss += row.storageLossKg;
      hayConsumed += row.hayConsumedKg;
    }
    expect(grown).toBeCloseTo(
      PASTURE_ANNUAL_DM_KG_PER_HECTARE * (100 + (33 * FALLOW_GRAZING_DM_KG_PER_HA) / PASTURE_ANNUAL_DM_KG_PER_HECTARE),
      8
    );
    expect(rows()[0].hayKg + hayConsumed + storageLoss + loss).toBeCloseTo(harvested, 7);
    expect(pasture + harvested).toBeLessThanOrEqual(grown + 1e-8);
    expect(rows()[0].samples).toHaveLength(12);
    const capacity = getGrazedCarryingCapacity(0, good("Sheep"));
    expect(capacity).toBeLessThan(300);
    rows()[0].hayKg += 100_000;
    expect(getGrazedCarryingCapacity(0, good("Sheep"))).toBe(capacity);
    expect(getAnnualLivestockFeedFactor(0, 100, [{ goodName: "Sheep", capacityHeads: 300 }])).toBeLessThan(1);
    simulationContext.currentYear++;
    simulationContext.currentMonth = 1;
    harvestLivestockForage();
    settleLivestockFeed();
    expect(rows()[0].samples).toHaveLength(12);
  });

  it("caps the next winter's herd at the share of animals actually fed over the last year", () => {
    const sheep = good("Sheep");
    setHusbandryRequiredWorkers(Float32Array.from([1, 1]));
    setHusbandryWorkers(Float32Array.from([1, 1]));
    const unlimited = getGrazedCarryingCapacity(0, sheep);
    expect(getRecentlyFedHerdShare(0)).toBeNull();
    const period = livestockFeedPeriod();
    rows()[0] = {
      ...(rows()[0] ?? {}),
      samples: Array.from({ length: 12 }, (_, i) => ({
        period: period - i,
        requiredKg: 100,
        fedKg: 50,
        purchasedKg: 0,
        soldKg: 0,
        harvestLossKg: 0
      }))
    } as never;
    expect(getRecentlyFedHerdShare(0)).toBeCloseTo(0.5);
    // Sixty sheep were kept and half of them fed: thirty can be wintered, or half the land's share.
    expect(getGrazedCarryingCapacity(0, sheep)).toBeCloseTo(Math.max(unlimited * 0.5, Math.min(unlimited, 30)), 6);
  });

  it("draws fodder grains (Oats and Peas) proportionally to tradeable granary stock", () => {
    climate.temperatures = Array(12).fill(0);
    setMarketSettings({ grainFeed: "fodderGrains", feedCrisisBudget: "off" });
    const oats = { i: 51, name: "Oats", tags: ["food", "crop", "stapleCrop", "cereal"], value: 1, unit: "wain" };
    const peas = { i: 52, name: "Peas", tags: ["food", "crop", "stapleCrop", "legume"], value: 1, unit: "wain" };
    setGoods([...getGoods(), oats as never, peas as never]);
    Goods.sync();
    const market = getMarkets()[0];
    market.foodLedger = {
      foodStockAge0: 20,
      foodStockAge1: 0,
      foodStockAge2: 0,
      foodStockAge3: 0,
      storageOverflow: 0,
      exportable: 20,
      ruralHouseholdWealth: 10_000,
      stapleCropInventories: {
        [oats.i]: { age0: 10, age1: 0, age2: 0, age3: 0, overflow: 0 },
        [peas.i]: { age0: 10, age1: 0, age2: 0, age3: 0, overflow: 0 }
      }
    } as never;
    setRuralHouseholdFoodStock(new Float32Array([0, 0]));
    harvestLivestockForage();
    // Ensure no market hay so shortfall goes straight to fodder grains.
    for (const row of Object.values(market.goods)) row.stock = 0;
    market.goods[oats.i] = { stock: 10, price: 1 };
    market.goods[peas.i] = { stock: 10, price: 1 };
    settleLivestockFeed();

    const oatsLeft = market.foodLedger!.stapleCropInventories![oats.i].age0;
    const peasLeft = market.foodLedger!.stapleCropInventories![peas.i].age0;
    expect(oatsLeft).toBeLessThan(10);
    expect(peasLeft).toBeLessThan(10);
    expect(Math.abs(oatsLeft - peasLeft)).toBeLessThan(0.05);
  });
});
