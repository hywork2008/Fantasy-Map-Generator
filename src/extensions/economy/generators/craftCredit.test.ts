import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearEconomyContext, initEconomyContext, setMarkets } from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { Burg, ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import { getMarketSettings, setMarketSettings } from "@/simulation/marketSettings";
import { debitHouseholdWealth, getHouseholdWealth } from "./burgMarketLedgers";
import { getCraftMonthlySpend, recordCraftIncome, recordCraftSpend, settleCraftCredit } from "./craftCredit";

describe("town workshop profit (docs/plan/town-workshop-profit.md)", () => {
  const before = getMarketSettings();

  beforeEach(() => {
    initEconomyContext({ worldContext } as unknown as ExtensionAPI);
    worldContext.pack = {
      burgs: [{ i: 0 } as unknown as Burg, { i: 1, market: 1, population: 1, treasury: 0 } as unknown as Burg],
      cells: { i: [], h: [], pop: [], state: [] }
    } as unknown as PackedGraph;
    setMarkets([]);
    debitHouseholdWealth(1, getHouseholdWealth(1));
  });

  afterEach(() => {
    setMarketSettings(before);
    clearEconomyContext();
  });

  function month(income: number, spend: number): number {
    recordCraftSpend(1, spend);
    recordCraftIncome(1, income);
    const wealth = getHouseholdWealth(1);
    settleCraftCredit();
    return getHouseholdWealth(1) - wealth;
  }

  it("pays the households each month's profit, carrying a loss against later gains", () => {
    const burg = worldContext.pack.burgs[1];
    burg.treasury = 10_000;

    expect(month(160, 100)).toBeCloseTo(60, 2);
    expect(month(50, 100)).toBe(0);
    expect(month(200, 100)).toBeCloseTo(50, 2);
    expect(burg.treasury).toBeCloseTo(10_000 - 110, 2);
  });

  it("pays only what the purse holds beyond two months of craft spending, and nothing at share 0", () => {
    const burg = worldContext.pack.burgs[1];
    // Running monthly spend after one month of 600 is 100, so the purse keeps 200.
    burg.treasury = 230;
    expect(month(1_000, 600)).toBeCloseTo(30, 2);
    burg.treasury = 10_000;
    expect(month(0, 0)).toBeCloseTo(370, 2);

    setMarketSettings({ townWorkshopProfitShare: 0 });
    expect(month(500, 0)).toBe(0);
  });

  it("exposes trailing smoothed monthly workshop spend via getCraftMonthlySpend", () => {
    expect(getCraftMonthlySpend(1)).toBe(0);
    month(0, 600);
    // CRAFT_SPEND_SMOOTHING = 1/6 -> 600 * (1/6) = 100
    expect(getCraftMonthlySpend(1)).toBeCloseTo(100, 2);
  });
});
