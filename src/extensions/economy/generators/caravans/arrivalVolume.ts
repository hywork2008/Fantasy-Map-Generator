/** The memory of recent arrivals that a market's handlers live on. */

import type { Market } from "../marketTypes";

/** Halves a market's tracked `caravanArrivalVolume` roughly every two months of no new arrivals. */
const CARAVAN_VOLUME_HALF_LIFE_DAYS = 60;
const CARAVAN_VOLUME_DECAY_RATE = Math.LN2 / CARAVAN_VOLUME_HALF_LIFE_DAYS;

export function decayCaravanArrivalVolume(markets: readonly Market[], deltaDays: number): void {
  if (deltaDays <= 0) return;
  const decay = Math.exp(-CARAVAN_VOLUME_DECAY_RATE * deltaDays);
  for (const market of markets) {
    if (!market.caravanArrivalVolume) continue;
    const decayed = market.caravanArrivalVolume * decay;
    market.caravanArrivalVolume = decayed < 0.01 ? 0 : decayed;
  }
}
