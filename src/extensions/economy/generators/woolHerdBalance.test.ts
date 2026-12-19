import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_MARKET_SETTINGS, setMarketSettings } from "@/simulation/marketSettings";
import {
  getWoolHerdFactor,
  getWoolOpenMarketIds,
  isClosedWoolMarket,
  nextWoolHerdFactor,
  setWoolPortReach,
  WOOL_HERD_FACTOR_MAX,
  WOOL_HERD_FACTOR_MIN
} from "./woolHerdBalance";

describe("wool herd factor (docs/plan/wool-closed-market.md §2.1)", () => {
  afterEach(() => setMarketSettings(DEFAULT_MARKET_SETTINGS));

  it("raises the flocks after dear wool, lowers them after cheap wool, and holds them between", () => {
    expect(nextWoolHerdFactor(1, 1.3, 0.05)).toBeCloseTo(1.05, 10);
    expect(nextWoolHerdFactor(1, 0.7, 0.05)).toBeCloseTo(0.95, 10);
    expect(nextWoolHerdFactor(1, 1, 0.05)).toBe(1);
    expect(nextWoolHerdFactor(WOOL_HERD_FACTOR_MAX, 2, 0.05)).toBe(WOOL_HERD_FACTOR_MAX);
    expect(nextWoolHerdFactor(WOOL_HERD_FACTOR_MIN, 0.5, 0.05)).toBe(WOOL_HERD_FACTOR_MIN);
  });

  it("lets a closed market's flocks fall to its own lower floor (labor-per-good.md §10.20)", () => {
    expect(nextWoolHerdFactor(WOOL_HERD_FACTOR_MIN, 0.5, 0.05, 0.3)).toBeCloseTo(WOOL_HERD_FACTOR_MIN - 0.05, 10);
    expect(nextWoolHerdFactor(0.32, 0.5, 0.05, 0.3)).toBe(0.3);
    // A factor set below the floor at world birth is not pushed up by cheap wool.
    expect(nextWoolHerdFactor(0.2, 0.5, 0.05, 0.3)).toBe(0.2);
  });

  it("reads 1 for a market without a factor and for fixed flocks", () => {
    expect(getWoolHerdFactor({})).toBe(1);
    expect(getWoolHerdFactor({ woolHerdFactor: 1.2 })).toBe(1.2);
    setMarketSettings({ ...DEFAULT_MARKET_SETTINGS, woolHerdBalance: "fixed" });
    expect(getWoolHerdFactor({ woolHerdFactor: 1.2 })).toBe(1);
  });

  // labor-per-good.md §10.23 の4: a market whose caravans reach a port is no closed market.
  it("opens a market without a port of its own that the trade's routes join to a port", () => {
    setWoolPortReach(ports => new Set([...ports, 24]));
    try {
      const open = getWoolOpenMarketIds(new Set([10]));
      expect(isClosedWoolMarket({ i: 10 }, open)).toBe(false);
      expect(isClosedWoolMarket({ i: 24 }, open)).toBe(false);
      expect(isClosedWoolMarket({ i: 5 }, open)).toBe(true);
      // With no port shipping wool off the map every market is closed.
      expect(getWoolOpenMarketIds(new Set()).size).toBe(0);
    } finally {
      setWoolPortReach(null);
    }
  });
});
