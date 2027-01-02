import {
  getConstructionNamedSeats,
  getConstructionOperations,
  getGoods,
  getMarketCellColumn,
  getMarkets,
  getQuarryOperations,
  getWorldContext,
  setConstructionOperations
} from "@/extensions/economy/economyContext";
import { getEconomyCalibrationState } from "@/extensions/economy/state/economyCalibrationStore";
import { getBurgDemographics, mapSetting } from "@/extensions/hostCore";
import type { Burg, CultureType } from "@/extensions/hostTypes";
import { minmax, rn } from "@/extensions/hostUtils";
import { getMarketSettings } from "@/simulation/marketSettings";
import { postBurgCash } from "./accounts";
import { getTownWorkCapacity } from "./bodyReserve";
import { creditHouseholdWealth } from "./burgMarketLedgers";
import type { ConstructionOperation, LegacyConstructionOperation } from "./constructionEmploymentTypes";
import { DEFAULT_PEOPLE_PER_POPULATION_POINT, pointsToPeople } from "./craftScale";
import { WAIN_KG } from "./goodMeasureCatalog";
import { isGoodEnabled } from "./goods-generator";
import {
  BASE_HOUSING_RECIPE_BY_CULTURE,
  getHousingRecipe,
  getMasonMaterialShare,
  type HousingRecipe
} from "./housingRecipes";
import { Markets } from "./markets-generator";
import { CONSTRUCTION_TOTAL_PER_THOUSAND } from "./occupationalCalibration";
import { getSubsistenceWage } from "./subsistenceWage";
import { getTownNeedsKept } from "./textileDemand";

export type { ConstructionOperation, LegacyConstructionOperation } from "./constructionEmploymentTypes";
export {
  BASE_HOUSING_RECIPE_BY_CULTURE,
  getHousingRecipe,
  getMasonMaterialShare,
  type HousingRecipe
} from "./housingRecipes";

/** Adult headcount at which `getTargetBuildingStock()` reaches ~63% of full saturation. */
const POPULATION_SCALE_ADULTS = 400;
/** Base headcount a Burg's construction operation needs even with no backlog (upkeep). */
const CONSTRUCTION_WORKERS_BASE = 1;
/** Share of a Burg's adults that become construction workers at maximum backlog (1.0). */
const WORKERS_SHARE_PER_BACKLOG = 0.05;
/** How much of the annual material need may be drawn from local market stock per month. */
const MATERIAL_STOCK_SHARE = 0.3;
/**
 * Masons a stable town keeps at work a thousand residents with the Generic recipe: the occupational
 * table's builders (22 a thousand) at that recipe's stone and brick share. The town masonry setting
 * (`townMasonryKgPerPerson`) is read per resident of such a town, so a mason works its value × 1,000 ÷ this
 * in kilograms a year (docs/plan/bulk-building-materials-1300.md §4.4, Decision 4A).
 */
const GENERIC_MASONS_PER_THOUSAND =
  CONSTRUCTION_TOTAL_PER_THOUSAND * getMasonMaterialShare(BASE_HOUSING_RECIPE_BY_CULTURE.Generic);

/** Stone a year (t) below which the part Roman Concrete leaves is not bought. */
const STONE_REMAINDER_TONNES = 0.01;

/** Tonnes of stone and brick a mason (a person) lays a year at the town masonry setting. */
export function getMasonryTonnesPerMasonYear(townMasonryKgPerPerson: number): number {
  return Math.max(0, townMasonryKgPerPerson) / GENERIC_MASONS_PER_THOUSAND;
}

/** Stone (t) and Brick (465 kg wains) a year. */
export interface MasonryNeed {
  stoneTonnes: number;
  brickWains: number;
}

/**
 * The stone and brick a town lays a year: the masons it needs by the head × what a mason lays, split by its housing
 * recipe, so a stable Generic town takes `townMasonryKgPerPerson` a resident and a backlog takes more
 * (docs/plan/bulk-building-materials-1300.md §4.4).
 */
export function getMasonryNeed(requiredMasons: number, recipe: HousingRecipe, tonnesPerMason: number): MasonryNeed {
  const masonMaterial = recipe.stone + recipe.brick;
  if (!(masonMaterial > 0)) return { stoneTonnes: 0, brickWains: 0 };
  const tonnes = Math.max(0, requiredMasons) * tonnesPerMason;
  return {
    stoneTonnes: (tonnes * recipe.stone) / masonMaterial,
    brickWains: (tonnes * recipe.brick * 1000) / masonMaterial / WAIN_KG
  };
}
/**
 * Wood a carpenter population point (1,000 people) works a year: 1,000 m³, about 1 m³ a head.
 * Raised tenfold with the 10 m³ Wood unit: at 10 units the towns built with 0.03 m³ of timber a
 * resident a year, a tenth of the 0.2–0.4 m³ the countryside spends (docs/plan/farm-labour-calibration.md §22).
 */
