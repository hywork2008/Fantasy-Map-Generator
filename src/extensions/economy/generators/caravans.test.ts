import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { simulationContext } from "@/context/simulationContext";
import {
  clearEconomyContext,
  getCaravans,
  getDeals,
  getExportStagingLots,
  getMarkets,
  initEconomyContext,
  setCaravans,
  setDeals,
  setMarkets
} from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import { type Burg, type ExtensionAPI, type PackedGraph, SHIP_CLASS_DEFINITIONS } from "@/extensions/hostTypes";
import { CaravanMovement } from "./caravanMovement";
import { bakeCaravanTravelLegs, Caravans, getCaravanTravelTime } from "./caravans";
import { ExportStaging } from "./exportStaging";
import type { Good } from "./goods-generator";
import type { Caravan, Market } from "./marketTypes";
import { MerchantTransportAssets } from "./merchantTransportAssets";
import { TradeAnimation } from "./trade-animation";
import { setCargoDepartureObserver } from "./tradeStageObserver";

afterEach(() => setCargoDepartureObserver(null));

const SLOOP_SLOTS = SHIP_CLASS_DEFINITIONS.find(shipClass => shipClass.id === "sloop")?.cargoCapacitySlots ?? 0;

describe("caravan viability", () => {
  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    worldContext.distanceScale = 1;
    worldContext.pack = {
      goods: [
        {
          i: 0,
          name: "Wood",
          value: 1,
          tags: ["construction"],
          unit: "pile",
          icon: "wood",
          color: "#000"
        } as Good
      ],
      markets: [
        { i: 0, centerBurgId: 0, color: "#000", goods: {} },
        { i: 1, centerBurgId: 2, color: "#000", goods: {} }
      ],
      burgs: [
        { i: 0 } as unknown as Burg,
        { i: 1, cell: 1, x: 0, y: 0 } as unknown as Burg,
        { i: 2, cell: 2, x: 2295, y: 0 } as unknown as Burg
      ],
      deals: [
        { i: 0, seller: 1, sellerType: "burg", buyer: 1, buyerType: "market", good: 0, units: 0.2, price: 1, tax: 0 }
      ],
      caravans: []
    } as unknown as PackedGraph;
    vi.spyOn(TradeAnimation, "findRoutePath").mockReturnValue({
      points: [
        [0, 0],
        [2295, 0]
      ],
      segments: [
        {
          type: "land",
          points: [
            [0, 0],
            [2295, 0]
          ]
        }
      ]
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearEconomyContext();
  });

  it("does not animate an uneconomic long-distance burg-to-market delivery", () => {
    Caravans.spawnFromDeals(getDeals());

    expect(getCaravans()).toEqual([]);
  });
});

