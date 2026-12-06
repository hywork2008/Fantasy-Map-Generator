import { afterEach, beforeEach, expect, it } from "vitest";
import { getEconomySlice } from "@/extensions/economy/context/economyApi";
import {
  clearEconomyContext,
  initEconomyContext,
  setCaravans,
  setGoods,
  setMarkets
} from "@/extensions/economy/economyContext";
import { simulationContext, worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI } from "@/extensions/hostTypes";
import { Caravans } from "./caravans";
import { ExportStaging } from "./exportStaging";
import { recordGoodFlow } from "./goodsBalanceLedger";
import {
  compactLivestockLotLedger,
  discardLivestockCargo,
  getLivestockLotLedger,
  mergeOldMarketLivestockLots
} from "./livestockLots";
import type { Caravan } from "./marketTypes";
import { commitSlaughter } from "./slaughterTransactions";

beforeEach(() => {
  simulationContext.extensions = {};
  initEconomyContext({ worldContext, simulationContext } as unknown as ExtensionAPI);
  setGoods([{ i: 1, name: "Pig", tags: ["liveAnimal", "food"], value: 1 }] as never);
  setMarkets([{ i: 1, goods: { 1: { stock: 0, price: 1 } } }] as never);
});
afterEach(() => {
  clearEconomyContext();
  simulationContext.extensions = {};
});

function move(
  direction: "source" | "sink",
  units: number,
  closing: number,
  extra: Partial<Parameters<typeof recordGoodFlow>[0]> = {}
) {
  const market = (getEconomySlice()!.markets as { goods: Record<number, { stock: number }> }[])[0];
  market.goods[1].stock = closing;
  recordGoodFlow({
    direction,
    category: direction === "source" ? "ruralHarvest" : "recipeInput",
    goodId: 1,
    marketId: 1,
    units,
    ...extra
  });
}

it("keeps unknown opening stock separate, then debits legacy processing without duplicating live property", () => {
  move("source", 2, 2.5, { livestockSourceCellId: 7 });
  const ledger = getLivestockLotLedger()!;
  expect(Object.values(ledger.lots).map(lot => [lot.sourceCellId, lot.heads])).toEqual([
    [null, 0.5],
    [7, 2]
  ]);
  move("sink", 1, 1.5);
  expect(Object.values(ledger.lots).map(lot => [lot.sourceCellId, lot.heads])).toEqual([[7, 1.5]]);
  expect(Object.values(ledger.lots)[0].ownerId).toBeNull();
  move("sink", 1.5, 0);
  expect(Object.values(ledger.lots)).toEqual([]);
  expect(ledger.exits.unknown.recipeInput).toBe(0.5);
  expect(Object.values(ledger.shipments)[0]).toMatchObject({ sourceCellId: 7, species: "Pig", heads: 2 });
});

it("restores a live purchase with its origin and owner and feeds the common carcass transaction", () => {
  move("source", 2, 2, { livestockSourceCellId: 7 });
  const source = Object.values(getLivestockLotLedger()!.lots)[0].shipmentId;
  move("sink", 1, 1, { category: "burgDemand", livestockBuyerId: "burg:3" });
  getEconomySlice()!.livestockLots = JSON.parse(JSON.stringify(getLivestockLotLedger()));
  const ledger = getLivestockLotLedger()!;
  const owned = Object.values(ledger.lots).find(lot => lot.status === "owned")!;
  expect(owned.shipmentId).toBe(source);
  expect(owned.sourceCellId).toBe(7);
  const state = { lots: ledger.lots, receipts: {}, portions: {} };
  const request = {
    id: "test-batch",
    lotId: owned.id,
    ownerId: "burg:3",
    locationId: "market:1",
    period: 15601,
    heads: 1
  };
  // Synthetic fixture; no production yield is configured by this test.
  const profile = {
    id: "test-only",
    version: 1,
    species: "Pig",
    calibration: "verified" as const,
    carcassKgPerHead: 10,
    leanKgPerHead: 6,
    edibleFatKgPerHead: 1,
    otherCarcassKgPerHead: 3
  };
  commitSlaughter(state, request, profile);
  commitSlaughter(state, request, profile);
  expect(owned.heads).toBe(0);
  move("sink", 1, 0);
  expect(Object.values(ledger.lots).filter(lot => lot.status === "market")).toEqual([]);
  expect(Object.keys(state.receipts)).toHaveLength(1);
});

