import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_MARKET_SETTINGS, setMarketSettings } from "../../../simulation/marketSettings";
import type { ExtensionAPI } from "../../hostTypes";
import { clearEconomyContext, initEconomyContext, setBurgMarketLedgers, setMarkets } from "../economyContext";
import type { Market } from "./marketTypes";
import { applyPendingStartMoney, settleStartMoney } from "./startMoney";

function setUpWorld(tickCount: number) {
  const world = {
    pack: {
      states: [{ i: 0 }, { i: 1, treasury: 100, householdPurse: 10, departmentBalances: { publicWorks: 4 } }],
      burgs: [{ i: 0 }, { i: 1, treasury: 50 }]
    }
  };
  initEconomyContext({
    worldContext: world,
    simulationContext: { tickCount, extensions: {} }
  } as unknown as ExtensionAPI);
  const market = {
    i: 1,
    centerBurgId: 1,
    goods: {},
    marketTreasury: { balance: 20, ruralGrainPayable: 7, tradeWorkingCapital: 30, tradeCapitalLocked: 10 },
    foodLedger: { ruralHouseholdWealth: 40 }
  } as unknown as Market;
  setMarkets([market]);
  setBurgMarketLedgers([{ burgId: 1, marketId: 1, merchants: [], householdWealth: 60 }]);
  return { world, market };
}

describe("settleStartMoney", () => {
  afterEach(() => {
    setMarketSettings(DEFAULT_MARKET_SETTINGS);
    clearEconomyContext();
  });

  it("scales every holder's coin once at world birth, leaving debts and committed capital", () => {
    const { world, market } = setUpWorld(0);
    settleStartMoney();
    // The setting may change until the first month takes it.
    setMarketSettings({ startMoneyScale: 2 });
    expect(applyPendingStartMoney()).toBe(true);
    settleStartMoney();
    expect(applyPendingStartMoney()).toBe(false);
    expect(world.pack.states[1]).toMatchObject({
      treasury: 200,
      householdPurse: 20,
      departmentBalances: { publicWorks: 8 }
    });
    expect(world.pack.burgs[1].treasury).toBe(100);
    expect(market.marketTreasury).toMatchObject({ balance: 40, ruralGrainPayable: 7, tradeWorkingCapital: 50 });
    expect(market.foodLedger?.ruralHouseholdWealth).toBe(80);
  });

  it("leaves an advanced world's money as it is", () => {
    setMarketSettings({ startMoneyScale: 3 });
    const { world } = setUpWorld(5);
    settleStartMoney();
    expect(applyPendingStartMoney()).toBe(false);
    expect(world.pack.states[1].treasury).toBe(100);
  });
});
