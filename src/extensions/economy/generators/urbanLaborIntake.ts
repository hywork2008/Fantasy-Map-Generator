import {
  addFrontierApplicants,
  getBanditCohorts,
  getBasicEmploymentSummary,
  getFrontierAdultCohorts,
  getMarketCellColumn,
  getMarkets,
  getMobileAdultCohorts,
  getSimulationYear,
  getUrbanLaborIntakes,
  getWorldContext,
  setBanditCohorts,
  setFrontierAdultCohorts,
  setMobileAdultCohorts,
  setUrbanLaborIntakes
} from "@/extensions/economy/economyContext";
import {
  getCellDemographics,
  mapSetting,
  recordDeaths,
  setCellDemographics,
  type WorldContext
} from "@/extensions/hostCore";
import type { Burg } from "@/extensions/hostTypes";
import { getDiscontentOutflowRate } from "./burgDiscontent";
import { recordCrossing, releaseFamineFlight, splitCrossingCohort } from "./famineFlight";
import { GROSS_FOOD_NEED } from "./foodConstants";
import { trackGranary } from "./granaryMoves";
import { InnStays } from "./innStays";
import type { FoodLedger } from "./marketTypes";
import type {
  BanditCohort,
  MobileAdultCohort,
  UrbanLaborIntake as UrbanLaborIntakeRecord
} from "./urbanLaborIntakeTypes";
import { vacancyRatePerYear, writeBirthDeficit } from "./urbanNaturalDecrease";

/** Fraction of a burg's current population it can absorb as new workers in a neutral year. */
export const DEFAULT_ANNUAL_URBAN_INTAKE_RATE = 0.02;
const BUSINESS_CYCLE_MIN = 0.5;
const BUSINESS_CYCLE_RANGE = 1;
const LOCAL_VARIATION_MIN = 0.85;
const LOCAL_VARIATION_RANGE = 0.3;
const MAX_CITY_SEARCHES = 3;
/** calibration TBD — share of the first-year job seekers from the villages who stay on the road instead of going home. */
const WANDERER_SHARE = 0.1;
/** Share of the map's width within which distance to a town no longer matters to a job seeker. */
const NEAR_TOWN_DISTANCE_FRACTION = 0.01;
const MAX_WALK_DISTANCE_FRACTION = 0.22;
/** Shortfall rate (raided / raidCapacity shortfall) that marks a raiding cohort as weakened. */
const RAID_WEAKENED_SHORTFALL = 0.05;
/** Shortfall rate severe enough to count toward the two-quarter shrinkage rule. */
const RAID_SEVERE_SHORTFALL = 0.1;
/** Consecutive severe-shortfall quarters before a cohort starts losing people. */
const RAID_SHRINK_QUARTERS = 2;
/** Fraction of the cohort (times its shortfall rate) lost per quarter once shrinking starts. */
const RAID_SHRINK_FACTOR = 0.1;
const FOOD_STOCK_AGE_KEYS = ["foodStockAge0", "foodStockAge1", "foodStockAge2", "foodStockAge3"] as const;

export interface UrbanLaborRandom {
  rand(): number;
}

export interface UrbanMobilityResult {
  settledAdults: number;
  frontierApplicants: MobileAdultCohort[];
  banditAdults: number;
  deaths: number;
}

/** One quarter's outcome of raidBanditFood() across all bandit cohorts. */
export interface BanditRaidResult {
  weakenedCohorts: number;
  shrunkCohorts: number;
  totalRaided: number;
  totalShortfall: number;
}

/**
 * The deliberately small v1 urban-labour seam. It calculates new jobs yearly and
 * resolves cohorts that a later agricultural-labour system places into the queue.
 * It intentionally does not infer rural surplus from `cells.capacity`.
 */
export class UrbanLaborIntakeModule {
  /** Runs exactly once per simulation year, including the first enabled economy tick. */
  updateAnnualState(world: Readonly<WorldContext>, rng: UrbanLaborRandom): UrbanMobilityResult | null {
    const year = getSimulationYear();
    if (getUrbanLaborIntakes().some(intake => intake.year === year)) return null;
    this.generateAnnualIntakes(world, rng);
    this.emitDiscontentOutflow(world);
    releaseFamineFlight(world, cohort => this.enqueueRuralDisplacement(cohort));
    return this.resolveMobileAdults(world, rng);
  }

