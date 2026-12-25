import {
  getAdministrationEmployment,
  getConstructionOperations,
  getCraftEmploymentRecords,
  getMarkets,
  getMineOperations,
  getMineralDeposits,
  getQuarryOperations,
  getSmelterOperations,
  getStrategicLaborMarkets,
  getVolcanicOperations,
  getWorldContext,
  setAdministrationEmployment,
  setBasicEmploymentSummary
} from "@/extensions/economy/economyContext";
import { getBurgDemographics, mapSetting } from "@/extensions/hostCore";
import type { Burg } from "@/extensions/hostTypes";
import { getMarketSettings } from "@/simulation/marketSettings";
import { type AdministrationEmploymentRecord, getAdministrationRequiredWorkers } from "./administrationEmployment";
import {
  getRequiredDwellings,
  isBrickGoodAvailable,
  normalizeConstructionOperation,
  resolveBurgCultureType
} from "./constructionEmployment";
import { getConstructionMacroRequiredPoints } from "./constructionJobPostings";
import { peopleToPoints } from "./craftScale";
import {
  getMineEmploymentPeople,
  getMineHiringShare,
  getMineRequiredWorkers,
  setWorksCrewCheck
} from "./mineOperations";
import type { MineOperation } from "./mineralResources";
import { getQuarryHiringShare, getQuarryRequiredWorkers } from "./quarryOperations";
import { type BasicEmploymentSummaryRecord, buildBasicEmploymentSummary } from "./serviceEmployment";
import { getSmelterCrewPeople, getSmelterHiringShare, getSmelterRequiredWorkers } from "./smelterOperations";
import { STRATEGIC_OCCUPATIONS, type StrategicOccupation } from "./strategicLaborMarketsTypes";
import { getVolcanicRequiredWorkers } from "./volcanicOperations";

/** The non-`"trade"` strategic occupations (§2.3) — raw-material supply for shipbuilding and general Wood, e.g. forestry (§3.8, Phase 7). */
const STRATEGIC_INDUSTRY_OCCUPATIONS: readonly StrategicOccupation[] = STRATEGIC_OCCUPATIONS.filter(
  occupation => occupation !== "trade"
);

/** Share of an operation's `requiredWorkers` it may gain or lose in a single reconciliation year. */
const MAX_ANNUAL_WORKER_CHANGE_SHARE = 0.25;
/** Floor on the annual step so small operations (low richness, low capacity) still move. */
const MIN_ANNUAL_WORKER_CHANGE = 1;

interface BasicEmploymentSlot {
  requiredWorkers: number;
  getWorkers: () => number;
  setWorkers: (value: number) => void;
}

interface MarketWorkforceSlot extends BasicEmploymentSlot {
  burgId: number;
}

/**
 * Annual, Burg-anchored reconciliation of basic-industry employment: state administration
 * (docs/plan/urban-employment-demand.md §3.4, Phase 3), mining/smelting (§3.2, Phase 1), and
 * quarrying/construction (docs/plan/urban-construction-industry.md §3.2-3.3, Phase 1-2). Each
 * slot's `workers` is a subset of its available adult workforce (§0 design decision) — it never
 * writes `burg.population`/`demographics`. Within a shared Burg, administration is
 * allocated first (a state's capital needs governing regardless of whether it also sits on a
 * mineral deposit), then quarries, then Volcanic Ash works, then construction (masons, then
 * carpenters). Mines and smelters retain a physical owner Burg but draw from every adult in their
 * market's Burgs: a resource site near a hamlet must not leave a well-populated market unable to
 * staff its industry. Within that shared market pool, smelters are allocated before mines so Ore
 * buffers can become downstream Ingots. No cross-market share cap is applied (§5.1 decision 2).
 *
 * Also aggregates each Burg's `basicEmploymentDemand` and derives `serviceEmploymentDemand`
 * (§3.5) from it, into `basicEmploymentSummary` (Phase 4). Market-anchored `"trade"`
 * employment (§3.3, Phase 2) is read here, not reallocated: `LaborMarket.workersByOccupation`
 * is already reconciled monthly against the Market's own workforce pool
 * (`reconcileStrategicLaborMarkets` in `strategicLaborMarkets.ts`), so this only attributes the
 * current trade headcount to its market's `centerBurgId` — it does not compete for, or draw
 * down, that Burg's adult pool a second time here. Craft/manufacturing employment (§3.7, Phase
 * 6) follows the same read-only pattern: `production/workerLoop.ts`'s worker loop already
 * decides monthly how much of a Burg's population goes into recipe-based Goods, so this only
 * reads the smoothed `craftEmployment` figure. The remaining `LaborMarket` occupations —
 * forestry/sailmaking/ropeMaking/tarBurning (§3.8, Phase 7) — are read the same read-only way as
 * `"trade"`: they already exist as a real `workersByOccupation` cohort (§2.3), just never
 * attributed to a Burg before this.
 *
 * Call once per simulation year, gated the same way as `UrbanLaborIntake.updateAnnualState()`.
 */
