import { beforeEach, describe, expect, it, vi } from "vitest";
import { recordCumulativeCellFoodProcessing } from "@/extensions/economy/economyContext";
import type { Market } from "./marketTypes";

let simulationMonth = 1;
const market: Market = {
  i: 1,
  centerBurgId: 1,
  color: "#fff",
  goods: {
    1: { stock: 3, price: 1 },
    2: { stock: 2, price: 1 },
    3: { stock: 1, price: 1 },
    4: { stock: 1, price: 1 },
    5: { stock: 1, price: 1 },
    6: { stock: 4, price: 1 },
    7: { stock: 0, price: 1 }
  }
};
const urbanWaterSystems: unknown[] = [];

vi.mock("@/extensions/economy/economyContext", () => ({
  getMarkets: () => [market],
  getEconomicMonth: () => simulationMonth,
  getSimulationMonth: () => simulationMonth,
  getSimulationYear: () => 1300,
  getUrbanWaterSystems: () => urbanWaterSystems,
  getGoods: () => [
    { i: 1, name: "Milk", tags: ["food", "freshFood"] },
    { i: 2, name: "Cheese", tags: ["food"] },
    { i: 3, name: "Grapes", tags: ["food", "freshFood"] },
    { i: 4, name: "Raisins", tags: ["food"] },
    { i: 5, name: "Wine", tags: ["food"], recipes: [{ 3: 1.3, 15: 0.08 }] },
    { i: 6, name: "Game", tags: ["food", "freshFood"] },
    {
      i: 7,
      name: "Beer",
      tags: ["food", "beverage"],
      recipes: [
        { 16: 1, 15: 0.4 },
        { 17: 1, 15: 0.4 }
      ]
    },
    { i: 8, name: "Apples", tags: ["food", "freshFood"] },
    { i: 9, name: "Pears", tags: ["food", "freshFood"] },
    { i: 10, name: "Cider", tags: ["food", "beverage"] },
    { i: 11, name: "Perry", tags: ["food", "beverage"] },
    { i: 12, name: "Fish", tags: ["food", "freshFood"] },
    { i: 13, name: "Shellfish", tags: ["food", "freshFood"] },
    { i: 14, name: "Iron", tags: ["metal"] },
    { i: 15, name: "Barrels", tags: ["storage"] },
    { i: 18, name: "Soap", tags: ["luxury"] },
    { i: 19, name: "Castile Soap", tags: ["luxury"] },
    { i: 20, name: "Ceramics", tags: ["storage"] }
  ],
  recordCumulativeCellFoodProcessing: vi.fn(),
  getWorldContext: () => ({
    populationRate: 1_000,
    urbanization: 1,
    options: { historicalPeriod: "preIndustrialEra" },
    pack: { burgs: [{ i: 1, market: 1, population: 1 }] }
  })
}));
// The yearly goods balance needs a full economy context; these tests check the market's own ledger.
vi.mock("./goodsAnnualBalance", () => ({ granaryStock: () => 0, recordAnnualGoodFlow: vi.fn() }));
const ruralPopulation = vi.hoisted(() => ({ people: 0 }));
vi.mock("./marketPopulation", () => ({
  getMarketRuralPopulation: () => ruralPopulation.people,
  // Wooded land: the towns drink the full town ale.
  getMarketWoodlandShares: () => ({ get: () => 0.7 })
}));
// What households may spend on these goods: unlimited unless a test sets it (docs/plan/market-goods-settlement.md §2.1).
const purses = vi.hoisted(() => ({
  town: Infinity,
  rural: Infinity,
  paidByTown: 0,
  paidByRural: 0,
  meanIncome: 0,
  townMeanIncome: 0
}));
const settings = vi.hoisted(() => ({
  householdGoodsPayment: "countryside" as "countryside" | "pay",
  ruralGoodsCreditMonths: 2,
  townGoodsCreditMonths: 2,
  wineBuyerShare: 0.15,
  wineBuyerLiters: 30
}));
vi.mock("@/simulation/marketSettings", async importOriginal => ({
  ...(await importOriginal<typeof import("@/simulation/marketSettings")>()),
  getMarketSettings: () => settings
}));
vi.mock("./burgMarketLedgers", () => ({
  closeTownIncomeMonth: () => undefined,
  getMeanTownMonthlyIncome: () => purses.townMeanIncome,
  debitHouseholdWealth: (_burgId: number, amount: number) => {
    const paid = Math.min(purses.town, amount);
    purses.town -= paid;
    purses.paidByTown += paid;
    return paid;
  }
}));
vi.mock("./householdWealth", () => ({
  closeRuralIncomeMonth: () => undefined,
  getMeanRuralMonthlyIncome: () => purses.meanIncome,
  openRuralTownBudget: () => purses.rural,
  recordRuralTownGoodsPaid: () => undefined,
  getUrbanHouseholdSpendable: () => purses.town
}));
vi.mock("./ruralHouseholdWealth", () => ({
  debitRuralHouseholdWealth: (_market: unknown, amount: number) => {
    const paid = Math.min(purses.rural, amount);
    purses.rural -= paid;
    purses.paidByRural += paid;
    return paid;
  }
}));