  generateAnnualIntakes(world: Readonly<WorldContext>, rng: UrbanLaborRandom): UrbanLaborIntakeRecord[] {
    const year = getSimulationYear();
    const businessCycleByState = new Map<number, number>();
    const intakes: UrbanLaborIntakeRecord[] = [];

    // §5.1 decision 4 / Phase 4: total-driven employmentDemand replaces the population-self-
    // referencing formula only in "megacity" mode. In "independent" mode (the default), the
    // employmentDemand model (docs/plan/urban-employment-demand.md) is never evaluated — the
    // classic population*rate formula runs unchanged, matching the §6 invariant.
    const employmentDemandDriven = mapSetting("ruralUrbanMigration") === "megacity";
    const employmentDemandByBurg = employmentDemandDriven
      ? new Map(
          getBasicEmploymentSummary().map(record => [
            record.burgId,
            record.basicEmploymentDemand + record.serviceEmploymentDemand
          ])
        )
      : null;

    for (const burg of world.pack.burgs) {
      if (!burg?.i || burg.removed || !burg.population || !burg.demographics) continue;
      writeBirthDeficit(world, burg);
      const stateId = burg.state ?? 0;
      let businessCycle = businessCycleByState.get(stateId);
      if (businessCycle === undefined) {
        businessCycle = BUSINESS_CYCLE_MIN + rng.rand() * BUSINESS_CYCLE_RANGE;
        businessCycleByState.set(stateId, businessCycle);
      }

      const localVariation = LOCAL_VARIATION_MIN + rng.rand() * LOCAL_VARIATION_RANGE;
      const offeredAdults = employmentDemandByBurg
        ? calculateAnnualUrbanLaborIntakeFromEmploymentDemand(
            burg,
            employmentDemandByBurg.get(burg.i) ?? 0,
            businessCycle,
            localVariation
          )
        : calculateAnnualUrbanLaborIntake(burg, businessCycle, localVariation);
      intakes.push({
        burgId: burg.i,
        year,
        businessCycle,
        localVariation,
        offeredAdults,
        remainingAdults: offeredAdults
      });
    }

    setUrbanLaborIntakes(intakes);
    return intakes;
  }

  /**
   * Adults leaving a high-discontent burg join the same mobile queue as rural displacement, so
   * they can try another city the same year. The origin burg is skipped when placing them
   * (placeInNearbyBurgs) so they do not immediately walk back in.
   * docs/plan/economy-coupling-audit.md L9-b.
   */
  emitDiscontentOutflow(world: Readonly<WorldContext>): number {
    let left = 0;
    for (const burg of world.pack.burgs || []) {
      if (!burg?.i || burg.removed || !burg.demographics) continue;
      const rate = getDiscontentOutflowRate(burg.discontent);
      if (!(rate > 0)) continue;
      const male = Math.max(0, burg.demographics.maleAdults ?? 0);
      const female = Math.max(0, burg.demographics.femaleAdults ?? 0);
      const adults = male + female;
      const leaving = adults * rate;
      if (!(leaving > 0.001)) continue;
      const maleLeave = adults > 0 ? leaving * (male / adults) : 0;
      const femaleLeave = leaving - maleLeave;
      burg.demographics.maleAdults = Math.max(0, male - maleLeave);
      burg.demographics.femaleAdults = Math.max(0, female - femaleLeave);
      burg.population = Math.max(0, (burg.population ?? 0) - leaving);
      this.enqueueRuralDisplacement({
        originCell: burg.cell,
        originState: burg.state ?? 0,
        maleAdults: maleLeave,
        femaleAdults: femaleLeave,
        yearsSearching: 0,
        excludeBurgId: burg.i
      });
      left += leaving;
    }
    return left;
  }

  /**
   * Stores rural excess without deciding its outcome; Phase 2 will call this after protecting farm labour.
   * Part of the group may be bound across the border (famineFlight.ts `splitCrossingCohort()`).
   */
  enqueueRuralDisplacement(cohort: MobileAdultCohort): void {
    if (getAdultTotal(cohort) <= 0) return;
    const cohorts = getMobileAdultCohorts();
    for (const part of splitCrossingCohort(getWorldContext(), cohort)) {
      if (getAdultTotal(part) <= 0) continue;
      cohorts.push({
        ...part,
        yearsSearching: Math.max(0, part.yearsSearching)
      });
    }
    setMobileAdultCohorts(cohorts);
  }