export function reconcileAnnualBasicEmploymentWorkers(options?: { initial?: boolean }): void {
  const slotsByBurg = new Map<number, BasicEmploymentSlot[]>();
  const marketWorkforceSlots = new Map<number, MarketWorkforceSlot[]>();
  const burgs = getWorldContext().pack.burgs;

  const populationRate = Math.max(0, getWorldContext().populationRate ?? 0) || 1;
  const previousAdministrationByBurg = new Map(getAdministrationEmployment().map(record => [record.burgId, record]));
  const administrationRecords: AdministrationEmploymentRecord[] = [];
  for (const state of getWorldContext().pack.states ?? []) {
    if (!state?.i || state.removed || !state.capital) continue;
    const capitalBurg = burgs[state.capital];
    if (!capitalBurg?.i || capitalBurg.removed) continue;

    const record: AdministrationEmploymentRecord = {
      burgId: capitalBurg.i,
      stateId: state.i,
      workers: previousAdministrationByBurg.get(capitalBurg.i)?.workers ?? 0
    };
    administrationRecords.push(record);
    const capitalDemographics = getBurgDemographics(capitalBurg);
    pushSlot(slotsByBurg, capitalBurg.i, {
      requiredWorkers: getAdministrationRequiredWorkers(
        state,
        capitalDemographics.maleAdults + capitalDemographics.femaleAdults,
        populationRate
      ),
      getWorkers: () => record.workers,
      setWorkers: value => {
        record.workers = value;
      }
    });
  }

  for (const [marketId, slots] of collectExtractionSlots(populationRate)) {
    for (const slot of slots) pushMarketWorkforceSlot(marketWorkforceSlots, marketId, slot);
  }

  for (const quarry of getQuarryOperations()) {
    if (!quarry.active || !quarry.burgId) continue;
    // Quarry output is per head (BASE_ANNUAL_STONE_TONS_PER_WORKER), so its slots are a crew of that many people.
    const required = getQuarryRequiredWorkers(quarry);
    pushSlot(
      slotsByBurg,
      quarry.burgId,
      crewSlot(
        required,
        peopleToPoints(required, populationRate),
        () => quarry.quarryWorkers,
        value => {
          quarry.quarryWorkers = value;
        },
        getQuarryHiringShare(quarry)
      )
    );
  }

  for (const volcanicWorks of getVolcanicOperations()) {
    if (!volcanicWorks.active || !volcanicWorks.burgId) continue;
    const required = getVolcanicRequiredWorkers(volcanicWorks);
    pushSlot(
      slotsByBurg,
      volcanicWorks.burgId,
      crewSlot(
        required,
        peopleToPoints(required, populationRate),
        () => volcanicWorks.volcanicWorkers,
        value => {
          volcanicWorks.volcanicWorkers = value;
        }
      )
    );
  }

  const brickAvailable = isBrickGoodAvailable();
  const highFantasy = mapSetting("culturesSet") === "highFantasy";
  for (const construction of getConstructionOperations()) {
    if (!construction.active || !construction.burgId) continue;
    const burg = burgs[construction.burgId];
    if (!burg || burg.removed || burg.group === "fort") continue;
    const operation = normalizeConstructionOperation(construction, burg, populationRate);
    const demographics = getBurgDemographics(burg);
    const adults = Math.max(0, demographics.maleAdults + demographics.femaleAdults);
    const requiredDwellings = getRequiredDwellings(burg.population ?? 0, populationRate);
    // Macro target only — reserve a share of full demand for hire-board openings
    // so anonymous reconcile does not wipe seats a player could apply for.
    const required = getConstructionMacroRequiredPoints({ ...operation, requiredDwellings }, adults, populationRate, {
      cultureType: resolveBurgCultureType(burg),
      highFantasy,
      brickAvailable
    });
    // Named hire-board seats live outside anonymous masonWorkers/carpenterWorkers pools.
    pushSlot(slotsByBurg, operation.burgId, {
      requiredWorkers: required.mason,
      getWorkers: () => operation.masonWorkers,
      setWorkers: value => {
        operation.masonWorkers = Math.max(0, value);
      }
    });
    pushSlot(slotsByBurg, operation.burgId, {
      requiredWorkers: required.carpenter,
      getWorkers: () => operation.carpenterWorkers,
      setWorkers: value => {
        operation.carpenterWorkers = Math.max(0, value);
      }
    });
  }

  const tradeWorkersByBurg = getTradeWorkersByBurg();
  const strategicIndustryWorkersByBurg = getStrategicIndustryWorkersByBurg();
  const craftWorkersByBurg = new Map(getCraftEmploymentRecords().map(record => [record.burgId, record.workers]));

  const localWorkersByBurg = new Map<number, number>();
  for (const [burgId, slots] of slotsByBurg) {
    const burg = burgs[burgId];
    if (!burg) continue;
    localWorkersByBurg.set(burgId, reconcileSlots(slots, getAdults(burg), options?.initial === true));
  }

  const marketWorkersByBurg = new Map<number, number>();
  for (const [marketId, slots] of marketWorkforceSlots) {
    const availableAdults = getMarketAdults(marketId, burgs, localWorkersByBurg);
    reconcileSlots(slots, availableAdults, options?.initial === true);
    for (const slot of slots) {
      marketWorkersByBurg.set(slot.burgId, (marketWorkersByBurg.get(slot.burgId) ?? 0) + slot.getWorkers());
    }
  }

  const summaryBurgIds = new Set<number>([
    ...localWorkersByBurg.keys(),
    ...marketWorkersByBurg.keys(),
    ...tradeWorkersByBurg.keys(),
    ...strategicIndustryWorkersByBurg.keys(),
    ...craftWorkersByBurg.keys()
  ]);
  const constructionWorkersByBurg = new Map<number, number>();
  for (const construction of getConstructionOperations()) {
    if (!construction.active || !construction.burgId) continue;
    const workers = (construction.masonWorkers ?? 0) + (construction.carpenterWorkers ?? 0);
    constructionWorkersByBurg.set(
      construction.burgId,
      (constructionWorkersByBurg.get(construction.burgId) ?? 0) + workers
    );
  }

  const summaryRecords: BasicEmploymentSummaryRecord[] = [];
  for (const burgId of summaryBurgIds) {
    if (!burgs[burgId]) continue;
    // Administration, extraction and the shipbuilding supply occupations earn from outside the
    // town; its builders, workshops and traders serve it (serviceEmployment.ts).
    const exportEmployment =
      Math.max(0, (localWorkersByBurg.get(burgId) ?? 0) - (constructionWorkersByBurg.get(burgId) ?? 0)) +
      (marketWorkersByBurg.get(burgId) ?? 0) +
      (strategicIndustryWorkersByBurg.get(burgId) ?? 0);
    const basicEmploymentDemand =
      (localWorkersByBurg.get(burgId) ?? 0) +
      (marketWorkersByBurg.get(burgId) ?? 0) +
      (tradeWorkersByBurg.get(burgId) ?? 0) +
      (strategicIndustryWorkersByBurg.get(burgId) ?? 0) +
      (craftWorkersByBurg.get(burgId) ?? 0);
    summaryRecords.push(buildBasicEmploymentSummary(burgId, basicEmploymentDemand, exportEmployment));
  }

  setAdministrationEmployment(administrationRecords);
  setBasicEmploymentSummary(summaryRecords);
}

