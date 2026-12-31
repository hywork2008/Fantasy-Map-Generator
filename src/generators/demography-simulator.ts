import type { SimulationContext } from "@/context/simulationContext";
import { FRONTIER_STAGE, simulationContext } from "@/context/simulationContext";
import { type WorldContext, worldContext } from "@/context/worldContext";
import { isLichState } from "@/extensions/characters/lichPolicy";
import { mapSetting } from "@/simulation/mapOptions";
import { getMarketSettings } from "@/simulation/marketSettings";
import { getBirthFloorProvider } from "./birthModifiers";
import { Burgs } from "./burgs-generator";
import {
  addDemographicBuckets,
  getCellDemographics,
  setCellDemographics,
  splitDemographicBuckets
} from "./demographicTransfer";
import { replacementAwareBirths } from "./demographyBirths";
import { getSanitationDemographicMultipliers } from "./frontierGovernance";
import { flushFuneralDemand, processFuneralDeaths } from "./funeralRites";
import { getHungerToll, getRuralHungerProvider, getTownHungerGroups } from "./hungerDeaths";
import { applyWoundedReturn, isManpowerSimEnabled, scaleLandMilitary } from "./manpower";
import { recordDeaths } from "./populationLossTracker";
import { type RuralVitalReason, ruralVitalObserver } from "./ruralVitalObserver";
import { getCellSubsistenceCapacity } from "./subsistenceCapacity";
import { type TownVitalReason, townVitalObserver } from "./townVitalObserver";

/**
 * Assumed span (years) of the "children" cohort bin before aging into adulthood. Shared with
 * economy's sustainableAdultOutflow (docs/plan/megacity-food-import-economy.md §4.1), which
 * estimates this year's child→adult arrivals from the same cohort-turnover rate.
 */
export const CHILD_COHORT_YEARS = 15;

/** Population points; convert to people with worldContext.populationRate for display only. */
const MIN_RURAL_POINTS_FOR_PROMOTION = 2;
const MIN_SETTLEMENT_POINTS = 0.5;
const RURAL_TO_SETTLEMENT_SHARE = 0.3;
const MAX_STATE_URBAN_SHARE = 0.18;
const SETTLEMENT_SPACING_HOPS = 2;
/**
 * Burg.waterSecurity at/above this carries no epidemic mortality — matches the foundInitialBurgs.ts
 * seed value, so an Economy-off (or pre-UrbanWater) burg always sits at exactly zero pressure.
 * Design: docs/plan/epidemic-cholera-and-water-security.md §3.3.
 */
const EPIDEMIC_WATER_SAFE_THRESHOLD = 50;
/**
 * calibration TBD — squared pressure (below) so mediocre water security stays low-risk and only
 * collapsed infrastructure drives a real outbreak; scale picked so a fully collapsed water supply
 * (waterSecurity 0) costs ~12%/year, the same order of magnitude as a severe multi-year famine.
 */
const EPIDEMIC_RATE_SCALE = 0.12;
/**
 * Burg.foodSecurity at/above this carries no fertility penalty. Economy-off and pre-L3
 * saves omit the field, which is treated as 1.
 * docs/plan/economy-coupling-audit.md L3.
 */
const FOOD_SECURE_THRESHOLD = 1;
/**
 * Cold kills a town's elders at the yearly rate `coldElderDeathRate` (market settings) at `Burg.coldExposure` 1 (no
 * heating in a month averaging 0 °C or colder), for as long as the exposure lasts. Children die at half that rate and
 * working adults at a tenth. The rate is set so that a 1 °C colder winter of four unheated months adds about 3% to the
 * year's deaths (docs/plan/living-shortfall-penalties.md §7.1).
 */
const COLD_CHILD_DEATH_SHARE = 0.5;
const COLD_ADULT_DEATH_SHARE = 0.1;

export interface DemographicsSimulationResult {
  bordersChanged: boolean;
  newBurgsAdded: boolean;
  routesAdded: boolean;
  promotedSettlements: readonly PromotedSettlement[];
}

/** Completed service-centre promotions for host systems and extensions to observe. */
export interface PromotedSettlement {
  readonly burgId: number;
  readonly cellId: number;
  readonly stateId: number;
}

function isLiveFrontierExpeditionCell(cellId: number): boolean {
  const frontier = simulationContext.frontier;
  if (!frontier) return false;
  const stage = frontier.cellStages?.[cellId];
  return (
    stage === FRONTIER_STAGE.outpost || stage === FRONTIER_STAGE.settlement || frontier.projects?.[cellId] !== undefined
  );
}

function isUndeadState(stateId: number | undefined): boolean {
  if (!stateId || !worldContext.pack) return false;
  const { pack } = worldContext;
  return isLichState(pack.races, pack.cultures, pack.states?.[stateId]);
}