describe("caravan loading accumulation", () => {
  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    worldContext.distanceScale = 1;
    worldContext.pack = {
      goods: [
        {
          i: 0,
          name: "Silk",
          value: 40,
          tags: ["luxury"],
          unit: "bolt",
          icon: "silk",
          color: "#f0f",
          cargo: { cargoSlotsPerUnit: 1, handlingClass: "crated" },
          trade: { weight: 1, bulk: 1, rarity: 4, distancePremium: 2, timeValueTrend: 0, durability: 4, lossRisk: 1 }
        } as Good
      ],
      markets: [
        {
          i: 0,
          centerBurgId: 1,
          color: "#000",
          goods: { 0: { stock: 100, price: 40 } }
        },
        {
          i: 1,
          centerBurgId: 2,
          color: "#000",
          goods: { 0: { stock: 0, price: 60 } }
        }
      ],
      burgs: [
        { i: 0 } as unknown as Burg,
        { i: 1, cell: 1, x: 0, y: 0, market: 0 } as unknown as Burg,
        { i: 2, cell: 2, x: 100, y: 0, market: 1 } as unknown as Burg
      ],
      deals: [
        {
          i: 0,
          seller: 0,
          sellerType: "market",
          buyer: 1,
          buyerType: "market",
          good: 0,
          units: 2,
          price: 50,
          tax: 0
        }
      ],
      caravans: [],
      merchantTransportLedgers: [],
      transportReservations: []
    } as unknown as PackedGraph;
    vi.spyOn(TradeAnimation, "findRoutePath").mockReturnValue({
      points: [
        [0, 0],
        [100, 0]
      ],
      segments: [
        {
          type: "land",
          points: [
            [0, 0],
            [100, 0]
          ]
        }
      ]
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    ExportStaging.clear();
    setCaravans([]);
    clearEconomyContext();
  });

  it("dispatches a ship-sized load with several available pack trains beyond the sea (T30)", () => {
    Object.assign(worldContext.pack.burgs[1], { port: 1 });
    worldContext.pack.burgs.push({ i: 3, market: 1, x: 60, y: 0, port: 1 } as Burg);
    vi.mocked(TradeAnimation.findRoutePath).mockReturnValue({
      points: [
        [0, 0],
        [60, 0],
        [100, 0]
      ],
      segments: [
        {
          type: "sea",
          points: [
            [0, 0],
            [60, 0]
          ]
        },
        {
          type: "land",
          points: [
            [60, 0],
            [100, 0]
          ]
        }
      ]
    });
    MerchantTransportAssets.reconcileMerchantHulls([
      { id: 30, shipClassId: "sloop", homeBurgId: 1, ownerId: 1, status: "docked", currentBurgId: 1 }
    ]);
    const ledger = MerchantTransportAssets.ensureLedger(0)!;
    for (const asset of ledger.landAssets) asset.available = asset.assetId === "pack-train" ? 10 : 0;
    ledger.localCarriers = { packTrain: 0, cart: 0, wagon: 0 };
    const reserveHull = (event: Event) => {
      (event as CustomEvent).detail.result = "fulfilled";
    };
    document.addEventListener("fmg:shipbuilding-merchant-hull-reservation-request", reserveHull);
    try {
      expect(MerchantTransportAssets.getLargestAvailableLandCapacity(0, "horse")).toBe(36);
      for (const units of [10, 50]) {
        ExportStaging.bookFromRetail({
          marketId: 0,
          destinationMarketId: 1,
          goodId: 0,
          units,
          unitCost: 50,
          requireCapital: false
        });
        Caravans.spawnFromDeals([]);
        if (units === 10)
          expect(getCaravans()[0]).toMatchObject({ state: "loading", loading: { plannedCapacitySlots: SLOOP_SLOTS } });
      }
      expect(getCaravans()).toHaveLength(1);
      expect(getCaravans()[0]).toMatchObject({
        state: "transit",
        units: 60,
        portTransfer: { seaSegmentIndex: 0, atKm: 0, atPort: true }
      });
      expect(getCaravans()[0].transportAllocations).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ mode: "land", transportId: "pack-train", unitCount: 2, usedSlots: 60 }),
          expect.objectContaining({ mode: "water", shipHullIds: [30] })
        ])
      );
      expect(ledger.landAssets.find(asset => asset.assetId === "pack-train")?.inTransit).toBe(2);
      expect(getExportStagingLots()).toHaveLength(0);
    } finally {
      document.removeEventListener("fmg:shipbuilding-merchant-hull-reservation-request", reserveHull);
      MerchantTransportAssets.clear();
      MerchantTransportAssets.setWaterAssetModeActive(false);
    }
  });

  it("holds a thin market-to-market load in loading until max wait and then cancels below min fill", () => {
    // Phase C: market↔market cargo is booked into the export warehouse, not only deals.
    const lot = ExportStaging.bookFromRetail({
      marketId: 0,
      destinationMarketId: 1,
      goodId: 0,
      units: 2,
      unitCost: 50,
      dealId: 0,
      requireCapital: false
    });
    expect(lot).not.toBeNull();
    setDeals([
      {
        i: 0,
        seller: 0,
        sellerType: "market",
        buyer: 1,
        buyerType: "market",
        good: 0,
        units: 2,
        remainingUnits: 2,
        price: 50,
        tax: 0,
        stagingLotId: lot!.id
      }
    ]);

    Caravans.spawnFromDeals(getDeals());

    const loading = getCaravans().filter(c => c.state === "loading");
    // 2 silk slots on a wagon-scale plan (~80–240) is well under 20% min sail.
    expect(loading.length).toBeGreaterThanOrEqual(1);
    expect(getCaravans().every(c => c.state !== "transit")).toBe(true);
    expect(getExportStagingLots()).toHaveLength(0); // moved onto the loading caravan

    const originStockBefore = getMarkets()[0].goods[0].stock;
    // Exceed the road-caravan max wait (2 days) with a thin hold → cancel and restore exporter stock.
    const result = Caravans.tick(3);

    expect(result.lost.length).toBeGreaterThanOrEqual(1);
    expect(getCaravans()).toEqual([]);
    expect(getMarkets()[0].goods[0].stock).toBeCloseTo(originStockBefore + 2, 5);
  });

  it("gives the market nothing back for a town's thin load called off: the town used the goods when it bought them", () => {
    setCaravans([
      {
        i: 1,
        seller: 0,
        sellerType: "market",
        buyer: 2,
        buyerType: "burg",
        payload: [{ goodId: 0, dealId: 1, units: 2, value: 100, cargoSlotsPerUnit: 1 }],
        units: 2,
        value: 100,
        draftAnimalId: "horse",
        routeSegments: [
          {
            type: "land",
            points: [
              [0, 0],
              [400, 0]
            ]
          }
        ],
        totalDistance: 400,
        currentDistance: 0,
        travelLegs: [{ endKm: 400, speedKmPerDay: 40 }],
        state: "loading",
        departReason: "waiting",
        loading: {
          waitedDays: 30,
          maxWaitDays: 2,
          targetUtilization: 0.55,
          minSailUtilization: 0.2,
          plannedCapacitySlots: 80
        }
      } as Caravan
    ]);
    const stockBefore = getMarkets()[0].goods[0].stock;

    expect(Caravans.tick(3).lost).toHaveLength(1);
    expect(getMarkets()[0].goods[0].stock).toBe(stockBefore);
  });

  it("sends a thin paid road load once its wait is over (port-freight-queue-and-warehouses.md §10.24)", () => {
    simulationContext.worldSettings = { "fmg-long-distance-trade": "on", "fmg-caravan-raids": "off" };
    try {
      ExportStaging.bookFromRetail({
        marketId: 0,
        destinationMarketId: 1,
        goodId: 0,
        units: 2,
        unitCost: 50,
        requireCapital: false
      });
      Caravans.spawnFromDeals([]);
      expect(getCaravans()[0]?.state).toBe("loading");

      Caravans.tick(3);

      expect(getCaravans()).toHaveLength(1);
      expect(getCaravans()[0].state).toBe("transit");
    } finally {
      delete simulationContext.worldSettings;
    }
  });

  it("loads a lot left for want of carts on the first day one is free (§10.24)", () => {
    ExportStaging.bookFromRetail({
      marketId: 0,
      destinationMarketId: 1,
      goodId: 0,
      units: 2,
      unitCost: 50,
      requireCapital: false
    });
    const ledger = MerchantTransportAssets.ensureLedger(0)!;
    const saved = ledger.landAssets.map(asset => ({ ...asset }));
    ledger.localCarriers = { packTrain: 0, cart: 0, wagon: 0 };
    for (const asset of ledger.landAssets) {
      asset.inTransit += asset.available;
      asset.available = 0;
      asset.hired = 1000;
    }
    Caravans.spawnFromDeals([]);
    expect(getCaravans()).toHaveLength(0);
    expect(getExportStagingLots()[0]?.awaitingTransport).toBe(true);

    ledger.landAssets.splice(0, ledger.landAssets.length, ...saved);
    Caravans.tick(1);

    expect(getCaravans()).toHaveLength(1);
    expect(getExportStagingLots().every(lot => lot.units <= 0.000001)).toBe(true);
  });

  it("loads a warehouse lot that meets target utilization onto a shipment", () => {
    // Fill at least 55% of a cart (80 slots): 50 silk × 1 slot = 62.5% on a cart.
    getMarkets()[0].goods[0].stock = 100;
    const lot = ExportStaging.bookFromRetail({
      marketId: 0,
      destinationMarketId: 1,
      goodId: 0,
      units: 50,
      unitCost: 50,
      requireCapital: false
    });
    expect(lot).not.toBeNull();
    Caravans.spawnFromDeals([]);

    const shipments = getCaravans().filter(c => c.state === "transit" || c.state === "loading");
    expect(shipments.length).toBeGreaterThanOrEqual(1);
    expect(shipments[0].units).toBeGreaterThanOrEqual(40);
    // Cargo left the warehouse when placed on the shipment.
    expect(getExportStagingLots().reduce((sum, entry) => sum + entry.units, 0)).toBeLessThan(1);
  });

  it("sends a short road consignment immediately instead of waiting to fill a hold", () => {
    const departures = vi.fn();
    setCargoDepartureObserver(departures);
    vi.spyOn(TradeAnimation, "findRoutePath").mockReturnValue({
      points: [
        [0, 0],
        [64, 0]
      ],
      segments: [
        {
          type: "land",
          points: [
            [0, 0],
            [64, 0]
          ]
        }
      ]
    });
    const lot = ExportStaging.bookFromRetail({
      marketId: 0,
      destinationMarketId: 1,
      goodId: 0,
      units: 2,
      unitCost: 50,
      requireCapital: false
    });
    expect(lot).not.toBeNull();

    Caravans.spawnFromDeals([]);

    expect(getCaravans()).toHaveLength(1);
    expect(getCaravans()[0].state).toBe("transit");
    expect(getCaravans()[0].departReason).toBe("depart-local");
    expect(departures).toHaveBeenCalledExactlyOnceWith(getCaravans()[0]);
  });

  it("does not reissue the id of a caravan that has already arrived", () => {
    const lot = ExportStaging.bookFromRetail({
      marketId: 0,
      destinationMarketId: 1,
      goodId: 0,
      units: 2,
      unitCost: 50,
      requireCapital: false
    });
    expect(lot).not.toBeNull();
    Caravans.spawnFromDeals([]);
    const firstId = getCaravans()[0]?.i;
    expect(firstId).toBeDefined();

    Caravans.tick(365);
    expect(getCaravans()).toEqual([]);

    const secondLot = ExportStaging.bookFromRetail({
      marketId: 0,
      destinationMarketId: 1,
      goodId: 0,
      units: 2,
      unitCost: 50,
      requireCapital: false
    });
    expect(secondLot).not.toBeNull();
    Caravans.spawnFromDeals([]);

    expect(getCaravans()).toHaveLength(1);
    expect(getCaravans()[0].i).toBeGreaterThan(firstId as number);
  });

  it("terminates an O/D loading pass when a stale manifest contributes no cargo", () => {
    // A Good missing from the current catalogue cannot be packed. The important invariant is
    // that spawnFromDeals returns rather than repeatedly retrying the same no-progress manifest.
    setDeals([
      {
        i: 99,
        seller: 0,
        sellerType: "market",
        buyer: 1,
        buyerType: "market",
        good: 999,
        units: 2,
        remainingUnits: 2,
        price: 50,
        tax: 0
      }
    ]);

    expect(() => Caravans.spawnFromDeals(getDeals())).not.toThrow();
    expect(getCaravans()).toEqual([]);
  });

  it("loads each lot as its own good when an older lot's deal id was reused", () => {
    // Deal ids restart every production cycle: lot A's id 0 now names lot B's deal. Packing both
    // lots as one row of the bulkier good overfilled the hold, and it never sailed.
    const [silk] = worldContext.pack.goods as Good[];
    silk.cargo = { cargoSlotsPerUnit: 4, handlingClass: "crated" };
    worldContext.pack.goods.push({
      ...silk,
      i: 1,
      name: "Wool",
      cargo: { cargoSlotsPerUnit: 1, handlingClass: "loose" }
    } as Good);
    getMarkets()[0].goods[1] = { stock: 50, price: 10 };
    ExportStaging.bookFromRetail({
      marketId: 0,
      destinationMarketId: 1,
      goodId: 0,
      units: 100,
      unitCost: 50,
      dealId: 0,
      requireCapital: false
    });
    const wool = ExportStaging.bookFromRetail({
      marketId: 0,
      destinationMarketId: 1,
      goodId: 1,
      units: 40,
      unitCost: 10,
      dealId: 0,
      requireCapital: false
    });
    setDeals([
      {
        i: 0,
        seller: 0,
        sellerType: "market",
        buyer: 1,
        buyerType: "market",
        good: 1,
        units: 40,
        price: 10,
        tax: 0,
        stagingLotId: wool!.id
      }
    ]);

    Caravans.spawnFromDeals(getDeals());

    for (const caravan of getCaravans()) {
      const used = caravan.payload.reduce((sum, item) => sum + item.units * (item.cargoSlotsPerUnit ?? 1), 0);
      const capacity = Math.min(...(caravan.transportAllocations ?? []).map(allocation => allocation.capacitySlots));
      expect(used).toBeLessThanOrEqual(capacity + 0.000001);
    }
  });

  it("keeps export warehouse lots across deal wipes until loaded", () => {
    ExportStaging.bookFromRetail({
      marketId: 0,
      destinationMarketId: 1,
      goodId: 0,
      units: 6,
      unitCost: 50,
      requireCapital: false
    });
    setDeals([]); // production cycle start
    expect(getExportStagingLots()).toHaveLength(1);

    Caravans.spawnFromDeals([]);
    expect(getCaravans().some(c => c.state === "loading" || c.state === "transit")).toBe(true);
    expect(getExportStagingLots().every(lot => lot.units <= 0.000001) || getExportStagingLots().length === 0).toBe(
      true
    );
  });
});

