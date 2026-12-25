/** Tastes for pets and horses. */

import { P, rand } from "@/extensions/hostUtils";
import type { TasteDraft } from "./tasteDraft";

/** Pets first, then horses: the love of horses looks at hunting. */
export function addAnimalTastes(draft: TasteDraft): void {
  const {
    skills: s,
    personality: p,
    roleClass,
    cultureType,
    stratum,
    raisedIn,
    likes,
    dislikes,
    like,
    dislike
  } = draft;

  // Animals: companion-animal fondness (cats, dogs, birds) is a broad, low-key trait;
  // compassionate and solitary types lean into it, cruelty-prone types can go the other way.
  if (!likes.some(t => t.id === "pets") && !dislikes.some(t => t.id === "pets")) {
    const petsChance =
      0.14 +
      (p.compassion >= 65 ? 0.2 : 0) +
      (p.sociability <= 30 ? 0.1 : 0) +
      (raisedIn === "capital_court" || stratum === "high_noble" || stratum === "royal" ? 0.08 : 0);
    if (P(Math.min(0.55, petsChance))) {
      like("pets", rand(40, 90));
    } else if (p.compassion <= 20 && likes.some(t => t.id === "cruelty") && P(0.2)) {
      dislike("pets", rand(35, 70));
    }
  }

  // Horses: universally plausible for martial/hunting types, but a near-default bond for
  // Nomadic-culture characters — the horse is livelihood and kin, not just a mount.
  if (!likes.some(t => t.id === "horses") && !dislikes.some(t => t.id === "horses")) {
    const nomadic = cultureType === "Nomadic";
    const horseChance =
      (nomadic ? 0.75 : 0) +
      (s.martial >= 60 || roleClass === "commander" ? 0.15 : 0) +
      (raisedIn === "military_camp" || raisedIn === "frontier_burg" ? 0.1 : 0) +
      (likes.some(t => t.id === "hunting") ? 0.12 : 0);
    if (horseChance > 0 && P(Math.min(0.92, horseChance))) {
      like("horses", rand(nomadic ? 60 : 45, nomadic ? 100 : 88));
    }
  }
}
