import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearEconomyContext, initEconomyContext } from "@/extensions/economy/economyContext";
import { simulationContext, worldContext } from "@/extensions/hostCore";
import type { ExtensionAPI } from "@/extensions/hostTypes";
import {
  getPortHullWaitHistory,
  notePortHullWaitClock,
  PORT_HULL_WAIT_MONTHS,
  recordPortHullWait
} from "./portHullWaits";

describe("port hull waits (shipbuilding-viability.md §9.2)", () => {
  beforeEach(() => {
    simulationContext.extensions = {};
    simulationContext.currentYear = 1000;
    simulationContext.currentMonth = 4;
    initEconomyContext({ worldContext, simulationContext } as unknown as ExtensionAPI);
  });

  afterEach(() => {
    clearEconomyContext();
    simulationContext.extensions = {};
  });

  it("keeps trade and town cargo apart by month in the saved slice, with quiet months as zeros", () => {
    recordPortHullWait("trade", 5, 10, 0.2);
    recordPortHullWait("town", 5, 4, 0.1, true);
    recordPortHullWait("town", 5, 6, 0.3, false);
    // The open month is not history yet.
    expect(getPortHullWaitHistory(5)).toEqual([]);

    simulationContext.currentMonth = 7;
    const history = getPortHullWaitHistory(5);
    expect(history.map(row => row.monthKey % 12)).toEqual([3, 4, 5]);
    expect(history[0]).toMatchObject({
      tradeSlots: 10,
      tradeSeaFreight: 0.2,
      townSlots: 10,
      townFirstSlots: 4,
      townFirstSeaFreight: 0.1
    });
    expect(history[0].townSeaFreight).toBeCloseTo(0.4, 10);
    expect(history[1].tradeSlots + history[2].townSlots).toBe(0);
    // Kept with the map: the record lives in the economy slice.
    const slice = simulationContext.extensions?.economy as Record<string, object> | undefined;
    expect(Object.keys(slice?.portHullWaits ?? {})).toEqual(["5"]);
  });

  it("keeps no more than a year behind the open month", () => {
    for (let step = 0; step < 20; step++) {
      simulationContext.currentYear = 1000 + Math.floor((3 + step) / 12);
      simulationContext.currentMonth = ((3 + step) % 12) + 1;
      recordPortHullWait("trade", 5, 1, 0.01);
    }
    simulationContext.currentMonth += 1;
    const history = getPortHullWaitHistory(5);
    expect(history).toHaveLength(PORT_HULL_WAIT_MONTHS - 1);
    expect(history.every(row => row.tradeSlots === 1)).toBe(true);
  });

  it("counts a town that became a port later from the month it was found (§10.5)", () => {
    const pack = worldContext.pack as unknown as { burgs: unknown[] };
    const saved = pack.burgs;
    pack.burgs = [{ i: 0 }, { i: 5, port: 1 }, { i: 6, port: 0 }];
    try {
      notePortHullWaitClock();
      simulationContext.currentMonth = 6;
      (pack.burgs[2] as { port: number }).port = 2;
      notePortHullWaitClock();
      // The new port has no past of its own yet: the no-record statistic stands in.
      expect(getPortHullWaitHistory(6)).toEqual([]);
      expect(getPortHullWaitHistory(5)).toHaveLength(2);
      simulationContext.currentMonth = 8;
      expect(getPortHullWaitHistory(6).map(row => row.monthKey % 12)).toEqual([5, 6]);
      expect(getPortHullWaitHistory(5)).toHaveLength(4);
    } finally {
      pack.burgs = saved;
    }
  });
});
