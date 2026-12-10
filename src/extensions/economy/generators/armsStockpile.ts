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
