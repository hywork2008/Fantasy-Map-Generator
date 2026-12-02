/**
 * The markets' goods stock moves (docs/plan/economy/advance-time-economy-pipeline.md §4.5, Phase 4).
 *
 * Every write of a market's goods stock (`market.goods[goodId].stock`) goes through a function here, so a change of
 * stock is one call that a ledger can see. The migration runs a few files at a time; `npm run lint:money-writes`
 * lists the files that still write `.stock` directly and must only shrink.
 *
 * The functions keep each call site's arithmetic exactly (the refactor must not change a number), like accounts.ts:
 * - postStock(row, goodId, delta, channel, digits) writes rn(stock + delta, digits), or stock + delta with digits
 *   null. A site that wrote rn(stock - x, d) passes -x: IEEE subtraction is addition of the negation.
 * - setStock(row, goodId, next, channel) writes a value the site computed itself (a clamp, a copy of the granary).
 *
 * They do not replace recordGoodFlow: a site that records a flow keeps that call, which also feeds the annual
 * balance, the livestock lots and the raw goods' demand. With no ledger attached (normal play) a post is only the
 * arithmetic. A ledger (measurement, tests) receives each change as `after - before` with the Good, the channel, and
 * the `measureTickStep` label it ran under.
 */
import { rn, setTickStepObserver, type TickStepObserver } from "../../hostUtils";

/** A market's row of one Good (`market.goods[goodId]`), or a row about to be put there. */
export type StockRow = { stock: number };

/** Receives every change of a market's goods stock while attached. Must not change the world. */
export interface StockLedger {
  post(goodId: number, channel: string, delta: number): void;
}

let ledger: StockLedger | null = null;

/** Attaches a ledger (or detaches with null). */
export function setStockLedger(next: StockLedger | null): void {
  ledger = next;
}

/** Adds `delta` (negative takes out) to a row's stock: rn(stock + delta, digits), unrounded when digits is null. */
export function postStock(
  row: StockRow,
  goodId: number,
  delta: number,
  channel: string,
  digits: number | null
): number {
  const before = row.stock;
  const after = digits === null ? before + delta : rn(before + delta, digits);
  row.stock = after;
  if (ledger) ledger.post(goodId, channel, after - before);
  return after;
}

/** Sets a row's stock to a value the caller computed (a missing stock counts as 0). Returns the stock. */
export function setStock(row: StockRow, goodId: number, next: number, channel: string): number {
  const before = row.stock || 0;
  row.stock = next;
  if (ledger) ledger.post(goodId, channel, next - before);
  return next;
}

/**
 * Puts `row` in place of a market's row of a Good (dropping the old row and its fields, as a site that writes
 * `goods[id] = { stock, price }` does) and posts the new stock less the old. Returns the row.
 */
export function replaceStockRow<R extends StockRow>(
  goods: Record<number, R>,
  goodId: number,
  row: R,
  channel: string
): R {
  const before = goods[goodId]?.stock || 0;
  goods[goodId] = row;
  if (ledger) ledger.post(goodId, channel, (row.stock || 0) - before);
  return row;
}

/**
 * Reports stock that leaves the markets' rows without a write: a dissolved market's rows, dropped with the market
 * once their stock has been posted to the absorbing one. Nothing is written.
 */
export function reportStockGone(goodId: number, units: number, channel: string): void {
  if (ledger && units) ledger.post(goodId, channel, -units);
}

/** A ledger's totals: by `measureTickStep` label, then channel, then Good. */
export interface StockMoveTotals {
  readonly byStep: Map<string, Map<string, Map<number, number>>>;
}

/** Attaches a ledger that adds up every move by step, channel and Good until stop(). */
export function startStockMoveTotals(): {
  readonly totals: StockMoveTotals;
  stop(): void;
} {
  const byStep: StockMoveTotals["byStep"] = new Map();
  const steps: string[] = [];
  const observer: TickStepObserver = {
    enter: label => void steps.push(label),
    exit: () => void steps.pop()
  };
  setTickStepObserver(observer);
  setStockLedger({
    post(goodId, channel, delta) {
      const step = steps.length ? steps[steps.length - 1] : "-";
      let byChannel = byStep.get(step);
      if (!byChannel) {
        byChannel = new Map();
        byStep.set(step, byChannel);
      }
      let byGood = byChannel.get(channel);
      if (!byGood) {
        byGood = new Map();
        byChannel.set(channel, byGood);
      }
      byGood.set(goodId, (byGood.get(goodId) ?? 0) + delta);
    }
  });
  return {
    totals: { byStep },
    stop() {
      setStockLedger(null);
      setTickStepObserver(null);
    }
  };
}
