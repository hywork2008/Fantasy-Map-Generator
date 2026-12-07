import { beforeEach, describe, expect, it, vi } from "vitest";
import { payDepartureFreight } from "./carrierFreight";
import type { Caravan } from "./marketTypes";

const state = vi.hoisted(() => ({
  burgs: [] as { i: number; treasury?: number; removed?: boolean }[],
  states: [] as { i: number; treasury?: number }[],
  markets: [] as { i: number; centerBurgId: number; marketTreasury: { balance: number } }[],
  credited: new Map<number, number>()
}));

vi.mock("../context/economyApi", async importOriginal => ({
  ...(await importOriginal<typeof import("../context/economyApi")>()),
  getWorldContext: () => ({ distanceScale: 1, pack: { burgs: state.burgs, states: state.states } })
}));
vi.mock("../context/trade", () => ({
  getGoods: () => [
    { i: 1, name: "Cloth", tags: [] },
    { i: 2, name: "Cattle", tags: ["liveAnimal"] }
  ],
  getMarkets: () => state.markets,
  getMerchantTransportLedgers: () => [
    {
      marketId: 1,
      waterAssets: [
        { shipHullId: 11, homeBurgId: 5 },
        { shipHullId: 12, homeBurgId: 6 }
      ]
    }
  ]
}));
vi.mock("./burgMarketLedgers", () => ({
  creditHouseholdWealth: (burgId: number, amount: number) =>
    state.credited.set(burgId, (state.credited.get(burgId) ?? 0) + amount)
}));
// One unit pays 0.01 a km; the sea is a twentieth of the road's rate.
vi.mock("./tradeOpportunityEstimator", () => ({
  getTransportCost: (km: number) => km * 0.01,
  getFreightModeFactor: (type: string) => (type === "sea" ? 0.05 : type === "river" ? 0.2 : 1)
}));

/** 10 km of road to the port, then 100 km of sea: the road carries 10/15 of the freight, the sea 5/15. */
function caravan(overrides: Partial<Caravan>, atPort: boolean): Caravan {
  return {
    i: 1,
    seller: 3,
    sellerType: "burg",
    buyer: 1,
    buyerType: "market",
    payload: [{ goodId: 1, dealId: 0, units: 100, value: 0 }],
    units: 100,
    value: 0,
    draftAnimalId: "horse",
    routeSegments: [
      {
        type: "land",
        points: [
          [0, 0],
          [10, 0]
        ]
      },
      {
        type: "sea",
        points: [
          [10, 0],
          [110, 0]
        ]
      }
    ],
    totalDistance: 110,
    currentDistance: 0,
    state: "transit",
    transportDispatcherMarketId: 1,
    portTransfer: { seaSegmentIndex: 1, atKm: 10, portBurgId: 4, atPort },
    transportAllocations: atPort
      ? [
          {
            mode: "water",
            transportId: "sloop",
            transportName: "Sloop",
            unitCount: 2,
            capacitySlots: 560,
            usedSlots: 100,
            shipHullIds: [11, 12]
          }
        ]
      : [
          {
            mode: "land",
            transportId: "cart",
            transportName: "Cart",
            unitCount: 4,
            hiredUnits: 1,
            capacitySlots: 100,
            usedSlots: 100
          }
        ],
    ...overrides
  } as Caravan;
}

