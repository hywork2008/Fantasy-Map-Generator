/**
 * Arms kept in peace against war (docs/plan/arms-stockpile.md): the State armoury holds arms for its soldiers, the
 * households keep the militia's, and both replace what wears out over the arms' lifetime. Every amount follows the
 * Simulation settings `armsKgPerSoldier`, `militiaArmsKgPerPerson`, `armsLifetimeYears` and `armsBuildUpYears`.
 */
import { getMarketSettings } from "@/simulation/marketSettings";

/** Kilograms of iron in a set of Arms: the recipe's half tonne of Iron Ingot. */
export const ARMS_KG_PER_SET = 500;

const MONTHS_PER_YEAR = 12;

/** Sets of Arms the State armoury keeps for one soldier (display people, not population points). */
export function getArmsSetsPerSoldier(): number {
  return Math.max(0, getMarketSettings().armsKgPerSoldier) / ARMS_KG_PER_SET;
}

/** Share of an arms stockpile worn out and replaced each month. */
export function getArmsMonthlyReplacementShare(): number {
  return 1 / (Math.max(1, getMarketSettings().armsLifetimeYears) * MONTHS_PER_YEAR);
}

/** Share of an armoury's target a State may newly order each month while the armoury lacks arms. */
export function getArmsMonthlyBuildUpShare(): number {
  return 1 / (Math.max(1, getMarketSettings().armsBuildUpYears) * MONTHS_PER_YEAR);
}

/** Sets of militia Arms a person, town or country, replaces a year. */
export function getMilitiaArmsAnnualSetsPerPerson(): number {
  const { militiaArmsKgPerPerson, armsLifetimeYears } = getMarketSettings();
  return Math.max(0, militiaArmsKgPerPerson) / ARMS_KG_PER_SET / Math.max(1, armsLifetimeYears);
}

/** Share of the cavalry's harness worn out and replaced each month (setting `harnessLifetimeYears`). */
export function getHarnessMonthlyReplacementShare(): number {
  return 1 / (Math.max(1, getMarketSettings().harnessLifetimeYears) * MONTHS_PER_YEAR);
}

/**
 * Sets of harness in a lot of Harnesses: the calibrated workshop takes 54 person-months a lot
 * (craftDemandCalibration.ts), about two weeks a set, and a lot is worth 10, a tenth of a set's
 * worth for each set. A rider needs one set, a convoy horse one (port-freight-queue-and-warehouses.md
 * §10.18). The State's mounted demand used to count a lot per thousand riders.
 */
export const HARNESS_SETS_PER_LOT = 100;

/** Lots of Harnesses a horse wears out a year: a set over its lifetime (setting `harnessLifetimeYears`). */
export function getHarnessAnnualLotsPerHorse(): number {
  return 1 / Math.max(1, getMarketSettings().harnessLifetimeYears) / HARNESS_SETS_PER_LOT;
}
