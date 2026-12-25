/** Tastes that follow from one strong trait. */

import type { Character } from "@/extensions/characters/characterTypes";
import { P, rand } from "@/extensions/hostUtils";
import { isNobleStratum } from "../socialStrata";
import type { TasteDraft } from "./tasteDraft";

/** Steward / engineer types prefer sure holdings over games of chance. */
function skillsLikeSteward(skills: Character["skills"]): boolean {
  return skills.stewardship >= 70 || skills.engineering >= 70;
}

/** Gold and land for the greedy; ceremony and theology for the pious. */
export function addGreedAndPietyTastes(draft: TasteDraft): void {
  const {
    skills: s,
    personality: p,
    stratum,
    viceMul,
    gambleMul,
    worldlyCleric,
    sincereCleric,
    formPackId,
    like,
    dislike,
    vice
  } = draft;

  if (p.greed >= 75) {
    like("gold", rand(70, 100));
    if (P(0.5)) like("luxury", rand(50, 90));
    if (p.rationality >= 70 || skillsLikeSteward(s)) {
      if (P(0.45)) like("land", rand(50, 90));
    }
    // Elite high-stakes gambling intensity when risk appetite exists
    const gLo = isNobleStratum(stratum) ? 55 : 40;
    const gHi = isNobleStratum(stratum) ? 95 : 80;
    vice("gambling", worldlyCleric ? 0.55 : 0.35, gambleMul, gLo, gHi);
  }
  if (p.piety >= 75) {
    if (P(worldlyCleric ? 0.55 : formPackId === "theocracy" ? 0.95 : 0.9)) {
      like("ceremony", rand(50, 90));
    }
    if (sincereCleric || (!worldlyCleric && P(0.85))) {
      like("theology", rand(60, 95));
    } else if (worldlyCleric && P(0.4)) {
      like("theology", rand(40, 75));
    }
    if (!worldlyCleric) {
      if (P(0.5)) dislike("lust", rand(40, 80));
      if (P(0.45)) dislike("gambling", rand(40, 80));
      if (P(0.4)) dislike("corruption", rand(50, 90));
    }
  } else if (p.piety <= 25) {
    vice("wine", 0.5, viceMul.wine, 50, 90);
    if (P(0.3)) like("gold", rand(50, 85));
  }
}

/** Mercy for the kind, sometimes cruelty for the hard. */
export function addCompassionTastes(draft: TasteDraft): void {
  const { personality: p, like, dislike } = draft;

  if (p.compassion >= 75) {
    like("mercy", rand(60, 95));
    dislike("cruelty", rand(50, 90));
  } else if (p.compassion <= 25 && P(0.25)) {
    like("cruelty", rand(40, 80));
  }
}
