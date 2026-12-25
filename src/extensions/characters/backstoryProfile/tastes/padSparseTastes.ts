/** Fill up people with too few tastes. */

import { P, rand } from "@/extensions/hostUtils";
import { TASTE_CATALOG } from "./tasteCatalog";
import type { TasteDraft } from "./tasteDraft";

/** A weighted pick from the vices that are still open; the pool is fixed before the padding starts. */
function popularPadPicker(
  draft: TasteDraft,
  canPadLustLike: boolean,
  canPadGamblingLike: boolean
): () => string | null {
  const { likes, dislikes, viceMul, gambleMul } = draft;

  const popularPadPool = (["wine", "lust", "gambling"] as const).filter(id => {
    if (id === "lust" && !canPadLustLike) return false;
    if (id === "gambling" && !canPadGamblingLike) return false;
    if (id === "wine" && viceMul.wine < 0.2) return false;
    return !likes.some(t => t.id === id) && !dislikes.some(t => t.id === id);
  });
  return () => {
    if (!popularPadPool.length) return null;
    const weights = popularPadPool.map(id => {
      if (id === "wine") return viceMul.wine;
      if (id === "lust") return viceMul.lust;
      return gambleMul;
    });
    const total = weights.reduce((a, b) => a + b, 0);
    if (total <= 0) return null;
    let roll = Math.random() * total;
    for (let i = 0; i < popularPadPool.length; i++) {
      roll -= weights[i]!;
      if (roll <= 0) return popularPadPool[i]!;
    }
    return popularPadPool[popularPadPool.length - 1]!;
  };
}

/** Role-conditioned pad pools reduce pure catalog noise. */
function rolePadPool(draft: TasteDraft): string[] {
  const { roleClass, likes, dislikes, formPackId } = draft;

  const pool: string[] = [];
  if (roleClass === "commander") pool.push("sport", "hunting", "soldiers", "wine");
  if (roleClass === "merchant") pool.push("gold", "luxury", "merchants", "wine");
  if (roleClass === "religious") pool.push("theology", "ceremony", "books");
  if (roleClass === "ruler" || roleClass === "province_lord") pool.push("land", "titles_glory", "ceremony", "hunting");
  // No correspondence in role pads: letter duty ≠ epistolary taste (steward/spy included).
  if (roleClass === "central_officer") pool.push("books", "law", "ceremony");
  if (formPackId === "theocracy") pool.push("theology", "ceremony", "piety_practice");
  return pool.filter(id => !likes.some(t => t.id === id) && !dislikes.some(t => t.id === id));
}

/** Up to two likes. */
function padLikes(draft: TasteDraft): void {
  const {
    personality: p,
    likes,
    dislikes,
    popularVices,
    salonStyle,
    viceMul,
    gambleMul,
    worldlyCleric,
    sincereCleric,
    gamblingAverse,
    like
  } = draft;

  const canPadLustLike = (p.piety < 65 || worldlyCleric) && !sincereCleric && viceMul.lust >= 0.25;
  const canPadGamblingLike = (p.piety < 65 || worldlyCleric) && !sincereCleric && !gamblingAverse && gambleMul >= 0.12;
  const weightedPadPick = popularPadPicker(draft, canPadLustLike, canPadGamblingLike);
  const salonStylePadPool = (["gossip", "salon", "music", "luxury", "art", "correspondence"] as const).filter(
    id => !likes.some(t => t.id === id) && !dislikes.some(t => t.id === id)
  );
  const filteredRolePad = rolePadPool(draft);

  for (let attempts = 0; likes.length < 2 && attempts < 20; attempts++) {
    let id: string | null = null;
    if (salonStyle && salonStylePadPool.length && P(0.55)) {
      id = salonStylePadPool[rand(0, salonStylePadPool.length - 1)]!;
    } else if (filteredRolePad.length && P(0.45)) {
      id = filteredRolePad[rand(0, filteredRolePad.length - 1)]!;
    } else if ((popularVices || worldlyCleric) && P(worldlyCleric ? 0.75 : 0.55)) {
      id = weightedPadPick();
    }
    if (!id) id = TASTE_CATALOG[rand(0, TASTE_CATALOG.length - 1)]!;
    if (id === "lust" && !canPadLustLike) continue;
    if (id === "gambling" && !canPadGamblingLike) continue;
    if (salonStyle && (id === "feast" || id === "company") && P(0.55)) continue;
    if (
      (worldlyCleric || likes.some(t => t.id === "corruption")) &&
      id === "theology" &&
      likes.some(t => t.id === "gold") &&
      P(0.5)
    ) {
      id = P(0.5) ? "gold" : "luxury";
    }
    if (!likes.some(t => t.id === id) && !dislikes.some(t => t.id === id)) {
      like(id, rand(40, 75));
    } else break;
  }
}

/** At least one dislike. */
function padDislikes(draft: TasteDraft): void {
  const {
    personality: p,
    likes,
    dislikes,
    popularVices,
    salonStyle,
    worldlyCleric,
    sincereCleric,
    gamblingAverse,
    dislike
  } = draft;

  const canPadLustDislike = (p.piety >= 55 || sincereCleric) && !worldlyCleric;
  const canPadGamblingDislike = ((p.piety >= 55 || sincereCleric) && !worldlyCleric) || gamblingAverse;

  for (let attempts = 0; dislikes.length < 1 && attempts < 20; attempts++) {
    const id = TASTE_CATALOG[rand(0, TASTE_CATALOG.length - 1)]!;
    if (id === "lust" && !canPadLustDislike) continue;
    if (id === "gambling" && !canPadGamblingDislike) continue;
    if (
      (popularVices || worldlyCleric || likes.some(t => t.id === "corruption")) &&
      (id === "wine" || id === "lust" || id === "gambling" || id === "corruption" || id === "gold") &&
      (worldlyCleric || likes.some(t => t.id === "corruption") || (!salonStyle && p.piety < 60))
    ) {
      continue;
    }
    if (!likes.some(t => t.id === id) && !dislikes.some(t => t.id === id)) {
      dislike(id, rand(40, 75));
    } else break;
  }
}

/** Pad sparse profiles before adding everyday interests; never truncate saved candidates. */
export function padSparseTastes(draft: TasteDraft): void {
  padLikes(draft);
  padDislikes(draft);
}
