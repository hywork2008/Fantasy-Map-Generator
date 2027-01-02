/**
 * Yearly deaths from water-borne disease in a town, from its drinking-water score
 * (`Burg.waterSecurity`, 0-100).
 *
 * Dysentery, typhoid and paratyphoid before 1830, cholera as well after. Only these: the rest of
 * the early modern towns' natural decrease (0.5-1% a year, all causes and low births together)
 * is not water and must not be folded in here.
 * Sources and the reasoning behind the figures: docs/data/urban-water-mortality-historical/README.md §4-5.
 */

import { pow } from "@/simulation/deterministicMath";

/** From this score on, water kills nobody. Only treated water (steam era on) reaches it. */
const WATER_SAFE_SCORE = 80;
/** Yearly death rate at score 0. Paris lost 2.5-3% of its people to cholera in 1832. */
const COLLAPSED_WATER_DEATH_RATE = 0.03;
/**
 * Fourth power: a great river city of 1300-1800 (score about 30-35) loses 0.3-0.5% a year and a
 * middling supply (50-55) under 0.1%, without a score where the risk suddenly ends.
 * The sources bound this rate but do not measure it.
 */
const WATER_PRESSURE_EXPONENT = 4;

/** Share of the town's people who die of water-borne disease in a year; 0 without a score (Economy off). */
export function waterborneDeathRatePerYear(waterSecurity: number | undefined): number {
  if (typeof waterSecurity !== "number" || !Number.isFinite(waterSecurity)) return 0;
  const pressure = Math.min(1, Math.max(0, (WATER_SAFE_SCORE - waterSecurity) / WATER_SAFE_SCORE));
  return COLLAPSED_WATER_DEATH_RATE * pow(pressure, WATER_PRESSURE_EXPONENT);
}
