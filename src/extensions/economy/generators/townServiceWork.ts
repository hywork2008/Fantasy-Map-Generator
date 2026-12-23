/**
 * The town's service trades that sell no Good, counted from how often the townspeople use them and a visit's or a
 * load's work (docs/plan/labor-per-good.md §6.3, §10 L5): the laundresses, the barbers, the water carriers and the
 * porters. Each is the people (or the tonnes) times the visits a year times the person-days a visit; the visits come
 * from PER_PERSON_NEEDS and the days from the market settings. The employment ledger counts these in place of the
 * craftsmen times `fmg-craft-service-ratio`, which it keeps only to compare (burgEmploymentComposition.ts).
 * Pure: nothing here changes the world.
 */

import { NEEDS_ADULT_SHARE } from "@/data/perPersonNeeds";
import { getMarketSettings } from "@/simulation/marketSettings";
import { getPerPersonNeeds } from "@/simulation/regionalNeeds";
import { getTownAleTaxedShare } from "@/simulation/townAleSettings";
import { laborPeople } from "./craftScale";
import { WAIN_KG } from "./goodMeasureCatalog";
import type { TownDietForms } from "./grainDietForms";
import { PEOPLE_PER_HEATING_MARKET_LOT } from "./heating";
import type { HeatingLedger } from "./marketTypes";
import { laborPointsForPersonDays } from "./tradeServiceWork";
import { WOOD_KG_PER_LOT } from "./woodRecipeContracts";

/** Kilograms a Coal unit holds (heating.ts `COAL_HEAT_PER_UNIT`: a unit is a tonne). */
const COAL_KG_PER_UNIT = 1_000;

/** A month's service work of a town, in labour points at the population rate. */
export interface TownServiceWork {
  laundry: number;
  barbering: number;
  waterCarrying: number;
  portage: number;
  total: number;
}

/**
 * Kilograms of fuel a resident of the market burned this month, by its heating ledger: the Wood (peat counted as its
 * Wood heat) and the Coal over the people the ledger served. 0 without a ledger.
 */
export function getFuelKgPerResidentMonth(ledger: HeatingLedger | undefined): number {
  const residents = (ledger?.populationLots ?? 0) * PEOPLE_PER_HEATING_MARKET_LOT;
  if (!ledger || !(residents > 0)) return 0;
  const kg =
    Math.max(0, ledger.woodConsumption) * WOOD_KG_PER_LOT + Math.max(0, ledger.coalConsumption) * COAL_KG_PER_UNIT;
  return kg / residents;
}

/**
 * A month's work of a town's laundresses, barbers, water carriers and porters:
 * - laundry: the ordinary households' (`fmg-town-ale-taxed-share`) linen pieces × `laundryOutsourcedShare` ×
 *   `laundryLaborDaysPerPiece`;
 * - barbering: the adults' bleedings and shaves × `barberLaborDaysPerVisit`;
 * - water carrying: `waterCarriedLitersPerPersonDay` × `waterCarryingLaborDaysPer1000L`;
 * - portage: the grain the town ate (`diet`) and the fuel it burned × `portageLaborDaysPerTonne`.
 */
export function getTownServiceWorkPoints(args: {
  populationPoints: number;
  populationRate: number;
  diet?: TownDietForms;
  fuelKgPerPersonMonth?: number;
}): TownServiceWork {
  const settings = getMarketSettings();
  const rate = args.populationRate;
  const people = laborPeople(Math.max(0, args.populationPoints), rate);
  const perMonth = people / 12;
  const needs = getPerPersonNeeds();

  const pieces = perMonth * needs.laundry.amount * getTownAleTaxedShare() * settings.laundryOutsourcedShare;
  const laundry = laborPointsForPersonDays(pieces * settings.laundryLaborDaysPerPiece, rate);

  const visits = perMonth * NEEDS_ADULT_SHARE * (needs.bloodletting.amount + needs.shaving.amount);
  const barbering = laborPointsForPersonDays(visits * settings.barberLaborDaysPerVisit, rate);

  const liters = (people * settings.waterCarriedLitersPerPersonDay * 365) / 12;
  const waterCarrying = laborPointsForPersonDays((liters / 1000) * settings.waterCarryingLaborDaysPer1000L, rate);

  const grainKg = args.diet ? Math.max(0, args.diet.millBread + args.diet.quernBread + args.diet.pottage) * WAIN_KG : 0;
  const fuelKg = people * Math.max(0, args.fuelKgPerPersonMonth ?? 0);
  const portage = laborPointsForPersonDays(((grainKg + fuelKg) / 1000) * settings.portageLaborDaysPerTonne, rate);

  return { laundry, barbering, waterCarrying, portage, total: laundry + barbering + waterCarrying + portage };
}
