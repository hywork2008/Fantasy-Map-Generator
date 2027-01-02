import { mapSetting, type WorldContext } from "@/extensions/hostCore";
import type { Burg } from "@/extensions/hostTypes";
import { waterborneDeathRatePerYear } from "@/generators/waterborneMortality";
import { actualUrbanPeople } from "./urbanWater/waterMath";

/**
 * The births great towns fell short of their deaths, water-borne disease apart: servants and
 * journeymen who never married, and the infants and newcomers lost to crowding. Towns lived on
 * migrants who made it good, so this exists only where the map moves people ("megacity").
 * docs/plan/megacity-food-import-economy.md §4.8.
 */

/** Towns under this size kept their numbers: parish registers show no burial surplus there. */
const DECREASE_START_PEOPLE = 10_000;
const DECREASE_FULL_PEOPLE = 250_000;
/**
 * calibration TBD — with the water-borne deaths (0.1-0.45%) towns of 10,000 and more lose about
 * 0.5% a year and the largest about 1%: de Vries assumes 0.5% for all of them, Wrigley about 1%
 * for London. Both are early modern; 1300-1500 is unknown.
 */
const DECREASE_MAX_RATE = 0.005;

/** Yearly shortfall of births, as a share of a town's people. */
export function birthDeficitRatePerYear(people: number): number {
  if (!(people > DECREASE_START_PEOPLE)) return 0;
  const size = Math.log(people / DECREASE_START_PEOPLE) / Math.log(DECREASE_FULL_PEOPLE / DECREASE_START_PEOPLE);
  return DECREASE_MAX_RATE * Math.min(1, size);
}

/** Writes the year's `Burg.birthDeficitRate`, or removes it where nobody migrates to make it good. */
export function writeBirthDeficit(world: Readonly<WorldContext>, burg: Burg): void {
  const rate =
    mapSetting("ruralUrbanMigration") === "megacity"
      ? birthDeficitRatePerYear(actualUrbanPeople(burg, world.populationRate, world.urbanization))
      : 0;
  if (rate > 0) burg.birthDeficitRate = rate;
  else delete burg.birthDeficitRate;
}

/** Share of a town's places that fall vacant in a year because its dead are not replaced by births. */
export function vacancyRatePerYear(burg: Pick<Burg, "birthDeficitRate" | "waterSecurity">): number {
  return (burg.birthDeficitRate ?? 0) + waterborneDeathRatePerYear(burg.waterSecurity);
}
