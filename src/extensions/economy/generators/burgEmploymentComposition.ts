import { getMarketById } from "@/extensions/economy/context/trade";
import {
  getBasicEmploymentSummary,
  getConstructionOperations,
  getCraftEmploymentRecords,
  getUrbanPregnancy,
  getWorldContext
} from "@/extensions/economy/economyContext";
import { getBurgDemographics } from "@/extensions/hostCore";
import { rn } from "@/extensions/hostUtils";
import {
  type EconomySourceEra,
  getCraftServiceRatio,
  getEconomySourceEra,
  getEconomySourceTargets
} from "@/simulation/townEmploymentSettings";
import { getStrategicIndustryWorkersByBurg, getTradeWorkersByBurg } from "./basicEmployment";
import { getHousingBacklog, getRequiredDwellings, normalizeConstructionOperation } from "./constructionEmployment";
import { countNamedSeats } from "./constructionHire";
import { type BasicWorkersBreakdown, getBasicWorkersBreakdownByBurg } from "./craftWorkforce";
import { getMeanTownHaulage } from "./townHaulageLedger";
import {
  getFuelKgPerResidentMonth,
  getTownResidentService,
  getTownServiceWorkPoints,
  type TownServiceWork
} from "./townServiceWork";

/**
 * Display-only adult labor ledger for a Burg (employment composition card).
 * Does not mutate simulation state. Every count is in population points (`burg.population`,
 * `burg.demographics`), the unit the workshops' workforce uses (craftWorkforce.ts).
 *
 * The basic industries are read as the workshops' workforce reads them (getBasicWorkersByBurg):
 * quarry crews converted from people to points, mines and smelters shared over their market's towns.
 * Counting quarry crews in people and whole mine crews in their own town put more workers in a town
 * than it had (docs/analytics/town-employment-20261215.md §2). The laundresses, barbers, water carriers and porters
 * are counted from the townspeople's use of them (townServiceWork.ts, docs/plan/labor-per-good.md §10 L5), and the
 * servants and clergy from the households and parishes (L6). Servants who do household care do it in place of the
 * household's own adults, so their number is taken off the unpaid care. Adults left after these are without work.
 * The craftsmen times `fmg-craft-service-ratio` (town-employment-and-poor.md E1) is kept only to compare with them.
 */

/** Share of female adults counted as household care / domestic work (non-market). */
const HOUSEHOLD_CARE_FEMALE_SHARE = 0.5;
/** Share of male adults in household care (small; most market-facing in this model). */
const HOUSEHOLD_CARE_MALE_SHARE = 0.08;
/** Cap care by household count so tiny female cohorts are not over-assigned. */
const CARE_PER_HOUSEHOLD_POINTS = 0.85 / 4.5; // ≈0.189 points per population-point of total pop
/** Extra care points per pregnant adult (already non-market). */
const CARE_PER_PREGNANT = 0.5;

export interface BurgEmploymentComposition {
  burgId: number;
  /** maleAdults + femaleAdults */
  adults: number;
  maleAdults: number;
  femaleAdults: number;
  /** Unpaid domestic / care band, less the care the servants do */
  householdCare: number;
  /** Adults available for market work after household care */
  marketLaborForce: number;
  administration: number;
  mining: number;
  smelting: number;
  quarrying: number;
  construction: number;
  /** The market's trade LaborMarket cohort: a wage and skill index, not counted as workers. */
  trade: number;
  /** The shipbuilding supply LaborMarket cohorts: an index, not counted as workers. */
  strategicIndustry: number;
  /** Craftsmen at work (smoothed workshop labour, craftEmployment.ts). */
  craft: number;
  /** The laundresses, barbers, water carriers and porters the townspeople use (townServiceWork.ts). */
  townServices: TownServiceWork;
  /** Adult servants, those who do household care included (townServiceWork.ts). */
  servants: number;
  /** Parish clergy, monks, friars and nuns (townServiceWork.ts). */
  clergy: number;
  /**
   * The craftsmen × `fmg-craft-service-ratio`: the trade, carrying, day labour, service and church workers the ratio
   * gives, to compare with `townServices`. Not counted as workers.
   */
  craftServices: number;
  /**
   * Service demand the export-earning basic employment supports (serviceEmployment.ts), which
   * drives the megacity intake. Shown only: `craftServices` counts the town's service workers.
   */
  serviceDemand: number;
  /**
   * Workers counted: administration, mining, smelting, quarrying, construction, craft, townServices, servants
   * and clergy.
   */
  assignedMarket: number;
  /** marketLaborForce − assignedMarket: adults without work (negative when the sectors ask more than the town has). */
  residual: number;
  /** residual / marketLaborForce, 0..1; 0 when residual ≤ 0 */
  marketUnemployment: number;
  /** The economy's source years (`fmg-economy-source-era`) and their poor-household share, for comparison. */
  sourceEra: EconomySourceEra;
  sourcePoorHouseholdShare: readonly [number, number];
  housingGap: number;
  /** Short English hint for which sector to grow next */
  recommendedFocus: string;
}