/**
 * Simulates population dynamics (aging, births, starvation/disease) using a logistic growth model.
 * Handles both rural populations (pack.cells) and urban populations (pack.burgs).
 */
export function simulateDemographics(deltaYears: number): DemographicsSimulationResult {
  const { pack } = worldContext;
  const bordersChanged = false;
  let newBurgsAdded = false;
  let routesAdded = false;
  let promotedSettlements: readonly PromotedSettlement[] = [];

  if (!pack?.cells || !pack.burgs) return { bordersChanged, newBurgsAdded, routesAdded, promotedSettlements };
  if (deltaYears <= 0) return { bordersChanged, newBurgsAdded, routesAdded, promotedSettlements };

  const demographicBirthRate = mapSetting("demographicBirthRate");
  const demographicChildMortalityRate = mapSetting("demographicChildMortalityRate");
  const baseGrowthRate = demographicBirthRate;
  const { coldElderDeathRate, weaknessDeathMultiple, refugeeSicknessRate } = getMarketSettings();
  const ruralHunger = getRuralHungerProvider();
  const populationRate = worldContext.populationRate || 1;
  /** Batch natural/famine/epidemic point losses per state, convert once to people. */
  const naturalPts = new Map<number, number>();
  const faminePts = new Map<number, number>();
  const epidemicPts = new Map<number, number>();
  const addLoss = (map: Map<number, number>, stateId: number, pts: number) => {
    if (!stateId || pts <= 0) return;
    map.set(stateId, (map.get(stateId) ?? 0) + pts);
  };

  // 1. Process Rural Cells
  const keepStatelessPopulation = worldContext.options?.initialSettlementPattern === "standard";
  for (let i = 0; i < pack.cells.i.length; i++) {
    const stateId = pack.cells.state[i];
    // Sparse starts: only state land and live expeditions hold people. Stateless
    // neighbours would consume the same food K and permanently block expansion.
    if (!keepStatelessPopulation && !stateId && !isLiveFrontierExpeditionCell(i)) {
      if (pack.cells.pop[i] > 0) {
        pack.cells.pop[i] = 0;
        pack.cells.children[i] = 0;
        pack.cells.maleAdults[i] = 0;
        pack.cells.femaleAdults[i] = 0;
        pack.cells.elders[i] = 0;
      }
      continue;
    }
    if (pack.cells.pop[i] <= 0) continue;
    if (isUndeadState(stateId)) {
      // Undead populations experience neither natural mortality (aging, disease, famine)
      // nor natural increase (reproduction). Population remains static until disrupted by war.
      continue;
    }
    const observeRural = (reason: RuralVitalReason, points: number) => {
      if (ruralVitalObserver && points > 0) ruralVitalObserver(i, reason, points * populationRate);
    };
    const capacity = getCellSubsistenceCapacity(pack.cells, i);
    let children = pack.cells.children[i];
    let maleAdults = pack.cells.maleAdults[i];
    let femaleAdults = pack.cells.femaleAdults[i];
    let elders = pack.cells.elders[i];

    // Aging (rough approximation assuming 15 year cohort bins for children, 35 for adults)
    const childrenToAdults = children * (deltaYears / CHILD_COHORT_YEARS);
    const adultsToEldersMale = maleAdults * (deltaYears / 35);
    const adultsToEldersFemale = femaleAdults * (deltaYears / 35);
    const elderDeaths = elders * (deltaYears / 10); // Elders die off in ~10 years average

    const sanitationLevel = simulationContext.frontier?.governanceByState?.[stateId]?.investments?.sanitation ?? 0;
    const { childMortalityMultiplier, growthRateMultiplier } = getSanitationDemographicMultipliers(sanitationLevel);

    // Apply child mortality linearly across childhood (moderated by sanitation)
    const effectiveChildMortalityRate = demographicChildMortalityRate * childMortalityMultiplier;
    const childDeaths = children * (effectiveChildMortalityRate / CHILD_COHORT_YEARS) * deltaYears;
    addLoss(naturalPts, stateId, elderDeaths + childDeaths);
    processFuneralDeaths(i, (elderDeaths + childDeaths) * populationRate);
    observeRural("age", elderDeaths);
    observeRural("childhood", childDeaths);

    // The hungry, as in the towns below: more of the usual deaths of children, and deaths of long hunger
    // (docs/plan/great-famine-mortality.md §4.3). Cold and bad water are not counted in the countryside.
    const { weakness, deathRate: hungerRate } = getHungerToll(ruralHunger?.(i) ?? []);
    const weakChildDeaths = Math.min(
      children - childDeaths,
      childDeaths * Math.max(0, weaknessDeathMultiple - 1) * weakness
    );
    if (weakChildDeaths > 0) {
      addLoss(epidemicPts, stateId, weakChildDeaths);
      processFuneralDeaths(i, weakChildDeaths * populationRate);
      observeRural("childhoodWeak", weakChildDeaths);
    }

    children = Math.max(0, children - childrenToAdults - childDeaths - Math.max(0, weakChildDeaths));
    maleAdults = Math.max(0, maleAdults + childrenToAdults / 2 - adultsToEldersMale);
    femaleAdults = Math.max(0, femaleAdults + childrenToAdults / 2 - adultsToEldersFemale);
    elders = Math.max(0, elders + adultsToEldersMale + adultsToEldersFemale - elderDeaths);

    // Births and Logistic Growth
    const currentTotal = children + maleAdults + femaleAdults + elders;
    const roomForGrowth = capacity > 0 ? Math.max(-0.5, 1 - currentTotal / capacity) : 0;

    if (roomForGrowth >= 0) {
      const births = replacementAwareBirths({
        femaleAdults,
        baseGrowthRate: baseGrowthRate * growthRateMultiplier,
        deltaYears,
        roomForGrowth,
        naturalDeaths: elderDeaths + childDeaths
      });
      children += births;
      observeRural("birth", births);
    } else {
      // OVERPOPULATION -> Try to migrate!
      const excessTotal = currentTotal - capacity;

      // Find best neighbor
      const neighbors = pack.cells.c[i];
      let bestNeighbor = -1;
      let bestScore = -9999;

      for (const n of neighbors) {
        if (pack.cells.h[n] < 20 || pack.cells.s[n] <= 0) continue; // must be habitable land

        const nCapacity = getCellSubsistenceCapacity(pack.cells, n);
        const nPop = pack.cells.pop[n];
        if (nPop >= nCapacity) continue; // must have room

        let score = pack.cells.s[n];
        if (pack.cells.r[n]) score += 50; // prefer rivers
        // Phase 3 expansion is a project, not an incidental population move.
        // Demographic migration can stay inside the existing polity only; an
        // unclaimed neighbor must go through Frontier Expansion's outpost flow.
        if (pack.cells.state[n] !== stateId) continue;
        score += 100;

        if (score > bestScore) {
          bestScore = score;
          bestNeighbor = n;
        }
      }

      if (bestNeighbor !== -1) {
        // Migrate excessTotal to bestNeighbor, preserving all four age/sex buckets.
        const ratio = excessTotal / currentTotal;
        const { moved, remaining } = splitDemographicBuckets({ children, maleAdults, femaleAdults, elders }, ratio);
        ({ children, maleAdults, femaleAdults, elders } = remaining);
        observeRural("moved", excessTotal);

        setCellDemographics(
          pack.cells,
          bestNeighbor,
          addDemographicBuckets(getCellDemographics(pack.cells, bestNeighbor), moved)
        );
      } else {
        // No migration possible -> Starvation reduction
        const starvationRate = Math.min(0.99, Math.abs(roomForGrowth) * deltaYears * 0.02);
        const before = children + maleAdults + femaleAdults + elders;
        children *= 1 - starvationRate;
        maleAdults *= 1 - starvationRate;
        femaleAdults *= 1 - starvationRate;
        elders *= 1 - starvationRate;
        addLoss(faminePts, stateId, before - (children + maleAdults + femaleAdults + elders));
        processFuneralDeaths(i, (before - (children + maleAdults + femaleAdults + elders)) * populationRate);
        observeRural("crowding", before - (children + maleAdults + femaleAdults + elders));
      }
    }

    if (hungerRate > 0) {
      const dead = Math.min(0.99, hungerRate * deltaYears);
      const hungerDeaths = (children + maleAdults + femaleAdults + elders) * dead;
      children *= 1 - dead;
      maleAdults *= 1 - dead;
      femaleAdults *= 1 - dead;
      elders *= 1 - dead;
      addLoss(faminePts, stateId, hungerDeaths);
      processFuneralDeaths(i, hungerDeaths * populationRate);
      observeRural("hunger", hungerDeaths);
    }

    const newPop = children + maleAdults + femaleAdults + elders;

    pack.cells.children[i] = children;
    pack.cells.maleAdults[i] = maleAdults;
    pack.cells.femaleAdults[i] = femaleAdults;
    pack.cells.elders[i] = elders;
    pack.cells.pop[i] = newPop;
  }

  // Urban cohorts are population points, scaled by urbanization as well as populationRate.
  const urbanPopulationRate = populationRate * (worldContext.urbanization || 1);

  // 2. Process Urban Burgs
  for (const burg of pack.burgs) {
    if (!burg?.population || !burg.demographics) continue;

    const stateId = burg.state ?? 0;
    if (isUndeadState(stateId)) {
      // Undead urban populations experience neither natural mortality nor births.
      // Flesh rots over time into bone: decay zombieShare towards skeletal state.
      burg.zombieShare = Math.max(0.05, (burg.zombieShare ?? 0.75) - deltaYears * 0.02);
      continue;
    }
    const observeVital = (reason: TownVitalReason, points: number) => {
      if (townVitalObserver && burg.i && points > 0) townVitalObserver(burg.i, reason, points * urbanPopulationRate);
    };
    const { capacity } = burg.demographics;
    // Economy's food-import network may temporarily raise a burg's carrying capacity.
    // Older saved maps have no effectiveCapacity, so retain the base-capacity behavior.
    const effectiveCapacity = burg.demographics.effectiveCapacity ?? capacity;
    let { children, maleAdults, femaleAdults, elders } = burg.demographics;

    const childrenToAdults = children * (deltaYears / CHILD_COHORT_YEARS);
    const adultsToEldersMale = maleAdults * (deltaYears / 35);
    const adultsToEldersFemale = femaleAdults * (deltaYears / 35);
    const elderDeaths = elders * (deltaYears / 10);

    const sanitationLevel = simulationContext.frontier?.governanceByState?.[stateId]?.investments?.sanitation ?? 0;
    const { childMortalityMultiplier, growthRateMultiplier } = getSanitationDemographicMultipliers(sanitationLevel);

    const effectiveChildMortalityRate = demographicChildMortalityRate * childMortalityMultiplier;
    const childDeaths = children * (effectiveChildMortalityRate / CHILD_COHORT_YEARS) * deltaYears;
    addLoss(naturalPts, stateId, elderDeaths + childDeaths);
    processFuneralDeaths(burg.cell, (elderDeaths + childDeaths) * urbanPopulationRate);
    observeVital("age", elderDeaths);
    observeVital("childhood", childDeaths);

    // The hungry die more of what kills anyway: a multiple of the usual deaths, not deaths added to them
    // (docs/plan/living-shortfall-penalties.md §3.4). Economy writes bodyReserve monthly; unset is strong.
    const townHunger = getHungerToll(getTownHungerGroups(burg));
    const weakness = 1 + Math.max(0, weaknessDeathMultiple - 1) * townHunger.weakness;
    // Kept out of the natural deaths below, which births make up for.
    const weakChildDeaths = Math.max(0, Math.min(children - childDeaths, childDeaths * (weakness - 1)));
    if (weakChildDeaths > 0) {
      addLoss(epidemicPts, stateId, weakChildDeaths);
      processFuneralDeaths(burg.cell, weakChildDeaths * urbanPopulationRate);
      observeVital("childhoodWeak", weakChildDeaths);
    }

    children = Math.max(0, children - childrenToAdults - childDeaths - weakChildDeaths);
    maleAdults = Math.max(0, maleAdults + childrenToAdults / 2 - adultsToEldersMale);
    femaleAdults = Math.max(0, femaleAdults + childrenToAdults / 2 - adultsToEldersFemale);
    elders = Math.max(0, elders + adultsToEldersMale + adultsToEldersFemale - elderDeaths);

    const currentTotal = children + maleAdults + femaleAdults + elders;
    const roomForGrowth = effectiveCapacity > 0 ? Math.max(-0.5, 1 - currentTotal / effectiveCapacity) : 0;

    // Economy writes burg.foodSecurity (0..1) from the food ledger. Unset means Economy
    // is off (or a pre-L3 save) — treat as fully fed. Independent of roomForGrowth:
    // a city under its housing/import cap can still starve if the granary is empty.
    const foodSecurity = typeof burg.foodSecurity === "number" ? burg.foodSecurity : FOOD_SECURE_THRESHOLD;
    const fertilityMultiplier = foodSecurity < FOOD_SECURE_THRESHOLD ? Math.max(0, Math.min(1, foodSecurity)) : 1;

    if (roomForGrowth >= 0) {
      // Garrison forts have negligible resident families — suppress natural increase.
      if (burg.group !== "fort") {
        const continuousBirths =
          femaleAdults * (baseGrowthRate * growthRateMultiplier) * deltaYears * Math.max(0, roomForGrowth);
        // Optional economy birth-floor provider (urban pregnancy due). Never sum with continuous —
        // take the max so near-term pregnancies set a lower bound without double counting.
        // docs/plan/urban-housing-system.md PR-P2 / K19. Conception still requires spare room.
        const birthFloorProvider = roomForGrowth > 0 ? getBirthFloorProvider() : null;
        const birthsFromPregnancy =
          birthFloorProvider && burg.i
            ? birthFloorProvider({
                burgId: burg.i,
                femaleAdults,
                continuousBirths,
                roomForGrowth,
                deltaYears
              })
            : 0;
        const fedBirths = replacementAwareBirths({
          femaleAdults,
          baseGrowthRate,
          deltaYears,
          roomForGrowth,
          naturalDeaths: elderDeaths + childDeaths,
          extraFloor: birthsFromPregnancy
        });
        const births = fedBirths * fertilityMultiplier;
        children += births;
        observeVital("birth", births);
        observeVital("birthForgone", fedBirths - births);
      }
    } else {
      const starvationRate = Math.min(0.99, Math.abs(roomForGrowth) * deltaYears * 0.02);
      const before = children + maleAdults + femaleAdults + elders;
      children *= 1 - starvationRate;
      maleAdults *= 1 - starvationRate;
      femaleAdults *= 1 - starvationRate;
      elders *= 1 - starvationRate;
      addLoss(faminePts, stateId, before - (children + maleAdults + femaleAdults + elders));
      processFuneralDeaths(burg.cell, (before - (children + maleAdults + femaleAdults + elders)) * urbanPopulationRate);
      observeVital("crowding", before - (children + maleAdults + femaleAdults + elders));
    }

    // Long hunger: independent of carrying-capacity starvation above. The body reserve must be spent first, so a
    // single empty month cannot erase a city (docs/plan/great-famine-mortality.md §4.4).
    const townHungerRate = townHunger.deathRate;
    if (townHungerRate > 0) {
      const famineRate = Math.min(0.99, townHungerRate * deltaYears);
      const beforeFamine = children + maleAdults + femaleAdults + elders;
      children *= 1 - famineRate;
      maleAdults *= 1 - famineRate;
      femaleAdults *= 1 - famineRate;
      elders *= 1 - famineRate;
      addLoss(faminePts, stateId, beforeFamine - (children + maleAdults + femaleAdults + elders));
      processFuneralDeaths(
        burg.cell,
        (beforeFamine - (children + maleAdults + femaleAdults + elders)) * urbanPopulationRate
      );
      observeVital("hunger", beforeFamine - (children + maleAdults + femaleAdults + elders));
    }

    // Cold: a town that cannot buy or find its fuel loses its old and young first. Economy writes
    // coldExposure monthly; rural households cut their own fuel and are excluded.
    const coldExposure = typeof burg.coldExposure === "number" ? Math.max(0, Math.min(1, burg.coldExposure)) : 0;
    if (coldExposure > 0) {
      const elderRate = Math.min(0.99, coldExposure * coldElderDeathRate * weakness * deltaYears);
      const beforeCold = children + maleAdults + femaleAdults + elders;
      elders *= 1 - elderRate;
      children *= 1 - elderRate * COLD_CHILD_DEATH_SHARE;
      maleAdults *= 1 - elderRate * COLD_ADULT_DEATH_SHARE;
      femaleAdults *= 1 - elderRate * COLD_ADULT_DEATH_SHARE;
      const coldDeaths = beforeCold - (children + maleAdults + femaleAdults + elders);
      // Recorded as disease: most winter deaths were of chills, pneumonia and influenza.
      addLoss(epidemicPts, stateId, coldDeaths);
      processFuneralDeaths(burg.cell, coldDeaths * urbanPopulationRate);
      observeVital("cold", coldDeaths / weakness);
      observeVital("coldWeak", coldDeaths - coldDeaths / weakness);
    }

    // Epidemic mortality: independent of food supply/roomForGrowth above — a well-fed, growing
    // city can still lose residents to cholera if its water supply is contaminated. Rural cells
    // have no UrbanWaterSystem and are intentionally excluded (docs/plan/epidemic-cholera-and-
    // water-security.md §4 decision 3).
    const waterSecurity = typeof burg.waterSecurity === "number" ? burg.waterSecurity : EPIDEMIC_WATER_SAFE_THRESHOLD;
    if (waterSecurity < EPIDEMIC_WATER_SAFE_THRESHOLD) {
      const pressure = (EPIDEMIC_WATER_SAFE_THRESHOLD - waterSecurity) / EPIDEMIC_WATER_SAFE_THRESHOLD;
      const epidemicRate = Math.min(0.99, pressure * pressure * deltaYears * EPIDEMIC_RATE_SCALE * weakness);
      const beforeEpidemic = children + maleAdults + femaleAdults + elders;
      children *= 1 - epidemicRate;
      maleAdults *= 1 - epidemicRate;
      femaleAdults *= 1 - epidemicRate;
      elders *= 1 - epidemicRate;
      addLoss(epidemicPts, stateId, beforeEpidemic - (children + maleAdults + femaleAdults + elders));
      processFuneralDeaths(
        burg.cell,
        (beforeEpidemic - (children + maleAdults + femaleAdults + elders)) * urbanPopulationRate
      );
      const waterDeaths = beforeEpidemic - (children + maleAdults + femaleAdults + elders);
      observeVital("water", waterDeaths / weakness);
      observeVital("waterWeak", waterDeaths - waterDeaths / weakness);
    }

    // The fevers and fluxes that famine refugees bring among the townspeople, the hungry first
    // (docs/plan/famine-mortality-japan.md §8).
    const crowding = Math.max(0, Math.min(1, burg.refugeeCrowding ?? 0));
    if (crowding > 0 && refugeeSicknessRate > 0) {
      const survive = 1 - Math.min(0.99, crowding * refugeeSicknessRate * weakness * deltaYears);
      const sickDeaths = (children + maleAdults + femaleAdults + elders) * (1 - survive);
      children *= survive;
      maleAdults *= survive;
      femaleAdults *= survive;
      elders *= survive;
      addLoss(epidemicPts, stateId, sickDeaths);
      processFuneralDeaths(burg.cell, sickDeaths * urbanPopulationRate);
      observeVital("refugeeSickness", sickDeaths);
    }

    const newPop = children + maleAdults + femaleAdults + elders;

    burg.demographics.children = children;
    burg.demographics.maleAdults = maleAdults;
    burg.demographics.femaleAdults = femaleAdults;
    burg.demographics.elders = elders;
    burg.population = newPop;
  }

  // Burgs are service centres, not a direct rendering of every populated cell.
  // Evaluate promotion once per calendar year after all population changes, so
  // nearby cells cannot all urbanise during the same daily simulation batch.
  if (simulationContext.currentMonth === 1 && simulationContext.currentDay === 1) {
    const promotion = promoteRuralSettlements(worldContext, simulationContext);
    newBurgsAdded = promotion.newBurgsAdded || newBurgsAdded;
    routesAdded = promotion.routesAdded || routesAdded;
    promotedSettlements = promotion.promotedSettlements;
  }

  for (const [stateId, pts] of naturalPts) {
    recordDeaths(stateId, pts * populationRate, "natural");
  }
  for (const [stateId, pts] of faminePts) {
    recordDeaths(stateId, pts * populationRate, "famine");
  }
  for (const [stateId, pts] of epidemicPts) {
    recordDeaths(stateId, pts * populationRate, "disease");
  }

  flushFuneralDemand();
  return { bordersChanged, newBurgsAdded, routesAdded, promotedSettlements };
}

