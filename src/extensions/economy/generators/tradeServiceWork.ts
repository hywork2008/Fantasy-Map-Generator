/**
 * The town work that makes no Good, counted from what the townspeople eat, drink and wear out
 * (docs/plan/labor-per-good.md §8 items 2 and 4, §10 L4): the bakers' baking and selling of the
 * town's bread, the alewives' and coopers' selling and carting of the ale and casks the town made,
 * and the old-clothes dealers' and cobblers' mending. The selling and carting are kept apart from
 * the making (the goods' lot labour) so the services can be tuned by themselves (§8 item 4).
 * Pure: the production cycle records the points (production-generator.ts recordCarcassAndBreadWork).
 */

import { getMarketSettings } from "@/simulation/marketSettings";
import { CRAFT_WORK_DAYS_PER_MONTH, laborPointsForLots } from "./craftDemandCalibration";
import { laborPeople } from "./craftScale";
import { GOOD_MEASURES, WAIN_KG } from "./goodMeasureCatalog";
import type { TownDietForms } from "./grainDietForms";
import { getWardrobesPerPersonYear } from "./wardrobeNeeds";

/** Labour points at the population rate for a month's person-days of work. */
export function laborPointsForPersonDays(days: number, populationRate: number): number {
  return Math.max(0, days) / CRAFT_WORK_DAYS_PER_MONTH / Math.max(1, populationRate);
}

/**
 * The bakers' labour points on a town's bread of the month: the baking of all of it, by the Bread
 * lot's labour, and the selling of the bread of the mills' flour (`breadSellingLaborDaysPer100Kg`).
 * The bread of the households' own quern flour is baked for them, not sold. A kilogram of bread grain
 * counts as a kilogram of bread, as the Bread lot of 20 loaves does.
 */
export function getTownBreadWorkPoints(diet: TownDietForms | undefined, populationRate: number): number {
  if (!diet) return 0;
  const bakedKg = Math.max(0, diet.millBread + diet.quernBread) * WAIN_KG;
  const soldKg = Math.max(0, diet.millBread) * WAIN_KG;
  const breadLotKg = GOOD_MEASURES.Bread?.kg || 20;
  const baking = laborPointsForLots("Bread", bakedKg / breadLotKg, populationRate);
  const selling = laborPointsForPersonDays(
    (soldKg / 100) * getMarketSettings().breadSellingLaborDaysPer100Kg,
    populationRate
  );
  return baking + selling;
}

/**
 * Labour points to sell the town's ale of the month by the tun (`aleSellingLaborDaysPer1000L`) and
 * to sell and cart its casks (`barrelSellingLaborDaysPerBarrel`), counted on what the town made.
 */
export function getDrinkSellingWorkPoints(
  beerLots: number,
  barrelLots: number,
  populationRate: number
): { brewing: number; cooperage: number } {
  const settings = getMarketSettings();
  const beerLiters = GOOD_MEASURES.Beer?.liters || 1000;
  return {
    brewing: laborPointsForPersonDays(
      ((Math.max(0, beerLots) * beerLiters) / 1000) * settings.aleSellingLaborDaysPer1000L,
      populationRate
    ),
    cooperage: laborPointsForPersonDays(
      Math.max(0, barrelLots) * settings.barrelSellingLaborDaysPerBarrel,
      populationRate
    )
  };
}

/**
 * Labour points a month of the old-clothes dealers' and menders' work on a town's wardrobes
 * (`clothesMendingLaborDaysPerWardrobe`, a linen wardrobe by its weight against a wool one, as the
 * tailoring) and of the cobblers' on its shoes (`shoeMendingLaborDaysPerPair`), for the town's people
 * at the wardrobes and pairs they wear out in a year. The country households mend their own.
 */
export function getTownMendingWorkPoints(
  populationPoints: number,
  populationRate: number
): { textiles: number; leather: number } {
  const settings = getMarketSettings();
  const people = laborPeople(populationPoints, populationRate);
  const woolKg = GOOD_MEASURES["Wool Garments"]?.kg || 1;
  const linenKg = GOOD_MEASURES["Linen Garments"]?.kg ?? woolKg;
  const wardrobes = getWardrobesPerPersonYear();
  const woolWardrobes = wardrobes.wool + wardrobes.linen * (linenKg / woolKg);
  const perMonth = people / 12;
  return {
    textiles: laborPointsForPersonDays(
      perMonth * woolWardrobes * settings.clothesMendingLaborDaysPerWardrobe,
      populationRate
    ),
    leather: laborPointsForPersonDays(
      perMonth * Math.max(0, settings.footwearPairsPerPerson) * settings.shoeMendingLaborDaysPerPair,
      populationRate
    )
  };
}
