/** Late aversions to the vices, and the guard on social dislikes. */

import { P, rand } from "@/extensions/hostUtils";
import type { TasteDraft } from "./tasteDraft";

/** Devout high nobility and people without appetite for variance turn against lust and dice. */
export function addViceAversions(draft: TasteDraft): void {
  const { personality: p, stratum, likes, worldlyCleric, gamblingAverse, dislike } = draft;

  // Devout high nobility: public piety may reject dice/lust — only if not already liked
  if (!worldlyCleric && (stratum === "royal" || stratum === "high_noble") && p.piety >= 70 && P(0.35)) {
    if (!likes.some(t => t.id === "lust") && P(0.4)) {
      dislike("lust", rand(35, 70));
    }
    if (!likes.some(t => t.id === "gambling") && P(0.4)) {
      dislike("gambling", rand(35, 75));
    }
  }

  if (gamblingAverse && !likes.some(t => t.id === "gambling") && P(0.7)) {
    dislike("gambling", rand(45, 85));
  }
}

/** Integrity guard (spec §8.2 G4). */
export function softenSocialDislike(draft: TasteDraft): void {
  const { personality: p, dislikes } = draft;

  // G4: extreme sociability should not permanently dislike company/salon without dampening
  if (p.sociability >= 90) {
    const socialDislike = dislikes.find(t => t.id === "company" || t.id === "salon");
    if (socialDislike && socialDislike.intensity > 40) {
      socialDislike.intensity = Math.max(25, socialDislike.intensity - 25);
    }
  }
}
