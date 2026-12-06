import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PERENNIAL_CROP_PROFILES } from "@/data/perennialCrops";
import { STAPLE_CROP_PROFILES } from "@/data/stapleCrops";
import {
  clearEconomyContext,
  getOrCreateFaunaStockTable,
  initEconomyContext,
  setCultivableArea,
  setCultivatedArea,
  setFarmLaborRequired,
  setFoodPotential,
  setGoodCellColumn,
  setGoods,
  setHuntingWorkers,
  setMarketCellColumn,
  setMarkets,
  setViticultureRequiredWorkers,
  setViticultureWorkers
} from "@/extensions/economy/economyContext";
import type { WorldContext } from "@/extensions/hostCore";
import { simulationContext, worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import { harvestWood } from "./forestStock";
import { Goods } from "./goods-generator";
import { getCellProduction, getGatheredForageEffort } from "./production-utils";
import { GAME_YIELD_PER_HUNTER_PER_MONTH } from "./ruralOccupationAllocation";

describe("getCellProduction forest-stock integration", () => {
  afterEach(() => {
    clearEconomyContext();
    simulationContext.extensions = {};
  });

  beforeEach(() => {
    simulationContext.extensions = {};
    initEconomyContext({ worldContext, simulationContext } as unknown as ExtensionAPI);
    const goods = [
      {
        i: 0,
        name: "Wood",
        value: 1,
        tags: [],
        unit: "pile",
        icon: "icon",
        color: "#fff",
        distribution: "1",
        recipes: [],
        demandCoverage: {}
      },
      {
        i: 1,
        name: "Stone",
        value: 1,
        tags: [],
        unit: "pile",
        icon: "icon",
        color: "#fff",
        distribution: "1",
        recipes: [],
        demandCoverage: {}
      }
    ];
    worldContext.pack = {
      goods,
      cultures: [],
      burgs: [],
      zones: [],
      cells: {
        biomeCode: new Uint8Array([6]),
        culture: new Uint16Array([0]),
        state: new Uint16Array([0]),
        religion: new Uint16Array([0]),
        burg: new Uint16Array([0]),
        good: new Uint16Array([0]),
        pop: [10],
        h: new Uint8Array([50]),
        c: [[]],
        area: new Float32Array([1]),
        forestCover: new Float32Array([1]),
        forestStock: new Float32Array([1])
      }
    } as unknown as PackedGraph;
    // Economy-owned fields live on the simulation slice when simulationContext is live.
    setGoods(goods as never);
    setGoodCellColumn(new Uint16Array([0]));
    Goods.sync();
  });

  it("reduces only Wood output for a logged cell, leaving other goods untouched", () => {
    const biomeProduction = {
      6: [
        { goodId: 0, production: 1 },
        { goodId: 1, production: 1 }
      ]
    };

    const before = getCellProduction(0, biomeProduction);
    expect(before[0]).toBeGreaterThan(0);
    expect(before[1]).toBeGreaterThan(0);

    harvestWood(0, 750); // 100 ha at 150 m³/ha hold 1,500 Wood units; 750 fell half of it
    const after = getCellProduction(0, biomeProduction);

    expect(after[0]).toBeCloseTo(before[0] * 0.5, 5);
    expect(after[1]).toBe(before[1]);
  });

  it("does nothing when no logging was registered", () => {
    const biomeProduction = { 6: [{ goodId: 0, production: 1 }] };
    const before = getCellProduction(0, biomeProduction);
    const after = getCellProduction(0, biomeProduction);
    expect(after[0]).toBe(before[0]);
  });

  it("does not turn a mapped mineral Good into population-proportional supply", () => {
    setGoods([
      {
        i: 2,
        name: "Iron Ore",
        value: 4,
        tags: ["ore"],
        unit: "wagon",
        icon: "iron",
        color: "#777",
        distribution: "true"
      }
    ]);
    setGoodCellColumn(new Uint16Array([2]));
    Goods.sync();

    expect(getCellProduction(0, {})[2]).toBeUndefined();
  });
});

describe("getCellProduction seasonal food output", () => {
  afterEach(() => {
    clearEconomyContext();
  });

  // y (of graphHeight=100) -> latitude = 90 - (y/100)*180, since mapCoordinates = { latN: 90, latT: 180 }.
  const setUpWithMonth = (month: number, y = 40) => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    worldContext.mapCoordinates = { latN: 90, latT: 180 };
    worldContext.graphHeight = 100;
    worldContext.graphWidth = 100;
    worldContext.options = { month, axialTilt: 23.5 } as unknown as WorldContext["options"];
    worldContext.pack = {
      goods: [
        {
          i: 0,
          name: "Grain",
          value: 1,
          tags: ["food"],
          unit: "bushel",
          icon: "icon",
          color: "#fff",
          distribution: "1",
          recipes: [],
          demandCoverage: {},
          crop: STAPLE_CROP_PROFILES.Wheat
        }
      ],
      cultures: [],
      burgs: [],
      zones: [],
      cells: {
        biomeCode: new Uint8Array([6]),
        culture: new Uint16Array([0]),
        state: new Uint16Array([0]),
        religion: new Uint16Array([0]),
        burg: new Uint16Array([0]),
        good: new Uint16Array([0]),
        pop: [10],
        h: new Uint8Array([50]),
        c: [[]],
        p: [[0, y]]
      }
    } as unknown as PackedGraph;
    worldContext.grid = {
      points: [[0, y]],
      cells: { i: new Uint16Array([0]), temp: new Int8Array([8]), prec: new Uint8Array([45]) }
    } as WorldContext["grid"];
    Goods.sync();
  };

  it("uses the actual monthly cereal harvest and leaves winter without new crop output", () => {
    const biomeProduction = { 6: [{ goodId: 0, production: 1 }] };
    const outputs = Array.from({ length: 12 }, (_, m) => {
      setUpWithMonth(m + 1, 25); // 45N, annual mean 8C
      return getCellProduction(0, biomeProduction)[0] ?? 0;
    });
    expect(outputs[0]).toBe(0);
    expect(Math.max(...outputs)).toBeGreaterThan(0);
    expect(outputs.filter(v => v > 0).length).toBeLessThan(12);
  });

  it("does not make a seasonal cereal continuous merely because it is near the equator", () => {
    const biomeProduction = { 6: [{ goodId: 0, production: 1 }] };
    const outputs = Array.from({ length: 12 }, (_, m) => {
      setUpWithMonth(m + 1, 48.89);
      return getCellProduction(0, biomeProduction)[0] ?? 0;
    });
    expect(Math.max(...outputs)).toBeGreaterThan(0);
    expect(outputs.filter(v => v > 0).length).toBeLessThan(12);
  });

  it("renders a climate-suitable orchard in its annual harvest window", () => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    const apples = {
      i: 8,
      name: "Apples",
      value: 2.2,
      tags: ["food", "fruit", "freshFood", "perennialCrop"],
      unit: "lot",
      icon: "icon",
      color: "#fff",
      chance: 0,
      perennialCrop: PERENNIAL_CROP_PROFILES.Apples,
      demandCoverage: {}
    };
    worldContext.mapCoordinates = { latN: 90, latT: 180 };
    worldContext.graphHeight = 100;
    worldContext.graphWidth = 100;
    worldContext.distanceScale = 1;
    worldContext.options = { month: 9, axialTilt: 23.5 } as WorldContext["options"];
    worldContext.pack = {
      goods: [apples],
      cultures: [],
      burgs: [],
      zones: [],
      cells: {
        i: new Uint16Array([0]),
        biomeCode: new Uint8Array([6]),
        culture: new Uint16Array([0]),
        state: new Uint16Array([0]),
        religion: new Uint16Array([0]),
        burg: new Uint16Array([0]),
        good: new Uint16Array([0]),
        pop: new Float32Array([100]),
        h: new Uint8Array([50]),
        area: new Float32Array([50]),
        c: [[]],
        p: [[0, 20]]
      }
    } as unknown as PackedGraph;
    worldContext.biomesData = {
      habitability: [0, 0, 0, 0, 0, 0, 100],
      tags: [[], [], [], [], [], [], ["arable"]]
    } as never;
    worldContext.grid = {
      points: [[0, 20]],
      cells: { i: new Uint16Array([0]), temp: new Int8Array([12]), prec: new Uint8Array([12]) }
    } as WorldContext["grid"];
    setGoods([apples] as never);
    setGoodCellColumn(new Uint16Array([0]));
    setCultivatedArea(new Float32Array([0]));
    setViticultureRequiredWorkers(new Float32Array([1]));
    setViticultureWorkers(new Float32Array([1]));
    Goods.sync();

    const outputs = Array.from({ length: 12 }, (_, m) => {
      worldContext.options = { month: m + 1, axialTilt: 23.5 } as WorldContext["options"];
      return getCellProduction(0, {})[apples.i] ?? 0;
    });
    expect(Math.max(...outputs)).toBeGreaterThan(0);
    expect(outputs[0]).toBe(0);
  });
});