/**
 * Reads (does not reallocate) each market's current LaborMarket headcount for the given
 * occupation(s) and attributes the sum to that market's `centerBurgId`. Shared by
 * `getTradeWorkersByBurg()` (§3.3, Phase 2) and `getStrategicIndustryWorkersByBurg()`
 * (§3.8, Phase 7).
 */
function getStrategicOccupationWorkersByBurg(occupations: readonly StrategicOccupation[]): Map<number, number> {
  const workersByBurg = new Map<number, number>();
  const laborMarketByMarketId = new Map(
    getStrategicLaborMarkets().map(laborMarket => [laborMarket.marketId, laborMarket])
  );
  for (const market of getMarkets()) {
    if (!market.centerBurgId) continue;
    const laborMarket = laborMarketByMarketId.get(market.i);
    if (!laborMarket) continue;
    const workers = occupations.reduce(
      (sum, occupation) => sum + (laborMarket.workersByOccupation[occupation] ?? 0),
      0
    );
    if (workers <= 0) continue;
    workersByBurg.set(market.centerBurgId, (workersByBurg.get(market.centerBurgId) ?? 0) + workers);
  }
  return workersByBurg;
}

/**
 * Reads (does not reallocate) each market's current `"trade"` LaborMarket headcount
 * (§3.3, Phase 2) and attributes it to that market's `centerBurgId`. Exported so the
 * Employment Overview debug dialog (Phase 5) can show the same breakdown the annual
 * reconciliation uses, without duplicating the attribution logic.
 */
