import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearCharactersContext, initCharactersContext } from "@/extensions/characters/charactersContext";
import { setExportStagingLots } from "@/extensions/economy/context/trade";
import {
  clearEconomyContext,
  getBurgMarketLedgers,
  getBurgWholesaleInventories,
  getCaravans,
  getDeals,
  getGoods,
  getMarketCellColumn,
  getMarkets,
  getTransportReservations,
  initEconomyContext,
  setBurgMarketLedgers,
  setCaravans,
  setGoods,
  setMarketCellColumn,
  setMarkets,
  setMetallurgWorkOrders,
  setMineralDeposits,
  setMintLedgers,
  setSmelterOperations,
  setTransportReservations
} from "@/extensions/economy/economyContext";
import { setEconomyCalibrationState } from "@/extensions/economy/store/economyCalibrationState";
import { States, worldContext } from "@/extensions/hostCore";
import type { Burg, ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import { planSettlementLandUse } from "@/generators/settlementClearance";
import { DEFAULT_MARKET_SETTINGS, getMarketSettings, setMarketSettings } from "@/simulation/marketSettings";
import { MONEY_PRICE_CEILING, MONEY_PRICE_FLOOR } from "./currencySufficiency";
import { ExportStaging } from "./exportStaging";
import { FARMGATE_PRICE_SHARE } from "./foodProduction";
import { DEMAND_TARGET_FACTORS, type Good, Goods } from "./goods-generator";
import { type GoodFlowRecord, setGoodFlowObserver } from "./goodsBalanceLedger";
import { getCommercialRecipeByproducts, settleCellFreshFood } from "./markets/cellFreshFood";
import { isWartimeImportDemandGood, wartimeTradeReserveMultiplier } from "./markets/globalTradeOpportunities";
import { calculateGoodDemand, collectConsumerDemand, collectIndustrialDemand } from "./markets/marketDemand";
import { expandMarkets } from "./markets/marketTerritories";
import { keepHomeHoney, keepHomeWool } from "./markets/ruralIntake";
import { getWoolDealerRoom, getWoolIntakeCaps } from "./markets/woolTrade";
import { MarketsModule } from "./markets-generator";
import type { Caravan, Market, TradeRouteSegment, TransportReservation } from "./marketTypes";
import type { MetallurgWorkOrder } from "./metallurgWorkTypes";
import { applyPriceElasticity } from "./priceElasticity";
import { validateRetailInventory } from "./retailInventory";
import { getRuralHouseholdWealth } from "./ruralHouseholdWealth";
import {
  getShipwrightWagePerPersonMonth,
  type ShipwrightWagePayment,
  setShipwrightWageObserver
} from "./shipwrightWages";
import { ShipyardPriceDemand } from "./shipyardPriceDemand";
import { getTransportCost } from "./tradeOpportunityEstimator";
import { setTradeStageObserver } from "./tradeStageObserver";
import { getWardrobesPerPersonYear } from "./wardrobeNeeds";

vi.mock("./goods-generator", async importOriginal => {
  const actual = await importOriginal<typeof import("./goods-generator")>();
  return {
    ...actual,
    Goods: {
      getBiomesProduction: vi.fn(() => ({})),
      get: vi.fn((id: number) => actual.Goods.get(id)),
      // Real sync(), needed for tests whose recipes require Goods.get() to resolve an ingredient
      // (goodById is only rebuilt by sync(), matching how production code refreshes it).
      sync: vi.fn(() => actual.Goods.sync())
    }
  };
});

vi.mock("./production-utils", () => ({
  getRuralCellPopulation: vi.fn(() => 100),
  getRuralProductionContributions: vi.fn(() => []),
  getRuralLiveAnimalContributions: vi.fn(() => []),
  getSeasonalFoodProductionMultiplier: vi.fn(() => 1)
}));

describe("wartime trade demand (docs/plan/economy-coupling-audit.md L5)", () => {
  it("hoards military and essential goods, not luxury", () => {
    expect(isWartimeImportDemandGood({ name: "Arms", tags: ["military"], warEconomyType: "military" })).toBe(true);
    expect(isWartimeImportDemandGood({ name: "Grain", tags: ["food"], warEconomyType: "essential" })).toBe(true);
    expect(isWartimeImportDemandGood({ name: "Silk", tags: ["luxury"], warEconomyType: "luxury" })).toBe(false);
    expect(isWartimeImportDemandGood({ name: "Timber", tags: ["construction"] })).toBe(false);
  });

  it("scales the import reserve with warIntensity only for hoarded goods", () => {
    const arms = { name: "Arms", tags: ["military"], warEconomyType: "military" as const };
    expect(wartimeTradeReserveMultiplier(0, arms)).toBe(1);
    expect(wartimeTradeReserveMultiplier(2, arms)).toBe(2);
    expect(wartimeTradeReserveMultiplier(2, { name: "Silk", tags: ["luxury"], warEconomyType: "luxury" })).toBe(1);
  });
});

describe("MarketsModule", () => {
  it("keeps Wine pomace when cell-local grape processing supplies a market directly", () => {
    const wine = {
      recipes: [{ 7: 0.26, 8: 0.08 }],
      byproducts: [{ 9: 0.0572 }]
    };

    expect(getCommercialRecipeByproducts(wine, 7, 0.26, 411.24)).toEqual([{ goodId: 9, units: 23.522928 }]);
  });

  describe("buy logic and budget constraints", () => {
    let marketsModule: MarketsModule;
    afterEach(() => {
      clearEconomyContext();
      clearCharactersContext();
    });

    beforeEach(() => {
      const api = { worldContext } as unknown as ExtensionAPI;
      initEconomyContext(api);
      initCharactersContext(api);
      marketsModule = new MarketsModule();
      worldContext.graphWidth = 1000;
      worldContext.graphHeight = 800;
      worldContext.distanceScale = 1;
      worldContext.options = { gunpowderEraEnabled: true } as typeof worldContext.options;
      worldContext.nameBases = [{ i: 0, name: "Test", min: 3, max: 10, d: "", m: 0, b: "Anna,Bob,Carla,David,Erin" }];
      worldContext.pack = {
        characters: [],
        cultures: [{ i: 0, name: "Test culture", base: 0, shield: "" }],
        goods: [
          {
            i: 0,
            name: "Wheat",
            value: 10,
            tags: ["food"],
            unit: "unit",
            icon: "icon",
            color: "#fff",
            distribution: "1",
            recipes: [],
            demandCoverage: { food: 1 }
          }
        ],
        markets: [],
        burgs: [],
        deals: [],
        states: [{ i: 0, salesTax: 0 }]
      } as unknown as PackedGraph;
    });

    it.each([1, 100, 1000])("uses real people for cell-local Milk demand at populationRate=%s", populationRate => {
      setGoods([
        {
          i: 1,
          name: "Milk",
          tags: ["food", "freshFood"],
          value: 1,
          freshFood: {
            householdDemandPerPopulationMonth: 20 / 12,
            maxFreshHouseholdShare: 1,
            preservationLaborPerUnit: 0.08
          }
        }
      ] as Good[]);
      Goods.sync();
      worldContext.populationRate = populationRate;
      worldContext.urbanization = 1;
      worldContext.pack.cells = { i: [0], h: [30], pop: [100], state: [0] } as never;
      setMarketCellColumn(new Uint16Array([1]));
      const market = { i: 1, centerBurgId: 0, color: "#fff", goods: {} } as Market;
      setMarkets([market]);
      // biome-ignore lint/complexity/useLiteralKeys: source-cell integration fixture
      marketsModule["indexMarkets"]();
      settleCellFreshFood(
        marketsModule,
        marketsModule.ruralIntake,
        [{ cellId: 0, marketId: 1, collectionBurgId: 0, goodId: 1, monthlyUnits: [1000] }],
        0
      );
      expect(market.foodProcessingLedger?.Milk.householdConsumption).toBeCloseTo(
        (100 * populationRate * 20) / 12 / 1000,
        8
      );
    });

    it("leaves the farm families the honey they eat before the market buys any (docs/plan/wine-buyers.md §8)", () => {
      const honey = { i: 7, name: "Honey", tags: ["food"], value: 1.5 } as Good;
      const market = { i: 1, goods: {} } as Market;
      const flows: GoodFlowRecord[] = [];
      setGoodFlowObserver(flow => flows.push(flow));
      try {
        expect(keepHomeHoney(market, honey, 10, 4)).toEqual({ offered: 6, left: 0 });
        // At most half the take (`ruralHoneyEatShare`): the rest is sold.
        expect(keepHomeHoney(market, honey, 6, 4)).toEqual({ offered: 3, left: 1 });
        expect(keepHomeHoney(market, honey, 3, 0)).toEqual({ offered: 3, left: 0 });
      } finally {
        setGoodFlowObserver(null);
      }
      // Eaten off the market: in the yearly balance, but no use of the market's stock.
      expect(flows.map(flow => [flow.direction, flow.units, flow.offMarket])).toEqual([
        ["source", 4, true],
        ["sink", 4, true],
        ["source", 3, true],
        ["sink", 3, true]
      ]);
    });

    it.each(["Cider", "Perry"])("makes %s only from surplus fruit and shared repair material", drinkName => {
      const fruitName = drinkName === "Cider" ? "Apples" : "Pears";
      const goods = [
        {
          i: 1,
          name: fruitName,
          tags: ["food", "freshFood"],
          value: 0.7,
          freshFood: { householdDemandPerPopulationMonth: 0.0005, preservationLaborPerUnit: 0.05 }
        },
        { i: 2, name: drinkName, tags: ["food", "orchardDrink"], value: 2.4, recipes: [{ 1: 1.5, 3: 0.4 }] },
        { i: 3, name: "Barrels", tags: [], value: 1 },
        { i: 4, name: "Dried Fruits", tags: ["food", "preservedFood"], value: 14, recipes: [{ 1: 2.4 }] }
      ] as Good[];
      setGoods(goods);
      Goods.sync();
      worldContext.populationRate = 1;
      worldContext.urbanization = 1;
      worldContext.pack.cells = { i: [0, 1], h: [30, 30], pop: [100, 100], state: [1, 1] } as never;
      worldContext.pack.burgs = [{ i: 1, market: 1, population: 100 }] as Burg[];
      setMarketCellColumn(new Uint16Array([1, 1]));
      const market = { i: 1, centerBurgId: 1, color: "#fff", goods: { 3: { stock: 0.001, price: 1 } } } as Market;
      setMarkets([market]);
      // biome-ignore lint/complexity/useLiteralKeys: private access for the production integration fixture
      marketsModule["indexMarkets"]();
      const flows: { goodId: number; units: number }[] = [];
      setGoodFlowObserver(flow => {
        if (flow.category === "recipeInput") flows.push(flow);
      });
      try {
        settleCellFreshFood(
          marketsModule,
          marketsModule.ruralIntake,
          [0, 1].map(cellId => ({
            cellId,
            marketId: 1,
            collectionBurgId: 0,
            goodId: 1,
            monthlyUnits: [10]
          })),
          0
        );
      } finally {
        setGoodFlowObserver(null);
      }
      // Small batches must not round 2.5 litres into zero or duplicate the material across cells.
      expect(market.goods[2].stock).toBeCloseTo(0.0025, 12);
      expect(market.goods[3].stock).toBeCloseTo(0, 12);
      expect(flows).toEqual([expect.objectContaining({ goodId: 3, units: 0.001 })]);
      // The 200 orchard people first press their own year's drink (docs/plan/wine-buyers.md §8): 6 L of cider or 3 L of
      // perry an adult, which the market neither sells nor finds casks for.
      const ownLots = (200 * 0.65 * (drinkName === "Cider" ? 6 : 3)) / 1_000;
      expect(market.foodProcessingLedger?.[fruitName]?.processingConsumption).toBeCloseTo(
        0.3 + (ownLots + 0.0025) * 1.5
      );
      expect(market.foodProcessingLedger?.[fruitName]?.householdConsumption).toBeCloseTo(0.1);
      expect(market.foodProcessingLedger?.[drinkName]?.marketIntake).toBeCloseTo(0.0025);
      expect(market.returnableContainerLedger?.orchardCasks?.[drinkName]).toEqual({
        inService: 0.0025,
        returns: 0,
        replacement: 0.001
      });
    });

    it("sells conversion timber the market draws, burns the rest, and settles the receipt once", () => {
      getGoods()[0].name = "Wood";
      const market: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#fff",
        goods: { 0: { stock: 0, price: 10 } },
        // Smoothed draw 12 -> 10 after an empty month; six months of cover is 60 units.
        woodSupply: {
          monthKey: 0,
          ruralFuelDemand: 0,
          ruralFuelWood: 0,
          marketWood: 0,
          clearanceBurned: 0,
          stockAfterSupply: 0,
          smoothedDraw: 12
        }
      };
      marketsModule.marketById = [market, market];
      setMarkets([market]);
      worldContext.pack.cells = {
        i: new Uint16Array([0]),
        p: [[0, 0]],
        burg: new Uint16Array([1]),
        state: new Uint16Array([0]),
        h: new Uint8Array([50]),
        area: new Float32Array([1]),
        pop: new Float32Array([0])
      } as unknown as PackedGraph["cells"];
      worldContext.pack.burgs = [{ i: 0 }, { i: 1, cell: 0, x: 0, y: 0, market: 1 }] as Burg[];
      setMarketCellColumn(new Uint16Array([1]));
      const snapshot = planSettlementLandUse(
        [
          {
            id: 0,
            anchor: [0, 0],
            physicalLandAreaHa: 100,
            forestCover: 1,
            ruralPeople: 0,
            urbanPeople: 0,
            cultivableAreaHa: 80,
            yieldKgPerSownHa: 450
          }
        ],
        { seed: "receipt", year: 1 }
      );
      snapshot.conversionTimber = [
        // 100 ha at the default 150 m³/ha: coverage 0.08 is 120 Wood units.
        { id: "receipt:1:0", sourceCellId: 0, year: 1, coverage: 0.08, deliveredCoverage: 0 }
      ];
      worldContext.pack.landUse = snapshot;
      marketsModule.collectRuralProduction();
      expect(market.goods[0].stock).toBe(60);
      expect(market.woodSupply?.clearanceBurned).toBe(60);
      expect(snapshot.conversionTimber[0].deliveredCoverage).toBe(0.08);
      worldContext.pack.landUse = JSON.parse(JSON.stringify(snapshot));
      marketsModule.collectRuralProduction();
      expect(market.goods[0].stock).toBe(60);
      vi.clearAllMocks();
    });

    it("buy() should floor units, enforce min unit, and keep cost within budget", () => {
      const market1: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#ff0000",
        goods: { 0: { stock: 100, price: 10 } },
        marketTreasury: { balance: 0 }
      };
      marketsModule.marketById = [market1, market1];
      setMarkets([market1]);
      const burg: Burg = { i: 1, market: 1, treasury: 15 } as unknown as Burg;
      worldContext.pack.burgs = [{ i: 0 } as unknown as Burg, burg];
      const deal = marketsModule.buy({ burg, good: getGoods()[0], units: 5, budget: 15 });
      expect(deal).not.toBeNull();
      expect(deal!.units).toBe(1.36);
      expect(deal!.price).toBe(11);
      expect(deal!.units * deal!.price).toBeLessThanOrEqual(15);
      expect(market1.goods[0].stock).toBeCloseTo(100 - 1.36, 2);
      expect(market1.marketTreasury?.balance).toBeCloseTo(deal!.units * deal!.price, 2);
    });

    it("records an explicit live buyer and rejects assigning recipe inputs as live property", () => {
      const good = { ...getGoods()[0], name: "Pig", tags: ["liveAnimal", "food"] };
      setGoods([good]);
      const market: Market = { i: 1, centerBurgId: 1, color: "", goods: { [good.i]: { stock: 2, price: 1 } } };
      setMarkets([market]);
      marketsModule.sync();
      const burg = { i: 1, market: 1 } as Burg;
      const flows: GoodFlowRecord[] = [];
      setGoodFlowObserver(flow => flows.push(flow));
      expect(
        marketsModule.buy({ burg, good, units: 1, liveBuyerId: "burg:1", flow: { category: "recipeInput" } })
      ).toBeNull();
      expect(market.goods[good.i].stock).toBe(2);
      expect(marketsModule.buy({ burg, good, units: 1, liveBuyerId: "burg:1" })).not.toBeNull();
      expect(flows.at(-1)?.livestockBuyerId).toBe("burg:1");
      expect(market.goods[good.i].stock).toBe(1);
      setGoodFlowObserver(null);
    });

    it("buy() should return null if units floor below 0.01 due to low budget", () => {
      const market1: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#ff0000",
        goods: { 0: { stock: 100, price: 10 } }
      };
      marketsModule.marketById = [market1];
      setMarkets([market1]);
      const burg: Burg = { i: 1, market: 1, treasury: 0.05 } as unknown as Burg;
      worldContext.pack.burgs = [{ i: 0 } as unknown as Burg, burg];
      const deal = marketsModule.buy({ burg, good: getGoods()[0], units: 5, budget: 0.05 });
      expect(deal).toBeNull();
    });

    it("does not buy a gunpowder-era good while the era is disabled", () => {
      const market: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#ff0000",
        goods: { 0: { stock: 100, price: 10 } }
      };
      marketsModule.marketById = [market, market];
      setMarkets([market]);
      const burg: Burg = { i: 1, market: 1, treasury: 100 } as unknown as Burg;
      worldContext.pack.burgs = [{ i: 0 } as unknown as Burg, burg];
      getGoods()[0].name = "Gunpowder";
      worldContext.options.gunpowderEraEnabled = false;

      expect(marketsModule.buy({ burg, good: getGoods()[0], units: 5 })).toBeNull();
      expect(getDeals()).toEqual([]);
    });

    it("takes no recipe with an ingredient not yet known as an output's typical recipe for industrial demand", () => {
      // Soap's caustic-soda recipe before industrial alkali, here an unknown gunpowder-era good, once
      // cost tallow alone and took Soap's whole demand away from Potash (docs/plan/barilla-soap.md §3.4).
      setGoods([
        {
          i: 0,
          name: "Soap",
          tags: [],
          value: 6,
          recipes: [
            { 1: 1, 2: 0.3 },
            { 1: 1, 3: 0.15 }
          ]
        },
        { i: 1, name: "Tallow", tags: [], value: 2 },
        { i: 2, name: "Potash", tags: [], value: 0.9 },
        { i: 3, name: "Gunpowder", tags: [], value: 1 }
      ] as Good[]);
      Goods.sync();
      worldContext.options.gunpowderEraEnabled = false;
      setEconomyCalibrationState({ applyCalibration: true });
      try {
        const demand = collectIndustrialDemand(getGoods(), [0.01]);
        expect(demand[1]).toBeCloseTo(0.01, 9);
        expect(demand[2]).toBeCloseTo(0.003, 9);
        expect(demand[3] ?? 0).toBe(0);
      } finally {
        setEconomyCalibrationState({ applyCalibration: false });
      }
    });

    it("does not buy staple Grain off the food-ledger mirror", () => {
      const market: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#ff0000",
        goods: { 0: { stock: 100, price: 1 } }
      };
      marketsModule.marketById = [market, market];
      setMarkets([market]);
      const burg: Burg = { i: 1, market: 1, treasury: 100 } as unknown as Burg;
      worldContext.pack.burgs = [{ i: 0 } as unknown as Burg, burg];
      const grain = { ...getGoods()[0], tags: ["food", "stapleFood"] };

      expect(marketsModule.buy({ burg, good: grain, units: 5 })).toBeNull();
      expect(market.goods[0].stock).toBe(100);
      expect(getDeals()).toEqual([]);
    });

    it("runGlobalTrade() should transfer excess stock to importers", () => {
      const market1: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#ff0000",
        goods: { 0: { stock: 100, price: 5 } }
      };
      const market2: Market = {
        i: 2,
        centerBurgId: 2,
        color: "#00ff00",
        goods: { 0: { stock: 0, price: 20 } }
      };
      const burg1: Burg = { i: 1, x: 100, y: 100, population: 100, market: 1 } as unknown as Burg;
      const burg2: Burg = { i: 2, x: 200, y: 100, population: 100, market: 2 } as unknown as Burg;
      setMarkets([market1, market2]);
      worldContext.pack.burgs = [{ i: 0 } as unknown as Burg, burg1, burg2];
      marketsModule.marketById = [market1, market2];
      marketsModule.runGlobalTrade();
      expect(getDeals()).toHaveLength(1);
      // Goods remain in transit until the spawned caravan reaches the importer.
      expect(market2.goods[0].stock).toBe(0);
      expect(market1.goods[0].stock).toBeLessThan(100);
    });

    it("imports more military goods into a warIntensity=2 market than an otherwise identical peacetime market", () => {
      // Not "Arms": the households' arms add a trade demand of their own (ironwareTradeDemand.ts) that needs the cells.
      Object.assign(getGoods()[0], {
        name: "Spears",
        tags: ["military"],
        warEconomyType: "military",
        demandCoverage: { military: 1 }
      });
      Goods.sync();

      const exporter: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#ff0000",
        goods: { 0: { stock: 200, price: 5 } }
      };
      const peaceImporter: Market = {
        i: 2,
        centerBurgId: 2,
        color: "#00ff00",
        goods: { 0: { stock: 0, price: 20 } }
      };
      const warImporter: Market = {
        i: 3,
        centerBurgId: 3,
        color: "#0000ff",
        goods: { 0: { stock: 0, price: 20 } }
      };
      const burg1: Burg = { i: 1, x: 100, y: 100, population: 100, market: 1 } as unknown as Burg;
      const burg2: Burg = { i: 2, x: 200, y: 100, population: 100, market: 2 } as unknown as Burg;
      const burg3: Burg = { i: 3, x: 300, y: 100, population: 100, market: 3 } as unknown as Burg;
      setMarkets([exporter, peaceImporter, warImporter]);
      worldContext.pack.burgs = [{ i: 0 } as unknown as Burg, burg1, burg2, burg3];
      setBurgMarketLedgers([
        { burgId: 1, marketId: 1, merchants: [], warIntensity: 0 },
        { burgId: 2, marketId: 2, merchants: [], warIntensity: 0 },
        { burgId: 3, marketId: 3, merchants: [], warIntensity: 2 }
      ]);
      marketsModule.marketById = [undefined as unknown as Market, exporter, peaceImporter, warImporter];

      marketsModule.runGlobalTrade();

      const imported = (marketId: number) =>
        getDeals()
          .filter(deal => deal.sellerType === "market" && deal.buyerType === "market" && deal.buyer === marketId)
          .reduce((sum, deal) => sum + deal.units, 0);

      expect(imported(3)).toBeGreaterThan(imported(2));
      expect(imported(3)).toBeGreaterThan(0);
    });

    it("routes finished armory goods to a market with an outstanding State order", () => {
      Object.assign(getGoods()[0], {
        name: "Artillery",
        tags: ["military"],
        unit: "cannon",
        retailLotSize: 0.01,
        demandCoverage: {}
      });
      Goods.sync();

      const market1: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#ff0000",
        goods: { 0: { stock: 1, price: 5 } }
      };
      const market2: Market = {
        i: 2,
        centerBurgId: 2,
        color: "#00ff00",
        goods: { 0: { stock: 0, price: 200 } }
      };
      const burg1: Burg = { i: 1, x: 100, y: 100, population: 0, market: 1, state: 1 } as unknown as Burg;
      const burg2: Burg = { i: 2, x: 200, y: 100, population: 0, market: 2, state: 2 } as unknown as Burg;
      const order: MetallurgWorkOrder = {
        id: 1,
        ownerKind: "state",
        ownerId: 2,
        destinationMarketId: 2,
        productGoodId: 0,
        kind: "newBuild",
        recipeIndex: 0,
        requestedUnits: 0.2,
        completedUnits: 0,
        plannedWork: 0.2,
        completedWork: 0,
        materials: [],
        status: "queued",
        createdMonth: 0,
        updatedMonth: 0
      };

      setMarkets([market1, market2]);
      setMetallurgWorkOrders([order]);
      worldContext.pack.burgs = [{ i: 0 } as unknown as Burg, burg1, burg2];
      marketsModule.marketById = [market1, market2];

      marketsModule.runGlobalTrade();

      const deal = getDeals().find(
        candidate => candidate.good === 0 && candidate.seller === 1 && candidate.buyer === 2
      );
      expect(deal).toBeDefined();
      // The cycle's reserve (0.2 × 1.2) and the order's demand for the route's six days on the way
      // (docs/plan/iron-distribution.md §5 J-1.6 step 3, option R2): 0.24 + 0.2 × 6 / 30.
      expect(deal!.units).toBeCloseTo(0.28, 6);
      expect(market1.goods[0].stock).toBeCloseTo(0.72, 6);
    });

    it("speculates to the markets no ordinary opportunity of the good serves", () => {
      Object.assign(getGoods()[0], {
        name: "Artillery",
        tags: ["military"],
        unit: "cannon",
        retailLotSize: 0.01,
        demandCoverage: {}
      });
      Goods.sync();
      const market1: Market = { i: 1, centerBurgId: 1, color: "#ff0000", goods: { 0: { stock: 10, price: 5 } } };
      const market2: Market = { i: 2, centerBurgId: 2, color: "#00ff00", goods: { 0: { stock: 0, price: 200 } } };
      const market3: Market = { i: 3, centerBurgId: 3, color: "#0000ff", goods: { 0: { stock: 0, price: 200 } } };
      const burg1: Burg = { i: 1, x: 100, y: 100, population: 0, market: 1, state: 1 } as unknown as Burg;
      const burg2: Burg = { i: 2, x: 200, y: 100, population: 0, market: 2, state: 2 } as unknown as Burg;
      const burg3: Burg = { i: 3, x: 100, y: 200, population: 0, market: 3, state: 3 } as unknown as Burg;
      setMarkets([market1, market2, market3]);
      // Market 2's State order makes an ordinary opportunity; market 3 has none.
      setMetallurgWorkOrders([
        {
          id: 1,
          ownerKind: "state",
          ownerId: 2,
          destinationMarketId: 2,
          productGoodId: 0,
          kind: "newBuild",
          recipeIndex: 0,
          requestedUnits: 0.2,
          completedUnits: 0,
          plannedWork: 0.2,
          completedWork: 0,
          materials: [],
          status: "queued",
          createdMonth: 0,
          updatedMonth: 0
        }
      ]);
      worldContext.pack.burgs = [{ i: 0 } as unknown as Burg, burg1, burg2, burg3];
      marketsModule.marketById = [market1, market2, market3];
      const speculated: number[] = [];
      setTradeStageObserver(event => {
        if (event.stage === "speculative" && event.goodId === 0) speculated.push(event.importerId);
      });

      marketsModule.runGlobalTrade();
      setTradeStageObserver(null);

      // The ordinary deal to market 2 no longer stops the speculation to market 3 (docs/plan/iron-distribution.md
      // §5 J-1.6 step 3, option S1); none goes to market 2, which the ordinary opportunity serves.
      expect(
        getDeals().find(candidate => candidate.good === 0 && candidate.seller === 1 && candidate.buyer === 2)
      ).toBeDefined();
      expect(speculated).toEqual([3]);
    });

    it("orders less by the cargo already on the way to the importer", () => {
      Object.assign(getGoods()[0], {
        name: "Artillery",
        tags: ["military"],
        unit: "cannon",
        retailLotSize: 0.01,
        demandCoverage: {}
      });
      Goods.sync();
      const market1: Market = { i: 1, centerBurgId: 1, color: "#ff0000", goods: { 0: { stock: 1, price: 5 } } };
      const market2: Market = { i: 2, centerBurgId: 2, color: "#00ff00", goods: { 0: { stock: 0, price: 200 } } };
      const burg1: Burg = { i: 1, x: 100, y: 100, population: 0, market: 1, state: 1 } as unknown as Burg;
      const burg2: Burg = { i: 2, x: 200, y: 100, population: 0, market: 2, state: 2 } as unknown as Burg;
      setMarkets([market1, market2]);
      setMetallurgWorkOrders([
        {
          id: 1,
          ownerKind: "state",
          ownerId: 2,
          destinationMarketId: 2,
          productGoodId: 0,
          kind: "newBuild",
          recipeIndex: 0,
          requestedUnits: 0.2,
          completedUnits: 0,
          plannedWork: 0.2,
          completedWork: 0,
          materials: [],
          status: "queued",
          createdMonth: 0,
          updatedMonth: 0
        }
      ]);
      // Last month's cargo, booked for market 2 and waiting to load (docs/plan/iron-distribution.md §5 J-1.6 step 3,
      // option R1).
      setExportStagingLots([{ id: 1, marketId: 3, destinationMarketId: 2, goodId: 0, units: 0.1, unitCost: 5 }]);
      worldContext.pack.burgs = [{ i: 0 } as unknown as Burg, burg1, burg2];
      marketsModule.marketById = [market1, market2];

      marketsModule.runGlobalTrade();

      const deal = getDeals().find(
        candidate => candidate.good === 0 && candidate.seller === 1 && candidate.buyer === 2
      );
      expect(deal).toBeDefined();
      expect(deal!.units).toBeCloseTo(0.28 - 0.1, 6);
    });

    it("runGlobalTrade() should round liveAnimal ('head'-unit) goods to a whole-unit deal instead of fractioning them", () => {
      const liveAnimalGood = {
        ...getGoods()[0],
        i: 998,
        name: "Cats",
        tags: ["liveAnimal"],
        unit: "head"
      };
      worldContext.pack.goods = [...getGoods(), liveAnimalGood];

      const market1: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#ff0000",
        goods: { [liveAnimalGood.i]: { stock: 6.7, price: 5 } }
      };
      const market2: Market = {
        i: 2,
        centerBurgId: 2,
        color: "#00ff00",
        goods: { [liveAnimalGood.i]: { stock: 0, price: 20 } }
      };
      const burg1: Burg = { i: 1, x: 100, y: 100, population: 100, market: 1 } as unknown as Burg;
      const burg2: Burg = { i: 2, x: 200, y: 100, population: 100, market: 2 } as unknown as Burg;
      setMarkets([market1, market2]);
      worldContext.pack.burgs = [{ i: 0 } as unknown as Burg, burg1, burg2];
      marketsModule.marketById = [market1, market2];

      marketsModule.runGlobalTrade();

      const deal = getDeals().find(candidate => candidate.good === liveAnimalGood.i);
      expect(deal).toBeDefined();
      expect(Number.isInteger(deal!.units)).toBe(true);
      expect(deal!.units).toBeGreaterThan(0);
    });

    it("caches market routes until a market centre changes", () => {
      const market1: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#ff0000",
        goods: { 0: { stock: 100, price: 5 } }
      };
      const market2: Market = {
        i: 2,
        centerBurgId: 2,
        color: "#00ff00",
        goods: { 0: { stock: 0, price: 20 } }
      };
      const burg1: Burg = { i: 1, x: 100, y: 100, population: 100, market: 1 } as unknown as Burg;
      const burg2: Burg = { i: 2, x: 200, y: 100, population: 100, market: 2 } as unknown as Burg;
      setMarkets([market1, market2]);
      worldContext.pack.burgs = [{ i: 0 } as unknown as Burg, burg1, burg2];

      const getMarketTradeRoute = vi.spyOn(
        marketsModule.tradeRoutes as unknown as { getMarketTradeRoute(source: Burg, target: Burg): unknown },
        "getMarketTradeRoute"
      );

      marketsModule.runGlobalTrade();
      expect(getMarketTradeRoute).toHaveBeenCalledTimes(4); // every ordered pair, including self-pairs

      marketsModule.runGlobalTrade();
      expect(getMarketTradeRoute).toHaveBeenCalledTimes(4);

      burg2.x = 250;
      marketsModule.runGlobalTrade();
      expect(getMarketTradeRoute).toHaveBeenCalledTimes(8);
    });

    it("runGlobalTrade() should add exporter sales tax to landed cost and record it on the deal", () => {
      const market1: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#ff0000",
        goods: { 0: { stock: 100, price: 5 } }
      };
      const market2: Market = {
        i: 2,
        centerBurgId: 2,
        color: "#00ff00",
        goods: { 0: { stock: 0, price: 20 } }
      };
      const burg1: Burg = { i: 1, x: 100, y: 100, population: 100, market: 1, state: 1 } as unknown as Burg;
      const burg2: Burg = { i: 2, x: 200, y: 100, population: 100, market: 2, state: 2 } as unknown as Burg;
      setMarkets([market1, market2]);
      worldContext.pack.burgs = [{ i: 0 } as unknown as Burg, burg1, burg2];
      worldContext.pack.states = [
        { i: 0, salesTax: 0 },
        { i: 1, salesTax: 0.2 },
        { i: 2, salesTax: 0.1 }
      ] as unknown as PackedGraph["states"];
      marketsModule.marketById = [market1, market2];
      marketsModule.runGlobalTrade();

      const tradeDeal = getDeals().find(d => d.sellerType === "market" && d.seller === 1 && d.buyerType === "market");
      expect(tradeDeal).toBeDefined();
      expect(tradeDeal!.tax).toBeGreaterThan(0);
      expect(tradeDeal!.tax).toBeCloseTo(0.2 * 5 * tradeDeal!.units, 1);
      expect(tradeDeal!.price).toBeGreaterThan(5);
      expect(tradeDeal!.distance).toBe(100);
      expect(tradeDeal!.durationDays).toBeGreaterThanOrEqual(3);
      expect(tradeDeal!.accountingPeriodDays).toBe(7);
    });

    // docs/plan/economy-coupling-audit.md L10
    it("runGlobalTrade() should add the importer state's import duty to landed cost and record it on the deal", () => {
      const market1: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#ff0000",
        goods: { 0: { stock: 100, price: 5 } }
      };
      const market2: Market = {
        i: 2,
        centerBurgId: 2,
        color: "#00ff00",
        goods: { 0: { stock: 0, price: 20 } }
      };
      const burg1: Burg = { i: 1, x: 100, y: 100, population: 100, market: 1, state: 1 } as unknown as Burg;
      const burg2: Burg = { i: 2, x: 200, y: 100, population: 100, market: 2, state: 2 } as unknown as Burg;
      setMarkets([market1, market2]);
      worldContext.pack.burgs = [{ i: 0 } as unknown as Burg, burg1, burg2];
      worldContext.pack.states = [
        { i: 0, salesTax: 0 },
        { i: 1, salesTax: 0 },
        { i: 2, salesTax: 0, importDuty: 0.1 }
      ] as unknown as PackedGraph["states"];
      marketsModule.marketById = [market1, market2];
      marketsModule.runGlobalTrade();

      const tradeDeal = getDeals().find(d => d.sellerType === "market" && d.seller === 1 && d.buyerType === "market");
      expect(tradeDeal).toBeDefined();
      // Duty is on the importer's own stock price (20), not the exporter's: 0.1 * 20 = 2/unit.
      expect(tradeDeal!.importTax).toBeGreaterThan(0);
      expect(tradeDeal!.importTax).toBeCloseTo(0.1 * 20 * tradeDeal!.units, 1);
      // Exporter state 1 has salesTax 0, so the whole tax burden is state 2's import duty.
      expect(tradeDeal!.tax).toBe(0);
      expect(tradeDeal!.price).toBeGreaterThan(5);
    });

    it("runGlobalTrade() should not charge import duty on trade between two markets in the same state", () => {
      const market1: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#ff0000",
        goods: { 0: { stock: 100, price: 5 } }
      };
      const market2: Market = {
        i: 2,
        centerBurgId: 2,
        color: "#00ff00",
        goods: { 0: { stock: 0, price: 20 } }
      };
      const burg1: Burg = { i: 1, x: 100, y: 100, population: 100, market: 1, state: 1 } as unknown as Burg;
      const burg2: Burg = { i: 2, x: 200, y: 100, population: 100, market: 2, state: 1 } as unknown as Burg;
      setMarkets([market1, market2]);
      worldContext.pack.burgs = [{ i: 0 } as unknown as Burg, burg1, burg2];
      // Both markets belong to state 1 — its own importDuty must not tax its own internal trade.
      worldContext.pack.states = [
        { i: 0, salesTax: 0 },
        { i: 1, salesTax: 0, importDuty: 0.1 }
      ] as unknown as PackedGraph["states"];
      marketsModule.marketById = [market1, market2];
      marketsModule.runGlobalTrade();

      const tradeDeal = getDeals().find(d => d.sellerType === "market" && d.seller === 1 && d.buyerType === "market");
      expect(tradeDeal).toBeDefined();
      expect(tradeDeal!.importTax ?? 0).toBe(0);
    });

    it("initializeMarketPrices() prices markets with equal stock and people alike (arms-stockpile.md §9.13 H13)", () => {
      const market1: Market = { i: 1, centerBurgId: 1, color: "#ff0000", goods: { 0: { stock: 10, price: 10 } } };
      const market2: Market = { i: 2, centerBurgId: 2, color: "#00ff00", goods: { 0: { stock: 10, price: 10 } } };
      const burg1: Burg = { i: 1, population: 100, market: 1 } as unknown as Burg;
      const burg2: Burg = { i: 2, population: 100, market: 2 } as unknown as Burg;
      setMarkets([market1, market2]);
      worldContext.pack.burgs = [{ i: 0 } as unknown as Burg, burg1, burg2];

      marketsModule.initializeMarketPrices();

      // No fixed per-market bias is laid on the price after the pass.
      expect(market1.goods[0].price).toBe(market2.goods[0].price);
      expect(market1.goods[0].price).toBeGreaterThan(0);
      expect(market2.goods[0].price).toBeGreaterThan(0);
    });

    it("holds a market without iron works at what bringing ingots costs (arms-stockpile.md §9.13 H15)", () => {
      setGoods([{ i: 0, name: "Iron Ingot", tags: ["ingot", "metal"], value: 9.75, unit: "wagon" }] as Good[]);
      Goods.sync();
      const works: Market = { i: 1, centerBurgId: 1, color: "#111", goods: { 0: { stock: 20, price: 6 } } };
      const buyer: Market = { i: 2, centerBurgId: 2, color: "#222", goods: { 0: { stock: 40, price: 9.75 } } };
      setMarkets([works, buyer]);
      worldContext.pack.burgs = [
        { i: 0 } as unknown as Burg,
        { i: 1, market: 1 } as unknown as Burg,
        { i: 2, market: 2 } as unknown as Burg
      ];
      const segments: TradeRouteSegment[] = [
        {
          type: "land",
          points: [
            [0, 0],
            [500, 0]
          ]
        }
      ];
      const route = { distance: 500, distanceKm: 500, freightKm: 500, durationDays: 20, segments };
      vi.spyOn(marketsModule.tradeRoutes, "getCachedMarketTradeRoutes").mockReturnValue({ 1: { 2: route }, 2: {} });

      const floors = marketsModule.collectLandedCostFloors(getGoods(), new Map([[1, new Set(["iron ingot"])]]));
      const freight = getTransportCost(500, getGoods()[0], segments);
      expect(freight).toBeGreaterThan(0);
      // The works market's price plus the carriage; none for the works market itself.
      expect(floors.get(2)?.get(0)).toBeCloseTo(6 + freight, 6);
      expect(floors.get(1)).toBeUndefined();

      // A buyer with a glut is priced toward the floor, not toward a quarter of the value.
      const floor = 6 + freight;
      vi.spyOn(marketsModule, "collectLandedCostFloors").mockReturnValue(new Map([[2, new Map([[0, floor]])]]));
      setMarketSettings({ landedCostFloorMargin: 0 });
      marketsModule.initializeMarketPrices();
      expect(buyer.goods[0].price).toBeCloseTo(9.75 + (floor - 9.75) * 0.4, 1);

      // With a margin the floor is that much over the break-even, so the lot that keeps it stocked pays (H44).
      buyer.goods[0].price = 9.75;
      setMarketSettings({ landedCostFloorMargin: 0.5 });
      marketsModule.initializeMarketPrices();
      expect(buyer.goods[0].price).toBeCloseTo(9.75 + (floor * 1.5 - 9.75) * 0.4, 1);
      setMarketSettings({ landedCostFloorMargin: DEFAULT_MARKET_SETTINGS.landedCostFloorMargin });
    });

    it("prices Wood from the woodcutters' draw against six months of it in stock", () => {
      setGoods([{ ...getGoods()[0], name: "Wood", value: 1 }]);
      const priceAfterTwoYears = (stock: number) => {
        const market = {
          i: 1,
          centerBurgId: 1,
          color: "#fff",
          goods: { 0: { stock, price: 1 } },
          woodSupply: {
            monthKey: 0,
            ruralFuelDemand: 0,
            ruralFuelWood: 0,
            marketWood: 0,
            clearanceBurned: 0,
            stockAfterSupply: 0,
            smoothedDraw: 100
          }
        } as Market;
        setMarkets([market]);
        for (let month = 0; month < 24; month++) marketsModule.initializeMarketPrices();
        expect(market.rawGoodDemand?.[0]).toBe(100);
        return market.goods[0].price;
      };
      // Six months of a 100-unit draw prices Wood at its value; twelve months at about half.
      expect(priceAfterTwoYears(600)).toBeCloseTo(1, 1);
      expect(priceAfterTwoYears(1200)).toBeCloseTo(0.5, 1);
    });

    it("records the wax its market drew as its demand, so the farms' wax below its value is still bought", () => {
      // Beeswax has no distribution and no recipe: before, its demand record read 0 and a market whose
      // wax was below its value bought none of the farms' wax (docs/analytics/trade-direction-20261130.md §3.1).
      const wax = { ...getGoods()[0], name: "Beeswax", tags: ["ritual"], value: 9.7 };
      delete wax.distribution;
      setGoods([wax]);
      const market = {
        i: 1,
        centerBurgId: 1,
        color: "#fff",
        goods: { 0: { stock: 0, price: 9.7 } },
        rawProcessingUse: { 0: 7 }
      } as Market;
      setMarkets([market]);
      marketsModule.initializeMarketPrices();
      expect(market.rawGoodDemand?.[0]).toBe(7);
    });

    it("counts the ingots its trade shipped out in their demand only where a furnace pours them (iron-distribution.md §5 J1)", () => {
      const ingot = { ...getGoods()[0], name: "Iron Ingot", tags: ["ingot", "metal"], value: 8 };
      delete ingot.distribution;
      delete ingot.recipes;
      setGoods([ingot]);
      const market = (i: number) =>
        ({
          i,
          centerBurgId: 1,
          color: "#fff",
          goods: { 0: { stock: 25, price: 8 } },
          mineralExports: { 0: 15 }
        }) as Market;
      const smelting = market(1);
      const elsewhere = market(2);
      setMarkets([smelting, elsewhere]);
      setMineralDeposits([
        { i: 1, yields: [{ commodity: "iron", reserveTons: 100, annualCapacityTons: 12 }] } as never
      ]);
      setSmelterOperations([{ i: 1, depositId: 1, marketId: 1, active: true } as never]);
      marketsModule.initializeMarketPrices();
      // docs/plan/iron-supply.md §16.5: the furnace's market reads what went out as demand.
      expect(smelting.rawGoodDemand?.[0]).toBeGreaterThanOrEqual(15);
      expect(smelting.mineralExports).toEqual({});
      // A market that only passed ingots on does not.
      expect(elsewhere.rawGoodDemand?.[0]).toBeLessThan(15);
      expect(elsewhere.mineralExports).toEqual({});
    });

    it("records a demand for a farm crop with no cell distribution, so the market buys the crop it presses", () => {
      const olives = { ...getGoods()[0], name: "Olives", tags: ["food"], value: 1 };
      delete olives.distribution;
      delete olives.recipes;
      setGoods([olives]);
      const market = {
        i: 1,
        centerBurgId: 1,
        color: "#fff",
        goods: { 0: { stock: 0, price: 0.5 } },
        rawProcessingUse: { 0: 4 }
      } as Market;
      setMarkets([market]);
      marketsModule.initializeMarketPrices();
      expect(market.rawGoodDemand?.[0]).toBeGreaterThanOrEqual(4);
    });

    it("brings the price of a yearly crop down on years of stock, and lays in a year of it at any price", () => {
      const olives = { ...getGoods()[0], name: "Olives", tags: ["food"], value: 3 };
      delete olives.distribution;
      delete olives.recipes;
      setGoods([olives]);
      Goods.sync();
      const glutted = {
        i: 1,
        centerBurgId: 1,
        color: "#fff",
        goods: { 0: { stock: 5000, price: 9 } },
        rawProcessingUse: { 0: 4 }
      } as Market;
      setMarkets([glutted]);
      for (let month = 0; month < 12; month++) marketsModule.initializeMarketPrices();
      expect(glutted.goods[0].price).toBeLessThan(olives.value);
      // biome-ignore lint/complexity/useLiteralKeys: private access for testing
      const buy = (market: Market) => marketsModule.ruralIntake["buyRuralGood"](market, olives, market.goods[0], 1000);
      expect(buy(glutted)).toBe(0);
      for (const price of [1, 9]) {
        const short = { ...glutted, goods: { 0: { stock: 8, price } }, clothUse: {}, rawGoodDemand: { 0: 4 } };
        expect(buy(short)).toBeCloseTo(40, 6);
      }
    });

    it("reprices empty source-cell fruit quotes toward the farmgate reference", () => {
      const fruit = { ...getGoods()[0], name: "Apples", tags: ["food", "freshFood"], value: 0.7 };
      delete fruit.distribution;
      setGoods([fruit]);
      const market = { i: 1, centerBurgId: 1, color: "#fff", goods: { 0: { stock: 0, price: 2.1 } } } as Market;
      setMarkets([market]);
      for (let month = 0; month < 12; month++) marketsModule.initializeMarketPrices();
      expect(market.goods[0].price).toBeLessThan(1);
      expect(market.goods[0].stock).toBe(0);
    });

    it("initializeMarketPrices() should leave stapleFood-tagged goods' price untouched", () => {
      const grain = {
        i: 1,
        name: "Grain",
        value: 1,
        tags: ["food", "stapleFood"],
        unit: "wain",
        icon: "icon",
        color: "#fff",
        distribution: "1",
        recipes: []
      };
      worldContext.pack = { ...worldContext.pack, goods: [...getGoods(), grain] } as unknown as PackedGraph;

      const market1: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#ff0000",
        goods: { 0: { stock: 10, price: 10 }, 1: { stock: 500, price: 1.23 } }
      };
      const burg1: Burg = { i: 1, population: 100, market: 1 } as unknown as Burg;
      setMarkets([market1]);
      worldContext.pack.burgs = [{ i: 0 } as unknown as Burg, burg1];

      marketsModule.initializeMarketPrices();

      expect(market1.goods[grain.i].price).toBe(1.23);
    });

    it("initializeMarketPrices() should compress a manufactured good's markup toward cost when oversupplied, and set costBasis", () => {
      const bread = {
        i: 1,
        name: "Bread",
        value: 20,
        tags: [],
        unit: "loaf",
        icon: "icon",
        color: "#fff",
        recipes: [{ 0: 1 }],
        demandCoverage: { utilities: 1 }
      };
      worldContext.pack = { ...worldContext.pack, goods: [...getGoods(), bread] } as unknown as PackedGraph;
      Goods.sync();

      const scarceMarket: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#ff0000",
        goods: { 0: { stock: 10, price: 10 }, 1: { stock: 1, price: 20 } }
      };
      const glutMarket: Market = {
        i: 2,
        centerBurgId: 2,
        color: "#00ff00",
        goods: { 0: { stock: 10, price: 10 }, 1: { stock: 1000, price: 20 } }
      };
      const burg1: Burg = { i: 1, population: 100, market: 1 } as unknown as Burg;
      const burg2: Burg = { i: 2, population: 100, market: 2 } as unknown as Burg;
      setMarkets([scarceMarket, glutMarket]);
      worldContext.pack.burgs = [{ i: 0 } as unknown as Burg, burg1, burg2];

      marketsModule.initializeMarketPrices();

      const scarcePrice = scarceMarket.goods[bread.i].price;
      const glutPrice = glutMarket.goods[bread.i].price;
      const costBasis = glutMarket.goods[bread.i].costBasis;

      // Flooding a market with an already-manufactured good pulls its price down toward the
      // ingredient cost basis (compressed markup), while a scarce market keeps a fuller markup.
      expect(costBasis).toBeGreaterThan(0);
      expect(scarcePrice).toBeGreaterThan(glutPrice);
      expect(glutPrice - costBasis!).toBeLessThan(scarcePrice - costBasis!);
    });

    it("prices a yard material from the yards' coming month on an empty stock (shipyard-material-pricing.md)", () => {
      const ropes = {
        i: 1,
        name: "Ropes",
        value: 6,
        tags: [],
        unit: "coil",
        icon: "icon",
        color: "#fff",
        recipes: [{ 0: 1 }]
      };
      worldContext.pack = { ...worldContext.pack, goods: [...getGoods(), ropes] } as unknown as PackedGraph;
      Goods.sync();
      const yardMarket: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#ff0000",
        goods: { 0: { stock: 10, price: 1 }, 1: { stock: 0, price: 6 } }
      };
      const otherMarket: Market = {
        i: 2,
        centerBurgId: 2,
        color: "#00ff00",
        goods: { 0: { stock: 10, price: 1 }, 1: { stock: 0, price: 6 } }
      };
      setMarkets([yardMarket, otherMarket]);
      worldContext.pack.burgs = [
        { i: 0 } as unknown as Burg,
        { i: 1, population: 100, market: 1 } as unknown as Burg,
        { i: 2, population: 100, market: 2 } as unknown as Burg
      ];
      // A merchant yard with three months of work holding 7.5 coils: 2.5 coils a month.
      ShipyardPriceDemand.update(
        [],
        [
          {
            burgId: 1,
            stateId: 0,
            marketId: 1,
            workPoints: 7.5,
            workPointsPerYear: 30,
            materials: { Wood: 0, Sails: 0, Ropes: 7.5, Tar: 0 }
          }
        ]
      );

      try {
        marketsModule.initializeMarketPrices();
      } finally {
        ShipyardPriceDemand.clear();
      }

      expect(yardMarket.goods[1].price).toBeGreaterThan(otherMarket.goods[1].price);
    });

    it("relaxes prices toward the demand/stock target instead of snapping (L1)", () => {
      const spice = {
        i: 1,
        name: "Spice",
        value: 10,
        tags: [],
        unit: "sack",
        icon: "icon",
        color: "#fff",
        distribution: "1",
        recipes: [],
        demandCoverage: { utilities: 1 },
        priceElasticity: 0
      };
      worldContext.pack = { ...worldContext.pack, goods: [...getGoods(), spice] } as unknown as PackedGraph;
      Goods.sync();

      const market: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#ff0000",
        goods: { 1: { stock: 0, price: 10 } }
      };
      setMarkets([market]);
      worldContext.pack.burgs = [{ i: 0 } as unknown as Burg, { i: 1, population: 100, market: 1 } as unknown as Burg];

      marketsModule.initializeMarketPrices();

      // Empty stock would snap to the 3× ceiling without relaxation; a single cycle only
      // closes PRICE_ADJUSTMENT_RATE of that gap (local-trade bias may nudge it further).
      expect(market.goods[1].price).toBeGreaterThan(10);
      expect(market.goods[1].price).toBeLessThan(30);
    });

    it("drops demand and eases the price spike when an elastic good's stock is halved (L1)", () => {
      const silk = {
        i: 1,
        name: "Silk",
        value: 10,
        tags: [],
        unit: "bolt",
        icon: "icon",
        color: "#fff",
        distribution: "1",
        recipes: [],
        demandCoverage: { utilities: 1 },
        priceElasticity: -1
      };
      worldContext.pack = { ...worldContext.pack, goods: [...getGoods(), silk] } as unknown as PackedGraph;
      Goods.sync();

      const glut: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#ff0000",
        goods: { 1: { stock: 40, price: 10 } }
      };
      const scarce: Market = {
        i: 2,
        centerBurgId: 2,
        color: "#00ff00",
        goods: { 1: { stock: 20, price: 10 } }
      };
      setMarkets([glut, scarce]);
      worldContext.pack.burgs = [
        { i: 0 } as unknown as Burg,
        { i: 1, population: 100, market: 1 } as unknown as Burg,
        { i: 2, population: 100, market: 2 } as unknown as Burg
      ];

      marketsModule.initializeMarketPrices();

      const glutPrice = glut.goods[1].price;
      const scarcePrice = scarce.goods[1].price;
      expect(scarcePrice).toBeGreaterThan(glutPrice);

      const glutDemand = applyPriceElasticity(15, silk, glutPrice);
      const scarceDemand = applyPriceElasticity(15, silk, scarcePrice);
      expect(scarceDemand).toBeLessThan(glutDemand);

      marketsModule.initializeMarketPrices();
      expect(scarce.goods[1].price).toBeGreaterThan(glut.goods[1].price);
    });

    it("does not shift prices when mint circulation is in the 6–12 month band (L7)", () => {
      const market: Market = { i: 1, centerBurgId: 1, color: "#ff0000", goods: { 0: { stock: 10, price: 10 } } };
      const burg: Burg = { i: 1, population: 100, market: 1, state: 1 } as unknown as Burg;
      setMarkets([market]);
      worldContext.pack.burgs = [{ i: 0 } as unknown as Burg, burg];
      worldContext.pack.states = [{ i: 0 }, { i: 1 }] as unknown as PackedGraph["states"];

      marketsModule.initializeMarketPrices();
      const unledgeredPrice = market.goods[0].price;

      market.goods[0].price = 10;
      setMintLedgers([
        {
          stateId: 1,
          mintMarketId: 1,
          currencyDemand: 10,
          circulation: 60,
          lastMintedValue: 0,
          totalMintedValue: 0,
          lastSeigniorage: 0
        }
      ]);
      marketsModule.initializeMarketPrices();
      expect(market.goods[0].price).toBe(unledgeredPrice);

      market.goods[0].price = 10;
      setMintLedgers([
        {
          stateId: 1,
          mintMarketId: 1,
          currencyDemand: 10,
          circulation: 120,
          lastMintedValue: 0,
          totalMintedValue: 0,
          lastSeigniorage: 0
        }
      ]);
      marketsModule.initializeMarketPrices();
      expect(market.goods[0].price).toBe(unledgeredPrice);
    });

    it("lowers prices when mint circulation is empty and raises them when it is excessive (L7)", () => {
      const market: Market = { i: 1, centerBurgId: 1, color: "#ff0000", goods: { 0: { stock: 10, price: 10 } } };
      const burg: Burg = { i: 1, population: 100, market: 1, state: 1 } as unknown as Burg;
      setMarkets([market]);
      worldContext.pack.burgs = [{ i: 0 } as unknown as Burg, burg];
      worldContext.pack.states = [{ i: 0 }, { i: 1 }] as unknown as PackedGraph["states"];
      setMintLedgers([
        {
          stateId: 1,
          mintMarketId: 1,
          currencyDemand: 10,
          circulation: 120,
          lastMintedValue: 0,
          totalMintedValue: 0,
          lastSeigniorage: 0
        }
      ]);

      marketsModule.initializeMarketPrices();
      const fullPrice = market.goods[0].price;

      market.goods[0].price = 10;
      setMintLedgers([
        {
          stateId: 1,
          mintMarketId: 1,
          currencyDemand: 10,
          circulation: 0,
          lastMintedValue: 0,
          totalMintedValue: 0,
          lastSeigniorage: 0
        }
      ]);
      marketsModule.initializeMarketPrices();
      const emptyPrice = market.goods[0].price;
      expect(emptyPrice).toBeLessThan(fullPrice);
      expect(emptyPrice / fullPrice).toBeCloseTo(MONEY_PRICE_FLOOR, 2);

      market.goods[0].price = 10;
      setMintLedgers([
        {
          stateId: 1,
          mintMarketId: 1,
          currencyDemand: 10,
          circulation: 240,
          lastMintedValue: 0,
          totalMintedValue: 0,
          lastSeigniorage: 0
        }
      ]);
      marketsModule.initializeMarketPrices();
      const excessPrice = market.goods[0].price;
      expect(excessPrice).toBeGreaterThan(fullPrice);
      expect(excessPrice / fullPrice).toBeCloseTo(MONEY_PRICE_CEILING, 2);
    });

    it("leaves stapleFood prices untouched by mint circulation (L7)", () => {
      const grain = {
        i: 1,
        name: "Grain",
        value: 1,
        tags: ["food", "stapleFood"],
        unit: "wain",
        icon: "icon",
        color: "#fff",
        distribution: "1",
        recipes: []
      };
      worldContext.pack = { ...worldContext.pack, goods: [...getGoods(), grain] } as unknown as PackedGraph;
      const market: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#ff0000",
        goods: { 0: { stock: 10, price: 10 }, 1: { stock: 500, price: 1.23 } }
      };
      setMarkets([market]);
      worldContext.pack.burgs = [
        { i: 0 } as unknown as Burg,
        { i: 1, population: 100, market: 1, state: 1 } as unknown as Burg
      ];
      setMintLedgers([
        {
          stateId: 1,
          mintMarketId: 1,
          currencyDemand: 10,
          circulation: 0,
          lastMintedValue: 0,
          totalMintedValue: 0,
          lastSeigniorage: 0
        }
      ]);

      marketsModule.initializeMarketPrices();

      expect(market.goods[grain.i].price).toBe(1.23);
    });

    it("prices port wool from pre-export stock plus unsold without double-counting shipped lots or exceeding export ceiling", () => {
      const wool: Good = {
        i: 1,
        name: "Wool",
        value: 40,
        tags: [],
        unit: "lot",
        icon: "icon",
        color: "#fff",
        distribution: "1",
        recipes: []
      };
      const salt: Good = {
        i: 2,
        name: "Salt",
        value: 10,
        tags: [],
        unit: "lot",
        icon: "icon",
        color: "#fff",
        distribution: "1",
        recipes: []
      };
      setGoods([wool, salt]);
      worldContext.pack = {
        ...worldContext.pack,
        cells: { i: [] },
        goods: [wool, salt],
        burgs: [{ i: 0 } as unknown as Burg, { i: 1, population: 100, market: 1, state: 1, port: 1 } as unknown as Burg]
      } as unknown as PackedGraph;
      const market: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#ff0000",
        goods: { 1: { stock: 30, price: 20 }, 2: { stock: 0, price: 10 } },
        rawGoodDemand: { 1: 2 },
        woolExportShipped: 26,
        byproductUse: { 2: { intake: 0, stock: 0, shipped: 0, use: 100, inflow: 0 } }
      };
      setMarkets([market]);
      setMarketSettings({ woolExport: "barterAndCoin", woolExportPriceShare: 1, byproductReturnMonths: 3 });
      try {
        // Foreign buyers paying in silver take the port's wool at the export ceiling (40), so the port is priced
        // at it, not from last month's shipments against this month's stock (labor-per-good.md §10.16).
        for (let month = 0; month < 24; month++) marketsModule.initializeMarketPrices();
        const exportPrice = market.goods[1].price;
        expect(exportPrice).toBeCloseTo(40, 0);
        expect(exportPrice).toBeLessThanOrEqual(40);
        setMarketSettings({ woolExport: "off" });
        for (let month = 0; month < 24; month++) marketsModule.initializeMarketPrices();
        expect(market.goods[1].price).toBeLessThan(exportPrice * 0.5);
      } finally {
        setMarketSettings(DEFAULT_MARKET_SETTINGS);
      }
    });

    it("pays the farms no more for a port's wool than the port's price (labor-per-good.md §10.35)", () => {
      const wool: Good = {
        i: 1,
        name: "Wool",
        value: 40,
        tags: [],
        unit: "lot",
        icon: "icon",
        color: "#fff",
        distribution: "1",
        recipes: []
      };
      setGoods([wool]);
      worldContext.pack = {
        ...worldContext.pack,
        cells: { i: [] },
        goods: [wool],
        burgs: [{ i: 0 } as unknown as Burg, { i: 1, population: 100, market: 1, state: 1, port: 1 } as unknown as Burg]
      } as unknown as PackedGraph;
      // Last month's exports against an empty stock price the intake at the ceiling of twice the value.
      const market: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#ff0000",
        goods: { 1: { stock: 0, price: 36 } },
        ruralPriceTerms: { 1: [0, 40, 100] },
        marketTreasury: { balance: 0 }
      };
      setMarkets([market]);
      marketsModule.marketById = [market, market];
      setMarketSettings({ woolExport: "barterAndCoin", woolExportPriceShare: 1 });
      try {
        marketsModule.ruralIntake.woolIntakeCaps = getWoolIntakeCaps(marketsModule);
        // biome-ignore lint/complexity/useLiteralKeys: private access for testing
        marketsModule.ruralIntake["buyRuralGood"](market, wool, market.goods[1], 1);
        expect(market.marketTreasury?.claims?.ruralGoods).toBeCloseTo(36 * FARMGATE_PRICE_SHARE, 6);
      } finally {
        setMarketSettings(DEFAULT_MARKET_SETTINGS);
      }
    });

    it("buys woad only up to a year of its need, though its price stands over its value", () => {
      const woad = { i: 1, name: "Woad", tags: ["dye", "perennialCrop"], value: 4, unit: "bag", icon: "", color: "" };
      setGoods([woad]);
      Goods.sync();
      const market: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#ff0000",
        goods: { 1: { stock: 10, price: 5 } },
        rawGoodDemand: { 1: 3 },
        clothUse: { 1: { month: 0, past: [6, 2] } }
      };
      setMarkets([market]);
      // biome-ignore lint/complexity/useLiteralKeys: private access for testing
      expect(marketsModule.ruralIntake["buyRuralGood"](market, woad, market.goods[1], 300)).toBeCloseTo(38, 6);
      expect(market.unsoldRuralGoods?.[1]).toBeCloseTo(262, 4);
    });

    it("leaves the grove families the chestnuts and dates the market does not buy, eaten and not unsold", () => {
      for (const name of ["Chestnuts", "Dates"]) {
        const good = { i: 1, name, value: 2, tags: ["food", "perennialCrop"] } as Good;
        setGoods([good]);
        // A year of the need (1 a month) less the stock of 9 is all the market takes.
        const market = {
          i: 1,
          centerBurgId: 1,
          goods: { 1: { stock: 9, price: 2 } },
          rawGoodDemand: { 1: 1 }
        } as Market;
        setMarkets([market]);
        const flows: GoodFlowRecord[] = [];
        setGoodFlowObserver(flow => flows.push(flow));
        try {
          // biome-ignore lint/complexity/useLiteralKeys: private access for testing
          expect(marketsModule.ruralIntake["buyRuralGood"](market, good, market.goods[1], 300)).toBeCloseTo(3, 6);
        } finally {
          setGoodFlowObserver(null);
        }
        expect(market.unsoldRuralGoods?.[1]).toBeUndefined();
        expect(flows.map(flow => [flow.direction, flow.category, flow.units, flow.offMarket])).toEqual([
          ["source", "ruralHarvest", 297, true],
          ["sink", "householdFood", 297, true]
        ]);
      }
    });

    it("runGlobalTrade() should skip low-value trades beyond their value-density day limit", () => {
      const market1: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#ff0000",
        goods: { 0: { stock: 100, price: 5 } }
      };
      const market2: Market = {
        i: 2,
        centerBurgId: 2,
        color: "#00ff00",
        goods: { 0: { stock: 0, price: 100 } }
      };
      const burg1: Burg = { i: 1, x: 0, y: 0, population: 100, market: 1 } as unknown as Burg;
      const burg2: Burg = { i: 2, x: 900, y: 0, population: 100, market: 2 } as unknown as Burg;
      setMarkets([market1, market2]);
      worldContext.pack.burgs = [{ i: 0 } as unknown as Burg, burg1, burg2];
      marketsModule.marketById = [market1, market2];
      marketsModule.runGlobalTrade();

      expect(getDeals()).toEqual([]);
      expect(market2.goods[0].stock).toBe(0);
      expect(market1.goods[0].stock).toBe(100);
    });

    it("runGlobalTrade() carries no speculation between markets at the same price", () => {
      const market1: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#ff0000",
        goods: { 0: { stock: 100, price: 10 } }
      };
      const market2: Market = {
        i: 2,
        centerBurgId: 2,
        color: "#00ff00",
        goods: { 0: { stock: 5, price: 10 } }
      };
      const burg1: Burg = { i: 1, x: 100, y: 100, population: 100, market: 1 } as unknown as Burg;
      const burg2: Burg = { i: 2, x: 200, y: 100, population: 100, market: 2 } as unknown as Burg;
      setMarkets([market1, market2]);
      worldContext.pack.burgs = [{ i: 0 } as unknown as Burg, burg1, burg2];
      marketsModule.marketById = [market1, market2];

      marketsModule.runGlobalTrade();

      // A house sells at the destination's price: with no gap the carriage cannot pay
      // (docs/analytics/wool-caravan-speculation-20261219.md).
      expect(getDeals().filter(deal => deal.sellerType === "market" && deal.buyerType === "market")).toEqual([]);
      expect(market1.goods[0].stock).toBe(100);
    });

    it("runGlobalTrade() speculates only from the cheap market to the dear one", () => {
      const market1: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#ff0000",
        goods: { 0: { stock: 100, price: 40 } }
      };
      const market2: Market = {
        i: 2,
        centerBurgId: 2,
        color: "#00ff00",
        goods: { 0: { stock: 200, price: 10 } }
      };
      const burg1: Burg = { i: 1, x: 100, y: 100, population: 100, market: 1 } as unknown as Burg;
      const burg2: Burg = { i: 2, x: 200, y: 100, population: 100, market: 2 } as unknown as Burg;
      setMarkets([market1, market2]);
      worldContext.pack.burgs = [{ i: 0 } as unknown as Burg, burg1, burg2];
      marketsModule.marketById = [market1, market2];
      const speculated: { from: number; to: number }[] = [];
      setTradeStageObserver(event => {
        if (event.stage === "speculative") speculated.push({ from: event.exporterId, to: event.importerId });
      });

      marketsModule.runGlobalTrade();
      setTradeStageObserver(null);

      // Before, the direction came from stock over population and a fixed bias, whatever the prices.
      expect(speculated).toEqual([{ from: 2, to: 1 }]);
      expect(ExportStaging.lotsForRoute(2, 1).length).toBeGreaterThan(0);
    });

    it("addMarket() should claim only the center burg's cell and preserve existing borders", () => {
      const market1: Market = { i: 1, centerBurgId: 1, color: "#ff0000", goods: {} };
      setMarkets([market1]);
      marketsModule.marketById = [market1];

      const centerBurg: Burg = { i: 2, cell: 3 } as unknown as Burg;
      worldContext.pack.burgs = [{ i: 0 } as unknown as Burg, { i: 1, cell: 0 } as unknown as Burg, centerBurg];
      worldContext.pack.cells = {
        i: [0, 1, 2, 3],
        market: Uint16Array.from([1, 1, 1, 1])
      } as unknown as PackedGraph["cells"];

      const newMarket = marketsModule.addMarket(2);

      expect(newMarket).not.toBeNull();
      expect(newMarket!.i).toBe(2);
      expect(Array.from(getMarketCellColumn())).toEqual([1, 1, 1, 2]);
      expect(centerBurg.market).toBe(2);
      expect(centerBurg.plaza).toBe(1);
      expect(marketsModule.get(2)).toBe(newMarket);
    });

    it("addMarket() should reject a burg that already centers a market", () => {
      const market1: Market = { i: 1, centerBurgId: 1, color: "#ff0000", goods: {} };
      setMarkets([market1]);
      marketsModule.marketById = [market1];
      worldContext.pack.burgs = [{ i: 0 } as unknown as Burg, { i: 1, cell: 0 } as unknown as Burg];
      worldContext.pack.cells = { i: [0], market: Uint16Array.from([1]) } as unknown as PackedGraph["cells"];

      expect(marketsModule.addMarket(1)).toBeNull();
      expect(getMarkets()).toHaveLength(1);
    });

    it("dissolveUnviableMarkets() folds a market with a cashless countryside into its neighbour", () => {
      const rich: Market = {
        i: 1,
        centerBurgId: 1,
        color: "",
        goods: {},
        foodLedger: { ruralHouseholdWealth: 100 } as Market["foodLedger"],
        marketTreasury: { balance: 5 }
      };
      const poor: Market = {
        i: 2,
        centerBurgId: 2,
        color: "",
        goods: { 0: { stock: 4, price: 1 } },
        foodLedger: { ruralHouseholdWealth: 1 } as Market["foodLedger"],
        marketTreasury: { balance: 3, claims: { salt: { 7: 2 } } },
        lowRuralWealthMonths: 11
      };
      setMarkets([rich, poor]);
      worldContext.pack.burgs = [
        { i: 0 } as unknown as Burg,
        { i: 1, cell: 0, x: 0, y: 0, state: 1, market: 1, plaza: 1 } as unknown as Burg,
        { i: 2, cell: 3, x: 3, y: 0, state: 1, market: 2, plaza: 1 } as unknown as Burg
      ];
      worldContext.pack.cells = {
        i: [0, 1, 2, 3],
        c: [[1], [0, 2], [1, 3], [2]],
        h: [30, 30, 30, 30],
        f: [1, 1, 1, 1],
        state: [1, 1, 1, 1],
        pop: [10, 10, 10, 10],
        market: Uint16Array.from([1, 1, 2, 2])
      } as unknown as PackedGraph["cells"];
      marketsModule.marketById = [undefined as unknown as Market, rich, poor];
      // Its towns' caravans and the carts they booked do not hold it up; they go to the absorbing market.
      setCaravans([
        { i: 7, seller: 2, sellerType: "burg", buyer: 2, buyerType: "market", state: "transit" } as Caravan
      ]);
      setTransportReservations([{ caravanId: 7, dispatcherMarketId: 2, state: "inTransit" } as TransportReservation]);

      expect(marketsModule.dissolveUnviableMarkets()).toEqual([2]);
      expect(getCaravans()[0].buyer).toBe(1);
      expect(getTransportReservations()[0].dispatcherMarketId).toBe(1);

      expect(getMarkets()).toEqual([rich]);
      expect(Array.from(getMarketCellColumn())).toEqual([1, 1, 1, 1]);
      expect(rich.foodLedger!.ruralHouseholdWealth).toBe(101);
      expect(rich.marketTreasury).toMatchObject({ balance: 8, claims: { salt: { 7: 2 } } });
      expect(rich.goods[0].stock).toBe(4);
      expect(worldContext.pack.burgs[2].market).toBe(1);
      expect(worldContext.pack.burgs[2].plaza).toBe(0);
    });

    it("addMarket() spaced: a promoted town opens a market only beyond the generation spacing", () => {
      const market1: Market = { i: 1, centerBurgId: 1, color: "#ff0000", goods: {} };
      setMarkets([market1]);
      marketsModule.marketById = [market1];
      const near = { i: 2, cell: 1, y: 0 } as unknown as Burg;
      const far = { i: 3, cell: 2, y: 0 } as unknown as Burg;
      worldContext.pack.burgs = [
        { i: 0 } as unknown as Burg,
        { i: 1, cell: 0, x: 0, y: 0 } as unknown as Burg,
        near,
        far
      ];
      const spacing = marketsModule.getFoundingSpacing();
      near.x = spacing * 0.5;
      far.x = spacing * 1.5;
      worldContext.pack.cells = {
        i: [0, 1, 2],
        market: Uint16Array.from([1, 1, 1])
      } as unknown as PackedGraph["cells"];

      expect(marketsModule.addMarket(2, { spaced: true })).toBeNull();
      expect(near.market).toBe(1);
      expect(getMarkets()).toHaveLength(1);
      expect(marketsModule.addMarket(3, { spaced: true })?.i).toBe(2);
      // The player's own Add market is not limited.
      expect(marketsModule.addMarket(2)?.i).toBe(3);
    });

    it("collectRuralProduction() should ignore cells with no market (market 0)", async () => {
      const { Goods } = await import("./goods-generator");
      const { getRuralProductionContributions } = await import("./production-utils");
      const good = getGoods()[0];

      const market1: Market = { i: 1, centerBurgId: 1, color: "#ff0000", goods: {} };
      setMarkets([market1]);
      const index: Market[] = [];
      index[market1.i] = market1;
      marketsModule.marketById = index;

      worldContext.pack.cells = {
        i: [0, 1, 2],
        market: Uint16Array.from([1, 0, 1])
      } as unknown as PackedGraph["cells"];

      vi.mocked(Goods.getBiomesProduction).mockReturnValue({} as ReturnType<typeof Goods.getBiomesProduction>);
      vi.mocked(Goods.get).mockImplementation((id: number) => (id === good.i ? good : undefined));
      vi.mocked(getRuralProductionContributions).mockReturnValue([{ goodId: good.i, amount: 5 }]);

      marketsModule.collectRuralProduction();

      expect(market1.goods[good.i].stock).toBe(10);
      expect(getRuralProductionContributions).toHaveBeenCalledTimes(2);

      marketsModule.collectRuralProduction();
      expect(getRuralProductionContributions).toHaveBeenCalledTimes(2);

      marketsModule.invalidateRuralProductionCache();
      marketsModule.collectRuralProduction();
      expect(getRuralProductionContributions).toHaveBeenCalledTimes(4);
    });

    it("collectRuralProduction() should skip stapleFood-tagged goods entirely", async () => {
      const { Goods } = await import("./goods-generator");
      const { getRuralProductionContributions } = await import("./production-utils");

      const grain = {
        i: 1,
        name: "Grain",
        value: 1,
        tags: ["food", "stapleFood"],
        unit: "wain",
        icon: "icon",
        color: "#fff",
        distribution: "1",
        recipes: []
      };
      worldContext.pack = { ...worldContext.pack, goods: [...getGoods(), grain] } as unknown as PackedGraph;

      const market1: Market = { i: 1, centerBurgId: 1, color: "#ff0000", goods: {} };
      setMarkets([market1]);
      const index: Market[] = [];
      index[market1.i] = market1;
      marketsModule.marketById = index;

      worldContext.pack.cells = {
        i: [0, 1],
        market: Uint16Array.from([1, 1])
      } as unknown as PackedGraph["cells"];

      vi.mocked(Goods.getBiomesProduction).mockReturnValue({} as ReturnType<typeof Goods.getBiomesProduction>);
      vi.mocked(Goods.get).mockImplementation((id: number) => (id === grain.i ? grain : undefined));
      vi.mocked(getRuralProductionContributions).mockReturnValue([{ goodId: grain.i, amount: 5 }]);

      marketsModule.collectRuralProduction();

      expect(market1.goods[grain.i]).toBeUndefined();
    });

    it("collectRuralProduction() should place rural output at the nearest same-market collection burg", async () => {
      const { getRuralProductionContributions } = await import("./production-utils");
      const good = getGoods()[0];
      const market1: Market = { i: 1, centerBurgId: 1, color: "#ff0000", goods: {} };
      setMarkets([market1]);
      marketsModule.marketById = [market1, market1];
      worldContext.pack.burgs = [
        { i: 0 } as Burg,
        { i: 1, market: 1, x: 0, y: 0 } as Burg,
        { i: 2, market: 1, x: 100, y: 0 } as Burg
      ];
      worldContext.pack.cells = {
        i: [0, 1],
        p: [
          [10, 0],
          [90, 0]
        ],
        market: Uint16Array.from([1, 1]),
        state: Uint16Array.from([0, 0])
      } as unknown as PackedGraph["cells"];
      vi.mocked(Goods.get).mockImplementation((id: number) => (id === good.i ? good : undefined));
      vi.mocked(getRuralProductionContributions).mockReturnValue([{ goodId: good.i, amount: 5 }]);

      marketsModule.collectRuralProduction();

      expect(market1.goods[good.i].stock).toBe(10);
      expect(getBurgWholesaleInventories()).toEqual([
        { burgId: 1, marketId: 1, goods: { [good.i]: 5 } },
        { burgId: 2, marketId: 1, goods: { [good.i]: 5 } }
      ]);
      expect(validateRetailInventory()).toEqual([]);
    });

    it("credits already debited live arrivals exactly without a second catch roll", async () => {
      const { getRuralLiveAnimalContributions } = await import("./production-utils");
      const live = { ...getGoods()[0], i: 999, name: "Horses", tags: ["liveAnimal"] };
      const market: Market = { i: 1, centerBurgId: 1, color: "", goods: { 999: { stock: 0.005, price: 1 } } };
      setMarkets([market]);
      marketsModule.sync();
      worldContext.pack.cells = { i: [0], market: Uint16Array.from([1]) } as unknown as PackedGraph["cells"];
      vi.mocked(Goods.get).mockImplementation(id => (id === live.i ? live : undefined));
      vi.mocked(getRuralLiveAnimalContributions)
        .mockClear()
        .mockReturnValueOnce([{ goodId: live.i, amount: 0.04 }])
        .mockReturnValue([]);
      marketsModule.collectRuralProduction();
      expect(market.goods[999].stock).toBeCloseTo(0.045, 12);
      marketsModule.collectRuralProduction();
      expect(market.goods[999].stock).toBeCloseTo(0.045, 12);
      expect(getRuralLiveAnimalContributions).toHaveBeenCalledTimes(2);
    });

    it("getName() should prefer a custom name, fall back to the center burg, then to a generic label", () => {
      worldContext.pack.burgs = [{ i: 0 } as unknown as Burg, { i: 1, name: "Riverton" } as unknown as Burg];

      const named: Market = { i: 1, centerBurgId: 1, color: "#fff", goods: {}, name: "Grand Bazaar" };
      expect(marketsModule.getName(named)).toBe("Grand Bazaar");

      const derived: Market = { i: 1, centerBurgId: 1, color: "#fff", goods: {} };
      expect(marketsModule.getName(derived)).toBe("Riverton");

      const blank: Market = { i: 2, centerBurgId: 1, color: "#fff", goods: {}, name: "" };
      expect(marketsModule.getName(blank)).toBe("Riverton");

      const orphan: Market = { i: 7, centerBurgId: 99, color: "#fff", goods: {} };
      expect(marketsModule.getName(orphan)).toBe("Market 7");
    });

    it("sell() should record sales tax on burg deals when state has a sales tax", () => {
      const market1: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#ff0000",
        goods: { 0: { stock: 0, price: 10 } },
        marketTreasury: { balance: 100 }
      };
      marketsModule.marketById = [market1, market1];
      setMarkets([market1]);
      const burg: Burg = { i: 1, market: 1, state: 1 } as unknown as Burg;
      worldContext.pack.burgs = [{ i: 0 } as unknown as Burg, burg];
      worldContext.pack.states = [
        { i: 0, salesTax: 0 },
        { i: 1, salesTax: 0.2 }
      ] as unknown as PackedGraph["states"];
      const taxRate = States.getSalesTax(burg);
      const deal = marketsModule.sell({ burg, good: getGoods()[0], units: 5, taxRate });
      expect(deal).not.toBeNull();
      expect(deal!.tax).toBeGreaterThan(0);
      expect(deal!.tax).toBeCloseTo(deal!.units * deal!.price * 0.2, 2);
      expect(market1.marketTreasury?.balance).toBe(55);
      expect(getBurgWholesaleInventories()).toEqual([{ burgId: 1, marketId: 1, goods: { 0: 5 } }]);
      expect(validateRetailInventory()).toEqual([]);
    });

    it("does not credit a Burg sale when the Market cannot pay for it", () => {
      const market: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#ff0000",
        goods: { 0: { stock: 0, price: 10 } },
        marketTreasury: { balance: 0 }
      };
      marketsModule.marketById = [market, market];
      setMarkets([market]);
      const burg: Burg = { i: 1, market: 1 } as unknown as Burg;

      expect(marketsModule.sell({ burg, good: getGoods()[0], units: 5, taxRate: 0 })).toBeNull();
      expect(market.goods[0].stock).toBe(0);
      expect(market.marketTreasury?.balance).toBe(0);
    });

    it("limits a Burg sale to its reserved Market purchase budget", () => {
      const market: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#ff0000",
        goods: { 0: { stock: 0, price: 10 } },
        marketTreasury: { balance: 100 }
      };
      marketsModule.marketById = [market, market];
      setMarkets([market]);
      const burg: Burg = { i: 1, market: 1 } as unknown as Burg;

      const deal = marketsModule.sell({ burg, good: getGoods()[0], units: 5, taxRate: 0, budget: 18 });

      expect(deal?.units).toBe(2);
      expect(market.goods[0].stock).toBe(2);
      expect(market.marketTreasury?.balance).toBe(82);
    });

    it("holds what the cash cannot buy on consignment and pays the town once it has sold", () => {
      const market: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#ff0000",
        goods: { 0: { stock: 0, price: 10 } },
        marketTreasury: { balance: 0 }
      };
      marketsModule.marketById = [market, market];
      setMarkets([market]);
      const burg: Burg = { i: 1, market: 1, treasury: 0 } as unknown as Burg;
      worldContext.pack.burgs = [{ i: 0 } as unknown as Burg, burg];

      expect(marketsModule.sell({ burg, good: getGoods()[0], units: 5, taxRate: 0 })).toBeNull();
      expect(marketsModule.consign({ burg, good: getGoods()[0], units: 5 })).toBe(5);
      expect(market.goods[0].stock).toBe(5);
      const [units, worth] = market.marketTreasury!.craftConsigned![0][1];
      expect(units).toBe(5);
      const unitWorth = worth / units;

      // Unsold, nothing is owed.
      marketsModule.settleCraftConsignments();
      expect(market.marketTreasury!.claims?.craft?.[1]).toBeUndefined();

      // Buyers took 3 and paid the market; the town is paid for those 3, and holds the other 2.
      market.goods[0].stock = 2;
      market.marketTreasury!.balance = 100;
      marketsModule.settleCraftConsignments();
      expect(burg.treasury).toBeCloseTo(3 * unitWorth, 2);
      expect(market.marketTreasury!.balance).toBeCloseTo(100 - 3 * unitWorth, 2);
      expect(market.marketTreasury!.craftConsigned![0][1][0]).toBeCloseTo(2, 9);
      expect(market.marketTreasury!.claims?.craft?.[1]).toBeUndefined();

      // The rest sells while the market is out of cash: it is owed, and paid when cash comes in.
      market.goods[0].stock = 0;
      market.marketTreasury!.balance = 0;
      marketsModule.settleCraftConsignments();
      expect(market.marketTreasury!.claims!.craft![1][0][1]).toBeCloseTo(2 * unitWorth, 2);
      market.marketTreasury!.balance = 100;
      marketsModule.settleCraftConsignments();
      expect(burg.treasury).toBeCloseTo(5 * unitWorth, 2);
      expect(market.marketTreasury!.claims?.craft?.[1]).toBeUndefined();
    });

    it("shares limited market cash pro-rata with due rural payables when requested", () => {
      const market: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#ff0000",
        goods: { 0: { stock: 0, price: 10 } },
        marketTreasury: {
          balance: 60,
          claims: { ruralGoods: 80, craft: { 1: { 0: [4, 40] } } }
        }
      };
      marketsModule.marketById = [market, market];
      setMarkets([market]);
      const burg: Burg = { i: 1, market: 1, treasury: 0 } as unknown as Burg;
      worldContext.pack.burgs = [{ i: 0 } as unknown as Burg, burg];

      // Cash (60) < craft (40) + rural (80) = 120 -> craft gets 60 * 40/120 = 20, leaving 40 for farms.
      marketsModule.settleCraftConsignments({ shareCashWithRuralPayables: true });
      expect(burg.treasury).toBeCloseTo(20, 2);
      expect(market.marketTreasury!.balance).toBeCloseTo(40, 2);
      expect(market.marketTreasury!.claims?.craft?.[1]?.[0]?.[1]).toBeCloseTo(20, 2);

      // When cash covers both remaining payables (20 + 80 = 100), craft is paid in full.
      market.marketTreasury!.balance = 120;
      marketsModule.settleCraftConsignments({ shareCashWithRuralPayables: true });
      expect(burg.treasury).toBeCloseTo(40, 2);
      expect(market.marketTreasury!.balance).toBeCloseTo(100, 2);
      expect(market.marketTreasury!.claims?.craft?.[1]).toBeUndefined();
    });

    it("sync() should rebuild the id index so get() resolves markets after a load", () => {
      const market3: Market = { i: 3, centerBurgId: 30, color: "#fff", goods: {} };
      const market7: Market = { i: 7, centerBurgId: 70, color: "#fff", goods: {} };
      setMarkets([market3, market7]);
      expect(marketsModule.get(3)).toBe(market3);

      marketsModule.sync();

      expect(marketsModule.get(3)).toBe(market3);
      expect(marketsModule.get(7)).toBe(market7);
      expect(marketsModule.get(99)).toBeUndefined();
    });

    it("sync() should tolerate holes in pack.markets", () => {
      const market2: Market = { i: 2, centerBurgId: 20, color: "#fff", goods: {} };
      setMarkets([null as unknown as Market, market2]);
      expect(() => marketsModule.sync()).not.toThrow();
      expect(marketsModule.get(2)).toBe(market2);
    });

    it("addMineSupply writes to a loaded market before the transient index is synchronized", () => {
      const ore = { i: 4, name: "Iron Ore", tags: ["ore"], value: 2, unit: "wagon", icon: "iron", color: "#777" };
      const destination: Market = { i: 4, centerBurgId: 1, color: "#111", goods: {} };
      setMarkets([destination]);
      setGoods([ore]);
      vi.mocked(Goods.get).mockImplementation((id: number) => (id === ore.i ? ore : undefined));
      marketsModule.marketById = [];

      expect(marketsModule.addMineSupply(4, 4, 2.5)).toBe(2.5);
      expect(destination.goods[4].stock).toBe(2.5);
    });
  });

  describe("frontier state-bounded territories", () => {
    let marketsModule: MarketsModule;

    afterEach(() => {
      clearEconomyContext();
      clearCharactersContext();
    });

    beforeEach(() => {
      const api = { worldContext } as unknown as ExtensionAPI;
      initEconomyContext(api);
      initCharactersContext(api);
      marketsModule = new MarketsModule();
      worldContext.graphWidth = 1000;
      worldContext.graphHeight = 800;
      worldContext.distanceScale = 1;
      worldContext.options = { gunpowderEraEnabled: true } as typeof worldContext.options;
      worldContext.pack = {
        characters: [],
        cultures: [{ i: 0, name: "Test culture", base: 0, shield: "" }],
        goods: [],
        markets: [],
        burgs: [],
        deals: [],
        states: [{ i: 0, salesTax: 0 }]
      } as unknown as PackedGraph;
    });

    function installFrontierWorld(): void {
      worldContext.graphWidth = 2000;
      worldContext.graphHeight = 1600;
      worldContext.options = {
        ...worldContext.options,
        initialSettlementPattern: "frontier"
      } as typeof worldContext.options;
      worldContext.pack.states = [
        { i: 0 },
        { i: 1, capital: 1 },
        { i: 2, capital: 2 },
        { i: 3, capital: 3 }
      ] as unknown as PackedGraph["states"];
      worldContext.pack.burgs = [
        { i: 0 } as unknown as Burg,
        { i: 1, cell: 0, state: 1, capital: 1, x: 50, y: 50, name: "North" } as unknown as Burg,
        { i: 2, cell: 5, state: 2, capital: 1, x: 1900, y: 50, name: "East" } as unknown as Burg,
        { i: 3, cell: 8, state: 3, capital: 1, x: 50, y: 1500, name: "South" } as unknown as Burg
      ];
      worldContext.pack.cells = {
        i: [0, 1, 2, 3, 4, 5, 6, 7, 8],
        h: [25, 25, 25, 25, 25, 25, 10, 25, 25],
        c: [[1], [0, 2], [1, 3], [2, 4], [3], [4], [5], [8], [7]],
        state: Uint16Array.from([1, 0, 0, 0, 0, 2, 0, 0, 3]),
        f: [1, 1, 1, 1, 1, 1, 2, 1, 1]
      } as unknown as PackedGraph["cells"];
    }

    it("places one market per state instead of one continent-wide catchment", () => {
      installFrontierWorld();
      // biome-ignore lint/complexity/useLiteralKeys: private factory under test
      const markets = marketsModule["createMarkets"]() as Market[];

      expect(markets).toHaveLength(3);
      expect(markets.map(market => market.centerBurgId).sort((a, b) => a - b)).toEqual([1, 2, 3]);
    });

    it("assigns only governed land to each state's market and leaves wilderness empty", () => {
      installFrontierWorld();
      // biome-ignore lint/complexity/useLiteralKeys: private factory under test
      const markets = marketsModule["createMarkets"]() as Market[];
      setMarkets(markets);
      const territories = expandMarkets(markets);

      const marketByBurg = Object.fromEntries(markets.map(market => [market.centerBurgId, market.i]));
      expect(territories[0]).toBe(marketByBurg[1]);
      expect(territories[5]).toBe(marketByBurg[2]);
      expect(territories[8]).toBe(marketByBurg[3]);
      expect(territories[1]).toBe(0);
      expect(territories[2]).toBe(0);
      expect(territories[3]).toBe(0);
      expect(territories[4]).toBe(0);
      expect(worldContext.pack.burgs[1].market).toBe(marketByBurg[1]);
    });

    it("expands a state's market onto newly incorporated cells of that state only", () => {
      installFrontierWorld();
      // biome-ignore lint/complexity/useLiteralKeys: private factory under test
      const markets = marketsModule["createMarkets"]() as Market[];
      setMarkets(markets);
      marketsModule.expandTerritories(markets);

      worldContext.pack.cells.state[1] = 1;
      worldContext.pack.cells.state[2] = 1;
      expect(marketsModule.syncStateBoundedTerritories()).toBe(true);

      const column = getMarketCellColumn();
      const homeMarket = worldContext.pack.burgs[1].market;
      expect(column[1]).toBe(homeMarket);
      expect(column[2]).toBe(homeMarket);
      expect(column[3]).toBe(0);
      expect(column[5]).not.toBe(homeMarket);
    });

    it("rejects a river-connected foreign market even when pathfinding finds a route", () => {
      installFrontierWorld();
      setGoods([
        {
          i: 0,
          name: "Wheat",
          value: 10,
          tags: ["food"],
          unit: "unit",
          icon: "icon",
          color: "#fff",
          distribution: "1",
          recipes: [],
          demandCoverage: { food: 1 }
        }
      ]);
      const market1: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#ff0000",
        goods: { 0: { stock: 100, price: 5 } }
      };
      const market2: Market = {
        i: 2,
        centerBurgId: 2,
        color: "#00ff00",
        goods: { 0: { stock: 0, price: 20 } }
      };
      setMarkets([market1, market2]);
      marketsModule.sync();

      expect(marketsModule.isDomesticTradePair(worldContext.pack.burgs[1], worldContext.pack.burgs[2])).toBe(false);
      expect(marketsModule.isDomesticTradePair(worldContext.pack.burgs[1], worldContext.pack.burgs[1])).toBe(true);

      marketsModule.runGlobalTrade();
      expect(getDeals().filter(deal => deal.sellerType === "market" && deal.buyerType === "market")).toEqual([]);
    });

    it("does not invent inter-state trade deals across trail-less wilderness", () => {
      installFrontierWorld();
      setGoods([
        {
          i: 0,
          name: "Wheat",
          value: 10,
          tags: ["food"],
          unit: "unit",
          icon: "icon",
          color: "#fff",
          distribution: "1",
          recipes: [],
          demandCoverage: { food: 1 }
        }
      ]);
      const market1: Market = {
        i: 1,
        centerBurgId: 1,
        color: "#ff0000",
        goods: { 0: { stock: 100, price: 5 } }
      };
      const market2: Market = {
        i: 2,
        centerBurgId: 2,
        color: "#00ff00",
        goods: { 0: { stock: 0, price: 20 } }
      };
      setMarkets([market1, market2]);
      marketsModule.marketById = [];
      marketsModule.sync();

      marketsModule.runGlobalTrade();

      expect(getDeals().filter(deal => deal.sellerType === "market" && deal.buyerType === "market")).toEqual([]);
    });

    it("adds a new burg to the existing state market instead of opening a rival", () => {
      installFrontierWorld();
      // biome-ignore lint/complexity/useLiteralKeys: private factory under test
      const markets = marketsModule["createMarkets"]() as Market[];
      setMarkets(markets);
      marketsModule.expandTerritories(markets);

      const village: Burg = { i: 4, cell: 1, state: 1, x: 80, y: 50, name: "Outpost" } as unknown as Burg;
      worldContext.pack.burgs.push(village);
      worldContext.pack.cells.state[1] = 1;

      expect(marketsModule.addMarket(4)).toBeNull();
      expect(village.market).toBe(worldContext.pack.burgs[1].market);
      expect(getMarkets()).toHaveLength(3);
    });
  });
});

