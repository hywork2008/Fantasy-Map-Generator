/** The tastes of a person, step by step. */

import type {
  Character,
  CharacterCommitment,
  CharacterOrigin,
  CharacterRoleClass,
  CharacterTaste
} from "@/extensions/characters/characterTypes";
import { buildDailyTastes, retainTastes } from "@/extensions/characters/dailyTastes";
import { addAnimalTastes } from "./animalTastes";
import { addCeremonyTaste } from "./ceremonyTaste";
import { addSincereClericTastes, addWorldlyClericTastes } from "./clericTastes";
import { addCorruptionTaste } from "./corruptionTaste";
import { padSparseTastes } from "./padSparseTastes";
import { addPopularVices } from "./popularVices";
import { addCivilOfficerTastes, addMerchantTastes } from "./roleTastes";
import { addSkillTastes } from "./skillTastes";
import { addSocialTastes } from "./socialTastes";
import { addViceAversions, softenSocialDislike } from "./tasteAversions";
import { startTasteDraft } from "./tasteDraft";
import { addCompassionTastes, addGreedAndPietyTastes } from "./traitTastes";
import { addUpbringingTastes } from "./upbringingTastes";

/**
 * Every step draws random numbers and looks at the tastes that are already there,
 * so the order of the steps is part of the result.
 */
export function buildTastes(
  character: Character,
  roleClass: CharacterRoleClass,
  commitment?: CharacterCommitment,
  origin?: CharacterOrigin,
  formName?: string,
  cultureType?: string
): CharacterTaste[] {
  const draft = startTasteDraft(character, roleClass, commitment, origin, formName, cultureType);
  addSocialTastes(draft);
  addGreedAndPietyTastes(draft);
  addWorldlyClericTastes(draft);
  addCorruptionTaste(draft);
  addCeremonyTaste(draft);
  addPopularVices(draft);
  addSkillTastes(draft);
  addCompassionTastes(draft);
  addAnimalTastes(draft);
  addUpbringingTastes(draft);
  addMerchantTastes(draft);
  addSincereClericTastes(draft);
  addCivilOfficerTastes(draft);
  addViceAversions(draft);
  softenSocialDislike(draft);
  padSparseTastes(draft);
  return retainTastes([...draft.likes, ...draft.dislikes, ...buildDailyTastes()]);
}
