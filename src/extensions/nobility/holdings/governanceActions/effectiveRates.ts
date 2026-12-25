/** The rent and the mill toll that a holding really collects. */

import { rn } from "@/extensions/hostUtils";
import { getHoldingGovernance } from "@/extensions/nobility/nobilityContext";
import { clamp } from "./numbers";

/** Customary bounds of a lord's rent revision (§4 #12). */
const RENT_BAND_MIN = 0.04;
const RENT_BAND_MAX = 0.35;

/** Effective rent share for a holding, factoring customaryRentDelta, remission, corvee, and rebellion collection. */
export function getHoldingEffectiveRentRate(holdingId: number, baseShare: number, currentYear: number): number {
  if (!(baseShare > 0)) return 0;
  const gov = getHoldingGovernance(holdingId);
  if (!gov) return baseShare;
  if (gov.rebellionStage === "uprising") return 0;
  // The customary band (0.04..0.35, §4 #12) only bounds the lord's own revision: a world rent share
  // set outside it (`lordsRentIncomeShare`, 0..0.5) is kept as the unrevised rate.
  const rate0 = baseShare + gov.customaryRentDelta;
  let rate =
    gov.customaryRentDelta === 0
      ? baseShare
      : clamp(rate0, Math.min(baseShare, RENT_BAND_MIN), Math.max(baseShare, RENT_BAND_MAX));
  if (gov.rentRemissionUntilYear !== undefined && currentYear <= gov.rentRemissionUntilYear) {
    rate *= 0.5;
  }
  // Heavy corvee boosts demesne return slightly (+10% at 3, +20% at 4) per §4.4 #13.
  if (gov.burdenCorvee === 3) rate *= 1.1;
  else if (gov.burdenCorvee === 4) rate *= 1.2;
  // Unpaid rent under rebellion stages stays in the rural household purse (§5.1).
  const collectionFactor =
    gov.rebellionStage === "taxRefusal"
      ? 0.5
      : gov.rebellionStage === "evasion"
        ? 0.85
        : gov.rebellionStage === "grumbling"
          ? 0.95
          : 1;
  rate *= collectionFactor;
  return rn(clamp(rate, 0, Math.max(RENT_BAND_MAX, baseShare) * 1.2), 4);
}

/** Effective mill multure share for a holding, falling back to the world default (0 during taxRefusal/uprising). */
export function getHoldingMillMultureShare(holdingId: number, baseShare: number): number {
  const gov = getHoldingGovernance(holdingId);
  if (!gov) return baseShare;
  if (gov.rebellionStage === "taxRefusal" || gov.rebellionStage === "uprising") return 0;
  if (gov.millMultureOverride === null) return baseShare;
  return clamp(gov.millMultureOverride, 0.01, 0.25);
}
