import { afterEach, beforeEach, expect, it } from "vitest";
import {
  clearEconomyContext,
  getConstructionOperations,
  getQuarryOperations,
  getSaltworks,
  getVolcanicOperations,
  initEconomyContext,
  setConstructionOperations,
  setMarketCellColumn,
  setMarkets,
  setQuarryOperations,
  setSaltworks,
  setVolcanicOperations
} from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import { reanchorBurgWorks } from "./burgWorksMarkets";
import type { ConstructionOperation } from "./constructionEmploymentTypes";
import type { Market } from "./marketTypes";
import type { QuarryOperation } from "./quarryOperationsTypes";
import type { Saltworks } from "./saltLogisticsTypes";
import type { VolcanicOperation } from "./volcanicOperationsTypes";

beforeEach(() => {
  worldContext.pack = {
    burgs: [{ i: 0 }, { i: 1, cell: 1 }, { i: 2, cell: 2 }, { i: 3, cell: 3, removed: true }],
    cells: { i: [0, 1, 2, 3] }
  } as unknown as PackedGraph;
  initEconomyContext({ worldContext } as unknown as ExtensionAPI);
  setMarkets([
    { i: 1, centerBurgId: 1, goods: {} },
    { i: 2, centerBurgId: 2, goods: {} }
  ] as unknown as Market[]);
});

afterEach(() => {
  setQuarryOperations([]);
  setSaltworks([]);
  setVolcanicOperations([]);
  setConstructionOperations([]);
  clearEconomyContext();
});

it("moves quarries, volcanic works and builders to the market that serves their burg, and nothing else", () => {
  setMarketCellColumn(Uint16Array.from([0, 2, 2, 2]));
  setQuarryOperations([
    { i: 1, burgId: 1, marketId: 1, quarryWorkers: 7, annualOutputTons: { stone: 5 } },
    { i: 2, burgId: 2, marketId: 2 },
    { i: 3, burgId: 3, marketId: 1 }
  ] as QuarryOperation[]);
  setVolcanicOperations([{ i: 1, burgId: 1, marketId: 1, volcanicWorkers: 4 }] as VolcanicOperation[]);
  setConstructionOperations([{ i: 1, burgId: 1, marketId: 1, dwellingStock: 9 }] as ConstructionOperation[]);

  expect(reanchorBurgWorks()).toBe(3);

  expect(getQuarryOperations()).toEqual([
    { i: 1, burgId: 1, marketId: 2, quarryWorkers: 7, annualOutputTons: { stone: 5 } },
    { i: 2, burgId: 2, marketId: 2 },
    { i: 3, burgId: 3, marketId: 1 }
  ]);
  expect(getVolcanicOperations()).toEqual([{ i: 1, burgId: 1, marketId: 2, volcanicWorkers: 4 }]);
  expect(getConstructionOperations()).toEqual([{ i: 1, burgId: 1, marketId: 2, dwellingStock: 9 }]);
  expect(reanchorBurgWorks()).toBe(0);
});

it("leaves a burg that no live market serves alone", () => {
  setMarketCellColumn(Uint16Array.from([0, 0, 9, 0]));
  setQuarryOperations([
    { i: 1, burgId: 1, marketId: 1 },
    { i: 2, burgId: 2, marketId: 2 }
  ] as QuarryOperation[]);

  expect(reanchorBurgWorks()).toBe(0);
  expect(getQuarryOperations().map(operation => operation.marketId)).toEqual([1, 2]);
});

it("moves saltworks to the market whose land holds their shore, and leaves those no live market serves", () => {
  setMarketCellColumn(Uint16Array.from([0, 2, 2, 9]));
  setSaltworks([
    { i: 1, cellId: 1, marketId: 1, annualCapacityBags: 900 },
    { i: 2, cellId: 2, marketId: 2 },
    { i: 3, cellId: 3, marketId: 1 }
  ] as Saltworks[]);

  expect(reanchorBurgWorks()).toBe(1);
  expect(getSaltworks().map(works => works.marketId)).toEqual([2, 2, 1]);
  expect(getSaltworks()[0].annualCapacityBags).toBe(900);
});