export interface SettlementPromotionCandidate {
  readonly stateId: number;
  readonly cellId: number;
  /** Rural population points moved into the new settlement. */
  readonly settlementPopulation: number;
  readonly score: number;
}

/**
 * Returns at most one service-centre promotion per State. Population stays in
 * points throughout; multiplying by populationRate here would make a 16k rural
 * cell require one million people before it could form a town.
 */
export function getSettlementPromotionCandidates(
  world: Readonly<WorldContext>,
  simulation: Readonly<SimulationContext>
): readonly SettlementPromotionCandidate[] {
  const { cells, burgs, states } = world.pack;
  if (!cells?.i || !burgs || !states) return [];

  const totalsByState = new Map<number, { rural: number; urban: number }>();
  for (let cellId = 0; cellId < cells.i.length; cellId++) {
    const stateId = cells.state[cellId];
    if (!stateId) continue;
    const totals = totalsByState.get(stateId) ?? { rural: 0, urban: 0 };
    totals.rural += cells.pop[cellId] ?? 0;
    totalsByState.set(stateId, totals);
  }
  for (const burg of burgs) {
    if (!burg?.i || burg.removed || !burg.state) continue;
    const totals = totalsByState.get(burg.state) ?? { rural: 0, urban: 0 };
    totals.urban += burg.population ?? 0;
    totalsByState.set(burg.state, totals);
  }

  const selected: SettlementPromotionCandidate[] = [];
  for (const state of states) {
    if (!state?.i || state.removed) continue;
    const totals = totalsByState.get(state.i);
    if (!totals) continue;
    const urbanHeadroom = (totals.rural + totals.urban) * MAX_STATE_URBAN_SHARE - totals.urban;
    if (urbanHeadroom < MIN_SETTLEMENT_POINTS) continue;

    const candidates: SettlementPromotionCandidate[] = [];
    for (let cellId = 0; cellId < cells.i.length; cellId++) {
      if (cells.state[cellId] !== state.i || cells.burg[cellId]) continue;
      const ruralPopulation = cells.pop[cellId] ?? 0;
      if (ruralPopulation < MIN_RURAL_POINTS_FOR_PROMOTION) continue;
      if (!isSettlementSite(cells, cellId) || hasNearbyBurg(cells, cellId, SETTLEMENT_SPACING_HOPS)) continue;

      const settlementPopulation = Math.min(ruralPopulation * RURAL_TO_SETTLEMENT_SHARE, urbanHeadroom);
      if (settlementPopulation < MIN_SETTLEMENT_POINTS) continue;
      candidates.push({
        stateId: state.i,
        cellId,
        settlementPopulation,
        score: getSettlementSiteScore(cells, cellId, ruralPopulation)
      });
    }
    const best = candidates.sort((a, b) => b.score - a.score || b.settlementPopulation - a.settlementPopulation)[0];
    if (best) selected.push(best);
  }
  void simulation; // Promotion eligibility is intentionally based on live world demographics and settlement topology.
  return selected;
}

