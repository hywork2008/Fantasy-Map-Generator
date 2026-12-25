/** Caravan ids are never used twice. */

import { getCaravans, getNextCaravanId, setNextCaravanId } from "@/extensions/economy/economyContext";

export function ensureNextCaravanId(): number {
  // A finished caravan is removed from the live array. Using only that array
  // as the high-water mark reissues its id, and the Trade Animation highlight
  // (keyed on caravan.i) then draws the new shipment as a continuation —
  // a red straight line from the old position to the new destination.
  let liveMax = -1;
  for (const caravan of getCaravans()) {
    if (caravan.i > liveMax) liveMax = caravan.i;
  }
  const stored = getNextCaravanId();
  const next = Math.max(Number.isFinite(stored) ? stored : 0, liveMax + 1, 0);
  if (next !== stored) setNextCaravanId(next);
  return next;
}
