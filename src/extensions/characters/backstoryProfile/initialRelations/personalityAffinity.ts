/** Attraction and friction between two personalities. */

import type { Character } from "@/extensions/characters/characterTypes";
import { rand } from "@/extensions/hostUtils";
import { isCourtPowerPlayer } from "../audience/audienceSpheres";
import type { SolidarityPair } from "./solidarityPair";

/** Guile, warmth, coldness, virtue, activity and greed, in this order. */
export function personalityAffinityScore(pair: SolidarityPair): number {
  const { from, to, fp, tp } = pair;
  let score = 0;

  // --- Guile / competence: schemers respect skill, despise the shallow ---
  if (fp.guile >= 70) {
    if (tp.guile >= 70) {
      // Fellow operators: rational ones trust competence; hot-headed ones feud
      if (fp.rationality >= 55 && tp.rationality >= 50) {
        score += rand(8, 22); // cold mutual respect
      } else {
        score -= rand(15, 35); // knife-fight rivals
      }
      // Still competing for the same dark corridors
      if (isCourtPowerPlayer(from) && isCourtPowerPlayer(to)) score -= rand(5, 15);
    } else if (fp.compassion <= 35 && to.skills.intrigue <= 35) {
      // Contempt requires an unkind observer and actual lack of skill.
      score -= rand(18, 40);
    }
  } else if (fp.guile <= 35 && tp.guile >= 70 && tp.honor <= 35) {
    // A direct actor distrusts an indirect counterpart who also disregards obligations.
    score -= rand(12, 28);
  }

  // --- Warm cohort: high sociability + high compassion get along ---
  if (fp.sociability >= 65 && fp.compassion >= 65 && tp.sociability >= 65 && tp.compassion >= 65) {
    score += rand(10, 24);
  } else if (fp.sociability >= 65 && fp.compassion >= 65 && (tp.sociability >= 55 || tp.compassion >= 55)) {
    score += rand(4, 12);
  }

  // --- Cold / repulsive: high vengefulness + greed ---
  // Such people rarely warm to others...
  if (fp.vengefulness >= 70 && fp.greed >= 70) {
    score -= rand(10, 22);
  }
  // ...and are disliked by others — but Intrigue can conceal those traits.
  if (tp.vengefulness >= 70 && tp.greed >= 70) {
    const mask = Math.min(1, Math.max(0, (to.skills.intrigue - 40) / 50)); // 0@40 → 1@90
    const rawPenalty = rand(12, 28);
    score -= Math.round(rawPenalty * (1 - mask * 0.85));
  }

  // --- Virtue cohort: high honor and/or piety on both sides ---
  const fromVirtue = fp.honor >= 65 || fp.piety >= 65;
  const toVirtue = tp.honor >= 65 || tp.piety >= 65;
  if (fromVirtue && toVirtue) {
    score += rand(8, 20);
  }
  // Friction when one side is virtuous and the other is not
  if (fp.honor >= 70 && tp.honor <= 35) score -= rand(12, 28);
  if (fp.piety >= 70 && tp.piety <= 30) score -= rand(8, 20);
  if (fp.honor <= 35 && tp.honor >= 75) score -= rand(8, 20);

  // --- Active cohort: high zeal / boldness / energy flock together ---
  const activeCount = (p: Character["personality"]) =>
    (p.zeal >= 65 ? 1 : 0) + (p.boldness >= 65 ? 1 : 0) + (p.energy >= 65 ? 1 : 0);
  if (activeCount(fp) >= 2 && activeCount(tp) >= 2) {
    score += rand(8, 20);
  }

  // --- Greed competition (distinct from cold+greedy personal coldness) ---
  if (fp.greed >= 70 && tp.greed >= 70) score -= rand(8, 22);
  if (fp.greed >= 75 && tp.greed <= 30 && tp.honor >= 60) score -= rand(5, 15);

  return score;
}

/** Zeal, commitments and compassion that do not go together. */
export function convictionClashScore(pair: SolidarityPair): number {
  const { from, to, fp, tp } = pair;
  let score = 0;

  // --- Zeal mismatch when faith-committed ---
  if (fp.zeal >= 75 && tp.zeal <= 30 && from.backstory?.commitment.primary.kind === "faith") {
    score -= rand(8, 20);
  }

  // --- Commitment clash (house-first vs state-first, etc.) ---
  const fk = from.backstory?.commitment.primary.kind;
  const tk = to.backstory?.commitment.primary.kind;
  if (fk && tk && fk !== tk) {
    if ((fk === "house" || fk === "wealth" || fk === "self") && (tk === "state" || tk === "people" || tk === "liege")) {
      score -= rand(6, 16);
    }
    if (fk === "faith" && (tk === "wealth" || tk === "hedonism")) score -= rand(8, 18);
  }

  // --- Compassion mismatch (when not already covered by warm cohort) ---
  if (fp.compassion >= 75 && tp.compassion <= 25) score -= rand(8, 20);
  if (fp.compassion <= 25 && tp.compassion >= 75) score -= rand(5, 12);

  return score;
}
