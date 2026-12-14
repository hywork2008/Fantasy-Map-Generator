/**
 * Generation Settings "Historical period" values, oldest first. Single source for the option's
 * type and ordering (docs/plan/classical-antiquity-historical-period.md §4). Older periods are
 * added at the front, so compare by index rather than by position constants.
 */
export const HISTORICAL_PERIODS = [
  "classicalAntiquity",
  "lateAntiquity",
  "earlyMedieval",
  "highMedieval",
  "lateMedieval",
  "ageOfExploration",
  "maritimeEra",
  "preIndustrialEra",
  "steamEra",
  "industrialChemistryEra",
  "petroleumEra",
  "rocketryEra"
] as const;

export type HistoricalPeriod = (typeof HISTORICAL_PERIODS)[number];

export function isHistoricalPeriod(value: unknown): value is HistoricalPeriod {
  return typeof value === "string" && (HISTORICAL_PERIODS as readonly string[]).includes(value);
}

/** Position in HISTORICAL_PERIODS; -1 for unknown values. */
export function historicalPeriodIndex(period: string | undefined): number {
  return period === undefined ? -1 : (HISTORICAL_PERIODS as readonly string[]).indexOf(period);
}

/**
 * The years a period covers, for the map's starting year (Generation Settings "Year and era"). The
 * medieval and early modern ranges are the option labels'; the later ones follow
 * docs/plan/child-labour-history.md §3 (maritime 1600-1750, pre-industrial 1750-1830, steam
 * 1830-1880) and then 1880-1910, 1910-1950 and 1950-2000. Classical Antiquity starts at year 1: the
 * map's year is not negative.
 */
export const HISTORICAL_PERIOD_YEARS: Readonly<Record<HistoricalPeriod, readonly [number, number]>> = {
  classicalAntiquity: [1, 250],
  lateAntiquity: [250, 500],
  earlyMedieval: [500, 1000],
  highMedieval: [1000, 1300],
  lateMedieval: [1300, 1500],
  ageOfExploration: [1450, 1600],
  maritimeEra: [1600, 1750],
  preIndustrialEra: [1750, 1830],
  steamEra: [1830, 1880],
  industrialChemistryEra: [1880, 1910],
  petroleumEra: [1910, 1950],
  rocketryEra: [1950, 2000]
};