describe("caravan arrival volume tracking", () => {
  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    worldContext.distanceScale = 1;
    worldContext.pack = {
      burgs: [{ i: 0 } as unknown as Burg, { i: 1, cell: 1, x: 0, y: 0, market: 1 } as unknown as Burg],
      markets: [{ i: 1, centerBurgId: 1, color: "#000", goods: {}, caravanArrivalVolume: 40 }],
      caravans: [],
      states: []
    } as unknown as PackedGraph;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearEconomyContext();
  });

  it("decays a market's existing volume and adds newly delivered cargo units on arrival", () => {
    setCaravans([
      {
        i: 1,
        seller: 0,
        sellerType: "burg",
        buyer: 1,
        buyerType: "market",
        payload: [],
        units: 15,
        value: 0,
        draftAnimalId: "horse",
        routeSegments: [],
        totalDistance: 0,
        currentDistance: 0,
        travelLegs: [{ endKm: 0, speedKmPerDay: 1 }],
        state: "transit"
      } as Caravan
    ]);

    const result = Caravans.tick(1);

    expect(result.arrived).toHaveLength(1);
    // 40 decays slightly over one day, then +15 newly delivered units.
    const volume = getMarkets()[0].caravanArrivalVolume ?? 0;
    expect(volume).toBeGreaterThan(15);
    expect(volume).toBeLessThan(40 + 15);
  });

  // labor-per-good.md §10.25, §10.26: who asked for the cargo bears a fall in the importer's price on the way.
  it.each([
    // Pushed by the house unasked: 3 units at the importer's 10, not the letters' 50; the house lost 60 on its 90.
    { ordered: false, paid: 30 },
    // Ordered by the importer at 50 a unit: it pays that, though its price fell to 10 on the way.
    { ordered: true, paid: 150 }
  ])("settles cargo the importer ordered ($ordered) at the price it bears", ({ ordered, paid }) => {
    worldContext.pack.goods = [{ i: 0, name: "Wool", tags: [] } as unknown as Good];
    const buyer = getMarkets()[0];
    buyer.goods[0] = { stock: 0, price: 10 };
    buyer.marketTreasury = { balance: 1000, tradeWorkingCapital: 0, tradeCapitalLocked: 0, tradeCapitalPaid: true };
    const seller = {
      i: 2,
      centerBurgId: 0,
      color: "#000",
      goods: { 0: { stock: 0, price: 5 } },
      marketTreasury: { balance: 0, tradeWorkingCapital: 0, tradeCapitalLocked: 90, tradeCapitalPaid: true }
    } as unknown as Market;
    setMarkets([buyer, seller]);
    setCaravans([
      {
        i: 1,
        seller: 2,
        sellerType: "market",
        buyer: 1,
        buyerType: "market",
        payload: [{ goodId: 0, units: 3, value: 90, lockedCapital: 90, saleUnitPrice: 50, orderedByImporter: ordered }],
        units: 3,
        value: 90,
        draftAnimalId: "horse",
        routeSegments: [],
        totalDistance: 0,
        currentDistance: 0,
        travelLegs: [{ endKm: 0, speedKmPerDay: 1 }],
        state: "transit"
      } as Caravan
    ]);

    simulationContext.worldSettings = { "fmg-long-distance-trade": "on", "fmg-caravan-raids": "off" };
    try {
      Caravans.tick(1);
    } finally {
      delete simulationContext.worldSettings;
    }

    // The buyer also moves some of its cash into its own trade capital meanwhile: count both.
    expect(buyer.marketTreasury!.balance + buyer.marketTreasury!.tradeWorkingCapital!).toBeCloseTo(1000 - paid);
    expect(seller.marketTreasury!.tradeWorkingCapital).toBeCloseTo(paid);
    expect(seller.marketTreasury!.tradeCapitalLocked).toBeCloseTo(0);
  });

  it("adds a market's cargo to the buyer's stock but not a town's haul it already sold there", () => {
    worldContext.pack.goods = [{ i: 0, name: "Beer", tags: [] } as unknown as Good];
    getMarkets()[0].goods[0] = { stock: 5, price: 1 };
    const caravan = (i: number, sellerType: "burg" | "market") =>
      ({
        i,
        seller: 0,
        sellerType,
        buyer: 1,
        buyerType: "market",
        payload: [{ goodId: 0, units: 3, value: 3 }],
        units: 3,
        value: 3,
        draftAnimalId: "horse",
        routeSegments: [],
        totalDistance: 0,
        currentDistance: 0,
        travelLegs: [{ endKm: 0, speedKmPerDay: 1 }],
        state: "transit"
      }) as Caravan;

    setCaravans([caravan(1, "burg")]);
    Caravans.tick(1);
    expect(getMarkets()[0].goods[0].stock).toBe(5);

    setCaravans([caravan(2, "market")]);
    Caravans.tick(1);
    expect(getMarkets()[0].goods[0].stock).toBe(8);
  });

  it("stocks cargo for a regenerated market that has no row of the good yet, at the good's value", () => {
    worldContext.pack.goods = [{ i: 0, name: "Beer", tags: [], value: 7 } as unknown as Good];
    setCaravans([
      {
        i: 1,
        seller: 2,
        sellerType: "market",
        buyer: 1,
        buyerType: "market",
        payload: [{ goodId: 0, units: 3, value: 3 }],
        units: 3,
        value: 3,
        draftAnimalId: "horse",
        routeSegments: [],
        totalDistance: 0,
        currentDistance: 0,
        travelLegs: [{ endKm: 0, speedKmPerDay: 1 }],
        state: "transit"
      } as Caravan
    ]);

    Caravans.tick(1);

    expect(getMarkets()[0].goods[0]).toEqual({ stock: 3, price: 7 });
  });

  it("resolves the delivery market through the destination Burg for burg-type buyers", () => {
    setCaravans([
      {
        i: 1,
        seller: 0,
        sellerType: "burg",
        buyer: 1,
        buyerType: "burg",
        payload: [],
        units: 8,
        value: 0,
        draftAnimalId: "horse",
        routeSegments: [],
        totalDistance: 0,
        currentDistance: 0,
        travelLegs: [{ endKm: 0, speedKmPerDay: 1 }],
        state: "transit"
      } as Caravan
    ]);

    Caravans.tick(1);

    expect(getMarkets()[0].caravanArrivalVolume ?? 0).toBeGreaterThan(40);
  });

  it("discards hot fresh cargo that outlasts its shelf-life in transit", () => {
    worldContext.grid = { cells: { temp: [24] } } as typeof worldContext.grid;
    worldContext.pack.goods = [
      {
        i: 0,
        name: "Grapes",
        value: 2,
        tags: ["food", "freshFood"],
        unit: "1,000 kg grape lot",
        icon: "grapes",
        color: "#963e48"
      } as Good
    ];
    worldContext.pack.cells = { g: [0] } as typeof worldContext.pack.cells;
    setCaravans([
      {
        i: 1,
        seller: 0,
        sellerType: "market",
        buyer: 1,
        buyerType: "market",
        payload: [{ goodId: 0, dealId: 1, units: 2, value: 4, freshnessAgeDays: 0 }],
        units: 2,
        value: 4,
        draftAnimalId: "horse",
        routeSegments: [
          {
            type: "land",
            points: [
              [0, 0, 0],
              [100, 0, 0]
            ]
          }
        ],
        totalDistance: 100,
        currentDistance: 0,
        travelLegs: [{ endKm: 100, speedKmPerDay: 1 }],
        state: "transit"
      } as Caravan
    ]);

    const result = Caravans.tick(2);

    expect(result.lost).toHaveLength(1);
    expect(getCaravans()).toEqual([]);
  });

  it("removes raw fresh cargo from a restored loading caravan before it can depart", () => {
    worldContext.pack.goods = [
      {
        i: 0,
        name: "Grapes",
        value: 2,
        tags: ["food"],
        unit: "1,000 kg grape lot",
        icon: "grapes",
        color: "#963e48"
      } as Good
    ];
    setCaravans([
      {
        i: 1,
        seller: 0,
        sellerType: "market",
        buyer: 1,
        buyerType: "market",
        payload: [{ goodId: 0, dealId: 1, units: 2, value: 4 }],
        units: 2,
        value: 4,
        draftAnimalId: "horse",
        routeSegments: [
          {
            type: "land",
            points: [
              [0, 0],
              [164, 0]
            ]
          }
        ],
        totalDistance: 164,
        currentDistance: 0,
        travelLegs: [{ endKm: 164, speedKmPerDay: 32 }],
        state: "loading",
        loading: {
          waitedDays: 0,
          maxWaitDays: 2,
          targetUtilization: 0.55,
          minSailUtilization: 0.2,
          plannedCapacitySlots: 36
        }
      } as Caravan
    ]);

    const result = Caravans.tick(1);

    expect(result.lost).toHaveLength(1);
    expect(getCaravans()).toEqual([]);
  });

  it("decays volume toward zero even when no caravans are in transit", () => {
    Caravans.tick(120);

    expect(getMarkets()[0].caravanArrivalVolume ?? 0).toBeLessThan(40);
  });

  it("arrives when baked travel legs finish just short of the route geometry distance", () => {
    setCaravans([
      {
        i: 7,
        seller: 0,
        sellerType: "burg",
        buyer: 1,
        buyerType: "market",
        payload: [],
        units: 2,
        value: 0,
        draftAnimalId: "horse",
        routeSegments: [],
        totalDistance: 45,
        // Simulates a grade-split leg's accumulated floating-point terminal distance.
        currentDistance: 44.9995,
        travelLegs: [{ endKm: 44.9995, speedKmPerDay: 32 }],
        state: "transit"
      } as Caravan
    ]);

    const result = Caravans.tick(1);

    expect(result.arrived).toHaveLength(1);
    expect(getCaravans()).toEqual([]);
  });
});