export function getTradeWorkersByBurg(): Map<number, number> {
  return getStrategicOccupationWorkersByBurg(["trade"]);
}

/**
 * Reads (does not reallocate) the sum of every non-`"trade"` LaborMarket occupation —
 * forestry/sailmaking/ropeMaking/tarBurning, the raw-material supply chain for shipbuilding
 * and general Wood (§2.3, §3.8, Phase 7) — and attributes it to each market's `centerBurgId`.
 * These cohorts existed since before this plan (shipbuilding-industrial-policy.md §4.5) but
 * were never attributed to a Burg's `basicEmploymentDemand` until now.
 */
export function getStrategicIndustryWorkersByBurg(): Map<number, number> {
  return getStrategicOccupationWorkersByBurg(STRATEGIC_INDUSTRY_OCCUPATIONS);
}

/**
 * The market workforce slots of the mines and smelters (docs/plan/urban-employment-demand.md §3.2): each site's
 * crew in population points, hired at its hiring share. Refining precedes extraction because an Ore buffer is
 * useful while a zero-worker smelter blocks every downstream metal Good.
 */
function collectExtractionSlots(populationRate: number): Map<number, MarketWorkforceSlot[]> {
  const slotsByMarket = new Map<number, MarketWorkforceSlot[]>();
  const depositsById = new Map(getMineralDeposits().map(deposit => [deposit.i, deposit]));
  // The share each deposit's smelter hires, which caps its mine's ore crew (`mineHiringBasis` `smelterCap`).
  const smelterShareByDeposit = new Map<number, number>();
  // Resource operations retain their physical site, but their labor comes from the whole market.
  // Refining precedes extraction because an Ore buffer is useful while a zero-worker smelter
  // blocks every downstream metal Good.
  for (const smelter of getSmelterOperations()) {
    if (!smelter.active || !smelter.burgId || !smelter.marketId) continue;
    const hiringShare = getSmelterHiringShare(smelter, depositsById.get(smelter.depositId));
    smelterShareByDeposit.set(smelter.depositId, hiringShare);
    pushMarketWorkforceSlot(slotsByMarket, smelter.marketId, {
      burgId: smelter.burgId,
      ...crewSlot(
        getSmelterRequiredWorkers(smelter),
        peopleToPoints(getSmelterCrewPeople(smelter, depositsById.get(smelter.depositId)), populationRate),
        () => smelter.workers,
        value => {
          smelter.workers = value;
        },
        hiringShare
      )
    });
  }

  for (const mine of getMineOperations()) {
    // A debug-pinned crew neither changes nor draws on the market's adults (simulation-debug-commands.md §3.3).
    if (!mine.active || !mine.burgId || !mine.marketId || mine.debugPin?.workers) continue;
    const deposit = depositsById.get(mine.depositId);
    if (!deposit) continue;
    pushMarketWorkforceSlot(slotsByMarket, mine.marketId, {
      burgId: mine.burgId,
      ...crewSlot(
        getMineRequiredWorkers(deposit),
        peopleToPoints(getMineEmploymentPeople(deposit, mine), populationRate),
        () => mine.workers,
        value => {
          mine.workers = value;
        },
        getMineHiringShare(mine, deposit, smelterShareByDeposit.get(mine.depositId))
      )
    });
  }
  return slotsByMarket;
}

