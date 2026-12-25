/** One tick for the caravans that are loading. */

import type { Caravan } from "../marketTypes";
import { tryDepartLoadingCaravan } from "./departure";
import { loadingOrder } from "./loadingOrder";
import { refreshLoadingPolicy } from "./loadingPolicy";
import { discardFreshPayload, payloadUsedSlots } from "./payload";
import { isLaidUp } from "./transportChecks";

/** Caravans called off or emptied by spoilage are added to `lost`. */
export function departLoadingCaravans(caravans: readonly Caravan[], deltaDays: number, lost: Caravan[]): void {
  // Advance accumulation clocks and attempt scheduled / full-enough departures. Sea cargo goes
  // last and dearest first: a ship's master loaded the precious goods before the bulk, and the
  // bulk waited for the next ship (port-freight-queue-and-warehouses.md §4.3).
  for (const caravan of loadingOrder(caravans)) {
    if (caravan.state !== "loading" || !caravan.loading) continue;
    const cargoSpoiled = discardFreshPayload(caravan);
    if (cargoSpoiled && !caravan.payload.length) {
      caravan.state = "lost";
      lost.push(caravan);
      continue;
    }
    if (caravan.transportAllocations) {
      for (const allocation of caravan.transportAllocations) allocation.usedSlots = payloadUsedSlots(caravan);
    }
    refreshLoadingPolicy(caravan);
    // A port laid up for winter or iced in holds its sea cargo, and the wait does not count
    // against it: the house stored its goods for the first sailing (§10.27).
    if (isLaidUp(caravan)) {
      caravan.departReason = "waiting";
      continue;
    }
    caravan.loading.waitedDays += deltaDays;
    const outcome = tryDepartLoadingCaravan(caravan);
    if (outcome === "cancelled") lost.push(caravan);
  }
}
