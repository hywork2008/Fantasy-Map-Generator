/**
 * The markets' goods stock moves (docs/plan/economy/advance-time-economy-pipeline.md §4.5, Phase 4).
 *
 * Every write of a market's goods stock (`market.goods[goodId].stock`) goes through a function here, so a change of
 * stock is one call that a ledger can see. `npm run lint:money-writes` fails on a direct `.stock` write or a row put
 * in place with stock in it; simulation/stockMoves.node.test.ts checks over real months that each Good's stock
 * changes by exactly what was posted.
 *
 * The functions keep each call site's arithmetic exactly (the refactor must not change a number), like accounts.ts:
 * - postStock(row, goodId, delta, channel, digits) writes rn(stock + delta, digits), or stock + delta with digits
 *   null. A site that wrote rn(stock - x, d) passes -x: IEEE subtraction is addition of the negation.
 * - setStock(row, goodId, next, channel) writes a value the site computed itself (a clamp, a copy of the granary).
 *
 * They do not replace recordGoodFlow: a site that records a flow keeps that call, which also feeds the annual
 * balance, the livestock lots and the raw goods' demand. With no ledger attached a post is only the arithmetic. A
 * ledger receives each change as `after - before` with the Good and the channel: the measurement ledger
 * (setStockLedger; startStockMoveTotals adds the `measureTickStep` label) and the goods balance interval
 * (addStockLedger), which posts its `accountingGap` from it.
 */
import { rn, setTickStepObserver, type TickStepObserver } from "@/extensions/hostUtils";

/** A market's row of one Good (`market.goods[goodId]`), or a row about to be put there. */
export type StockRow = { stock: number };

/**
 * Where a posted change happened: a market's row of a Good, or a market's granary (the staple food and the staple
 * crops it holds, counted as `granaryStock` reads them; granaryMoves.ts posts them).
 */
export type StockStore = "market" | "granary";

/** Receives every change of a market's goods stock and granary while attached. Must not change the world. */
export interface StockLedger {
  post(goodId: number, channel: string, delta: number, store: StockStore): void;
}

let ledger: StockLedger | null = null;
const listeners = new Set<StockLedger>();
// Every attached ledger, rebuilt on attach and detach; null when none, so a post in normal play is the arithmetic.
let attached: StockLedger | null = null;

function rebuild(): void {
  const all = [...(ledger ? [ledger] : []), ...listeners];
  attached =
    all.length > 1
      ? {
          post(goodId, channel, delta, store) {
            for (const each of all) each.post(goodId, channel, delta, store);
          }
        }
      : (all[0] ?? null);
}

/** Attaches the measurement ledger (or detaches it with null). Listeners added with addStockLedger stay. */
export function setStockLedger(next: StockLedger | null): void {
  ledger = next;
  rebuild();
}

/** Adds a ledger alongside the measurement one (the goods balance interval); returns its removal. */
export function addStockLedger(listener: StockLedger): () => void {
  listeners.add(listener);
  rebuild();
  return () => {
    listeners.delete(listener);
    rebuild();
  };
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
  if (attached) attached.post(goodId, channel, after - before, "market");
  return after;
}

/** Sets a row's stock to a value the caller computed (a missing stock counts as 0). Returns the stock. */
export function setStock(row: StockRow, goodId: number, next: number, channel: string): number {
  const before = row.stock || 0;
  row.stock = next;
  if (attached) attached.post(goodId, channel, next - before, "market");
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
  if (attached) attached.post(goodId, channel, (row.stock || 0) - before, "market");
  return row;
}

/**
 * Reports stock that leaves the markets' rows without a write: a dissolved market's rows, dropped with the market
 * once their stock has been posted to the absorbing one. Nothing is written.
 */
export function reportStockGone(goodId: number, units: number, channel: string): void {
  if (attached && units) attached.post(goodId, channel, -units, "market");
}

/**
 * Reports stock that enters the markets' rows without a posted write: what the economy's initialization made that
 * its generation steps did not post (economyInitialization.ts). Nothing is written.
 */
export function reportStockArrived(goodId: number, units: number, channel: string, store: StockStore): void {
  if (attached && units) attached.post(goodId, channel, units, store);
}

/** True while a ledger listens: a granary move measures its change only then (granaryMoves.ts). */
export function isStockLedgerAttached(): boolean {
  return attached !== null;
}

/** Posts a change of a granary's stock of a Good (granaryMoves.ts measures it). */
export function postGranaryChange(goodId: number, channel: string, delta: number): void {
  if (attached && delta) attached.post(goodId, channel, delta, "granary");
}

/** A ledger's totals: by `measureTickStep` label, then channel, then Good; the markets' rows and the granaries apart. */
export interface StockMoveTotals {
  readonly byStep: Map<string, Map<string, Map<number, number>>>;
  readonly granaryByStep: Map<string, Map<string, Map<number, number>>>;
}

/** Attaches a ledger that adds up every move by step, channel and Good until stop(). */
export function startStockMoveTotals(): {
  readonly totals: StockMoveTotals;
  stop(): void;
} {
  const byStep: StockMoveTotals["byStep"] = new Map();
  const granaryByStep: StockMoveTotals["granaryByStep"] = new Map();
  const steps: string[] = [];
  const observer: TickStepObserver = {
    enter: label => void steps.push(label),
    exit: () => void steps.pop()
  };
  setTickStepObserver(observer);
  setStockLedger({
    post(goodId, channel, delta, store) {
      const step = steps.length ? steps[steps.length - 1] : "-";
      const into = store === "granary" ? granaryByStep : byStep;
      let byChannel = into.get(step);
      if (!byChannel) {
        byChannel = new Map();
        into.set(step, byChannel);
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
    totals: { byStep, granaryByStep },
    stop() {
      setStockLedger(null);
      setTickStepObserver(null);
    }
  };
}