describe("MarketsModule shipbuilding material consumption", () => {
  let marketsModule: MarketsModule;
  let market: Market;

  beforeEach(() => {
    const api = { worldContext } as unknown as ExtensionAPI;
    initEconomyContext(api);
    marketsModule = new MarketsModule();
    worldContext.options = { gunpowderEraEnabled: true } as typeof worldContext.options;
    worldContext.pack = {
      goods: [
        { i: 0, name: "Wood", value: 4, tags: [], unit: "pile", icon: "", color: "", distribution: "", recipes: [] },
        { i: 1, name: "Sails", value: 8, tags: [], unit: "set", icon: "", color: "", distribution: "", recipes: [] },
        { i: 2, name: "Ropes", value: 6, tags: [], unit: "coil", icon: "", color: "", distribution: "", recipes: [] },
        { i: 3, name: "Tar", value: 3, tags: [], unit: "barrel", icon: "", color: "", distribution: "", recipes: [] }
      ],
      markets: [],
      burgs: [],
      deals: []
    } as unknown as PackedGraph;
    market = {
      i: 1,
      centerBurgId: 1,
      color: "#000",
      goods: {
        0: { stock: 10, price: 4 },
        1: { stock: 10, price: 8 },
        2: { stock: 10, price: 6 },
        3: { stock: 10, price: 3 }
      }
    };
    setMarkets([market]);
    marketsModule.marketById = [market, market];
  });

  afterEach(() => {
    clearEconomyContext();
  });

  it("atomically consumes every construction material and raises its market pressure", () => {
    const result = marketsModule.tryConsumeShipbuildingMaterials(1, { Wood: 2, Sails: 2, Ropes: 2, Tar: 1 });

    expect(result).toEqual({ status: "fulfilled" });
    expect(market.goods[0]).toMatchObject({ stock: 8 });
    expect(market.goods[1]).toMatchObject({ stock: 8 });
    expect(market.goods[2]).toMatchObject({ stock: 8 });
    expect(market.goods[3]).toMatchObject({ stock: 9 });
    expect(market.goods[0].price).toBeGreaterThan(4);
  });

  it("fells the shipyard's own woodland for Wood before buying any from the market", () => {
    worldContext.distanceScale = 1;
    worldContext.pack.cells = {
      i: [0],
      h: Uint8Array.from([30]),
      area: Float32Array.from([1]),
      forestCover: Float32Array.from([1]),
      forestStock: Float32Array.from([1])
    } as unknown as PackedGraph["cells"];

    const result = marketsModule.tryConsumeShipbuildingMaterials(1, { Wood: 2, Sails: 2, Ropes: 2, Tar: 1 }, 0);

    expect(result).toEqual({ status: "fulfilled" });
    expect(market.goods[0].stock).toBe(10);
    expect(market.goods[1].stock).toBe(8);
    // 100 ha at the default 150 m³/ha hold 1,500 Wood units.
    expect(worldContext.pack.cells.forestStock![0]).toBeCloseTo(1 - 2 / 1500, 6);
  });

  it("has the hull's owners pay the market for the materials, or draws nothing (carrier-freight-payment.md §8.3)", () => {
    market.marketTreasury = { balance: 0 };
    setBurgMarketLedgers([{ burgId: 1, marketId: 1, merchants: [], householdWealth: 1 }]);
    const before = structuredClone(market.goods);
    expect(
      marketsModule.tryConsumeShipbuildingMaterials(1, { Wood: 2, Sails: 2, Ropes: 2, Tar: 1 }, undefined, 1)
    ).toEqual({ status: "insufficientFunds" });
    expect(market.goods).toEqual(before);

    setBurgMarketLedgers([{ burgId: 1, marketId: 1, merchants: [], householdWealth: 1000 }]);
    const bill =
      2 * marketsModule.customerBuyPrice(4, 1, 0) +
      2 * marketsModule.customerBuyPrice(8, 1, 1) +
      2 * marketsModule.customerBuyPrice(6, 1, 2) +
      marketsModule.customerBuyPrice(3, 1, 3);
    expect(
      marketsModule.tryConsumeShipbuildingMaterials(1, { Wood: 2, Sails: 2, Ropes: 2, Tar: 1 }, undefined, 1)
    ).toEqual({ status: "fulfilled" });
    expect(market.marketTreasury.balance).toBeCloseTo(bill, 2);
    expect(getBurgMarketLedgers()[0].householdWealth).toBeCloseTo(1000 - bill, 2);
  });

  it("has a State hull's treasury pay the market for the materials, or draws nothing (unpaid-payments.md §3.4)", () => {
    market.marketTreasury = { balance: 0 };
    const state = { i: 1, treasury: 1 };
    worldContext.pack.states = [{ i: 0 }, state] as unknown as typeof worldContext.pack.states;
    const materials = { Wood: 2, Sails: 2, Ropes: 2, Tar: 1 };
    expect(marketsModule.tryConsumeShipbuildingMaterials(1, materials, undefined, undefined, 1)).toEqual({
      status: "insufficientFunds"
    });
    state.treasury = 1000;
    expect(marketsModule.tryConsumeShipbuildingMaterials(1, materials, undefined, undefined, 1)).toEqual({
      status: "fulfilled"
    });
    expect(market.marketTreasury.balance).toBeGreaterThan(0);
    expect(state.treasury).toBeCloseTo(1000 - market.marketTreasury.balance, 2);
  });

  it("has the payer pay the shipwrights with the materials, or neither (ship-value.md §6.4)", () => {
    market.marketTreasury = { balance: 0 };
    const materials = { Wood: 2, Sails: 2, Ropes: 2, Tar: 1 };
    const shipwright = { yardBurgId: 1, owner: "market" as const, personMonths: 10 };
    const wages = Math.round(10 * getShipwrightWagePerPersonMonth(market) * 100) / 100;
    const bill =
      2 * marketsModule.customerBuyPrice(4, 2, 0) +
      2 * marketsModule.customerBuyPrice(8, 2, 1) +
      2 * marketsModule.customerBuyPrice(6, 2, 2) +
      marketsModule.customerBuyPrice(3, 2, 3);
    const ledgers = (homeWealth: number) =>
      setBurgMarketLedgers([
        { burgId: 1, marketId: 1, merchants: [], householdWealth: 0 },
        { burgId: 2, marketId: 1, merchants: [], householdWealth: homeWealth }
      ]);
    // The home port could buy the materials but not pay the shipwrights too: nothing is drawn.
    ledgers(bill + wages / 2);
    const before = structuredClone(market.goods);
    expect(marketsModule.tryConsumeShipbuildingMaterials(1, materials, undefined, 2, undefined, shipwright)).toEqual({
      status: "insufficientFunds"
    });
    expect(market.goods).toEqual(before);
    expect(getBurgMarketLedgers()[1].householdWealth).toBeCloseTo(bill + wages / 2, 2);

    // A market's order: the home port's households pay the yard town's.
    const payments: ShipwrightWagePayment[] = [];
    setShipwrightWageObserver(payment => payments.push(payment));
    ledgers(1000);
    expect(marketsModule.tryConsumeShipbuildingMaterials(1, materials, undefined, 2, undefined, shipwright)).toEqual({
      status: "fulfilled"
    });
    setShipwrightWageObserver(null);
    expect(wages).toBeGreaterThan(0);
    expect(getBurgMarketLedgers()[0].householdWealth).toBeCloseTo(wages, 2);
    expect(getBurgMarketLedgers()[1].householdWealth).toBeCloseTo(1000 - bill - wages, 2);
    expect(market.marketTreasury.balance).toBeCloseTo(bill, 2);
    expect(payments).toEqual([{ yardBurgId: 1, marketId: 1, owner: "market", payer: "burg", amount: wages }]);

    // A State hull: the treasury pays both.
    const state = { i: 1, treasury: 1000 };
    worldContext.pack.states = [{ i: 0 }, state] as unknown as typeof worldContext.pack.states;
    ledgers(0);
    expect(
      marketsModule.tryConsumeShipbuildingMaterials(1, materials, undefined, undefined, 1, {
        ...shipwright,
        owner: "state"
      })
    ).toEqual({ status: "fulfilled" });
    expect(getBurgMarketLedgers()[0].householdWealth).toBeCloseTo(wages, 2);
    expect(state.treasury).toBeCloseTo(1000 - wages - (market.marketTreasury.balance - bill), 2);
  });

  it("does not consume any material when one required stock is insufficient", () => {
    market.goods[2].stock = 0.25;
    const before = structuredClone(market.goods);

    const result = marketsModule.tryConsumeShipbuildingMaterials(1, { Wood: 2, Sails: 2, Ropes: 2, Tar: 1 });

    expect(result).toEqual({ status: "insufficientMaterials", missing: { Ropes: 1.75 } });
    expect(market.goods).toEqual(before);
  });

  it("does not create an empty stock row when a material has never reached the market", () => {
    delete market.goods[3];
    const before = structuredClone(market.goods);

    expect(marketsModule.tryConsumeShipbuildingMaterials(1, { Wood: 2, Sails: 2, Ropes: 2, Tar: 1 })).toEqual({
      status: "insufficientMaterials",
      missing: { Tar: 1 }
    });
    expect(market.goods).toEqual(before);
  });

  it("reports a missing market without mutating any stock", () => {
    const before = structuredClone(market.goods);

    expect(marketsModule.tryConsumeShipbuildingMaterials(99, { Wood: 2, Sails: 2, Ropes: 2, Tar: 1 })).toEqual({
      status: "noMarket"
    });
    expect(market.goods).toEqual(before);
  });

  it("resolves a loaded market before the transient market index is synchronized", () => {
    marketsModule.marketById = [];

    expect(marketsModule.tryConsumeShipbuildingMaterials(1, { Wood: 2, Sails: 2, Ropes: 2, Tar: 1 })).toEqual({
      status: "fulfilled"
    });
    expect(market.goods[0].stock).toBe(8);
  });
});

