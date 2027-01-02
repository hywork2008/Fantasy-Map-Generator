/**
 * Litres a year of a female in milk. A cow's 500 L is about the 100 gallons of England in 1318-50, and a ewe and a goat
 * give a tenth and 18 hundredths of a cow (DeWitte and Slavin 2013; Walter of Henley too set twenty ewes against two
 * cows). They stood at 75 and 150 L, and sheep gave as much milk a person as the cattle
 * (docs/analytics/farm-cheese-20270102.md).
 */
export const ANNUAL_LITERS_PER_LACTATING_FEMALE: Readonly<Record<string, number>> = {
  Cattle: 500,
  Goats: 90,
  Sheep: 50
};

/** The breeding cohort includes both sexes and females outside lactation. */
export const LACTATING_SHARE_OF_BREEDING_COHORT = 0.375;

/** Months of the year in milk, spring to autumn, 1-based and inclusive (Central-European baseline). */
export const LACTATION_MONTHS = { first: 3, last: 10 } as const;

/**
 * Adult days a year to milk one female, by hand, twice a day through the lactation months
 * (docs/analytics/rural-slack-20270101.md §10). A cow takes 0.5 hour a day (0.5-0.67 hour in early modern England,
 * "Microhistory and Women's Time Use", Past & Present), 245 days at 10.5 hours. A ewe takes 1/40 hour a milking, the
 * quick end of the 20-40 ewes an hour of the Tetra Pak Dairy Processing Handbook; a goat twice a ewe for nearly twice her
 * milk (provisional). Cheese and butter are not counted here: Cheese is the towns' craft in this model.
 */
export const MILKING_DAYS_PER_LACTATING_FEMALE: Readonly<Record<string, number>> = {
  Cattle: 11.7,
  Goats: 2.4,
  Sheep: 1.2
};