describe("bakeCaravanTravelLegs", () => {
  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    CaravanMovement.configure({
      landKmPerDay: 32,
      seaKmPerDay: 60,
      seaCurrentStrength: 0,
      gradeEffectStrength: 1,
      merchantRoutePreference: "preferSpeed"
    });
  });

  afterEach(() => {
    clearEconomyContext();
  });

  it("slows land hops on steep grade while keeping planar endKm", () => {
    const movement = CaravanMovement.getOptions();
    // 15% grade over 32 km → minMultiplier speed
    const heights = [20, 20 + 150 * 32];
    const legs = bakeCaravanTravelLegs(
      [
        {
          type: "land",
          points: [
            [0, 0, 0],
            [32, 0, 1]
          ]
        }
      ],
      1,
      "horse",
      movement,
      0,
      heights,
      1
    );
    expect(legs).toHaveLength(1);
    expect(legs[0].endKm).toBeCloseTo(32, 5);
    // grade → minMultiplier 0.15, and hard ascent window stacks passWindowMultiplier 0.5
    // → speed 32 * 0.15 * 0.5 = 2.4
    expect(legs[0].speedKmPerDay).toBeLessThan(32);
    expect(legs[0].speedKmPerDay).toBeCloseTo(2.4, 5);
  });

  it("uses full land speed when gradeEffectStrength is 0", () => {
    CaravanMovement.configure({ gradeEffectStrength: 0 });
    const movement = CaravanMovement.getOptions();
    const heights = [20, 20 + 150 * 32];
    const legs = bakeCaravanTravelLegs(
      [
        {
          type: "land",
          points: [
            [0, 0, 0],
            [32, 0, 1]
          ]
        }
      ],
      1,
      "horse",
      movement,
      0,
      heights,
      1
    );
    expect(legs[0].speedKmPerDay).toBeCloseTo(32, 5);
  });
});