describe("MarketsModule craft calibration demand", () => {
  let _marketsModule: MarketsModule;

  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    _marketsModule = new MarketsModule();
    worldContext.options = { gunpowderEraEnabled: true } as typeof worldContext.options;
    setEconomyCalibrationState({ applyCalibration: false });
  });

  afterEach(() => {
    setEconomyCalibrationState({ applyCalibration: false });
    clearEconomyContext();
  });

  it("leaves Barrels in the utilities residual while applyCalibration is off", () => {
    const wood = { i: 1, name: "Wood", demandCoverage: { utilities: 1 } } as Good;
    const barrels = { i: 2, name: "Barrels", demandCoverage: { utilities: 1 } } as Good;
    const goods = [wood, barrels];
    const off = collectConsumerDemand(goods);
    expect(off[2]).toBeCloseTo(off[1]);
    expect(off[2]).toBeCloseTo(DEMAND_TARGET_FACTORS.utilities / 2);
  });

  it("gives remaining utilities residual to uncalibrated goods when applyCalibration is on", () => {
    const wood = { i: 1, name: "Wood", demandCoverage: { utilities: 1 } } as Good;
    const barrels = { i: 2, name: "Barrels", demandCoverage: { utilities: 1 } } as Good;
    setEconomyCalibrationState({ applyCalibration: true });
    const on = collectConsumerDemand([wood, barrels]);
    expect(on[2]).toBe(0);
    expect(on[1]).toBeCloseTo(DEMAND_TARGET_FACTORS.utilities);
  });

  it("counts Beer barrel industrial demand four times off and once on", () => {
    const barley = { i: 1, name: "Barley", value: 1 } as Good;
    const barrels = { i: 2, name: "Barrels", value: 2 } as Good;
    const beer = {
      i: 10,
      name: "Beer",
      value: 4,
      recipes: [
        { 1: 1, 2: 0.08 },
        { 1: 1, 2: 0.08 },
        { 1: 1, 2: 0.08 },
        { 1: 1, 2: 0.08 }
      ]
    } as Good;
    const previousGet = vi.mocked(Goods.get).getMockImplementation();
    vi.mocked(Goods.get).mockImplementation((id: number) => {
      if (id === 1) return barley;
      if (id === 2) return barrels;
      if (id === 10) return beer;
      return undefined;
    });
    try {
      const consumer: number[] = [];
      consumer[10] = 1;
      const off = collectIndustrialDemand([beer], consumer);
      expect(off[2]).toBeCloseTo(0.32);
      setEconomyCalibrationState({ applyCalibration: true });
      const on = collectIndustrialDemand([beer], consumer);
      expect(on[2]).toBeCloseTo(0.08);
    } finally {
      if (previousGet) vi.mocked(Goods.get).mockImplementation(previousGet);
    }
  });
});

