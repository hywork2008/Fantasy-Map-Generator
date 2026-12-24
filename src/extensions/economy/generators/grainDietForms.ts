/**
 * The form the staple grain was eaten in: bread from the mills' flour, bread from grain ground at home on
 * hand querns, or pottage of unground grain (docs/plan/grain-milling-methods.md §4.1, §4.2, §4.7). The
 * quantity of grain is the same in every form (decision 5); the forms differ in the mills, the household's
 * work and, later, the residents' contentment. Quern bread and pottage move no money and no goods: the
 * households buy the grain either way. The record is what a future standard-of-living model reads.
 */

import { rn } from "@/extensions/hostUtils";
import { getRuralStapleShare } from "@/generators/grainRation";
import { getEconomyRegionProfile } from "@/simulation/economyRegion";
import { ECONOMY_REGION_DATA } from "@/simulation/economyRegionData";
import { getMarketSettings } from "@/simulation/marketSettings";
import { WAIN_KG } from "./goodMeasureCatalog";
import type { Good } from "./goods-generator";
import type { FoodLedger } from "./marketTypes";
import { getMillTownIds } from "./millCapacity";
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

/** One town's staple of a month by form, in food ledger units (wains of grain). */
export interface TownDietForms {
  /** The staple the townspeople would eat as bread: their need × `townBreadDietShare`. */
  breadWanted: number;
  /** Bread from the market's Flour. */
  millBread: number;
  /** Bread from grain the households ground on hand querns. */
  quernBread: number;
  /** Grain eaten unground. */
  pottage: number;
  /** Hours the households spent at the querns. */
  quernHours: number;
}

/** The staple eaten in a month by form, in food ledger units (wains of grain). */
export interface DietFormsRecord {
  /** Town staple the townspeople would eat as bread. */
  townBreadWanted: number;
  /** Town staple eaten as bread: the mills' flour and the querns' together. */
  townBread: number;
  /** Of townBread, ground at home on hand querns. */
  townBreadFromQuerns: number;
  /** Hours the town households spent at the querns. */
  townQuernHours: number;
  /** Town staple eaten unground. */
  townPottage: number;
  /** townBreadWanted less townBread, never below 0. */
  townBreadShortfall: number;
  /** Country staple, ale grain left out, the farm families would eat as bread. */
  ruralBreadWanted: number;
  /** Country staple eaten as bread: the village mills' and the querns' together. */
  ruralBread: number;
  /** Of ruralBread, ground at home on hand querns. */
  ruralBreadFromQuerns: number;
  /** Hours the farm households spent at the querns. */
  ruralQuernHours: number;
  /** Flour sacks the village mills ground (grain-milling-methods.md §12.3). */
  villageMillSacks: number;
  /**
   * Village millers that month's grinding kept busy. The rural workforce takes its own count from the planned mills
   * (villageMills.ts getVillageMillersByCell, grain-milling-methods.md §19).
   */
  villageMillers: number;
  /** Country staple, ale grain left out, eaten unground. */
  ruralPottage: number;
  /** ruralBreadWanted less ruralBread, never below 0. */
  ruralBreadShortfall: number;
}

/**
 * The bread share of the market's crops, weighted by the stock of each in its granary. Without crop
 * lots (an old save, or no crop catalogue) the staple counts as wheat.
 */
