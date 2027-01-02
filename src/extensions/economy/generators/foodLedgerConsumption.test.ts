import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/extensions/economy/economyContext", () => ({
  getWorldContext: vi.fn(),
  getMarkets: vi.fn(),
  getMarketCellColumn: vi.fn(),
  getEconomicMonth: vi.fn(),
  getSimulationMonth: vi.fn(),
  getGoods: vi.fn(() => []),
  getRuralFoodCapacity: vi.fn(() => new Float32Array()),
  getRuralHouseholdFoodStock: vi.fn(() => new Float32Array()),
  getBurgMarketLedgers: vi.fn(),
  setBurgMarketLedgers: vi.fn()
}));

vi.mock("./approachLedger", () => ({ recordCountrysideFlow: vi.fn() }));
vi.mock("./goodsBalanceLedger", async importActual => ({
  ...(await importActual<typeof import("./goodsBalanceLedger")>()),
  recordGoodFlow: vi.fn()
}));
const purses: Record<string, number> = {};
vi.mock("./rightsOwnership", async importActual => ({
  ...(await importActual<typeof import("./rightsOwnership")>()),
  getLordPurses: () => purses
}));
const millTowns = vi.hoisted(() => new Set<number>());
vi.mock("./townMills", async importActual => ({
  ...(await importActual<typeof import("./townMills")>()),
  getMillTownIds: () => millTowns
}));
vi.mock("@/extensions/economy/context/population", () => ({
  getFamineRefugees: vi.fn(() => []),
  setFamineRefugees: vi.fn()
}));
vi.mock("./innStays", () => ({
  getTemporaryLodgerPopulationPointsByBurg: vi.fn(() => new Map())
}));

import {
  getBurgMarketLedgers,
  getEconomicMonth,
  getGoods,
  getMarketCellColumn,
  getMarkets,
  getRuralHouseholdFoodStock,
  getSimulationMonth,
  getWorldContext,
  setBurgMarketLedgers
} from "@/extensions/economy/economyContext";
import { getGrainRation } from "@/generators/grainRation";
import { DEFAULT_MARKET_SETTINGS, setMarketSettings } from "@/simulation/marketSettings";
import { debitHouseholdWealth, getHouseholdWealth } from "./burgMarketLedgers";
import type { BurgMarketLedger } from "./burgMarketLedgersTypes";
import { getRuralNeedLots, getTownNeedLots } from "./foodConstants";
import {
  computeUrbanFoodSecurity,
  getHarvestCoverage,
  getStaplePriceMultiplier,
  settleMonthlyFoodConsumption,
  URBAN_FOOD_FAMINE_DEATH_BAND
} from "./foodLedgerConsumption";
import { getTemporaryLodgerPopulationPointsByBurg } from "./innStays";
import type { FoodLedger, Market } from "./marketTypes";

const ruralMonthlyNeed = (people: number) => (people * getRuralNeedLots(getGrainRation())) / 12;

function makeLedger(overrides: Partial<FoodLedger> = {}): FoodLedger {
  return {
    foodProduced: 0,
    ruralNeed: 0,
    urbanNeed: 0,
    exportable: 0,
    importNeed: 0,
    targetStock: 0,
    satisfiedImport: 0,
    importCapacityBonus: 0,
    foodStockAge0: 0,
    foodStockAge1: 0,
    foodStockAge2: 0,
    foodStockAge0UnitCost: 0,
    foodStockAge1UnitCost: 0,
    foodStockAge2UnitCost: 0,
    storageOverflow: 0,
    ruralFoodStressQuarters: 0,
    urbanFoodStressQuarters: 0,
    ruralSevereDeficitQuarters: 0,
    urbanSevereDeficitQuarters: 0,
    ...overrides
  };
}

