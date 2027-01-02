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

/** People in a household where the servants were counted (docs/analytics/craft-needs-n3-20261217.md §3). */
const SERVANT_HOUSEHOLD_PEOPLE = 4.5;
/** Servants in a household that kept any: New Romney 1381, 135 in 87 households (per-person-needs.md §5.4). */
const SERVANTS_PER_KEEPING_HOUSEHOLD = 1.55;
/**
 * Households with servants among those not poor: 22% of all in New Romney over the 40% who are not poor
 * (labor-per-good.md §10.12).
 */
const SERVANT_KEEPING_SHARE = 0.55;
/**
 * Servants who do the household's own care: the maids among the servants of Paris 1292 (199 of 299,
 * per-person-needs.md §5.4). Provisional: it takes every maid for a house servant and no man.
 */
const SERVANT_HOUSEHOLD_CARE_SHARE = 199 / 299;
/** People in a parish and its clergy, England 1291 and 1377-81 (per-person-needs.md §5.4). */
const PARISH_PEOPLE = 490;
const CLERGY_PER_PARISH = 3;
/** Monks, friars and nuns to a person, England c.1290 (per-person-needs.md §5.4). */
const RELIGIOUS_PER_PERSON = 5.3 / 1000;

/** The servants and clergy of a town, in population points. They live by the year, not by the visit. */
export interface TownResidentService {
  servants: number;
  /** The servants who do household care in place of the household's own adults. */
  servantsInCare: number;
  clergy: number;
}

/**
 * A town's servants and clergy (labor-per-good.md §11, L6). The servants are adults only: the poll tax of 1381 that
 * counts them left out those under 15, the age at which the model's children become adults (CHILD_COHORT_YEARS).
 */
export function getTownResidentService(populationPoints: number): TownResidentService {
  const people = Math.max(0, populationPoints);
  const keepingHouseholds = (people / SERVANT_HOUSEHOLD_PEOPLE) * getTownAleTaxedShare() * SERVANT_KEEPING_SHARE;
  const servants = keepingHouseholds * SERVANTS_PER_KEEPING_HOUSEHOLD;
  return {
    servants,
    servantsInCare: servants * SERVANT_HOUSEHOLD_CARE_SHARE,
    clergy: people * (CLERGY_PER_PARISH / PARISH_PEOPLE + RELIGIOUS_PER_PERSON)
  };
}

/** A month's service work of a town, in labour points at the population rate. */
export interface TownServiceWork {
  laundry: number;
  barbering: number;
  waterCarrying: number;
  /** Carrying the grain and the fuel. */
  portage: number;
  /** Carrying the trade goods and the building materials. */
  freight: number;
  /** Selling wine, cider, perry and mead. */
  drinkSelling: number;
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
 * - portage: the grain the town ate (`diet`) and the fuel it burned × `portageLaborDaysPerTonne`;
 * - freight: the town's part of its market's trade goods and building materials × the same;
 * - drink selling: its part of the wine, cider, perry and mead drunk × `aleSellingLaborDaysPer1000L`, as the ale.
 */
export function getTownServiceWorkPoints(args: {
  populationPoints: number;
  populationRate: number;
  diet?: TownDietForms;
  fuelKgPerPersonMonth?: number;
  /** Trade goods and building materials of a month, kilograms (townHaulageLedger.ts). */
  freightKg?: number;
  drinkLiters?: number;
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

  const freightTonnes = Math.max(0, args.freightKg ?? 0) / 1000;
  const freight = laborPointsForPersonDays(freightTonnes * settings.portageLaborDaysPerTonne, rate);
  const soldDrink = Math.max(0, args.drinkLiters ?? 0) / 1000;
  const drinkSelling = laborPointsForPersonDays(soldDrink * settings.aleSellingLaborDaysPer1000L, rate);

  const total = laundry + barbering + waterCarrying + portage + freight + drinkSelling;
  return { laundry, barbering, waterCarrying, portage, freight, drinkSelling, total };
}
