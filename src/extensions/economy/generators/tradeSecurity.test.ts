import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearEconomyContext,
  getCaravans,
  getTradeSecurityLedgers,
  initEconomyContext,
  setBurgMarketLedgers,
  setCaravans,
  setMarkets
} from "@/extensions/economy/economyContext";
import { simulationContext, worldContext } from "@/extensions/hostCore";
import type { Burg, ExtensionAPI, PackedGraph, State } from "@/extensions/hostTypes";
import { Caravans } from "./caravans";
import type { Caravan } from "./marketTypes";
import { TradeSecurity } from "./tradeSecurity";

function transitCaravan(): Caravan {
  return {
    i: 1,
    seller: 1,
    sellerType: "market",
    buyer: 1,
    buyerType: "market",
    payload: [],
    units: 1,
    value: 1,
    draftAnimalId: "horse",
    routeSegments: [],
    totalDistance: 10,
    currentDistance: 0,
    state: "transit"
  };
}

describe("TradeSecurityModule", () => {
  beforeEach(() => {
    simulationContext.extensions = {};
    simulationContext.frontier.cellStages = new Uint8Array([0]);
    initEconomyContext({ worldContext, simulationContext } as unknown as ExtensionAPI);
    worldContext.distanceScale = 1;
    worldContext.pack = {
      states: [{ i: 0 } as State, { i: 1, name: "Border State", treasury: 10 } as State],
      burgs: [{ i: 0 } as Burg, { i: 1, state: 1, cell: 0, x: 0, y: 0 } as Burg],
      cells: {
        i: [0],
        state: Uint16Array.from([0]),
        danger: Uint8Array.from([255])
      }
    } as unknown as PackedGraph;
    setMarkets([{ i: 1, centerBurgId: 1, color: "#111", goods: {} }]);
    setBurgMarketLedgers([{ burgId: 1, marketId: 1, merchants: [], warIntensity: 1 }]);
    setCaravans([]);
    TradeSecurity.generate();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    simulationContext.extensions = {};
    clearEconomyContext();
  });

  it("pro-rates security protection to the treasury payment actually made", () => {
    const state = worldContext.pack.states[1];
    const ledger = getTradeSecurityLedgers()[0];
    state.treasury = 0.1;
    ledger.investmentLevel = 1;

    TradeSecurity.settleMonthly();

    expect(state.treasury).toBe(0);
    expect(ledger.monthlyUpkeepPaid).toBe(0.1);
    expect(TradeSecurity.getEffectiveInvestment(1)).toBeCloseTo(0.4, 5);
  });

  it("applies destination frontier and danger risk to every caravan, then lets funded security prevent the roll", () => {
    expect(TradeSecurity.getBanditRiskPerDay(1, 1)).toBeCloseTo(0.01, 5);
    setCaravans([transitCaravan()]);
    vi.spyOn(Math, "random").mockReturnValue(0);

    const firstTick = Caravans.tick(1);

    expect(firstTick.lost).toHaveLength(1);
    expect(getTradeSecurityLedgers()[0].lastCaravansLost).toBe(1);

    const ledger = getTradeSecurityLedgers()[0];
    ledger.investmentLevel = 1;
    TradeSecurity.settleMonthly();
    setCaravans([transitCaravan()]);

    const securedTick = Caravans.tick(1);

    expect(securedTick.lost).toEqual([]);
    expect(getCaravans()).toHaveLength(1);
    expect(TradeSecurity.getBanditRiskPerDay(1, 1)).toBe(0);
  });

  it("lets a calibration world run without raids", () => {
    simulationContext.worldSettings = { "fmg-caravan-raids": "off" };
    try {
      expect(TradeSecurity.getBanditRiskPerDay(1, 1)).toBe(0);
      setCaravans([transitCaravan()]);
      vi.spyOn(Math, "random").mockReturnValue(0);
      expect(Caravans.tick(1).lost).toEqual([]);
    } finally {
      delete simulationContext.worldSettings;
    }
  });

  // docs/plan/economy-coupling-audit.md L8: Spymastery was the only funded department whose
  // service level nothing downstream read.
  describe("Spymastery funding", () => {
    it("leaves risk unchanged at the healthy default service level", () => {
      const state = worldContext.pack.states[1];
      const baseline = TradeSecurity.getBanditRiskPerDay(1, 1);

      state.departmentServiceLevel = { marshalcy: 1, chancery: 1, stewardship: 1, spymastery: 1, ecclesiastica: 1 };

      expect(TradeSecurity.getSpymasteryRiskMultiplier(state)).toBe(1);
      expect(TradeSecurity.getBanditRiskPerDay(1, 1)).toBeCloseTo(baseline, 10);
    });

    it("treats a state with no departmentServiceLevel as healthy", () => {
      const state = worldContext.pack.states[1];
      state.departmentServiceLevel = undefined;
      expect(TradeSecurity.getSpymasteryRiskMultiplier(state)).toBe(1);
    });

    it("raises road risk as Spymastery is starved, up to the neglect ceiling", () => {
      const state = worldContext.pack.states[1];
      // Danger 255 already pushes the baseline to the 0.01 seen above; drop it so the
      // spymastery term is visible rather than lost to clamping.
      (worldContext.pack.cells.danger as Uint8Array)[0] = 0;
      const healthy = TradeSecurity.getBanditRiskPerDay(1, 1);

      state.departmentServiceLevel = {
        marshalcy: 1,
        chancery: 1,
        stewardship: 1,
        spymastery: 0.5,
        ecclesiastica: 1
      };
      expect(TradeSecurity.getBanditRiskPerDay(1, 1)).toBeCloseTo(healthy * 1.25, 10);

      state.departmentServiceLevel.spymastery = 0;
      expect(TradeSecurity.getSpymasteryRiskMultiplier(state)).toBe(1.5);
      expect(TradeSecurity.getBanditRiskPerDay(1, 1)).toBeCloseTo(healthy * 1.5, 10);
    });

    it("does not modulate risk for the neutral state", () => {
      expect(TradeSecurity.getSpymasteryRiskMultiplier(worldContext.pack.states[0])).toBe(1);
    });
  });
});