function promoteRuralSettlements(
  world: WorldContext,
  simulation: SimulationContext
): Pick<DemographicsSimulationResult, "newBurgsAdded" | "routesAdded" | "promotedSettlements"> {
  const { cells, burgs } = world.pack;
  const candidates = getSettlementPromotionCandidates(world, simulation);
  let newBurgsAdded = false;
  let routesAdded = false;
  const promotedSettlements: PromotedSettlement[] = [];

  for (const candidate of candidates) {
    // A prior candidate can only add a burg in another State, but re-checking
    // protects this transaction if a future rule permits multiple promotions.
    if (cells.burg[candidate.cellId]) continue;
    const result = Burgs.add(cells.p[candidate.cellId], {
      routeStateId: candidate.stateId,
      developPort: true
    });
    const burg = burgs[result.burgId];
    if (!burg) continue;

    const ruralPopulation = cells.pop[candidate.cellId] ?? 0;
    if (ruralPopulation <= 0) continue;
    const ratio = candidate.settlementPopulation / ruralPopulation;
    const { moved, remaining } = splitDemographicBuckets(getCellDemographics(cells, candidate.cellId), ratio);
    setCellDemographics(cells, candidate.cellId, remaining);
    burg.population = candidate.settlementPopulation;
    const capacity = candidate.settlementPopulation * 1.5;
    burg.demographics = { capacity, seedCapacity: capacity, ...moved };
    Burgs.changeGroup(burg);
    newBurgsAdded = true;
    routesAdded = Boolean(result.newRoute) || routesAdded;
    promotedSettlements.push({ burgId: result.burgId, cellId: candidate.cellId, stateId: candidate.stateId });
  }
  return { newBurgsAdded, routesAdded, promotedSettlements };
}

