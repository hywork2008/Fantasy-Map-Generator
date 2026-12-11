import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ShipbuildingKeelViabilityRequest } from "@/extensions/hostTypes";
import {
  setShipyardMaterialReachCheckEnabled,
  setShipyardViabilityCheckEnabled
} from "@/simulation/shipyardBuildSettings";
import type { PortHullWaitMonth } from "./portHullWaits";
import {
  answerKeelViability,
  estimateShipViability,
  NO_RECORD_ANNUAL_INCREMENT,
  setKeelMaterialRefusalObserver,
  setShipViabilityObserver
} from "./shipViability";
import { getYardMaterialWaitDays, noteYardMaterialWait, YARD_MATERIAL_WAIT_LIMIT_DAYS } from "./yardMaterialReach";

const state = vi.hoisted(() => ({
  history: [] as PortHullWaitMonth[],
  ballast: 0,
  monthKey: 0,
  month: 6,
  day: 1,
  slice: {} as Record<string, unknown>
}));

vi.mock("../context/economyApi", () => ({
  getEconomySlice: () => state.slice,
  getSimulationYear: () => 1300,
  getSimulationMonth: () => state.month,
  getSimulationDay: () => state.day
}));

vi.mock("../context/trade", () => ({
  getMarkets: () => [{ i: 4, goods: {} }],
  getGoods: () => [
    { i: 1, name: "Wood" },
    { i: 2, name: "Sails" }
  ]
}));
vi.mock("./markets-generator", () => ({
  Markets: { quoteMarket: (_market: unknown, goodId: number) => ({ buyPrice: goodId === 1 ? 1 : 10 }) }
}));
vi.mock("./merchantTransportAssets", () => ({
  MerchantTransportAssets: { ballastInboundSlotsToBurg: () => state.ballast }
}));
vi.mock("./shipwrightWages", () => ({ getShipwrightWagePerPersonMonth: () => 0.5 }));
vi.mock("./portHullWaits", () => ({
  getPortHullWaitHistory: () => state.history,
  getPortHullWaitMonthKey: () => state.monthKey,
  getPortHullWaitOpenMonth: () => undefined,
  notePortHullWaitClock: () => {}
}));

function month(trade: [number, number], town: [number, number] = [0, 0], townFirst: [number, number] = town) {
  return {
    monthKey: 0,
    tradeSlots: trade[0],
    tradeSeaFreight: trade[1],
    townSlots: town[0],
    townSeaFreight: town[1],
    townFirstSlots: townFirst[0],
    townFirstSeaFreight: townFirst[1]
  };
}

const request: ShipbuildingKeelViabilityRequest = {
  source: "own",
  yardBurgId: 9,
  marketId: 4,
  portBurgId: 9,
  shipClassId: "caravel",
  classes: [
    { id: "sloop", cargoSlots: 100, materials: { Wood: 10, Sails: 1, Ropes: 0, Tar: 0 } },
    { id: "caravel", cargoSlots: 300, materials: { Wood: 31, Sails: 3, Ropes: 0, Tar: 0 }, shipwrightPersonMonths: 8 }
  ],
  pendingSlots: 50
};

