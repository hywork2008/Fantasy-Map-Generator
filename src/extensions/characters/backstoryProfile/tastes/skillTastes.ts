/** Tastes that follow from a high skill. */

import { P, rand } from "@/extensions/hostUtils";
import { characterHasSpymasterOffice } from "../roleClass";
import { isNobleStratum } from "../socialStrata";
import type { TasteDraft } from "./tasteDraft";

/** Martial, intrigue, artistry and learning, in this order. */
export function addSkillTastes(draft: TasteDraft): void {
  const {
    skills: s,
    personality: p,
    character,
    roleClass,
    stratum,
    likes,
    dislikes,
    viceMul,
    gambleMul,
    like,
    dislike,
    vice
  } = draft;

  if (s.martial >= 75 || roleClass === "commander") {
    if (P(0.7)) like("sport", rand(50, 90));
    if (P(0.5)) like("hunting", rand(50, 90));
    if (P(0.4)) like("soldiers", rand(50, 90));
    if (p.piety < 65) vice("wine", 0.45, viceMul.wine, 45, 85);
    if (p.piety < 60) vice("gambling", 0.4, gambleMul, 45, 85);
    if (
      (character.prestige ?? 50) < 45 &&
      !likes.some(t => t.id === "ceremony") &&
      !dislikes.some(t => t.id === "ceremony") &&
      P(0.55)
    ) {
      dislike("ceremony", rand(50, 88));
    }
  }
  if (s.intrigue >= 75 || characterHasSpymasterOffice(character)) {
    if (P(0.55) && !likes.some(t => t.id === "gossip")) {
      like("gossip", rand(55, 92));
    }
    if (P(0.4)) like("flattery", rand(45, 85));
  }
  if (s.artistry >= 75) {
    like("art", rand(70, 100));
    if (P(0.4)) like("music", rand(50, 90));
  }
  if (s.learning >= 75) {
    like("books", rand(60, 95));
    // Literacy can seed epistolary taste; office (steward/spymaster) does not —
    // handling letters as duty is not the same as liking correspondence.
    if (P(0.4)) like("correspondence", rand(50, 90));
  } else if (s.learning >= 55 && p.sociability >= 40 && p.sociability <= 80 && P(0.22)) {
    // Literate mid-sociability: personal letter culture, not tavern company
    like("correspondence", rand(45, 85));
  }
  if (!likes.some(t => t.id === "correspondence") && isNobleStratum(stratum) && s.learning >= 40 && P(0.3)) {
    like("correspondence", rand(45, 88));
  }
  if (
    !likes.some(t => t.id === "correspondence") &&
    likes.some(t => t.id === "books") &&
    likes.some(t => t.id === "solitude") &&
    P(0.4)
  ) {
    like("correspondence", rand(45, 85));
  }
}