function isSettlementSite(cells: WorldContext["pack"]["cells"], cellId: number): boolean {
  const routeLegs = Object.keys(cells.routes?.[cellId] ?? {}).length;
  return Boolean(cells.r[cellId] || cells.harbor[cellId] || cells.conf[cellId] || routeLegs >= 2);
}

function getSettlementSiteScore(cells: WorldContext["pack"]["cells"], cellId: number, ruralPopulation: number): number {
  const routeLegs = Object.keys(cells.routes?.[cellId] ?? {}).length;
  return (
    ruralPopulation +
    (cells.r[cellId] ? 5 : 0) +
    (cells.harbor[cellId] ? 4 : 0) +
    (cells.conf[cellId] ? 3 : 0) +
    routeLegs * 2
  );
}

function hasNearbyBurg(cells: WorldContext["pack"]["cells"], origin: number, maxHops: number): boolean {
  const queue: Array<{ cellId: number; hops: number }> = [{ cellId: origin, hops: 0 }];
  const visited = new Set<number>([origin]);
  while (queue.length) {
    const current = queue.shift();
    if (!current) break;
    if (current.hops > 0 && cells.burg[current.cellId]) return true;
    if (current.hops >= maxHops) continue;
    for (const neighbor of cells.c[current.cellId] ?? []) {
      if (visited.has(neighbor) || cells.h[neighbor] < 20) continue;
      visited.add(neighbor);
      queue.push({ cellId: neighbor, hops: current.hops + 1 });
    }
  }
  return false;
}

