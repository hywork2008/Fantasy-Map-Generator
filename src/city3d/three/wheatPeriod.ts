import { type HistoricalPeriod, isHistoricalPeriod } from "@/types/historicalPeriod";

/** Flowers among the corn, in the order of their plants in the manifest. */
export const WEED_KINDS = ["poppy", "cornflower", "corncockle"] as const;
export type WeedKind = (typeof WEED_KINDS)[number];

/** How the wheat of a time grew. */
export interface WheatHabit {
  /** Mean height of the tops of the ears above the soil, metres. */
  height: number;
  /** Tall, weak straw goes down in patches before the harvest. */
  lodges: boolean;
  /** Flowers among the corn, as shares of the most there ever were. */
  weeds: Readonly<Record<WeedKind, number>>;
}

const UNWEEDED = { poppy: 1, cornflower: 1, corncockle: 1 };
const LANDRACE: WheatHabit = { height: 1.6, lodges: true, weeds: UNWEEDED };

/**
 * Wheat by historical period; the sources are in docs/plan/ce-meshless-wheat-field.md §2. Landraces commonly reached
 * 1.6 m, still so about 1800, though the tallest and weakest lines were being weeded out from the middle of the 18th
 * century. The seedsmen's Squareheads Master of the 1860s stood at about 1.3 m and Yeoman of 1916 at about 1.1 m. Dwarfing
 * genes brought 0.8-0.85 m from the 1970s. Assumptions: antiquity as the middle ages, and the values between two sources.
 *
 * Sources give the course of the weeds, not amounts, which are chosen by eye: better cleaned seed, from the end of the
 * 19th century, told on the corncockle first, whose seed is sown with the corn; weedkillers left hardly any flowers.
 */
export const WHEAT_BY_PERIOD: Readonly<Record<HistoricalPeriod, WheatHabit>> = {
  classicalAntiquity: LANDRACE,
  lateAntiquity: LANDRACE,
  earlyMedieval: LANDRACE,
  highMedieval: LANDRACE,
  lateMedieval: LANDRACE,
  ageOfExploration: LANDRACE,
  maritimeEra: LANDRACE,
  preIndustrialEra: { height: 1.5, lodges: true, weeds: UNWEEDED },
  steamEra: { height: 1.3, lodges: true, weeds: UNWEEDED },
  industrialChemistryEra: { height: 1.2, lodges: false, weeds: UNWEEDED },
  petroleumEra: { height: 1.1, lodges: false, weeds: { poppy: 0.9, cornflower: 0.7, corncockle: 0.25 } },
  rocketryEra: { height: 0.9, lodges: false, weeds: { poppy: 0.03, cornflower: 0.01, corncockle: 0 } }
};

/** The landraces' when the period is unknown. */
export const wheatHabit = (period: string | undefined): WheatHabit =>
  isHistoricalPeriod(period) ? WHEAT_BY_PERIOD[period] : LANDRACE;
