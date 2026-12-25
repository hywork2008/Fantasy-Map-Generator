/** The first political regard of one person for another. */

import { getCompassionFor } from "@/extensions/characters/characterMotivation";
import { getWorldContext, hasCharactersContext } from "@/extensions/characters/charactersContext";
import type { Character, CharacterRoleClass } from "@/extensions/characters/characterTypes";
import { getCompatibilitySolidarityModifier } from "@/extensions/characters/relationshipCompatibility";
import { assessTasteRelationship, projectTasteRelationshipDelta } from "@/extensions/characters/tasteRelationship";
import { rand } from "@/extensions/hostUtils";
import { isMilitaryRole } from "../audience/audienceSpheres";
import { clampRelation } from "../relationScores";
import { inferRoleClass } from "../roleClass";
import { isNobleStratum } from "../socialStrata";
import { courtPoliticsScore } from "./courtPolitics";
import { convictionClashScore, personalityAffinityScore } from "./personalityAffinity";
import { sharedContextScore } from "./sharedContext";
import type { SolidarityPair } from "./solidarityPair";

const FIRST_CONTACT_TASTE_IDS = ["company", "salon", "solitude", "flattery", "debate", "gossip", "ceremony"];

function getInitialCounterpartTraits(from: Character, to: Character, toClass: CharacterRoleClass): string[] {
  const traits: string[] = [];
  if (isMilitaryRole(to)) traits.push("soldiers");
  if (from.culture !== to.culture) traits.push("foreigners");
  if (toClass === "merchant") traits.push("merchants");
  if (isNobleStratum(to.backstory?.origin.socialStratum)) traits.push("nobles");
  return traits;
}

/**
 * Personality-driven political regard from `from` toward `to`.
 * Same-regime peers get mild institutional solidarity, then power rivalry and
 * guile/honor/greed dynamics pull many court pairs into friction or rivalry.
 */
export function computeInitialSolidarity(from: Character, to: Character): number {
  const fp = { ...from.personality, compassion: getCompassionFor(from, to) };
  const tp = { ...to.personality, compassion: getCompassionFor(to, from) };
  const fromClass = inferRoleClass(from);
  const toClass = inferRoleClass(to);
  let score = rand(-12, 8); // slight negative prior: politics is cold
  const pair: SolidarityPair = { from, to, fp, tp, fromClass, toClass };

  score += courtPoliticsScore(pair);
  score += sharedContextScore(pair);
  score += personalityAffinityScore(pair);
  score += convictionClashScore(pair);

  // --- Vengefulness digs in once relations are already bad ---
  if (fp.vengefulness >= 75 && score < 0) score -= rand(5, 15);

  // Market rivals
  if (
    from.roles?.some(r => r.kind === "marketRivalMerchant") &&
    to.roles?.some(r => r.kind === "marketRivalMerchant")
  ) {
    score -= rand(20, 45);
  }

  const tasteAssessment = assessTasteRelationship(from, to, {
    situation: "firstContact",
    exposedTasteIds: FIRST_CONTACT_TASTE_IDS,
    exposure: 0.35,
    counterpartTraits: getInitialCounterpartTraits(from, to, toClass)
  });
  score += projectTasteRelationshipDelta(tasteAssessment, {
    maxPositive: 8,
    maxNegative: 12,
    currentScore: score
  });

  // Use the same target-relative compassion as the other personality contributions.
  const cultures = hasCharactersContext() ? getWorldContext().pack.cultures : [];
  score += getCompatibilitySolidarityModifier(
    { ...from, personality: fp },
    { ...to, personality: tp },
    { norms: cultures?.find(culture => culture.i === from.culture)?.romanceNorms },
    { norms: cultures?.find(culture => culture.i === to.culture)?.romanceNorms }
  );

  return clampRelation(score);
}