/**
 * Combat deaths feedback into population + Population Overview combat tally.
 *
 * Always records headcount under cause "combat" for the overview dialog.
 * Optional `cellId` is the battlefield cell for the Combat Deaths map layer.
 * When simManpower is on, men were already removed from civilian stocks at draft time —
 * regiment.a is the under-arms ledger, so we must not subtract civilians again.
 * When simManpower is off, fall back to the legacy "kill civilian males" path.
 */
export function applyDemographicCasualties(stateId: number, deadTroops: number, cellId?: number): void {
  if (!stateId || deadTroops <= 0 || !Number.isFinite(deadTroops)) return;

  // Overview tally first — independent of pack readiness / manpower mode
  recordDeaths(stateId, deadTroops, "combat", cellId !== undefined ? { cellId } : undefined);
  if (cellId !== undefined) {
    processFuneralDeaths(cellId, deadTroops);
    flushFuneralDemand();
  }

  const { pack, populationRate } = worldContext;
  if (!pack?.cells || !pack.burgs) return;

  // Phase 5: a share of combat dead return home as wounded civilians (not combat-effective)
  if (isManpowerSimEnabled()) {
    applyWoundedReturn(pack, stateId, deadTroops, populationRate);
    // Under-arms already shrank with regiment.a; bulk of civilians were deducted at draft.
    return;
  }

  const deadPopPoints = deadTroops / populationRate;

  let totalWeightedAdults = 0;

  // 1. Calculate total weighted pool
  for (let i = 0; i < pack.cells.i.length; i++) {
    if (pack.cells.state[i] === stateId) {
      totalWeightedAdults += pack.cells.maleAdults[i] * 1; // Rural weight = 1
    }
  }
  for (const burg of pack.burgs) {
    if (burg && burg.state === stateId && burg.demographics) {
      totalWeightedAdults += burg.demographics.maleAdults * 10; // Urban weight = 10
    }
  }

  if (totalWeightedAdults <= 0) return;

  // 2. Distribute casualties
  const damageRatio = Math.min(1.0, deadPopPoints / totalWeightedAdults);

  for (let i = 0; i < pack.cells.i.length; i++) {
    if (pack.cells.state[i] === stateId) {
      const damage = pack.cells.maleAdults[i] * 1 * damageRatio;
      pack.cells.maleAdults[i] -= damage;
      pack.cells.pop[i] -= damage;
    }
  }

  for (const burg of pack.burgs) {
    if (burg && burg.state === stateId && burg.demographics) {
      const damage = burg.demographics.maleAdults * 10 * damageRatio;
      burg.demographics.maleAdults -= damage;
      burg.population! -= damage;
    }
  }
}

