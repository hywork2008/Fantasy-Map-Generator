import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { worldContext } from "../../hostCore";
import type { Burg, ExtensionAPI, PackedGraph } from "../../hostTypes";
import type { NobleHolding } from "../../nobility/holdings/types";
import { clearEconomyContext, initEconomyContext, setGoods, setMarkets } from "../economyContext";
import { getHouseholdWealth } from "./burgMarketLedgers";
import { Goods } from "./goods-generator";
import type { Good } from "./goodsGeneratorTypes";
import { spendLordPurses } from "./lordHouseholds";
import type { Market } from "./marketTypes";
import { getLordPurses } from "./rightsOwnership";

const ledger: NobleHolding[] = [];
vi.mock("../../nobility/nobilityContext", () => ({ getHoldingsLedger: () => ledger }));
vi.mock("../../nobility/holdings/ledgerRefresh", () => ({ ensureHoldingsLedger: () => undefined }));

const WINE = 1;
const good = (i: number, name: string, value: number) =>
  ({ i, name, tags: [], value, unit: "lot", icon: name, color: "#000" }) as unknown as Good;

describe("lord households (docs/plan/lords-share.md §2.3)", () => {
  let market: Market;

  beforeEach(() => {
    const burg = { i: 2, cell: 2, x: 0, y: 0, market: 1, population: 5, state: 1, treasury: 0 } as unknown as Burg;
    worldContext.pack = {
      burgs: [undefined, { i: 1, cell: 1, market: 1, state: 1 }, burg],
      states: [{ i: 0 }, { i: 1, capital: 1 }],
      provinces: [],
      characters: []
    } as unknown as PackedGraph;
    initEconomyContext({ worldContext, simulationContext: { extensions: {} } } as unknown as ExtensionAPI);
    ledger.push({ id: 7, stateId: 1, seatBurgId: 2 } as NobleHolding);
    setGoods([good(WINE, "Wine", 2)]);
    market = {
      i: 1,
      centerBurgId: 2,
      color: "#111",
      goods: { [WINE]: { stock: 1000, price: 2 } },
      marketTreasury: { balance: 0, ruralGrainPayable: 0 }
    } as unknown as Market;
    setMarkets([market]);
    Goods.sync();
  });

  afterEach(() => {
    ledger.length = 0;
    clearEconomyContext();
  });

  it("spends a quarter of the purse at the seat town, food at its market and the rest as cash", () => {
    getLordPurses()["holding:7"] = 400;
    const wealthBefore = getHouseholdWealth(2);
    const result = spendLordPurses();
    expect(getLordPurses()["holding:7"]).toBe(300);
    expect(result.spent).toBe(100);
    // Only wine is on sale: the food share buys it; clothing, horses, wax, plate and fees go as cash.
    expect(result.goods).toBeGreaterThan(45);
    expect(result.goods).toBeLessThanOrEqual(51);
    expect(market.marketTreasury!.balance).toBeCloseTo(result.goods, 2);
    expect(getHouseholdWealth(2) - wealthBefore).toBeCloseTo(result.cash, 2);
    expect(result.goods + result.cash).toBeCloseTo(100, 2);
  });
});