/**
 * Adults each town's own slots (administration, quarries, Volcanic Ash works, construction) hold now, read
 * without reconciling them: the monthly crew review of the mines and smelters takes the market's adults that
 * the yearly reconciliation left (`reviewExtractionCrews()`). Mirrors the slots' `getWorkers` in
 * `reconcileAnnualBasicEmploymentWorkers()`.
 */
function getLocalWorkersByBurg(populationRate: number): Map<number, number> {
  const burgs = getWorldContext().pack.burgs;
  const workersByBurg = new Map<number, number>();
  const add = (burgId: number, workers: number) => {
    if (!(workers > 0)) return;
    workersByBurg.set(burgId, (workersByBurg.get(burgId) ?? 0) + workers);
  };
  for (const record of getAdministrationEmployment()) add(record.burgId, record.workers);
  for (const quarry of getQuarryOperations()) {
    if (!quarry.active || !quarry.burgId) continue;
    const required = getQuarryRequiredWorkers(quarry);
    add(quarry.burgId, quarry.quarryWorkers * crewScale(required, peopleToPoints(required, populationRate)));
  }
  for (const works of getVolcanicOperations()) {
    if (works.active && works.burgId) add(works.burgId, works.volcanicWorkers);
  }
  for (const construction of getConstructionOperations()) {
    if (!construction.active || !construction.burgId) continue;
    const burg = burgs[construction.burgId];
    if (!burg || burg.removed || burg.group === "fort") continue;
    add(construction.burgId, (construction.masonWorkers ?? 0) + (construction.carpenterWorkers ?? 0));
  }
  return workersByBurg;
}

/**
 * A market takes the mines of its territory, with their smelters, only while its adults left by its towns' own slots
 * can crew them beside the works it already has (docs/plan/arms-stockpile.md §9.13 H30).
 */
