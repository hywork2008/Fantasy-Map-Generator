/**
 * The gun a map's soldiers carry and what each of them takes of it (docs/plan/technology-path-japan.md §4.5). Europe's
 * amounts are still a set for each population point (docs/plan/arms-stockpile.md §6); a region with `firearms` in its
 * data counts its guns, powder and shot a soldier.
 */

import { getWorldContext } from "@/extensions/economy/economyContext";
import { getEconomyRegionProfile } from "@/simulation/economyRegion";
import { ECONOMY_REGION_DATA } from "@/simulation/economyRegionData";
import { historicalPeriodIndex } from "@/types/historicalPeriod";
import { GUNPOWDER_BARREL_KG } from "./gunpowderRecipe";
import { MEDIEVAL_ARMOUR_GOOD_NAMES } from "./medievalArmourContracts";

/** Guns in a lot of Muskets or Matchlocks: 500 kg (goodMeasureCatalog.ts). */
export const GUNS_PER_LOT = 100;
/** Kilograms of shot in a lot of Bullets. */
const SHOT_KG_PER_LOT = 1000;

/** Every gun good a soldier may carry, by region and time. */
const SINGLE_ARMS: ReadonlySet<string> = new Set(MEDIEVAL_ARMOUR_GOOD_NAMES);

export const FIREARM_GOOD_NAMES = ["Muskets", "Matchlock"] as const;
export type FirearmGoodName = (typeof FIREARM_GOOD_NAMES)[number];

export function isFirearmGood(name: string | undefined): name is FirearmGoodName {
  return (FIREARM_GOOD_NAMES as readonly (string | undefined)[]).includes(name);
}

/**
 * Goods nobody but a State (or a merchant for one) buys, so a town makes them to order only. With no demand row they
 * were made as long as they paid: the month guns came to Japan its towns made 16,400 matchlocks and 108 cannon no one
 * had asked for, and the markets bought them all (docs/analytics/japan-fifth-year-20261225.md).
 * The single swords, bows and pieces of armour (medievalArmourContracts.ts) have no share of the military demand, and
 * nobody bought one in three years on four maps (docs/plan/overstock-investigation-tasks.md §2).
 */
export function isMadeToOrder(name: string | undefined): boolean {
  return isFirearmGood(name) || name === "Artillery" || (name !== undefined && SINGLE_ARMS.has(name));
}

const getRegionFirearms = () => ECONOMY_REGION_DATA[getEconomyRegionProfile()].firearms;

/** The gun the live map's States order: Muskets, or the region's own until Muskets came there. */
export function getFirearmGoodName(): FirearmGoodName {
  const own = getRegionFirearms();
  if (!own) return "Muskets";
  const period = historicalPeriodIndex(getWorldContext().options?.historicalPeriod);
  return period < historicalPeriodIndex(own.until) ? own.good : "Muskets";
}

const getPopulationRate = () => Math.max(1, getWorldContext().populationRate || 1);

/** Lots of guns for each population point of gunners. */
export function getFirearmLotsPerPoint(): number {
  return getRegionFirearms() ? getPopulationRate() / GUNS_PER_LOT : 1;
}

/** Barrels of powder and lots of shot a year for each population point of gunners; undefined where they are not by the soldier. */
export function getFirearmAmmunitionPerPoint(): { powder: number; shot: number } | undefined {
  const own = getRegionFirearms();
  if (!own) return undefined;
  const people = getPopulationRate();
  return {
    powder: (people * own.powderKgPerSoldierYear) / GUNPOWDER_BARREL_KG,
    shot: (people * own.shotKgPerSoldierYear) / SHOT_KG_PER_LOT
  };
}
