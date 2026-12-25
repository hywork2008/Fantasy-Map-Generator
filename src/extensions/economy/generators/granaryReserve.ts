/**
 * What a town's public granary adds to its food reserve.
 */

import type { Burg } from "@/extensions/hostTypes";

/** Extra `BURG_TARGET_RESERVE_DAYS` a fully built-out public granary buys (as a multiplier). */
export const GRANARY_MAX_RESERVE_BONUS = 1;

/** Reserve-days multiplier this burg's public granary earns (1 = no granary). */
export function getGranaryReserveMultiplier(burg: Pick<Burg, "publicWorks">): number {
  const granary = burg.publicWorks?.granary ?? 0;
  if (!(granary > 0)) return 1;
  return 1 + GRANARY_MAX_RESERVE_BONUS * Math.min(1, granary);
}