describe("settleMonthlyFoodConsumption", () => {
  let mockWorldContext: any;

  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getGoods).mockReturnValue([]);
    vi.mocked(getTemporaryLodgerPopulationPointsByBurg).mockReturnValue(new Map());
    vi.mocked(getSimulationMonth).mockReturnValue(1);
    vi.mocked(getEconomicMonth).mockReturnValue(1);
    // Stateful stub for the household wallet's own store (docs/plan/economy-coupling-audit.md L2
    // Phase 2/3) — burgMarketLedgers.ts reads/writes through these two accessors.
    let burgMarketLedgers: BurgMarketLedger[] = [];
    vi.mocked(getBurgMarketLedgers).mockImplementation(() => burgMarketLedgers);
    vi.mocked(setBurgMarketLedgers).mockImplementation(next => {
      burgMarketLedgers = next as BurgMarketLedger[];
    });
    mockWorldContext = {
      populationRate: 1,
      urbanization: 1,
      options: {},
      pack: {
        burgs: [],
        cells: { i: [], h: [], pop: [] }
      }
    };
    vi.mocked(getWorldContext).mockReturnValue(mockWorldContext);
    vi.mocked(getMarketCellColumn).mockReturnValue(new Uint16Array());
  });

  function setMarket(market: Market): void {
    vi.mocked(getMarkets).mockReturnValue([market]);
  }

  it("charges temporary inn lodgers against the market food ledger, not burg population", () => {
    mockWorldContext.populationRate = 10;
    mockWorldContext.pack.burgs = [{ i: 1, market: 1, removed: false, population: 0, foodReserve: 0 }];
    vi.mocked(getTemporaryLodgerPopulationPointsByBurg).mockReturnValue(new Map([[1, 1]]));
    const market = {
      i: 1,
      centerBurgId: 1,
      goods: {},
      foodLedger: makeLedger({ foodStockAge0: 100 })
    } as Market;
    setMarket(market);

    settleMonthlyFoodConsumption();

    expect(mockWorldContext.pack.burgs[0].population).toBe(0);
    expect(market.foodLedger?.foodStockAge0).toBeLessThan(100);
  });

  it("draws rural need from the oldest bucket first, rolling over once it is exhausted", () => {
    // Index 0 is an unused placeholder cell id; cell id 1 is the only real one.
    // ruralPopulation = 200 (populationRate 1) at a grain share of 1: about 11.2 lots a month.
    mockWorldContext.pack.cells = { i: [1], h: [0, 25], pop: [0, 200] };
    vi.mocked(getMarketCellColumn).mockReturnValue(new Uint16Array([0, 1]));

    const market = {
      i: 1,
      centerBurgId: 1,
      color: "#fff",
      goods: {},
      foodLedger: makeLedger({ foodStockAge0: 5, foodStockAge1: 10, foodStockAge2: 5 })
    } as Market;
    setMarket(market);

    settleMonthlyFoodConsumption();

    const ledger = market.foodLedger!;
    expect(ledger.foodStockAge2).toBe(0);
    expect(ledger.foodStockAge1).toBeCloseTo(15 - ruralMonthlyNeed(200), 1);
    expect(ledger.foodStockAge0).toBe(5);
  });

  it("consumes a rural cell's private provisions before it draws the Market ledger", () => {
    mockWorldContext.pack.cells = { i: [0], h: [25], pop: [200] };
    vi.mocked(getMarketCellColumn).mockReturnValue(new Uint16Array([1]));
    const householdStock = new Float32Array([15]);
    vi.mocked(getRuralHouseholdFoodStock).mockReturnValue(householdStock);

    const market = {
      i: 1,
      centerBurgId: 1,
      color: "#fff",
      goods: {},
      foodLedger: makeLedger({ foodStockAge0: 15 })
    } as Market;
    setMarket(market);

    settleMonthlyFoodConsumption();

    // The monthly need (about 11.2 lots) is fully covered privately.
    expect(householdStock[0]).toBeCloseTo(15 - ruralMonthlyNeed(200), 1);
    expect(market.foodLedger!.foodStockAge0).toBe(15);
    expect(market.foodLedger!.monthlyConsumption).toMatchObject({
      month: 1,
      ruralFromMarket: 0,
      ruralPaid: 0,
      urbanNeed: 0,
      lodgerNeed: 0
    });
    const row = market.foodLedger!.monthlyConsumption!;
    expect(row.ruralNeed).toBeCloseTo(ruralMonthlyNeed(200), 2);
    expect(row.ruralSupplied).toBe(row.ruralNeed);
    expect(row.ruralFromHousehold).toBe(row.ruralNeed);
  });

  it("sells the countryside only the grain its purse pays for", () => {
    mockWorldContext.pack.cells = { i: [0], h: [25], pop: [200] };
    vi.mocked(getMarketCellColumn).mockReturnValue(new Uint16Array([1]));
    vi.mocked(getRuralHouseholdFoodStock).mockReturnValue(new Float32Array([0]));
    vi.mocked(getGoods).mockReturnValue([{ i: 1, name: "Grain", tags: ["food", "stapleFood"], value: 1 } as any]);
    const market = {
      i: 1,
      centerBurgId: 1,
      color: "#fff",
      goods: { 1: { stock: 0, price: 1 } },
      foodLedger: makeLedger({ foodStockAge0: 100, ruralHouseholdWealth: 4 })
    } as unknown as Market;
    setMarket(market);

    settleMonthlyFoodConsumption();

    const row = market.foodLedger!.monthlyConsumption!;
    expect(row.ruralFromMarket).toBeCloseTo(4, 2);
    expect(row.ruralPaid).toBeCloseTo(4, 2);
    expect(row.ruralBudgetGap).toBeCloseTo(ruralMonthlyNeed(200) - 4, 1);
    expect(market.foodLedger!.foodStockAge0).toBeCloseTo(96, 2);
  });

  it("leaves in the larder the bread the land-poor cannot earn at a dear price", () => {
    mockWorldContext.pack.cells = { i: [0], h: [25], pop: [200] };
    vi.mocked(getMarketCellColumn).mockReturnValue(new Uint16Array([1]));
    vi.mocked(getGoods).mockReturnValue([{ i: 1, name: "Grain", tags: ["food", "stapleFood"], value: 1 } as any]);
    const eatenAt = (price: number) => {
      const larder = new Float32Array([100]);
      vi.mocked(getRuralHouseholdFoodStock).mockReturnValue(larder);
      setMarket({
        i: 1,
        centerBurgId: 1,
        color: "#fff",
        goods: { 1: { stock: 0, price } },
        foodLedger: makeLedger({ ruralHouseholdWealth: 100 })
      } as unknown as Market);
      settleMonthlyFoodConsumption();
      return 100 - larder[0];
    };
    const need = ruralMonthlyNeed(200);
    expect(eatenAt(1.2)).toBeCloseTo(need, 1);
    // Half the families buy 0.6 of their bread and bear 1.3 times the usual price: at 2.6 they get half of it.
    expect(eatenAt(2.6)).toBeCloseTo(need * (1 - 0.5 * 0.6 * 0.5), 1);
  });

  it("does not top up a burg's reserve that is already at or above its target", () => {
    const burg = { i: 1, market: 1, removed: false, population: 1000, foodReserve: 10_000 } as any;
    mockWorldContext.pack.burgs = [burg];

    const market = {
      i: 1,
      centerBurgId: 1,
      color: "#fff",
      goods: {},
      foodLedger: makeLedger({ foodStockAge0: 500 })
    } as Market;
    setMarket(market);

    settleMonthlyFoodConsumption();

    // Only this month's urban consumption may draw the reserve down; nothing tops it up further,
    // so it can only shrink from its huge starting value, never exceed it.
    expect(burg.foodReserve).toBeLessThanOrEqual(10_000);
    // The market had no need to spare anything for a top-up, so its stock is untouched except by
    // any shortfall the (already ample) reserve failed to cover — which here is none.
    expect(market.foodLedger!.foodStockAge0).toBe(500);
  });

  it("draws a burg's own reserve before the market pool, and never goes negative", () => {
    const burg = { i: 1, market: 1, removed: false, population: 1000, foodReserve: 3 } as any;
    mockWorldContext.pack.burgs = [burg];

    const market = {
      i: 1,
      centerBurgId: 1,
      color: "#fff",
      goods: {},
      foodLedger: makeLedger() // empty market stock: nothing to top up or fall back on
    } as Market;
    setMarket(market);

    expect(() => settleMonthlyFoodConsumption()).not.toThrow();

    expect(burg.foodReserve).toBe(0);
    expect(market.foodLedger!.foodStockAge0).toBe(0);
  });

  it("routes urban retail revenue to the farms' grain credit before the market's balance", () => {
    vi.mocked(getSimulationMonth).mockReturnValue(3); // Lady Day: a quarter-day month
    vi.mocked(getEconomicMonth).mockReturnValue(3);
    const stapleGood = { i: 1, name: "Grain", tags: ["food", "stapleFood"], value: 1 } as any;
    vi.mocked(getGoods).mockReturnValue([stapleGood]);

    const burg = { i: 1, market: 1, removed: false, population: 1000, foodReserve: 0 } as any;
    mockWorldContext.pack.burgs = [burg];

    const market = {
      i: 1,
      centerBurgId: 1,
      color: "#fff",
      goods: {},
      foodLedger: makeLedger({ foodStockAge0: 1_000_000 }), // abundant, so revenue is easy to reason about
      marketTreasury: { balance: 0, claims: { ruralGrain: 5 } }
    } as Market;
    setMarket(market);

    settleMonthlyFoodConsumption();

    // With ample stock, price sits at the floor (0.8 * base value 1); revenue must repay the
    // outstanding debt first before anything reaches the merchant's own balance.
    expect(market.marketTreasury!.claims?.ruralGrain).toBe(0);
    expect(market.marketTreasury!.balance).toBeGreaterThan(0);
  });

  it("feeds the towns' bread from the market's Flour first, paid like grain, then from querns, the rest as pottage", () => {
    vi.mocked(getSimulationMonth).mockReturnValue(4);
    vi.mocked(getEconomicMonth).mockReturnValue(4);
    const grain = { i: 1, name: "Grain", tags: ["food", "stapleFood"], value: 1 } as any;
    const flour = { i: 2, name: "Flour", tags: ["food"], value: 0.16, recipes: [{ 1: 0.134 }] } as any;
    vi.mocked(getGoods).mockReturnValue([grain, flour]);
    mockWorldContext.pack.burgs = [{ i: 1, market: 1, removed: false, population: 1000, foodReserve: 0 } as any];
    setBurgMarketLedgers([{ burgId: 1, householdWealth: 1_000_000 }] as BurgMarketLedger[]);
    const need = (1000 * getTownNeedLots(getGrainRation())) / 12;
    // The market's flour covers a quarter of the need; the town would eat half of it as bread.
    const flourStock = Math.round(((need * 0.25) / 0.134) * 100) / 100;
    const market = {
      i: 1,
      centerBurgId: 1,
      color: "#fff",
      goods: { 2: { stock: flourStock, price: 0.2 } },
      foodLedger: makeLedger({ foodStockAge0: 1_000_000 }),
      marketTreasury: { balance: 0 }
    } as Market;
    setMarket(market);
    setMarketSettings({ townBreadDietShare: 0.5, handQuernSuppression: "off" });
    try {
      settleMonthlyFoodConsumption();
    } finally {
      setMarketSettings({
        townBreadDietShare: DEFAULT_MARKET_SETTINGS.townBreadDietShare,
        handQuernSuppression: DEFAULT_MARKET_SETTINGS.handQuernSuppression
      });
    }

    const sacks = flourStock - market.goods[2].stock;
    const consumption = market.foodLedger!.monthlyConsumption!;
    // Flour is priced from the grain it is ground from, at the catalog ratio (0.16 against grain at 1).
    expect(market.goods[2].price).toBeCloseTo(market.goods[1].price * 0.16, 4);
    // A sack stands for the grain it was ground from, so the town needs no more food than before.
    expect(sacks * 0.134).toBeCloseTo(need * 0.25, 0);
    expect(consumption.urbanFlour).toBeCloseTo(need * 0.25, 0);
    expect(consumption.urbanSupplied).toBeCloseTo(need, 0);
    expect(1_000_000 - market.foodLedger!.foodStockAge0).toBeCloseTo(need * 0.75, 0);
    // The bread the flour could not make, the households grind on querns from the grain they bought; the
    // rest of the grain is pottage (grain-milling-methods.md §4.1, §4.2).
    const diet = consumption.dietForms!;
    expect(diet.townBreadWanted).toBeCloseTo(need * 0.5, 0);
    expect(diet.townBreadFromQuerns).toBeCloseTo(need * 0.25, 0);
    expect(diet.townBread).toBeCloseTo(need * 0.5, 0);
    expect(diet.townPottage).toBeCloseTo(need * 0.5, 0);
    expect(diet.townBreadShortfall).toBeCloseTo(0, 1);
    expect(diet.townQuernHours).toBeGreaterThan(0);
    expect(consumption.dietByBurg?.[1].millBread).toBeCloseTo(need * 0.25, 0);
    // The households paid for the flour, and it reached the market as a staple sale.
    expect(consumption.urbanPaid).toBeGreaterThan(sacks * market.goods[2].price - 0.01);
    expect(market.marketTreasury!.balance).toBeCloseTo(consumption.urbanPaid, 1);
  });

  it("keeps urban retail revenue in the market's balance between quarter days", () => {
    vi.mocked(getSimulationMonth).mockReturnValue(4);
    vi.mocked(getEconomicMonth).mockReturnValue(4);
    vi.mocked(getGoods).mockReturnValue([{ i: 1, name: "Grain", tags: ["food", "stapleFood"], value: 1 } as any]);
    mockWorldContext.pack.burgs = [{ i: 1, market: 1, removed: false, population: 1000, foodReserve: 0 } as any];
    const market = {
      i: 1,
      centerBurgId: 1,
      color: "#fff",
      goods: {},
      foodLedger: makeLedger({ foodStockAge0: 1_000_000 }),
      marketTreasury: { balance: 0, claims: { ruralGrain: 5 } }
    } as Market;
    setMarket(market);

    settleMonthlyFoodConsumption();

    expect(market.marketTreasury!.claims?.ruralGrain).toBe(5);
    expect(market.marketTreasury!.balance).toBeGreaterThan(0);
  });

  it.each([
    [3, "shared"],
    [4, "shared"],
    [3, "last"]
  ] as const)(
    "in month %i with %s repayment, splits grain sales between the farms and the grain merchants",
    (month, mode) => {
      setMarketSettings({ grainDebtRepayment: mode });
      vi.mocked(getSimulationMonth).mockReturnValue(month);
      vi.mocked(getEconomicMonth).mockReturnValue(month);
      vi.mocked(getGoods).mockReturnValue([{ i: 1, name: "Grain", tags: ["food", "stapleFood"], value: 1 } as any]);
      mockWorldContext.pack.burgs = [{ i: 1, market: 1, removed: false, population: 1000, foodReserve: 0 } as any];
      const owed = 1_000_000;
      const market = {
        i: 1,
        centerBurgId: 1,
        color: "#fff",
        goods: {},
        foodLedger: makeLedger({ foodStockAge0: 1_000_000 }),
        marketTreasury: {
          balance: 0,
          claims: { ruralGrain: owed, trade: { 2: owed + 50 }, grainTrade: { 2: owed } }
        }
      } as Market;
      const creditor = {
        i: 2,
        goods: {},
        marketTreasury: { balance: 0, tradeWorkingCapital: 0 }
      } as any;
      setMarket(market);
      vi.mocked(getMarkets).mockReturnValue([market, creditor]);

      settleMonthlyFoodConsumption();

      const toFarms = owed - (market.marketTreasury!.claims?.ruralGrain ?? 0);
      const toMerchants = owed - (market.marketTreasury!.claims?.grainTrade?.[2] ?? 0);
      expect(creditor.marketTreasury.balance).toBeCloseTo(toMerchants, 2);
      expect(creditor.marketTreasury.tradeWorkingCapital).toBe(0);
      expect(market.marketTreasury!.claims!.trade![2]).toBeCloseTo(owed + 50 - toMerchants, 2);
      if (mode === "last") expect(toMerchants).toBe(0);
      else expect(toMerchants).toBeGreaterThan(0);
      if (month === 3 && mode === "shared") expect(toFarms).toBeCloseTo(toMerchants, 1);
      if (month === 4) expect(toFarms).toBe(0);
      setMarketSettings({ ...DEFAULT_MARKET_SETTINGS });
    }
  );

  it("prices Grain at the floor when stock far exceeds the need to the next harvest", () => {
    const stapleGood = { i: 1, name: "Grain", tags: ["food", "stapleFood"], value: 1 } as any;
    vi.mocked(getGoods).mockReturnValue([stapleGood]);
    vi.mocked(getSimulationMonth).mockReturnValue(3); // last month of the quarter: least demand left
    vi.mocked(getEconomicMonth).mockReturnValue(3);
    mockWorldContext.pack.burgs = [{ i: 1, market: 1, removed: false, population: 100, foodReserve: 0 } as any];

    const market = {
      i: 1,
      centerBurgId: 1,
      color: "#fff",
      goods: {},
      foodLedger: makeLedger({ foodStockAge0: 1_000_000 })
    } as Market;
    setMarket(market);

    settleMonthlyFoodConsumption();

    expect(market.goods[stapleGood.i].price).toBeCloseTo(DEFAULT_MARKET_SETTINGS.staplePriceFloor, 5);
  });

  it("prices Grain at the ceiling when stock cannot cover the need to the next harvest", () => {
    const stapleGood = { i: 1, name: "Grain", tags: ["food", "stapleFood"], value: 1 } as any;
    vi.mocked(getGoods).mockReturnValue([stapleGood]);
    vi.mocked(getSimulationMonth).mockReturnValue(1); // first month: most demand still ahead
    vi.mocked(getEconomicMonth).mockReturnValue(1);

    mockWorldContext.pack.burgs = [{ i: 1, market: 1, removed: false, population: 100_000, foodReserve: 0 } as any];

    const market = {
      i: 1,
      centerBurgId: 1,
      color: "#fff",
      goods: {},
      // The next harvest is eleven months away: the stock must carry almost a year.
      foodLedger: makeLedger({
        foodStockAge0: 0.001,
        offeredIntakeByMonth: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1_000_000]
      })
    } as Market;
    setMarket(market);

    settleMonthlyFoodConsumption();

    expect(market.goods[stapleGood.i].price).toBeCloseTo(DEFAULT_MARKET_SETTINGS.staplePriceCeiling, 5);
  });

  it("weighs the recorded field harvest against normal weather, and only the months seen", () => {
    const unseen = new Array(12).fill(-1);
    expect(getHarvestCoverage({})).toBeUndefined();
    expect(getHarvestCoverage({ harvestByMonth: unseen, normalHarvestByMonth: unseen })).toBeUndefined();
    const harvest = [...unseen];
    const normal = [...unseen];
    harvest[7] = 80;
    normal[7] = 100;
    harvest[8] = 10;
    normal[8] = 0;
    expect(getHarvestCoverage({ harvestByMonth: harvest, normalHarvestByMonth: normal })).toBeCloseTo(0.9, 5);
  });

  it("raises the price after a short harvest even when the granary is full", () => {
    const stapleGood = { i: 1, name: "Grain", tags: ["food", "stapleFood"], value: 1 } as any;
    vi.mocked(getGoods).mockReturnValue([stapleGood]);
    vi.mocked(getSimulationMonth).mockReturnValue(3);
    vi.mocked(getEconomicMonth).mockReturnValue(3);
    mockWorldContext.pack.burgs = [{ i: 1, market: 1, removed: false, population: 100, foodReserve: 0 } as any];
    const market = {
      i: 1,
      centerBurgId: 1,
      color: "#fff",
      goods: {},
      foodLedger: makeLedger({
        foodStockAge0: 1_000_000,
        harvestByMonth: new Array(12).fill(70),
        normalHarvestByMonth: new Array(12).fill(100)
      })
    } as Market;
    setMarket(market);

    settleMonthlyFoodConsumption();

    expect(market.goods[stapleGood.i].price).toBeCloseTo(getStaplePriceMultiplier(0.7), 5);
  });

  it("lowers the grain price as far as the towns cannot pay for their need, and tracks that share", () => {
    const stapleGood = { i: 1, name: "Grain", tags: ["food", "stapleFood"], value: 1 } as any;
    vi.mocked(getGoods).mockReturnValue([stapleGood]);
    vi.mocked(getSimulationMonth).mockReturnValue(3);
    vi.mocked(getEconomicMonth).mockReturnValue(3);
    const run = (unpaidGrainShare: number, mode: "purse" | "need" = "purse") => {
      setMarketSettings({ grainPriceDemand: mode });
      mockWorldContext.pack.burgs = [{ i: 1, market: 1, removed: false, population: 1200, foodReserve: 0 } as any];
      setBurgMarketLedgers([{ burgId: 1, householdWealth: 0 }] as BurgMarketLedger[]);
      const market = {
        i: 1,
        centerBurgId: 1,
        color: "#fff",
        goods: {},
        foodLedger: makeLedger({
          foodStockAge0: 1_000_000,
          unpaidGrainShare,
          harvestByMonth: new Array(12).fill(70),
          normalHarvestByMonth: new Array(12).fill(100)
        })
      } as Market;
      setMarket(market);
      settleMonthlyFoodConsumption();
      return market;
    };
    const paid = run(0);
    const unpaid = run(0.3);
    const need = run(0.3, "need");
    setMarketSettings({ ...DEFAULT_MARKET_SETTINGS });

    expect(paid.goods[stapleGood.i].price).toBeCloseTo(getStaplePriceMultiplier(0.7), 5);
    expect(unpaid.goods[stapleGood.i].price).toBeCloseTo(getStaplePriceMultiplier(0.7 / 0.7), 5);
    expect(need.goods[stapleGood.i].price).toBeCloseTo(getStaplePriceMultiplier(0.7), 5);
    // The penniless town paid for none of its need: the average moves a third of the way to 1.
    expect(paid.foodLedger!.unpaidGrainShare).toBeCloseTo(1 / 3, 3);
    expect(paid.foodLedger!.urbanUnpaidGrainShare).toBeCloseTo(1 / 3, 3);
  });

  it("lets the town treasury sell grain at the relief price in a dearth, while it lasts", () => {
    const stapleGood = { i: 1, name: "Grain", tags: ["food", "stapleFood"], value: 1 } as any;
    vi.mocked(getGoods).mockReturnValue([stapleGood]);
    vi.mocked(getSimulationMonth).mockReturnValue(4);
    vi.mocked(getEconomicMonth).mockReturnValue(4);
    const run = (mode: "councils" | "off") => {
      setMarketSettings({ grainTownRelief: mode, grainReliefPriceMultiple: 1.5 });
      const burg = { i: 1, market: 1, removed: false, population: 100, foodReserve: 0, treasury: 1000 } as any;
      mockWorldContext.pack.burgs = [burg];
      const market = {
        i: 1,
        centerBurgId: 1,
        color: "#fff",
        goods: {},
        marketTreasury: { balance: 0 },
        foodLedger: makeLedger({
          foodStockAge0: 1_000_000,
          harvestByMonth: new Array(12).fill(70),
          normalHarvestByMonth: new Array(12).fill(100)
        })
      } as Market;
      setMarket(market);
      const before = getHouseholdWealth(1);
      settleMonthlyFoodConsumption();
      const c = market.foodLedger!.monthlyConsumption!;
      return { spent: before - getHouseholdWealth(1), town: 1000 - burg.treasury, c, market };
    };
    const off = run("off");
    const on = run("councils");
    setMarketSettings({ ...DEFAULT_MARKET_SETTINGS });

    const price = on.market.goods[stapleGood.i].price;
    expect(price).toBeGreaterThan(1.5);
    expect(off.town).toBe(0);
    expect(on.town).toBeCloseTo(on.c.townRelief ?? 0, 2);
    expect(on.town).toBeGreaterThan(0);
    // The households pay the relief price, the town the rest; the market is paid in full.
    expect(on.spent).toBeCloseTo(on.c.urbanSupplied * 1.5, 0);
    expect(on.c.urbanPaid).toBeCloseTo(on.c.urbanSupplied * price, 0);
  });

  it("lets those who live by the day go short of a dear staple in a town with money and grain to spare", () => {
    vi.mocked(getGoods).mockReturnValue([{ i: 1, name: "Grain", tags: ["food", "stapleFood"], value: 1 } as any]);
    const run = (townPoorShare: number, harvest: number) => {
      setMarketSettings({ townPoorShare, townPoorBoughtShare: 0.6 });
      const burg = { i: 1, market: 1, removed: false, population: 100, foodReserve: 0 } as any;
      mockWorldContext.pack.burgs = [burg];
      setBurgMarketLedgers([{ burgId: 1, householdWealth: 1_000_000 }] as BurgMarketLedger[]);
      const foodLedger = makeLedger({
        foodStockAge0: 1_000_000,
        offeredIntakeByMonth: new Array(12).fill(1000),
        harvestByMonth: new Array(12).fill(harvest),
        normalHarvestByMonth: new Array(12).fill(100)
      });
      setMarket({ i: 1, centerBurgId: 1, color: "#fff", goods: {}, foodLedger } as Market);
      settleMonthlyFoodConsumption(4);
      const { urbanNeed, urbanSupplied, urbanBudgetGap } = foodLedger.monthlyConsumption!;
      return { burg, short: 1 - urbanSupplied / urbanNeed, gap: urbanBudgetGap / urbanNeed };
    };
    const plenty = run(0.5, 100);
    const dear = run(0.5, 60);
    const alike = run(0, 60);
    setMarketSettings({ ...DEFAULT_MARKET_SETTINGS });

    expect(plenty.short).toBeCloseTo(0, 3);
    expect(dear.short).toBeGreaterThan(0.1);
    expect(dear.gap).toBeCloseTo(dear.short, 3);
    expect(dear.burg.bodyReserve).toBe(1);
    expect(dear.burg.poorBodyReserve).toBeLessThan(0.9);
    expect(alike.short).toBeCloseTo(0, 3);
    expect(alike.burg.poorBodyReserve).toBeUndefined();
  });

  it("buys the grain penniless townspeople cannot pay for with the parish's alms, as far as they go", () => {
    const stapleGood = { i: 1, name: "Grain", tags: ["food", "stapleFood"], value: 1 } as any;
    vi.mocked(getGoods).mockReturnValue([stapleGood]);
    vi.mocked(getSimulationMonth).mockReturnValue(4);
    vi.mocked(getEconomicMonth).mockReturnValue(4);
    const run = (mode: "parish" | "off") => {
      setMarketSettings({ grainChurchAlms: mode, grainTownRelief: "off" });
      mockWorldContext.pack.burgs = [{ i: 1, market: 1, removed: false, population: 100, foodReserve: 0 } as any];
      debitHouseholdWealth(1, getHouseholdWealth(1));
      purses["parish:1"] = 1000;
      const market = {
        i: 1,
        centerBurgId: 1,
        color: "#fff",
        goods: {},
        marketTreasury: { balance: 0 },
        foodLedger: makeLedger({ foodStockAge0: 1_000_000, parishAlms: [1, ...new Array(11).fill(0)] })
      } as Market;
      setMarket(market);
      settleMonthlyFoodConsumption();
      return market.foodLedger!.monthlyConsumption!;
    };
    const off = run("off");
    expect(off.churchAlms).toBe(0);
    expect(purses["parish:1"]).toBe(1000);
    const on = run("parish");
    setMarketSettings({ ...DEFAULT_MARKET_SETTINGS });

    expect(on.churchAlms).toBeCloseTo(1, 2);
    expect(purses["parish:1"]).toBeCloseTo(999, 2);
    expect(on.urbanPaid).toBeCloseTo(1, 2);
    expect(on.urbanBudgetGap).toBeGreaterThan(0);
    expect(on.urbanSupplied).toBeGreaterThan(off.urbanSupplied);
  });

  it("pays the consigning merchants their grain's share of what the town paid for grain", () => {
    const stapleGood = { i: 1, name: "Grain", tags: ["food", "stapleFood"], value: 1 } as any;
    vi.mocked(getGoods).mockReturnValue([stapleGood]);
    vi.mocked(getSimulationMonth).mockReturnValue(4);
    vi.mocked(getEconomicMonth).mockReturnValue(4);
    mockWorldContext.pack.burgs = [{ i: 1, market: 1, removed: false, population: 100, foodReserve: 0 } as any];
    const lender = { i: 2, goods: {}, marketTreasury: { balance: 0 } } as unknown as Market;
    const market = {
      i: 1,
      centerBurgId: 1,
      color: "#fff",
      goods: {},
      marketTreasury: { balance: 0 },
      foodLedger: makeLedger({ foodStockAge0: 1000, consignedGrain: { 2: 250 } })
    } as Market;
    setMarket(market);
    vi.mocked(getMarkets).mockReturnValue([market, lender]);

    settleMonthlyFoodConsumption();

    const c = market.foodLedger!.monthlyConsumption!;
    const revenue = c.urbanPaid + c.lodgerPaid + c.ruralPaid;
    expect(revenue).toBeGreaterThan(0);
    expect(lender.marketTreasury!.balance).toBeCloseTo(revenue / 4, 1);
    expect(market.foodLedger!.consignedGrainPaid).toBeCloseTo(revenue / 4, 1);
    expect(market.foodLedger!.consignedGrain?.[2]).toBeLessThan(250);
  });

  it("follows King's law below the needed stock and stays at base price when stock matches it", () => {
    expect(getStaplePriceMultiplier(1)).toBeCloseTo(1, 5);
    expect(getStaplePriceMultiplier(0.9)).toBeCloseTo(1.3, 5);
    expect(getStaplePriceMultiplier(0.8)).toBeCloseTo(1.8, 5);
    expect(getStaplePriceMultiplier(1.2)).toBeLessThan(1);
  });

  it("refreshes Grain's debug stock from the post-consumption Food Ledger", () => {
    const stapleGood = {
      i: 1,
      name: "Grain",
      tags: ["food", "stapleFood"],
      value: 1
    } as ReturnType<typeof getGoods>[number];
    vi.mocked(getGoods).mockReturnValue([stapleGood]);
    const market = {
      i: 1,
      centerBurgId: 1,
      color: "#fff",
      goods: { 1: { stock: 999, price: 1 } },
      foodLedger: makeLedger({ foodStockAge0: 100, urbanNeed: 20, exportable: 999 })
    } as Market;
    setMarket(market);

    settleMonthlyFoodConsumption(3);

    expect(market.foodLedger?.exportable).toBe(80);
    expect(market.goods[1]?.stock).toBe(80);
  });

  it("only updates the stress counters at the end of a calendar quarter", () => {
    mockWorldContext.pack.burgs = [{ i: 1, market: 1, removed: false, population: 100_000, foodReserve: 0 } as any];
    const market = {
      i: 1,
      centerBurgId: 1,
      color: "#fff",
      goods: {},
      foodLedger: makeLedger({ foodStockAge0: 0 }) // fully unmet every month
    } as Market;
    setMarket(market);

    vi.mocked(getSimulationMonth).mockReturnValue(1);

    vi.mocked(getEconomicMonth).mockReturnValue(1);
    settleMonthlyFoodConsumption();
    expect(market.foodLedger!.urbanSevereDeficitQuarters).toBe(0);

    vi.mocked(getSimulationMonth).mockReturnValue(2);

    vi.mocked(getEconomicMonth).mockReturnValue(2);
    settleMonthlyFoodConsumption();
    expect(market.foodLedger!.urbanSevereDeficitQuarters).toBe(0);

    vi.mocked(getSimulationMonth).mockReturnValue(3);

    vi.mocked(getEconomicMonth).mockReturnValue(3);
    settleMonthlyFoodConsumption();
    expect(market.foodLedger!.urbanSevereDeficitQuarters).toBe(1);
  });

  it("writes burg.foodSecurity at quarter-end from urban shortfall and the severe-deficit streak", () => {
    const burg = { i: 1, market: 1, removed: false, population: 100_000, foodReserve: 0 } as any;
    mockWorldContext.pack.burgs = [burg];
    const market = {
      i: 1,
      centerBurgId: 1,
      color: "#fff",
      goods: {},
      foodLedger: makeLedger({ foodStockAge0: 0 })
    } as Market;
    setMarket(market);

    settleMonthlyFoodConsumption(1);
    expect(burg.foodSecurity).toBeUndefined();

    settleMonthlyFoodConsumption(3);
    expect(market.foodLedger!.urbanSevereDeficitQuarters).toBe(1);
    expect(burg.foodSecurity).toBeGreaterThanOrEqual(URBAN_FOOD_FAMINE_DEATH_BAND);
    expect(burg.foodSecurity).toBeLessThan(1);

    settleMonthlyFoodConsumption(6);
    expect(market.foodLedger!.urbanSevereDeficitQuarters).toBe(2);
    expect(burg.foodSecurity).toBeLessThan(URBAN_FOOD_FAMINE_DEATH_BAND);
  });

  it("judges a town's food by the whole quarter, not by its last month", () => {
    const burg = { i: 1, market: 1, removed: false, population: 10, foodReserve: 0 } as any;
    mockWorldContext.pack.burgs = [burg];
    const foodLedger = makeLedger({ foodStockAge0: 0 });
    setMarket({ i: 1, centerBurgId: 1, color: "#fff", goods: {}, foodLedger } as Market);

    settleMonthlyFoodConsumption(1);
    settleMonthlyFoodConsumption(2);
    expect(burg.bodyReserve).toBe(0);
    foodLedger.foodStockAge0 = 1_000_000;
    settleMonthlyFoodConsumption(3);

    // Two empty months of three: a severe quarter, the first of a streak.
    expect(burg.foodSecurity).toBeCloseTo(1 - (2 / 3) * (1 - URBAN_FOOD_FAMINE_DEATH_BAND), 2);
    expect(foodLedger.urbanSevereDeficitQuartersByBurg).toEqual({ 1: 1 });
    expect(foodLedger.townFoodThisQuarter).toEqual({});
    expect(burg.bodyReserve).toBeCloseTo(0.15, 6);
  });

  it("sets each town's food security from its own purchases, not the market's", () => {
    const rich = { i: 1, market: 1, removed: false, population: 1200, foodReserve: 0 } as any;
    const poor = { i: 2, market: 1, removed: false, population: 1200, foodReserve: 0 } as any;
    mockWorldContext.pack.burgs = [rich, poor];
    const market = { i: 1, goods: {}, foodLedger: makeLedger({ foodStockAge0: 1_000_000 }) } as Market;
    setMarket(market);
    setBurgMarketLedgers([
      { burgId: 1, householdWealth: 1_000_000 },
      { burgId: 2, householdWealth: 0 }
    ] as BurgMarketLedger[]);

    settleMonthlyFoodConsumption(3);
    settleMonthlyFoodConsumption(6);

    expect(rich.foodSecurity).toBe(1);
    expect(poor.foodSecurity).toBeLessThan(URBAN_FOOD_FAMINE_DEATH_BAND);
    expect(market.foodLedger!.urbanSevereDeficitQuartersByBurg).toEqual({ 2: 2 });
  });

  it("records stress only for the sector that went short, not a share of the combined shortfall", () => {
    // Farm families eat from their own larder; the town has no market grain at all.
    mockWorldContext.pack.cells = { i: [0], h: [25], pop: [200] };
    vi.mocked(getMarketCellColumn).mockReturnValue(new Uint16Array([1]));
    vi.mocked(getRuralHouseholdFoodStock).mockReturnValue(new Float32Array([1_000]));
    const burg = { i: 1, market: 1, removed: false, population: 100_000, foodReserve: 0 } as any;
    mockWorldContext.pack.burgs = [burg];
    const market = {
      i: 1,
      centerBurgId: 1,
      color: "#fff",
      goods: {},
      foodLedger: makeLedger({ foodStockAge0: 0 })
    } as Market;
    setMarket(market);

    settleMonthlyFoodConsumption(3);

    expect(market.foodLedger!.ruralFoodStressQuarters).toBe(0);
    expect(market.foodLedger!.urbanSevereDeficitQuarters).toBe(1);
  });

  it("partitions urban unmet food into budget and physical stock gaps", () => {
    mockWorldContext.pack.burgs = [{ i: 1, market: 1, population: 1200, foodReserve: 0 }];
    const market = { i: 1, goods: {}, foodLedger: makeLedger() } as Market;
    setMarket(market);
    setBurgMarketLedgers([{ burgId: 1, householdWealth: 20 }] as BurgMarketLedger[]);
    settleMonthlyFoodConsumption(1);
    const row = market.foodLedger!.monthlyConsumption!;
    expect(row.urbanNeed).toBeCloseTo((1200 * getTownNeedLots(getGrainRation())) / 12, 2);
    expect(row.urbanSupplied).toBe(0);
    expect(row.urbanBudgetGap).toBeGreaterThan(0);
    expect(row.urbanStockGap).toBeGreaterThan(0);
    expect(row.urbanBudgetGap + row.urbanStockGap).toBeCloseTo(row.urbanNeed - row.urbanSupplied, 2);
    expect(row.urbanPaid).toBe(0);
  });

  it("restores foodSecurity to 1 when the quarter ends fully fed", () => {
    const burg = {
      i: 1,
      market: 1,
      removed: false,
      population: 10,
      foodReserve: 0,
      foodSecurity: 0.4
    } as any;
    mockWorldContext.pack.burgs = [burg];
    const market = {
      i: 1,
      centerBurgId: 1,
      color: "#fff",
      goods: {},
      foodLedger: makeLedger({
        foodStockAge0: 1_000_000,
        urbanSevereDeficitQuarters: 4
      })
    } as Market;
    setMarket(market);

    settleMonthlyFoodConsumption(3);

    expect(market.foodLedger!.urbanSevereDeficitQuarters).toBe(0);
    expect(burg.foodSecurity).toBe(1);
    expect(market.foodLedger!.monthlyConsumption).toMatchObject({ urbanBudgetGap: 0, urbanStockGap: 0 });
  });
});

