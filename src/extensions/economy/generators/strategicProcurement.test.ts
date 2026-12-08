import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearEconomyContext,
  getCaravans,
  getDeals,
  getMarkets,
  initEconomyContext
} from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { Burg, ExtensionAPI, PackedGraph, ShipbuildingHullMaterialOutlook, State } from "@/extensions/hostTypes";
import { Caravans } from "./caravans";
import type { Good } from "./goods-generator";
import type { Market } from "./marketTypes";
import { MerchantTransportAssets } from "./merchantTransportAssets";
import { StrategicProcurementModule } from "./strategicProcurement";
import { TradeAnimation } from "./trade-animation";
import { getRiverBargeWages } from "./transportAssetOrders";

type Hull = ShipbuildingHullMaterialOutlook["hulls"][number];

/**
 * A State sloop at burg 1 for market 1 whose next year of work (2 of its 10 points) draws `wood`
 * Wood and nothing else.
 */
function sloop(wood: number, overrides: Partial<Hull> = {}): Hull {
  const materials = { Wood: wood * 5, Sails: 0, Ropes: 0, Tar: 0 };
  return {
    burgId: 1,
    stateId: 1,
    destinationMarketId: 1,
    shipClassId: "sloop",
    remainingWorkPoints: 10,
    hullWorkPoints: 10,
    remainingMaterials: materials,
    hullMaterials: materials,
    workPointsPerYear: 2,
    ...overrides
  };
}

const outlook = (...hulls: Hull[]): ShipbuildingHullMaterialOutlook => ({ source: "shipbuilding", hulls });

/** Market 2 to market 1 overland, then down a river. */
function mockLandRiverRoute(): void {
  vi.spyOn(TradeAnimation, "findRoutePath").mockReturnValue({
    segments: [
      {
        type: "land",
        points: [
          [0, 0],
          [5, 0]
        ]
      },
      {
        type: "river",
        points: [
          [5, 0],
          [10, 0]
        ]
      }
    ]
  } as unknown as ReturnType<typeof TradeAnimation.findRoutePath>);
}

function setupWorld({ treasury = 100, sourceStateId = 1 }: { treasury?: number; sourceStateId?: number } = {}): void {
  const destination: Market = {
    i: 1,
    centerBurgId: 1,
    color: "#111",
    goods: { 1: { stock: 0, price: 10 } },
    marketTreasury: { balance: 10 }
  };
  const source: Market = { i: 2, centerBurgId: 2, color: "#222", goods: { 1: { stock: 1, price: 10 } } };
  const stateOne: State = {
    i: 1,
    name: "Harbor State",
    treasury,
    salesTax: 0,
    diplomacy: [undefined, "x", "Enemy"]
  } as State;
  const stateTwo: State = {
    i: 2,
    name: "Enemy State",
    salesTax: 0,
    diplomacy: [undefined, "Enemy", "x"]
  } as State;

  worldContext.graphWidth = 100;
  worldContext.graphHeight = 100;
  worldContext.distanceScale = 1;
  worldContext.options = { month: 1, gunpowderEraEnabled: true } as typeof worldContext.options;
  worldContext.pack = {
    goods: [
      { i: 0, name: "None", value: 0, tags: [], unit: "pile", icon: "", color: "" } as Good,
      {
        i: 1,
        name: "Wood",
        value: 10,
        tags: ["construction"],
        unit: "pile",
        icon: "wood",
        color: "#663",
        // Fleet seeding uses tradeable catalogue goods to establish physical land capacity.
        distribution: 'biomeTag("forest")'
      } as Good
    ],
    markets: [destination, source],
    burgs: [
      { i: 0 } as Burg,
      { i: 1, state: 1, cell: 1, x: 10, y: 0 } as Burg,
      { i: 2, state: sourceStateId, cell: 2, x: 0, y: 0 } as Burg
    ],
    states: [{ i: 0 } as State, stateOne, stateTwo],
    deals: [],
    caravans: [],
    strategicProcurementOrders: [],
    strategicGoodsPolicies: [],
    nextStrategicProcurementOrderId: 0
  } as unknown as PackedGraph;
}