import {
  CHEESE_RESERVE_MONTHS,
  ensureContainerCirculation,
  getAleDemandSnapshot,
  getFoodProcessingProductionHeadroom,
  getMonthlyHouseholdContainerDemand,
  getMonthlyHouseholdDemand,
  getMonthlyHouseholdMarketDemand,
  getPricedSupply,
  getWineCountryShare,
  recordBeerCaskFilling,
  recordCellFoodHarvest,
  recordCellFoodHouseholdConsumption,
  recordFoodDeliveredExport,
  recordFoodMarketIntake,
  recordFoodProcessingConsumption,
  recordOrchardCaskFilling,
  recordWineCaskFilling,
  refreshAleHouseholdDemand,
  settleFoodProcessingHouseholds
} from "./foodProcessingLedger";

describe("foodProcessingLedger", () => {
  beforeEach(() => {
    vi.mocked(recordCumulativeCellFoodProcessing).mockClear();
    market.goods[1].stock = 3;
    market.goods[2].stock = 2;
    market.goods[3].stock = 1;
    market.goods[4].stock = 1;
    market.goods[5].stock = 1;
    market.goods[6].stock = 4;
    market.goods[7].stock = 0;
    for (const id of [8, 9, 10, 11, 18, 19]) market.goods[id] = { stock: 0, price: 1 };
    market.foodProcessingLedger = undefined;
    market.returnableContainerLedger = undefined;
    market.marketTreasury = undefined;
    urbanWaterSystems.length = 0;
    Object.assign(purses, {
      town: Infinity,
      rural: Infinity,
      paidByTown: 0,
      paidByRural: 0,
      meanIncome: 0,
      townMeanIncome: 0
    });
    ruralPopulation.people = 0;
    settings.householdGoodsPayment = "countryside";
  });

  it("asks wine of the richer townsfolk only, and of every townsman in the wine country", () => {
    market.foodProcessingLedger = undefined;
    // 1,000 townsfolk; the countryside asks the market for none.
    ruralPopulation.people = 9_000;
    expect(getMonthlyHouseholdDemand(market, "Wine")).toBeCloseTo((1_000 * 0.65 * 0.15 * 30) / 12 / 200, 6);
    expect(getMonthlyHouseholdDemand(market, "Grapes")).toBe(0);
    recordCellFoodHarvest(market, "Grapes", 5);
    const country = (1_000 * 0.65 * 8) / 12 / 200;
    expect(getMonthlyHouseholdDemand(market, "Wine")).toBeCloseTo(country, 6);
    // 2 kg a head over the 45 days of the vintage.
    expect(getMonthlyHouseholdDemand(market, "Grapes")).toBeCloseTo((1_000 * 2) / (45 / (365 / 12)) / 1_000, 6);
    // Only the wine the towns paid for takes the place of their ale: a month of the year's twelve.
    expect(getWineCountryShare(market)).toBe(0);
    market.goods[5].stock = 10;
    settleFoodProcessingHouseholds();
    expect(getWineCountryShare(market)).toBeCloseTo(1 / 12, 4);
    expect(getMonthlyHouseholdDemand(market, "Grapes")).toBe(0);
  });

  it("leaves the wine the towns cannot pay for in stock, and prices and presses by what they pay for", () => {
    recordCellFoodHarvest(market, "Grapes", 5);
    const wanted = getMonthlyHouseholdDemand(market, "Wine");
    market.goods[5].stock = 10;
    purses.town = 0;
    settleFoodProcessingHouseholds();
    expect(market.goods[5].stock).toBe(10);
    expect(getMonthlyHouseholdMarketDemand(market, "Wine")).toBe(0);
    market.goods[5].stock = 0;
    expect(getFoodProcessingProductionHeadroom(market, "Wine", 0)).toBe(0);
    // A year of what is used, once more than the towns pay for is (the lords, the vinegar makers, other markets).
    market.clothUse = { 5: { month: 0, past: [wanted, wanted * 3] } };
    expect(getFoodProcessingProductionHeadroom(market, "Wine", 0)).toBeCloseTo(wanted * 2 * 12, 6);
    market.clothUse = undefined;
    market.payableShares = undefined;
  });

  it("puts the towns' raisins from Christmas to Lent, and spoils stock beyond a year of them", () => {
    // 1,000 townsfolk at 0.5 kg a year in 250 kg lots: 1/6 lot a month on the year's mean.
    const mean = (1_000 * 0.5) / 12 / 250;
    simulationMonth = 7;
    expect(getMonthlyHouseholdDemand(market, "Raisins")).toBeCloseTo(mean * 0.5, 6);
    simulationMonth = 1;
    expect(getMonthlyHouseholdDemand(market, "Raisins")).toBeCloseTo(mean * 1.5, 6);
    market.goods[4].stock = 5;
    settleFoodProcessingHouseholds();
    // A year of the mean is kept; the rest is old fruit past the next vintage.
    expect(market.goods[4].stock).toBeCloseTo(mean * 12, 6);
    expect(market.foodProcessingLedger?.Raisins?.spoilage).toBeCloseTo(5 - mean * 1.5 - mean * 12, 6);
    market.goods[4].stock = 1;
    settleFoodProcessingHouseholds();
    // Under the cap, a month's storage loss only.
    expect(market.goods[4].stock).toBeLessThan(1 - mean * 1.5);
    expect(market.goods[4].stock).toBeGreaterThan((1 - mean * 1.5) * 0.95);
  });

  it("makes up the white soap the market lacks with soft soap (docs/plan/town-soap.md §3.2)", () => {
    // 1,000 people of a small town, 2 kg a head in the 1790s: 30% white, 70% soft, in 120 kg barrels a month.
    const white = getMonthlyHouseholdDemand(market, "Castile Soap");
    const soft = getMonthlyHouseholdDemand(market, "Soap");
    expect(white).toBeCloseTo((1_000 * 2 * 0.3) / 12 / 120, 6);
    expect(soft).toBeCloseTo((1_000 * 2 * 0.7) / 12 / 120, 6);
    market.goods[19].stock = 0.1;
    market.goods[18].stock = 10;
    settleFoodProcessingHouseholds();
    expect(market.goods[19].stock).toBeCloseTo(0, 6);
    expect(market.goods[18].stock).toBeCloseTo(10 - soft - (white - 0.1), 6);
  });

  it("takes consigned goods out of the consignment unpaid when households take them for free", () => {
    // The town households have no cash and no credit: they take their part without paying.
    purses.town = 0;
    for (const id of [1, 3, 4, 5, 6]) market.goods[id].stock = 0;
    market.goods[2] = { stock: 10, price: 2 };
    market.marketTreasury = { balance: 0, craftConsigned: { 2: { 1: [4, 8] } } };
    const demand = getMonthlyHouseholdDemand(market, "Cheese");
    settleFoodProcessingHouseholds();
    const [units, worth] = market.marketTreasury.craftConsigned![2][1];
    expect(units).toBeCloseTo(4 - demand, 6);
    expect(worth).toBeCloseTo(8 * (1 - demand / 4), 2);
    expect(purses.paidByTown).toBe(0);
  });

  it("has households pay the market for what they take, and take only what they can pay for", () => {
    settings.householdGoodsPayment = "pay";
    ruralPopulation.people = 1_000;
    for (const id of [1, 3, 4, 5, 6]) market.goods[id].stock = 0;
    market.goods[2] = { stock: 100, price: 2 };
    const demand = getMonthlyHouseholdDemand(market, "Cheese");
    settleFoodProcessingHouseholds();
    // Town and farms share the bill by their people: 1,000 each.
    expect(purses.paidByTown).toBeCloseTo(demand, 1);
    expect(purses.paidByRural).toBeCloseTo(demand, 1);
    expect(market.foodProcessingLedger!.Cheese!.householdConsumption).toBeCloseTo(demand, 2);
    expect(market.marketTreasury!.balance).toBeCloseTo(demand * 2, 1);

    market.foodProcessingLedger = undefined;
    market.marketTreasury = undefined;
    Object.assign(purses, { town: 0, rural: 1, paidByTown: 0, paidByRural: 0 });
    market.goods[2] = { stock: 100, price: 2 };
    settleFoodProcessingHouseholds();
    const cheese = market.foodProcessingLedger!.Cheese!;
    expect(cheese.householdConsumption).toBeCloseTo(0.5, 2);
    expect(cheese.unmetDemand).toBeCloseTo(demand - 0.5, 2);
    expect(market.goods[2].stock).toBeCloseTo(99.5, 2);
    ruralPopulation.people = 0;
  });

  // labor-per-good.md §10.29: the farm families paid nothing for the cheese the market had bought from the farms.
  it("has the farm families and the town households each pay for their part of the take", () => {
    ruralPopulation.people = 1_000;
    for (const id of [1, 3, 4, 5, 6]) market.goods[id].stock = 0;
    market.goods[2] = { stock: 100, price: 2 };
    const demand = getMonthlyHouseholdDemand(market, "Cheese");
    settleFoodProcessingHouseholds();
    // Town and countryside, 1,000 people each, ask for half the cheese each, and each pays for theirs.
    expect(purses.paidByTown).toBeCloseTo(demand, 1);
    expect(purses.paidByRural).toBeCloseTo(demand, 1);
    expect(market.foodProcessingLedger!.Cheese!.householdConsumption).toBeCloseTo(demand, 2);
    expect(market.marketTreasury!.balance).toBeCloseTo(demand * 2, 1);

    // With no money left for town goods, the farm families go without; the towns still take theirs.
    market.foodProcessingLedger = undefined;
    market.marketTreasury = undefined;
    Object.assign(purses, { town: 0, rural: 0, paidByTown: 0, paidByRural: 0 });
    market.goods[2] = { stock: 100, price: 2 };
    settleFoodProcessingHouseholds();
    const cheese = market.foodProcessingLedger!.Cheese!;
    expect(cheese.householdConsumption).toBeCloseTo(demand / 2, 2);
    expect(cheese.unmetDemand).toBeCloseTo(demand / 2, 2);
    ruralPopulation.people = 0;
  });

  // labor-per-good.md §10.32: what their cash does not cover the farm families take on account, and repay it first.
  it("lets the farm families take on account up to their months of income, and repay it first the next month", () => {
    ruralPopulation.people = 1_000;
    for (const id of [1, 3, 4, 5, 6]) market.goods[id].stock = 0;
    market.goods[2] = { stock: 100, price: 2 };
    const demand = getMonthlyHouseholdDemand(market, "Cheese");
    // No cash for town goods; a mean income of 1 a month, two months of credit: 2 owed at most, 1 cheese.
    Object.assign(purses, { town: 0, rural: 0, meanIncome: 1 });
    settleFoodProcessingHouseholds();
    expect(market.marketTreasury!.claims?.ruralGoodsReceivable).toBeCloseTo(2, 2);
    expect(market.foodProcessingLedger!.Cheese!.householdConsumption).toBeCloseTo(demand / 2 + 1, 2);

    // The next month they repay from their budget before they buy.
    market.foodProcessingLedger = undefined;
    Object.assign(purses, { rural: 1.5, paidByRural: 0, meanIncome: 0 });
    market.goods[2] = { stock: 100, price: 2 };
    settleFoodProcessingHouseholds();
    expect(market.marketTreasury!.claims?.ruralGoodsReceivable).toBeCloseTo(0.5, 2);
    expect(purses.paidByRural).toBeCloseTo(1.5, 2);
    ruralPopulation.people = 0;
  });

  // labor-per-good.md §10.33: the town households take on account what their cash does not cover, then the rest free.
  it("lets the town households take on account up to their months of income, and the rest without paying", () => {
    for (const id of [1, 3, 4, 5, 6]) market.goods[id].stock = 0;
    market.goods[2] = { stock: 100, price: 2 };
    const demand = getMonthlyHouseholdDemand(market, "Cheese");
    // No cash above the buffer; a mean income of 1 a month, two months of credit: 2 owed at most, 1 cheese.
    Object.assign(purses, { town: 0, townMeanIncome: 1 });
    settleFoodProcessingHouseholds();
    expect(Object.values(market.marketTreasury!.claims?.townGoods ?? {}).reduce((a, b) => a + b, 0)).toBeCloseTo(2, 2);
    expect(market.foodProcessingLedger!.Cheese!.householdConsumption).toBeCloseTo(demand, 2);
    expect(purses.paidByTown).toBe(0);
  });

  it.each([
    ["Fish", 12],
    ["Game", 6],
    ["Shellfish", 13]
  ] as const)("records %s preservation inputs without changing stock, demand or cash", (name, goodId) => {
    const before = JSON.stringify(market);
    recordFoodProcessingConsumption(market, name, 0.125);
    expect(recordCumulativeCellFoodProcessing).toHaveBeenCalledExactlyOnceWith(goodId, 0.125);
    expect(JSON.stringify(market)).toBe(before);
  });

  it("records tracked Milk once and excludes non-food inputs and unknown goods", () => {
    recordFoodProcessingConsumption(market, "Milk", 2);
    expect(market.foodProcessingLedger!.Milk!.processingConsumption).toBe(2);
    expect(recordCumulativeCellFoodProcessing).toHaveBeenCalledExactlyOnceWith(1, 2);
    recordFoodProcessingConsumption(market, "Iron", 3);
    recordFoodProcessingConsumption(market, "Unknown", 3);
    for (const units of [0, -1, NaN, Infinity]) recordFoodProcessingConsumption(market, "Fish", units);
    expect(recordCumulativeCellFoodProcessing).toHaveBeenCalledTimes(1);
  });

  it("holds seasonal orchard drinks to annual demand and returns only the casks actually consumed", () => {
    expect(getFoodProcessingProductionHeadroom(market, "Cider", 0)).toBeCloseTo(3.9);
    expect(getFoodProcessingProductionHeadroom(market, "Perry", 0)).toBeCloseTo(1.95);
    market.goods[10].stock = 3.9;
    market.goods[11].stock = 1.95;
    recordOrchardCaskFilling(market, "Cider", 3.9, 1.56);
    recordOrchardCaskFilling(market, "Perry", 1.95, 0.78);
    expect(getFoodProcessingProductionHeadroom(market, "Cider", 0)).toBeCloseTo(0);
    expect(getFoodProcessingProductionHeadroom(market, "Perry", 0.1)).toBe(0);
    settleFoodProcessingHouseholds();
    expect(market.foodProcessingLedger?.Cider?.householdConsumption).toBeCloseTo(3.9 / 12);
    expect(market.foodProcessingLedger?.Perry?.householdConsumption).toBeCloseTo(1.95 / 12);
    expect(market.returnableContainerLedger?.orchardCasks?.Cider?.returns).toBeCloseTo(3.9 / 12);
    expect(market.returnableContainerLedger?.orchardCasks?.Cider?.inService).toBeCloseTo((3.9 * 11) / 12);
    expect(market.returnableContainerLedger?.orchardCasks?.Perry?.replacement).toBeCloseTo(0.78);
  });

  it("counts local orchard fruit processing and avoids buying the same fresh ration twice", () => {
    market.goods[8].stock = 1;
    recordCellFoodHouseholdConsumption(market, "Apples", 0.5);
    recordFoodProcessingConsumption(market, "Apples", 1.5);
    settleFoodProcessingHouseholds();
    expect(market.foodProcessingLedger?.Apples?.processingConsumption).toBe(1.5);
    expect(market.foodProcessingLedger?.Apples?.householdConsumption).toBe(0.5);
    expect(market.goods[8].stock).toBe(0);
  });

  it("keeps market intake distinct from processing, household use, and fresh spoilage", () => {
    recordFoodMarketIntake(market, "Milk", 4);
    recordFoodProcessingConsumption(market, "Milk", 1);
    settleFoodProcessingHouseholds();
    const milk = market.foodProcessingLedger!.Milk!;
    expect(milk.marketIntake).toBe(4);
    expect(milk.processingConsumption).toBe(1);
    expect(milk.householdConsumption).toBeGreaterThan(0);
    expect(milk.spoilage).toBeGreaterThan(0);
    expect(market.goods[1].stock).toBe(0);
  });

  it("records physically delivered imports separately from local market intake", () => {
    recordFoodDeliveredExport(market, "Cheese", 0.75);

    expect(market.foodProcessingLedger!.Cheese).toMatchObject({ marketIntake: 0.75, deliveredExport: 0.75 });
  });

  it("asks the market only for the cheese the producing cells did not eat, as the households then buy it", () => {
    const need = getMonthlyHouseholdDemand(market, "Cheese");
    recordCellFoodHouseholdConsumption(market, "Cheese", need * 0.4);
    expect(getMonthlyHouseholdMarketDemand(market, "Cheese")).toBeCloseTo(need * 0.6, 9);
    market.goods[2].stock = need * 10;
    const before = market.goods[2].stock;
    settleFoodProcessingHouseholds();
    expect(before - market.goods[2].stock).toBeCloseTo(need * 0.6, 6);
    recordCellFoodHouseholdConsumption(market, "Cheese", need * 2);
    expect(getMonthlyHouseholdMarketDemand(market, "Cheese")).toBe(0);
  });

  it("applies source-cell consumption only to the current household settlement", () => {
    recordCellFoodHouseholdConsumption(market, "Milk", 1);
    settleFoodProcessingHouseholds();

    expect(market.foodProcessingLedger!.Milk!.localHouseholdConsumptionThisCycle).toBe(0);
    const consumedAfterFirstCycle = market.foodProcessingLedger!.Milk!.householdConsumption;

    market.goods[1].stock = 3;
    settleFoodProcessingHouseholds();

    expect(market.foodProcessingLedger!.Milk!.householdConsumption).toBeGreaterThan(consumedAfterFirstCycle);
  });

  it("spoils unprocessed fresh meat that is not covered by the specialised dairy/grape ledger", () => {
    settleFoodProcessingHouseholds();

    expect(market.goods[6].stock).toBe(0);
  });

  it("limits non-dairy preserved-food output to three months of household demand", () => {
    recordFoodMarketIntake(market, "Grapes", 1);

    const headroom = getFoodProcessingProductionHeadroom(market, "Wine", 0);
    expect(headroom).toBeGreaterThan(0);

    market.goods[5].stock += headroom;
    expect(getFoodProcessingProductionHeadroom(market, "Wine", 0)).toBe(0);
  });

  it("raises and settles bounded daily ale demand when urban drinking water is unsafe", () => {
    refreshAleHouseholdDemand();
    const safeDemand = getAleDemandSnapshot(market);

    urbanWaterSystems.push({ burgId: 1, waterContamination: 1, drinkingWaterSecurity: 0 });
    refreshAleHouseholdDemand();
    const unsafeDemand = getAleDemandSnapshot(market);

    expect(unsafeDemand.baselineDemand).toBeCloseTo(safeDemand.baselineDemand);
    expect(unsafeDemand.monthlyDemand).toBeCloseTo(safeDemand.baselineDemand * 1.5);
    expect(unsafeDemand.waterSafetyDemand).toBeCloseTo(safeDemand.baselineDemand * 0.5);
    expect(unsafeDemand.drinkingWaterRisk).toBe(1);

    market.goods[7].stock = unsafeDemand.monthlyDemand;
    recordBeerCaskFilling(market, unsafeDemand.monthlyDemand, unsafeDemand.monthlyDemand * 0.08);
    settleFoodProcessingHouseholds();

    const beer = market.foodProcessingLedger!.Beer!;
    expect(beer.householdConsumption).toBeCloseTo(unsafeDemand.monthlyDemand);
    expect(beer.unmetDemand).toBe(0);
    expect(beer.waterSafetyDemand).toBeCloseTo(unsafeDemand.waterSafetyDemand);
    expect(market.returnableContainerLedger!.beerCasksInService).toBe(0);
    expect(market.returnableContainerLedger!.cumulativeBeerCaskReturns).toBeCloseTo(unsafeDemand.monthlyDemand);
  });

  it("wears out casks for every household drink, ale's water-safety share included", () => {
    urbanWaterSystems.push({ burgId: 1, waterContamination: 1, drinkingWaterSecurity: 0 });
    refreshAleHouseholdDemand();
    const ale = getAleDemandSnapshot(market);
    expect(ale.waterSafetyDemand).toBeGreaterThan(0);

    expect(getMonthlyHouseholdContainerDemand(market, { i: 15 })).toBeCloseTo(
      ale.monthlyDemand * 0.4 + getMonthlyHouseholdDemand(market, "Wine") * 0.08
    );
  });

  it("counts new casks in the market's stock against the coopers' shortfall of empties", () => {
    market.goods[15] = { stock: 0, price: 1 };
    const circulation = ensureContainerCirculation(market);
    circulation.empties.Barrels = 0;
    refreshAleHouseholdDemand();
    const short = getMonthlyHouseholdContainerDemand(market, { i: 15 });
    market.goods[15].stock = 1e9;
    expect(getMonthlyHouseholdContainerDemand(market, { i: 15 })).toBeLessThan(short);
  });

  it("sells ale to the towns only: country households brew their own", () => {
    refreshAleHouseholdDemand();
    const townDemand = getAleDemandSnapshot(market).monthlyDemand;
    const townMilk = getMonthlyHouseholdDemand(market, "Milk");
    try {
      ruralPopulation.people = 9_000;
      refreshAleHouseholdDemand();
      expect(getAleDemandSnapshot(market).monthlyDemand).toBeCloseTo(townDemand);
      expect(getMonthlyHouseholdDemand(market, "Milk")).toBeGreaterThan(townMilk);
    } finally {
      ruralPopulation.people = 0;
    }
  });

  it("prices ale against what the towns got of it last month, not against its empty stock", () => {
    market.foodProcessingLedger = undefined;
    refreshAleHouseholdDemand();
    const demand = getAleDemandSnapshot(market).monthlyDemand;
    expect(getPricedSupply(market, "Beer", 0, demand)).toBeCloseTo(demand); // Not a month drunk yet.
    market.goods[7].stock = demand / 4;
    settleFoodProcessingHouseholds();
    expect(getPricedSupply(market, "Beer", market.goods[7].stock, demand)).toBeCloseTo(demand / 4, 3);
    expect(getPricedSupply(market, "Milk", 3, demand)).toBe(3);
  });

  it("prices pottery against what was used of it last month, not against its empty stock", () => {
    const use = (past: number[]) => ({ ...market, clothUse: { 20: { month: 0, past } } }) as Market;
    expect(getPricedSupply(use([]), "Ceramics", 1, 8)).toBe(9); // Not a month used yet.
    expect(getPricedSupply(use([8, 2]), "Ceramics", 1, 8)).toBe(3);
    expect(getPricedSupply(market, "Wool Cloth", 1, 8)).toBe(1); // The wool cloths by their stock alone.
  });

  it.each([0.25, 2])("settles ale by demand and supply regardless of price (stock share %s)", stockShare => {
    const outcomes = [0.01, 100].map(price => {
      market.foodProcessingLedger = undefined;
      market.goods[7].price = price;
      refreshAleHouseholdDemand();
      const demand = getAleDemandSnapshot(market).monthlyDemand;
      market.goods[7].stock = demand * stockShare;
      settleFoodProcessingHouseholds();
      const ledger = market.foodProcessingLedger!.Beer!;
      expect(ledger.householdConsumption).toBeCloseTo(demand * Math.min(1, stockShare));
      expect(ledger.unmetDemand).toBeCloseTo(demand * Math.max(0, 1 - stockShare));
      return {
        demand,
        consumption: ledger.householdConsumption,
        unmet: ledger.unmetDemand,
        stock: market.goods[7].stock
      };
    });
    expect(outcomes[0]).toEqual(outcomes[1]);
    market.goods[7].price = 1;
  });

  it("turns part of same-market Milk surplus into a one-year Cheese reserve", () => {
    market.goods[1].stock = 500;
    market.goods[2].stock = 0;

    const headroom = getFoodProcessingProductionHeadroom(market, "Cheese", 0);
    // 1,000 residents consume 1.67 Milk lots/month; 25% of the remainder is eligible for
    // conversion at 10 Milk lots per Cheese lot. This is far above the household-only target.
    expect(headroom).toBeCloseTo((500 - 20 / 12) * 0.25 * 0.1, 4);

    market.goods[2].stock = (25 / 12) * CHEESE_RESERVE_MONTHS;
    expect(getFoodProcessingProductionHeadroom(market, "Cheese", 0)).toBe(0);
  });

  it("keeps initial, one-year, and five-year food snapshots bounded in deterministic market scenarios", () => {
    type Snapshot = {
      month: number;
      stock: number[];
      householdConsumption: number;
      unmetDemand: number;
      prices: number[];
      processingEmployment: number;
      wineCaskReturns: number;
    };
    const resetScenario = () => {
      for (const good of Object.values(market.goods)) good.stock = 0;
      market.foodProcessingLedger = undefined;
      market.returnableContainerLedger = undefined;
    };
    const capture = (month: number, processingEmployment: number): Snapshot => {
      const ledger = market.foodProcessingLedger;
      return {
        month,
        stock: [1, 2, 3, 4, 5].map(goodId => market.goods[goodId].stock),
        householdConsumption: Object.values(ledger ?? {}).reduce((sum, good) => sum + good.householdConsumption, 0),
        unmetDemand: Object.values(ledger ?? {}).reduce((sum, good) => sum + good.unmetDemand, 0),
        prices: [2, 5].map(goodId => market.goods[goodId].price),
        processingEmployment,
        wineCaskReturns: market.returnableContainerLedger?.cumulativeWineCaskReturns ?? 0
      };
    };
    const runScenario = (grapeLotsPerMonth: number): Snapshot[] => {
      resetScenario();
      const snapshots = [capture(0, 0)];
      let processingEmployment = 0;
      for (let month = 1; month <= 60; month++) {
        market.goods[1].stock += 1.5;
        recordFoodMarketIntake(market, "Milk", 1.5);
        market.goods[3].stock += grapeLotsPerMonth;
        recordFoodMarketIntake(market, "Grapes", grapeLotsPerMonth);

        const cheeseLots = Math.min(0.1, getFoodProcessingProductionHeadroom(market, "Cheese", 0));
        market.goods[1].stock -= cheeseLots * 10;
        market.goods[2].stock += cheeseLots;
        recordFoodProcessingConsumption(market, "Milk", cheeseLots * 10);
        recordFoodMarketIntake(market, "Cheese", cheeseLots);

        const wineLots = Math.min(
          0.1,
          getFoodProcessingProductionHeadroom(market, "Wine", 0),
          market.goods[3].stock / 0.26
        );
        market.goods[3].stock -= wineLots * 0.26;
        market.goods[5].stock += wineLots;
        recordFoodProcessingConsumption(market, "Grapes", wineLots * 0.26);
        recordFoodMarketIntake(market, "Wine", wineLots);
        recordWineCaskFilling(market, wineLots, wineLots * 0.08);
        processingEmployment += cheeseLots + wineLots;

        settleFoodProcessingHouseholds();
        if (month === 12 || month === 60) snapshots.push(capture(month, processingEmployment));
      }
      return snapshots;
    };

    const vineyardMarket = runScenario(0.2);
    const dairyOnlyMarket = runScenario(0);

    for (const snapshots of [vineyardMarket, dairyOnlyMarket]) {
      expect(snapshots.map(snapshot => snapshot.month)).toEqual([0, 12, 60]);
      expect(snapshots[0].stock).toEqual([0, 0, 0, 0, 0]);
      expect(snapshots[2].stock[0]).toBe(0);
      expect(snapshots[2].stock[2]).toBe(0);
      expect(snapshots[2].householdConsumption).toBeGreaterThan(0);
      expect(snapshots[2].unmetDemand).toBeGreaterThanOrEqual(0);
      expect(snapshots[1].prices).toEqual(snapshots[2].prices);
      expect(snapshots[2].processingEmployment).toBeGreaterThanOrEqual(snapshots[1].processingEmployment);
    }
    expect(vineyardMarket[2].householdConsumption).toBeGreaterThan(dairyOnlyMarket[2].householdConsumption);
    expect(vineyardMarket[2].processingEmployment).toBeGreaterThan(dairyOnlyMarket[2].processingEmployment);
    expect(vineyardMarket[2].wineCaskReturns).toBeGreaterThan(0);
  });
});