  /**
   * First tries up to three burgs (placeAdults). Who left a village that can keep them then mostly
   * goes home; any other failed first-year search remains mobile;
   * a repeated failure becomes a frontier applicant, a bandit cohort, or mortality.
   *
   * Frontier-bound cohorts are aggregated straight into the host's frontier applicant pool
   * (docs/plan/megacity-food-import-economy.md §4.1) rather than held as an ever-growing list —
   * `advanceFrontierExpansion` drains that pool directly. Older saves may still carry leftover
   * `frontierAdultCohorts` from before this change; those are swept into the pool once here so
   * that population isn't left permanently stranded.
   */
  resolveMobileAdults(world: Readonly<WorldContext>, rng: UrbanLaborRandom): UrbanMobilityResult {
    const legacyFrontierApplicants = getFrontierAdultCohorts();
    if (legacyFrontierApplicants.length) {
      for (const cohort of legacyFrontierApplicants) {
        addFrontierApplicants(cohort.originState, cohort.maleAdults, cohort.femaleAdults);
      }
      setFrontierAdultCohorts([]);
    }

    const stillSearching: MobileAdultCohort[] = [];
    const frontierApplicants: MobileAdultCohort[] = [];
    const bandits = getBanditCohorts();
    let settledAdults = 0;
    let banditAdults = 0;
    let deaths = 0;

    const seekers = getMobileAdultCohorts().map(cohort => ({ ...cohort }));
    const seekingAdults = seekers.reduce((sum, cohort) => sum + getAdultTotal(cohort), 0);
    this.placeAdults(world, seekers);
    // Who found no room across the border searches at home the same year (§4.7).
    const turnedBack = seekers.filter(cohort => cohort.destinationStateIds?.length && getAdultTotal(cohort) > 0);
    for (const cohort of turnedBack) cohort.destinationStateIds = undefined;
    if (turnedBack.length) this.placeAdults(world, turnedBack);
    settledAdults = seekingAdults - seekers.reduce((sum, cohort) => sum + getAdultTotal(cohort), 0);

    for (const permanentlyUnresolved of seekers) {
      if (permanentlyUnresolved.returnsHome && permanentlyUnresolved.yearsSearching < 1) {
        sendHome(world, permanentlyUnresolved, 1 - WANDERER_SHARE);
      }
      const unresolved = InnStays.admitTemporaryLodgers(
        permanentlyUnresolved,
        this.getNearbyBurgs(world, permanentlyUnresolved)
      );
      const remainingAdults = getAdultTotal(unresolved);
      if (remainingAdults <= 0) continue;

      if (unresolved.yearsSearching < 1) {
        stillSearching.push({
          ...unresolved,
          yearsSearching: unresolved.yearsSearching + 1
        });
        continue;
      }

      const outcome = rng.rand();
      if (outcome < 0.35) {
        frontierApplicants.push(unresolved);
        addFrontierApplicants(unresolved.originState, unresolved.maleAdults, unresolved.femaleAdults);
      } else if (outcome < 0.6) {
        bandits.push({
          originCell: unresolved.originCell,
          targetState: unresolved.originState,
          maleAdults: unresolved.maleAdults,
          femaleAdults: unresolved.femaleAdults
        });
        banditAdults += remainingAdults;
      } else {
        deaths += remainingAdults;
        recordDeaths(unresolved.originState, remainingAdults * (world.populationRate || 1), "other");
      }
    }

    setMobileAdultCohorts(stillSearching);
    setBanditCohorts(bandits);
    return { settledAdults, frontierApplicants, banditAdults, deaths };
  }

  /** Converts stored outlaw cohorts into a bounded per-state risk multiplier for TradeSecurity. */
  getBanditPressureByState(): ReadonlyMap<number, number> {
    const adultsByState = new Map<number, number>();
    for (const cohort of getBanditCohorts()) {
      adultsByState.set(cohort.targetState, (adultsByState.get(cohort.targetState) ?? 0) + getAdultTotal(cohort));
    }
    return new Map([...adultsByState].map(([stateId, adults]) => [stateId, Math.min(1, adults / 20)]));
  }