it("drops attribution on unrecorded depletion and never invents import provenance", () => {
  move("source", 2, 2, { livestockSourceCellId: 7 });
  // An uninstrumented change has already removed one head before this import.
  move("source", 1, 2, { category: "importArrival" });
  const lots = Object.values(getLivestockLotLedger()!.lots);
  expect(lots.reduce((sum, lot) => sum + lot.heads, 0)).toBe(2);
  expect(lots.every(lot => lot.sourceCellId === null && !lot.shipmentId && lot.ownerId === null)).toBe(true);
});

it("preserves aggregate ages through staging, partial loading, reload, arrival and cancellation", () => {
  move("source", 4, 4, { livestockSourceCellId: 7, livestockCohorts: { young: 1, breeding: 2, old: 1 } });
  const lot = ExportStaging.bookFromRetail({
    marketId: 1,
    destinationMarketId: 2,
    goodId: 1,
    units: 3,
    unitCost: 0,
    requireCapital: false
  })!;
  const loaded = ExportStaging.takeFromLot(lot.id, 1);
  getEconomySlice()!.livestockLots = JSON.parse(JSON.stringify(getLivestockLotLedger()));
  const ledger = getLivestockLotLedger()!;
  const transit = loaded.livestockCargoIds!.map(id => ledger.lots[id]);
  expect(transit[0].cohortHeads).toEqual({ young: 0.25, breeding: 0.5, old: 0.25 });
  expect(transit[0].status).toBe("transit");
  // Return at another market uses the same arrival path as unloaded cargo.
  const markets = getEconomySlice()!.markets as {
    i: number;
    centerBurgId?: number;
    goods: Record<number, { stock: number; price: number }>;
  }[];
  markets.push({ i: 2, goods: { 1: { stock: 0, price: 1 } } });
  worldContext.distanceScale = 1;
  worldContext.pack.burgs = [{ i: 0 }, { i: 1, cell: 1, x: 0, y: 0, market: 2 }] as never;
  worldContext.pack.states = [];
  markets[1].centerBurgId = 1;
  setCaravans([
    {
      i: 1,
      seller: 1,
      sellerType: "market",
      buyer: 2,
      buyerType: "market",
      payload: [{ goodId: 1, dealId: 1, units: 1, value: 1, livestockCargoIds: loaded.livestockCargoIds }],
      units: 1,
      value: 1,
      routeSegments: [],
      totalDistance: 0,
      currentDistance: 0,
      travelLegs: [{ endKm: 0, speedKmPerDay: 1 }],
      state: "transit"
    } as unknown as Caravan
  ]);
  expect(Caravans.tick(1).arrived).toHaveLength(1);
  const arrived = Object.values(ledger.lots).find(row => row.status === "market" && row.marketId === 2)!;
  expect(arrived.sourceCellId).toBe(7);
  expect(arrived.cohortProvenance).toBe("aggregate");
  expect(arrived.cohortHeads).toEqual({ young: 0.25, breeding: 0.5, old: 0.25 });
  expect(ExportStaging.cancelLot(lot.id)).toBe(2);
  expect(Object.values(ledger.lots).filter(row => row.status === "transit")).toEqual([]);
  expect(Object.values(ledger.lots).reduce((sum, row) => sum + row.heads, 0)).toBe(4);
  discardLivestockCargo(loaded.livestockCargoIds);
  expect(arrived.heads).toBe(1);
});

it("removes transport losses from cargo without debiting market stock again", () => {
  move("source", 3, 3, { livestockSourceCellId: 7, livestockCohorts: { young: 0, breeding: 2, old: 1 } });
  const lot = ExportStaging.bookFromRetail({
    marketId: 1,
    destinationMarketId: 2,
    goodId: 1,
    units: 2,
    unitCost: 0,
    requireCapital: false
  })!;
  const loaded = ExportStaging.takeFromLot(lot.id, 2);
  discardLivestockCargo(loaded.livestockCargoIds, 0.5);
  ExportStaging.returnUnitsToRetail(1, 1, 1.5, loaded.livestockCargoIds);
  const ledger = getLivestockLotLedger()!;
  expect(Object.values(ledger.lots).reduce((sum, row) => sum + row.heads, 0)).toBe(2.5);
  expect(Object.values(ledger.lots).filter(row => row.status === "transit")).toEqual([]);
  expect(Object.values(ledger.exits).reduce((sum, row) => sum + (row.transportLoss ?? 0), 0)).toBe(0.5);
});