describe("ship viability (shipbuilding-viability.md §3, §9.2)", () => {
  beforeEach(() => {
    state.history = [];
    state.ballast = 0;
    state.monthKey = 0;
    state.month = 6;
    state.day = 1;
    state.slice = {};
  });

  it("prices each class's materials and shipwrights at the yard market and counts only the waiting cargo no other hull will take", () => {
    state.ballast = 50;
    // 400 slots waited at 0.1 a slot; 100 are taken by the hull on the slip and the one coming in ballast.
    state.history = [month([200, 20], [200, 20]), month([0, 0]), month([0, 0]), month([0, 0])];
    const estimate = estimateShipViability(request);
    const [sloop, caravel] = estimate.classes;
    // The caravel's 8 person-months at 0.5 a month (ship-value.md §6.4).
    expect([sloop.cost, caravel.cost]).toEqual([20, 61 + 4]);
    expect(estimate.months).toBe(4);
    // A sloop carries 100 of the 300 left in a month, a caravel all 300.
    expect(sloop.annual.withTown.mean).toBeCloseTo((10 / 4) * 12, 10);
    expect(caravel.annual.withTown.mean).toBeCloseTo((30 / 4) * 12, 10);
    // Trade cargo alone: 200 waited, 100 left.
    expect(caravel.annual.trade.mean).toBeCloseTo((10 / 4) * 12, 10);
    // Three quiet months in four: the lower quartile is nothing, but the verdict takes the mean (§9.7 1).
    expect(caravel.annual.withTown.p25).toBe(0);
    // Sloop: 30 a year for 20; caravel: 90 a year for 61. Both pay back in five years, the sloop sooner.
    expect(estimate.fastestClassId).toBe("sloop");
    expect(estimate.viable).toBe(true);
    expect(estimate.fastestViable).toBe(true);
  });

  it("picks the class that pays back soonest and judges the one being laid down", () => {
    state.history = [month([1000, 100]), month([1000, 100]), month([1000, 100]), month([1000, 100])];
    const estimate = estimateShipViability(request);
    // Sloop: 100 slots a month at 0.1 = 120 a year for 20; caravel: 300 a month = 360 a year for 61.
    expect(estimate.classes.map(entry => entry.annual.withTown.p25)).toEqual([
      expect.closeTo(120, 10),
      expect.closeTo(360, 10)
    ]);
    expect(estimate.fastestClassId).toBe("sloop");
    expect(estimate.viable).toBe(true);
  });

  it("lays down nothing at a port whose cargo never waited", () => {
    state.history = [month([0, 0]), month([0, 0])];
    const estimate = estimateShipViability(request);
    expect(estimate.fastestClassId).toBeUndefined();
    expect([estimate.viable, estimate.fastestViable]).toEqual([false, false]);
  });

  it("refuses a keel asked about again in the month it was refused, without a new estimate (§10.4)", () => {
    setShipyardViabilityCheckEnabled(true);
    try {
      state.history = [month([0, 0])];
      const estimates: string[] = [];
      setShipViabilityObserver(estimate => estimates.push(estimate.source));
      const ask = () => {
        const asked = { ...request, result: undefined };
        answerKeelViability(asked);
        return asked.result;
      };
      expect(ask()).toMatchObject({ viable: false });
      state.history = [month([1000, 100])];
      expect(ask()).toEqual({ viable: false });
      expect(estimates).toHaveLength(1);
      // A new month is weighed afresh.
      state.monthKey += 1;
      expect(ask()).toMatchObject({ viable: true });
      expect(estimates).toHaveLength(2);
    } finally {
      setShipViabilityObserver(null);
      setShipyardViabilityCheckEnabled(false);
    }
  });

  it("counts each day a merchant yard waited for a material once, the State's yards not at all, over 90 days", () => {
    noteYardMaterialWait(4, "market", ["Sails"]);
    noteYardMaterialWait(4, "shipyard", ["Sails", "Wood"]);
    noteYardMaterialWait(4, "state", ["Ropes"]);
    expect(getYardMaterialWaitDays(4)).toEqual({ Sails: 1, Wood: 1 });
    state.day = 20;
    noteYardMaterialWait(4, "market", ["Sails"]);
    expect(getYardMaterialWaitDays(4)).toEqual({ Sails: 2, Wood: 1 });
    // August the 30th is 90 days after June the 1st: that day has left the window, June the 20th has not.
    state.month = 8;
    state.day = 30;
    expect(getYardMaterialWaitDays(4)).toEqual({ Sails: 1 });
  });

  it("refuses a keel whose materials the yards waited a month for and the market lacks, and keeps waiting keels to their reach (shipyard-nails-supply.md §3 option D)", () => {
    setShipyardViabilityCheckEnabled(false);
    setShipyardMaterialReachCheckEnabled(true);
    const refusals: string[] = [];
    setKeelMaterialRefusalObserver(refusal => refusals.push(`${refusal.reachOnly}:${refusal.unreachable.join()}`));
    try {
      const withDraw: ShipbuildingKeelViabilityRequest = {
        ...request,
        classes: request.classes.map(entry => ({ ...entry, drawMaterials: { Wood: 1, Sails: 0.3, Ropes: 0, Tar: 0 } }))
      };
      const ask = (reachOnly = false) => {
        const asked = { ...withDraw, reachOnly, result: undefined };
        answerKeelViability(asked);
        return asked.result;
      };
      for (let day = 1; day < YARD_MATERIAL_WAIT_LIMIT_DAYS; day++) {
        state.day = day;
        noteYardMaterialWait(4, "market", ["Sails"]);
      }
      // 29 days: still laid, in its own class, though the viability check is off.
      expect(ask()).toEqual({ viable: true, shipClassId: "caravel" });
      state.day = YARD_MATERIAL_WAIT_LIMIT_DAYS;
      noteYardMaterialWait(4, "market", ["Sails"]);
      expect(ask()).toEqual({ viable: false, unreachable: ["Sails"] });
      expect(ask(true)).toEqual({ viable: false, unreachable: ["Sails"] });
      expect(refusals).toEqual(["false:Sails", "true:Sails"]);
    } finally {
      setKeelMaterialRefusalObserver(null);
      setShipyardMaterialReachCheckEnabled(true);
    }
  });

  it("stands the no-record statistic in for a port with no past", () => {
    const estimate = estimateShipViability(request);
    expect(estimate.months).toBe(0);
    expect(estimate.classes[0].annual.withTown).toEqual({
      mean: NO_RECORD_ANNUAL_INCREMENT,
      median: NO_RECORD_ANNUAL_INCREMENT,
      p25: NO_RECORD_ANNUAL_INCREMENT
    });
  });
});
