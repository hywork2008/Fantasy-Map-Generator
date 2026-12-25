/**
 * Character backstory profile: origin, commitment, tastes, favor, and gifts.
 * Spec: docs/plan/characters/backstory-profile.md
 *
 * This file is the public entry and keeps the order in which a backstory is built; the parts are in
 * `backstoryProfile/`. The parts draw random numbers, so their order is part of the result.
 */

import { rand } from "@/extensions/hostUtils";
import { buildCommitment } from "./backstoryProfile/commitment/buildCommitment";
import type { ApplyBackstoryOptions } from "./backstoryProfile/origin/buildOrigin";
import { buildOrigin } from "./backstoryProfile/origin/buildOrigin";
import { inferRoleClass } from "./backstoryProfile/roleClass";
import { buildTastes } from "./backstoryProfile/tastes/buildTastes";
import { seedCharacterMotivation } from "./characterMotivation";
import { getWorldContext, resolveCultureTypeForLoadout, resolveLoadoutGoodsCatalog } from "./charactersContext";
import type { Character, CharacterBackstory } from "./characterTypes";
import { isCk3Character } from "./characterTypes";
import { seedCharacterLoadout } from "./loadoutSeed";
import { rollInitialPrestige } from "./prestige";
import { applyBackgroundSkillBias, syncCk3AbilityProfileSkills } from "./skillGeneration";
import { applySpecializationEducation } from "./specializations";

export {
  type AudienceSphere,
  getAudienceSpheres,
  isCourtMartialOfficer,
  isFieldCommander
} from "./backstoryProfile/audience/audienceSpheres";
export { isCapitalAudienceMerchant } from "./backstoryProfile/audience/capitalMerchants";
export { canHaveDirectSolidarity } from "./backstoryProfile/audience/directSolidarity";
export { computeInitialSolidarity } from "./backstoryProfile/initialRelations/initialSolidarity";
export { computeRomanticFavor } from "./backstoryProfile/initialRelations/romanticFavor";
export {
  seedCharacterFavor,
  seedCharacterRelations,
  seedFavorWithPeers,
  seedRelationsWithPeers,
  shouldRecordSolidarity
} from "./backstoryProfile/initialRelations/seedRelations";
export { type OfferGiftOptions, type OfferGiftResult, offerGift } from "./backstoryProfile/offerGift";
export type { ApplyBackstoryOptions } from "./backstoryProfile/origin/buildOrigin";
export {
  adjustFavor,
  adjustSolidarity,
  clampFavor,
  clampRelation,
  getFavor,
  getFavorBand,
  getSolidarity,
  getSolidarityBand,
  setFavor,
  setSolidarity
} from "./backstoryProfile/relationScores";
export {
  characterHasSpymasterOffice,
  inferRoleClass,
  isMartialCommandTitle,
  isSpymasterTitle
} from "./backstoryProfile/roleClass";
export { TASTE_CATALOG, TASTE_GOOD_MATCH } from "./backstoryProfile/tastes/tasteCatalog";
export { gamblingPersonalityMult } from "./backstoryProfile/tastes/viceAppetite";
export { isWorldlyClericProfile } from "./backstoryProfile/tastes/worldlyCleric";

/**
 * Populate `character.backstory`, align birthStateId/nationality, and set public prestige.
 * Safe to call after titles, roles, and location are assigned.
 */
export function applyCharacterBackstory(character: Character, options: ApplyBackstoryOptions = {}): void {
  if (!isCk3Character(character)) return;
  if (options.onlyIfMissing && character.backstory) return;

  // Skill background bias is one-shot: re-running this would stack deltas.
  const applySkillBackground = !character.backstory;

  const roleClass =
    options.roleClass ?? (options.isReligiousRole ? "religious" : undefined) ?? inferRoleClass(character);

  const origin = buildOrigin(character, options, roleClass);
  // Stratum + raisedIn nudge skills after occupation roll, before prestige and tastes.
  // createPerson already applied roleClass / primarySkill medians.
  if (applySkillBackground) {
    applyBackgroundSkillBias(character.skills, origin.socialStratum, origin.raisedIn);
    syncCk3AbilityProfileSkills(character);
    character.prestige = rollInitialPrestige(character, roleClass, origin.socialStratum);
  }
  const commitment = buildCommitment(character, roleClass, options.formName, origin.socialStratum);
  const cultureType = resolveCultureTypeForLoadout(character.culture);
  const tastes = buildTastes(character, roleClass, commitment, origin, options.formName, cultureType);

  // Integrity: faith commitment with very low piety → boost piety slightly (G1 soft)
  if (commitment.primary.kind === "faith" && character.personality.piety < 20) {
    character.personality.piety = rand(20, 40);
  }

  character.backstory = {
    ...character.backstory,
    origin,
    commitment,
    tastes
  } satisfies CharacterBackstory;

  seedCharacterMotivation(character);
  if (applySkillBackground) {
    let languageWorld: import("@/types/worldLanguages").WorldLanguages | undefined;
    try {
      languageWorld = getWorldContext().pack.languageWorld;
    } catch {
      /* Pure generator tests. */
    }
    applySpecializationEducation(character, languageWorld);
  }

  character.birthStateId ??= origin.birthStateId;
  character.nationalityStateId ??= character.state;

  // Household attire + martial kit (docs/plan/character-loadout-and-readiness.md EQ-1).
  // Runs after origin/estate so dignity floors apply; does not mint inventory units.
  seedCharacterLoadout(character, {
    catalog: resolveLoadoutGoodsCatalog(),
    roleClass,
    cultureType,
    onlyIfMissing: true
  });
}