describe("wool dealers", () => {
  afterEach(() => clearEconomyContext());
  it("buy the sheep country's unsold wool for the other markets' families, shared by what each left", () => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    const wool = { i: 1, name: "Wool", tags: [], unit: "fleece", value: 10, icon: "", color: "", demandCoverage: {} };
    setGoods([wool as Good]);
    const market = (i: number, unsold: number, short: number) =>
      ({
        i,
        unsoldRuralGoods: unsold ? { 1: unsold } : {},
        ruralTextileProduction: { woolShortLots: short }
      }) as unknown as Market;
    // 30 lots short in all; market 1 left 30 unsold and market 2 left 10, market 3 is short itself.
    const room = getWoolDealerRoom([market(1, 30, 0), market(2, 10, 10), market(3, 0, 20)]);
    expect(room.get(1)).toBeCloseTo((30 * 30) / 40, 8);
    // A market's own shortfall is already in its demand; the dealers buy only for the others.
    expect(room.get(2)).toBeCloseTo(Math.min(10, (20 * 10) / 40), 8);
    expect(room.has(3)).toBe(false);
    expect(getWoolDealerRoom([market(1, 30, 0), market(2, 0, 0)]).size).toBe(0);
    // Wool lying in stock above the market's own two months of use went nowhere: the dealers buy that much less.
    const piled = {
      ...market(1, 30, 0),
      goods: { 1: { stock: 14, price: 3 } },
      rawGoodDemand: { 1: 2 }
    } as unknown as Market;
    expect(getWoolDealerRoom([piled, market(3, 0, 20)]).get(1)).toBeCloseTo(20 - (14 - 2 * 2), 8);
    const full = { ...piled, goods: { 1: { stock: 40, price: 3 } } } as unknown as Market;
    expect(getWoolDealerRoom([full, market(3, 0, 20)]).has(1)).toBe(false);
  });
});

