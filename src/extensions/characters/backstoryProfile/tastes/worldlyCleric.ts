/** Whether a cleric lives for the world rather than the faith. */

import type { Character, CharacterRoleClass } from "@/extensions/characters/characterTypes";
import { expectsClericalCelibacy } from "@/extensions/characters/cultureFormPacks";

/**
 * "Broken-precept" / worldly cleric — vocation is religious, but character
 * is driven by greed, hollow piety, spite, or low self-control rather than sincere zeal.
 * Married households only count when the form pack expects Latin-style clerical celibacy;
 * Orthodox / Islamic / horde religious offices must not treat marriage as hypocrisy.
 */
export function isWorldlyClericProfile(
  character: Character,
  roleClass: CharacterRoleClass,
  formName?: string
): boolean {
  if (roleClass !== "religious") return false;
  const p = character.personality;
  // Outward devotion without fire
  const hollowPiety = p.piety >= 70 && p.zeal <= 50;
  // Office held for gain
  const greedyOffice = p.greed >= 70 && (p.honor <= 55 || p.guile >= 55);
  // Spiteful accumulation
  const spitefulGreed = p.greed >= 80 || (p.greed >= 65 && p.vengefulness >= 70);
  // Impulsive, poorly governed appetites
  const recklessAppetites = p.rationality <= 35 && (p.greed >= 60 || p.boldness >= 70);
  // Celibacy cultures only: large clerical household as worldliness signal
  const worldlyHousehold =
    expectsClericalCelibacy(formName) &&
    (character.family?.spouses ?? 0) >= 1 &&
    ((character.family?.children ?? 0) >= 3 || p.greed >= 65);
  return hollowPiety || greedyOffice || spitefulGreed || recklessAppetites || worldlyHousehold;
}
