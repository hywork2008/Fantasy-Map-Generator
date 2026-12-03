import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { worldContext } from "../../hostCore";
import type { ExtensionAPI, PackedGraph } from "../../hostTypes";
import {
  clearEconomyContext,
  getExportStagingLots,
  getMarkets,
  getMetallurgWorkOrders,
  getMintLedgers,
  getOverseasRelationLedgers,
  getQuarryOperations,
  getRailwayLinks,
  getStrategicProcurementOrders,
  initEconomyContext,
  setCaravans,
  setExportStagingLots,
  setGoods,
  setMarketCellColumn,
  setMarkets,
  setMetallurgWorkOrders,
  setMintLedgers,
  setOverseasRelationLedgers,
  setQuarryOperations,
  setRailwayLinks,
  setStrategicProcurementOrders
} from "../economyContext";
import { ExportStaging } from "./exportStaging";
import type { Good } from "./goods-generator";
import { replaceMarkets } from "./marketRegeneration";
import { Markets } from "./markets-generator";
import type { Caravan, ExportStagingLot, Market } from "./marketTypes";
import type { QuarryOperation } from "./quarryOperationsTypes";
import { SaltLogistics } from "./saltLogistics";

const market = (i: number, centerBurgId: number) => ({ i, centerBurgId, color: "", goods: {} }) as unknown as Market;
const burg = (i: number, x: number) => ({ i, cell: i, x, y: 0 });

// Burgs 1-4 stand on cells 1-4 along a line. Old markets: 1 at burg 1, 2 at burg 2, 3 at burg 4. New ones: 1 at burg 4
// and 2 at burg 1, which also takes burg 2's cell.
beforeEach(() => {
  worldContext.pack = {
    burgs: [{ i: 0 }, burg(1, 10), burg(2, 20), burg(3, 80), burg(4, 90)],
    cells: { i: [0, 1, 2, 3, 4], p: [0, 10, 20, 80, 90].map(x => [x, 0]) }
  } as unknown as PackedGraph;
  initEconomyContext({ worldContext } as unknown as ExtensionAPI);
  setGoods([{ i: 1, name: "Cloth", tags: [], unit: "", value: 7, icon: "", color: "" } as unknown as Good]);
  setMarkets([market(1, 1), market(2, 2), market(3, 4)]);
  vi.spyOn(SaltLogistics, "generate").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  setCaravans([]);
  setQuarryOperations([]);
  setRailwayLinks([]);
  setStrategicProcurementOrders([]);
  setOverseasRelationLedgers([]);
  setMetallurgWorkOrders([]);
  setMintLedgers([]);
  ExportStaging.clear();
  clearEconomyContext();
});

function regenerateTo(column: number[]): void {
  vi.spyOn(Markets, "generate").mockImplementation(() => {
    setMarkets([market(1, 4), market(2, 1)]);
    setMarketCellColumn(Uint16Array.from(column));
    return getMarkets();
  });
  replaceMarkets();
}

it("puts warehouse lots whose ends became one market back on its shelves, at the good's value", () => {
  const lot = { goodId: 1, unitCost: 1, units: 5 };
  setExportStagingLots([
    { ...lot, id: 1, marketId: 1, destinationMarketId: 2 },
    { ...lot, id: 2, marketId: 1, destinationMarketId: 3 }
  ] as ExportStagingLot[]);

  regenerateTo([0, 2, 2, 1, 1]);

  expect(getExportStagingLots()).toEqual([expect.objectContaining({ id: 2, marketId: 2, destinationMarketId: 1 })]);
  expect(getMarkets().find(entry => entry.i === 2)?.goods[1]).toMatchObject({ stock: 5, price: 7 });
});

it("sends cargo for a centre no market covers any more to the nearest market, not to the old number", () => {
  const caravan = { seller: 3, sellerType: "market", buyer: 1, buyerType: "market", state: "transit" } as Caravan;
  setCaravans([caravan]);

  regenerateTo([0, 0, 0, 0, 1]);

  expect([caravan.seller, caravan.buyer]).toEqual([1, 2]);
});

it("sends a quarry's stone to the market that now serves its burg, not to the one that took the old number", () => {
  setQuarryOperations([{ i: 1, burgId: 1, marketId: 1 }] as QuarryOperation[]);

  regenerateTo([0, 2, 2, 1, 1]);

  expect(getQuarryOperations()[0].marketId).toBe(2);
});

it("keeps colonies, railways and state purchases on the towns they served, and drops a railway with one end left", () => {
  setOverseasRelationLedgers([{ colonyPortMarketId: 3 }, {}] as ReturnType<typeof getOverseasRelationLedgers>);
  setRailwayLinks([
    { i: 1, fromMarketId: 1, toMarketId: 3 },
    { i: 2, fromMarketId: 1, toMarketId: 2 }
  ] as ReturnType<typeof getRailwayLinks>);
  setStrategicProcurementOrders([{ id: 1, sourceMarketId: 3, destinationMarketId: 2 }] as ReturnType<
    typeof getStrategicProcurementOrders
  >);

  regenerateTo([0, 2, 2, 1, 1]);

  expect(getOverseasRelationLedgers()).toEqual([{ colonyPortMarketId: 1 }, {}]);
  expect(getRailwayLinks()).toEqual([{ i: 1, fromMarketId: 2, toMarketId: 1 }]);
  expect(getStrategicProcurementOrders()).toEqual([{ id: 1, sourceMarketId: 1, destinationMarketId: 2 }]);
});

it("points towns' metal work and the mints at the markets that serve them now", () => {
  const { burgs } = worldContext.pack;
  for (const [i, state] of [
    [1, 7],
    [4, 8]
  ])
    Object.assign(burgs[i], { state, market: i === 1 ? 2 : 1, population: 1 });
  setMetallurgWorkOrders([
    { id: 1, ownerKind: "burg", ownerId: 1, destinationMarketId: 1, status: "queued", materials: [] },
    { id: 2, ownerKind: "burg", ownerId: 1, destinationMarketId: 1, status: "completed", materials: [] }
  ] as unknown as ReturnType<typeof getMetallurgWorkOrders>);
  setMintLedgers([{ stateId: 7, mintMarketId: 1 }] as ReturnType<typeof getMintLedgers>);

  regenerateTo([0, 2, 2, 1, 1]);

  expect(getMetallurgWorkOrders().map(order => order.destinationMarketId)).toEqual([2, 2]);
  expect(getMintLedgers()[0].mintMarketId).toBe(2);
});
