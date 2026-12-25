/** Groups of birth strata that several steps ask about. */

import type { SocialStratum } from "@/extensions/characters/characterTypes";

export function isNobleStratum(stratum?: SocialStratum): boolean {
  return stratum === "royal" || stratum === "high_noble" || stratum === "minor_noble" || stratum === "gentry";
}

export function isLowBirthStratum(stratum?: SocialStratum): boolean {
  return stratum === "commoner" || stratum === "freedman" || stratum === "slave_born" || stratum === "unknown";
}

/**
 * Street / commoner leisure culture (tavern). Foreigners are *not* included —
 * origin abroad is not a class; use raisedIn=street instead.
 */
export function isPopularVicesStratum(stratum?: SocialStratum): boolean {
  return stratum === "commoner" || stratum === "freedman" || stratum === "slave_born";
}
