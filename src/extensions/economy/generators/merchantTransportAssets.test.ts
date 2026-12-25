import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearEconomyContext,
  getMarkets,
  getMerchantTransportLedgers,
  initEconomyContext,
  setFlowCycleHistory,
  setGoods
} from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import { type Burg, type ExtensionAPI, type PackedGraph, SHIP_CLASS_DEFINITIONS } from "@/extensions/hostTypes";
import type { Good } from "./goodsGeneratorTypes";
import type { TransportAllocation } from "./marketTypes";
import { LAND_HIRE_SHARE, MerchantTransportAssets } from "./merchantTransportAssets";
import {
  RIVER_BARGE_ROPE_COILS,
  RIVER_BARGE_ROPE_RECOVERY_SHARE,
  RIVER_BARGE_SALVAGE_WOOD_SHARE,
  RIVER_BARGE_WOOD_UNITS
} from "./riverBargeMaterials";

const steam = vi.hoisted(() => ({ adopted: false }));
vi.mock("@/generators/technologyProgress", async importOriginal => ({
  ...(await importOriginal<typeof import("@/generators/technologyProgress")>()),
  isTechnologyAtLeast: (technologyId: string) => technologyId === "coastalSteamNavigation" && steam.adopted
}));

const CART_ALLOCATION: TransportAllocation = {
  mode: "land",
  transportId: "cart",
  transportName: "Cart",
  unitCount: 1,
  capacitySlots: 80,
  usedSlots: 40,
  draftAnimalId: "horse",
  requiredDraftAnimals: 1
};

const SLOOP_SLOTS = SHIP_CLASS_DEFINITIONS.find(shipClass => shipClass.id === "sloop")?.cargoCapacitySlots ?? 0;

const SLOOP_ALLOCATION: TransportAllocation = {
  mode: "water",
  transportId: "sloop",
  transportName: "Sloop",
  unitCount: 1,
  capacitySlots: SLOOP_SLOTS,
  usedSlots: 75
};

const RIVER_BARGE_ALLOCATION: TransportAllocation = {
  mode: "river",
  transportId: "river-barge",
  transportName: "River barge",
  unitCount: 1,
  capacitySlots: 160,
  usedSlots: 100
};

