import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearEconomyContext,
  getGoods,
  getGuildChapters,
  getMarkets,
  initEconomyContext,
  setBurgMarketLedgers,
  setGoods,
  setMarketCellColumn,
  setMarkets
} from "@/extensions/economy/economyContext";
import { setEconomyCalibrationState } from "@/extensions/economy/store/economyCalibrationState";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import { DEFAULT_MARKET_SETTINGS, setMarketSettings } from "@/simulation/marketSettings";
import { getBurgMonthlyFoodBill } from "./burgFoodNeed";
import { getHouseholdWealth } from "./burgMarketLedgers";
import { GuildChapters } from "./guildChapters";
import type { FoodLedger } from "./marketTypes";
import { getRuralHouseholdWealth } from "./ruralHouseholdWealth";
import {
  getAffordableTextileDemand,
  getBlanketProductionHeadroom,
  getGarmentProductionHeadroom,
  getMarketBlanketDemandProfile,
  getMarketTextileDemandProfile,
  getTextileGuildWorkPlan,
  getWardrobesPerPersonYear,
  settleTextileHouseholdDemand
} from "./textileDemand";
import { getLinenWardrobeShare } from "./textileHouseholdPolicy";

describe("textile household demand", () => {
  // The settlement cases count in one 4 kg wool wardrobe a person every four years, children and
  // poor households alike; the default wardrobes have their own case below.
  const FOUR_YEAR_WARDROBES = {
    ...DEFAULT_MARKET_SETTINGS,
    woolWardrobesPerAdultYear: 0.25,
    linenWardrobesPerAdultYear: 0,
    childWardrobeFactor: 1,
    poorWardrobeFactor: 1
  };
  beforeEach(() => {
    setMarketSettings(FOUR_YEAR_WARDROBES);
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    worldContext.populationRate = 1_000;
    worldContext.urbanization = 1;
    worldContext.grid = { cells: { temp: Int8Array.from([-2]) } } as typeof worldContext.grid;
    worldContext.pack = {
      burgs: [undefined, { i: 1, cell: 0, market: 1, population: 2, state: 1, removed: false }],
      states: [undefined, { i: 1, capital: 1 }],
      cells: {
        i: [0],
        g: Uint16Array.from([0]),
        h: Uint8Array.from([55]),
        pop: Float32Array.from([98])
      }
    } as unknown as PackedGraph;
    setMarketCellColumn(Uint16Array.from([1]));
    setGoods([
      { i: 0, name: "Wool", value: 2, tags: ["clothing"], unit: "bale", icon: "", color: "" },
      { i: 1, name: "Hemp", value: 1, tags: ["clothing"], unit: "bale", icon: "", color: "" },
      { i: 2, name: "Cotton", value: 2, tags: ["clothing"], unit: "bale", icon: "", color: "" },
      { i: 3, name: "Cloth", value: 15, tags: ["clothing"], unit: "wardrobe bolt", icon: "", color: "" },
      { i: 4, name: "Linen", value: 6, tags: ["clothing"], unit: "wardrobe bolt", icon: "", color: "" },
      {
        i: 5,
        name: "Garments",
        value: 20,
        tags: ["clothing"],
        unit: "wardrobe lot",
        icon: "",
        color: "",
        demandCoverage: { clothing: 1 }
      }
    ]);
    setBurgMarketLedgers([{ burgId: 1, marketId: 1, merchants: [], householdWealth: 100_000 }]);
    setMarkets([
      {
        i: 1,
        centerBurgId: 1,
        color: "#fff",
        foodLedger: { ruralHouseholdWealth: 100_000 } as FoodLedger,
        goods: {
          0: { stock: 60, price: 2 },
          1: { stock: 0, price: 1 },
          2: { stock: 0, price: 2 },
          3: { stock: 0, price: 15 },
          4: { stock: 0, price: 6 },
          5: { stock: 4, price: 20 }
        }
      }
    ]);
  });

  afterEach(() => {
    clearEconomyContext();
    setMarketSettings(DEFAULT_MARKET_SETTINGS);
  });

  it("derives wardrobe demand from an adult's wardrobes, the children and the poor, for urban and rural residents with a cold-climate multiplier", () => {
    setMarketSettings(DEFAULT_MARKET_SETTINGS);
    const profile = getMarketTextileDemandProfile(1);
    // 2 urban population points + 98 rural points, each worth 1,000 people = 100 market lots.
    expect(profile.populationLots).toBe(100);
    expect(profile.climateMultiplier).toBe(1.4);
    // An adult's 0.625 wool and 0.46 linen wardrobes; adults are 0.65 of the people and a child wears
    // 0.45 of theirs; the 0.6 untaxed by the town ale are poor and wear 0.4 of an ordinary household's.
    const wardrobes = (0.625 + 0.46) * (0.65 + 0.35 * 0.45) * (0.4 + 0.6 * 0.4);
    expect(getWardrobesPerPersonYear().total).toBeCloseTo(wardrobes, 8);
    expect(profile.annualDemand).toBeCloseTo(100 * wardrobes * 1.4, 6);
    expect(profile.monthlyDemand).toBeCloseTo((100 * wardrobes * 1.4) / 12, 6);
  });

  it("records household consumption separately from wholesale intake and retains unmet demand", () => {
    settleTextileHouseholdDemand();
    const market = getMarkets()[0];
    expect(market.goods[5].stock).toBeCloseTo(1.08, 2);
    expect(market.textileLedger).toMatchObject({
      householdConsumption: 2.92,
      unmetDemand: 0,
      cumulativeHouseholdConsumption: 2.92
    });

    const first = structuredClone(market.textileLedger!.settlementDiagnostics);
    expect(first!.buyers.reduce((sum, row) => sum + row.need, 0)).toBeCloseTo(
      getMarketTextileDemandProfile(1).monthlyDemand,
      10
    );
    market.goods[5].stock = 0.5;
    settleTextileHouseholdDemand();
    expect(market.textileLedger).toMatchObject({
      householdConsumption: 0.5,
      unmetDemand: 2.42,
      cumulativeUnmetDemand: 2.42
    });
    const rows = market.textileLedger!.settlementDiagnostics!.buyers;
    expect(rows.reduce((sum, row) => sum + row.stockGap, 0)).toBeGreaterThan(2);
    for (const row of rows)
      expect(
        row.priorityGap + row.budgetGap + row.stockGap + row.noPricedRouteGap + row.allocationOrRoundingGap
      ).toBeCloseTo(row.unmet, 10);
    expect(first!.buyers.reduce((sum, row) => sum + row.supplied, 0)).toBeCloseTo(
      getMarketTextileDemandProfile(1).monthlyDemand,
      2
    );
  });

  it("buys the wool and linen parts of the wardrobes from their own fibre, then linen for wool, never fine apparel", () => {
    // The shelves below are sized for 0.1125 wool and 0.0694 linen wardrobes a person.
    setMarketSettings({
      ...DEFAULT_MARKET_SETTINGS,
      woolWardrobesPerAdultYear: 0.45 / 4,
      linenWardrobesPerAdultYear: 0.15 / 2.16,
      childWardrobeFactor: 1,
      poorWardrobeFactor: 1
    });
    const garments = getGoods()[5];
    setGoods([
      ...getGoods(),
      { ...garments, i: 6, name: "Linen Garments" },
      { ...garments, i: 8, name: "Wool Garments" },
      { ...garments, i: 7, name: "Fine Wool Garments", demandCoverage: { luxury: 1 } }
    ]);
    const market = getMarkets()[0];
    market.goods[6] = { stock: 2, price: 10 };
    market.goods[8] = { stock: 0.5, price: 9 };
    market.goods[7] = { stock: 9, price: 30 };
    const demand = getMarketTextileDemandProfile(1).monthlyDemand;
    const linenPart = demand * getLinenWardrobeShare();
    // The unsold wool side beyond its part stops its own making, not the linen's.
    expect(getGarmentProductionHeadroom(market, [], { name: "Garments" })).toBe(0);
    expect(getGarmentProductionHeadroom(market, [], { name: "Linen Garments" })).toBeCloseTo(
      Math.max(0, linenPart - 2),
      10
    );
    market.goods[6].stock = 0;
    expect(getGarmentProductionHeadroom(market, [], { name: "Linen Garments" })).toBeCloseTo(linenPart, 10);
    market.goods[6].stock = 2;
    settleTextileHouseholdDemand();
    // The cheaper linen does not make the wool part while wool and cloth garments are on the shelf.
    expect(market.goods[6].stock).toBeCloseTo(2 - linenPart, 2);
    expect(market.goods[8].stock).toBe(0);
    expect(4 - market.goods[5].stock + 0.5).toBeCloseTo(demand - linenPart, 2);
    expect(market.goods[7].stock).toBe(9);
    // Without wool on the shelf, linen stands in for the wool part.
    market.goods[5].stock = 0;
    const linenLeft = market.goods[6].stock;
    settleTextileHouseholdDemand();
    expect(linenLeft - market.goods[6].stock).toBeCloseTo(Math.min(linenLeft, demand), 2);
    market.goods[6].stock = 0.5;
    // The month above left the town short; here a full set, so that the orders are the steady need.
    worldContext.pack.burgs[1]!.householdTextiles = undefined;
    const held = [0, 0, 0, 0, 0, 0.25];
    expect(getGarmentProductionHeadroom(market, held, { name: "Linen Garments" })).toBeCloseTo(demand - 0.75, 10);
    expect(getGarmentProductionHeadroom(market, held, { name: "Garments" })).toBeCloseTo(
      Math.min(demand - 0.75, demand - linenPart - 0.25),
      10
    );
  });

  it("buys the undyed part of the wool wardrobes undyed and the rest dyed, then each for the other", () => {
    const garments = getGoods()[5];
    // Only the two wool wardrobes: the plain Garments and the fibres stay off the shelf.
    setGoods([
      ...getGoods(),
      { ...garments, i: 8, name: "Wool Garments" },
      { ...garments, i: 10, name: "Undyed Wool Garments" }
    ]);
    const market = getMarkets()[0];
    market.goods[5] = { stock: 0, price: 20 };
    market.goods[8] = { stock: 100, price: 10 };
    market.goods[10] = { stock: 100, price: 9 };
    const demand = getMarketTextileDemandProfile(1).monthlyDemand;
    const undyedPart = demand * DEFAULT_MARKET_SETTINGS.undyedWoolWardrobeShare;
    settleTextileHouseholdDemand();
    // The cheaper undyed clothes make only the poorer households' part while dyed ones are on the shelf.
    expect(100 - market.goods[10].stock).toBeCloseTo(undyedPart, 2);
    expect(100 - market.goods[8].stock).toBeCloseTo(demand - undyedPart, 2);
    // Without dyed clothes, the undyed stand in for the whole wool part.
    market.goods[8].stock = 0;
    market.goods[10].stock = 100;
    settleTextileHouseholdDemand();
    expect(100 - market.goods[10].stock).toBeCloseTo(demand, 2);
  });

  it("dyes the set share of the linen clothes from the buyers' money, and leaves them undyed without dye", () => {
    const garments = getGoods()[5];
    setGoods([
      ...getGoods(),
      { ...garments, i: 6, name: "Linen Garments" },
      { ...garments, i: 7, name: "Woad", value: 4, tags: ["dye"], unit: "bag", demandCoverage: {} }
    ]);
    setMarketSettings({ ...FOUR_YEAR_WARDROBES, linenWardrobesPerAdultYear: 0.25, dyedLinenWardrobeShare: 0.5 });
    const market = getMarkets()[0];
    market.goods[5] = { stock: 0, price: 20 };
    market.goods[6] = { stock: 100, price: 10 };
    market.goods[7] = { stock: 100, price: 4 };
    market.clothUse = { 7: { month: 0, past: [] } };
    const wealth = () => getHouseholdWealth(1) + getRuralHouseholdWealth(market);
    const before = wealth();
    settleTextileHouseholdDemand();
    const worn = 100 - market.goods[6].stock;
    const used = 100 - market.goods[7].stock;
    expect(worn).toBeGreaterThan(0);
    // A tenth of the 2.4 t of cloth in a lot, 4 bags of 60 kg, for half the lots.
    expect(used / worn).toBeCloseTo(2, 2);
    expect(before - wealth()).toBeCloseTo(worn * 10 + used * 4, 6);
    // No dye on the shelf: the same clothes, and the want stands as the market's use of the month.
    market.goods[6].stock = 100;
    market.goods[7].stock = 0;
    const counted = market.clothUse[7].month;
    settleTextileHouseholdDemand();
    expect(100 - market.goods[6].stock).toBeCloseTo(worn, 1);
    expect(market.clothUse[7].month - counted).toBeGreaterThan(worn);
  });

  it("uses independent bedding ownership and cold-climate additions", () => {
    expect(getMarketBlanketDemandProfile(1).annualDemand).toBe(100);
    worldContext.grid.cells.temp[0] = 5;
    expect(getMarketBlanketDemandProfile(1).annualDemand).toBe(50);
    expect(getMarketTextileDemandProfile(1).annualDemand).toBe(25);
  });

  function addBlankets(): void {
    setGoods([...getGoods(), { ...getGoods()[5], i: 9, name: "Wool Blankets", value: 8, demandCoverage: {} }]);
    getMarkets()[0].goods[9] = { stock: 20, price: 8 };
  }

  it("pays for wardrobes and bedding from separate urban and rural purses into market cash", () => {
    addBlankets();
    const market = getMarkets()[0];
    const urbanBefore = getHouseholdWealth(1);
    const ruralBefore = getRuralHouseholdWealth(market);
    const cashBefore = market.marketTreasury?.balance ?? 0;
    const garmentsBefore = market.goods[5].stock;
    const blanketsBefore = market.goods[9].stock;
    settleTextileHouseholdDemand();
    const wardrobeCost = (garmentsBefore - market.goods[5].stock) * 20;
    const beddingCost = (blanketsBefore - market.goods[9].stock) * 8;
    const paid = urbanBefore - getHouseholdWealth(1) + ruralBefore - getRuralHouseholdWealth(market);
    expect(paid).toBeCloseTo(wardrobeCost + beddingCost, 8);
    expect(market.marketTreasury!.balance - cashBefore).toBeCloseTo(paid, 8);
    expect(market.blanketLedger!.ruralConsumption).toBeGreaterThan(0);
    expect(market.blanketLedger!.urbanConsumption).toBeGreaterThan(0);
    expect(market.blanketLedger!.householdConsumption).toBeCloseTo(getMarketBlanketDemandProfile(1).monthlyDemand, 2);
    expect(market.textileLedger!.householdConsumption).toBeCloseTo(getMarketTextileDemandProfile(1).monthlyDemand, 2);
  });

  it("does not manufacture or consume unpaid replacements or spend another population's cash", () => {
    addBlankets();
    const market = getMarkets()[0];
    setBurgMarketLedgers([{ burgId: 1, marketId: 1, merchants: [], householdWealth: 0 }]);
    market.foodLedger!.ruralHouseholdWealth = 0;
    expect(getAffordableTextileDemand(market, false)).toBe(0);
    expect(getAffordableTextileDemand(market, true)).toBe(0);
    expect(getGarmentProductionHeadroom(market, [], { name: "Garments" })).toBe(0);
    expect(getBlanketProductionHeadroom(market, 0)).toBe(0);
    settleTextileHouseholdDemand();
    expect(market.goods[5].stock).toBe(4);
    expect(market.goods[9].stock).toBe(20);
    expect(market.blanketLedger!.householdConsumption).toBe(0);
    for (const row of market.blanketLedger!.settlementDiagnostics!.buyers) {
      expect(row.budgetGap).toBeCloseTo(row.unmet, 10);
      expect(row.stockGap).toBe(0);
    }
    market.foodLedger!.ruralHouseholdWealth = 100_000;
    settleTextileHouseholdDemand();
    expect(market.textileLedger!.urbanConsumption).toBe(0);
    expect(market.blanketLedger!.urbanConsumption).toBe(0);
    expect(market.blanketLedger!.ruralConsumption).toBeGreaterThan(0);
  });

  it("shares one monthly cash allocation between clothing and bedding and preserves missing-goods reserves", () => {
    // The old rule: cash is held for the whole unmet wardrobe need, even with no wardrobes on the shelf.
    setMarketSettings({ ...FOUR_YEAR_WARDROBES, beddingCashReserve: "wardrobeNeed" });
    addBlankets();
    const market = getMarkets()[0];
    worldContext.pack.burgs[1]!.population = 0;
    market.foodLedger!.ruralHouseholdWealth = 100;
    const before = market.goods[9].stock;
    // The five-unit cash allocation cannot cover wardrobes; bedding has no paid order.
    expect(getAffordableTextileDemand(market, true)).toBe(0);
    market.goods[5].stock = 0;
    settleTextileHouseholdDemand();
    expect(market.goods[9].stock).toBe(before);
    expect(getRuralHouseholdWealth(market)).toBe(100);
    const bedding = market.blanketLedger!.settlementDiagnostics!.buyers[0];
    expect(bedding.priorityGap).toBeGreaterThan(0);
    expect(bedding.priorityGap + bedding.budgetGap).toBeCloseTo(bedding.unmet, 10);
    expect(bedding.stockGap).toBe(0);
    expect(bedding.constraints).toContain("priority");
    expect(bedding.constraints).toContain("budget");
    market.goods[5].stock = 10;
    settleTextileHouseholdDemand();
    expect(getRuralHouseholdWealth(market)).toBe(95);
    expect(market.goods[9].stock).toBe(before);
  });

  it("wears a town's set thin when it cannot buy, and asks for more once it can", () => {
    const market = getMarkets()[0];
    const burg = worldContext.pack.burgs[1]!;
    market.goods[5].stock = 0;
    settleTextileHouseholdDemand();
    expect(burg.householdTextiles?.clothes).toBeCloseTo(1 - 1 / 24, 5);
    // No blankets in this catalogue: nothing to hold, nothing to miss.
    expect(burg.householdTextiles?.blankets).toBe(1);

    market.goods[5].stock = 100;
    settleTextileHouseholdDemand();
    const town = market.textileLedger!.settlementDiagnostics!.buyers.find(row => row.burgId === 1)!;
    const farms = market.textileLedger!.settlementDiagnostics!.buyers.find(row => row.rural)!;
    expect(town.wanted).toBeCloseTo(town.need * (1 - 1 / 24 + 24 / 24 / 12), 6);
    expect(town.supplied).toBeGreaterThan(town.need);
    expect(farms.wanted).toBe(farms.need);
    expect(burg.householdTextiles!.clothes).toBeGreaterThan(1 - 1 / 24);
  });

  it("puts a town's food first, then clothes and blankets alike as far as the purse goes", () => {
    const market = getMarkets()[0];
    setGoods([
      ...getGoods(),
      { i: 6, name: "Wool Blankets", value: 20, tags: ["clothing"], unit: "lot", icon: "", color: "" },
      { i: 7, name: "Grain", value: 1, tags: ["stapleFood"], unit: "wain", icon: "", color: "" }
    ]);
    market.goods[7] = { stock: 0, price: 1 };
    const bought = (householdWealth: number) => {
      market.goods[5] = { stock: 100, price: 20 };
      market.goods[6] = { stock: 100, price: 20 };
      worldContext.pack.burgs[1]!.householdTextiles = undefined;
      setBurgMarketLedgers([{ burgId: 1, marketId: 1, merchants: [], householdWealth }]);
      settleTextileHouseholdDemand();
      const share = (ledger: typeof market.textileLedger) => {
        const town = ledger!.settlementDiagnostics!.buyers.find(buyer => buyer.burgId === 1)!;
        return town.supplied / town.need;
      };
      return { clothes: share(market.textileLedger), blankets: share(market.blanketLedger) };
    };
    const food = getBurgMonthlyFoodBill(worldContext.pack.burgs[1]!, market);
    expect(food).toBeGreaterThan(0);
    expect(bought(food)).toEqual({ clothes: 0, blankets: 0 });
    const some = bought(food + 1.5);
    expect(some.clothes).toBeGreaterThan(0.1);
    expect(some.clothes).toBeLessThan(0.9);
    expect(some.blankets).toBeCloseTo(some.clothes, 1);
    const enough = bought(food + 100);
    expect(enough.clothes).toBeCloseTo(1, 1);
    expect(enough.blankets).toBeCloseTo(1, 1);
  });

  it("lets money held for wardrobes that are not on the shelf buy bedding", () => {
    addBlankets();
    const market = getMarkets()[0];
    worldContext.pack.burgs[1]!.population = 0;
    market.foodLedger!.ruralHouseholdWealth = 100;
    market.goods[5].stock = 0;
    const before = market.goods[9].stock;
    settleTextileHouseholdDemand();
    expect(market.goods[9].stock).toBeLessThan(before);
    expect(market.blanketLedger!.settlementDiagnostics!.buyers[0].priorityGap).toBe(0);
  });

  it("allocates scarce bedding to both populations and preserves old cumulative ledgers", () => {
    addBlankets();
    const market = getMarkets()[0];
    market.goods[9].stock = 1;
    market.blanketLedger = {
      ...getMarketBlanketDemandProfile(1),
      householdConsumption: 0,
      unmetDemand: 0,
      cumulativeHouseholdConsumption: 2,
      cumulativeUnmetDemand: 3
    };
    settleTextileHouseholdDemand();
    expect(market.blanketLedger.householdConsumption).toBe(1);
    expect(market.blanketLedger.ruralConsumption).toBe(0.98);
    expect(market.blanketLedger.urbanConsumption).toBe(0.02);
    expect(market.blanketLedger.cumulativeHouseholdConsumption).toBe(3);
    expect(market.blanketLedger.cumulativeHouseholdSpending).toBe(8);
    expect(market.goods[9].stock).toBeCloseTo(0, 8);
  });

  it("admits a textile chapter only when three months of orders, fibre and margin support two workers", () => {
    const burg = worldContext.pack.burgs[1]!;
    expect(getTextileGuildWorkPlan(burg)).toMatchObject({ viable: true });

    getMarkets()[0].goods[0].stock = 1;
    expect(getTextileGuildWorkPlan(burg)).toMatchObject({ viable: false });
  });

  it("does not force a textile chapter into a market without viable work", () => {
    const market = getMarkets()[0];
    market.goods[0].stock = 1;
    GuildChapters.seedAfterGenerate();
    expect(getGuildChapters().some(chapter => chapter.domain === "textiles")).toBe(false);

    market.goods[0].stock = 60;
    GuildChapters.seedAfterGenerate();
    expect(getGuildChapters()).toContainEqual(expect.objectContaining({ burgId: 1, domain: "textiles" }));
  });

  describe("applyCalibration burg-size floor (docs/plan/craft-demand-calibration.md §2.0, PR 3)", () => {
    afterEach(() => setEconomyCalibrationState({ applyCalibration: false }));

    it("is numerically identical to the legacy points check at the default population rate", () => {
      setEconomyCalibrationState({ applyCalibration: true });
      const burg = worldContext.pack.burgs[1]!;
      expect(getTextileGuildWorkPlan(burg)).toMatchObject({ viable: true });
    });

    it("compares real labor people, not raw population points, once populationRate differs from 1000", () => {
      setEconomyCalibrationState({ applyCalibration: true });
      // 2 population points × 500 = 1000 real people — below MIN_TEXTILE_BURG_PEOPLE (2000), so
      // this burg is no longer viable even though its raw population-point count is unchanged.
      worldContext.populationRate = 500;
      const burg = worldContext.pack.burgs[1]!;
      expect(getTextileGuildWorkPlan(burg)).toMatchObject({ viable: false });
    });
  });
});