/**
 * Build a labor composition snapshot for one burg. Safe when economy slices are empty. Callers that
 * walk many burgs pass `basicByBurg` (getBasicWorkersBreakdownByBurg) once for all of them.
 */
export function getBurgEmploymentComposition(
  burgId: number,
  basicByBurg?: ReadonlyMap<number, BasicWorkersBreakdown>
): BurgEmploymentComposition | null {
  if (!burgId) return null;
  const { pack, populationRate } = getWorldContext();
  const burg = pack.burgs?.[burgId];
  if (!burg?.i || burg.removed) return null;

  // Without a demographics block, the ledger is not meaningful (zeros are not "full unemployment").
  if (!burg.demographics) return null;

  const demographics = getBurgDemographics(burg);
  const maleAdults = Math.max(0, demographics.maleAdults);
  const femaleAdults = Math.max(0, demographics.femaleAdults);
  const adults = maleAdults + femaleAdults;

  const pregnant = Math.max(0, getUrbanPregnancy().find(record => record.burgId === burgId)?.pregnant ?? 0);
  const popPoints = Math.max(0, burg.population ?? 0);
  const careFromSex = femaleAdults * HOUSEHOLD_CARE_FEMALE_SHARE + maleAdults * HOUSEHOLD_CARE_MALE_SHARE;
  const careFromHouseholds = popPoints * CARE_PER_HOUSEHOLD_POINTS;
  const careFromPregnancy = pregnant * CARE_PER_PREGNANT;
  // Care cannot exceed adults; prefer the tighter of sex-share vs household cap, then add pregnancy gently.
  const careNeeded = Math.min(adults, Math.min(careFromSex, careFromHouseholds) + careFromPregnancy * 0.25);
  const { servants, servantsInCare, clergy } = getTownResidentService(popPoints);
  const householdCare = Math.max(0, careNeeded - servantsInCare);

  const marketLaborForce = Math.max(0, adults - householdCare);

  const basic =
    (basicByBurg ?? getBasicWorkersBreakdownByBurg(pack.burgs)).get(burgId) ??
    ({ administration: 0, quarrying: 0, construction: 0, mining: 0, smelting: 0 } satisfies BasicWorkersBreakdown);
  const { administration, mining, smelting, quarrying } = basic;
  // Named hire-board seats (player/NPC) count toward construction assignment.
  const construction = basic.construction + countNamedSeats(burgId).total;
  const trade = getTradeWorkersByBurg().get(burgId) ?? 0;
  const strategicIndustry = getStrategicIndustryWorkersByBurg().get(burgId) ?? 0;
  const craft = getCraftEmploymentRecords().find(record => record.burgId === burgId)?.workers ?? 0;
  const craftServices = craft * getCraftServiceRatio();
  const rate = Math.max(1, populationRate || 1);
  const market = burg.market ? getMarketById(burg.market) : undefined;
  // The market's freight and drink fall on its towns by their people.
  const haulage = getMeanTownHaulage(market);
  const marketTownPoints = pack.burgs.reduce(
    (sum, town) =>
      sum + (town?.i && !town.removed && town.market === burg.market ? Math.max(0, town.population ?? 0) : 0),
    0
  );
  const townShare = market && marketTownPoints > 0 ? popPoints / marketTownPoints : 0;
  const townServices = getTownServiceWorkPoints({
    freightKg: (haulage.tradeKg + haulage.buildingKg) * townShare,
    drinkLiters: haulage.drinkLiters * townShare,
    populationPoints: popPoints,
    populationRate: rate,
    diet: market?.foodLedger?.monthlyConsumption?.dietByBurg?.[burgId],
    fuelKgPerPersonMonth: getFuelKgPerResidentMonth(market?.heatingLedger)
  });

  const summary = getBasicEmploymentSummary().find(record => record.burgId === burgId);
  const serviceDemand = summary?.serviceEmploymentDemand ?? 0;

  const assignedMarket =
    administration + mining + smelting + quarrying + construction + craft + townServices.total + servants + clergy;
  const residual = marketLaborForce - assignedMarket;
  const marketUnemployment = marketLaborForce > 0 && residual > 0 ? Math.min(1, residual / marketLaborForce) : 0;

  let housingGap = 0;
  const constructionOp = getConstructionOperations().find(op => op.active && op.burgId === burgId);
  if (constructionOp) {
    const normalized = normalizeConstructionOperation(constructionOp, burg, rate);
    const required = getRequiredDwellings(burg.population ?? 0, rate);
    housingGap = getHousingBacklog(normalized.dwellingStock, required);
  }

  const recommendedFocus = recommendEmploymentFocus({
    residual,
    housingGap,
    construction,
    mining,
    trade,
    craft,
    marketLaborForce
  });

  return {
    burgId,
    adults: rn(adults, 2),
    maleAdults: rn(maleAdults, 2),
    femaleAdults: rn(femaleAdults, 2),
    householdCare: rn(householdCare, 2),
    marketLaborForce: rn(marketLaborForce, 2),
    administration: rn(administration, 2),
    mining: rn(mining, 2),
    smelting: rn(smelting, 2),
    quarrying: rn(quarrying, 2),
    construction: rn(construction, 2),
    trade: rn(trade, 2),
    strategicIndustry: rn(strategicIndustry, 2),
    craft: rn(craft, 2),
    townServices: {
      laundry: rn(townServices.laundry, 2),
      barbering: rn(townServices.barbering, 2),
      waterCarrying: rn(townServices.waterCarrying, 2),
      portage: rn(townServices.portage, 2),
      freight: rn(townServices.freight, 2),
      drinkSelling: rn(townServices.drinkSelling, 2),
      total: rn(townServices.total, 2)
    },
    servants: rn(servants, 2),
    clergy: rn(clergy, 2),
    craftServices: rn(craftServices, 2),
    serviceDemand: rn(serviceDemand, 2),
    assignedMarket: rn(assignedMarket, 2),
    residual: rn(residual, 2),
    marketUnemployment: rn(marketUnemployment, 4),
    housingGap: rn(housingGap, 4),
    recommendedFocus,
    sourceEra: getEconomySourceEra(),
    sourcePoorHouseholdShare: getEconomySourceTargets().poorHouseholdShare
  };
}