describe("home wool", () => {
  it("keeps up to homeWoolKeepMonths of the homes' wool need from the clip before offering the rest", () => {
    const months = getMarketSettings().homeWoolKeepMonths;
    const market = {
      i: 1,
      goods: {},
      ruralTextileProduction: { woolNeedLots: 2 },
      homeWoolStock: 2 * months - 4
    } as unknown as Market;
    expect(keepHomeWool(market, 10)).toBeCloseTo(6, 8);
    expect(market.homeWoolStock).toBeCloseTo(2 * months, 8);
    expect(keepHomeWool(market, 10)).toBe(10);
  });
});

describe("uneaten live animals", () => {
  afterEach(() => clearEconomyContext());
  it("takes horses up to the months of demand, leaving the rest unbred and sending a larger stock back", () => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    const horses = { i: 1, name: "Horses", tags: ["draft", "liveAnimal"], unit: "head", value: 40 } as unknown as Good;
    setGoods([horses]);
    const market = { i: 1, goods: { 1: { stock: 1, price: 10 } }, rawGoodDemand: { 1: 2 } } as unknown as Market;
    const take = (offered: number) =>
      // biome-ignore lint/complexity/useLiteralKeys: private intake
      new MarketsModule().ruralIntake["takeUneatenLiveAnimals"](market, horses, market.goods[1], offered) as number;
    const room = 2 * DEFAULT_MARKET_SETTINGS.ruralGoodsStockMonths - 1;
    expect(take(50)).toBeCloseTo(room, 8);
    expect(market.unsoldRuralGoods?.[1]).toBeCloseTo(50 - room, 4);
    // A stock above the keep goes back to the farms.
    market.goods[1].stock = 10;
    expect(take(50)).toBe(0);
    expect(market.goods[1].stock).toBeCloseTo(2 * DEFAULT_MARKET_SETTINGS.ruralGoodsStockMonths, 8);
    // Even at its value the market keeps to the months of demand, so no stock is filled to send back.
    market.goods[1].price = 40;
    expect(take(50)).toBeCloseTo(2 * DEFAULT_MARKET_SETTINGS.ruralGoodsStockMonths - market.goods[1].stock, 8);
  });

  it("pays the farms for the horses it takes and has the farms buy back the ones above the keep", () => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    const horses = { i: 1, name: "Horses", tags: ["draft", "liveAnimal"], unit: "head", value: 40 } as unknown as Good;
    setGoods([horses]);
    const market = {
      i: 1,
      goods: { 1: { stock: 1, price: 10 } },
      rawGoodDemand: { 1: 2 },
      marketTreasury: { balance: 1000 },
      foodLedger: { ruralHouseholdWealth: 100 }
    } as unknown as Market;
    const take = (offered: number) =>
      // biome-ignore lint/complexity/useLiteralKeys: private intake
      new MarketsModule().ruralIntake["takeUneatenLiveAnimals"](market, horses, market.goods[1], offered) as number;
    const keep = 2 * DEFAULT_MARKET_SETTINGS.ruralGoodsStockMonths;
    const taken = take(50);
    expect(market.marketTreasury?.balance).toBeCloseTo(1000 - taken * 10 * FARMGATE_PRICE_SHARE, 2);
    expect(getRuralHouseholdWealth(market)).toBeCloseTo(100 + taken * 10 * FARMGATE_PRICE_SHARE, 2);
    // Five heads above the keep: the farms pay for them at the farmgate price and take them back.
    market.goods[1].stock = keep + 5;
    const farms = getRuralHouseholdWealth(market);
    const cash = market.marketTreasury?.balance ?? 0;
    expect(take(0)).toBe(0);
    expect(market.goods[1].stock).toBeCloseTo(keep, 8);
    expect(getRuralHouseholdWealth(market)).toBeCloseTo(farms - 5 * 10 * FARMGATE_PRICE_SHARE, 2);
    expect(market.marketTreasury?.balance).toBeCloseTo(cash + 5 * 10 * FARMGATE_PRICE_SHARE, 2);
    // A farm purse that pays for two heads takes back two.
    market.goods[1].stock = keep + 5;
    if (market.foodLedger) market.foodLedger.ruralHouseholdWealth = 2 * 10 * FARMGATE_PRICE_SHARE;
    take(0);
    expect(market.goods[1].stock).toBeCloseTo(keep + 3, 8);
    expect(getRuralHouseholdWealth(market)).toBeCloseTo(0, 2);
  });
});