describe("finite sea fleet departure gate (P0)", () => {
  const reservedHullIds: number[] = [];
  const reserveHullListener = (event: Event) => {
    const detail = (event as CustomEvent<{ hullIds: number[]; result?: string }>).detail;
    reservedHullIds.push(...detail.hullIds);
    detail.result = "fulfilled";
  };

  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    worldContext.distanceScale = 1;
    worldContext.pack = {
      goods: [
        {
          i: 0,
          name: "Silk",
          value: 40,
          tags: ["luxury"],
          unit: "bolt",
          icon: "silk",
          color: "#f0f",
          cargo: { cargoSlotsPerUnit: 1, handlingClass: "crated" }
        } as Good
      ],
      markets: [
        { i: 0, centerBurgId: 1, color: "#000", goods: { 0: { stock: 200, price: 50 } } },
        { i: 1, centerBurgId: 2, color: "#111", goods: { 0: { stock: 0, price: 80 } } }
      ],
      burgs: [
        { i: 0 } as Burg,
        { i: 1, market: 0, cell: 1, x: 0, y: 0 } as Burg,
        { i: 2, market: 1, cell: 2, x: 400, y: 0 } as Burg
      ],
      caravans: []
    } as unknown as PackedGraph;
    reservedHullIds.length = 0;
    document.addEventListener("fmg:shipbuilding-merchant-hull-reservation-request", reserveHullListener);
  });

  afterEach(() => {
    MerchantTransportAssets.clear();
    document.removeEventListener("fmg:shipbuilding-merchant-hull-reservation-request", reserveHullListener);
    setCaravans([]);
    clearEconomyContext();
  });

  function seaLoadingCaravan(overrides: Partial<Caravan> = {}): Caravan {
    return {
      i: 1,
      seller: 0,
      sellerType: "market",
      buyer: 1,
      buyerType: "market",
      payload: [{ goodId: 0, dealId: 1, units: 80, value: 4000, cargoSlotsPerUnit: 1 }],
      units: 80,
      value: 4000,
      draftAnimalId: "horse",
      transportDispatcherMarketId: 0,
      routeSegments: [
        {
          type: "water",
          points: [
            [0, 0],
            [400, 0]
          ]
        }
      ],
      totalDistance: 400,
      currentDistance: 0,
      travelLegs: [{ endKm: 400, speedKmPerDay: 40 }],
      state: "loading",
      departReason: "waiting",
      loading: {
        waitedDays: 30,
        maxWaitDays: 14,
        targetUtilization: 0.55,
        minSailUtilization: 0.2,
        plannedCapacitySlots: 100,
        sailScheduleDays: [1, 10, 20],
        nextSailDay: 1
      },
      ...overrides
    } as Caravan;
  }

  it("keeps a full sea hold waiting when Shipbuilding water mode is on but no hull is available", () => {
    // Publish empty snapshot → waterAssetModeActive true, zero merchant hulls.
    MerchantTransportAssets.reconcileMerchantHulls([]);
    setCaravans([seaLoadingCaravan()]);

    Caravans.tick(1);

    const caravan = getCaravans()[0];
    expect(caravan?.state).toBe("loading");
    expect(reservedHullIds).toEqual([]);
  });

  it("calls off a paid hold that finds no hull long after it was due (long-distance trade §15)", () => {
    simulationContext.worldSettings = { "fmg-long-distance-trade": "on", "fmg-caravan-raids": "off" };
    try {
      MerchantTransportAssets.reconcileMerchantHulls([]);
      setCaravans([seaLoadingCaravan({ loading: { ...seaLoadingCaravan().loading!, waitedDays: 1000 } })]);

      Caravans.tick(1);

      expect(getCaravans().filter(caravan => caravan.state === "loading")).toHaveLength(0);
      expect(getMarkets()[0].goods[0].stock).toBe(280);
    } finally {
      delete simulationContext.worldSettings;
    }
  });

  it("departs a sea hold with a concrete hull and refuses a second concurrent sea voyage", () => {
    const departures = vi.fn();
    setCargoDepartureObserver(departures);
    MerchantTransportAssets.reconcileMerchantHulls([
      { id: 20, shipClassId: "sloop", homeBurgId: 1, ownerId: 1, status: "voyage" }
    ]);

    setCaravans([
      seaLoadingCaravan({ i: 1 }),
      seaLoadingCaravan({
        i: 2,
        payload: [{ goodId: 0, dealId: 2, units: 80, value: 4000, cargoSlotsPerUnit: 1 }]
      })
    ]);

    Caravans.tick(1);

    const states = getCaravans()
      .map(c => c.state)
      .sort();
    expect(states.filter(s => s === "transit")).toHaveLength(1);
    expect(states.filter(s => s === "loading")).toHaveLength(1);

    const transit = getCaravans().find(c => c.state === "transit");
    expect(transit?.transportAllocations?.some(a => a.shipHullIds?.includes(20))).toBe(true);
    expect(reservedHullIds).toEqual([20]);
    expect(departures).toHaveBeenCalledExactlyOnceWith(transit);
  });

  it("keeps a thin paid hold in port for more freight, then sails it as it is (§10.25)", () => {
    simulationContext.worldSettings = { "fmg-long-distance-trade": "on", "fmg-caravan-raids": "off" };
    (worldContext.pack.burgs[1] as Burg).port = 1;
    try {
      MerchantTransportAssets.reconcileMerchantHulls([
        { id: 20, shipClassId: "sloop", homeBurgId: 1, ownerId: 1, status: "voyage" }
      ]);
      const thin = (waitedDays: number) =>
        seaLoadingCaravan({
          payload: [{ goodId: 0, dealId: 1, units: 5, value: 250, cargoSlotsPerUnit: 1 }],
          units: 5,
          value: 250,
          loading: { ...seaLoadingCaravan().loading!, waitedDays, nextSailDay: undefined, sailScheduleDays: [] }
        });

      setCaravans([thin(20)]);
      Caravans.tick(1);
      expect(getCaravans()[0]?.state).toBe("loading");

      setCaravans([thin(50)]);
      Caravans.tick(1);
      expect(getCaravans()[0]?.state).toBe("transit");
    } finally {
      delete simulationContext.worldSettings;
    }
  });

  it("still allows abstract sea departure when Shipbuilding water mode is inactive", () => {
    MerchantTransportAssets.setWaterAssetModeActive(false);
    setCaravans([seaLoadingCaravan()]);

    Caravans.tick(1);

    expect(getCaravans()[0]?.state).toBe("transit");
    expect(getCaravans()[0]?.transportAllocations?.every(a => !a.shipHullIds?.length)).toBe(true);
    expect(reservedHullIds).toEqual([]);
  });
});

