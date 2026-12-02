// @vitest-environment node
/**
 * Every write of a market's goods stock goes through the stock moves (docs/plan/economy/advance-time-economy-pipeline.md
 * Phase 4, §4.5): over real months, each Good's stock in the markets' rows changes by exactly what the stock ledger
 * received for the rows, each staple's stock in the granaries (`granaryStock`) by exactly what it received for the
 * granaries (granaryMoves.ts), and the goods balance interval finds no stock change that a move did not post
 * (`accountingGap`), the staples included. A write that bypasses stockMoves.ts or granaryMoves.ts shows here.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { getGoods, getMarkets } from "../extensions/economy/economyContext";
import { granaryStock } from "../extensions/economy/generators/goodsAnnualBalance";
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

/** Each staple's stock summed over the markets' granaries. */
function granaryStocks(): Map<number, number> {
  const stocks = new Map<number, number>();
  for (const market of getMarkets())
    for (const [goodId, units] of Object.entries(granaryStock(market?.foodLedger)))
      stocks.set(Number(goodId), (stocks.get(Number(goodId)) ?? 0) + units);
  return stocks;
}

/** The goods whose change differs from what was posted for them, by more than float error. */
function unposted(
  before: Map<number, number>,
  after: Map<number, number>,
  byStep: Map<string, Map<string, Map<number, number>>>
): { goodId: number; gap: number }[] {
  const posted = new Map<number, number>();
  for (const channels of byStep.values())
    for (const goods of channels.values())
      for (const [goodId, delta] of goods) posted.set(goodId, (posted.get(goodId) ?? 0) + delta);
  const ids = new Set([...before.keys(), ...after.keys(), ...posted.keys()]);
  // A sum of many rows carries float error from their order; 1e-6 of the stock is far below any real write.
  return [...ids]
    .map(goodId => {
      const gap = (after.get(goodId) ?? 0) - (before.get(goodId) ?? 0) - (posted.get(goodId) ?? 0);
      const scale = Math.max(1, Math.abs(after.get(goodId) ?? 0), Math.abs(before.get(goodId) ?? 0));
      return { goodId, gap: Math.abs(gap) > 1e-6 * scale ? gap : 0 };
    })
    .filter(entry => entry.gap !== 0);
}

const point = () => ({ year: 0, month: 0, day: 0, tickCount: 0 });

it("changes each Good's market stock by exactly what the stock ledger received", async () => {
  const bytes = readFileSync(resolve(__dirname, "../../tests/fixtures/sim-golden.fmg"));
  const host = createNodeSimulationHost();
  await loadWorld(host, new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  const before = rowStocks();
  const granaryBefore = granaryStocks();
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
  const granaryAfter = granaryStocks();

  const moved = (byStep: Map<string, Map<string, Map<number, number>>>) =>
    [...byStep.values()].some(channels =>
      [...channels.values()].some(goods => [...goods.values()].some(delta => Math.abs(delta) > 1))
    );
  expect(moved(moves.totals.byStep)).toBe(true);
  expect(moved(moves.totals.granaryByStep)).toBe(true);
  expect(unposted(before, after, moves.totals.byStep)).toEqual([]);
  expect(unposted(granaryBefore, granaryAfter, moves.totals.granaryByStep)).toEqual([]);

  // The balance interval, staples included (counted from the granaries): no stock change a move did not post.
  const staples = getGoods().filter(good => good.tags?.includes("stapleFood") || good.tags?.includes("stapleCrop"));
  expect(intervals.some(interval => staples.some(good => good.i === interval.goodId))).toBe(true);
  const gaps = intervals
    .filter(interval => {
      const scale = Math.max(1, Math.abs(interval.openingStock), Math.abs(interval.closingStock));
      return Math.abs(interval.accountingGap) > 1e-6 * scale;
    })
    .map(interval => ({ good: interval.goodName, gap: interval.accountingGap }));
  expect(gaps).toEqual([]);
  host.dispose();
}, 300_000);