describe("shared clothing trade demand", () => {
  beforeEach(() => initEconomyContext({ worldContext } as unknown as ExtensionAPI));
  afterEach(() => clearEconomyContext());
  it("uses paid bedding orders for trade without borrowing from another household purse", () => {
    worldContext.populationRate = 1000;
    worldContext.urbanization = 1;
    worldContext.pack = {
      burgs: [{ i: 1, market: 1, population: 10 }],
      cells: { i: [] },
      states: []
    } as unknown as PackedGraph;
    const blankets: Good = {
      i: 1,
      name: "Wool Blankets",
      tags: ["clothing"],
      unit: "blanket lot",
      value: 8,
      icon: "",
      color: "",
      demandCoverage: {}
    };
    const garments: Good = { ...blankets, i: 2, name: "Wool Garments", value: 130, demandCoverage: { clothing: 1 } };
    setGoods([blankets, garments]);
    setMarkets([
      { i: 1, centerBurgId: 1, color: "", goods: { 1: { stock: 0, price: 8 }, 2: { stock: 0, price: 130 } } }
    ]);
    setBurgMarketLedgers([{ burgId: 1, marketId: 1, merchants: [], householdWealth: 0 }]);
    const market = new MarketsModule();
    expect(calculateGoodDemand(market, blankets, 10, 10, 0, 0, 8, 1)).toBe(0);
    expect(calculateGoodDemand(market, garments, 10, 10, DEMAND_TARGET_FACTORS.clothing, 0, 130, 1)).toBe(0);
    // A purse that pays for the wardrobes and the blankets both.
    setBurgMarketLedgers([{ burgId: 1, marketId: 1, merchants: [], householdWealth: 10_000 }]);
    expect(calculateGoodDemand(market, blankets, 10, 10, 0, 0, 8, 1)).toBeCloseTo(
      ((10_000 / 5) * 2) / 8 / 100 / 12,
      10
    );
    expect(calculateGoodDemand(market, garments, 10, 10, DEMAND_TARGET_FACTORS.clothing, 0, 130, 1)).toBeCloseTo(
      (10 * getWardrobesPerPersonYear().total) / 12,
      10
    );
  });

  it("keeps the total population demand unchanged when linen and wool wardrobes are added", () => {
    const good = (i: number, name: string): Good => ({
      i,
      name,
      tags: ["clothing"],
      unit: "wardrobe lot",
      value: 130,
      icon: "",
      color: "",
      demandCoverage: { clothing: 1 }
    });
    const garments = good(1, "Garments");
    const linen = good(2, "Linen Garments");
    const market = new MarketsModule();
    setGoods([garments]);
    const before = calculateGoodDemand(market, garments, 10, 100, collectConsumerDemand([garments])[1], 0);
    const wool = good(3, "Wool Garments");
    setGoods([garments, linen, wool]);
    const factors = collectConsumerDemand([garments, linen, wool]);
    const after = [garments, linen, wool].reduce(
      (sum, g) => sum + calculateGoodDemand(market, g, 10, 100, factors[g.i], 0),
      0
    );
    expect(after).toBeCloseTo(before, 10);
  });
});
