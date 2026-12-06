import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearEconomyContext, initEconomyContext, setGoods, setMarkets } from "@/extensions/economy/economyContext";
import { worldContext } from "@/extensions/hostCore";
import type { Burg, ExtensionAPI, PackedGraph } from "@/extensions/hostTypes";
import type { NobleHolding } from "@/extensions/nobility/holdings/types";
import { getHouseholdWealth } from "./burgMarketLedgers";
import { Goods } from "./goods-generator";
import type { Good } from "./goodsGeneratorTypes";
import { spendLordPurses } from "./lordHouseholds";
import type { Market } from "./marketTypes";
import { getLordPurses } from "./rightsOwnership";

const ledger: NobleHolding[] = [];
vi.mock("@/extensions/nobility/nobilityContext", () => ({ getHoldingsLedger: () => ledger }));
vi.mock("@/extensions/nobility/holdings/ledgerRefresh", () => ({ ensureHoldingsLedger: () => undefined }));
// The hay price from stock against the season's feed demand; its inputs (farm purses, herds) are not set here.
vi.mock("./livestockFeed", () => ({ getFodderClearingPrice: () => 0.03 }));

const CLOTH = 1;
const MEAT = 2;
const CANDLES = 3;
const FURS = 4;
const FODDER = 5;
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
    setGoods([
      good(CLOTH, "Fine Wool Cloth", 2),
      good(MEAT, "Meat", 2),
      good(CANDLES, "Candles", 2),
      good(FURS, "Furs", 2),
      good(FODDER, "Fodder", 0.08)
    ]);
    market = {
      i: 1,
      centerBurgId: 2,
      color: "#111",
      goods: {
        [CLOTH]: { stock: 1000, price: 2 },
        [MEAT]: { stock: 1000, price: 2 },
        [CANDLES]: { stock: 1, price: 2 },
        [FURS]: { stock: 1000, price: 2 }
      },
      marketTreasury: { balance: 0 }
    } as unknown as Market;
    setMarkets([market]);
    Goods.sync();
  });

  afterEach(() => {
    ledger.length = 0;
    clearEconomyContext();
  });

  it("spends a quarter of the purse at the seat town, food and services as cash", () => {
    getLordPurses()["holding:7"] = 400;
    const wealthBefore = getHouseholdWealth(2);
    const result = spendLordPurses();
    expect(getLordPurses()["holding:7"]).toBe(300);
    expect(result.spent).toBe(100);
    // Of the 100, only clothing (15) and wax (4, but 1 lot of candles is on sale) buy goods; food,
    // horses (none on sale), plate and fees go to the town's households as cash.
    const bought = (goodId: number, start: number) => start - market.goods[goodId].stock;
    expect(bought(MEAT, 1000)).toBe(0);
    expect(market.goods[CANDLES].stock).toBe(0);
    // Every good costs the same here, so units bought are proportional to money spent.
    const units = bought(CLOTH, 1000) + bought(FURS, 1000) + 1;
    expect(bought(CLOTH, 1000)).toBeGreaterThan(0);
    expect(Math.abs((result.goods * (units - 1)) / units - 15)).toBeLessThan(0.1);
    expect(market.marketTreasury!.balance).toBeCloseTo(result.goods, 2);
    expect(getHouseholdWealth(2) - wealthBefore).toBeCloseTo(result.cash, 2);
    expect(result.goods + result.cash).toBeCloseTo(100, 2);
  });

  it("prices the hay it buys from the stock left, not by pushing per bale", () => {
    market.goods[FODDER] = { stock: 100_000, price: 0.02 };
    getLordPurses()["holding:7"] = 40_000;
    spendLordPurses();
    // The horses' 7% of 10,000 buys about 35,000 bales; pushed 1% of the value a bale, the price
    // would sit at the ceiling (0.24, docs/analytics/normal-weather-20261128.md §6).
    expect(market.goods[FODDER].stock).toBeLessThan(70_000);
    expect(market.goods[FODDER].price).toBe(0.03);
  });
});
