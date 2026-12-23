import { worldContext } from "@/extensions/hostCore";
import { getEconomyRegionProfile } from "@/simulation/economyRegion";
import { ECONOMY_REGION_DATA } from "@/simulation/economyRegionData";
import { goodInRole } from "@/simulation/regionGoodRoles";
import { getBrewingGrains } from "./cropAcreageShares";

/** Drinks brewed from grain in tuns of 1,000 L, which the towns drink by the month. */
export const BREWED_DRINKS = ["Beer", "Sake"] as const;
export type BrewedDrink = (typeof BREWED_DRINKS)[number];

export function isBrewedDrink(name: string): name is BrewedDrink {
  return (BREWED_DRINKS as readonly string[]).includes(name);
}

/** The drink the ale targets (`townAle`) count: Beer, or what the region brews in its place. */
export function getMainBrewedDrink(): BrewedDrink {
  const drink = goodInRole("Beer");
  if (!isBrewedDrink(drink)) throw new Error(`${drink} is no brewed drink`);
  return drink;
}

/** Litres an adult of the towns drinks a year of a drink that came beside the main one; 0 before its time. */
export function getLaterDrinkLiters(name: BrewedDrink): number {
  const later = ECONOMY_REGION_DATA[getEconomyRegionProfile()].laterDrinks?.[name];
  const period = worldContext.options?.historicalPeriod;
  return (period && later?.litersPerAdult[period]) || 0;
}

/** The crops the markets buy for their brewers: the main drink's, and those of the drinks that came beside it. */
export function getBrewersGrains(): ReadonlySet<string> {
  const later = ECONOMY_REGION_DATA[getEconomyRegionProfile()].laterDrinks;
  const added = BREWED_DRINKS.filter(name => getLaterDrinkLiters(name) > 0).flatMap(
    name => later?.[name]?.grains ?? []
  );
  return added.length ? new Set([...getBrewingGrains(), ...added]) : getBrewingGrains();
}

/** The brewed drinks the live map's towns drink now. */
export function getDrunkBrewedDrinks(): BrewedDrink[] {
  const main = getMainBrewedDrink();
  return BREWED_DRINKS.filter(name => name === main || getLaterDrinkLiters(name) > 0);
}