const WOOD_PER_CARPENTER_WORKER_ANNUAL = 100;
/**
 * Wood a mason's year still needs: roof and floor timbers of a stone or brick house, scaffolding,
 * arch centering, the rollers and sledges stone is moved on, and the treadwheel cranes that lift
 * it. About 30% of a carpenter's timber (§20, §22).
 */
const WOOD_PER_MASON_WORKER_ANNUAL = 30;
/**
 * Wood a port town spends a year per 1,000 residents renewing the timber piles, fenders and decking
 * of its quays and jetties, which rot and are struck by ships: 20 m³, so 200 m³ for a port of
 * 10,000 (§20, §22).
 */
export const HARBOUR_WOOD_PER_1000_RESIDENTS_ANNUAL = 2;
/**
 * Roman Concrete is a direct Stone substitute (efficiency 2×), not brick.
 * See docs/plan/urban-construction-industry.md §7.1 decision 3.
 */
const ROMAN_CONCRETE_STONE_EFFICIENCY = 2;
/** Share of the remaining housing gap a fully-staffed, fully-supplied operation closes in one year. */
export const BASE_ANNUAL_STOCK_GROWTH = 0.25;
/**
 * Floor on the housing-scaled `effectiveCapacity` band: undeveloped towns still reach half
 * of food-derived capacity.
 */
const MIN_CAPACITY_SHARE = 0.5;
/**
 * Ceiling share when `buildingStock` is 1. Above 1 so housing can keep import-boosted
 * `effectiveCapacity` instead of clipping it back to generation-time `capacity`.
 * docs/plan/economy-coupling-audit.md L4.
 */
export const MAX_CONSTRUCTION_CAPACITY_SHARE = 1.3;

/** Urban household size for dwelling derivation (docs/analytics/population.md; K18). */
export const HOUSEHOLD_SIZE_URBAN = 4.5;
/**
 * When seeding `dwellingStock` from legacy `buildingStock`, allow slight overshoot relative to
 * current required (migration only — produceMonth still caps at required).
 */
const SEED_OVERBUILD_CAP = 1.2;

/**
 * Population-driven size target for employment backlog scaling (K16).
 * Kept for Phase 2 calibration; does not cap Δdwellings growth (K14).
 */
export function getTargetBuildingStock(adults: number): number {
  return 1 - Math.exp(-Math.max(0, adults) / POPULATION_SCALE_ADULTS);
}

export interface MasonShareContext {
  cultureType?: CultureType | string;
  highFantasy?: boolean;
  /** Defaults false in pure unit tests; live paths pass `isBrickGoodAvailable()`. */
  brickAvailable?: boolean;
}

/**
 * Mason share from culture recipe + terrain gates (K17).
 * No quarry + no brick → 0 (all wood). No quarry + brick → masons allowed for brick cultures.
 */
