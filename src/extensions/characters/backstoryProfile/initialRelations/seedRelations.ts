/** Write the first relations between people of the same state. */

import type { Character } from "@/extensions/characters/characterTypes";
import { isCk3Character } from "@/extensions/characters/characterTypes";
import { P } from "@/extensions/hostUtils";
import { isCourtMartialOfficer, isCourtPowerPlayer, isFieldCommander } from "../audience/audienceSpheres";
import { isCapitalAudienceMerchant } from "../audience/capitalMerchants";
import { canHaveDirectSolidarity } from "../audience/directSolidarity";
import { clampRelation, setFavor, setSolidarity } from "../relationScores";
import { computeInitialSolidarity } from "./initialSolidarity";
import { computeRomanticFavor } from "./romanticFavor";

/** Absolute score at or above this always warrants recording a solidarity edge. */
const STRONG_SOLIDARITY_THRESHOLD = 10;

/**
 * Whether a computed solidarity score should be persisted for the pair.
 * Field commanders are never court-power auto-edges — they need a strong score,
 * a Marshal chain-of-command link, or shared birthplace (when contact is allowed).
 */
export function shouldRecordSolidarity(score: number, a: Character, b: Character): boolean {
  if (!canHaveDirectSolidarity(a, b)) return false;

  if (Math.abs(score) >= STRONG_SOLIDARITY_THRESHOLD) return true;
  if (isCourtPowerPlayer(a) && isCourtPowerPlayer(b)) return true;
  // Marshal (etc.) ↔ field command is an institutional reporting line.
  if ((isFieldCommander(a) && isCourtMartialOfficer(b)) || (isFieldCommander(b) && isCourtMartialOfficer(a))) {
    return true;
  }
  // Capital market head audience with commerce-portfolio officials or the crown.
  if (isCapitalAudienceMerchant(a, b) || isCapitalAudienceMerchant(b, a)) {
    return true;
  }
  // Titled peers still auto-record, but field commanders are sparse (strong score only).
  if (a.titles.length > 0 && b.titles.length > 0 && !isFieldCommander(a) && !isFieldCommander(b)) {
    return true;
  }
  const ao = a.backstory?.origin;
  const bo = b.backstory?.origin;
  if (ao?.birthBurgId && ao.birthBurgId === bo?.birthBurgId) return true;
  return false;
}

/**
 * `setSolidarity` treats 0 as "delete edge" (sparse map). When contact is real but the
 * roll lands on neutral, keep a ±1 stub so the relationship remains visible.
 */
function materializeRecordedSolidarity(score: number): number {
  const clamped = clampRelation(score);
  if (clamped !== 0) return clamped;
  return P(0.5) ? 1 : -1;
}

function trySeedSolidarityPair(a: Character, b: Character): void {
  if (!canHaveDirectSolidarity(a, b)) return;
  const ab = computeInitialSolidarity(a, b);
  const ba = computeInitialSolidarity(b, a);
  if (shouldRecordSolidarity(ab, a, b) || shouldRecordSolidarity(ba, b, a)) {
    setSolidarity(a, b.i, materializeRecordedSolidarity(ab));
    setSolidarity(b, a.i, materializeRecordedSolidarity(ba));
  }
}

function trySeedRomanticFavorPair(a: Character, b: Character): void {
  const fab = computeRomanticFavor(a, b);
  if (fab !== null) setFavor(a, b.i, fab);
  const fba = computeRomanticFavor(b, a);
  if (fba !== null) setFavor(b, a.i, fba);
}

/** Seed solidarity (and sparse romantic favor) for same-state pairs. */
export function seedCharacterRelations(characters: Character[]): void {
  characters = characters.filter(isCk3Character);
  const living = characters.filter(c => !c.dead);
  const byState = new Map<number, Character[]>();
  for (const c of living) {
    const list = byState.get(c.state) ?? [];
    list.push(c);
    byState.set(c.state, list);
  }

  for (const group of byState.values()) {
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const a = group[i]!;
        const b = group[j]!;
        trySeedSolidarityPair(a, b);
        trySeedRomanticFavorPair(a, b);
      }
    }
  }
}

/** @deprecated Use seedCharacterRelations */
export const seedCharacterFavor = seedCharacterRelations;

/** When a single character is added later, seed relations against same-state peers. */
export function seedRelationsWithPeers(character: Character, allCharacters: Character[]): void {
  if (!isCk3Character(character)) return;
  allCharacters = allCharacters.filter(isCk3Character);
  if (character.dead) return;
  for (const other of allCharacters) {
    if (other.dead || other.i === character.i || other.state !== character.state) continue;
    trySeedSolidarityPair(character, other);
    trySeedRomanticFavorPair(character, other);
  }
}

/** @deprecated Use seedRelationsWithPeers */
export const seedFavorWithPeers = seedRelationsWithPeers;
