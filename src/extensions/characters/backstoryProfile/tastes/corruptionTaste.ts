/** The taste for bribes. */

import type { Character, CharacterCommitment, CharacterRoleClass } from "@/extensions/characters/characterTypes";
import { P, rand } from "@/extensions/hostUtils";
import type { TasteDraft } from "./tasteDraft";

/** Court / office holders who can skim or take bribes as a lifestyle. */
function isPowerHolder(roleClass: CharacterRoleClass): boolean {
  return (
    roleClass === "ruler" ||
    roleClass === "province_lord" ||
    roleClass === "central_officer" ||
    roleClass === "merchant" ||
    roleClass === "commander"
  );
}

/**
 * Appetite for receiving / taking under-the-table money — not the same as liking gold.
 * Power + greed + soft honor + guile opens the palm.
 */
function corruptionLikeChance(
  character: Character,
  roleClass: CharacterRoleClass,
  commitment: CharacterCommitment | undefined,
  worldlyCleric: boolean
): number {
  const p = character.personality;
  if (p.honor >= 75 && p.greed < 80) return 0;
  if (p.greed < 55) return 0;

  const power = isPowerHolder(roleClass) || worldlyCleric;
  if (!power) {
    // Street-level crooks can still like bribes a little
    if (p.greed >= 80 && p.honor <= 35 && p.guile >= 55) return 0.2;
    return 0;
  }

  let chance =
    ((p.greed - 50) / 100) * 0.5 +
    Math.max(0, (55 - p.honor) / 100) * 0.55 +
    (p.guile >= 65 ? 0.18 : p.guile >= 50 ? 0.08 : 0);

  const primary = commitment?.primary.kind;
  if (primary === "wealth" || primary === "self" || primary === "office" || primary === "hedonism") {
    chance += 0.18;
  }
  if (roleClass === "ruler" || roleClass === "province_lord") chance += 0.12;
  if (roleClass === "central_officer") chance += 0.1;
  if (roleClass === "merchant" && p.guile >= 55) chance += 0.08;
  if (worldlyCleric) chance += 0.15;

  return Math.min(0.78, Math.max(0, chance));
}

/** Corruption / open palm. */
export function addCorruptionTaste(draft: TasteDraft): void {
  const { personality: p, character, roleClass, commitment, likes, dislikes, worldlyCleric, like, dislike } = draft;

  const hasCorr = likes.some(t => t.id === "corruption") || dislikes.some(t => t.id === "corruption");
  if (!hasCorr) {
    const corrChance = corruptionLikeChance(character, roleClass, commitment, worldlyCleric);
    if (corrChance > 0 && P(corrChance)) {
      like("corruption", rand(50, 95));
    } else if (p.honor >= 70 && P(0.35 + (p.honor - 70) / 120)) {
      dislike("corruption", rand(50, 90));
    }
  }
}
