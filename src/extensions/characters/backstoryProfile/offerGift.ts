/** Gifts and bribes between people. */

import type { Character, GiftIntent } from "@/extensions/characters/characterTypes";
import { specializationScore } from "@/extensions/characters/specializations";
import { rand } from "@/extensions/hostUtils";
import { notifyCharacterInventoryTransfers } from "@/simulation/characterInventoryEvents";
import { adjustFavor, adjustSolidarity, clampRelation } from "./relationScores";
import { TASTE_GOOD_MATCH } from "./tastes/tasteCatalog";

export interface OfferGiftOptions {
  /** Catalog good name (preferred for matching). */
  goodName?: string;
  goodId?: number;
  amount?: number;
  /** Relative gift value 1–100 when not using catalog value. */
  valueHint?: number;
  intent: GiftIntent;
}

export interface OfferGiftResult {
  delta: number;
  /** Recipient's solidarity toward the giver after the gift. */
  newSolidarity: number;
  /** Recipient's romantic favor toward giver; only moved on romance intent. */
  newFavor?: number;
  matchScore: number;
  treatedAsBribe: boolean;
}

function tasteMatchScore(recipient: Character, goodName: string | undefined): number {
  if (!goodName) return 0;
  const tastes = recipient.backstory?.tastes ?? [];
  let score = 0;
  for (const taste of tastes) {
    const goods = TASTE_GOOD_MATCH[taste.id];
    if (!goods?.some(g => g.toLowerCase() === goodName.toLowerCase())) continue;
    const weight = taste.intensity / 100;
    score += taste.polarity === "like" ? 40 * weight : -45 * weight;
  }
  if (/artwork|sculpture|tapestry|instrument|ceramic|glass/i.test(goodName)) {
    const domain = /ceramic/i.test(goodName)
      ? "artistry.ceramics"
      : /sculpture/i.test(goodName)
        ? "artistry.sculpture"
        : /instrument/i.test(goodName)
          ? "artistry.music"
          : /tapestry|glass/i.test(goodName)
            ? "artistry.decorativeArts"
            : "artistry.painting";
    score += (specializationScore(recipient, domain, "appraisal") - 40) * 0.35;
  }
  if (/book|paper|ink/i.test(goodName)) score += (recipient.skills.learning - 40) * 0.25;
  if (/wine|liquor|beer/i.test(goodName) && recipient.personality.sociability >= 60) score += 10;
  if (/coin|gold|jewelry|ingot/i.test(goodName)) score += (recipient.personality.greed - 40) * 0.3;
  return score;
}

function isHighIntegrity(recipient: Character): boolean {
  const p = recipient.personality;
  const dislikesCorruption = recipient.backstory?.tastes.some(
    t => t.id === "corruption" && t.polarity === "dislike" && t.intensity >= 50
  );
  if (p.honor >= 70 && p.greed <= 40) return true;
  if (p.piety >= 75 && dislikesCorruption) return true;
  const primary = recipient.backstory?.commitment.primary.kind;
  if (primary && ["faith", "people", "state"].includes(primary) && p.greed <= 45 && p.honor >= 55) {
    return true;
  }
  return Boolean(dislikesCorruption && p.honor >= 55);
}

/**
 * Apply a gift/bribe from `from` to `to`.
 * Moves the recipient's **solidarity** toward the giver (political standing).
 * `intent: "romance"` also nudges romantic **favor**.
 */
export function offerGift(from: Character, to: Character, options: OfferGiftOptions): OfferGiftResult {
  const amount = options.amount ?? 1;
  const valueHint = options.valueHint ?? 40;
  const matchScore = tasteMatchScore(to, options.goodName);
  const looksLikeBribe =
    options.intent === "bribe" ||
    (options.intent === "courtesy" && valueHint >= 70 && /coin|gold|ingot|jewelry/i.test(options.goodName ?? ""));
  const integrity = isHighIntegrity(to);
  const treatedAsBribe = looksLikeBribe;

  let delta = 0;
  if (treatedAsBribe && integrity) {
    // Clean characters resent being bought
    const irony = matchScore > 20 ? 1.25 : 1;
    delta = -rand(15, 50) * irony - valueHint * 0.15;
  } else if (matchScore > 5) {
    const greedFactor = 0.6 + to.personality.greed / 200;
    delta = (8 + matchScore * 0.35 + valueHint * 0.08) * greedFactor;
    if (options.intent === "bribe") delta *= 1.15;
  } else if (matchScore < -5) {
    delta = -rand(5, 20) + matchScore * 0.2;
  } else {
    delta = options.intent === "bribe" ? (integrity ? -rand(10, 30) : rand(5, 20)) : rand(1, 8);
  }

  // Transfer inventory if both goodId and stock exist
  if (options.goodId !== undefined && from.inventory) {
    const have = from.inventory[options.goodId] ?? 0;
    const give = Math.min(amount, have);
    if (give > 0) {
      from.inventory[options.goodId] = have - give;
      if (from.inventory[options.goodId] <= 0) delete from.inventory[options.goodId];
      if (!to.inventory) to.inventory = {};
      const toOpeningUnits = to.inventory[options.goodId] ?? 0;
      to.inventory[options.goodId] = toOpeningUnits + give;
      notifyCharacterInventoryTransfers([
        {
          goodId: options.goodId,
          units: give,
          fromOpeningUnits: have,
          toOpeningUnits,
          from: { characterId: from.i, container: "inventory" },
          to: { characterId: to.i, container: "inventory" }
        }
      ]);
    }
  }

  const newSolidarity = adjustSolidarity(to, from.i, delta);
  let newFavor: number | undefined;
  if (options.intent === "romance") {
    const romanceDelta = treatedAsBribe && integrity ? -rand(5, 15) : Math.max(2, Math.round(delta * 0.6));
    newFavor = adjustFavor(to, from.i, romanceDelta);
  }
  return {
    delta: clampRelation(delta),
    newSolidarity,
    newFavor,
    matchScore,
    treatedAsBribe
  };
}
