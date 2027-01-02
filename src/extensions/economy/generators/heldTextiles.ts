/**
 * The bedding and clothes a town's households hold, as a share of the full set they need (`Burg.householdTextiles`,
 * docs/plan/living-shortfall-penalties.md §3.2). A blanket lasts years, so a month without buying does not make a town
 * cold: the set wears thin over the years nothing is bought, and is bought back once the purse allows. Farm families
 * make and buy theirs from the market's one rural purse and are not counted here (§3.6).
 */
import type { Burg } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { getMarketSettings } from "@/simulation/marketSettings";
import { getBlanketReplacementYears } from "./textileHouseholdPolicy";

export type HeldTextileKind = "blankets" | "clothes";
/** One month's steady replacement need and what was bought, in the same lots. */
export type HeldTextileMonth = { need: number; bought: number };

/**
 * A month's growth above this is not births but people arriving, a Fast-Forward or an edited town: they bring their
 * own things, so the share stays as it was.
 */
const BIRTHS_GROWTH_LIMIT = 0.1;

const unit = (value: number) => Math.max(0, Math.min(1, value));

function lifetimeMonths(kind: HeldTextileKind): number {
  return Math.max(
    1,
    kind === "blankets" ? getBlanketReplacementYears() * 12 : getMarketSettings().clothesLifetimeMonths
  );
}

/** The share of the full set the town holds; 1 for a town never settled (a new map, an old save). */
export function getHeldTextileShare(burg: Burg, kind: HeldTextileKind): number {
  return unit(burg.householdTextiles?.[kind] ?? 1);
}

/**
 * What the town wants this month over its steady replacement need: the wear of what it holds and a part of what is
 * missing. 1 with a full set, whatever the settings.
 */
export function getHeldTextileWant(burg: Burg, kind: HeldTextileKind): number {
  const held = getHeldTextileShare(burg, kind);
  if (held >= 1) return 1;
  const { blanketRestoreMonths, clothesRestoreMonths } = getMarketSettings();
  const restore = Math.max(1, kind === "blankets" ? blanketRestoreMonths : clothesRestoreMonths);
  return held + ((1 - held) * lifetimeMonths(kind)) / restore;
}

/** Wears the town's set by a month and adds what it bought. A kind left out (not in the catalogue) keeps its share. */
export function settleHeldTextiles(burg: Burg, months: Partial<Record<HeldTextileKind, HeldTextileMonth>>): void {
  const population = Math.max(0, burg.population ?? 0);
  const before = burg.householdTextiles?.population ?? population;
  const growth = before > 0 ? population / before - 1 : 0;
  // The children born share out what the town had.
  const spread = growth > 0 && growth <= BIRTHS_GROWTH_LIMIT ? 1 / (1 + growth) : 1;
  const next = (kind: HeldTextileKind) => {
    const held = getHeldTextileShare(burg, kind);
    const month = months[kind];
    if (!month || !(month.need > 0)) return held;
    const life = lifetimeMonths(kind);
    return rn(unit(held * spread * (1 - 1 / life) + month.bought / month.need / life), 6);
  };
  burg.householdTextiles = { blankets: next("blankets"), clothes: next("clothes"), population };
}

/**
 * The share of a town's warmth lost for want of bedding and of clothes (0 to 1 each). Nothing is lost while the town
 * holds `heldTextileHarmShare` of the set: poor households made do with straw and old clothes (§3.3).
 */
export function getHeldTextileColdLoss(burg: Burg): { blankets: number; clothes: number } {
  const { heldTextileHarmShare, blanketColdWeight, clothesColdWeight } = getMarketSettings();
  const loss = (kind: HeldTextileKind, weight: number) =>
    heldTextileHarmShare > 0
      ? unit(weight) * unit((heldTextileHarmShare - getHeldTextileShare(burg, kind)) / heldTextileHarmShare)
      : 0;
  return { blankets: loss("blankets", blanketColdWeight), clothes: loss("clothes", clothesColdWeight) };
}
