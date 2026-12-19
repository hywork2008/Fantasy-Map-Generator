/**
 * The clothes a person wears out in a year (docs/plan/per-person-needs.md §7.2, labor-per-good.md §8 item 2):
 * an adult of an ordinary household's wardrobes, the children's and the poor households' fewer. Kept apart
 * from textileHouseholdPolicy.ts so the craft floors (craftDemandCalibration.ts) can read it without a cycle.
 */

import { NEEDS_ADULT_SHARE } from "@/data/perPersonNeeds";
import { getMarketSettings } from "@/simulation/marketSettings";
import { getTownAleTaxedShare } from "@/simulation/townAleSettings";

/** People a textile market lot (wardrobes) is counted for. */
export const PEOPLE_PER_TEXTILE_MARKET_LOT = 1_000;

/**
 * A person's new clothes over an adult of an ordinary household's: the children by
 * `childWardrobeFactor`, and the poor households, the town ale's untaxed share, by `poorWardrobeFactor`.
 * The same share of poor households in town and country.
 */
export function getWardrobePersonFactor(): number {
  const { childWardrobeFactor, poorWardrobeFactor } = getMarketSettings();
  const ordinaryShare = getTownAleTaxedShare();
  const ageFactor = NEEDS_ADULT_SHARE + (1 - NEEDS_ADULT_SHARE) * Math.max(0, childWardrobeFactor);
  const wealthFactor = ordinaryShare + (1 - ordinaryShare) * Math.max(0, poorWardrobeFactor);
  return ageFactor * wealthFactor;
}

/**
 * Wardrobes a person wears out in a year, before the climate: the wool part counted in wool wardrobes
 * and the linen part in the lighter linen ones (docs/plan/wardrobe-fibre-mix.md §3.2), an adult of an
 * ordinary household's times getWardrobePersonFactor().
 */
export function getWardrobesPerPersonYear(): { wool: number; linen: number; total: number } {
  const { woolWardrobesPerAdultYear, linenWardrobesPerAdultYear } = getMarketSettings();
  const factor = getWardrobePersonFactor();
  const wool = Math.max(0, woolWardrobesPerAdultYear) * factor;
  const linen = Math.max(0, linenWardrobesPerAdultYear) * factor;
  return { wool, linen, total: wool + linen };
}