export function canMarketCrewWorks(marketId: number, moving: readonly MineOperation[]): boolean {
  const world = getWorldContext();
  const populationRate = Math.max(0, world.populationRate ?? 0) || 1;
  const adults = getMarketAdults(marketId, world.pack.burgs, getLocalWorkersByBurg(populationRate));
  const depositsById = new Map(getMineralDeposits().map(deposit => [deposit.i, deposit]));
  const movingDeposits = new Set(moving.map(operation => operation.depositId));
  let crew = 0;
  for (const operation of moving) {
    const deposit = depositsById.get(operation.depositId);
    if (deposit) crew += peopleToPoints(getMineEmploymentPeople(deposit, operation), populationRate);
  }
  for (const smelter of getSmelterOperations()) {
    if (!smelter.active) continue;
    const ownMarket = smelter.marketId === marketId && !movingDeposits.has(smelter.depositId);
    if (!ownMarket && !movingDeposits.has(smelter.depositId)) continue;
    crew += peopleToPoints(getSmelterCrewPeople(smelter, depositsById.get(smelter.depositId)), populationRate);
  }
  for (const mine of getMineOperations()) {
    if (!mine.active || mine.marketId !== marketId || movingDeposits.has(mine.depositId)) continue;
    const deposit = depositsById.get(mine.depositId);
    if (deposit) crew += peopleToPoints(getMineEmploymentPeople(deposit, mine), populationRate);
  }
  return crew <= adults;
}
setWorksCrewCheck(canMarketCrewWorks);

/** One extraction site's crew as the crew review reckons it, in population points. */
export interface ExtractionStaffingRow {
  kind: "mine" | "smelter";
  id: number;
  depositId: number;
  /** The crew at full staffing. */
  crewPoints: number;
  /** The share of it hired at the site's prices or stock months. */
  hiringShare: number;
  /** The crew now. */
  workerPoints: number;
}

/**
 * Read-only view of the mines' and smelters' crews by market, in the order the crew review fills them, with the
 * market's adults its towns' own slots leave (docs/plan/arms-stockpile.md §9.13 H35, H36). Measurement scripts read
 * it; the simulation does not.
 */
export function getExtractionStaffing(): Map<number, { adults: number; rows: ExtractionStaffingRow[] }> {
  const world = getWorldContext();
  const populationRate = Math.max(0, world.populationRate ?? 0) || 1;
  const local = getLocalWorkersByBurg(populationRate);
  const depositsById = new Map(getMineralDeposits().map(deposit => [deposit.i, deposit]));
  const result = new Map<number, { adults: number; rows: ExtractionStaffingRow[] }>();
  const entry = (marketId: number) => {
    let found = result.get(marketId);
    if (!found) {
      found = { adults: getMarketAdults(marketId, world.pack.burgs, local), rows: [] };
      result.set(marketId, found);
    }
    return found;
  };
  const smelterShareByDeposit = new Map<number, number>();
  for (const smelter of getSmelterOperations()) {
    if (!smelter.active || !smelter.burgId || !smelter.marketId) continue;
    const deposit = depositsById.get(smelter.depositId);
    const hiringShare = getSmelterHiringShare(smelter, deposit);
    smelterShareByDeposit.set(smelter.depositId, hiringShare);
    const crewPoints = peopleToPoints(getSmelterCrewPeople(smelter, deposit), populationRate);
    entry(smelter.marketId).rows.push({
      kind: "smelter",
      id: smelter.i,
      depositId: smelter.depositId,
      crewPoints,
      hiringShare,
      workerPoints: smelter.workers * crewScale(getSmelterRequiredWorkers(smelter), crewPoints)
    });
  }
  for (const mine of getMineOperations()) {
    if (!mine.active || !mine.burgId || !mine.marketId || mine.debugPin?.workers) continue;
    const deposit = depositsById.get(mine.depositId);
    if (!deposit) continue;
    const crewPoints = peopleToPoints(getMineEmploymentPeople(deposit, mine), populationRate);
    entry(mine.marketId).rows.push({
      kind: "mine",
      id: mine.i,
      depositId: mine.depositId,
      crewPoints,
      hiringShare: getMineHiringShare(mine, deposit, smelterShareByDeposit.get(mine.depositId)),
      workerPoints: mine.workers * crewScale(getMineRequiredWorkers(deposit), crewPoints)
    });
  }
  return result;
}

/**
 * Reviews the mines' and smelters' crews against the market's adults, every `extractionCrewReviewMonths`
 * months (docs/plan/iron-distribution.md §5 J-1.6 step 2), by the market rule of the yearly reconciliation.
 * Reviewed only with the year, a mine that cut its crew for a glut kept it cut for a year after its ore ran out,
 * and hired again a year late. The towns' own slots and the employment summary stay yearly.
 */
