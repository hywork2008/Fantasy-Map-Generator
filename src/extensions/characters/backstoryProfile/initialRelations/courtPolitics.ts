/** Political regard inside one state: colleagues, rivals, sovereign and subject. */

import type { Character, CharacterRoleClass } from "@/extensions/characters/characterTypes";
import { rand } from "@/extensions/hostUtils";
import { isCentralGovernment, isCourtPowerPlayer } from "../audience/audienceSpheres";
import { isSpymasterTitle } from "../roleClass";
import type { SolidarityPair } from "./solidarityPair";

/** Court minister / officer (not the sovereign) who can play the flatterer. */
function isMinisterLike(roleClass: CharacterRoleClass): boolean {
  return roleClass === "central_officer" || roleClass === "commander" || roleClass === "religious";
}

/**
 * Sycophant profile: greedy, guileful, and socially agile enough to fawn on a sovereign.
 * Distinct from raw "high guile = threat" — sociability is the courtier's polish.
 */
function isSycophantProfile(p: Character["personality"]): boolean {
  return p.greed >= 65 && p.guile >= 65 && p.sociability >= 65;
}

/** Ruler viewing a subordinate. */
function sovereignRegard(pair: SolidarityPair): number {
  const { from, fp, tp, toClass } = pair;
  let score = 0;

  // Ruler viewing subordinate: useful tool vs threat
  score += rand(0, 8);
  const sycophantSubordinate = isMinisterLike(toClass) && isSycophantProfile(tp);
  if (sycophantSubordinate) {
    const seesThrough = fp.rationality >= 65 && from.skills.intrigue >= 55;
    const takenIn = fp.rationality <= 40 || from.skills.intrigue <= 35;
    if (seesThrough) {
      // Wise ruler: polish reads as a bid, not devotion
      score -= rand(8, 20);
    } else if (takenIn) {
      // Foolish ruler: honeyed words outweigh the council
      score += rand(14, 28);
    } else {
      // Average sovereign enjoys court polish
      score += rand(6, 14);
    }
  } else {
    if (tp.guile >= 70 && tp.honor <= 45) score -= rand(10, 25);
    if (tp.honor >= 70) score += rand(5, 15);
  }

  return score;
}

/** Subject viewing the ruler. */
function subjectRegard(pair: SolidarityPair): number {
  const { fp, fromClass } = pair;
  let score = 0;

  // Subject viewing ruler: loyalty / fear / resentment
  if (fp.honor >= 60) score += rand(5, 18);
  const sycophantMinister = isMinisterLike(fromClass) && isSycophantProfile(fp);
  if (sycophantMinister) {
    // Fawns on the sovereign rather than resenting power for greed/guile
    score += rand(10, 20);
  } else {
    if (fp.greed >= 70) score -= rand(5, 18);
  }
  if (fp.vengefulness >= 70) score -= rand(5, 15);

  return score;
}

/** Same regime, office rivalry and office tension. */
export function courtPoliticsScore(pair: SolidarityPair): number {
  const { from, to, fromClass, toClass } = pair;
  let score = 0;

  // --- Institutional "same regime" (thin solidarity, not friendship) ---
  if (from.state === to.state && from.state !== 0) {
    if (isCourtPowerPlayer(from) && isCourtPowerPlayer(to)) {
      score += rand(2, 10); // we prop up the same state — on paper
    }

    // Power competition among peers who both hold state power
    if (isCentralGovernment(from) && isCentralGovernment(to)) {
      const fromRuler = fromClass === "ruler";
      const toRuler = toClass === "ruler";
      if (!fromRuler && !toRuler) {
        // Officers / commanders: colleagues and rivals for influence
        score -= rand(12, 28);
      } else if (fromRuler && !toRuler) {
        score += sovereignRegard(pair);
      } else if (!fromRuler && toRuler) {
        score += subjectRegard(pair);
      }
    }

    // Marshal-like vs Spymaster-like office tension (chaplains are not spies)
    const fromTitles = from.titles.map(t => t.title);
    const toTitles = to.titles.map(t => t.title);
    const martialOffice = (titles: string[]) => titles.some(t => /Marshal|War|Commander|Admiral|General/i.test(t));
    const intrigueOffice = (titles: string[]) => titles.some(t => isSpymasterTitle(t));
    if (martialOffice(fromTitles) && intrigueOffice(toTitles)) score -= rand(8, 20);
    if (intrigueOffice(fromTitles) && martialOffice(toTitles)) score -= rand(5, 15);
  }

  return score;
}
