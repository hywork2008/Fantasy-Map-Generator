import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { worldContext } from "../../hostCore";
import type { Burg, ExtensionAPI, PackedGraph, State } from "../../hostTypes";
import { clearEconomyContext, getCaravans, getDeals, getMarkets, initEconomyContext } from "../economyContext";
import { Caravans } from "./caravans";
import type { Good } from "./goods-generator";
import type { Market } from "./marketTypes";
import { MerchantTransportAssets } from "./merchantTransportAssets";
import { StrategicProcurementModule } from "./strategicProcurement";
import { TradeAnimation } from "./trade-animation";
import { getRiverBargeWages } from "./transportAssetOrders";

const demand = {
  source: "shipbuilding" as const,
  stateId: 1,
  destinationMarketId: 1,
  annualMaterials: { Wood: 0.4, Sails: 0, Ropes: 0, Tar: 0 }
};

function setupWorld({ treasury = 100, sourceStateId = 1 }: { treasury?: number; sourceStateId?: number } = {}): void {
  const destination: Market = { i: 1, centerBurgId: 1, color: "#111", goods: { 1: { stock: 0, price: 10 } } };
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

    procurement.handleShipbuildingDemand(demand);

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
    // 3.13 slots): landed = 10 + (10/141.4214) * 0.5 * 153.4 ≈ 15.42; spend on 0.4 units ≈ 6.17;
    // treasury 100 − 6.17 ≈ 93.83.
    expect(worldContext.pack.states[1].treasury).toBeCloseTo(93.83, 2);
    expect(worldContext.pack.burgs[2].treasury).toBe(4);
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
    expect(procurement.getShipbuildingProcurementStatus(1, 1).find(status => status.material === "Wood")).toMatchObject(
      {
        inTransit: 0,
        sourceStateId: null
      }
    );
  });

  it("does not create duplicate active orders for repeated demand signals", () => {
    setupWorld();

    procurement.handleShipbuildingDemand(demand);
    procurement.handleShipbuildingDemand(demand);

    expect(procurement.getOrders()).toHaveLength(1);
    expect(getCaravans()).toHaveLength(1);
    expect(procurement.getOrders()[0].priorityCycles).toBe(2);
  });

  it("keeps Metallurg shortages in a separate procurement order from shipbuilding", () => {
    setupWorld();

    procurement.handleShipbuildingDemand(demand);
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

    procurement.handleShipbuildingDemand(demand);

    expect(procurement.getOrders()).toMatchObject([{ status: "blocked", blockedReason: "foreignPolicy" }]);
    expect(getMarkets()[1].goods[1].stock).toBe(1);
    expect(getCaravans()).toHaveLength(0);
  });

  it("holds a river shipment whose freight would not pay the wrights of a one-way barge", () => {
    setupWorld();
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
    const wages = getRiverBargeWages(getMarkets()[1]);
    expect(wages).toBeGreaterThan(0);

    // A tiny request: its freight is far below the wages, so nothing is ordered and no stock moves.
    procurement.handleShipbuildingDemand({ ...demand, annualMaterials: { ...demand.annualMaterials, Wood: 0.0001 } });
    expect(procurement.getOrders()).toMatchObject([{ status: "blocked", blockedReason: "belowRiverCargoMinimum" }]);
    expect(getMarkets()[1].goods[1].stock).toBe(1);
    expect(getCaravans()).toHaveLength(0);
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

    procurement.handleShipbuildingDemand({ ...demand, annualMaterials: { ...demand.annualMaterials, Wood: 100 } });

    expect(procurement.getOrders()).toMatchObject([{ status: "blocked", blockedReason: "noRiverBarge" }]);
    expect(spawn).not.toHaveBeenCalled();
    expect(shortfall).toHaveBeenCalledWith(2, "1:1:shipbuilding", expect.any(Number));
    expect(getDeals()).toHaveLength(0);
    expect(getCaravans()).toHaveLength(0);
    expect(getMarkets()[1].goods[1].stock).toBe(1000);
  });

  it("records insufficient treasury without creating cargo or inventory", () => {
    setupWorld({ treasury: 3 });

    procurement.handleShipbuildingDemand(demand);

    expect(procurement.getOrders()).toMatchObject([{ status: "blocked", blockedReason: "insufficientTreasury" }]);
    expect(worldContext.pack.states[1].treasury).toBe(3);
    expect(getMarkets()[1].goods[1].stock).toBe(1);
    expect(getMarkets()[0].goods[1].stock).toBe(0);
    expect(getCaravans()).toHaveLength(0);
  });
});