export function reviewExtractionCrews(monthIndex: number): void {
  const interval = Math.max(1, Math.round(getMarketSettings().extractionCrewReviewMonths));
  if (monthIndex % interval !== 0) return;
  const burgs = getWorldContext().pack.burgs;
  const populationRate = Math.max(0, getWorldContext().populationRate ?? 0) || 1;
  const localWorkersByBurg = getLocalWorkersByBurg(populationRate);
  for (const [marketId, slots] of collectExtractionSlots(populationRate)) {
    reconcileSlots(slots, getMarketAdults(marketId, burgs, localWorkersByBurg));
  }
}

/**
 * An extraction site counts its staffing in its own units (its `required` slots), which fixed its
 * output and tools long before real crews were authored. The town's labour, and the jobs that draw
 * migrants, are its real crew instead: a mine of 40–440 people, not 4–34 population points (up to
 * 34,000 people). The slot is sized in the crew's population points and scaled back to the site's
 * units (docs/plan/farm-labour-calibration.md §13).
 */
function crewSlot(
  required: number,
  crewPoints: number,
  getSiteWorkers: () => number,
  setSiteWorkers: (value: number) => void,
  hiringShare = 1
): BasicEmploymentSlot {
  const scale = crewScale(required, crewPoints);
  return {
    requiredWorkers: crewPoints * hiringShare,
    getWorkers: () => getSiteWorkers() * scale,
    setWorkers: value => setSiteWorkers(scale > 0 ? value / scale : 0)
  };
}

/**
 * Population points per site worker. A mine's or smelter's `workers` count in its required-workers
 * unit and a quarry's in people, so a site's points are its workers times this.
 */
export function crewScale(required: number, crewPoints: number): number {
  return required > 0 && crewPoints > 0 ? crewPoints / required : 0;
}

function pushSlot(map: Map<number, BasicEmploymentSlot[]>, burgId: number, slot: BasicEmploymentSlot): void {
  const slots = map.get(burgId);
  if (slots) slots.push(slot);
  else map.set(burgId, [slot]);
}

function pushMarketWorkforceSlot(
  map: Map<number, MarketWorkforceSlot[]>,
  marketId: number,
  slot: MarketWorkforceSlot
): void {
  const slots = map.get(marketId);
  if (slots) slots.push(slot);
  else map.set(marketId, [slot]);
}

function getAdults(burg: Pick<Burg, "demographics">): number {
  const demographics = getBurgDemographics(burg);
  return Math.max(0, demographics.maleAdults + demographics.femaleAdults);
}

function getMarketAdults(
  marketId: number,
  burgs: readonly (Burg | undefined)[],
  localWorkersByBurg: ReadonlyMap<number, number>
): number {
  return burgs.reduce((sum, burg) => {
    if (!burg?.i || burg.removed || burg.market !== marketId) return sum;
    return sum + Math.max(0, getAdults(burg) - (localWorkersByBurg.get(burg.i) ?? 0));
  }, 0);
}

function reconcileSlots(slots: readonly BasicEmploymentSlot[], availableAdults: number, initial = false): number {
  let remainingAdults = availableAdults;
  for (const slot of slots) {
    const desiredWorkers = Math.min(slot.requiredWorkers, remainingAdults);
    const maxChange = initial
      ? Number.POSITIVE_INFINITY
      : Math.max(MIN_ANNUAL_WORKER_CHANGE, slot.requiredWorkers * MAX_ANNUAL_WORKER_CHANGE_SHARE);
    const change = clamp(desiredWorkers - slot.getWorkers(), -maxChange, maxChange);
    const nextWorkers = Math.max(0, slot.getWorkers() + change);

    slot.setWorkers(nextWorkers);
    remainingAdults = Math.max(0, remainingAdults - nextWorkers);
  }
  return slots.reduce((sum, slot) => sum + slot.getWorkers(), 0);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
