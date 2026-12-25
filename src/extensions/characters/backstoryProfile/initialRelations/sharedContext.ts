/** Modest solidarity from a shared birthplace, culture, religion or camp. */

import { rand } from "@/extensions/hostUtils";
import { isMilitaryRole } from "../audience/audienceSpheres";
import type { SolidarityPair } from "./solidarityPair";

/** Shared context: modest solidarity, not automatic friendship. */
export function sharedContextScore(pair: SolidarityPair): number {
  const { from, to } = pair;
  let score = 0;

  const ao = from.backstory?.origin;
  const bo = to.backstory?.origin;
  if (ao?.birthBurgId && ao.birthBurgId === bo?.birthBurgId) score += rand(4, 12);
  if (from.culture && from.culture === to.culture) score += rand(2, 8);
  if (ao?.religionId !== undefined && ao.religionId === bo?.religionId && ao.religionId !== 0) {
    score += rand(3, 10);
  }
  if (isMilitaryRole(from) && isMilitaryRole(to) && from.state === to.state) {
    // Comradeship (glory rivalry handled via the active cohort in personalityAffinity.ts, not a flat penalty)
    score += rand(4, 12);
  }

  return score;
}
