/**
 * The granaries' stock moves (docs/plan/economy/advance-time-economy-pipeline.md Phase 4, 5th batch).
 *
 * A market's staple food is held in its granary (`FoodLedger`): age buckets and overflow, per named crop where the
 * ledger keeps crop lots. The stock balance counts it as `granaryStock` reads it (the annual balance's definition:
 * each crop of a crop-lot ledger, the staple food of an aggregate-only one, a negative bucket as 0). Every function
 * that writes a granary runs its writes inside `trackGranary`, which, while a stock ledger listens, posts what the
 * function changed in each Good of that reading. Measuring the reading itself keeps the ledger to the balance's
 * definition through the aggregate buckets that mirror the crop lots, the crop that first opens a lot, and the age
 * shifts that move stock inside the granary. With no ledger attached it only runs the function.
 *
 * A function called inside another's tracking of the same granary is not measured again: the outermost call (and
 * its channel) posts the whole change.
 */
import { granaryStock } from "./goodsAnnualBalance";
import type { FoodLedger } from "./marketTypes";
import { isStockLedgerAttached, postGranaryChange } from "./stockMoves";

const tracking = new Set<FoodLedger>();

function postDifference(before: Record<number, number>, after: Record<number, number>, channel: string): void {
  const ids = new Set([...Object.keys(before), ...Object.keys(after)].map(Number));
  for (const goodId of ids) postGranaryChange(goodId, channel, (after[goodId] ?? 0) - (before[goodId] ?? 0));
}

/** Runs `change`, which writes the given granaries, and posts what it changed in each (only while a ledger listens). */
export function trackGranary<T>(
  ledgers: FoodLedger | readonly (FoodLedger | undefined)[],
  channel: string,
  change: () => T
): T {
  if (!isStockLedgerAttached()) return change();
  const list = (Array.isArray(ledgers) ? ledgers : [ledgers]).filter(
    (ledger): ledger is FoodLedger => !!ledger && !tracking.has(ledger)
  );
  if (!list.length) return change();
  const before = list.map(ledger => granaryStock(ledger));
  for (const ledger of list) tracking.add(ledger);
  try {
    return change();
  } finally {
    list.forEach((ledger, index) => {
      tracking.delete(ledger);
      postDifference(before[index], granaryStock(ledger), channel);
    });
  }
}

/**
 * Reports a granary that leaves the markets without a write (a dissolved market's, once its lots went to the
 * absorbing market) or one put in place whole (`arrived`): posts all it holds, out or in. Nothing is written.
 */
export function reportGranary(ledger: FoodLedger | undefined, channel: string, direction: "gone" | "arrived"): void {
  if (!ledger || !isStockLedgerAttached()) return;
  const held = granaryStock(ledger);
  if (direction === "gone") postDifference(held, {}, channel);
  else postDifference({}, held, channel);
}
