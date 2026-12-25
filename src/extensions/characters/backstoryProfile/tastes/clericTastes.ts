/** Tastes of worldly and of sincere clergy. */

import { P, rand } from "@/extensions/hostUtils";
import type { TasteDraft } from "./tasteDraft";

/** Worldly / broken-precept clergy. */
export function addWorldlyClericTastes(draft: TasteDraft): void {
  const { personality: p, viceMul, gambleMul, worldlyCleric, like, dislike, vice } = draft;

  if (worldlyCleric) {
    if (P(0.7)) like("ceremony", rand(45, 85));
    if (P(0.35)) like("flattery", rand(45, 85));
    vice("wine", 0.7, viceMul.wine * 1.05, 55, 95);
    vice("lust", 0.55, viceMul.lust * 1.05, 50, 92);
    vice("gambling", 0.5, gambleMul * 1.1, 50, 92);
    if (p.greed >= 70 && P(0.65)) like("gold", rand(70, 100));
    if (p.greed >= 70 && P(0.45)) like("luxury", rand(55, 92));
    if (P(0.4)) dislike("piety_practice", rand(40, 75));
    if (p.vengefulness >= 70 && P(0.35)) dislike("mercy", rand(40, 70));
  }
}

/** Sincere clergy: theology and ceremony, against lust, dice and bribes. */
export function addSincereClericTastes(draft: TasteDraft): void {
  const { roleClass, sincereCleric, like, dislike } = draft;

  if (roleClass === "religious" && sincereCleric) {
    like("theology", rand(70, 100));
    like("ceremony", rand(50, 90));
    if (P(0.55)) dislike("lust", rand(45, 85));
    if (P(0.5)) dislike("gambling", rand(45, 85));
    if (P(0.4)) dislike("corruption", rand(45, 85));
  }
}