describe("merchant transport assets", () => {
  const reservedHullIds: number[] = [];
  const releasedHullIds: number[] = [];
  const reserveHullListener = (event: Event) => {
    const detail = (event as CustomEvent<{ hullIds: number[]; result?: string }>).detail;
    reservedHullIds.push(...detail.hullIds);
    detail.result = "fulfilled";
  };
  const releaseHullListener = (event: Event) => {
    const detail = (event as CustomEvent<{ hullIds: number[]; result?: string }>).detail;
    releasedHullIds.push(...detail.hullIds);
    detail.result = "fulfilled";
  };

  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    worldContext.pack = {
      burgs: [{ i: 0 } as Burg, { i: 1, market: 1, population: 100 } as Burg, { i: 2, market: 2 } as Burg],
      markets: [
        { i: 1, centerBurgId: 1, color: "#000", goods: {} },
        { i: 2, centerBurgId: 2, color: "#111", goods: {} }
      ]
    } as unknown as PackedGraph;
    reservedHullIds.length = 0;
    releasedHullIds.length = 0;
    document.addEventListener("fmg:shipbuilding-merchant-hull-reservation-request", reserveHullListener);
    document.addEventListener("fmg:shipbuilding-merchant-hull-release-request", releaseHullListener);
  });

  afterEach(() => {
    MerchantTransportAssets.clear();
    document.removeEventListener("fmg:shipbuilding-merchant-hull-reservation-request", reserveHullListener);
    document.removeEventListener("fmg:shipbuilding-merchant-hull-release-request", releaseHullListener);
    clearEconomyContext();
  });

  it("combines available vehicle kinds and respects the draft animal and remaining hire capacity", () => {
    const ledger = MerchantTransportAssets.ensureLedger(1)!;
    for (const balance of ledger.landAssets) {
      balance.available = balance.assetId === "wagon" ? 0 : 1;
      // Exhaust the own-fleet hire allowance; only the specified local carriers remain.
      balance.hired = 1;
    }
    ledger.localCarriers = { packTrain: 1, cart: 2, wagon: 0 };
    const before = JSON.stringify(ledger);
    const convoy = MerchantTransportAssets.getAvailableLandConvoy(1, 120, "horse");
    expect(convoy).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ transportId: "cart", unitCount: 2, capacitySlots: 160, usedSlots: 84 }),
        expect.objectContaining({ transportId: "pack-train", unitCount: 1, capacitySlots: 36, usedSlots: 36 })
      ])
    );
    expect(JSON.stringify(ledger)).toBe(before);
    const reserved = MerchantTransportAssets.reserve(1, 10, convoy!);
    expect(reserved?.reservation.allocations.find(allocation => allocation.transportId === "cart")?.hiredUnits).toBe(1);
    const after = JSON.stringify(ledger);
    expect(MerchantTransportAssets.getAvailableLandConvoy(1, 1, "horse")).toBeNull();
    expect(JSON.stringify(ledger)).toBe(after);
  });

  it("reserves one market asset at a time and returns it on arrival", () => {
    const initial = MerchantTransportAssets.getAvailability(1).find(asset => asset.assetId === "cart");
    expect(initial?.available).toBeGreaterThan(0);

    const reservation = MerchantTransportAssets.reserve(1, 10, [CART_ALLOCATION]);
    expect(reservation).not.toBeNull();

    MerchantTransportAssets.depart(reservation?.reservation.id ?? -1);
    const inTransit = MerchantTransportAssets.getAvailability(1).find(asset => asset.assetId === "cart");
    expect(inTransit?.inTransit).toBe(1);

    MerchantTransportAssets.settleCaravan({ transportReservationId: reservation?.reservation.id }, "arrived");
    const returned = MerchantTransportAssets.getAvailability(1).find(asset => asset.assetId === "cart");
    expect(returned?.available).toBe(initial?.available);
    expect(returned?.inTransit).toBe(0);
  });

  it("hires carts beyond its own up to the hire share and gives them back after the trip", () => {
    const own = MerchantTransportAssets.getAvailability(1).find(asset => asset.assetId === "cart")?.available ?? 0;
    expect(own).toBeGreaterThan(0);
    const reservation = MerchantTransportAssets.reserve(1, 10, [{ ...CART_ALLOCATION, unitCount: own + 1 }]);
    expect(reservation?.reservation.allocations[0]).toMatchObject({ unitCount: own + 1, hiredUnits: 1 });
    expect(MerchantTransportAssets.getAvailability(1).find(asset => asset.assetId === "cart")?.available).toBe(0);
    // The hire share caps the carts the town's carriers can lend at once.
    const cap = Math.floor(own * LAND_HIRE_SHARE);
    expect(MerchantTransportAssets.reserve(1, 11, [{ ...CART_ALLOCATION, unitCount: cap }])).toBeNull();

    MerchantTransportAssets.depart(reservation?.reservation.id ?? -1);
    MerchantTransportAssets.recoverMaintenance(30);
    expect(MerchantTransportAssets.takeHiredVehicleAverage(1, "cart", 30)).toBeCloseTo(1);
    MerchantTransportAssets.settleCaravan({ transportReservationId: reservation?.reservation.id }, "lost");
    const after = MerchantTransportAssets.getAvailability(1).find(asset => asset.assetId === "cart");
    // Only the market's own carts go to repair; the hired one went home.
    expect(after?.maintenance).toBe(own);
    expect(after?.total).toBe(own);
  });

  it("loses a raided caravan's own carts with the horses the market paid for", () => {
    const own = MerchantTransportAssets.getAvailability(1).find(asset => asset.assetId === "cart")?.available ?? 0;
    MerchantTransportAssets.addAvailableLandAssets(1, "cart", 1, 0.8);
    const reservation = MerchantTransportAssets.reserve(1, 10, [{ ...CART_ALLOCATION, unitCount: own + 2 }]);
    expect(reservation?.reservation.allocations[0]).toMatchObject({ hiredUnits: 1 });
    MerchantTransportAssets.depart(reservation?.reservation.id ?? -1);
    MerchantTransportAssets.settleCaravan({ transportReservationId: reservation?.reservation.id }, "raided");

    const after = MerchantTransportAssets.getAvailability(1).find(asset => asset.assetId === "cart");
    expect(after?.total).toBe(0);
    expect(after?.maintenance).toBe(0);
    const balance = getMerchantTransportLedgers()
      .find(ledger => ledger.marketId === 1)
      ?.landAssets.find(asset => asset.assetId === "cart");
    expect(balance?.draftAnimalHeads).toBeUndefined();
    expect(balance?.hired).toBeUndefined();
  });

  it("places assets from lost caravans in maintenance before recovering them", () => {
    const reservation = MerchantTransportAssets.reserve(1, 10, [CART_ALLOCATION]);
    expect(reservation).not.toBeNull();
    MerchantTransportAssets.depart(reservation?.reservation.id ?? -1);
    MerchantTransportAssets.settleCaravan({ transportReservationId: reservation?.reservation.id }, "lost");

    expect(MerchantTransportAssets.getAvailability(1).find(asset => asset.assetId === "cart")?.maintenance).toBe(1);
    MerchantTransportAssets.recoverMaintenance(29);
    expect(MerchantTransportAssets.getAvailability(1).find(asset => asset.assetId === "cart")?.maintenance).toBe(1);
    MerchantTransportAssets.recoverMaintenance(1);
    const recovered = MerchantTransportAssets.getAvailability(1).find(asset => asset.assetId === "cart");
    expect(recovered?.maintenance).toBe(0);
    expect(recovered?.available).toBeGreaterThan(0);
  });

  it("uses a burg's home market as the stable dispatcher", () => {
    expect(MerchantTransportAssets.getDispatcherMarketId({ seller: 1, sellerType: "burg" })).toBe(1);
    expect(MerchantTransportAssets.getDispatcherMarketId({ seller: 1, sellerType: "market" })).toBe(1);
  });

  it("seeds land fleets at least to the burg floor", () => {
    const availability = MerchantTransportAssets.getAvailability(1);
    const pack = availability.find(asset => asset.assetId === "pack-train");
    const cart = availability.find(asset => asset.assetId === "cart");
    const wagon = availability.find(asset => asset.assetId === "wagon");
    // One burg → legacy floor pack=1, cart=1, wagon=1
    expect(pack?.total).toBeGreaterThanOrEqual(1);
    expect(cart?.total).toBeGreaterThanOrEqual(1);
    expect(wagon?.total).toBeGreaterThanOrEqual(1);
  });

  it("lets go a share of the vehicles that stood free all cycle beyond the burg floor", () => {
    MerchantTransportAssets.addAvailableLandAssets(1, "cart", 9);
    const cart = () => MerchantTransportAssets.ensureLedger(1)!.landAssets.find(asset => asset.assetId === "cart")!;
    expect(cart().available).toBe(10);
    MerchantTransportAssets.recoverMaintenance(1);
    const reservation = MerchantTransportAssets.reserve(1, 10, [{ ...CART_ALLOCATION, unitCount: 4 }]);
    MerchantTransportAssets.depart(reservation?.reservation.id ?? -1);
    MerchantTransportAssets.recoverMaintenance(1);

    // Six stood free every day; one is needed, and a quarter of the rest (rounded up) goes, but only after
    // six slack cycles in a row.
    for (let cycle = 1; cycle < 6; cycle++) {
      expect(MerchantTransportAssets.releaseIdleLandAssets(1)).toEqual({});
      MerchantTransportAssets.recoverMaintenance(1);
    }
    expect(MerchantTransportAssets.releaseIdleLandAssets(1)).toEqual({ cart: { count: 2, draftAnimalHeads: 0 } });
    expect(cart()).toMatchObject({ available: 4, inTransit: 4, idleLowWater: undefined, idleCycles: 6 });
  });

  it("tops up fleets from measured export demand without shrinking", () => {
    const ledger = MerchantTransportAssets.ensureLedger(1);
    expect(ledger).not.toBeNull();
    const cartBefore = ledger!.landAssets.find(asset => asset.assetId === "cart")!;
    const baseline = cartBefore.available + cartBefore.reserved + cartBefore.inTransit + cartBefore.maintenance;

    // Inject A0 history with large export slots for market 1 (3+ cycles).
    setFlowCycleHistory(
      [0, 1, 2].map(cycleIndex => ({
        cycleIndex,
        year: 1000,
        month: cycleIndex + 1,
        day: 1,
        samples: [
          {
            marketId: 1,
            goodId: 1,
            cycleDemand: 10,
            cycleProduction: 50,
            cycleExport: 40,
            cycleImport: 0,
            endStock: 20,
            cargoSlotsPerUnit: 5,
            monthsOfCover: 2
          }
        ]
      }))
    );

    MerchantTransportAssets.topUpFleetsFromExportDemand();
    const cartAfter = ledger!.landAssets.find(asset => asset.assetId === "cart")!;
    const totalAfter = cartAfter.available + cartAfter.reserved + cartAfter.inTransit + cartAfter.maintenance;
    expect(totalAfter).toBeGreaterThanOrEqual(baseline);
    // Large export (40 units * 5 slots * 12 / 3 cycles annualized heavily) should grow the fleet.
    expect(totalAfter).toBeGreaterThan(baseline);
  });

  const sendBargeDownstream = (ropeCoils = 0) => {
    MerchantTransportAssets.addAvailableRiverAssets(1, 1, ropeCoils);
    const reservation = MerchantTransportAssets.reserve(1, 10, [RIVER_BARGE_ALLOCATION]);
    expect(reservation).not.toBeNull();
    MerchantTransportAssets.depart(reservation?.reservation.id ?? -1);
    MerchantTransportAssets.settleCaravan(
      { transportReservationId: reservation?.reservation.id, buyer: 2, buyerType: "burg" },
      "arrived"
    );
  };
  const bargesAt = (marketId: number) =>
    MerchantTransportAssets.getAvailability(marketId).find(asset => asset.assetId === "river-barge")?.available ?? 0;

  it("breaks up a one-way barge for its wood where it lands, before steam towing", () => {
    setGoods([{ i: 1, name: "Wood", value: 1, tags: [] } as unknown as Good]);
    sendBargeDownstream();

    expect(bargesAt(1)).toBe(0);
    expect(bargesAt(2)).toBe(0);
    const destination = getMarkets().find(market => market.i === 2);
    expect(destination?.goods[1]?.stock).toBeCloseTo(RIVER_BARGE_WOOD_UNITS * RIVER_BARGE_SALVAGE_WOOD_SHARE);
  });

  it("takes back the rope a one-way barge was bound with, and none from a barge bound without it", () => {
    setGoods([
      { i: 1, name: "Wood", value: 1, tags: [] },
      { i: 2, name: "Ropes", value: 6, tags: [] }
    ] as unknown as Good[]);
    sendBargeDownstream();
    const destination = getMarkets().find(market => market.i === 2);
    expect(destination?.goods[2]?.stock ?? 0).toBe(0);

    sendBargeDownstream(RIVER_BARGE_ROPE_COILS);
    expect(destination?.goods[2]?.stock).toBeCloseTo(RIVER_BARGE_ROPE_COILS * RIVER_BARGE_ROPE_RECOVERY_SHARE);
    const ledger = getMerchantTransportLedgers().find(entry => entry.marketId === 1);
    expect(ledger?.riverAssets[0].ropeCoils ?? 0).toBe(0);
  });

  it("moves an arrived river barge to the destination market once steam navigation is adopted", () => {
    steam.adopted = true;
    try {
      worldContext.pack.burgs[1].state = 1;
      sendBargeDownstream();
      expect(bargesAt(1)).toBe(0);
      expect(bargesAt(2)).toBe(1);
    } finally {
      steam.adopted = false;
    }
  });

  it("orders barges for river cargo that found none, less those already afloat", () => {
    MerchantTransportAssets.recordRiverBargeShortfall(1, 400);
    expect(MerchantTransportAssets.takeRiverBargeTarget(1)).toBe(3);
    expect(MerchantTransportAssets.takeRiverBargeTarget(1)).toBe(0);
    MerchantTransportAssets.addAvailableRiverAssets(1, 1);
    MerchantTransportAssets.recordRiverBargeShortfall(1, 400);
    expect(MerchantTransportAssets.takeRiverBargeTarget(1)).toBe(2);
  });

  it("builds one barge per strategic request however often it is retried", () => {
    for (let attempt = 0; attempt < 50; attempt++)
      MerchantTransportAssets.recordStrategicRiverShortfall(1, "3:97:shipbuilding", 0.01);
    MerchantTransportAssets.recordStrategicRiverShortfall(1, "3:5:metallurg", 200);

    expect(MerchantTransportAssets.takeRiverBargeTarget(1)).toBe(3);
    expect(MerchantTransportAssets.takeRiverBargeTarget(1)).toBe(0);
  });

  it("reserves one concrete merchant hull at a time and releases it through Shipbuilding", () => {
    MerchantTransportAssets.reconcileMerchantHulls([
      { id: 20, shipClassId: "sloop", homeBurgId: 1, ownerId: 1, status: "voyage" }
    ]);

    const reservation = MerchantTransportAssets.reserve(1, 10, [SLOOP_ALLOCATION]);
    expect(reservation).not.toBeNull();
    expect(reservation?.reservation.allocations).toMatchObject([{ shipHullIds: [20], capacitySlots: SLOOP_SLOTS }]);
    expect(reservedHullIds).toEqual([20]);
    expect(MerchantTransportAssets.reserve(1, 11, [SLOOP_ALLOCATION])).toBeNull();

    MerchantTransportAssets.depart(reservation?.reservation.id ?? -1);
    expect(MerchantTransportAssets.getAvailability(1).find(asset => asset.assetId === "hull-20")?.inTransit).toBe(1);

    MerchantTransportAssets.settleCaravan({ transportReservationId: reservation?.reservation.id }, "arrived");
    expect(releasedHullIds).toEqual([20]);
    expect(MerchantTransportAssets.getAvailability(1).find(asset => asset.assetId === "hull-20")?.available).toBe(1);
  });

  it("loads two sloops' worth on two sloops when the slots sum a hair over their room (shipbuilding-viability.md §9.7 4)", () => {
    MerchantTransportAssets.reconcileMerchantHulls([
      { id: 20, shipClassId: "sloop", homeBurgId: 1, ownerId: 1, status: "voyage" },
      { id: 21, shipClassId: "sloop", homeBurgId: 1, ownerId: 1, status: "voyage" }
    ]);
    const load = { ...SLOOP_ALLOCATION, usedSlots: SLOOP_SLOTS * 2 + 1e-12 };
    const reservation = MerchantTransportAssets.reserve(1, 10, [load]);
    expect(reservation?.reservation.allocations.flatMap(allocation => allocation.shipHullIds)).toEqual([20, 21]);
  });

  it("charters another market's hull lying in its port and leaves it at the destination", () => {
    MerchantTransportAssets.reconcileMerchantHulls([
      { id: 30, shipClassId: "sloop", homeBurgId: 2, ownerId: 2, status: "docked", currentBurgId: 1 }
    ]);
    expect(MerchantTransportAssets.getCharterableSeaCapacitySlots(1)).toBe(SLOOP_SLOTS);

    const reservation = MerchantTransportAssets.reserve(1, 10, [SLOOP_ALLOCATION]);
    expect(reservation?.reservation.allocations).toMatchObject([{ shipHullIds: [30] }]);
    expect(MerchantTransportAssets.getCharterableSeaCapacitySlots(1)).toBe(0);
    MerchantTransportAssets.depart(reservation?.reservation.id ?? -1);
    MerchantTransportAssets.settleCaravan(
      { transportReservationId: reservation?.reservation.id, buyer: 2, buyerType: "burg" },
      "arrived"
    );
    // The hull stays its owner's and now lies at the destination port.
    expect(MerchantTransportAssets.getAvailability(2).find(asset => asset.assetId === "hull-30")?.available).toBe(1);
    expect(MerchantTransportAssets.getCharterableSeaCapacitySlots(1)).toBe(0);
  });

  it("charters a hull at another market's port for a market without one", () => {
    worldContext.pack.burgs.push({ i: 3, market: 3 } as Burg);
    worldContext.pack.markets.push({ i: 3, centerBurgId: 3, color: "#222", goods: {} } as never);
    MerchantTransportAssets.reconcileMerchantHulls([
      { id: 50, shipClassId: "sloop", homeBurgId: 2, ownerId: 2, status: "docked", currentBurgId: 1 }
    ]);
    // Without the port its sea leg leaves from, the inland market finds no hull.
    expect(MerchantTransportAssets.reserve(3, 10, [SLOOP_ALLOCATION])).toBeNull();
    const reservation = MerchantTransportAssets.reserve(3, 11, [SLOOP_ALLOCATION], { seaPortMarketId: 1 });
    expect(reservation?.reservation.allocations).toMatchObject([{ shipHullIds: [50] }]);
  });

  it("asks for a hull for town cargo that waited, at the port it waited in (shipbuilding-viability.md §9.7 3)", () => {
    MerchantTransportAssets.recordSeaHullShortfall(2, 50, 1);
    MerchantTransportAssets.recordTownSeaHullWait(2, 200, 2);
    expect(MerchantTransportAssets.peekSeaShortfallPort(2)).toBe(2);
    // Town cargo is no unbooked trade: the port backlog does not count it again.
    expect([...MerchantTransportAssets.peekSeaShortfallByPortMarket()]).toEqual([[1, 50]]);
    expect(MerchantTransportAssets.takeSeaHullShortfall(2)).toBe(250);
    expect(MerchantTransportAssets.takeSeaHullShortfall(2)).toBe(0);
  });

  it("orders a hull for a market without a port at the port its cargo sails from", () => {
    MerchantTransportAssets.recordSeaHullShortfall(2, 120, 1);
    MerchantTransportAssets.recordSeaHullShortfall(2, 30);
    expect(MerchantTransportAssets.peekSeaShortfallPort(2)).toBe(1);
    // The waiting cargo counts at the port's market; the rest stays with the exporter.
    expect([...MerchantTransportAssets.peekSeaShortfallByPortMarket()]).toEqual([
      [1, 120],
      [2, 30]
    ]);
    expect(MerchantTransportAssets.takeSeaHullShortfall(2)).toBe(150);
    expect(MerchantTransportAssets.peekSeaShortfallPort(2)).toBeUndefined();
  });

  it("sails a hull idle for two weeks in ballast, taking the passage's days", () => {
    const burgs = worldContext.pack.burgs;
    Object.assign(burgs[1], { x: 0, y: 0 });
    Object.assign(burgs[2], { x: 100, y: 0 });
    const berthed: number[] = [];
    const onBerth = (event: Event) => berthed.push((event as CustomEvent<{ burgId: number }>).detail.burgId);
    document.addEventListener("fmg:economy-merchant-hull-reposition", onBerth);
    try {
      MerchantTransportAssets.reconcileMerchantHulls([
        { id: 40, shipClassId: "sloop", homeBurgId: 2, ownerId: 2, status: "docked", currentBurgId: 2 }
      ]);
      const waiting = new Map([[1, 150]]);
      // A ship first looks for a freight where she lies.
      expect(MerchantTransportAssets.repositionIdleHulls(waiting, marketId => marketId)).toEqual([]);
      MerchantTransportAssets.recoverMaintenance(14);
      const moves = MerchantTransportAssets.repositionIdleHulls(waiting, marketId => marketId);
      expect(moves).toHaveLength(1);
      expect(moves[0]).toMatchObject({ hullId: 40, marketId: 1, burgId: 1 });
      const days = moves[0].days;
      expect(days).toBeGreaterThan(1);
      // At sea in ballast: neither her owner's nor the waiting port's to use, and not sent twice.
      MerchantTransportAssets.reconcileMerchantHulls([
        { id: 40, shipClassId: "sloop", homeBurgId: 2, ownerId: 2, status: "voyage", currentBurgId: null }
      ]);
      expect(MerchantTransportAssets.getAvailability(2).find(asset => asset.assetId === "hull-40")?.inTransit).toBe(1);
      expect(MerchantTransportAssets.getCharterableSeaCapacitySlots(1)).toBe(0);
      expect(MerchantTransportAssets.repositionIdleHulls(waiting, marketId => marketId)).toEqual([]);

      MerchantTransportAssets.recoverMaintenance(days - 1);
      expect(berthed).toEqual([]);
      MerchantTransportAssets.recoverMaintenance(1);
      expect(berthed).toEqual([1]);
      expect(MerchantTransportAssets.getCharterableSeaCapacitySlots(1)).toBe(SLOOP_SLOTS);
    } finally {
      document.removeEventListener("fmg:economy-merchant-hull-reposition", onBerth);
    }
  });

  it("loads its own hull only at the port where she lies, and sails her home for its cargo", () => {
    const burgs = worldContext.pack.burgs;
    Object.assign(burgs[1], { x: 0, y: 0 });
    // Farther than a month's ballast passage from home.
    Object.assign(burgs[2], { x: 2000, y: 0 });
    MerchantTransportAssets.reconcileMerchantHulls([
      { id: 42, shipClassId: "sloop", homeBurgId: 1, ownerId: 1, status: "docked", currentBurgId: 2 }
    ]);
    // Lying at market 2's port, she serves market 2's cargo, not her owner's at home.
    expect(MerchantTransportAssets.reserve(1, 10, [SLOOP_ALLOCATION])).toBeNull();
    expect(MerchantTransportAssets.getSeaRoomCapacitySlots(1)).toBe(0);
    expect(MerchantTransportAssets.getSeaRoomCapacitySlots(2)).toBe(SLOOP_SLOTS);

    // Her owner's waiting cargo calls her home after a short wait, before a port that waits for more.
    MerchantTransportAssets.recoverMaintenance(14);
    worldContext.pack.burgs.push({ i: 3, market: 3, x: 2010, y: 0 } as Burg);
    worldContext.pack.markets.push({ i: 3, centerBurgId: 3, color: "#222", goods: {} } as never);
    const moves = MerchantTransportAssets.repositionIdleHulls(
      new Map([
        [1, 50],
        [3, 500]
      ]),
      marketId => marketId
    );
    expect(moves).toMatchObject([{ hullId: 42, marketId: 1, burgId: 1 }]);
    expect(MerchantTransportAssets.getSeaRoomCapacitySlots(1)).toBe(SLOOP_SLOTS);
  });

  it("sends hulls idle for two weeks to waiting cargo, keeping those its own port's demand fills", () => {
    worldContext.pack.burgs.push({ i: 3, market: 3, x: 50, y: 0 } as Burg);
    worldContext.pack.markets.push({ i: 3, centerBurgId: 3, color: "#222", goods: {} } as never);
    Object.assign(worldContext.pack.burgs[1], { x: 0, y: 0 });
    Object.assign(worldContext.pack.burgs[2], { x: 100, y: 0 });
    MerchantTransportAssets.reconcileMerchantHulls([
      { id: 43, shipClassId: "sloop", homeBurgId: 2, ownerId: 2, status: "docked", currentBurgId: 3 },
      { id: 44, shipClassId: "sloop", homeBurgId: 2, ownerId: 2, status: "docked", currentBurgId: 2 }
    ]);
    MerchantTransportAssets.recoverMaintenance(14);
    // Two weeks without a freight where she delivered: she goes where cargo waits. The hull at
    // home stays for the cargo her own port expects.
    expect(
      MerchantTransportAssets.repositionIdleHulls(
        new Map([
          [1, SLOOP_SLOTS * 1.5],
          [2, SLOOP_SLOTS * 0.5]
        ]),
        marketId => marketId
      )
    ).toMatchObject([{ hullId: 43, marketId: 1, burgId: 1 }]);
    // With nothing expected at home, she puts out too.
    expect(
      MerchantTransportAssets.repositionIdleHulls(new Map([[1, SLOOP_SLOTS * 1.5]]), marketId => marketId)
    ).toMatchObject([{ hullId: 44, marketId: 1 }]);
  });

  it("keeps as many hulls as a port's demand fills, and sends one with nowhere to go home to lie up", () => {
    Object.assign(worldContext.pack.burgs[1], { x: 0, y: 0 });
    Object.assign(worldContext.pack.burgs[2], { x: 100, y: 0 });
    MerchantTransportAssets.reconcileMerchantHulls([
      { id: 45, shipClassId: "sloop", homeBurgId: 2, ownerId: 2, status: "docked", currentBurgId: 1 },
      { id: 46, shipClassId: "sloop", homeBurgId: 2, ownerId: 2, status: "docked", currentBurgId: 1 }
    ]);
    MerchantTransportAssets.recoverMaintenance(59);
    expect(MerchantTransportAssets.repositionIdleHulls(new Map([[1, 50]]), marketId => marketId)).toEqual([]);
    MerchantTransportAssets.recoverMaintenance(1);
    // Market 1 expects a sloop's load: one stays for it, the other goes home to lie up.
    const moves = MerchantTransportAssets.repositionIdleHulls(new Map([[1, 50]]), marketId => marketId);
    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatchObject({ marketId: 2, burgId: 2 });
  });

  it("packs sea and river cargo to wait for a vessel when none is free", () => {
    const route = [
      { type: "river" as const, points: [[0, 0] as [number, number]] },
      { type: "sea" as const, points: [[0, 0] as [number, number]] }
    ];
    MerchantTransportAssets.reconcileMerchantHulls([
      { id: 47, shipClassId: "sloop", homeBurgId: 2, ownerId: 2, status: "voyage", currentBurgId: null }
    ]);
    MerchantTransportAssets.ensureLedger(1);
    expect(MerchantTransportAssets.getLargestAvailableRouteCapacity(1, route, "horse")).toBe(0);
    // Sized to a barge and the largest hull afloat, the cargo goes down to wait at the landing.
    expect(MerchantTransportAssets.getLargestAvailableRouteCapacity(1, route, "horse", { awaitVessel: true })).toBe(
      Math.min(160, SLOOP_SLOTS)
    );
  });

  it("keeps a hull home while its own market or its port has sea cargo waiting", () => {
    MerchantTransportAssets.reconcileMerchantHulls([
      { id: 41, shipClassId: "sloop", homeBurgId: 2, ownerId: 2, status: "docked", currentBurgId: 2 }
    ]);
    MerchantTransportAssets.recoverMaintenance(90);
    expect(
      MerchantTransportAssets.repositionIdleHulls(
        new Map([
          [2, 50],
          [1, 500]
        ]),
        marketId => marketId
      )
    ).toEqual([]);
  });
});
