/** The taste for ceremony. */

import type { Character, CharacterRoleClass, RaisedIn, SocialStratum } from "@/extensions/characters/characterTypes";
import { P, rand } from "@/extensions/hostUtils";
import type { TasteDraft } from "./tasteDraft";

/**
 * How much a character is drawn to formal parade / court ritual.
 * Low-rank camp warriors often detest empty ceremony; high office + honor loves the pageant.
 */
function ceremonyParadeScore(
  character: Character,
  roleClass: CharacterRoleClass,
  stratum: SocialStratum | undefined,
  raisedIn?: RaisedIn
): { like: number; dislike: number } {
  const p = character.personality;
  const prestige = character.prestige ?? 50;
  const highStratum = stratum === "royal" || stratum === "high_noble";
  const midStratum = stratum === "minor_noble" || stratum === "gentry";
  const lowStratum =
    stratum === "commoner" || stratum === "freedman" || stratum === "slave_born" || stratum === "foreigner";

  let like = 0;
  let dislike = 0;

  if (roleClass === "ruler") like += 0.45;
  if (roleClass === "province_lord") like += 0.3;
  if (roleClass === "central_officer") like += 0.2;
  if (roleClass === "religious") like += 0.15;
  if (highStratum) like += 0.35;
  else if (midStratum) like += 0.1;
  if (prestige >= 75) like += 0.3;
  else if (prestige >= 55) like += 0.15;
  if (p.honor >= 75) like += 0.25;
  else if (p.honor >= 55) like += 0.1;
  if (p.piety >= 70) like += 0.1;
  if (raisedIn === "capital_court") like += 0.2;
  if (raisedIn === "military_camp" || raisedIn === "frontier_burg") dislike += 0.2;

  const warrior = roleClass === "commander" || character.skills.martial >= 65;
  if (warrior) {
    // Parade marshals vs mud-boot captains
    if (prestige >= 60 || highStratum || roleClass === "ruler") {
      like += 0.35; // military pageantry, reviews, banners
    } else if (prestige < 45 || lowStratum || (midStratum && prestige < 50)) {
      dislike += 0.55; // empty court ritual, standing for hours
    } else {
      dislike += 0.2;
    }
    if (p.honor <= 40) dislike += 0.15;
    if (p.boldness >= 70 && p.piety < 45) dislike += 0.1;
  }

  if (lowStratum && roleClass === "ordinary") dislike += 0.15;
  if (p.sociability <= 25) dislike += 0.1;

  return { like, dislike };
}

/** Ceremony: parade & court pageant vs camp disdain. */
export function addCeremonyTaste(draft: TasteDraft): void {
  const { character, roleClass, stratum, raisedIn, likes, dislikes, formPackId, like, dislike } = draft;

  const parade = ceremonyParadeScore(character, roleClass, stratum, raisedIn);
  let likeScore = parade.like;
  let dislikeScore = parade.dislike;
  if (formPackId === "theocracy") likeScore += 0.2;
  if (formPackId === "horde") dislikeScore += 0.1;
  if (!likes.some(t => t.id === "ceremony") && !dislikes.some(t => t.id === "ceremony")) {
    if (likeScore >= 0.4 && likeScore >= dislikeScore && P(Math.min(0.85, likeScore))) {
      like("ceremony", rand(50, 95));
    } else if (dislikeScore >= 0.35 && P(Math.min(0.8, dislikeScore))) {
      dislike("ceremony", rand(45, 88));
    }
  }
}
