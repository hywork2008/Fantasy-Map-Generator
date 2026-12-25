/** Wine, lust and gambling by rank and way of life. */

import { P, rand } from "@/extensions/hostUtils";
import { isNobleStratum } from "../socialStrata";
import type { TasteDraft } from "./tasteDraft";

/** The rank gradient of the vices, then lust for lively people, then the hedonists. */
export function addPopularVices(draft: TasteDraft): void {
  const {
    personality: p,
    character,
    roleClass,
    commitment,
    stratum,
    likes,
    dislikes,
    popularVices,
    merchantBorn,
    viceMul,
    gambleMul,
    streetBoost,
    like,
    vice
  } = draft;

  // --- Popular vices: wine / lust / gambling (historically flavoured rank gradient) ---
  // Commoners: frequent low-stakes leisure. Elites: feast, mistress culture, high-stakes play.
  // Worldly clerics use the dedicated block above; sincere clergy skip tavern path.
  if (roleClass !== "religious" && p.piety < 80) {
    const pietyDamp = Math.max(0.55, 1 - p.piety / 200);

    if (popularVices) {
      vice("wine", 0.78 * pietyDamp * streetBoost, viceMul.wine, 50, 90);
      vice("lust", 0.55 * pietyDamp * streetBoost, viceMul.lust, 45, 88);
      // Low-stakes dice: slightly lower intensity than elite ruin
      vice("gambling", 0.5 * pietyDamp * streetBoost, gambleMul, 35, 75);
    } else if (merchantBorn) {
      vice("wine", 0.55 * pietyDamp, viceMul.wine, 50, 90);
      vice("gambling", 0.48 * pietyDamp, gambleMul, 45, 90);
      if (p.piety < 65) vice("lust", 0.35 * pietyDamp, viceMul.lust, 45, 85);
    } else if (stratum === "gentry" || stratum === "minor_noble") {
      vice("wine", 0.55 * pietyDamp, viceMul.wine, 50, 92);
      if (p.piety < 65) vice("lust", 0.42 * pietyDamp, viceMul.lust, 45, 90);
      if (p.piety < 60) vice("gambling", 0.45 * pietyDamp, gambleMul, 50, 92);
    } else if (stratum === "high_noble" || stratum === "royal") {
      // Court feast / high-stakes gaming — not ascetic by default
      vice("wine", 0.52 * pietyDamp, viceMul.wine, 50, 95);
      if (p.piety < 65) vice("lust", 0.4 * pietyDamp, viceMul.lust, 45, 92);
      if (p.piety < 60 || p.greed >= 60) vice("gambling", 0.48 * pietyDamp, gambleMul, 55, 98);
    }
  }

  // Extra lust path for secular / social / high-energy people
  if (p.piety < 70 && !likes.some(t => t.id === "lust") && !dislikes.some(t => t.id === "lust")) {
    const lustChance =
      ((p.piety <= 30 ? 0.28 : 0) +
        (p.sociability >= 65 ? 0.16 : 0) +
        (p.energy >= 65 ? 0.1 : 0) +
        (p.boldness >= 70 ? 0.08 : 0) +
        (character.appearance >= 70 ? 0.08 : 0) +
        (popularVices ? 0.12 : 0) +
        (isNobleStratum(stratum) ? 0.04 : 0)) *
      viceMul.lust;
    if (P(Math.min(0.7, lustChance))) {
      like("lust", rand(45, 92));
    }
  }
  if (commitment?.primary.kind === "hedonism" || commitment?.secondary?.kind === "hedonism") {
    if (p.piety < 75) {
      vice("lust", 0.85, viceMul.lust, 55, 95);
      vice("wine", 0.65, viceMul.wine, 50, 90);
      vice("gambling", 0.55, gambleMul, 50, 90);
    }
  }
}
