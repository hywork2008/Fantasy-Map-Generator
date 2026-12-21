import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearEconomyContext,
  getGoods,
  getMarkets,
  getMineOperations,
  getMineralDeposits,
  initEconomyContext,
  setGoodCellColumn,
  setGoods,
  setMarketCellColumn,
  setMarkets,
  setMineOperations,
  setMineralDeposits
} from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import { setTechnologyProgressForTests } from "@/generators/technologyProgress";
import { DEFAULT_MARKET_SETTINGS, setMarketSettings } from "@/simulation/marketSettings";
import { setMineHaulageFreightEnabled } from "@/simulation/mineHaulageSettings";
import { type MineMonthObservation, setExtractionObserver } from "./extractionObserver";
import { Goods } from "./goods-generator";
import { Markets } from "./markets-generator";
import {
  ALLOY_SEPARATION_TECHNOLOGY,
  EXTRACTION_OUTPUT_PER_WORKER_IN_WAGE_YEARS,
  getMineDrainageFactor,
  getMineDrainageRequirement,
  getMineEmploymentPeople,
  getMineExtractionFactor,
  getMineHaul,
  getMineHaulagePerUnit,
  getMineHeadPriceRatio,
  getMineHiringPrices,
  getMineHiringShare,
  MINE_MIN_CREW_PEOPLE,
  MINE_MIN_HIRING_SHARE,
  MineOperations,
  recordHiringPrices,
  setWorksCrewCheck
} from "./mineOperations";
import { SmelterOreDemand } from "./smelterOreDemand";
import { getTransportCost } from "./tradeOpportunityEstimator";
import { TradeRoutePlanner } from "./tradeRoutePlanner";