  /**
   * Quarterly: each bandit cohort raids its origin cell's Market for its basic food need,
   * taken from a randomly chosen non-empty age bucket rather than the normal oldest-first
   * FIFO order (docs/plan/megacity-food-import-economy.md §4.1 — raiding deliberately
   * disrupts, rather than follows, ordinary consumption/export). Bandits never return to
   * rural or urban population; a cohort that keeps missing its raid target shrinks instead.
   */
  raidBanditFood(world: Readonly<WorldContext>, rng: UrbanLaborRandom): BanditRaidResult {
    const populationRate = world.populationRate || 1;
    const marketCellColumn = getMarketCellColumn();
    const marketById = new Map(getMarkets().map(market => [market.i, market]));
    const survivors: BanditCohort[] = [];
    let weakenedCohorts = 0;
    let shrunkCohorts = 0;
    let totalRaided = 0;
    let totalShortfall = 0;

    for (const cohort of getBanditCohorts()) {
      const adults = getAdultTotal(cohort);
      if (adults <= 0) continue;

      const marketId = marketCellColumn[cohort.originCell];
      const ledger = marketId ? marketById.get(marketId)?.foodLedger : undefined;
      const raidCapacity = (adults * GROSS_FOOD_NEED) / 4;
      const raided = ledger ? raidRandomFoodStockBucket(ledger, raidCapacity, rng) : 0;
      const shortfallRate = raidCapacity > 0 ? Math.max(0, 1 - raided / raidCapacity) : 0;

      totalRaided += raided;
      totalShortfall += Math.max(0, raidCapacity - raided);
      if (shortfallRate >= RAID_WEAKENED_SHORTFALL) weakenedCohorts++;

      const consecutiveShortfallQuarters =
        shortfallRate >= RAID_SEVERE_SHORTFALL ? (cohort.consecutiveShortfallQuarters ?? 0) + 1 : 0;

      let { maleAdults, femaleAdults } = cohort;
      if (consecutiveShortfallQuarters >= RAID_SHRINK_QUARTERS) {
        const survivingRatio = Math.max(0, 1 - shortfallRate * RAID_SHRINK_FACTOR);
        const lost = (maleAdults + femaleAdults) * (1 - survivingRatio);
        maleAdults *= survivingRatio;
        femaleAdults *= survivingRatio;
        shrunkCohorts++;
        recordDeaths(cohort.targetState, lost * populationRate, "other");
      }

      if (maleAdults + femaleAdults > 0.001) {
        survivors.push({
          ...cohort,
          maleAdults,
          femaleAdults,
          consecutiveShortfallQuarters
        });
      }
    }

    setBanditCohorts(survivors);
    return { weakenedCohorts, shrunkCohorts, totalRaided, totalShortfall };
  }

  clear(): void {
    setUrbanLaborIntakes([]);
    setMobileAdultCohorts([]);
    setFrontierAdultCohorts([]);
    setBanditCohorts([]);
  }