describe("carriage paid to the carriers (carrier-freight-payment.md F2)", () => {
  beforeEach(() => {
    state.burgs = [{ i: 0 }, { i: 1 }, { i: 2 }, { i: 3, treasury: 1000 }, { i: 4 }, { i: 5 }, { i: 6 }];
    state.markets = [{ i: 1, centerBurgId: 2, marketTreasury: { balance: 100 } }];
    state.states = [{ i: 0 }, { i: 1, treasury: 50 }];
    state.credited = new Map();
  });

  it("charges a selling town each stage's legs, to the market's carts, the hired carts and the hulls", () => {
    payDepartureFreight(caravan({}, false));
    // Road: 110 km × 0.01 × 100 units × 10/15 = 73.33; three carts of four are the market's.
    expect(state.credited.get(2)).toBeCloseTo(55, 2);
    expect(state.credited.get(3)).toBeCloseTo(18.33, 2);
    payDepartureFreight(caravan({}, true));
    // Sea: 36.67, half to each hull's home port.
    expect(state.credited.get(5)).toBeCloseTo(18.33, 2);
    expect(state.credited.get(6)).toBeCloseTo(18.33, 2);
    const credited = [...state.credited.values()].reduce((sum, amount) => sum + amount, 0);
    expect(state.burgs[3].treasury).toBeCloseTo(1000 - credited, 6);
  });

  it("lets a town short of cash pay what it has, shared alike", () => {
    state.burgs[3].treasury = 10;
    payDepartureFreight(caravan({}, true));
    expect(state.credited.get(5)).toBe(5);
    expect(state.credited.get(6)).toBe(5);
    expect(state.burgs[3].treasury).toBe(0);
  });

  it("pays trade cargo's held sea carriage once, from the exporting market, when it sails", () => {
    const trade = (atPort: boolean) =>
      caravan(
        {
          seller: 1,
          sellerType: "market",
          buyer: 4,
          buyerType: "market",
          payload: [{ goodId: 1, dealId: 0, units: 100, value: 0, seaFreightUnitCost: 0.3 }]
        },
        atPort
      );
    const inland = trade(false);
    payDepartureFreight(inland);
    expect(state.credited.size).toBe(0);
    const sea = trade(true);
    payDepartureFreight(sea);
    expect([state.credited.get(5), state.credited.get(6)]).toEqual([15, 15]);
    expect(state.markets[0].marketTreasury.balance).toBe(70);
    expect(sea.payload[0].seaFreightUnitCost).toBeUndefined();
    payDepartureFreight(sea);
    expect(state.markets[0].marketTreasury.balance).toBe(70);
  });

  it("pays a drove's drovers, the households of the town it leaves (unpaid-payments.md §3.3)", () => {
    payDepartureFreight(
      caravan(
        { routeSegments: [caravan({}, false).routeSegments[0]], portTransfer: undefined, transportAllocations: [] },
        false
      )
    );
    // 10 km of road × 0.01 × 100 units, all to the selling town's own households.
    expect([...state.credited]).toEqual([[3, 10]]);
    expect(state.burgs[3].treasury).toBe(990);
  });

  it("pays the drovers for livestock walking beside the carts (payment-verification-scenarios.md §4.2)", () => {
    const road = caravan({}, false).routeSegments[0];
    payDepartureFreight(
      caravan(
        {
          routeSegments: [road],
          portTransfer: undefined,
          payload: [
            { goodId: 1, dealId: 0, units: 100, value: 0 },
            { goodId: 2, dealId: 0, units: 50, value: 0 }
          ]
        },
        false
      )
    );
    // Cloth's 10: three carts of four are the market's (7.5), one hired from the selling town (2.5).
    // The cattle take no cart room: their 5 goes to the selling town's households, the drovers.
    expect(state.credited.get(2)).toBeCloseTo(7.5, 2);
    expect(state.credited.get(3)).toBeCloseTo(7.5, 2);
  });

  it("charges livestock shipped by sea to the carts on its road, as it takes their room", () => {
    payDepartureFreight(caravan({ payload: [{ goodId: 2, dealId: 0, units: 100, value: 0 }] }, false));
    expect(state.credited.get(2)).toBeCloseTo(55, 2);
    expect(state.credited.get(3)).toBeCloseTo(18.33, 2);
  });

  it("has a State pay its procurement's carriage at the rate it was priced with (§3.2)", () => {
    const strategic = caravan(
      {
        seller: 1,
        sellerType: "market",
        buyer: 4,
        buyerType: "market",
        portTransfer: undefined,
        payload: [{ goodId: 1, dealId: 0, units: 100, value: 0, strategicProcurementOrderId: 7 }]
      },
      true
    );
    payDepartureFreight(strategic, { stateId: 1, freightUnitCost: 0.3 });
    // The whole route leaves at once: 100 units × 0.3 = 30, the road's 10/15 walked (no cart is
    // allocated) from the selling market's centre town, the sea's 5/15 to the hulls' home ports.
    expect(state.credited.get(2)).toBeCloseTo(20, 2);
    expect(state.credited.get(5)).toBeCloseTo(5, 2);
    expect(state.credited.get(6)).toBeCloseTo(5, 2);
    expect(state.states[1].treasury).toBeCloseTo(20, 6);
  });
});
