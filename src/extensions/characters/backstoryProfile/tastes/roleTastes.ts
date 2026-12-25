/** Tastes of merchants and civil officers. */

import { P, rand } from "@/extensions/hostUtils";
import { characterHasSpymasterOffice } from "../roleClass";
import type { TasteDraft } from "./tasteDraft";

/** Gold and trade company, wine and dice. */
export function addMerchantTastes(draft: TasteDraft): void {
  const { skills: s, roleClass, viceMul, gambleMul, like, dislike, vice } = draft;

  if (roleClass === "merchant") {
    if (P(0.55)) like("gold", rand(70, 100));
    if (P(0.4)) like("merchants", rand(50, 85));
    // Armed traders / high martial are less likely to despise soldiers
    if (s.martial < 55 && P(0.25)) dislike("soldiers", rand(40, 75));
    vice("wine", 0.42, viceMul.wine, 45, 85);
    vice("gambling", 0.4, gambleMul, 45, 90);
  }
}

/** Pure civilian central officers (not spy / martial) may dislike war. */
export function addCivilOfficerTastes(draft: TasteDraft): void {
  const { skills: s, character, roleClass, dislike } = draft;

  if (roleClass === "central_officer" && s.martial < 40 && !characterHasSpymasterOffice(character) && P(0.35)) {
    dislike("war", rand(40, 80));
  }
}
