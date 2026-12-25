/** Whether two people can have a direct political relation. */

import type { Character } from "@/extensions/characters/characterTypes";
import { isMerchantCharacter, spheresIntersect } from "./audienceSpheres";
import { isCapitalAudienceMerchant } from "./capitalMerchants";

/**
 * Hard contact rules for initial solidarity seeding, by office portfolio.
 * Does not replace score computation — only whether an edge may exist at all.
 *
 * Examples:
 * - Marshal meets field commanders; Chancellor does not.
 * - Chancellor/Steward meet capital top merchants; Marshal does not.
 * - Court officers still meet each other via the shared "court" sphere.
 */
export function canHaveDirectSolidarity(a: Character, b: Character): boolean {
  if (a.i === b.i) return false;
  if (!spheresIntersect(a, b)) return false;

  // Merchants only meet commerce-portfolio officials (and the crown), and only capital top power.
  if (isMerchantCharacter(a) !== isMerchantCharacter(b)) {
    const merchant = isMerchantCharacter(a) ? a : b;
    const official = isMerchantCharacter(a) ? b : a;
    return isCapitalAudienceMerchant(merchant, official);
  }

  return true;
}
