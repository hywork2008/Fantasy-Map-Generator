/**
 * Regenerating production runs one month's production and the states' monthly finances without moving the
 * calendar. Before time starts that is the world's first production; afterwards it counts the month twice, so
 * it is refused and an edit of the goods shows from the next month's settlement
 * (docs/plan/economy/regeneration-balance.md §7.2, decision A).
 */
import { isUnadvancedWorld } from "./worldBirthHerds";

export const PRODUCTION_REGENERATION_AFTER_START =
  "Production can only be regenerated before time starts. Changes show from the next month's settlement";

/** True while production may be regenerated: the world has not been advanced since generation. */
export function canRegenerateProduction(): boolean {
  return isUnadvancedWorld();
}
