// @vitest-environment node
/**
 * Every write of a market's goods stock goes through the stock moves (docs/plan/economy/advance-time-economy-pipeline.md
 * Phase 4, §4.5): over real months, each Good's stock in the markets' rows changes by exactly what the stock ledger
 * received for it, and the goods balance interval finds no stock change that a stock move did not post
 * (`accountingGap`). A write that bypasses stockMoves.ts shows as a difference here.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { getGoods, getMarkets } from "../extensions/economy/economyContext";
import {
  beginGoodsBalanceInterval,
  clearGoodsBalanceLedger,
  closeGoodsBalanceInterval
} from "../extensions/economy/generators/goodsBalanceLedger";
import { startStockMoveTotals } from "../extensions/economy/generators/stockMoves";
import { advanceWorld, createNodeSimulationHost, loadWorld } from "./adapters/node";

/** Each Good's stock summed over the markets' rows (the staples' rows are their granary copies). */
function rowStocks(): Map<number, number> {
  const stocks = new Map<number, number>();
  for (const market of getMarkets())
    for (const [goodId, row] of Object.entries(market?.goods ?? {}))
      stocks.set(Number(goodId), (stocks.get(Number(goodId)) ?? 0) + (row?.stock ?? 0));
  return stocks;
}

const point = () => ({ year: 0, month: 0, day: 0, tickCount: 0 });

it("changes each Good's market stock by exactly what the stock ledger received", async () => {
  const bytes = readFileSync(resolve(__dirname, "../../tests/fixtures/sim-golden.fmg"));
  const host = createNodeSimulationHost();
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  const before = rowStocks();
  const moves = startStockMoveTotals();
  beginGoodsBalanceInterval(point());
  try {
    // Two months: two monthly settlements, production cycles, trade, and the goods' turnover in between.
    await advanceWorld(host, { months: 2 });
  } finally {
    moves.stop();
  }
  const { intervals } = closeGoodsBalanceInterval(point());
  clearGoodsBalanceLedger();
  const after = rowStocks();

  const posted = new Map<number, number>();
  for (const channels of moves.totals.byStep.values())
    for (const goods of channels.values())
      for (const [goodId, delta] of goods) posted.set(goodId, (posted.get(goodId) ?? 0) + delta);
  const ids = new Set([...before.keys(), ...after.keys(), ...posted.keys()]);
  // A sum of many rows carries float error from their order; 1e-6 of the stock moved is far below any real write.
  const unposted = [...ids]
    .map(goodId => {
      const change = (after.get(goodId) ?? 0) - (before.get(goodId) ?? 0);
      const gap = change - (posted.get(goodId) ?? 0);
      const scale = Math.max(1, Math.abs(after.get(goodId) ?? 0), Math.abs(before.get(goodId) ?? 0));
      return { goodId, gap: Math.abs(gap) > 1e-6 * scale ? gap : 0 };
    })
    .filter(entry => entry.gap !== 0);
  expect([...posted.values()].some(delta => Math.abs(delta) > 1)).toBe(true);
  expect(unposted).toEqual([]);

  // The balance interval: every Good other than the staples, which it counts from the granaries, has no stock
  // change that a stock move did not post.
  const granaryGoods = new Set(
    getGoods()
      .filter(good => good.tags?.includes("stapleFood") || good.tags?.includes("stapleCrop"))
      .map(good => good.i)
  );
  const gaps = intervals
    .filter(interval => !granaryGoods.has(interval.goodId))
    .filter(interval => {
      const scale = Math.max(1, Math.abs(interval.openingStock), Math.abs(interval.closingStock));
      return Math.abs(interval.accountingGap) > 1e-6 * scale;
    })
    .map(interval => ({ good: interval.goodName, gap: interval.accountingGap }));
  expect(gaps).toEqual([]);
  host.dispose();
}, 300_000);
