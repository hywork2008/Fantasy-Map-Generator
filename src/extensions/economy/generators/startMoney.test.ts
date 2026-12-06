import { afterEach, describe, expect, it } from "vitest";
import {
  clearEconomyContext,
  initEconomyContext,
  setBurgMarketLedgers,
  setMarkets
} from "@/extensions/economy/economyContext";
import type { ExtensionAPI } from "@/extensions/hostTypes";
import type { Market } from "./marketTypes";
import { settleStartMoney } from "./startMoney";

function setUpWorld(startMoneyScale?: number) {
  const world = {
    options: { startMoneyScale },
    pack: {
      states: [{ i: 0 }, { i: 1, treasury: 100, householdPurse: 10, departmentBalances: { publicWorks: 4 } }],
      burgs: [{ i: 0 }, { i: 1, treasury: 50 }]
    }
  };
  initEconomyContext({
    worldContext: world,
    simulationContext: { tickCount: 0, extensions: {} }
  } as unknown as ExtensionAPI);
  const market = {
    i: 1,
    centerBurgId: 1,
    goods: {},
    marketTreasury: { balance: 20, claims: { ruralGrain: 7 }, tradeWorkingCapital: 30, tradeCapitalLocked: 10 },
    foodLedger: { ruralHouseholdWealth: 40 }
  } as unknown as Market;
  setMarkets([market]);
  setBurgMarketLedgers([{ burgId: 1, marketId: 1, merchants: [], householdWealth: 60 }]);
  return { world, market };
}

describe("settleStartMoney", () => {
  afterEach(() => clearEconomyContext());

  it("scales every holder's coin by the world's option, leaving debts and committed capital", () => {
    const { world, market } = setUpWorld(2);
    settleStartMoney();
    expect(world.pack.states[1]).toMatchObject({
      treasury: 200,
      householdPurse: 20,
      departmentBalances: { publicWorks: 8 }
    });
    expect(world.pack.burgs[1].treasury).toBe(100);
    expect(market.marketTreasury).toMatchObject({ balance: 40, claims: { ruralGrain: 7 }, tradeWorkingCapital: 50 });
    expect(market.foodLedger?.ruralHouseholdWealth).toBe(80);
  });

  it("leaves the money of a map without the option as it is", () => {
    const { world } = setUpWorld();
    settleStartMoney();
    expect(world.pack.states[1].treasury).toBe(100);
  });
});