/**
 * Applies historical war scars to population (and military) generated at map start.
 * Scans state history for major wars in the last 30 years and applies a flat
 * 3% - 5% casualty rate to maleAdults and elders to create a "widow village" effect.
 * When simManpower is on, land regiments are scaled by the same multiplier so army
 * size stays consistent with the scarred male pool (manpower-ecosystem §6.1).
 */
export function applyHistoricalWarScars(): void {
  const { pack, options } = worldContext;
  if (!pack?.cells || !pack.burgs || !pack.states) return;

  const currentYear = options.year || 1000;
  const manpowerOn = isManpowerSimEnabled();

  for (const state of pack.states) {
    if (!state.i || state.removed || !state.campaigns) continue;

    // Check if state had a war in the last 30 years
    const hasRecentWar = state.campaigns.some(c => {
      // campaigns are stored differently depending on the generator, typically { name, start, end }
      const startYear =
        typeof c.start === "number" ? c.start : c.start ? parseInt(c.start as unknown as string, 10) : 0;
      return startYear > 0 && currentYear - startYear <= 30;
    });

    if (hasRecentWar) {
      // Random casualty rate between 3% and 5%
      const casualtyRate = 0.03 + Math.random() * 0.02;
      const multiplier = 1 - casualtyRate;

      // Apply to rural cells
      for (let i = 0; i < pack.cells.i.length; i++) {
        if (pack.cells.state[i] === state.i && pack.cells.pop[i] > 0) {
          const maleAdultsLost = pack.cells.maleAdults[i] * casualtyRate;
          const eldersLost = pack.cells.elders[i] * casualtyRate;

          pack.cells.maleAdults[i] *= multiplier;
          pack.cells.elders[i] *= multiplier;
          pack.cells.pop[i] -= maleAdultsLost + eldersLost;
        }
      }

      // Apply to urban burgs
      for (const burg of pack.burgs) {
        if (burg && burg.state === state.i && burg.demographics && burg.population) {
          const maleAdultsLost = burg.demographics.maleAdults * casualtyRate;
          const eldersLost = burg.demographics.elders * casualtyRate;

          burg.demographics.maleAdults *= multiplier;
          burg.demographics.elders *= multiplier;
          burg.population -= maleAdultsLost + eldersLost;
        }
      }

      // Under-strength armies after recent wars (same rate as civilian male scars)
      if (manpowerOn) {
        scaleLandMilitary(state, multiplier);
      }
    }
  }
}
