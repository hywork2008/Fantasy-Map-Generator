/**
 * The rules on home querns and the bread share of a crop, which both the diet forms and the mill plans read.
 */

import { getEconomyRegionProfile } from "@/simulation/economyRegion";
import { ECONOMY_REGION_DATA } from "@/simulation/economyRegionData";
import { getMarketSettings } from "@/simulation/marketSettings";
import { getTownRightOwner } from "./rightsOwnership";

/**
 * Share of each staple crop a household would eat as bread rather than pottage (§7.1, decision 2).
 * A property of the crop, not a calibration value, so it is not a setting.
 */
export const CROP_BREAD_SHARE: Readonly<Record<string, number>> = {
  Wheat: 1,
  Rye: 1,
  Spelt: 1,
  Barley: 0.6,
  Oats: 0.2,
  Millet: 0.2,
  Buckwheat: 0.2,
  Maize: 0.3,
  Rice: 0,
  Peas: 0,
  "Broad Beans": 0,
  Lentils: 0,
  Chickpeas: 0,
  Soybeans: 0,
  Turnips: 0,
  Potatoes: 0
};

/**
 * A crop's bread share; a crop the table does not know counts as bread grain, as every crop was milled before.
 * 0 for every crop where the economy region eats no bread.
 */
export function breadShareOfCrop(name: string | undefined): number {
  if (ECONOMY_REGION_DATA[getEconomyRegionProfile()].eatsBread === false) return 0;
  return name === undefined ? 1 : (CROP_BREAD_SHARE[name] ?? 1);
}

/**
 * Share of the bread they want that households grind at home where a mill grinds (grain-milling-methods.md §14,
 * option A): `homeQuernShare`, times `handQuernSuppressedShare` where querns are forbidden.
 */
export function homeQuernShare(quernsForbidden: boolean): number {
  const settings = getMarketSettings();
  const clamp = (value: number) => Math.max(0, Math.min(1, value));
  const share = clamp(settings.homeQuernShare);
  return quernsForbidden ? share * clamp(settings.handQuernSuppressedShare) : share;
}

/**
 * Whether querns would be forbidden in a town, or the countryside of the market it leads, once its mills are built
 * (§14): the rule of `openQuernRule` with the mills taken as built, for planning them.
 */
export function lordWouldForbidQuerns(burgId: number | undefined): boolean {
  const mode = getMarketSettings().handQuernSuppression;
  if (mode === "off") return false;
  if (mode === "all") return true;
  return burgId === undefined || getTownRightOwner("mill", burgId)?.kind !== "burg";
}