describe("computeUrbanFoodSecurity", () => {
  it("is fully secure when there is no shortfall", () => {
    expect(computeUrbanFoodSecurity(0, 0)).toBe(1);
    expect(computeUrbanFoodSecurity(0, 8)).toBe(1);
  });

  it("stays at or above the famine-death band for the first severe-deficit quarter", () => {
    expect(computeUrbanFoodSecurity(1, 0)).toBeGreaterThanOrEqual(URBAN_FOOD_FAMINE_DEATH_BAND);
    expect(computeUrbanFoodSecurity(1, 1)).toBeGreaterThanOrEqual(URBAN_FOOD_FAMINE_DEATH_BAND);
    expect(computeUrbanFoodSecurity(0.1, 1)).toBeGreaterThan(URBAN_FOOD_FAMINE_DEATH_BAND);
  });

  it("drops below the famine-death band once two severe-deficit quarters have stacked", () => {
    expect(computeUrbanFoodSecurity(0.1, 2)).toBeLessThan(URBAN_FOOD_FAMINE_DEATH_BAND);
    expect(computeUrbanFoodSecurity(1, 2)).toBeLessThan(computeUrbanFoodSecurity(0.1, 2));
    expect(computeUrbanFoodSecurity(1, 5)).toBeLessThan(computeUrbanFoodSecurity(1, 2));
    expect(computeUrbanFoodSecurity(1, 5)).toBe(0);
  });
});