function recommendEmploymentFocus(args: {
  residual: number;
  housingGap: number;
  construction: number;
  mining: number;
  trade: number;
  craft: number;
  marketLaborForce: number;
}): string {
  if (args.marketLaborForce <= 0) return "No adult market labor";
  if (args.residual <= 0.5) {
    if (args.residual < -0.5) return "Over-assigned (check double-counting)";
    return "Balanced";
  }
  // Physical backlog first
  if (args.housingGap >= 0.15) return "Construction / housing materials";
  if (args.trade < args.marketLaborForce * 0.05) return "Trade / markets";
  if (args.craft < args.marketLaborForce * 0.05) return "Craft / manufacturing";
  if (args.mining + args.construction < 1) return "Resource work or construction";
  return "Expand basic industry or public works";
}

/** Compact multi-line text for Burg Editor / tooltips (English UI). */
export function formatEmploymentCompositionSummary(composition: BurgEmploymentComposition): string {
  const u = rn(composition.marketUnemployment * 100, 1);
  return [
    `Adults ${composition.adults} (care ${composition.householdCare} → market ${composition.marketLaborForce})`,
    `Assigned ${composition.assignedMarket} (craft ${composition.craft}, services ${composition.townServices.total}, servants ${composition.servants}, clergy ${composition.clergy}; by ratio ${composition.craftServices}) · residual ${composition.residual} · market u ${u}%`,
    `Sources ${composition.sourceEra}: poor households ${composition.sourcePoorHouseholdShare.map(share => `${rn(share * 100)}%`).join("–")}`,
    `Focus: ${composition.recommendedFocus}`
  ].join("\n");
}