describe("getCellProduction staple-food land-use output", () => {
  afterEach(() => {
    clearEconomyContext();
  });

  it("renders Grain only from active cultivated land, not its forest biome rate", () => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    const grain = {
      i: 0,
      name: "Grain",
      value: 1,
      tags: ["food", "stapleFood"],
      unit: "bushel",
      icon: "icon",
      color: "#fff",
      distribution: "1",
      recipes: [],
      demandCoverage: {}
    };
    worldContext.pack = {
      goods: [grain],
      cultures: [],
      burgs: [],
      zones: [],
      cells: {
        i: new Uint16Array([0]),
        biomeCode: new Uint8Array([6]),
        culture: new Uint16Array([0]),
        state: new Uint16Array([0]),
        religion: new Uint16Array([0]),
        burg: new Uint16Array([0]),
        good: new Uint16Array([0]),
        pop: new Float32Array([10]),
        maleAdults: new Float32Array([1]),
        femaleAdults: new Float32Array([1]),
        h: new Uint8Array([50]),
        c: [[]]
      }
    } as unknown as PackedGraph;
    setGoods([grain] as never);
    Goods.sync();
    setCultivableArea(new Float32Array([20]));
    setCultivatedArea(new Float32Array([10]));
    setFarmLaborRequired(new Float32Array([2]));
    setFoodPotential(new Float32Array([100]));

    const cultivatedOutput = getCellProduction(0, { 6: [{ goodId: grain.i, production: 99 }] })[grain.i];
    expect(cultivatedOutput).toBe(50);

    setCultivatedArea(new Float32Array([0]));
    expect(getCellProduction(0, { 6: [{ goodId: grain.i, production: 99 }] })[grain.i]).toBeUndefined();
  });

  it("keeps Grain visible for a cultivated inhabited cell when adult columns lag behind", () => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    const grain = {
      i: 0,
      name: "Grain",
      value: 1,
      tags: ["food", "stapleFood"],
      unit: "bushel",
      icon: "icon",
      color: "#fff",
      distribution: "1",
      recipes: [],
      demandCoverage: {}
    };
    worldContext.pack = {
      goods: [grain],
      cultures: [],
      burgs: [],
      zones: [],
      cells: {
        i: new Uint16Array([0]),
        biomeCode: new Uint8Array([6]),
        culture: new Uint16Array([0]),
        state: new Uint16Array([0]),
        religion: new Uint16Array([0]),
        burg: new Uint16Array([0]),
        good: new Uint16Array([0]),
        pop: new Float32Array([10]),
        maleAdults: new Float32Array([0]),
        femaleAdults: new Float32Array([0]),
        h: new Uint8Array([50]),
        c: [[]]
      }
    } as unknown as PackedGraph;
    setGoods([grain] as never);
    Goods.sync();
    setCultivableArea(new Float32Array([20]));
    setCultivatedArea(new Float32Array([10]));
    setFarmLaborRequired(new Float32Array([2]));
    setFoodPotential(new Float32Array([100]));

    expect(getCellProduction(0, {})[grain.i]).toBe(50);
  });
});

