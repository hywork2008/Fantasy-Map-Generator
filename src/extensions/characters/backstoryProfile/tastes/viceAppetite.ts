/** How strongly a person is drawn to wine, lust and gambling. */

import type { Character, SocialStratum } from "@/extensions/characters/characterTypes";
import { isPopularVicesStratum } from "../socialStrata";

/** Access to leisure varies with upbringing; gender does not determine private appetites. */
export function popularViceMultipliers(
  _gender: Character["gender"],
  stratum: SocialStratum | undefined
): { wine: number; lust: number; gambling: number } {
  if (isPopularVicesStratum(stratum)) return { wine: 1.0, lust: 0.8, gambling: 0.7 };
  if (stratum === "royal" || stratum === "high_noble") return { wine: 0.9, lust: 0.8, gambling: 1.0 };
  return { wine: 0.9, lust: 0.8, gambling: 0.8 };
}

/** Appetite for variance and excitement. Knowledge and reasoning are not dislike of games. */
export function gamblingPersonalityMult(p: Character["personality"], _skills: Character["skills"]): number {
  let m = 1;
  if (p.boldness <= 20) m *= 0.15;
  else if (p.boldness <= 35) m *= 0.35;
  else if (p.boldness <= 50) m *= 0.65;
  else if (p.boldness >= 75) m *= 1.2;
  if (p.energy <= 20) m *= 0.25;
  else if (p.energy <= 35) m *= 0.45;
  else if (p.energy >= 75) m *= 1.15;
  if (p.confidence <= 25) m *= 0.3;
  else if (p.confidence <= 40) m *= 0.55;
  return Math.min(1.6, Math.max(0.02, m));
}