describe("port transfer (port-freight-queue-and-warehouses.md §10.19)", () => {
  const reserveHullListener = (event: Event) => {
    (event as CustomEvent<{ result?: string }>).detail.result = "fulfilled";
  };

  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    worldContext.distanceScale = 1;
    worldContext.pack = {
      goods: [
        {
          i: 0,
          name: "Silk",
          value: 40,
          tags: ["luxury"],
          unit: "bolt",
          icon: "silk",
          color: "#f0f",
          cargo: { cargoSlotsPerUnit: 1, handlingClass: "crated" }
        } as Good
      ],
      markets: [
        { i: 0, centerBurgId: 1, color: "#000", goods: { 0: { stock: 200, price: 50 } } },
        { i: 1, centerBurgId: 2, color: "#111", goods: { 0: { stock: 0, price: 80 } } }
      ],
      burgs: [
        { i: 0 } as Burg,
        { i: 1, market: 0, cell: 1, x: 0, y: 0 } as Burg,
        { i: 2, market: 1, cell: 2, x: 400, y: 0, port: 1 } as Burg,
        { i: 3, market: 0, cell: 3, x: 100, y: 0, port: 1 } as Burg
      ],
      caravans: []
    } as unknown as PackedGraph;
    document.addEventListener("fmg:shipbuilding-merchant-hull-reservation-request", reserveHullListener);
  });

  afterEach(() => {
    MerchantTransportAssets.clear();
    document.removeEventListener("fmg:shipbuilding-merchant-hull-reservation-request", reserveHullListener);
    setCaravans([]);
    clearEconomyContext();
  });

  function inlandCaravan(i: number, units: number): Caravan {
    return {
      i,
      seller: 0,
      sellerType: "market",
      buyer: 1,
      buyerType: "market",
      payload: [{ goodId: 0, dealId: i, units, value: units * 50, cargoSlotsPerUnit: 1 }],
      units,
      value: units * 50,
      draftAnimalId: "horse",
      transportDispatcherMarketId: 0,
      routeSegments: [
        {
          type: "land",
          points: [
            [0, 0],
            [100, 0]
          ]
        },
        {
          type: "sea",
          points: [
            [100, 0],
            [400, 0]
          ]
        }
      ],
      totalDistance: 400,
      currentDistance: 0,
      travelLegs: [
        { endKm: 100, speedKmPerDay: 100 },
        { endKm: 400, speedKmPerDay: 100 }
      ],
      state: "loading",
      departReason: "waiting",
      portTransfer: { seaSegmentIndex: 1, atKm: 100, portBurgId: 3 },
      loading: {
        waitedDays: 30,
        maxWaitDays: 2,
        targetUtilization: 0.55,
        minSailUtilization: 0.2,
        plannedCapacitySlots: 80,
        sailScheduleDays: [1, 10, 20],
        nextSailDay: 1
      }
    } as Caravan;
  }

  it("carts the cargo to the port without a ship, gathers loads there and sails them in one hull", () => {
    MerchantTransportAssets.reconcileMerchantHulls([]);
    setCaravans([inlandCaravan(1, 60), inlandCaravan(2, 70)]);

    Caravans.tick(1);

    // Both inland loads left on carts with no hull afloat, reached the port and lie there as one
    // consignment; the carts went home.
    const [consignment, ...rest] = getCaravans();
    expect(rest).toEqual([]);
    expect(consignment).toMatchObject({ state: "loading", currentDistance: 100, units: 130 });
    expect(consignment.portTransfer?.atPort).toBe(true);
    expect(consignment.transportReservationId).toBeUndefined();
    const carts = MerchantTransportAssets.getAvailability(0).filter(asset => asset.assetId !== "river-barge");
    expect(carts.some(asset => asset.available > 0)).toBe(true);
    expect(carts.every(asset => asset.reserved === 0 && asset.inTransit === 0)).toBe(true);

    // A hull comes to the port and takes the whole consignment on the next sailing day.
    MerchantTransportAssets.reconcileMerchantHulls([
      { id: 30, shipClassId: "caravel", homeBurgId: 3, ownerId: 1, status: "docked", currentBurgId: 3 }
    ]);
    consignment.loading!.waitedDays = 30;
    Caravans.tick(1);

    expect(consignment.state).toBe("transit");
    expect(consignment.transportAllocations?.some(allocation => allocation.shipHullIds?.includes(30))).toBe(true);
    expect(consignment.currentDistance).toBeGreaterThan(100);
  });

  it("leaves the port's stock as it was when a town's cargo waits too long for a ship", () => {
    simulationContext.worldSettings = { "fmg-long-distance-trade": "on", "fmg-caravan-raids": "off" };
    try {
      MerchantTransportAssets.reconcileMerchantHulls([]);
      const caravan = { ...inlandCaravan(1, 60), buyer: 2, buyerType: "burg" } as Caravan;
      caravan.currentDistance = 100;
      caravan.portTransfer = { seaSegmentIndex: 1, atKm: 100, portBurgId: 2, atPort: true };
      caravan.loading = { ...caravan.loading!, waitedDays: 10000, minSailUtilization: 0 };
      setCaravans([caravan]);

      Caravans.tick(1);

      expect(getCaravans()).toEqual([]);
      expect(getMarkets().map(market => market.goods[0].stock)).toEqual([200, 0]);
    } finally {
      delete simulationContext.worldSettings;
    }
  });

  it("sells cargo given up on in port to the port's market at a discount, after paying its rent", () => {
    simulationContext.worldSettings = { "fmg-long-distance-trade": "on", "fmg-caravan-raids": "off" };
    try {
      const [origin, port] = getMarkets();
      origin.marketTreasury = {
        balance: 5000,
        tradeWorkingCapital: 1000,
        tradeCapitalLocked: 3000,
        tradeCapitalPaid: true
      };
      port.marketTreasury = {
        balance: 5000,
        tradeWorkingCapital: 100,
        tradeCapitalLocked: 0,
        tradeCapitalPaid: true
      };
      MerchantTransportAssets.reconcileMerchantHulls([]);
      const caravan = inlandCaravan(1, 60);
      caravan.payload[0] = { ...caravan.payload[0], lockedCapital: 3000, goodsUnitCost: 50 };
      caravan.currentDistance = 100;
      caravan.portTransfer = { seaSegmentIndex: 1, atKm: 100, portBurgId: 2, atPort: true };
      caravan.loading = { ...caravan.loading!, waitedDays: 10000, minSailUtilization: 0 };
      setCaravans([caravan]);

      Caravans.tick(1);

      expect(getCaravans()).toEqual([]);
      // The port market buys the 60 bolts at 70% of its price of 80, and gets the goods.
      expect(port.goods[0].stock).toBe(60);
      expect(port.marketTreasury.balance).toBeCloseTo(5000 - 3360);
      expect(origin.goods[0].stock).toBe(200);
      // A day's rent for 60 slots, doubled for a port with no warehouse room, comes off the sale.
      expect(origin.marketTreasury.tradeCapitalLocked).toBeCloseTo(0);
      expect(origin.marketTreasury.tradeWorkingCapital).toBeCloseTo(1000 + 3360 - 60 * 0.0005 * 2, 2);
    } finally {
      delete simulationContext.worldSettings;
    }
  });
});

describe("getCaravanTravelTime", () => {
  it("reports remaining and total days from the caravan's baked travel legs", () => {
    const caravan = {
      currentDistance: 30,
      travelLegs: [
        { endKm: 20, speedKmPerDay: 10 },
        { endKm: 50, speedKmPerDay: 15 }
      ]
    } as Caravan;

    expect(getCaravanTravelTime(caravan)).toEqual({ totalDays: 4, remainingDays: 2 });
  });
});
