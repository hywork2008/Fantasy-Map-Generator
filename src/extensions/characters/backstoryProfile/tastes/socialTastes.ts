/** Tastes for company, salons, solitude and gossip. */

import { P, rand } from "@/extensions/hostUtils";
import { characterHasSpymasterOffice } from "../roleClass";
import type { TasteDraft } from "./tasteDraft";

/** The social setting first, then gossip for those who have not taken to it yet. */
export function addSocialTastes(draft: TasteDraft): void {
  const { skills: s, personality: p, character, roleClass, likes, salonStyle, viceMul, like, dislike, vice } = draft;

  // Social setting: sample company/banquets or salons independently of gender.
  if (p.sociability >= 75) {
    if (salonStyle) {
      like("gossip", rand(60, 95));
      if (P(0.75)) like("salon", rand(55, 92));
      if (P(0.3)) like("company", rand(45, 80));
      if (P(0.18)) like("feast", rand(40, 75));
      if (P(0.4)) like("music", rand(45, 85));
      vice("wine", 0.28, viceMul.wine, 40, 75);
    } else {
      like("company", rand(60, 95));
      vice("wine", 0.5, viceMul.wine, 50, 90);
      if (P(0.45)) like("feast", rand(50, 90));
      if (P(0.25)) like("gossip", rand(40, 75));
    }
    dislike("solitude", rand(40, 80));
  } else if (p.sociability >= 55 && salonStyle) {
    if (P(0.55)) like("gossip", rand(50, 88));
    if (P(0.4)) like("salon", rand(45, 85));
  } else if (p.sociability <= 25) {
    like("solitude", rand(60, 95));
    if (P(0.5)) like("books", rand(50, 90));
    dislike(salonStyle && P(0.55) ? "salon" : "company", rand(50, 90));
  }

  // Gossip: conversational setting and information-oriented occupations.
  if (!likes.some(t => t.id === "gossip")) {
    const gossipChance =
      (salonStyle ? 0.22 : 0.06) +
      (p.sociability >= 60 ? 0.12 : 0) +
      (s.intrigue >= 70 ? 0.35 : s.intrigue >= 55 ? 0.15 : 0) +
      (roleClass === "central_officer" || characterHasSpymasterOffice(character) ? 0.12 : 0);
    if (P(Math.min(0.75, gossipChance))) {
      like("gossip", rand(45, 90));
    }
  }
}