describe("MineOperationsModule", () => {
  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    worldContext.pack = {
      burgs: [{ i: 1, cell: 0, x: 0, y: 0, market: 1 }],
      cells: {
        i: [0],
        p: [[0, 0]],
        h: Uint8Array.from([55]),
        r: Uint16Array.from([0]),
        routes: {}
      }
    } as unknown as PackedGraph;
    setGoods([
      { i: 1, name: "Lead Ore", tags: ["ore"], value: 3, unit: "wagon", icon: "lead", color: "#777" },
      { i: 2, name: "Silver Ore", tags: ["ore"], value: 20, unit: "bullion", icon: "silver", color: "#ccc" }
    ]);
    setMarkets([{ i: 1, centerBurgId: 1, color: "#111", goods: {} }]);
    setGoodCellColumn(new Uint16Array([0]));
    setMarketCellColumn(new Uint16Array([1]));
    Goods.sync();
    Markets.sync();
  });

  afterEach(() => {
    clearEconomyContext();
    setMineHaulageFreightEnabled(true);
    setMarketSettings(DEFAULT_MARKET_SETTINGS);
  });

  it("sizes a mine's crew by what its output pays for", () => {
    const yields = [
      { commodity: "lead" as const, reserveTons: 100, annualCapacityTons: 100 },
      { commodity: "silver" as const, reserveTons: 10, annualCapacityTons: 10 }
    ];
    const deposit = { yields, richness: 2, depth: "surface" as const, accessibility: 1 };
    // 100 × 3 + 10 × 20 = 500 a year, against a labourer's year of 1.5 × 0.43 grain at price 1.
    const wageYear = 1.5 * 0.43;
    expect(getMineEmploymentPeople(deposit)).toBeCloseTo(
      500 / (EXTRACTION_OUTPUT_PER_WORKER_IN_WAGE_YEARS * wageYear),
      4
    );
    expect(getMineEmploymentPeople({ ...deposit, yields: [{ ...yields[1], annualCapacityTons: 0.01 }] })).toBe(
      MINE_MIN_CREW_PEOPLE
    );
  });

  it("keeps its whole crew while ore sells at its worth, lays off in a glut, and stops when nothing sells", () => {
    setMarketSettings({ mineHiringBasis: "price" });
    const deposit = {
      yields: [
        { commodity: "lead" as const, reserveTons: 100, annualCapacityTons: 100 },
        { commodity: "silver" as const, reserveTons: 10, annualCapacityTons: 10 }
      ]
    };
    const market = getMarkets()[0];
    expect(getMineHiringShare({ marketId: 1 }, deposit)).toBe(1);

    // Lead (300 of the 500 output value) halves in price; silver keeps its worth: 0.7 of the crew.
    market.goods[1] = { stock: 0, price: 1.5 };
    market.goods[2] = { stock: 0, price: 20 };
    expect(getMineHiringShare({ marketId: 1 }, deposit)).toBeCloseTo(0.7, 6);

    // Silver at 0.4 of its worth still sells and keeps the pumping crew; unsold lead adds nothing.
    market.goods[1] = { stock: 0, price: 0.01 };
    market.goods[2] = { stock: 0, price: 8 };
    expect(getMineHiringShare({ marketId: 1 }, deposit)).toBe(MINE_MIN_HIRING_SHARE);

    market.goods[2] = { stock: 0, price: 0.01 };
    expect(getMineHiringShare({ marketId: 1 }, deposit)).toBe(0);
  });

  it("hires at the mean price of the last extractionHiringPriceMonths it recorded, not this month's", () => {
    setMarketSettings({ extractionHiringPriceMonths: 2, mineHiringBasis: "price" });
    const deposit = { yields: [{ commodity: "lead" as const, reserveTons: 100, annualCapacityTons: 100 }] };
    const market = getMarkets()[0];
    const mine: { marketId: number; priceRatioMonths?: Record<number, number[]> } = { marketId: 1 };
    // Lead is worth 3: the months fetch 0.1, 1 and 0.4 of its value, and only the last two are kept.
    for (const price of [0.3, 3, 1.2]) {
      market.goods[1] = { stock: 0, price };
      recordHiringPrices(mine, getMineHiringPrices(mine, deposit));
    }
    expect(mine.priceRatioMonths?.[1]).toHaveLength(2);
    expect(mine.priceRatioMonths?.[1][0]).toBeCloseTo(1, 9);
    expect(mine.priceRatioMonths?.[1][1]).toBeCloseTo(0.4, 9);

    // The market has fallen to its floor this month, but the crew is hired at the two months' mean, 0.7.
    market.goods[1] = { stock: 0, price: 0.03 };
    expect(getMineHiringShare(mine, deposit)).toBeCloseTo(0.7, 6);
    expect(getMineHiringShare({ marketId: 1 }, deposit)).toBe(0);
  });

  it("hires for ore by the months of demand its market holds, not its price (iron-supply.md §26.15)", () => {
    setMarketSettings({ mineHiringBasis: "stockMonths", mineHiringStockMonths: 2, mineHiringFloorStockMonths: 6 });
    const deposit = {
      yields: [
        { commodity: "lead" as const, reserveTons: 100, annualCapacityTons: 100 },
        { commodity: "silver" as const, reserveTons: 10, annualCapacityTons: 10 }
      ]
    };
    const market = getMarkets()[0];
    // Lead ore (300 of the 500 output value) at its worth but 12 months of demand in stock: down to the floor.
    // Silver ore at half its worth with none in stock keeps its whole share.
    market.goods[1] = { stock: 120, price: 3 };
    market.goods[2] = { stock: 0, price: 10 };
    market.rawGoodDemand = { 1: 10 };
    const mine = { marketId: 1 };
    expect(getMineHiringShare(mine, deposit)).toBeCloseTo((300 * 0.25 + 200) / 500, 6);
    // Furnaces that smelt 40 a month (they ask for twice that in stock) make it 3 months: the whole crew. The
    // pricing demand, which counts the Ore the trade took, no longer adds to it.
    SmelterOreDemand.update(new Map([[1, new Map([[1, [{ units: 80, pricePerUnit: 3 }]]])]]));
    expect(getMineHiringShare(mine, deposit)).toBeCloseTo((300 * (1 - 0.75 / 4) + 200) / 500, 6);
    SmelterOreDemand.clear();
    setMarketSettings({ mineHiringBasis: "price" });
    expect(getMineHiringShare(mine, deposit)).toBeCloseTo((300 + 200 * 0.5) / 500, 6);
  });

  it("caps its ore crew at the share its deposit's smelter hires (iron-supply.md §26.19)", () => {
    setMarketSettings({ mineHiringBasis: "smelterCap" });
    const deposit = {
      yields: [
        { commodity: "lead" as const, reserveTons: 100, annualCapacityTons: 100 },
        { commodity: "silver" as const, reserveTons: 10, annualCapacityTons: 10 }
      ]
    };
    const market = getMarkets()[0];
    // Both ores at their worth; the smelter hires 0.4 of its crew: the mine hires 0.4 of its own.
    market.goods[1] = { stock: 0, price: 3 };
    market.goods[2] = { stock: 0, price: 20 };
    const mine = { marketId: 1 };
    expect(getMineHiringShare(mine, deposit, 0.4)).toBeCloseTo(0.4, 6);
    // Below the cap the price decides, and without a smelter the price alone.
    market.goods[1] = { stock: 0, price: 1.5 };
    expect(getMineHiringShare(mine, deposit, 0.6)).toBeCloseTo((300 * 0.5 + 200 * 0.6) / 500, 6);
    expect(getMineHiringShare(mine, deposit)).toBeCloseTo((300 * 0.5 + 200) / 500, 6);
  });

  it("creates an accessible operation and supplies every co-product to its market", () => {
    // Precious metals are counted in kg on the market, reserves in tonnes (goodUnits.ts).
    getGoods()[1].unit = "kg";
    setMineralDeposits([
      {
        i: 1,
        districtId: 1,
        cell: 0,
        type: "polymetallicVein",
        primaryCommodity: "lead",
        commodities: ["lead", "silver"],
        yields: [
          { commodity: "lead", reserveTons: 100, annualCapacityTons: 120 },
          { commodity: "silver", reserveTons: 20, annualCapacityTons: 12 }
        ],
        richness: 2,
        depth: "surface",
        accessibility: 1,
        discovered: false,
        exhausted: false
      }
    ]);

    MineOperations.generate();
    MineOperations.produceMonth();

    expect(getMineOperations()).toHaveLength(1);
    expect(getMineralDeposits()[0].discovered).toBe(true);
    expect(getMineralDeposits()[0].yields[0].reserveTons).toBeLessThan(100);
    expect(getMarkets()[0].goods[1].stock).toBeGreaterThan(0);
    const silverTons = 20 - getMineralDeposits()[0].yields[1].reserveTons;
    expect(silverTons).toBeGreaterThan(0);
    expect(getMarkets()[0].goods[2].stock).toBeCloseTo(silverTons * 1000, 1);
  });

  it("reports each output's gate to the extraction observer without changing the month (shipyard-nails-supply.md §5)", () => {
    getGoods()[1].unit = "kg";
    setMineralDeposits([
      {
        i: 1,
        districtId: 1,
        cell: 0,
        type: "polymetallicVein",
        primaryCommodity: "lead",
        commodities: ["lead", "silver"],
        yields: [
          { commodity: "lead", reserveTons: 100, annualCapacityTons: 120 },
          { commodity: "silver", reserveTons: 20, annualCapacityTons: 12 }
        ],
        richness: 2,
        depth: "surface",
        accessibility: 1,
        discovered: false,
        exhausted: false
      }
    ]);
    MineOperations.generate();
    // Lead in a glut: its price a tenth of its worth.
    const goods = getMarkets()[0].goods;
    goods[1] ??= { stock: 0, price: 0 };
    goods[1].price = getGoods()[0].value * 0.1;
    const observed: MineMonthObservation[] = [];
    setExtractionObserver({ mine: observation => observed.push(observation) });
    try {
      MineOperations.produceMonth();
    } finally {
      setExtractionObserver(null);
    }
    expect(observed).toHaveLength(1);
    expect(observed[0].yields.map(entry => [entry.commodity, entry.gate])).toEqual([
      ["lead", "unsoldPrice"],
      ["silver", "ok"]
    ]);
    expect(observed[0].extractionFactor).toBeGreaterThan(0);
    expect(observed[0].factors?.accessibility).toBe(1);
  });

  it("keeps unclaimed deposits undiscovered when frontier market coverage reaches them", () => {
    const previousPattern = worldContext.options.initialSettlementPattern;
    worldContext.options.initialSettlementPattern = "frontier";
    worldContext.pack.cells.state = Uint16Array.from([0]);
    setMineralDeposits([
      {
        i: 1,
        districtId: 1,
        cell: 0,
        type: "bandedIron",
        primaryCommodity: "iron",
        commodities: ["iron"],
        yields: [{ commodity: "iron", reserveTons: 100, annualCapacityTons: 10 }],
        richness: 2,
        depth: "surface",
        accessibility: 1,
        discovered: false,
        exhausted: false
      }
    ]);

    try {
      MineOperations.generate();
      expect(getMineOperations()).toHaveLength(0);
      expect(getMineralDeposits()[0].discovered).toBe(false);
    } finally {
      worldContext.options.initialSettlementPattern = previousPattern;
    }
  });

  it("prefers river panning for a reachable placer-gold discovery", () => {
    worldContext.pack = {
      burgs: [],
      cells: {
        i: [0, 1, 2],
        p: [
          [0, 0],
          [1, 0],
          [2, 0]
        ],
        c: [[1], [0, 2], [1]],
        h: Uint8Array.from([40, 40, 55]),
        r: Uint16Array.from([7, 7, 0]),
        state: Uint16Array.from([1, 0, 0])
      }
    } as unknown as PackedGraph;
    setMineralDeposits([
      {
        i: 1,
        districtId: 1,
        cell: 1,
        type: "placer",
        primaryCommodity: "gold",
        commodities: ["gold"],
        yields: [{ commodity: "gold", reserveTons: 10, annualCapacityTons: 1 }],
        richness: 2,
        depth: "surface",
        accessibility: 0.5,
        discovered: false,
        exhausted: false
      },
      {
        i: 2,
        districtId: 2,
        cell: 2,
        type: "bandedIron",
        primaryCommodity: "iron",
        commodities: ["iron"],
        yields: [{ commodity: "iron", reserveTons: 100, annualCapacityTons: 10 }],
        richness: 5,
        depth: "deep",
        accessibility: 0.5,
        discovered: false,
        exhausted: false
      }
    ]);

    const result = MineOperations.prospectForState({
      stateId: 1,
      geography: 100,
      engineering: 0,
      surveyAdvantage: 0,
      random: () => 0
    });

    expect(result).toMatchObject({ discovered: true, cellId: 1, commodity: "gold", method: "riverPanning" });
    expect(getMineralDeposits()[0].discovered).toBe(true);
    expect(getMineralDeposits()[1].discovered).toBe(false);
  });

  it("does not survey through another State's territory", () => {
    worldContext.pack = {
      burgs: [],
      cells: {
        i: [0, 1, 2],
        p: [
          [0, 0],
          [1, 0],
          [2, 0]
        ],
        c: [[1], [0, 2], [1]],
        h: Uint8Array.from([40, 40, 40]),
        r: Uint16Array.from([3, 3, 3]),
        state: Uint16Array.from([1, 2, 0])
      }
    } as unknown as PackedGraph;
    setMineralDeposits([
      {
        i: 1,
        districtId: 1,
        cell: 2,
        type: "placer",
        primaryCommodity: "gold",
        commodities: ["gold"],
        yields: [{ commodity: "gold", reserveTons: 10, annualCapacityTons: 1 }],
        richness: 2,
        depth: "surface",
        accessibility: 0.5,
        discovered: false,
        exhausted: false
      }
    ]);

    expect(
      MineOperations.prospectForState({
        stateId: 1,
        geography: 100,
        engineering: 100,
        surveyAdvantage: 100,
        random: () => 0
      })
    ).toEqual({ discovered: false });
  });

  it("uses a magnetic anomaly for a sufficiently skilled engineering survey", () => {
    worldContext.pack = {
      burgs: [],
      cells: {
        i: [0, 1],
        p: [
          [0, 0],
          [1, 0]
        ],
        c: [[1], [0]],
        h: Uint8Array.from([55, 55]),
        r: Uint16Array.from([0, 0]),
        state: Uint16Array.from([1, 0])
      }
    } as unknown as PackedGraph;
    setMineralDeposits([
      {
        i: 1,
        districtId: 1,
        cell: 1,
        type: "bandedIron",
        primaryCommodity: "iron",
        commodities: ["iron"],
        yields: [{ commodity: "iron", reserveTons: 100, annualCapacityTons: 10 }],
        richness: 4,
        depth: "shallow",
        surveyEvidence: ["ironOxideOutcrop", "magneticAnomaly"],
        accessibility: 0.5,
        discovered: false,
        exhausted: false
      }
    ]);

    expect(
      MineOperations.prospectForState({
        stateId: 1,
        geography: 0,
        engineering: 80,
        surveyAdvantage: 0,
        random: () => 0
      })
    ).toMatchObject({ discovered: true, cellId: 1, commodity: "iron", method: "magneticSurvey" });
  });

  it("uses wetland signs for bog iron when Geography is stronger than Engineering", () => {
    worldContext.pack = {
      burgs: [],
      cells: {
        i: [0, 1],
        p: [
          [0, 0],
          [1, 0]
        ],
        c: [[1], [0]],
        h: Uint8Array.from([40, 35]),
        r: Uint16Array.from([0, 0]),
        state: Uint16Array.from([1, 0])
      }
    } as unknown as PackedGraph;
    setMineralDeposits([
      {
        i: 1,
        districtId: 1,
        cell: 1,
        type: "bogIron",
        primaryCommodity: "iron",
        commodities: ["iron"],
        yields: [{ commodity: "iron", reserveTons: 30, annualCapacityTons: 5 }],
        richness: 1,
        depth: "surface",
        surveyEvidence: ["bogIron"],
        accessibility: 0.5,
        discovered: false,
        exhausted: false
      }
    ]);

    expect(
      MineOperations.prospectForState({
        stateId: 1,
        geography: 100,
        engineering: 0,
        surveyAdvantage: 0,
        random: () => 0
      })
    ).toMatchObject({ discovered: true, cellId: 1, commodity: "iron", method: "wetlandSurvey" });
  });

  it("replenishes bog iron without marking the renewable deposit exhausted", () => {
    setGoods([{ i: 1, name: "Iron Ore", tags: ["ore"], value: 3, unit: "wagon", icon: "iron", color: "#777" }]);
    Goods.sync();
    Markets.sync();
    setMineralDeposits([
      {
        i: 1,
        districtId: 1,
        cell: 0,
        type: "bogIron",
        primaryCommodity: "iron",
        commodities: ["iron"],
        yields: [
          {
            commodity: "iron",
            reserveTons: 0,
            annualCapacityTons: 12,
            annualRechargeTons: 12,
            reserveCeilingTons: 36
          }
        ],
        richness: 1,
        depth: "surface",
        accessibility: 1,
        discovered: false,
        exhausted: false
      }
    ]);

    MineOperations.generate();
    MineOperations.produceMonth();

    expect(getMineralDeposits()[0].exhausted).toBe(false);
    expect(getMineOperations()[0].active).toBe(true);
    expect(getMarkets()[0].goods[1].stock).toBeGreaterThan(0);
  });

  it("exhausts a deposit instead of supplying it indefinitely", () => {
    setMineralDeposits([
      {
        i: 1,
        districtId: 1,
        cell: 0,
        type: "polymetallicVein",
        primaryCommodity: "lead",
        commodities: ["lead"],
        yields: [{ commodity: "lead", reserveTons: 0.1, annualCapacityTons: 120 }],
        richness: 1,
        depth: "surface",
        accessibility: 1,
        discovered: false,
        exhausted: false
      }
    ]);

    MineOperations.generate();
    MineOperations.produceMonth();
    const stockAfterExhaustion = getMarkets()[0].goods[1].stock;
    MineOperations.produceMonth();

    expect(getMineralDeposits()[0].exhausted).toBe(true);
    expect(getMineOperations()[0].active).toBe(false);
    expect(getMarkets()[0].goods[1].stock).toBe(stockAfterExhaustion);
  });

  it("keeps low-accessibility deposits hidden initially, then opens them through prospecting", () => {
    setMineralDeposits([
      {
        i: 1,
        districtId: 1,
        cell: 0,
        type: "polymetallicVein",
        primaryCommodity: "lead",
        commodities: ["lead"],
        yields: [{ commodity: "lead", reserveTons: 100, annualCapacityTons: 120 }],
        richness: 1,
        depth: "deep",
        accessibility: 0.35,
        discovered: false,
        exhausted: false
      }
    ]);

    MineOperations.generate();
    const result = MineOperations.prospect();

    expect(getMineOperations()).toHaveLength(1);
    expect(result.discovered).toBe(1);
    expect(getMineralDeposits()[0].discovered).toBe(true);
    expect(getMineOperations()[0]).toMatchObject({ technology: 1.1, drainage: 0.7, fuelAccess: 0.7 });
  });

  it("digs as much whatever the site's fuel: the furnace burns the fuel (docs/plan/iron-supply.md §16.5)", () => {
    const deposit = { richness: 1, depth: "surface" as const, accessibility: 0.6 };
    const crew = { workers: 100, technology: 1, toolsInvestmentStock: 0, drainage: 1 };

    setMineHaulageFreightEnabled(false);
    expect(getMineExtractionFactor({ ...crew, fuelAccess: 0.65 } as typeof crew, deposit)).toBeCloseTo(0.6, 5);
    expect(getMineExtractionFactor({ ...crew, fuelAccess: 1 } as typeof crew, deposit)).toBeCloseTo(0.6, 5);
  });

  it("digs whatever the site's accessibility and judges its ore net of the carting to town (iron-supply.md §21)", () => {
    setMarketSettings({ mineHiringBasis: "price" });
    worldContext.distanceScale = 1;
    worldContext.pack.burgs = [{ i: 0 }, { i: 1, cell: 0, x: 100, y: 0, market: 1 }] as never;
    const ore = getGoods()[0];
    const mine = { marketId: 1, burgId: 1, workers: 100, technology: 1, toolsInvestmentStock: 0, drainage: 1 };
    const deposit = {
      cell: 0,
      richness: 1,
      depth: "surface" as const,
      accessibility: 0.35,
      yields: [{ commodity: "lead", annualCapacityTons: 10, reserveTons: 100 }]
    } as never;

    expect(getMineExtractionFactor(mine, deposit)).toBe(1);
    expect(getMineHaul(mine, deposit).km).toBeCloseTo(100, 5);
    expect(getMineHeadPriceRatio(1, ore, { km: 100 })).toBeCloseTo(1 - getTransportCost(100, ore) / ore.value, 5);
    expect(getMineHiringShare(mine, deposit)).toBeLessThan(1);

    setMineHaulageFreightEnabled(false);
    expect(getMineExtractionFactor(mine, deposit)).toBeCloseTo(0.35, 5);
    expect(getMineHaul(mine, deposit).km).toBe(0);
    expect(getMineHiringShare(mine, deposit)).toBe(1);
  });

  it("carts a mining town's ore to the nearest other town of its market along the river lane (mineral-earth-composition.md Decision 10A)", () => {
    worldContext.distanceScale = 1;
    worldContext.pack.burgs = [
      { i: 0 },
      { i: 1, cell: 0, x: 0, y: 0, market: 1, group: "mining_town" },
      { i: 2, cell: 1, x: 0, y: 300, market: 1 },
      { i: 3, cell: 2, x: 0, y: 80, market: 1 },
      { i: 4, cell: 3, x: 0, y: 10, market: 1, group: "mining_town" },
      { i: 5, cell: 4, x: 0, y: 20, market: 2 }
    ] as never;
    setMarkets([{ i: 1, centerBurgId: 2, color: "#111", goods: {} }] as never);
    const ore = getGoods()[0];
    const mine = { marketId: 1, burgId: 1 };
    const deposit = { cell: 0 } as never;
    const river = vi.spyOn(TradeRoutePlanner, "findRoutePath").mockReturnValue({
      segments: [
        {
          type: "river",
          points: [
            [0, 0, 0],
            [0, 80, 2]
          ]
        }
      ]
    } as never);

    const haul = getMineHaul(mine, deposit);
    expect(river).toHaveBeenCalledWith(0, 2);
    expect(haul.km).toBeCloseTo(80, 5);
    expect(getMineHaulagePerUnit(ore, haul)).toBeLessThan(getTransportCost(80, ore));

    // A road sent round the hills: the pack train's straight way is cheaper (Decision 11A).
    river.mockReturnValue({
      segments: [
        {
          type: "land",
          points: [
            [0, 0, 0],
            [400, 0, 5],
            [0, 80, 2]
          ]
        }
      ]
    } as never);
    expect(getMineHaul(mine, deposit)).toEqual({ km: 80 });

    river.mockReturnValue(null);
    expect(getMineHaul(mine, deposit)).toEqual({ km: 80 });
    river.mockRestore();
  });

  it("reduces deep-mine output drainage in wet river cells while preserving legacy deposits", () => {
    const dryLegacyDeposit = { depth: "deep" as const };
    const wetRiverDeposit = { depth: "deep" as const, groundwaterPressure: 0.9 };
    const operation = { drainage: 0.7 };

    expect(getMineDrainageRequirement(dryLegacyDeposit)).toBe(1);
    expect(getMineDrainageFactor(operation, dryLegacyDeposit)).toBeCloseTo(0.7, 5);
    expect(getMineDrainageRequirement(wetRiverDeposit)).toBeGreaterThan(1);
    expect(getMineDrainageFactor(operation, wetRiverDeposit)).toBeLessThan(0.7);
  });

  it("reattaches an opened mine to the market that now covers its deposit and supplies that market", () => {
    worldContext.pack = {
      burgs: [{ i: 0 }, { i: 1, cell: 0, x: 0, y: 0, market: 1 }, { i: 2, cell: 1, x: 10, y: 0, market: 2 }],
      cells: {
        i: [0, 1],
        p: [
          [0, 0],
          [10, 0]
        ],
        h: Uint8Array.from([55, 55]),
        r: Uint16Array.from([0, 0]),
        routes: {}
      }
    } as unknown as PackedGraph;
    setGoods([{ i: 1, name: "Iron Ore", tags: ["ore"], value: 2, unit: "wagon", icon: "iron", color: "#777" }]);
    setMarkets([
      { i: 1, centerBurgId: 1, color: "#111", goods: {} },
      { i: 2, centerBurgId: 2, color: "#222", goods: {} }
    ]);
    setGoodCellColumn(new Uint16Array([0, 0]));
    setMarketCellColumn(new Uint16Array([1, 2]));
    Goods.sync();
    Markets.sync();
    setMineralDeposits([
      {
        i: 1,
        districtId: 1,
        cell: 1,
        type: "bandedIron",
        primaryCommodity: "iron",
        commodities: ["iron"],
        yields: [{ commodity: "iron", reserveTons: 100, annualCapacityTons: 120 }],
        richness: 2,
        depth: "surface",
        accessibility: 1,
        discovered: true,
        exhausted: false
      }
    ]);
    setMineOperations([
      {
        i: 1,
        depositId: 1,
        burgId: 1,
        marketId: 1,
        workers: 0,
        technology: 1,
        drainage: 1,
        fuelAccess: 1,
        annualOutputTons: {},
        active: true
      }
    ]);

    expect(MineOperations.reanchorOperations()).toBe(1);
    expect(getMineOperations()[0]).toEqual(
      expect.objectContaining({ burgId: 2, marketId: 2, workers: 16, active: true })
    );

    MineOperations.produceMonth();

    expect(getMarkets()[0].goods[1]).toBeUndefined();
    expect(getMarkets()[1].goods[1].stock).toBeGreaterThan(0);
  });

  it("keeps a mine with the market that crewed it while the market now covering its deposit cannot crew it", () => {
    const asked: number[] = [];
    setWorksCrewCheck(marketId => {
      asked.push(marketId);
      return false;
    });
    worldContext.pack = {
      burgs: [
        { i: 0 },
        {
          i: 1,
          cell: 0,
          x: 0,
          y: 0,
          market: 1,
          demographics: { children: 0, maleAdults: 50, femaleAdults: 50, elders: 0 }
        },
        {
          i: 2,
          cell: 1,
          x: 10,
          y: 0,
          market: 2,
          demographics: { children: 0, maleAdults: 0, femaleAdults: 0, elders: 0 }
        }
      ],
      cells: {
        i: [0, 1],
        p: [
          [0, 0],
          [10, 0]
        ],
        h: Uint8Array.from([55, 55]),
        r: Uint16Array.from([0, 0]),
        routes: {}
      }
    } as unknown as PackedGraph;
    setGoods([{ i: 1, name: "Iron Ore", tags: ["ore"], value: 2, unit: "wagon", icon: "iron", color: "#777" }]);
    setMarkets([
      { i: 1, centerBurgId: 1, color: "#111", goods: {} },
      { i: 2, centerBurgId: 2, color: "#222", goods: {} }
    ]);
    setGoodCellColumn(new Uint16Array([0, 0]));
    setMarketCellColumn(new Uint16Array([1, 2]));
    Goods.sync();
    Markets.sync();
    setMineralDeposits([
      {
        i: 1,
        districtId: 1,
        cell: 1,
        type: "bandedIron",
        primaryCommodity: "iron",
        commodities: ["iron"],
        yields: [{ commodity: "iron", reserveTons: 100, annualCapacityTons: 120 }],
        richness: 2,
        depth: "surface",
        accessibility: 1,
        discovered: true,
        exhausted: false
      }
    ]);
    setMineOperations([
      {
        i: 1,
        depositId: 1,
        burgId: 1,
        marketId: 1,
        workers: 16,
        technology: 1,
        drainage: 1,
        fuelAccess: 1,
        annualOutputTons: {},
        active: true
      }
    ]);

    expect(MineOperations.reanchorOperations()).toBe(0);
    setWorksCrewCheck(null);
    expect(asked).toEqual([2]);
    expect(getMineOperations()[0]).toEqual(expect.objectContaining({ burgId: 1, marketId: 1, workers: 16 }));
  });

  it("applies groundwater pressure to the monthly output of a deep mine", () => {
    setMineralDeposits([
      {
        i: 1,
        districtId: 1,
        cell: 0,
        type: "polymetallicVein",
        primaryCommodity: "lead",
        commodities: ["lead"],
        yields: [{ commodity: "lead", reserveTons: 100, annualCapacityTons: 120 }],
        richness: 1,
        depth: "deep",
        groundwaterPressure: 0.9,
        accessibility: 1,
        discovered: false,
        exhausted: false
      }
    ]);

    MineOperations.generate();
    MineOperations.produceMonth();

    // A dry deep mine's 0.5 drainage supplies 5 units/month from this 120/year deposit.
    expect(getMarkets()[0].goods[1].stock).toBeGreaterThan(0);
    expect(getMarkets()[0].goods[1].stock).toBeLessThan(5);
  });

  it("commissions a trail to the network for a disconnected deposit instead of leaving it stuck at base accessibility", () => {
    worldContext.pack = {
      burgs: [{ i: 0 }, { i: 1, cell: 1, x: 10, y: 0, state: 1, market: 1, feature: 1 }],
      cells: {
        c: [[1], [0]],
        h: Uint8Array.from([25, 25]),
        r: Uint16Array.from([0, 0]),
        biomeCode: [1, 1],
        p: [
          [0, 0],
          [10, 0]
        ],
        burg: [0, 1],
        f: [1, 1],
        state: [1, 1],
        routes: {}
      },
      routes: []
    } as unknown as PackedGraph;
    worldContext.biomesData = { habitability: [0, 100] } as unknown as typeof worldContext.biomesData;
    // Replacing worldContext.pack drops every economy slice beforeEach() set on the old pack
    // object (goods/markets/columns all live on the economy slice, keyed off the current
    // pack) — recreate what prospect() needs against the new fixture.
    setGoods([{ i: 1, name: "Iron Ore", tags: ["ore"], value: 3, unit: "wagon", icon: "iron", color: "#777" }]);
    setMarkets([{ i: 1, centerBurgId: 1, color: "#111", goods: {} }]);
    setGoodCellColumn(new Uint16Array([0, 0]));
    setMarketCellColumn(new Uint16Array([1, 1]));

    setMineralDeposits([
      {
        i: 1,
        districtId: 1,
        cell: 0,
        type: "polymetallicVein",
        primaryCommodity: "iron",
        commodities: ["iron"],
        yields: [{ commodity: "iron", reserveTons: 100, annualCapacityTons: 120 }],
        richness: 1,
        depth: "surface",
        accessibility: 0.35,
        discovered: false,
        exhausted: false
      }
    ]);

    expect(worldContext.pack.cells.routes[0]).toBeUndefined();

    const result = MineOperations.prospect();

    expect(result.connected).toBe(1);
    expect(worldContext.pack.cells.routes[0]).toBeDefined();
    // base 0.35 + the newly commissioned route's 0.25 — no river/haven in this fixture.
    expect(getMineralDeposits()[0].accessibility).toBeCloseTo(0.6, 5);
    expect(getMineOperations()).toHaveLength(1);
  });

  describe("iron in a State's own land (docs/plan/iron-supply.md §4)", () => {
    const setTwoCellState = (state: number[]) => {
      worldContext.pack = {
        burgs: [{ i: 0 }, { i: 1, cell: 1, x: 10, y: 0, state: 1, market: 1, feature: 1 }],
        cells: {
          i: [0, 1],
          c: [[1], [0]],
          h: Uint8Array.from([60, 25]),
          r: Uint16Array.from([0, 0]),
          biomeCode: [1, 1],
          p: [
            [0, 0],
            [10, 0]
          ],
          burg: [0, 1],
          f: [1, 1],
          state,
          routes: {}
        },
        routes: []
      } as unknown as PackedGraph;
      worldContext.biomesData = { habitability: [0, 100] } as unknown as typeof worldContext.biomesData;
      setGoods([{ i: 1, name: "Iron Ore", tags: ["ore"], value: 3, unit: "wagon", icon: "iron", color: "#777" }]);
      setMarkets([{ i: 1, centerBurgId: 1, color: "#111", goods: {} }]);
      setGoodCellColumn(new Uint16Array([0, 0]));
      setMarketCellColumn(new Uint16Array([1, 1]));
    };
    const ironDeposit = (depth: "surface" | "deep", surveyEvidence: ("ironOxideOutcrop" | "magneticAnomaly")[]) => ({
      i: 1,
      districtId: 1,
      cell: 0,
      type: "bandedIron" as const,
      primaryCommodity: "iron" as const,
      commodities: ["iron" as const],
      yields: [{ commodity: "iron" as const, reserveTons: 1000, annualCapacityTons: 180 }],
      richness: 1,
      depth,
      surveyEvidence,
      accessibility: 0.35,
      discovered: false,
      exhausted: false
    });

    it("opens an outcrop inside a State at generation, with a trail to the network", () => {
      setTwoCellState([1, 1]);
      setMineralDeposits([ironDeposit("surface", ["ironOxideOutcrop"])]);

      MineOperations.generate();

      expect(getMineOperations()).toHaveLength(1);
      expect(getMineralDeposits()[0].discovered).toBe(true);
      expect(worldContext.pack.cells.routes[0]).toBeDefined();
      expect(getMineralDeposits()[0].accessibility).toBeCloseTo(0.6, 5);
    });

    it("opens a copper outcrop inside a State at generation, as iron (mineral-earth-composition.md §4.2)", () => {
      setTwoCellState([1, 1]);
      setMineralDeposits([
        {
          ...ironDeposit("surface", []),
          type: "porphyry" as const,
          primaryCommodity: "copper" as const,
          commodities: ["copper" as const],
          yields: [{ commodity: "copper" as const, reserveTons: 500, annualCapacityTons: 5 }],
          surveyEvidence: ["copperOxideOutcrop" as const]
        }
      ]);

      MineOperations.generate();

      expect(getMineOperations()).toHaveLength(1);
      expect(worldContext.pack.cells.routes[0]).toBeDefined();
    });

    it("leaves an outcrop in unclaimed land and a deep deposit with no surface sign to the surveys", () => {
      setTwoCellState([0, 1]);
      setMineralDeposits([ironDeposit("surface", ["ironOxideOutcrop"])]);
      MineOperations.generate();
      expect(getMineOperations()).toHaveLength(0);

      setTwoCellState([1, 1]);
      setMineralDeposits([ironDeposit("deep", ["magneticAnomaly"])]);
      MineOperations.generate();
      expect(getMineOperations()).toHaveLength(0);
      expect(getMineralDeposits()[0].discovered).toBe(false);
    });

    it("surveys the State's own land and opens the find with a trail", () => {
      setTwoCellState([1, 1]);
      setMineralDeposits([ironDeposit("deep", [])]);

      const result = MineOperations.prospectForState({
        stateId: 1,
        geography: 100,
        engineering: 100,
        surveyAdvantage: 0,
        random: () => 0
      });
      expect(result).toMatchObject({ discovered: true, cellId: 0, commodity: "iron", method: "geologicalSurvey" });

      expect(MineOperations.openDiscoveredAccessibleOperations()).toBe(1);
      expect(worldContext.pack.cells.routes[0]).toBeDefined();
      expect(getMineralDeposits()[0].accessibility).toBeCloseTo(0.6, 5);
    });
  });

  it("digs a laterite as iron ore until its State adopts nickel separation (iron-supply.md §26.22)", () => {
    setGoods([
      { i: 1, name: "Iron Ore", tags: ["ore"], value: 2, unit: "wagon", icon: "iron", color: "#555" },
      { i: 2, name: "Nickel Ore", tags: ["ore"], value: 8, unit: "wagon", icon: "nickel", color: "#879" }
    ]);
    // getWorksStateId() reads the town at its id, 1.
    worldContext.pack.burgs[1] = { ...worldContext.pack.burgs[0], state: 1 } as never;
    const market = getMarkets()[0];
    market.goods = {};
    market.rawGoodDemand = { 1: 10, 2: 10 };
    setMineralDeposits([
      {
        i: 1,
        districtId: 1,
        cell: 0,
        type: "nickelLaterite",
        primaryCommodity: "nickel",
        commodities: ["nickel", "iron"],
        yields: [
          { commodity: "nickel", reserveTons: 500, annualCapacityTons: 12 },
          { commodity: "iron", reserveTons: 5000, annualCapacityTons: 240 }
        ],
        richness: 1,
        depth: "surface",
        accessibility: 1,
        discovered: false,
        exhausted: false
      }
    ]);
    MineOperations.generate();
    const [mine] = getMineOperations();
    const deposit = getMineralDeposits()[0];
    try {
      MineOperations.produceMonth();
      expect(market.goods[1]?.stock).toBeGreaterThan(0);
      expect(market.goods[2]?.stock ?? 0).toBe(0);
      expect(getMineHiringPrices(mine, deposit).map(price => price.goodId)).toEqual([1]);

      setTechnologyProgressForTests([
        { technologyId: ALLOY_SEPARATION_TECHNOLOGY, scope: "state", ownerId: 1, stage: "adopted", diffusion: 0 }
      ]);
      MineOperations.produceMonth();
      expect(market.goods[2]?.stock).toBeGreaterThan(0);
      expect(getMineHiringPrices(mine, deposit).map(price => price.goodId)).toEqual([2, 1]);
    } finally {
      setTechnologyProgressForTests([]);
    }
  });

  it("caps zero-demand modern minerals at a 1-unit discovery sample", () => {
    setGoods([{ i: 1, name: "Crude Oil", tags: ["mineral"], value: 5, unit: "barrel", icon: "oil", color: "#222" }]);
    const market = getMarkets()[0];
    market.goods = {};
    market.rawGoodDemand = { 1: 0 };
    setMineralDeposits([
      {
        i: 1,
        districtId: 1,
        cell: 0,
        type: "oilField",
        primaryCommodity: "crude oil",
        commodities: ["crude oil"],
        yields: [{ commodity: "crude oil", reserveTons: 500, annualCapacityTons: 120 }],
        richness: 1,
        depth: "surface",
        accessibility: 1,
        discovered: false,
        exhausted: false
      }
    ]);

    MineOperations.generate();
    MineOperations.produceMonth();
    expect(market.goods[1]?.stock).toBeCloseTo(1, 5);

    // Second month adds nothing while demand remains 0.
    MineOperations.produceMonth();
    expect(market.goods[1]?.stock).toBeCloseTo(1, 5);
  });
});