  /**
   * Job seekers apply to up to three towns, one a round: each time the town with the best mix of open
   * places and nearness (a gravity rule: places over squared distance). A town takes the nearest
   * applicants first, so the result does not depend on the order of the cells
   * (docs/plan/megacity-food-import-economy.md §4.1, §4.8). Takes the placed adults off `seekers`.
   */
  private placeAdults(world: Readonly<WorldContext>, seekers: readonly MobileAdultCohort[]): void {
    const reach = Math.hypot(world.graphWidth, world.graphHeight) * MAX_WALK_DISTANCE_FRACTION;
    const near = world.graphWidth * NEAR_TOWN_DISTANCE_FRACTION;
    const openByState = new Map<number, { intake: UrbanLaborIntakeRecord; burg: Burg }[]>();
    for (const intake of getUrbanLaborIntakes()) {
      const burg = world.pack.burgs[intake.burgId];
      if (!burg?.i || burg.removed || !(intake.remainingAdults > 0)) continue;
      const stateId = burg.state ?? 0;
      const open = openByState.get(stateId);
      if (open) open.push({ intake, burg });
      else openByState.set(stateId, [{ intake, burg }]);
    }

    const tried = seekers.map(() => new Set<number>());
    for (let round = 0; round < MAX_CITY_SEARCHES; round++) {
      const applicants = new Map<UrbanLaborIntakeRecord, { seeker: number; distance: number }[]>();
      for (let seeker = 0; seeker < seekers.length; seeker++) {
        const cohort = seekers[seeker];
        const origin = world.pack.cells.p[cohort.originCell];
        if (!origin || getAdultTotal(cohort) <= 0) continue;
        const states = cohort.destinationStateIds?.length ? cohort.destinationStateIds : [cohort.originState];
        let best: { intake: UrbanLaborIntakeRecord; distance: number; pull: number } | undefined;
        for (const stateId of states) {
          for (const { intake, burg } of openByState.get(stateId) ?? []) {
            if (!(intake.remainingAdults > 0) || burg.i === cohort.excludeBurgId || tried[seeker].has(burg.i!))
              continue;
            const distance = distanceTo(origin, burg);
            if (distance > reach) continue;
            const felt = Math.max(near, distance);
            const pull = intake.remainingAdults / (felt * felt);
            if (!best || pull > best.pull) best = { intake, distance, pull };
          }
        }
        if (!best) continue;
        tried[seeker].add(best.intake.burgId);
        const queue = applicants.get(best.intake);
        if (queue) queue.push({ seeker, distance: best.distance });
        else applicants.set(best.intake, [{ seeker, distance: best.distance }]);
      }
      if (!applicants.size) break;

      for (const [intake, queue] of applicants) {
        const burg = world.pack.burgs[intake.burgId];
        queue.sort(
          (a, b) =>
            a.distance - b.distance ||
            seekers[a.seeker].originCell - seekers[b.seeker].originCell ||
            a.seeker - b.seeker
        );
        for (const { seeker } of queue) {
          const cohort = seekers[seeker];
          const accepted = Math.min(getAdultTotal(cohort), intake.remainingAdults);
          if (accepted <= 0) break;
          const [male, female] = splitAdults(cohort, accepted);
          addAdultsToBurg(burg, male, female);
          recordCrossing(world, cohort.originState, burg.state ?? 0, male + female);
          cohort.maleAdults -= male;
          cohort.femaleAdults -= female;
          intake.remainingAdults -= accepted;
        }
      }
    }
    setUrbanLaborIntakes(getUrbanLaborIntakes());
  }

  private getNearbyBurgs(world: Readonly<WorldContext>, cohort: MobileAdultCohort): Burg[] {
    const origin = world.pack.cells.p[cohort.originCell];
    if (!origin) return [];
    const maximumDistance = Math.hypot(world.graphWidth, world.graphHeight) * MAX_WALK_DISTANCE_FRACTION;
    const destinations = cohort.destinationStateIds?.length ? cohort.destinationStateIds : [cohort.originState];
    return world.pack.burgs
      .filter((burg): burg is Burg => {
        if (!burg?.i || burg.removed || !destinations.includes(burg.state ?? 0)) return false;
        return Math.hypot(burg.x - origin[0], burg.y - origin[1]) <= maximumDistance;
      })
      .sort((left, right) => distanceTo(origin, left) - distanceTo(origin, right))
      .slice(0, MAX_CITY_SEARCHES);
  }
}

export function calculateAnnualUrbanLaborIntake(
  burg: Pick<Burg, "population" | "demographics">,
  businessCycle: number,
  localVariation: number,
  intakeRate = DEFAULT_ANNUAL_URBAN_INTAKE_RATE
): number {
  const population = Math.max(0, burg.population ?? 0);
  const capacity = Math.max(0, burg.demographics?.effectiveCapacity ?? burg.demographics?.capacity ?? 0);
  const remainingCapacity = Math.max(0, capacity - population);
  return Math.min(
    remainingCapacity,
    population * Math.max(0, intakeRate) * Math.max(0, businessCycle) * Math.max(0, localVariation)
  );
}

/**
 * "megacity" mode: a Burg takes new adults for the jobs its `employmentDemand` leaves unfilled
 * (docs/plan/urban-employment-demand.md §3.6), no faster than the ordinary yearly rate, and for the
 * places of the dead its own births do not replace (`vacancyRatePerYear`): a town whose trades are
 * full still had to refill its workshops every year, which is what most migrants came for.
 * The first needs free capacity; the second only that the town is not already over it.
 */