it("invalidates stale owner provenance when physical owner inventory was consumed outside the ledger", () => {
  move("source", 2, 2, { livestockSourceCellId: 7 });
  move("sink", 2, 0, { category: "burgDemand", livestockBuyerId: "character:1" });
  // Only one of the two purchased heads remains in the character's physical inventory.
  move("source", 1, 1, { category: "importArrival", livestockSellerId: "character:1", livestockOwnerOpeningUnits: 1 });
  const lots = Object.values(getLivestockLotLedger()!.lots);
  expect(lots).toHaveLength(1);
  expect(lots[0]).toMatchObject({ status: "market", heads: 1, sourceCellId: null, shipmentId: "" });
});

it("keeps legacy owner inventory unknown while preserving the unsold owner's remainder", () => {
  move("source", 1, 1, { category: "importArrival", livestockSellerId: "character:1", livestockOwnerOpeningUnits: 3 });
  const lots = Object.values(getLivestockLotLedger()!.lots);
  expect(lots.filter(lot => lot.ownerId === "character:1").reduce((sum, lot) => sum + lot.heads, 0)).toBe(2);
  expect(lots.filter(lot => lot.status === "market").reduce((sum, lot) => sum + lot.heads, 0)).toBe(1);
  expect(lots.every(lot => lot.sourceCellId === null && lot.shipmentId === "")).toBe(true);
});

it("retires consumed shipments into per-period exits and keeps provenance of live lots", () => {
  move("source", 2, 2, { livestockSourceCellId: 7 });
  move("source", 3, 5, { livestockSourceCellId: 8 });
  move("sink", 2.5, 2.5);
  const ledger = getLivestockLotLedger()!;
  const [consumed, live] = Object.keys(ledger.shipments);
  const period = ledger.shipments[consumed].period;
  expect(compactLivestockLotLedger()).toEqual({ shipments: 1, exits: 1 });
  expect(Object.keys(ledger.shipments)).toEqual([live]);
  expect(ledger.exits[consumed]).toBeUndefined();
  expect(ledger.exits[`retired:${period}`]).toEqual({ recipeInput: 2 });
  expect(ledger.exits[live]).toEqual({ recipeInput: 0.5 });
  expect(Object.values(ledger.lots).map(lot => [lot.shipmentId, lot.heads])).toEqual([[live, 2.5]]);
  expect(compactLivestockLotLedger()).toEqual({ shipments: 0, exits: 0 });
});

it("merges old market lots in FIFO place under an aggregate shipment and keeps recent lots", () => {
  move("source", 2, 2, { livestockSourceCellId: 7 });
  move("source", 3, 5, { livestockSourceCellId: 8 });
  move("source", 4, 9, { livestockSourceCellId: 9 });
  const ledger = getLivestockLotLedger()!;
  const [oldA, oldB, recent] = Object.values(ledger.lots);
  ledger.shipments[oldA.shipmentId].period = 0;
  ledger.shipments[oldB.shipmentId].period = 1;
  ledger.shipments[recent.shipmentId].period = 12;
  expect(mergeOldMarketLivestockLots(ledger, 13)).toBe(1);
  const lots = Object.values(ledger.lots);
  expect(lots.map(lot => [lot.id, lot.heads, lot.sourceCellId])).toEqual([
    [oldA.id, 5, null],
    [recent.id, 4, 9]
  ]);
  expect(ledger.shipments[lots[0].shipmentId]).toMatchObject({ sourceCellId: null, period: 1, heads: 5 });
  expect(compactLivestockLotLedger().shipments).toBe(2);
  move("sink", 6, 3);
  expect(Object.values(ledger.lots).map(lot => [lot.id, lot.heads])).toEqual([[recent.id, 3]]);
});
