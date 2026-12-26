import { type HistoricalPeriod, isHistoricalPeriod } from "@/types/historicalPeriod";

/** How the wheat of a time grew. */
export interface WheatHabit {
  /** Mean height of the tops of the ears above the soil, metres. */
  height: number;
  /** Tall, weak straw goes down in patches before the harvest. */
  lodges: boolean;
  /** Flowers among the corn. */
  weeds: boolean;
}

const LANDRACE: WheatHabit = { height: 1.6, lodges: true, weeds: true };

/**
 * Wheat by historical period; the sources are in docs/plan/ce-meshless-wheat-field.md §2. Landraces commonly reached
 * 1.6 m, still so about 1800, though the tallest and weakest lines were being weeded out from the middle of the 18th
 * century. The seedsmen's Squareheads Master of the 1860s stood at about 1.3 m and Yeoman of 1916 at about 1.1 m. Dwarfing
 * genes brought 0.8-0.85 m from the 1970s. Assumptions: antiquity as the middle ages, the values between two sources, and
 * that weedkillers, from the 1940s on, leave no flowers.
 */
export const WHEAT_BY_PERIOD: Readonly<Record<HistoricalPeriod, WheatHabit>> = {
  classicalAntiquity: LANDRACE,
  lateAntiquity: LANDRACE,
  earlyMedieval: LANDRACE,
  highMedieval: LANDRACE,
  lateMedieval: LANDRACE,
  ageOfExploration: LANDRACE,
  maritimeEra: LANDRACE,
  preIndustrialEra: { height: 1.5, lodges: true, weeds: true },
  steamEra: { height: 1.3, lodges: true, weeds: true },
  industrialChemistryEra: { height: 1.2, lodges: false, weeds: true },
  petroleumEra: { height: 1.1, lodges: false, weeds: true },
  rocketryEra: { height: 0.9, lodges: false, weeds: false }
};

/** The landraces' when the period is unknown. */
export const wheatHabit = (period: string | undefined): WheatHabit =>
  isHistoricalPeriod(period) ? WHEAT_BY_PERIOD[period] : LANDRACE;
