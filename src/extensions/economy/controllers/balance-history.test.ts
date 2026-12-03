import { afterEach, beforeEach, expect, it } from "vitest";
import { worldContext } from "../../hostCore";
import type { ExtensionAPI, PackedGraph } from "../../hostTypes";
import { clearEconomyContext, getMarkets, initEconomyContext, setGoods, setMarkets } from "../economyContext";
import type { Good } from "../generators/goods-generator";
import {
  beginGoodsBalanceInterval,
  clearGoodsBalanceLedger,
  closeGoodsBalanceInterval
} from "../generators/goodsBalanceLedger";
import type { Market } from "../generators/marketTypes";
import { postStock } from "../generators/stockMoves";
import { useBalanceHistoryState } from "../store/balanceHistoryState";
import { clearBalanceHistory } from "./balance-history";

const point = (day: number) => ({ year: 1, month: 1, day, tickCount: day });

beforeEach(() => {
  worldContext.pack = { burgs: [], cells: { i: [] }, states: [] } as unknown as PackedGraph;
  initEconomyContext({ worldContext } as unknown as ExtensionAPI);
  setGoods([{ i: 1, name: "Cloth", tags: [], unit: "", value: 1, icon: "", color: "" } as unknown as Good]);
  setMarkets([{ i: 1, goods: { 1: { stock: 10, price: 1 } } } as unknown as Market]);
});

afterEach(() => {
  clearGoodsBalanceLedger();
  clearEconomyContext();
});

it("goes on recording the goods interval from the moment the history is cleared", () => {
  beginGoodsBalanceInterval(point(1));
  postStock(getMarkets()[0].goods[1], 1, 5, "test.before");
  clearBalanceHistory();
  expect(useBalanceHistoryState.getState().intervals).toEqual([]);

  postStock(getMarkets()[0].goods[1], 1, 2, "test.after");
  const { intervals } = closeGoodsBalanceInterval(point(20));
  expect(intervals).toHaveLength(1);
  expect(intervals[0]).toMatchObject({ openingStock: 15, postedChange: 2, closingStock: 17, accountingGap: 0 });
});