export function getCropBreadShare(ledger: FoodLedger, goods: readonly Good[]): number {
  let total = 0;
  let bread = 0;
  for (const [goodId, lot] of Object.entries(ledger.stapleCropInventories ?? {})) {
    const units = Math.max(0, lot.age0 + lot.age1 + lot.age2 + (lot.age3 ?? 0));
    if (!(units > 0)) continue;
    const name = goods.find(good => good.i === Number(goodId))?.name;
    total += units;
    bread += units * breadShareOfCrop(name);
  }
  return total > 0 ? bread / total : breadShareOfCrop(undefined);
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

/**
 * Whether each town's lord forbids hand querns this month (§4.2, decision 11). Under `lordMills` that is a
 * town with a mill of its own whose mill right is not the town's own.
 */
export function openQuernRule(): (burgId: number) => boolean {
  const mode = getMarketSettings().handQuernSuppression;
  if (mode === "off") return () => false;
  if (mode === "all") return () => true;
  let millTowns: Set<number> | undefined;
  return burgId => {
    millTowns ??= getMillTownIds();
    return millTowns.has(burgId) && getTownRightOwner("mill", burgId)?.kind !== "burg";
  };
}

/**
 * Splits a town's month of staple into bread and pottage (§4.1, §4.2). The mills' flour is bread. The bread
 * still wanted is ground on querns from the bread crops of the grain the households bought, where the
 * lord allows; where he forbids them, only `handQuernSuppressedShare` of it, ground in secret (decision 11).
 * The rest of the grain is pottage.
 */
export function townDietForms(
  breadWanted: number,
  millBread: number,
  grainEaten: number,
  cropBreadShare: number,
  quernsForbidden: boolean
): TownDietForms {
  const settings = getMarketSettings();
  const grain = Math.max(0, grainEaten);
  const wanted = Math.max(0, breadWanted);
  // Households grind their home share first (§14, option A); of what the mills then leave, only the suppressed
  // share where querns are forbidden.
  const home = wanted * homeQuernShare(quernsForbidden);
  const unmet = Math.max(0, wanted - home - Math.max(0, millBread));
  const allowed = home + (quernsForbidden ? unmet * settings.handQuernSuppressedShare : unmet);
  const quernBread = Math.max(0, Math.min(allowed, grain * Math.max(0, Math.min(1, cropBreadShare))));
  const kgPerHour = Math.max(0.1, settings.handQuernKgPerHour);
  return {
    breadWanted: rn(Math.max(0, breadWanted), 2),
    millBread: rn(Math.max(0, millBread), 2),
    quernBread: rn(quernBread, 2),
    pottage: rn(Math.max(0, grain - quernBread), 2),
    quernHours: rn((quernBread * WAIN_KG) / kgPerHour, 1)
  };
}

/** The countryside's staple of a month by form, in food ledger units (wains of grain), ale grain left out. */
export interface RuralDietForms {
  breadWanted: number;
  /** Bread from grain the village mills ground. */
  millBread: number;
  quernBread: number;
  pottage: number;
  quernHours: number;
}

/**
 * Splits the countryside's month of staple into bread and pottage (grain-milling-methods.md §12.3): the village
 * mills grind as far as they turn, the households grind the rest of the bread they want on querns where the lord
 * allows (only `handQuernSuppressedShare` of it where he forbids them), and eat the rest unground. Only the bread
 * crops of the grain eaten make bread.
 */
export function ruralDietForms(args: {
  ruralNeed: number;
  ruralSupplied: number;
  breadShare: number;
  millWains: number;
  quernsForbidden: boolean;
}): RuralDietForms {
  const settings = getMarketSettings();
  const share = Math.max(0, Math.min(1, args.breadShare));
  const breadWanted = Math.max(0, args.ruralNeed) * getRuralStapleShare() * share;
  const staple = Math.max(0, args.ruralSupplied) * getRuralStapleShare();
  const breadable = Math.min(breadWanted, staple * share);
  // The households grind their home share themselves (§14, option A); the mills take the rest.
  const home = breadWanted * homeQuernShare(args.quernsForbidden);
  const millBread = Math.min(breadable, Math.max(0, args.millWains), breadWanted - home);
  const unmet = Math.max(0, breadWanted - home - millBread);
  const allowed = home + (args.quernsForbidden ? unmet * settings.handQuernSuppressedShare : unmet);
  const quernBread = Math.max(0, Math.min(allowed, breadable - millBread));
  return {
    breadWanted: rn(breadWanted, 2),
    millBread: rn(millBread, 2),
    quernBread: rn(quernBread, 2),
    pottage: rn(Math.max(0, staple - millBread - quernBread), 2),
    quernHours: rn((quernBread * WAIN_KG) / Math.max(0.1, settings.handQuernKgPerHour), 1)
  };
}

export function buildDietFormsRecord(args: {
  towns: readonly TownDietForms[];
  rural: RuralDietForms;
  /** Flour sacks the village mills ground for the bread, and the millers that kept busy. */
  villageMillSacks: number;
  villageMillers: number;
}): DietFormsRecord {
  const sum = (key: keyof TownDietForms) => args.towns.reduce((total, town) => total + town[key], 0);
  const townBreadWanted = sum("breadWanted");
  const townBreadFromQuerns = sum("quernBread");
  const townBread = sum("millBread") + townBreadFromQuerns;
  const rural = args.rural;
  const ruralBread = rural.millBread + rural.quernBread;
  return {
    townBreadWanted: rn(townBreadWanted, 2),
    townBread: rn(townBread, 2),
    townBreadFromQuerns: rn(townBreadFromQuerns, 2),
    townQuernHours: rn(sum("quernHours"), 1),
    townPottage: rn(sum("pottage"), 2),
    townBreadShortfall: rn(Math.max(0, townBreadWanted - townBread), 2),
    ruralBreadWanted: rural.breadWanted,
    ruralBread: rn(ruralBread, 2),
    ruralBreadFromQuerns: rural.quernBread,
    ruralQuernHours: rural.quernHours,
    ruralPottage: rural.pottage,
    ruralBreadShortfall: rn(Math.max(0, rural.breadWanted - ruralBread), 2),
    villageMillSacks: rn(args.villageMillSacks, 2),
    villageMillers: rn(args.villageMillers, 2)
  };
}