export function calculateAnnualUrbanLaborIntakeFromEmploymentDemand(
  burg: Pick<Burg, "population" | "demographics" | "birthDeficitRate" | "waterSecurity">,
  employmentDemand: number,
  businessCycle: number,
  localVariation: number
): number {
  const population = Math.max(0, burg.population ?? 0);
  const capacity = Math.max(0, burg.demographics?.effectiveCapacity ?? burg.demographics?.capacity ?? 0);
  if (population > capacity) return 0;
  const currentAdultPopulation = Math.max(
    0,
    (burg.demographics?.maleAdults ?? 0) + (burg.demographics?.femaleAdults ?? 0)
  );
  const unfilledDemand = Math.max(0, employmentDemand - currentAdultPopulation);
  const pace = Math.max(0, businessCycle) * Math.max(0, localVariation);
  const newPlaces = Math.min(
    capacity - population,
    unfilledDemand * pace,
    population * DEFAULT_ANNUAL_URBAN_INTAKE_RATE * pace
  );
  return newPlaces + population * vacancyRatePerYear(burg);
}

/** Puts `share` of the cohort back into its village. */
function sendHome(world: Readonly<WorldContext>, cohort: MobileAdultCohort, share: number): void {
  const { cells } = world.pack;
  const maleAdults = Math.max(0, cohort.maleAdults) * share;
  const femaleAdults = Math.max(0, cohort.femaleAdults) * share;
  if (!(maleAdults + femaleAdults > 0)) return;
  const home = getCellDemographics(cells, cohort.originCell);
  setCellDemographics(cells, cohort.originCell, {
    ...home,
    maleAdults: home.maleAdults + maleAdults,
    femaleAdults: home.femaleAdults + femaleAdults
  });
  cohort.maleAdults -= maleAdults;
  cohort.femaleAdults -= femaleAdults;
}

function getAdultTotal(cohort: Pick<MobileAdultCohort, "maleAdults" | "femaleAdults">): number {
  return Math.max(0, cohort.maleAdults) + Math.max(0, cohort.femaleAdults);
}

function splitAdults(cohort: MobileAdultCohort, accepted: number): [number, number] {
  const total = getAdultTotal(cohort);
  if (total <= 0) return [0, 0];
  const male = Math.min(Math.max(0, cohort.maleAdults), accepted * (Math.max(0, cohort.maleAdults) / total));
  return [male, Math.min(Math.max(0, cohort.femaleAdults), accepted - male)];
}

function addAdultsToBurg(burg: Burg, maleAdults: number, femaleAdults: number): void {
  if (!burg.demographics) return;
  burg.demographics.maleAdults += maleAdults;
  burg.demographics.femaleAdults += femaleAdults;
  burg.population = Math.max(0, burg.population ?? 0) + maleAdults + femaleAdults;
}

function distanceTo(origin: readonly [number, number], burg: Pick<Burg, "x" | "y">): number {
  return Math.hypot(burg.x - origin[0], burg.y - origin[1]);
}

/** Deducts up to `amount` from one randomly chosen non-empty age bucket; returns the amount taken. */
function raidRandomFoodStockBucket(ledger: FoodLedger, amount: number, rng: UrbanLaborRandom): number {
  return trackGranary(ledger, "granary.raid", () => raidRandomFoodStockBucketNow(ledger, amount, rng));
}

function raidRandomFoodStockBucketNow(ledger: FoodLedger, amount: number, rng: UrbanLaborRandom): number {
  if (amount <= 0) return 0;
  const nonEmptyKeys = FOOD_STOCK_AGE_KEYS.filter(key => (ledger[key] ?? 0) > 0);
  if (!nonEmptyKeys.length) return 0;
  const key = nonEmptyKeys[Math.floor(rng.rand() * nonEmptyKeys.length)] ?? nonEmptyKeys[0];
  const raided = Math.min(amount, ledger[key] ?? 0);
  ledger[key] = (ledger[key] ?? 0) - raided;
  return raided;
}

export const UrbanLaborIntake = new UrbanLaborIntakeModule();