export function getMasonShare(hasQuarryAccess: boolean, context: MasonShareContext = {}): number {
  const recipe = getHousingRecipe({
    cultureType: context.cultureType,
    hasQuarryAccess,
    highFantasy: context.highFantasy ?? mapSetting("culturesSet") === "highFantasy",
    brickAvailable: context.brickAvailable ?? false
  });
  return getMasonMaterialShare(recipe);
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

/** people = populationPoints × populationRate (K18 — no urbanization factor). */
export function getUrbanPeople(populationPoints: number, populationRate: number): number {
  return Math.max(0, populationPoints) * Math.max(0, populationRate);
}

export function getHouseholds(populationPoints: number, populationRate: number): number {
  return getUrbanPeople(populationPoints, populationRate) / HOUSEHOLD_SIZE_URBAN;
}

/**
 * Required permanent dwellings for a residential market burg.
 * Ops never exist for forts; for all existing ops required ≥ 1.
 */
export function getRequiredDwellings(populationPoints: number, populationRate: number): number {
  return Math.max(1, Math.ceil(getHouseholds(populationPoints, populationRate)));
}

/**
 * Housing gap ∈ [0, 1]. Equals `max(0, 1 - buildingStock)` only after normalize/write-through.
 */
export function getHousingBacklog(dwellingStock: number, requiredDwellings: number): number {
  const required = Math.max(1, requiredDwellings);
  return Math.max(0, 1 - Math.max(0, dwellingStock) / required);
}

/**
 * Size-aware employment backlog (K16): housing gap × soft adult size target.
 * Empty towns match Phase 2 worker demand; partial housing still increases pressure.
 */
export function getEffectiveConstructionBacklog(
  dwellingStock: number,
  requiredDwellings: number,
  adults: number
): number {
  return getHousingBacklog(dwellingStock, requiredDwellings) * getTargetBuildingStock(adults);
}

/**
 * Write-through + archive seed (K13 / K15). Mutates `op` in place and returns it typed as
 * post-normalize `ConstructionOperation`.
 */
export function normalizeConstructionOperation(
  op: ConstructionOperation | LegacyConstructionOperation,
  burg: { population?: number },
  populationRate: number
): ConstructionOperation {
  const required = getRequiredDwellings(burg.population ?? 0, populationRate);
  if (op.dwellingStock == null || Number.isNaN(op.dwellingStock as number)) {
    const sat = clamp01(op.buildingStock ?? 0);
    op.dwellingStock = Math.min(required * SEED_OVERBUILD_CAP, Math.max(0, sat * required));
  }
  op.dwellingStock = Math.max(0, op.dwellingStock as number);
  op.buildingStock = clamp01(op.dwellingStock / required);
  return op as ConstructionOperation;
}

/** Share of a shanty town's households housed at the start (provisional); the rest live in shacks. */
export const SHANTY_START_HOUSED_SHARE = 0.85;

/** Housed share a town starts with on a new map. */
export function getStartHousedShare(burg: { shanty?: number | boolean }): number {
  return burg.shanty ? SHANTY_START_HOUSED_SHARE : 1;
}

/**
 * Houses the towns of a world saved at birth, whose operations stored no dwellings (the load path
 * does not regenerate them). A town with dwellings keeps them.
 */
export function seedStartHousing(): void {
  const { pack } = getWorldContext();
  const populationRate = getPopulationRate();
  for (const operation of getConstructionOperations()) {
    if (operation.dwellingStock > 0) continue;
    const burg = pack.burgs?.[operation.burgId];
    if (!burg || burg.removed) continue;
    const draft = operation as LegacyConstructionOperation;
    draft.buildingStock = getStartHousedShare(burg);
    draft.dwellingStock = undefined;
    normalizeConstructionOperation(draft, burg, populationRate);
  }
}

/** Size-aware effective backlog shared by the points (materials) and people (Employment) formulas below. */
function computeEffectiveBacklog(
  operation: Pick<ConstructionOperation, "buildingStock"> & {
    dwellingStock?: number;
    requiredDwellings?: number;
  },
  adults: number
): number {
  let housingBacklog: number;
  if (operation.dwellingStock != null && operation.requiredDwellings != null) {
    housingBacklog = getHousingBacklog(operation.dwellingStock, operation.requiredDwellings);
  } else {
    // After write-through: housingBacklog ≡ max(0, 1 - buildingStock).
    housingBacklog = Math.max(0, 1 - clamp01(operation.buildingStock));
  }
  return housingBacklog * getTargetBuildingStock(adults);
}

/**
 * Headcount needed to close this year's size-aware housing backlog, split masons/carpenters.
 * `masonShareContext` drives culture brick/stone recipe (K17); omit for Generic-without-brick tests.
 */
export function getConstructionRequiredWorkers(
  operation: Pick<ConstructionOperation, "buildingStock" | "hasQuarryAccess"> & {
    dwellingStock?: number;
    requiredDwellings?: number;
  },
  adults: number,
  masonShareContext: MasonShareContext = {}
): { mason: number; carpenter: number } {
  const effectiveBacklog = computeEffectiveBacklog(operation, adults);
  const totalRequired = CONSTRUCTION_WORKERS_BASE + effectiveBacklog * adults * WORKERS_SHARE_PER_BACKLOG;
  const masonShare = getMasonShare(operation.hasQuarryAccess, masonShareContext);
  return { mason: rn(totalRequired * masonShare, 2), carpenter: rn(totalRequired * (1 - masonShare), 2) };
}

/**
 * Real-people construction hire-board / labor-factor-gate demand, authored independently of
 * getConstructionRequiredWorkers() (docs/plan/craft-demand-calibration.md §2.2, Key Decision 11).
 * Materials (masonLoad/woodNeed) stay on the unchanged points formula at every settlement size —
 * only Employment, hire-board postings, and named seats move to this real-people figure.
 */
export const CONSTRUCTION_EMPLOYMENT_BASE_PEOPLE = 8;
/**
 * Builders a town keeps at work on the houses it has: roofs, rotten sills, plaster, chimneys, and
 * the houses that fall and are built again. The occupational table's 22 builders a thousand urban
 * people (occupationalCalibration.ts) is a town that is not growing, so a dwelling of 4.5 people
 * keeps about a tenth of one; a housing backlog adds its builders on top
 * (docs/plan/child-labour-history.md §6.4).
 */
const MAINTENANCE_PEOPLE_PER_DWELLING = (HOUSEHOLD_SIZE_URBAN * CONSTRUCTION_TOTAL_PER_THOUSAND) / 1000;

export function getConstructionRequiredPeople(
  operation: Pick<ConstructionOperation, "buildingStock" | "hasQuarryAccess"> & {
    dwellingStock?: number;
    requiredDwellings?: number;
  },
  adults: number,
  populationRate: number,
  masonShareContext: MasonShareContext = {}
): { mason: number; carpenter: number } {
  // `adults` are population points and the size target counts adults by the head
  // (POPULATION_SCALE_ADULTS): read in points, a town of 1,400 adults reached 0.35% of its target
  // and its housing backlog asked for no builders (docs/plan/child-labour-history.md §6.4). The
  // points formula above keeps its reading; its labour sets the building materials.
  const effectiveBacklog = computeEffectiveBacklog(operation, pointsToPeople(adults, populationRate));
  // Dwellings beyond the town's households stand empty and are not kept up.
  const required = operation.requiredDwellings ?? Number.POSITIVE_INFINITY;
  const dwellings = Math.min(
    required,
    operation.dwellingStock ?? clamp01(operation.buildingStock) * (operation.requiredDwellings ?? 0)
  );
  const totalPeople =
    Math.max(CONSTRUCTION_EMPLOYMENT_BASE_PEOPLE, Math.max(0, dwellings) * MAINTENANCE_PEOPLE_PER_DWELLING) +
    pointsToPeople(effectiveBacklog * adults * WORKERS_SHARE_PER_BACKLOG, populationRate);
  const masonShare = getMasonShare(operation.hasQuarryAccess, masonShareContext);
  return { mason: rn(totalPeople * masonShare, 2), carpenter: rn(totalPeople * (1 - masonShare), 2) };
}

/**
 * Dynamic stand-in for the static cosmetic `burg.shanty` flag: underdeveloped burgs produce at a
 * reduced local-bonus rate. Undefined operation → no penalty (pre-system / disabled economy).
 * Stays in [0.5, 1.0]: full housing is "no penalty", not a production bonus.
 */
export function getConstructionProductivityMultiplier(
  operation: Pick<ConstructionOperation, "buildingStock"> | undefined
): number {
  if (!operation) return 1;
  return MIN_CAPACITY_SHARE + (1 - MIN_CAPACITY_SHARE) * clamp01(operation.buildingStock);
}

/**
 * Housing band on `effectiveCapacity`. [0.5, 1.3] so a fully built town can hold import
 * headroom above food-derived `capacity`, while an undeveloped town is still floored at half.
 */
export function getConstructionCapacityMultiplier(
  operation: Pick<ConstructionOperation, "buildingStock"> | undefined
): number {
  if (!operation) return 1;
  return MIN_CAPACITY_SHARE + (MAX_CONSTRUCTION_CAPACITY_SHARE - MIN_CAPACITY_SHARE) * clamp01(operation.buildingStock);
}

/**
 * Estimate dwellings currently under construction (pipeline, not a stored stock).
 *
 * Model: at full labor coverage, annual completions ≈ gap × BASE_ANNUAL_STOCK_GROWTH (25%).
 * Treat one year of that throughput as concurrent new-build volume (medieval house cycle
 * roughly months–year). Material shortages are not folded in here — UI tip notes the estimate
 * is labor-limited; materials can only slow further.
 */
/** Named hire seats (Phase 3) counted without importing constructionHire (madge cycle). */
function countNamedConstructionSeats(burgId: number): { mason: number; carpenter: number } {
  let mason = 0;
  let carpenter = 0;
  for (const seat of getConstructionNamedSeats()) {
    if (seat.burgId !== burgId) continue;
    if (seat.role === "mason") mason += 1;
    else carpenter += 1;
  }
  return { mason, carpenter };
}

export function estimateDwellingsUnderConstruction(args: {
  dwellingStock: number;
  requiredDwellings: number;
  masonWorkers: number;
  carpenterWorkers: number;
  requiredMason: number;
  requiredCarpenter: number;
}): number {
  const gap = Math.max(0, args.requiredDwellings - Math.max(0, args.dwellingStock));
  if (gap <= 0) return 0;
  const needLabor = Math.max(0, args.requiredMason) + Math.max(0, args.requiredCarpenter);
  const haveLabor = Math.max(0, args.masonWorkers) + Math.max(0, args.carpenterWorkers);
  // Upkeep-only ops (needLabor ≈ base headcount) still produce some throughput when staffed.
  const laborFactor = needLabor > 0 ? Math.min(1, haveLabor / needLabor) : haveLabor > 0 ? 1 : 0;
  return Math.max(0, rn(gap * BASE_ANNUAL_STOCK_GROWTH * laborFactor, 1));
}

/** Debug/summary snapshot of housing ledger for a construction op + burg. */
export function getHousingLedgerSnapshot(
  operation: ConstructionOperation | LegacyConstructionOperation | undefined,
  burg:
    | {
        population?: number;
        culture?: number;
        type?: CultureType | string;
        demographics?: { maleAdults?: number; femaleAdults?: number };
      }
    | undefined,
  populationRate: number
): {
  dwellingStock: number;
  requiredDwellings: number;
  households: number;
  housingBacklog: number;
  buildingStock: number;
  /** Estimated new dwellings in the construction pipeline (labor-limited). */
  underConstruction: number;
  /** Assigned mason + carpenter headcount (population points). */
  constructionWorkers: number;
} | null {
  if (!operation || !burg) return null;
  const normalized = normalizeConstructionOperation({ ...operation }, burg, populationRate);
  const required = getRequiredDwellings(burg.population ?? 0, populationRate);
  const adults = Math.max(0, (burg.demographics?.maleAdults ?? 0) + (burg.demographics?.femaleAdults ?? 0));
  const workersNeeded = getConstructionRequiredWorkers({ ...normalized, requiredDwellings: required }, adults, {
    cultureType: resolveBurgCultureType(burg),
    highFantasy: mapSetting("culturesSet") === "highFantasy",
    brickAvailable: isBrickGoodAvailable()
  });
  const named = countNamedConstructionSeats(normalized.burgId);
  const effectiveMason = normalized.masonWorkers + named.mason;
  const effectiveCarpenter = normalized.carpenterWorkers + named.carpenter;
  const underConstruction = estimateDwellingsUnderConstruction({
    dwellingStock: normalized.dwellingStock,
    requiredDwellings: required,
    masonWorkers: effectiveMason,
    carpenterWorkers: effectiveCarpenter,
    requiredMason: workersNeeded.mason,
    requiredCarpenter: workersNeeded.carpenter
  });
  return {
    dwellingStock: rn(normalized.dwellingStock, 2),
    requiredDwellings: required,
    households: rn(getHouseholds(burg.population ?? 0, populationRate), 2),
    housingBacklog: rn(getHousingBacklog(normalized.dwellingStock, required), 4),
    buildingStock: rn(normalized.buildingStock, 4),
    underConstruction,
    constructionWorkers: rn(effectiveMason + effectiveCarpenter, 1)
  };
}

export function isBrickGoodAvailable(): boolean {
  const brick = getGoods().find(good => good.name.toLowerCase() === "brick");
  return Boolean(brick && isGoodEnabled(brick));
}

export function resolveBurgCultureType(burg: {
  culture?: number;
  type?: CultureType | string;
}): CultureType | string | undefined {
  const pack = getWorldContext().pack;
  const cultureId = burg.culture;
  if (cultureId != null && pack.cultures?.[cultureId]?.type) {
    return pack.cultures[cultureId].type as CultureType;
  }
  return burg.type;
}

export function getHousingRecipeForBurg(
  burg: { culture?: number; type?: CultureType | string },
  hasQuarryAccess: boolean
): HousingRecipe {
  return getHousingRecipe({
    cultureType: resolveBurgCultureType(burg),
    hasQuarryAccess,
    highFantasy: mapSetting("culturesSet") === "highFantasy",
    brickAvailable: isBrickGoodAvailable()
  });
}

function getAdults(burg: Parameters<typeof getBurgDemographics>[0]): number {
  const demographics = getBurgDemographics(burg);
  return Math.max(0, demographics.maleAdults + demographics.femaleAdults);
}

function getPopulationRate(): number {
  return Math.max(0, getWorldContext().populationRate ?? 0) || 1;
}

/**
 * The landlords pay the month's masons and carpenters: the town treasury, which takes the
 * households' rent and trade spending (`household.urbanSpend`), pays the builders' subsistence wage
 * into the town's households, as town works do (docs/plan/construction-wages.md). `people` are the
 * builders at work, by the head. Returns the share of the wage bill paid; unpaid builders do not work.
 */
export function payConstructionWages(burg: Burg, marketId: number, people: number): number {
  if (!(people > 0)) return 1;
  const bill = rn((people / DEFAULT_PEOPLE_PER_POPULATION_POINT) * getSubsistenceWage(Markets.get(marketId)), 2);
  if (!(bill > 0)) return 1;
  const paid = rn(Math.min(bill, Math.max(0, burg.treasury ?? 0)), 2);
  if (paid > 0) {
    postBurgCash(burg, -paid, "construction.wages");
    creditHouseholdWealth(burg.i, paid, "construction.wages");
  }
  return paid / bill;
}

function consumeMaterialMonthly(
  marketId: number,
  good: { i: number; name: string } | undefined,
  annualNeed: number,
  payerBurgId: number,
  keep: number
): number {
  if (!good || annualNeed <= 0 || !isGoodEnabled(good)) return 0;
  return Markets.consumeForConstruction(marketId, good.i, annualNeed / 12, MATERIAL_STOCK_SHARE, payerBurgId, keep);
}

/**
 * Markets with a working stone quarry. All their towns build in stone, not only the quarry's own: a market with
 * quarries piled up tens of thousands of tonnes while its other towns waited for brick
 * (docs/plan/bulk-building-materials-1300.md §9, Decision 9A).
 */
function getQuarryMarketIds(): Set<number> {
  return new Set(
    getQuarryOperations()
      .filter(quarry => quarry.active && quarry.stoneRatio > 0)
      .map(quarry => quarry.marketId)
  );
}

/**
 * The stone and brick each market's towns need a year (getMasonryNeed), for the brickmakers' floor
 * (townBrickFloor.ts). Reads the operations, changes none.
 */
export function getAnnualMasonryNeedByMarket(): Map<number, MasonryNeed> {
  const needs = new Map<number, MasonryNeed>();
  const tonnesPerMason = getMasonryTonnesPerMasonYear(getMarketSettings().townMasonryKgPerPerson ?? 0);
  if (!(tonnesPerMason > 0)) return needs;
  const burgs = getWorldContext().pack.burgs ?? [];
  const populationRate = getPopulationRate();
  const highFantasy = mapSetting("culturesSet") === "highFantasy";
  const brickAvailable = isBrickGoodAvailable();
  for (const raw of getConstructionOperations()) {
    const burg = burgs[raw.burgId];
    if (!raw.active || !burg || burg.removed || burg.group === "fort") continue;
    const operation = normalizeConstructionOperation({ ...raw }, burg, populationRate);
    const context = { cultureType: resolveBurgCultureType(burg), highFantasy, brickAvailable };
    const recipe = getHousingRecipe({ ...context, hasQuarryAccess: operation.hasQuarryAccess });
    const requiredDwellings = getRequiredDwellings(burg.population ?? 0, populationRate);
    const { mason } = getConstructionRequiredPeople(
      { ...operation, requiredDwellings },
      getAdults(burg),
      populationRate,
      context
    );
    const need = getMasonryNeed(mason, recipe, tonnesPerMason);
    const total = needs.get(operation.marketId) ?? { stoneTonnes: 0, brickWains: 0 };
    total.stoneTonnes += need.stoneTonnes;
    total.brickWains += need.brickWains;
    needs.set(operation.marketId, total);
  }
  return needs;
}

/**
 * Burg-anchored construction / housing industry: every non-fort market burg gets an operation.
 */
export class ConstructionOperationsModule {
  generate(): void {
    const { pack } = getWorldContext();
    const populationRate = getPopulationRate();
    const marketColumn = getMarketCellColumn();
    const marketById = new Set(getMarkets().map(market => market.i));
    const previousByBurg = new Map(
      getConstructionOperations().map(operation => [operation.burgId, operation as LegacyConstructionOperation])
    );
    const quarryMarkets = getQuarryMarketIds();

    const operations: ConstructionOperation[] = [];
    for (const burg of pack.burgs ?? []) {
      if (!burg.i || burg.removed) continue;
      // K8: forts are garrisons, not residential towns — no ConstructionOperation.
      if (burg.group === "fort") continue;
      const marketId = marketColumn[burg.cell] || burg.market || 0;
      if (!marketId || !marketById.has(marketId)) continue;

      const previous = previousByBurg.get(burg.i);
      // A town on a new map is already lived in: it starts housed, a shanty town only in part
      // (docs/plan/start-provisioning.md §3.1). A stored 0 is a world-birth save, never a built-down town.
      const seeded = (previous?.dwellingStock ?? 0) > 0;
      const draft: LegacyConstructionOperation = {
        i: operations.length + 1,
        burgId: burg.i,
        marketId,
        masonWorkers: previous?.masonWorkers ?? 0,
        carpenterWorkers: previous?.carpenterWorkers ?? 0,
        buildingStock: seeded ? (previous?.buildingStock ?? 0) : getStartHousedShare(burg),
        dwellingStock: seeded ? previous?.dwellingStock : undefined,
        hasQuarryAccess: quarryMarkets.has(marketId),
        active: true,
        civicStock: previous?.civicStock
      };
      operations.push(normalizeConstructionOperation(draft, burg, populationRate));
    }

    setConstructionOperations(operations);
  }

  clear(): void {
    setConstructionOperations([]);
  }

  /**
   * Settles one Economy production month: consumes Stone/Brick/Wood by culture recipe,
   * advances `dwellingStock`, write-through `buildingStock` (K13/K14/K17).
   */
  produceMonth(): void {
    const goodsByName = new Map(getGoods().map(good => [good.name.toLowerCase(), good]));
    const stoneGood = goodsByName.get("stone");
    const woodGood = goodsByName.get("wood");
    const brickGood = goodsByName.get("brick");
    const concreteGood = goodsByName.get("roman concrete");
    const leadGood = goodsByName.get("lead ingot");
    const leadKgPerPerson = getMarketSettings().townLeadKgPerPerson ?? 0;
    const masonryTonnesPerMason = getMasonryTonnesPerMasonYear(getMarketSettings().townMasonryKgPerPerson ?? 0);
    const burgs = getWorldContext().pack.burgs;
    const populationRate = getPopulationRate();
    const brickAvailable = isBrickGoodAvailable();
    const highFantasy = mapSetting("culturesSet") === "highFantasy";
    const quarryMarkets = getQuarryMarketIds();

    for (const raw of getConstructionOperations()) {
      if (!raw.active) continue;
      // Re-read each month: a saved world stored the access of the quarry's own town only.
      raw.hasQuarryAccess = quarryMarkets.has(raw.marketId);
      const burg = burgs[raw.burgId];
      if (!burg || burg.removed) continue;
      if (burg.group === "fort") continue;

      const operation = normalizeConstructionOperation(raw, burg, populationRate);
      const requiredDwellings = getRequiredDwellings(burg.population ?? 0, populationRate);
      // Re-assert write-through after population may have changed since last month.
      operation.buildingStock = clamp01(operation.dwellingStock / requiredDwellings);

      const recipe = getHousingRecipe({
        cultureType: resolveBurgCultureType(burg),
        hasQuarryAccess: operation.hasQuarryAccess,
        highFantasy,
        brickAvailable
      });
      const masonShare = getMasonMaterialShare(recipe);
      const adults = getAdults(burg);
      const required = getConstructionRequiredWorkers({ ...operation, requiredDwellings }, adults, {
        cultureType: resolveBurgCultureType(burg),
        highFantasy,
        brickAvailable
      });
      // Named hire-board seats count toward labor coverage (Phase 3).
      const namedSeats = countNamedConstructionSeats(operation.burgId);
      let masonFactor: number;
      let carpenterFactor: number;
      // Builders at work this month, by the head: the assigned up to the required.
      let workingPeople: number;
      // The masons a town needs by the head, which also set its stone and brick below.
      const requiredPeople = getConstructionRequiredPeople(
        { ...operation, requiredDwellings },
        adults,
        populationRate,
        {
          cultureType: resolveBurgCultureType(burg),
          highFantasy,
          brickAvailable
        }
      );
      if (getEconomyCalibrationState().applyCalibration) {
        // Key Decision 11: the labor-factor gate uses real-people assigned/required, decoupled from
        // the points-denominated wood formula below (woodNeed keeps required.mason/carpenter — the
        // points figure — regardless of this branch).
        const assignedMasonPeople = pointsToPeople(operation.masonWorkers, populationRate) + namedSeats.mason;
        const assignedCarpenterPeople =
          pointsToPeople(operation.carpenterWorkers, populationRate) + namedSeats.carpenter;
        masonFactor = requiredPeople.mason > 0 ? Math.min(1, assignedMasonPeople / requiredPeople.mason) : 1;
        carpenterFactor =
          requiredPeople.carpenter > 0 ? Math.min(1, assignedCarpenterPeople / requiredPeople.carpenter) : 1;
        workingPeople =
          Math.min(assignedMasonPeople, requiredPeople.mason) +
          Math.min(assignedCarpenterPeople, requiredPeople.carpenter);
      } else {
        const masonHeadcount = operation.masonWorkers + namedSeats.mason;
        const carpenterHeadcount = operation.carpenterWorkers + namedSeats.carpenter;
        masonFactor = required.mason > 0 ? Math.min(1, masonHeadcount / required.mason) : 1;
        carpenterFactor = required.carpenter > 0 ? Math.min(1, carpenterHeadcount / required.carpenter) : 1;
        workingPeople = pointsToPeople(
          Math.min(masonHeadcount, required.mason) + Math.min(carpenterHeadcount, required.carpenter),
          populationRate
        );
      }
      // Hungry and cold builders do, and are paid for, less of the work.
      const capacity = getTownWorkCapacity(burg);
      const paidShare = payConstructionWages(burg, operation.marketId, workingPeople * capacity) * capacity;
      masonFactor *= paidShare;
      carpenterFactor *= paidShare;

      // The households buy the materials with what they do not need for food, fuel and cloth.
      const market = Markets.get(operation.marketId);
      const keep = market ? getTownNeedsKept(burg, market) : 0;

      const masonMaterial = recipe.stone + recipe.brick;
      const stoneFrac = masonMaterial > 0 ? recipe.stone / masonMaterial : 0;
      const brickFrac = masonMaterial > 0 ? recipe.brick / masonMaterial : 0;
      const { stoneTonnes: stoneNeedAnnual, brickWains: brickNeedAnnual } = getMasonryNeed(
        requiredPeople.mason,
        recipe,
        masonryTonnesPerMason
      );

      // Stone portion: Roman Concrete substitutes stone only (not brick), then Stone.
      let stoneCoveredAnnual = 0;
      if (stoneNeedAnnual > 0) {
        if (concreteGood && isGoodEnabled(concreteGood)) {
          const concreteNeededMonthly = (stoneNeedAnnual - stoneCoveredAnnual) / ROMAN_CONCRETE_STONE_EFFICIENCY / 12;
          const concreteConsumedMonthly = Markets.consumeForConstruction(
            operation.marketId,
            concreteGood.i,
            concreteNeededMonthly,
            MATERIAL_STOCK_SHARE,
            operation.burgId,
            keep
          );
          stoneCoveredAnnual += concreteConsumedMonthly * ROMAN_CONCRETE_STONE_EFFICIENCY * 12;
        }
        // A remainder within the concrete draw's rounding (4 decimals a month) is not bought as Stone.
        if (stoneNeedAnnual - stoneCoveredAnnual > STONE_REMAINDER_TONNES) {
          stoneCoveredAnnual +=
            consumeMaterialMonthly(
              operation.marketId,
              stoneGood,
              stoneNeedAnnual - stoneCoveredAnnual,
              operation.burgId,
              keep
            ) * 12;
        }
      }
      const stoneFactor = stoneNeedAnnual > 0 ? Math.min(1, stoneCoveredAnnual / stoneNeedAnnual) : 1;

      let brickCoveredAnnual = 0;
      if (brickNeedAnnual > 0) {
        brickCoveredAnnual =
          consumeMaterialMonthly(operation.marketId, brickGood, brickNeedAnnual, operation.burgId, keep) * 12;
      }
      const brickFactor = brickNeedAnnual > 0 ? Math.min(1, brickCoveredAnnual / brickNeedAnnual) : 1;

      // Mason material factor: weighted by stone/brick fracs when both apply.
      let masonMaterialFactor = 1;
      if (masonMaterial > 0 && required.mason > 0) {
        masonMaterialFactor = stoneFrac * stoneFactor + brickFrac * brickFactor;
      }

      let woodFactor = 1;
      if (woodGood && isGoodEnabled(woodGood) && required.carpenter + required.mason > 0) {
        const woodNeededAnnual =
          required.carpenter * WOOD_PER_CARPENTER_WORKER_ANNUAL + required.mason * WOOD_PER_MASON_WORKER_ANNUAL;
        // Brick firing wood is paid when Brick is manufactured (recipe), not double-charged here.
        // The town's households pay for each material in this order, so the dwellings' materials come
        // before the harbour's wood and the roofs' lead (docs/plan/market-stock-draw-payments.md §3.1).
        // Shipbuilding competes indirectly via shared market stock.
        const consumed = Markets.consumeForConstruction(
          operation.marketId,
          woodGood.i,
          woodNeededAnnual / 12,
          MATERIAL_STOCK_SHARE,
          operation.burgId,
          keep
        );
        woodFactor = woodNeededAnnual > 0 ? Math.min(1, (consumed * 12) / woodNeededAnnual) : 1;
      }

      if (burg.port && woodGood && isGoodEnabled(woodGood)) {
        const residents = getUrbanPeople(burg.population ?? 0, populationRate);
        consumeMaterialMonthly(
          operation.marketId,
          woodGood,
          (residents / 1000) * HARBOUR_WOOD_PER_1000_RESIDENTS_ANNUAL,
          operation.burgId,
          keep
        );
      }

      // The roofs, gutters, pipes and window leads of the town and its churches, kept up whether or not
      // the town grows (docs/plan/dyes-lead-pewter-1300.md §3.1). A Lead Ingot is a tonne.
      if (leadKgPerPerson > 0) {
        const residents = getUrbanPeople(burg.population ?? 0, populationRate);
        consumeMaterialMonthly(
          operation.marketId,
          leadGood,
          (residents * leadKgPerPerson) / 1000,
          operation.burgId,
          keep
        );
      }

      const laborFactor = masonShare * masonFactor + (1 - masonShare) * carpenterFactor;
      // Masonry stands on timber too: a mason's work waits for its scaffolding and roof beams.
      const materialFactor = masonShare * Math.min(masonMaterialFactor, woodFactor) + (1 - masonShare) * woodFactor;
      const progressFactor = Math.min(laborFactor, materialFactor);

      // K14: growth uses full housingBacklog, not employment's size-aware effectiveBacklog.
      const housingBacklog = getHousingBacklog(operation.dwellingStock, requiredDwellings);
      const deltaDwellings = (requiredDwellings * housingBacklog * BASE_ANNUAL_STOCK_GROWTH * progressFactor) / 12;
      operation.dwellingStock = Math.min(requiredDwellings, rn(operation.dwellingStock + deltaDwellings, 4));
      operation.buildingStock = clamp01(operation.dwellingStock / requiredDwellings);
    }
  }

  /**
   * Housing band on `effectiveCapacity` from write-through `buildingStock`.
   * Independent layer on top of foodImportNetwork's quarterly import capacity:
   * clamps into [0.5, housingMultiplier] × food-derived `capacity` so housing
   * can keep import headroom instead of only shrinking the town.
   */
  constrainEffectiveCapacity(): void {
    const burgs = getWorldContext().pack.burgs;
    const populationRate = getPopulationRate();
    for (const raw of getConstructionOperations()) {
      const burg = burgs[raw.burgId];
      if (!burg?.demographics) continue;
      const operation = normalizeConstructionOperation(raw, burg, populationRate);
      const base = burg.demographics.capacity;
      const multiplier = getConstructionCapacityMultiplier(operation);
      const floor = base * MIN_CAPACITY_SHARE;
      const ceiling = base * multiplier;
      const current = burg.demographics.effectiveCapacity ?? base;
      burg.demographics.effectiveCapacity = minmax(current, floor, ceiling);
    }
  }
}

export const ConstructionOperations = new ConstructionOperationsModule();