describe("getCellProduction preview option", () => {
  // Regression coverage for the 2026-08-07 bug: every non-production caller (map redraw,
  // CellInfo/tooltip hover, the Goods editor's report table) invoked getCellProduction() without
  // realizing it culls Game's wild fauna stock as a side effect on every call — repeated hovering
  // over the same cell silently drained it. Callers must now pass `{ preview: true }`.
  afterEach(() => {
    clearEconomyContext();
    simulationContext.extensions = {};
  });

  beforeEach(() => {
    simulationContext.extensions = {};
    initEconomyContext({ worldContext, simulationContext } as unknown as ExtensionAPI);
    const gameGood = {
      i: 0,
      name: "Game",
      value: 1,
      tags: ["food"],
      unit: "carcass",
      icon: "icon",
      color: "#fff",
      distribution: "1",
      recipes: [],
      demandCoverage: {}
    };
    worldContext.options = { ruralEcosystemDetail: "detailed" } as unknown as WorldContext["options"];
    worldContext.distanceScale = 1;
    worldContext.biomesData = { tags: [[], ["forest"]], habitability: [100, 100] } as never;
    worldContext.pack = {
      goods: [gameGood],
      cultures: [],
      burgs: [],
      states: [],
      zones: [],
      cells: {
        i: new Uint16Array([0]),
        biomeCode: new Uint8Array([1]),
        culture: new Uint16Array([0]),
        state: new Uint16Array([0]),
        religion: new Uint16Array([0]),
        burg: new Uint16Array([0]),
        good: new Uint16Array([0]),
        pop: [50],
        h: new Uint8Array([30]),
        area: new Float32Array([100]), // physicalHectares = 100 * 1^2 * 100 = 10,000 ha
        c: [[]],
        p: [[0, 50]] // latitude ~0 (equator) -> seasonal multiplier stays near 1, out of this test's way
      }
    } as unknown as PackedGraph;
    worldContext.mapCoordinates = { latN: 90, latT: 180 };
    worldContext.graphHeight = 100;
    setCultivatedArea(new Float32Array([0]));
    setGoods([gameGood] as never);
    setGoodCellColumn(new Uint16Array([0]));
    setHuntingWorkers(new Float32Array([3])); // desired = 3 * GAME_YIELD_PER_HUNTER_PER_MONTH
    Goods.sync();

    // Pin a stock smaller than one call's desired demand, so a real (non-preview) draw visibly
    // exhausts it on the very next call — independent of the wild carrying-capacity formula.
    const desired = 3 * GAME_YIELD_PER_HUNTER_PER_MONTH;
    const half = (desired * 0.5) / 3;
    getOrCreateFaunaStockTable()!["0:Game"] = { young: half, breeding: half, old: half };
  });

  it("preview: true never shrinks the fauna stock across repeat calls", () => {
    const biomeProduction = { 1: [{ goodId: 0, production: 1 }] };
    const stockBefore = { ...getOrCreateFaunaStockTable()!["0:Game"] };

    const first = getCellProduction(0, biomeProduction, { preview: true })[0];
    const second = getCellProduction(0, biomeProduction, { preview: true })[0];
    const third = getCellProduction(0, biomeProduction, { preview: true })[0];

    expect(first).toBeGreaterThan(0);
    expect(second).toBe(first);
    expect(third).toBe(first);
    expect(getOrCreateFaunaStockTable()!["0:Game"]).toEqual(stockBefore);
  });

  it("omitting preview (the real production path) draws the stock down across repeat calls", () => {
    const biomeProduction = { 1: [{ goodId: 0, production: 1 }] };

    const first = getCellProduction(0, biomeProduction)[0];
    const second = getCellProduction(0, biomeProduction)[0] ?? 0; // stock may be fully exhausted (0 -> omitted key)

    expect(first).toBeGreaterThan(0);
    expect(second).toBeLessThan(first);
  });
});

describe("getGatheredForageEffort", () => {
  afterEach(() => {
    clearEconomyContext();
    simulationContext.extensions = {};
  });

  it("scales gathered forage effort down linearly toward 5% near the 0.25 price floor", () => {
    initEconomyContext({ worldContext, simulationContext } as unknown as ExtensionAPI);
    const resin = { i: 11, name: "Resin", tags: ["naval"], value: 6 };
    setGoods([resin as never]);
    setMarketCellColumn(new Uint16Array([1]));

    setMarkets([
      {
        i: 1,
        centerBurgId: 1,
        color: "#000",
        goods: { 11: { stock: 10, price: 6 } },
        rawGoodDemand: { 11: 1 }
      } as never
    ]);
    expect(getGatheredForageEffort(0, resin as never)).toBe(1);

    // At the 0.25 price floor (price = 1.5 against value 6), effort drops to the 5% minimum.
    setMarkets([
      {
        i: 1,
        centerBurgId: 1,
        color: "#000",
        goods: { 11: { stock: 50, price: 1.5 } },
        rawGoodDemand: { 11: 1 }
      } as never
    ]);
    expect(getGatheredForageEffort(0, resin as never)).toBeCloseTo(0.05, 5);
  });
});
