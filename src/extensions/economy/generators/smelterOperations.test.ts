import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearEconomyContext,
  getMarkets,
  getMineralDeposits,
  getSmelterOperations,
  initEconomyContext,
  setGoods,
  setMarkets,
  setMineOperations,
  setMineralDeposits,
  setSmelterOperations
} from "@/extensions/economy/economyContext";
import { simulationContext, worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import { DEFAULT_MARKET_SETTINGS, setMarketSettings } from "@/simulation/marketSettings";
import { Goods } from "./goods-generator";
import { Markets } from "./markets-generator";
import { recordStockDemand } from "./mineOperations";
import {
  getCharcoalPerOreTon,
  getSmelterCrewPeople,
  getSmelterHiringShare,
  getSmelterRequiredWorkers,
  IRON_CHARCOAL_SACKS_PER_INGOT_TON,
  SmelterOperations
} from "./smelterOperations";
import { SmelterOreDemand } from "./smelterOreDemand";

/**
 * Charcoal sacks a tonne of iron ore burns (docs/plan/charcoal-value-1300.md, Decision 14A). The iron fixtures keep the
 * stories they told at one sack a tonne by scaling the charcoal: K times the sacks, each worth 1/K.
 */
const K = IRON_CHARCOAL_SACKS_PER_INGOT_TON * 0.8;

describe("SmelterOperationsModule", () => {
  beforeEach(() => {
    simulationContext.extensions = {};
    simulationContext.frontier.cellStages = new Uint8Array([0, 0]);
    initEconomyContext({ worldContext, simulationContext } as unknown as ExtensionAPI);
    worldContext.biomesData = { tags: [[], ["forest"]] } as typeof worldContext.biomesData;
    worldContext.pack = {
      burgs: [
        { i: 0, cell: 0, x: 0, y: 0, market: 0 },
        { i: 1, cell: 0, x: 0, y: 0, market: 1, state: 1 }
      ],
      states: [
        { i: 0, name: "Neutral" },
        { i: 1, name: "Test State", treasury: 10, supplyStrain: 0 }
      ],
      cells: {
        i: [0, 1],
        p: [
          [0, 0],
          [5, 0]
        ],
        c: [[1], [0]],
        biomeCode: Uint8Array.from([0, 1]),
        r: Uint16Array.from([0, 1]),
        state: Uint16Array.from([1, 1]),
        danger: Uint8Array.from([0, 0])
      }
    } as unknown as PackedGraph;
    setGoods([
      { i: 1, name: "Iron Ore", tags: ["ore"], value: 2, unit: "wagon", icon: "iron", color: "#777" },
      { i: 2, name: "Iron Ingot", tags: ["ingot"], value: 4, unit: "wagon", icon: "iron", color: "#777" },
      { i: 3, name: "Charcoal", tags: ["fuel"], value: 3 / K, unit: "sack", icon: "coal", color: "#333" },
      { i: 4, name: "Slag", tags: ["industrialWaste"], value: 0.5, unit: "wain", icon: "slag", color: "#444" }
    ]);
    setMarkets([
      {
        i: 1,
        centerBurgId: 1,
        color: "#111",
        goods: { 1: { stock: 20, price: 2 }, 3: { stock: 20 * K, price: 3 / K } }
      }
    ]);
    setMineralDeposits([
      {
        i: 1,
        districtId: 1,
        cell: 0,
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
        workers: 10,
        technology: 1,
        drainage: 1,
        fuelAccess: 1,
        annualOutputTons: {},
        active: true
      }
    ]);
    Goods.sync();
    Markets.sync();
  });

  afterEach(() => {
    clearEconomyContext();
    simulationContext.extensions = {};
    setMarketSettings(DEFAULT_MARKET_SETTINGS);
    vi.restoreAllMocks();
  });

  it("places a smelter at the neighboring river-and-forest site, then consumes Charcoal to refine Ore and produce Slag", () => {
    SmelterOperations.generate();

    expect(getSmelterOperations()).toEqual([
      expect.objectContaining({
        depositId: 1,
        cell: 1,
        burgId: 1,
        marketId: 1,
        waterPower: 1,
        fuelAccess: 1,
        annualCapacityTons: 120,
        smeltingYield: 0.8,
        securityInvestment: 0,
        active: true
      })
    ]);

    SmelterOperations.produceMonth();

    expect(getMarkets()[0].goods[1].stock).toBe(10);
    expect(getMarkets()[0].goods[2].stock).toBe(8);
    expect(getMarkets()[0].goods[3].stock).toBeCloseTo(10 * K, 3);
    expect(getMarkets()[0].goods[4].stock).toBe(2.5);
  });

  it("keeps the ore it draws when the charcoal bounds it and the draw rounds up", () => {
    // 7 sacks, half drawn: 3.5 / K t of ore, which the 0.0001 rounding of the draw takes up to 0.0413 t, asking for
    // 0.0022 sacks more than the 3.5 the market gives. That shortfall must not throw away the drawn ore.
    getMarkets()[0].goods[3].stock = 7;
    SmelterOperations.generate();

    SmelterOperations.produceMonth();

    expect(getMarkets()[0].goods[1].stock).toBeCloseTo(20 - 0.0413, 4);
    expect(getMarkets()[0].goods[2].stock).toBeCloseTo(0.0413 * 0.8, 4);
  });

  it("smelts its full capacity away from a forest when the market has the charcoal (iron-supply.md §26)", () => {
    SmelterOperations.generate();
    getSmelterOperations()[0].fuelAccess = 0.4;

    SmelterOperations.produceMonth();

    expect(getMarkets()[0].goods[1].stock).toBe(10);
    expect(getMarkets()[0].goods[2].stock).toBe(8);
  });

  it("smelts its full capacity without water power, worked by foot-blown hearths (iron-distribution.md §5 J-1.6)", () => {
    SmelterOperations.generate();
    const smelter = getSmelterOperations()[0];
    smelter.waterPower = 0.4;

    SmelterOperations.produceMonth();

    expect(getMarkets()[0].goods[1].stock).toBe(10);
    expect(getMarkets()[0].goods[2].stock).toBe(8);
    // 96 t of iron a year: 96 / 13.5 water-blown hearths or 96 / 2 foot-blown ones, four people each.
    const deposit = getMineralDeposits()[0];
    expect(getSmelterCrewPeople(smelter, deposit)).toBeCloseTo(192, 5);
    expect(getSmelterCrewPeople({ ...smelter, waterPower: 1 }, deposit)).toBeCloseTo((96 / 13.5) * 4, 5);
  });

  it("smelts precious-metal ore counted in kg with charcoal and slag per tonne", () => {
    setGoods([
      { i: 1, name: "Silver Ore", tags: ["ore"], value: 3.2, unit: "kg", icon: "silver", color: "#ccc" },
      { i: 2, name: "Silver Ingot", tags: ["ingot"], value: 5, unit: "kg", icon: "silver", color: "#ccc" },
      { i: 3, name: "Charcoal", tags: ["fuel"], value: 3, unit: "sack", icon: "coal", color: "#333" },
      { i: 4, name: "Slag", tags: ["industrialWaste"], value: 0.5, unit: "wain", icon: "slag", color: "#444" }
    ]);
    Goods.sync();
    getMineralDeposits()[0].yields = [{ commodity: "silver", reserveTons: 100, annualCapacityTons: 120 }];
    getMarkets()[0].goods[1] = { stock: 20000, price: 3.2 };
    SmelterOperations.generate();

    SmelterOperations.produceMonth();

    expect(getMarkets()[0].goods[1].stock).toBe(10000);
    expect(getMarkets()[0].goods[2].stock).toBe(8000);
    // Silver ore keeps one sack a tonne: 10 t burn 10 of the 20 K sacks.
    expect(getMarkets()[0].goods[3].stock).toBeCloseTo(20 * K - 10, 3);
    expect(getMarkets()[0].goods[4].stock).toBe(2.5);
  });

  it("leaves ore unsmelted while its ingot would not sell", () => {
    SmelterOperations.generate();
    getMarkets()[0].goods[2] = { stock: 50, price: 1 };

    SmelterOperations.produceMonth();

    expect(getMarkets()[0].goods[1].stock).toBe(20);
    expect(getMarkets()[0].goods[2].stock).toBe(50);
  });

  it("piles unsold lead smelted for its silver at the works and sells it once lead sells again", () => {
    setGoods([
      ...[
        { i: 1, name: "Lead Ore", value: 2 },
        { i: 2, name: "Lead Ingot", value: 4 },
        { i: 5, name: "Silver Ore", value: 20 },
        { i: 6, name: "Silver Ingot", value: 40 }
      ].map(good => ({
        ...good,
        tags: [good.name.endsWith("Ore") ? "ore" : "ingot"],
        unit: "wagon",
        icon: "",
        color: ""
      })),
      { i: 3, name: "Charcoal", tags: ["fuel"], value: 3, unit: "sack", icon: "coal", color: "#333" }
    ]);
    setMineralDeposits([
      {
        i: 1,
        districtId: 1,
        cell: 0,
        type: "galena",
        primaryCommodity: "lead",
        commodities: ["lead", "silver"],
        yields: [
          { commodity: "lead", reserveTons: 100, annualCapacityTons: 60 },
          { commodity: "silver", reserveTons: 100, annualCapacityTons: 60 }
        ],
        richness: 2,
        depth: "surface",
        accessibility: 1,
        discovered: true,
        exhausted: false
      }
    ]);
    setMarkets([
      {
        i: 1,
        centerBurgId: 1,
        color: "#111",
        goods: {
          1: { stock: 20, price: 2 },
          2: { stock: 0, price: 1 },
          3: { stock: 40, price: 3 },
          5: { stock: 20, price: 20 },
          6: { stock: 0, price: 40 }
        }
      }
    ]);
    Goods.sync();
    Markets.sync();
    SmelterOperations.generate();

    SmelterOperations.produceMonth();
    const market = getMarkets()[0];
    const smelter = getSmelterOperations()[0];
    expect(market.goods[1].stock).toBeLessThan(20);
    expect(market.goods[2].stock).toBe(0);
    expect(market.goods[6].stock).toBeGreaterThan(0);
    const held = smelter.heldIngots?.[2] ?? 0;
    expect(held).toBeGreaterThan(0);

    market.goods[2].price = 4;
    SmelterOperations.produceMonth();
    expect(smelter.heldIngots?.[2]).toBeUndefined();
    expect(market.goods[2].stock).toBeGreaterThan(held);
  });

  it("restaffs a smelter that follows its mine onto a newly founded market", () => {
    worldContext.pack = {
      burgs: [
        { i: 0, cell: 0, x: 0, y: 0, market: 0 },
        { i: 1, cell: 0, x: 0, y: 0, market: 1, state: 1 },
        { i: 2, cell: 1, x: 5, y: 0, market: 2, state: 1 }
      ],
      states: [
        { i: 0, name: "Neutral" },
        { i: 1, name: "Test State", treasury: 10, supplyStrain: 0 }
      ],
      cells: {
        i: [0, 1],
        p: [
          [0, 0],
          [5, 0]
        ],
        c: [[1], [0]],
        biomeCode: Uint8Array.from([0, 1]),
        r: Uint16Array.from([0, 1]),
        state: Uint16Array.from([1, 1]),
        danger: Uint8Array.from([0, 0])
      }
    } as unknown as PackedGraph;
    setMarkets([
      { i: 1, centerBurgId: 1, color: "#111", goods: { 1: { stock: 20, price: 2 }, 3: { stock: 20, price: 3 } } },
      { i: 2, centerBurgId: 2, color: "#222", goods: { 1: { stock: 20, price: 2 }, 3: { stock: 20, price: 3 } } }
    ]);
    setMineOperations([
      {
        i: 1,
        depositId: 1,
        burgId: 2,
        marketId: 2,
        workers: 16,
        technology: 1,
        drainage: 1,
        fuelAccess: 1,
        annualOutputTons: {},
        active: true
      }
    ]);
    setSmelterOperations([
      {
        i: 1,
        depositId: 1,
        cell: 0,
        burgId: 1,
        marketId: 1,
        waterPower: 0.4,
        fuelAccess: 0.4,
        technology: 1.1,
        toolsInvestmentStock: 0,
        smeltingYield: 0.8,
        annualCapacityTons: 120,
        workers: 0,
        securityInvestment: 0,
        lastSecurityUpkeep: 0,
        lastTheftLoss: 0,
        lastTheftRisk: 0,
        active: true
      }
    ]);
    Goods.sync();
    Markets.sync();

    SmelterOperations.generate();

    expect(getSmelterOperations()).toEqual([
      expect.objectContaining({
        depositId: 1,
        burgId: 2,
        marketId: 2,
        workers: getSmelterRequiredWorkers({ annualCapacityTons: 120 }),
        active: true
      })
    ]);
  });

  it("uses a practical workforce target for high-capacity deposits in small burgs", () => {
    expect(getSmelterRequiredWorkers({ annualCapacityTons: 120 })).toBeCloseTo(0.8, 5);
    expect(getSmelterRequiredWorkers({ annualCapacityTons: 900 })).toBeCloseTo(2.75, 5);
  });

  it("does not refine Ore without an available Charcoal reserve", () => {
    getMarkets()[0].goods[3].stock = 0;
    SmelterOperations.generate();

    SmelterOperations.produceMonth();

    expect(getMarkets()[0].goods[1].stock).toBe(20);
    expect(getMarkets()[0].goods[2]).toBeUndefined();
    expect(getMarkets()[0].goods[4]).toBeUndefined();
  });

  it("burns local forest into Charcoal when the market has none", () => {
    setGoods([
      { i: 1, name: "Iron Ore", tags: ["ore"], value: 2, unit: "wagon", icon: "iron", color: "#777" },
      { i: 2, name: "Iron Ingot", tags: ["ingot"], value: 4, unit: "wagon", icon: "iron", color: "#777" },
      {
        i: 3,
        name: "Charcoal",
        tags: ["fuel"],
        value: 3,
        unit: "sack",
        icon: "coal",
        color: "#333",
        recipes: [{ 5: 1.5 }]
      },
      { i: 4, name: "Slag", tags: ["industrialWaste"], value: 0.5, unit: "wain", icon: "slag", color: "#444" },
      { i: 5, name: "Wood", tags: ["fuel"], value: 1, unit: "log", icon: "wood", color: "#642" }
    ]);
    Goods.sync();
    getMarkets()[0].goods[3].stock = 0;
    worldContext.pack.cells.forestCover = Float32Array.from([0, 1]);
    worldContext.pack.cells.forestStock = Float32Array.from([0, 1]);
    worldContext.pack.cells.h = Uint8Array.from([30, 30]);
    worldContext.pack.cells.area = Float32Array.from([1, 1]);
    SmelterOperations.generate();

    SmelterOperations.produceMonth();

    expect(getMarkets()[0].goods[2].stock).toBeGreaterThan(0);
    expect(getMarkets()[0].goods[3].stock).toBeGreaterThan(0);
    expect(getMarkets()[0].goods[1].stock).toBeLessThan(20);
  });

  it("coals cordwood bought at its market when the furnace has no woods of its own", () => {
    setGoods([
      { i: 1, name: "Iron Ore", tags: ["ore"], value: 2, unit: "wagon", icon: "iron", color: "#777" },
      { i: 2, name: "Iron Ingot", tags: ["ingot"], value: 8, unit: "wagon", icon: "iron", color: "#777" },
      {
        i: 3,
        name: "Charcoal",
        tags: ["fuel"],
        value: 3,
        unit: "sack",
        icon: "coal",
        color: "#333",
        recipes: [{ 5: 1.5 }]
      },
      { i: 4, name: "Slag", tags: ["industrialWaste"], value: 0.5, unit: "wain", icon: "slag", color: "#444" },
      { i: 5, name: "Wood", tags: ["fuel"], value: 1, unit: "log", icon: "wood", color: "#642" }
    ]);
    Goods.sync();
    const market = getMarkets()[0];
    market.goods[3].stock = 0;
    market.goods[5] = { stock: 100, price: 1 };
    SmelterOperations.generate();
    getSmelterOperations()[0].fuelAccess = 0.4;

    SmelterOperations.produceMonth();

    expect(market.goods[5].stock).toBeLessThan(100);
    expect(market.goods[2].stock).toBeGreaterThan(0);
    expect(market.goods[1].stock).toBeLessThan(20);
  });

  it("burns each metal's 1300 charcoal, and the old sack a tonne while Charcoal is still worth 3", () => {
    const charcoalGood = (value: number) => ({
      i: 3,
      name: "Charcoal",
      tags: ["fuel"],
      value,
      unit: "sack",
      icon: "coal",
      color: "#333"
    });
    // Sacks a tonne of metal times the 0.8 yield (docs/plan/charcoal-value-1300.md §4.3.1).
    setGoods([charcoalGood(0.05)]);
    expect(getCharcoalPerOreTon("iron")).toBeCloseTo(84.8, 6);
    expect(getCharcoalPerOreTon("copper")).toBeCloseTo(400, 6);
    expect(getCharcoalPerOreTon("tin")).toBeCloseTo(48, 6);
    expect(getCharcoalPerOreTon("lead")).toBeCloseTo(5.6, 6);
    expect(getCharcoalPerOreTon("silver")).toBe(1);
    expect(getCharcoalPerOreTon("gold")).toBe(1);

    setGoods([charcoalGood(3)]);
    for (const commodity of ["iron", "copper", "tin", "lead", "silver"])
      expect(getCharcoalPerOreTon(commodity)).toBe(1);
  });

  describe("Ore stock the furnaces need (docs/plan/iron-supply.md §11.5)", () => {
    const oreUnits = () => SmelterOreDemand.getBids(1, 1).reduce((sum, bid) => sum + bid.units, 0);

    it("asks for a month of capacity over the share of the stock a furnace draws", () => {
      SmelterOperations.generate();

      // 120 t a year is 10 t a month; the furnace draws half the stock, so it needs 20 t on hand.
      expect(oreUnits()).toBeCloseTo(20, 5);
    });

    it("bounds the Ore by the charcoal the market can give", () => {
      getMarkets()[0].goods[3].stock = 4 * K;
      SmelterOperations.generate();

      // 4 K sacks, half burnt a month at K sacks a tonne: 2 t a month, 4 t on hand.
      expect(oreUnits()).toBeCloseTo(4, 5);
    });

    it("counts the cordwood the furnace may coal at its market", () => {
      setGoods([
        { i: 1, name: "Iron Ore", tags: ["ore"], value: 2, unit: "wagon", icon: "iron", color: "#777" },
        { i: 2, name: "Iron Ingot", tags: ["ingot"], value: 4, unit: "wagon", icon: "iron", color: "#777" },
        {
          i: 3,
          name: "Charcoal",
          tags: ["fuel"],
          value: 3 / K,
          unit: "sack",
          icon: "coal",
          color: "#333",
          recipes: [{ 5: 1.5 }]
        },
        { i: 5, name: "Wood", tags: ["fuel"], value: 1, unit: "log", icon: "wood", color: "#642" }
      ]);
      Goods.sync();
      const market = getMarkets()[0];
      market.goods[3].stock = 0;
      market.goods[5] = { stock: 6 * K, price: 1 };
      SmelterOperations.generate();

      // Half of 6 K logs coals 2 K sacks: 1 t a month, 2 t on hand.
      expect(oreUnits()).toBeCloseTo(2, 5);
    });

    it("bids what its Ingot fetches less the Charcoal, and the market asks for no more Ore than that buys", () => {
      getMarkets()[0].goods[2] = { stock: 5, price: 4 };
      SmelterOperations.generate();

      // Ingot 4 × yield 0.8, less K sacks of Charcoal at 3 / K a tonne of Ore: 0.2 a unit.
      expect(SmelterOreDemand.getBids(1, 1)).toEqual([{ units: 20, pricePerUnit: expect.closeTo(0.2, 5) }]);
      // At value 2 and stock 20, the price is 2 × (D + 5) / 25: it reaches 0.2 below any demand.
      expect(SmelterOreDemand.getAffordableDemand(1, 1, 20, 2)).toBe(0);
      // A dearer Ingot: 10 × 0.8 − 3 = 5 a unit. 2 × (D + 5) / 25 = 5 at D = 57.5, above the 20 asked.
      getMarkets()[0].goods[2].price = 10;
      SmelterOperations.recordOreDemand();
      expect(SmelterOreDemand.getAffordableDemand(1, 1, 20, 2)).toBeCloseTo(20, 5);
      // With 2 t in stock the price would pass 5 at D = 12.5: the furnace asks for no more.
      expect(SmelterOreDemand.getAffordableDemand(1, 1, 2, 2)).toBeCloseTo(12.5, 5);
    });

    it("asks its market for the cordwood it lacks, at what its ingots leave over the ore (iron-distribution.md §5 J-1.6)", () => {
      setGoods([
        { i: 1, name: "Iron Ore", tags: ["ore"], value: 2, unit: "wagon", icon: "iron", color: "#777" },
        { i: 2, name: "Iron Ingot", tags: ["ingot"], value: 8, unit: "wagon", icon: "iron", color: "#777" },
        {
          i: 3,
          name: "Charcoal",
          tags: ["fuel"],
          value: 3 / K,
          unit: "sack",
          icon: "coal",
          color: "#333",
          recipes: [{ 5: 1.5 }]
        },
        { i: 5, name: "Wood", tags: ["fuel"], value: 1, unit: "log", icon: "wood", color: "#642" }
      ]);
      Goods.sync();
      const market = getMarkets()[0];
      market.goods[2] = { stock: 5, price: 8 };
      market.goods[3].stock = 4 * K;
      market.goods[5] = { stock: 0, price: 1 };
      SmelterOperations.generate();
      getSmelterOperations()[0].fuelAccess = 0.4;
      SmelterOperations.recordOreDemand();

      // 10 t a month burns 10 K sacks; with half the stock drawn it keeps 20 K, of which the market has 4 K. The
      // other 16 K sacks are 24 K logs coaled a month, 48 K on hand. It pays (8 × 0.8 − 2) / (1.5 K) a log.
      expect(SmelterOreDemand.getBids(1, 5)).toEqual([
        { units: expect.closeTo(48 * K, 3), pricePerUnit: expect.closeTo(4.4 / (1.5 * K), 5) }
      ]);

      // A market with the charcoal asks for no Wood.
      market.goods[3].stock = 20 * K;
      SmelterOperations.recordOreDemand();
      expect(SmelterOreDemand.getBids(1, 5)).toEqual([]);
    });

    it("gives a chromite's iron only its own share of the furnace until chromium is parted (iron-supply.md §26.23)", () => {
      const deposit = getMineralDeposits()[0];
      deposit.type = "chromite";
      deposit.primaryCommodity = "chromium";
      deposit.commodities = ["chromium", "iron"];
      deposit.yields = [
        { commodity: "chromium", reserveTons: 100, annualCapacityTons: 80 },
        { commodity: "iron", reserveTons: 100, annualCapacityTons: 40 }
      ];
      SmelterOperations.generate();

      // Built for 120 t of ore a year; the 40 t of iron is a month of 3.3 t, 6.7 t on hand.
      expect(getSmelterOperations()[0].annualCapacityTons).toBe(120);
      expect(oreUnits()).toBeCloseTo(20 / 3, 5);
    });

    it("asks for no Ore where the furnace can coal nothing or its ingot does not sell", () => {
      getMarkets()[0].goods[3].stock = 0;
      SmelterOperations.generate();
      expect(SmelterOreDemand.getMarketIds()).toEqual([]);

      getMarkets()[0].goods[3].stock = 20 * K;
      getMarkets()[0].goods[2] = { stock: 50, price: 0.4 };
      SmelterOperations.recordOreDemand();
      expect(SmelterOreDemand.getMarketIds()).toEqual([]);
    });
  });

  it("requests a State-funded Charcoal reserve at an iron smelter serving military Ingot demand", () => {
    getMarkets()[0].goods[3].stock = 0;
    SmelterOperations.generate();

    expect(
      SmelterOperations.getStateMilitaryFuelDemands([{ stateId: 1, ingotGoodId: 2, requestedIngotUnits: 4 }])
    ).toEqual([
      {
        stateId: 1,
        destinationMarketId: 1,
        goodId: 3,
        // Four Ingots require five Ore at 80% yield. The smelter retains half its market stock,
        // so it needs 10 K Charcoal available to consume those five Ore.
        requestedUnits: expect.closeTo(10 * K, 5)
      }
    ]);
  });

  it("does not create a smelter for mines that produce only unsmelted fuel minerals", () => {
    setMineralDeposits([
      {
        i: 1,
        districtId: 1,
        cell: 0,
        type: "coalSeam",
        primaryCommodity: "coal",
        commodities: ["coal"],
        yields: [{ commodity: "coal", reserveTons: 100, annualCapacityTons: 120 }],
        richness: 2,
        depth: "surface",
        accessibility: 1,
        discovered: true,
        exhausted: false
      }
    ]);

    SmelterOperations.generate();

    expect(getSmelterOperations()).toEqual([]);
  });

  it("charges state-funded security and suppresses a guaranteed frontier theft roll", () => {
    worldContext.pack.cells.state = Uint16Array.from([0, 0]);
    worldContext.pack.cells.danger = Uint8Array.from([255, 255]);
    worldContext.pack.states[1].supplyStrain = 1;
    simulationContext.frontier.cellStages = new Uint8Array([0, 0]);
    SmelterOperations.generate();
    getSmelterOperations()[0].securityInvestment = 1;
    vi.spyOn(Math, "random").mockReturnValue(0);

    SmelterOperations.produceMonth();

    expect(worldContext.pack.states[1].treasury).toBe(8.7);
    expect(getSmelterOperations()[0]).toMatchObject({
      lastSecurityUpkeep: 1.3,
      lastTheftRisk: 0,
      lastTheftLoss: 0
    });
    expect(getMarkets()[0].goods[2].stock).toBe(8);
  });

  it("steals a bounded share of a newly refined batch in dangerous, unprotected frontier land", () => {
    worldContext.pack.cells.state = Uint16Array.from([0, 0]);
    worldContext.pack.cells.danger = Uint8Array.from([255, 255]);
    worldContext.pack.states[1].supplyStrain = 1;
    simulationContext.frontier.cellStages = new Uint8Array([0, 0]);
    SmelterOperations.generate();
    vi.spyOn(Math, "random").mockReturnValue(0);

    SmelterOperations.produceMonth();

    expect(getSmelterOperations()[0]).toMatchObject({
      lastSecurityUpkeep: 0,
      lastTheftRisk: 0.08,
      lastTheftLoss: 2
    });
    expect(getMarkets()[0].goods[2].stock).toBe(6);
  });

  it("cuts the crew of a furnace whose market piles ingots, not one whose market holds little (iron-supply.md §26.13)", () => {
    setMarketSettings({
      smelterHiringBasis: "stockMonths",
      smelterHiringStockMonths: 3,
      smelterHiringFloorStockMonths: 12,
      extractionHiringPriceMonths: 2
    });
    const deposit = getMineralDeposits()[0];
    const setIngots = (stock: number, demand: number, price: number) => {
      const market = getMarkets()[0];
      market.goods[2] = { stock, price };
      market.rawGoodDemand = { 2: demand };
    };
    // A pile of 24 months at a good price: hiring by price keeps the crew, hiring by stock cuts it to the floor.
    setIngots(240, 10, 4);
    const smelter = { marketId: 1 } as Parameters<typeof getSmelterHiringShare>[0];
    expect(getSmelterHiringShare(smelter, deposit)).toBe(0.25);
    setMarketSettings({ smelterHiringBasis: "price" });
    expect(getSmelterHiringShare(smelter, deposit)).toBe(1);
    setMarketSettings({ smelterHiringBasis: "stockMonths" });
    // Two months of stock at a low price keep the whole crew.
    setIngots(20, 10, 1.6);
    expect(getSmelterHiringShare(smelter, deposit)).toBe(1);
    // The review hires at the mean of the recorded months: (60 + 90) ÷ (10 + 10) = 7.5 months, half-way down.
    setIngots(60, 10, 4);
    recordStockDemand(smelter, [2]);
    setIngots(90, 10, 4);
    recordStockDemand(smelter, [2]);
    setIngots(0, 10, 4);
    expect(getSmelterHiringShare(smelter, deposit)).toBeCloseTo(0.625);
  });

  it("hires a porphyry's furnace for its silver by price, not for the copper its market piles (mineral-earth-composition.md Decision 15C)", () => {
    setMarketSettings({
      smelterHiringBasis: "stockMonths",
      smelterHiringStockMonths: 3,
      smelterHiringFloorStockMonths: 12
    });
    setGoods([
      { i: 5, name: "Copper Ingot", tags: ["ingot"], value: 35.2, unit: "wagon", icon: "copper", color: "#b73" },
      { i: 6, name: "Silver Ingot", tags: ["ingot"], value: 5, unit: "kg", icon: "silver", color: "#ccc" }
    ]);
    const market = getMarkets()[0];
    // Two years of copper in stock, the floor by stock months; silver at its value, with a pile of it too.
    market.goods[5] = { stock: 240, price: 35.2 };
    market.goods[6] = { stock: 50000, price: 5 };
    market.rawGoodDemand = { 5: 10, 6: 100 };
    const deposit = {
      yields: [
        { commodity: "copper", annualCapacityTons: 10.3 },
        { commodity: "silver", annualCapacityTons: 3 }
      ]
    } as Parameters<typeof getSmelterHiringShare>[1];
    const smelter = { marketId: 1 } as Parameters<typeof getSmelterHiringShare>[0];
    // Silver weighs 3 t × 1,000 kg × 5 = 15,000 against copper's 363: the crew follows silver's price.
    expect(getSmelterHiringShare(smelter, deposit)).toBeGreaterThan(0.95);
    market.goods[6] = { stock: 50000, price: 2.5 };
    expect(getSmelterHiringShare(smelter, deposit)).toBeCloseTo((15000 * 0.5 + 363 * 0.25) / 15363, 2);
  });
});