describe("StrategicProcurementModule", () => {
  let procurement: StrategicProcurementModule;

  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    vi.spyOn(TradeAnimation, "findRoutePath").mockReturnValue(null);
    procurement = new StrategicProcurementModule();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearEconomyContext();
  });

  it("pays the state treasury, removes only supplier surplus, and fulfills stock only when its Caravan arrives", () => {
    setupWorld();

    procurement.handleShipbuildingHullOutlook(outlook(sloop(0.4)));

    const order = procurement.getOrders()[0];
    expect(order).toMatchObject({
      stateId: 1,
      destinationMarketId: 1,
      goodId: 1,
      requestedUnits: 0.4,
      sourceMarketId: 2,
      status: "inTransit"
    });
    // The state pays the landed price: supplier price plus the route's transport cost.
    // Transport cost follows the slots the cargo fills (goods-physical-units.md §15): 10 m³ of Wood
    // fills 60 slots at 8 / 3.13 freight per slot (a wain of grain's weight 4 + bulk 4 over its
    // 3.13 slots), 0.25% of a wain of grain's value a kilometre over 10 km:
    // landed = 10 + 10 * (0.0025 / 8) * 153.4 ≈ 10.48; spend on 0.4 units ≈ 4.19; treasury ≈ 95.81.
    expect(worldContext.pack.states[1].treasury).toBeCloseTo(95.81, 2);
    // The goods are paid to the market whose stock they were (unpaid-payments.md §3.2).
    expect(getMarkets()[1].marketTreasury?.balance).toBe(4);
    expect(worldContext.pack.burgs[2].treasury).toBeUndefined();
    expect(getMarkets()[1].goods[1].stock).toBe(0.6);
    expect(getMarkets()[0].goods[1].stock).toBe(0);
    expect(getCaravans()).toHaveLength(1);
    expect(procurement.getShipbuildingProcurementStatus(1, 1).find(status => status.material === "Wood")).toMatchObject(
      {
        inTransit: 0.4,
        sourceStateId: 1
      }
    );

    const caravanTick = Caravans.tick(1);
    procurement.reconcileCaravans(caravanTick.arrived, caravanTick.lost);

    expect(getMarkets()[0].goods[1].stock).toBe(0.4);
    expect(order).toMatchObject({ fulfilledUnits: 0.4, status: "fulfilled" });
    // The yard's market buys the State's materials on arrival, at its own price (§3.4).
    expect(getMarkets()[0].marketTreasury?.balance).toBe(6);
    expect(worldContext.pack.states[1].treasury).toBeCloseTo(99.81, 2);
    expect(procurement.getShipbuildingProcurementStatus(1, 1).find(status => status.material === "Wood")).toMatchObject(
      {
        inTransit: 0,
        sourceStateId: null
      }
    );
  });

  it("does not create duplicate active orders for repeated monthly outlooks", () => {
    setupWorld();

    procurement.handleShipbuildingHullOutlook(outlook(sloop(0.4)));
    procurement.handleShipbuildingHullOutlook(outlook(sloop(0.4)));

    expect(procurement.getOrders()).toHaveLength(1);
    expect(getCaravans()).toHaveLength(1);
    expect(procurement.getOrders()[0].priorityCycles).toBe(2);
  });

  it("buys once for every State yard sharing a market", () => {
    setupWorld();

    procurement.handleShipbuildingHullOutlook(outlook(sloop(0.2), sloop(0.2, { burgId: 3 })));

    expect(procurement.getOrders()).toMatchObject([{ requestedUnits: 0.4, status: "inTransit" }]);
    expect(getCaravans()).toHaveLength(1);
  });

  it("counts the hulls that follow the one on the slip as the same class", () => {
    setupWorld({ treasury: 1000 });
    getMarkets()[1].goods[1].stock = 100;

    // One point left of a 10-point hull (1.5 Wood), then one point of the next hull (1.5 Wood).
    procurement.handleShipbuildingHullOutlook(
      outlook(
        sloop(0, {
          remainingWorkPoints: 1,
          remainingMaterials: { Wood: 1.5, Sails: 0, Ropes: 0, Tar: 0 },
          hullMaterials: { Wood: 15, Sails: 0, Ropes: 0, Tar: 0 }
        })
      )
    );

    // The amount is the point here, whether or not this small world has the carts for it.
    expect(procurement.getOrders()).toMatchObject([{ requestedUnits: 3 }]);
  });

  it("stops the hulls that follow at the State's fleet target (shipyard-build-speed.md §5.4)", () => {
    setupWorld({ treasury: 1000 });
    getMarkets()[1].goods[1].stock = 100;

    // A year at 30 points is 1 point of the hull on the slip and 29 of the next: none may follow.
    procurement.handleShipbuildingHullOutlook(
      outlook(
        sloop(0, {
          remainingWorkPoints: 1,
          remainingMaterials: { Wood: 1.5, Sails: 0, Ropes: 0, Tar: 0 },
          hullMaterials: { Wood: 15, Sails: 0, Ropes: 0, Tar: 0 },
          workPointsPerYear: 30,
          nextHullsAllowed: 0
        })
      )
    );

    expect(procurement.getOrders()).toMatchObject([{ requestedUnits: 1.5 }]);
  });

  it("drops blocked shipbuilding orders once the market holds enough or the yard is gone", () => {
    setupWorld({ sourceStateId: 2 });
    procurement.handleShipbuildingHullOutlook(outlook(sloop(0.4)));
    expect(procurement.getOrders()).toMatchObject([{ status: "blocked", blockedReason: "foreignPolicy" }]);

    procurement.handleShipbuildingHullOutlook(outlook(sloop(0.4)));
    expect(procurement.getOrders()).toMatchObject([{ status: "blocked", priorityCycles: 2 }]);

    getMarkets()[0].goods[1].stock = 0.4;
    procurement.handleShipbuildingHullOutlook(outlook(sloop(0.4)));
    expect(procurement.getOrders()).toHaveLength(0);

    getMarkets()[0].goods[1].stock = 0;
    procurement.handleShipbuildingHullOutlook(outlook(sloop(0.4)));
    expect(procurement.getOrders()).toHaveLength(1);
    procurement.handleShipbuildingHullOutlook(outlook());
    expect(procurement.getOrders()).toHaveLength(0);
  });

  it("keeps Metallurg shortages in a separate procurement order from shipbuilding", () => {
    setupWorld();

    procurement.handleShipbuildingHullOutlook(outlook(sloop(0.4)));
    procurement.handleMetallurgMaterialDemand({
      stateId: 1,
      destinationMarketId: 1,
      goodId: 1,
      requestedUnits: 0.2
    });

    expect(procurement.getOrders()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ purpose: "shipbuilding" }),
        expect.objectContaining({ purpose: "metallurg", requestedUnits: 0.2 })
      ])
    );
    expect(procurement.getOrders()).toHaveLength(2);
  });

  it("has the destination market buy a forge procurement of the State on arrival (market-stock-draw-payments.md §3.3)", () => {
    setupWorld();
    procurement.handleMetallurgMaterialDemand({ stateId: 1, destinationMarketId: 1, goodId: 1, requestedUnits: 0.4 });
    expect(procurement.getOrders()[0]).toMatchObject({ purpose: "metallurg", status: "inTransit" });
    const treasuryAfterPurchase = worldContext.pack.states[1].treasury ?? 0;

    const caravanTick = Caravans.tick(1);
    procurement.reconcileCaravans(caravanTick.arrived, caravanTick.lost);

    expect(getMarkets()[0].goods[1].stock).toBe(0.4);
    expect(getMarkets()[0].marketTreasury?.balance).toBe(6);
    expect(worldContext.pack.states[1].treasury).toBeCloseTo(treasuryAfterPurchase + 4, 2);
  });

  it("retains one blocked Metallurg order when the same route repeatedly cannot spawn", () => {
    setupWorld();
    vi.spyOn(Caravans, "spawnStrategicProcurementWithReason").mockReturnValue({ reason: "noRoute" });
    const metallurgyDemand = {
      stateId: 1,
      destinationMarketId: 1,
      goodId: 1,
      requestedUnits: 0.2
    };

    procurement.handleMetallurgMaterialDemand(metallurgyDemand);
    procurement.handleMetallurgMaterialDemand(metallurgyDemand);

    expect(procurement.getOrders()).toEqual([
      expect.objectContaining({
        purpose: "metallurg",
        status: "blocked",
        blockedReason: "noRoute",
        requestedUnits: 0.2,
        priorityCycles: 2
      })
    ]);
  });

  it("records a foreign-policy block when only an Enemy source can supply the material", () => {
    setupWorld({ sourceStateId: 2 });

    procurement.handleShipbuildingHullOutlook(outlook(sloop(0.4)));

    expect(procurement.getOrders()).toMatchObject([{ status: "blocked", blockedReason: "foreignPolicy" }]);
    expect(getMarkets()[1].goods[1].stock).toBe(1);
    expect(getCaravans()).toHaveLength(0);
  });

  it("holds a river shipment whose freight would not pay the wrights of a one-way barge", () => {
    setupWorld();
    mockLandRiverRoute();
    const wages = getRiverBargeWages(getMarkets()[1]);
    expect(wages).toBeGreaterThan(0);

    // A tiny request: its freight is far below the wages, so nothing is ordered and no stock moves.
    procurement.handleShipbuildingHullOutlook(outlook(sloop(0.0001)));
    expect(procurement.getOrders()).toMatchObject([{ status: "blocked", blockedReason: "belowRiverCargoMinimum" }]);
    expect(getMarkets()[1].goods[1].stock).toBe(1);
    expect(getCaravans()).toHaveLength(0);
  });

  it("raises a river shipment to the barge minimum out of what the hull on the slip still draws", () => {
    setupWorld({ treasury: 100000 });
    // A longer river leg (freight is per km), so the hull's one Wood can pay the barge.
    worldContext.distanceScale = 10;
    getMarkets()[1].goods[1].stock = 1000;
    mockLandRiverRoute();
    const shortfall = vi.spyOn(MerchantTransportAssets, "recordStrategicRiverShortfall");
    // The next year of work draws 0.0002 Wood, too little for a barge; the hull still draws 1.
    const hull = sloop(0, {
      remainingWorkPoints: 10000,
      remainingMaterials: { Wood: 1, Sails: 0, Ropes: 0, Tar: 0 }
    });

    procurement.handleShipbuildingHullOutlook(outlook(hull));
    // Raised past the minimum, the shipment now waits only for a barge (this world has none).
    expect(procurement.getOrders()).toMatchObject([{ status: "blocked", blockedReason: "noRiverBarge" }]);
    const [, , cargoSlots] = shortfall.mock.calls[0];
    expect(cargoSlots).toBeGreaterThan(0);

    // A hull with less left than the minimum is not raised.
    shortfall.mockClear();
    procurement.handleShipbuildingHullOutlook(
      outlook({ ...hull, remainingMaterials: { Wood: 0.01, Sails: 0, Ropes: 0, Tar: 0 } })
    );
    expect(procurement.getOrders()).toMatchObject([{ status: "blocked", blockedReason: "belowRiverCargoMinimum" }]);
    expect(shortfall).not.toHaveBeenCalled();
  });

  it("asks for a barge without making a deal when a river route has no free barge", () => {
    setupWorld({ treasury: 100000 });
    getMarkets()[1].goods[1].stock = 1000;
    vi.spyOn(TradeAnimation, "findRoutePath").mockReturnValue({
      segments: [
        {
          type: "river",
          points: [
            [0, 0],
            [10, 0]
          ]
        }
      ]
    } as unknown as ReturnType<typeof TradeAnimation.findRoutePath>);
    const spawn = vi.spyOn(Caravans, "spawnStrategicProcurementWithReason");
    const shortfall = vi.spyOn(MerchantTransportAssets, "recordStrategicRiverShortfall");

    procurement.handleShipbuildingHullOutlook(outlook(sloop(100)));

    expect(procurement.getOrders()).toMatchObject([{ status: "blocked", blockedReason: "noRiverBarge" }]);
    expect(spawn).not.toHaveBeenCalled();
    expect(shortfall).toHaveBeenCalledWith(2, "1:1:shipbuilding", expect.any(Number));
    expect(getDeals()).toHaveLength(0);
    expect(getCaravans()).toHaveLength(0);
    expect(getMarkets()[1].goods[1].stock).toBe(1000);
  });

  it("records insufficient treasury without creating cargo or inventory", () => {
    setupWorld({ treasury: 3 });

    procurement.handleShipbuildingHullOutlook(outlook(sloop(0.4)));

    expect(procurement.getOrders()).toMatchObject([{ status: "blocked", blockedReason: "insufficientTreasury" }]);
    expect(worldContext.pack.states[1].treasury).toBe(3);
    expect(getMarkets()[1].goods[1].stock).toBe(1);
    expect(getMarkets()[0].goods[1].stock).toBe(0);
    expect(getCaravans()).toHaveLength(0);
  });
});
