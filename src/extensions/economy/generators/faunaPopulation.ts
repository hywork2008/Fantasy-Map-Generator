import {
  getFaunaStockTable,
  getLivestockDispatchTable,
  getOrCreateLivestockDispatchTable,
  getOrCreateLivestockFeedTable
} from "@/extensions/economy/context/cellTables";
import { getEconomySlice, getSimulationYear } from "@/extensions/economy/context/economyApi";
import { getMarketSettings } from "@/simulation/marketSettings";
import { livestockDispatchPeriod, recordPreRenewalHerds, settlementsToHerdRenewal } from "./livestockFeedState";
/**
 * Fauna Population Stock Model — docs/plan/biome-goods-producer-ecosystem.md §4 (Phase 2).
 *
 * Gives Game (wild) and liveAnimal-tagged goods (domesticated) a per-cell headcount stock instead
 * of an unlimited flat rate, so hunting/husbandry offtake can be capped by "how many are actually
 * out there" and heavy culling now measurably thins next year's breeding stock. Both share the
 * same 3-cohort (young/breeding/old) structure and logistic-growth annual update, but size their
 * ceiling (`carryingCapacity`) differently (§4.2):
 *   - Wild (Game): the cell's unclaimed land — physical area minus what farming and husbandry
 *     (husbandry.ts's pastureAreaUsed, §5.4) have already claimed — times a density that varies by
 *     the cell's dominant biome tag (`WILD_GAME_DENSITY_PER_HECTARE_BY_TAG`; forest is no longer a
 *     hard gate — see docs/plan/fauna-biome-realism.md §2.2/§3 Phase A, found 2026-08-07). Cropland/
 *     pasture always win first; game only lives on what's left.
 *   - Domesticated (liveAnimal): grazed species (Cattle/Sheep/Goats/Horses/Camels — husbandry.ts's
 *     `isGrazedLivestockGood`) size their ceiling from real pasture land x herder labour
 *     (husbandry.ts, §5.4, Phase 3). Non-grazed species (Pig/Chicken/Cats/Dogs) stay on the
 *     Phase 1/2 interim proxy below — see husbandry.ts's module doc-comment for the scope split.
 * Non-food domesticated species (Cats, Horses, Camels, Elephants, Dogs) get an additional
 * demand-absorption ceiling (§4.5) so an unsellable surplus slows breeding instead of piling up.
 * That ceiling is capped from two sides (found 2026-08-08, user real-map report: Horses/Camels/
 * Cats/Dogs collapsing to exactly 0 headcount within a single year): the market stock-flow signal
 * alone reads as "no demand" for a species nobody ever buys-and-removes from a market shelf, even
 * when it's actually in heavy use off-market (a standing cavalry mount, a merchant's own draft
 * team, a granary's resident cat). `getRealNonMarketDemand()` adds a floor sized from those
 * already-simulated real uses instead of inventing new ones, and `MIN_NON_FOOD_DEMAND_CAPACITY_FRACTION`
 * backstops every non-food species so a quiet market shrinks a herd toward a small residual
 * population instead of erasing it outright in one annual update.
 *
 * Gated by `options.ruralEcosystemDetail` (§11): "simplified" makes every exported draw function
 * a pass-through to the caller's already-computed "desired" amount (Phase 1's uncapped, labour/
 * rate-gated formula) and the annual cohort update becomes a no-op — a loaded map never sees
 * numbers move purely from flipping the toggle mid-session, only from the next annual update (or
 * lack of one) actually running.
 *
 * Sex is not tracked per cohort (§4.1 permits omitting it — "多くの家畜は...省略可" for species
 * where the male/female ratio isn't the limiting factor); this first cut keeps every species on a
 * single sexless 3-cohort count. Revisit per-species if a specific one's flavor needs it later.
 */

import { resolveBiomeOutputRate } from "@/data/biomeEconomy";
import {
  ANNUAL_GATE,
  getCultivatedArea,
  getGoods,
  getMarketCellColumn,
  getMarkets,
  getMerchantTransportLedgers,
  getOrCreateFaunaStockTable,
  getOrCreateMarketGoodProductionTotals,
  getOrCreateNonFoodFaunaDemandHistory,
  getOrCreateNonFoodFaunaDemandSnapshot,
  getOrCreateNonFoodFaunaProductionSnapshot,
  getWorldContext,
  settleAnnualOnce
} from "@/extensions/economy/economyContext";
import { DEFAULT_CULTURE_TYPE } from "@/extensions/hostTypes";
import type { BiomeTag } from "@/types/biome";
import type { BiomesData } from "@/types/WorldState";
import { calculateBurgBuiltAreaHectares, calculatePhysicalAreaHectares } from "./agriculturalLandUse";
import type { FaunaCohorts } from "./faunaPopulationTypes";
import { type Good, isGoodEnabled } from "./goods-generator";
import {
  getGrazedCarryingCapacity,
  getLivestockHerdTargets,
  getPastureAreaUsedHectares,
  isGrazedLivestockGood
} from "./husbandry";
import { animalsPerMarketHead } from "./liveAnimalScale";
import { YARD_HEADS_PER_RURAL_PERSON } from "./livestockHerdTargetPolicy";
import { assessAnnualHerdRenewal } from "./livestockJointDemand";
import { getSaltCullShare, getSaltSupportedHeads, getWildSaltFactors, takeSaltBirthFactor } from "./livestockSodium";
import { getLandTransportDefinition } from "./tradeCargo";
import { getVineyardAreaUsedHectares } from "./viticulture";
import { getCellWildCaptureRight, isWildCaptureAllowed } from "./wildCaptureRightsPolicy";

/** The species key used for Game's wild stock — Game itself carries no `liveAnimal` tag (§4.1). */
export const WILD_SPECIES_KEY = "Game";

// ---- Placeholder constants (calibration TBD, matching the rest of this ecosystem's §9.3 stance) ----

/**
 * Sustainable wild headcount per hectare of unclaimed land, by the cell's dominant biome tag
 * (§4.2's `biomeBaseDensity(biome)` — the density model the spec always intended; the first cut
 * collapsed it to "forest only, else 0", found non-realistic 2026-08-07, see
 * docs/plan/fauna-biome-realism.md §2.2/§3 Phase A). Values are relative-ordering placeholders
 * (§9.3 policy): forest/wetland browse cover supports the densest wildlife, open grassland (which
 * also covers Savanna — it carries the "grassland" tag, not a dedicated one) a bit less, scrub/
 * mountain/cold biomes less still, arid biomes sparsest. `resolveBiomeOutputRate()`-style "best
 * matching tag wins" — see `getWildGameDensityPerHectare()`.
 */
export const WILD_GAME_DENSITY_PER_HECTARE_BY_TAG: Partial<Record<BiomeTag, number>> = {
  forest: 0.08,
  wetland: 0.06,
  grassland: 0.05,
  scrub: 0.03,
  mountain: 0.025,
  cold: 0.02,
  dry: 0.012,
  desert: 0.006
};
/** Any biome without a tag matched above still keeps SOME wildlife rather than exactly 0 — §4.2's
 * "unless ~100% developed, wildlife is always present somewhere" intent, now actually honored
 * outside forest (see the constant above's doc-comment). */
export const WILD_GAME_DEFAULT_DENSITY_PER_HECTARE = 0.01;
/**
 * Interim domesticated carrying-capacity proxy (§4.2) for non-grazed species (Pig/Chicken/Cats/
 * Dogs — husbandry.ts's `isGrazedLivestockGood` is false for these): treat the flat monthly
 * production rate as "how many months of that rate's worth of animals this land could plausibly
 * keep alive as breeding stock." Grazed species (Cattle/Sheep/Goats/Horses/Camels) use
 * husbandry.ts's real pasture/labour-based figure instead (Phase 3).
 */
export const DOMESTICATED_CAPACITY_MONTHS_PROXY = 24;

const NON_FOOD_DEMAND_QUARTERS_TRACKED = 4;
const NON_FOOD_DEMAND_BUFFER = 1.2;

/**
 * Floor on a non-food species' demand-absorption capacity, as a fraction of its land/rate-based
 * raw ceiling — applied regardless of what the market stock-flow signal (§4.5) or
 * `getRealNonMarketDemand()` below read this quarter. Without this, a species with genuinely zero
 * recorded demand hits `advanceCohortsOneYear()`'s `carryingCapacity <= 0` hard-zero rule and is
 * wiped out completely within a single annual update (found 2026-08-08). A quiet market should
 * shrink a herd toward a small residual population, not erase it — placeholder value, §9.3 policy.
 */
export const MIN_NON_FOOD_DEMAND_CAPACITY_FRACTION = 0.05;

/**
 * Ambient per-real-person demand floor for species nothing in the Goods catalog consumes as a
 * recipe ingredient or a military unit type (§4.5 extension, 2026-08-08) — Cats/Dogs are "kept"
 * (granary pest control, watch/guard duty) rather than bought-and-removed from a market shelf, so
 * the pure market stock-flow signal always reads them as undemanded. Placeholder order-of-magnitude
 * estimates (§9.3 policy: relative ordering matters more than the exact figure) — Cats slightly
 * more ubiquitous than working Dogs. Multiplied against real population (population points x
 * `populationRate`, mirroring husbandry.ts's `HUSBANDRY_LAND_HECTARES_PER_PERSON` conversion).
 */
export const AMBIENT_CATS_DEMAND_PER_PERSON = 0.01;
export const AMBIENT_DOGS_DEMAND_PER_PERSON = 0.008;

/** Fraction of a freshly-discovered species' carrying capacity it starts at, split young/breeding/old. */
const INITIAL_STOCK_FRACTION_OF_CAPACITY = 0.6;
const INITIAL_COHORT_SPLIT = { young: 0.25, breeding: 0.5, old: 0.25 };

const MIN_SELECTIVITY = 0.1;
/** Wild culling selectivity (§4.4): Hunting culture is a trained professional class. */
const HUNTING_CULTURE_SELECTIVITY_PEACETIME = 0.9;
const GENERAL_CULTURE_SELECTIVITY_PEACETIME = 0.6;
/** Domesticated culling selectivity (§4.4): routine husbandry culls old/unproductive stock first. */
const DOMESTICATED_SELECTIVITY_PEACETIME = 0.85;

interface FaunaSpeciesProfile {
  /** Young produced per breeding individual per year, before the logistic carrying-capacity cap. */
  readonly annualBreedingRate: number;
  readonly youngMaturityYears: number;
  readonly breedingTenureYears: number;
  readonly oldLifespanYears: number;
}

const DEFAULT_SPECIES_PROFILE: FaunaSpeciesProfile = {
  annualBreedingRate: 0.6,
  youngMaturityYears: 2,
  breedingTenureYears: 5,
  oldLifespanYears: 3
};

/**
 * Per-species breeding/aging constants (placeholder, calibration TBD — §4.3's "既存
 * biomeOutputByTagのレート感を流用して初期値を決める" applied loosely: relative ordering matters
 * more than exact values here, e.g. Chicken breeds far faster than Elephants).
 */
const SPECIES_PROFILES: Record<string, FaunaSpeciesProfile> = {
  Game: { annualBreedingRate: 0.9, youngMaturityYears: 1, breedingTenureYears: 4, oldLifespanYears: 3 },
  Cattle: { annualBreedingRate: 0.5, youngMaturityYears: 2, breedingTenureYears: 6, oldLifespanYears: 4 },
  Horses: { annualBreedingRate: 0.4, youngMaturityYears: 3, breedingTenureYears: 8, oldLifespanYears: 5 },
  Sheep: { annualBreedingRate: 0.8, youngMaturityYears: 1, breedingTenureYears: 5, oldLifespanYears: 3 },
  Goats: { annualBreedingRate: 0.9, youngMaturityYears: 1, breedingTenureYears: 5, oldLifespanYears: 3 },
  Pig: { annualBreedingRate: 1.3, youngMaturityYears: 1, breedingTenureYears: 3, oldLifespanYears: 2 },
  Chicken: { annualBreedingRate: 3.0, youngMaturityYears: 0.5, breedingTenureYears: 2, oldLifespanYears: 1 },
  Camels: { annualBreedingRate: 0.3, youngMaturityYears: 4, breedingTenureYears: 10, oldLifespanYears: 6 },
  Elephants: { annualBreedingRate: 0.15, youngMaturityYears: 8, breedingTenureYears: 20, oldLifespanYears: 10 },
  Cats: { annualBreedingRate: 1.5, youngMaturityYears: 1, breedingTenureYears: 3, oldLifespanYears: 2 },
  Dogs: { annualBreedingRate: 1.0, youngMaturityYears: 1, breedingTenureYears: 4, oldLifespanYears: 3 }
};

function getSpeciesProfile(speciesKey: string): FaunaSpeciesProfile {
  return SPECIES_PROFILES[speciesKey] ?? DEFAULT_SPECIES_PROFILE;
}

/** Kept herds whose keepers sell the surplus: grazed species and household yard animals. */
export function isManagedHerdGood(goodName: string): boolean {
  return isGrazedLivestockGood(goodName) || goodName in YARD_HEADS_PER_RURAL_PERSON;
}

/** Household yard herd target in real animals; no pasture, fed on pannage and scraps. */
function getYardHerdTarget(cellId: number, good: Good): number {
  return isGoodEnabled(good) ? getRealPopulation(cellId) * (YARD_HEADS_PER_RURAL_PERSON[good.name] ?? 0) : 0;
}

export function getAnnualHerdRenewal(cellId: number, good: Good) {
  if (!isManagedHerdGood(good.name)) return null;
  const cohorts = getFaunaStockTable()?.[`${cellId}:${good.name}`];
  if (!cohorts) return null;
  const profile = getSpeciesProfile(good.name);
  return assessAnnualHerdRenewal(
    cohorts,
    getDomesticatedCarryingCapacity(cellId, good, 0),
    profile.annualBreedingRate,
    profile.oldLifespanYears,
    null,
    true
  );
}

/**
 * Heads a managed grazed herd should sell this month: this year's natural increase plus any stock
 * above the supported herd, spread over the settlements left before the January renewal. Replaces the biome-rate flow, so meat
 * and live sales follow the herd that actually exists rather than the cell's population x biome rate.
 * The supported herd bounds the herd just after the January renewal, so next year's increase is sold
 * in advance and the herd that enters winter fits its feed (E1-5, §7.71).
 */
export function getGrazedMonthlyOfftakeHeads(cellId: number, good: Good): number {
  const cohorts = getFaunaStockTable()?.[getStockKey(cellId, good.name)];
  if (!cohorts) return 0;
  const renewal = getAnnualHerdRenewal(cellId, good);
  const capacity = getDomesticatedCarryingCapacity(cellId, good, 0);
  const excess = Math.max(0, cohortTotal(cohorts) + (renewal?.naturalNetHeads ?? 0) - capacity);
  // Keepers sell the mouths last month's feed or salt could not reach, beyond the year's increase
  // (docs/plan/livestock-lean-condition.md §7, livestock-salt-shortage.md §5.4 の6).
  const cull =
    cohortTotal(cohorts) *
    Math.max(getOrCreateLivestockFeedTable()?.[cellId]?.leanCullShare ?? 0, getSaltCullShare(cellId, good.name));
  // "toRenewal": the excess left is spread over the settlements left before the January renewal, so the
  // year's increase is all sold by then. "legacy" sells a twelfth of what is left each month,
  // which sells about 65% of it in a year (docs/plan/herd-offtake-spread.md).
  if (getMarketSettings().herdOfftakeSpread === "legacy") return Math.max(cull, excess / 12);
  return Math.max(cull, excess / settlementsToHerdRenewal());
}

function getStockKey(cellId: number, speciesKey: string): string {
  return `${cellId}:${speciesKey}`;
}

function cohortTotal(cohorts: FaunaCohorts): number {
  return cohorts.young + cohorts.breeding + cohorts.old;
}

/** Saved in the economy slice once a world's birth herds are settled (worldBirthHerds.ts). */
export const WORLD_BIRTH_HERDS_KEY = "livestockWorldBirthHerds";

/**
 * True until the world's birth herds are settled. Only then may a herd be placed where its species
 * is absent; afterwards animals arrive by breeding, moving or capture alone
 * (docs/plan/livestock-world-birth-herds.md §2).
 */
export function isWorldBirthPhase(): boolean {
  const slice = getEconomySlice();
  return !slice || slice[WORLD_BIRTH_HERDS_KEY] === undefined;
}

/** A herd needs at least a breeding pair to have young (provisional, all species). */
export const MIN_BREEDING_HEADS = 2;
/** Share of a neighbouring herd's young and breeding stock that moves into an empty cell in a year. */
export const NEIGHBOUR_SPREAD_SHARE = 0.05;
/** An empty cell takes at most this share of its supported herd from its neighbours in a year. */
export const NEIGHBOUR_SPREAD_CAPACITY_SHARE = 0.25;

function initializeStock(carryingCapacity: number): FaunaCohorts {
  if (!isWorldBirthPhase()) return { young: 0, breeding: 0, old: 0 };
  const total = Math.max(0, carryingCapacity) * INITIAL_STOCK_FRACTION_OF_CAPACITY;
  return {
    young: total * INITIAL_COHORT_SPLIT.young,
    breeding: total * INITIAL_COHORT_SPLIT.breeding,
    old: total * INITIAL_COHORT_SPLIT.old
  };
}

/** Reads options.ruralEcosystemDetail off the live world context (§11); undefined preserves "detailed". */
export function getRuralEcosystemDetail(): "detailed" | "simplified" {
  return getWorldContext().options?.ruralEcosystemDetail === "simplified" ? "simplified" : "detailed";
}

// ---- Carrying capacity (§4.2) ----

/** Best-matching-tag density lookup, mirroring `resolveBiomeOutputRate()`'s "best tag wins" rule
 * and husbandry.ts's `PASTURE_BIOME_TAG_CEILING` reduce pattern. */
function getWildGameDensityPerHectare(biomeCode: number, biomesData: Pick<BiomesData, "tags">): number {
  const tags = biomesData.tags?.[biomeCode] ?? [];
  return tags.reduce(
    (max, tag) => Math.max(max, WILD_GAME_DENSITY_PER_HECTARE_BY_TAG[tag] ?? 0),
    WILD_GAME_DEFAULT_DENSITY_PER_HECTARE
  );
}

/** True when `cellId`'s biome supports wild game at all — i.e. not a habitability-0 biome like
 * glacier/marine. Cheap, tag/habitability-only eligibility check deliberately decoupled from the
 * full land-area accounting in `getWildCarryingCapacity()` below, so hunting-labor eligibility
 * (ruralOccupationAllocation.ts) doesn't depend on this cycle's not-yet-computed husbandry/
 * viticulture land-use figures — see docs/plan/fauna-biome-realism.md §3 Phase A. */
export function hasWildGameHabitat(cellId: number): boolean {
  const world = getWorldContext();
  const cells = world.pack.cells;
  if ((cells.h[cellId] ?? 0) < 20) return false;
  const biomeCode = cells.biomeCode[cellId] ?? 0;
  return (world.biomesData.habitability?.[biomeCode] ?? 0) > 0;
}

/**
 * Wild (Game) carrying capacity: a biome-tag-dependent density (`WILD_GAME_DENSITY_PER_HECTARE_BY_TAG`)
 * over whatever land farming, husbandry (husbandry.ts's pastureAreaUsed, §5.4, Phase 3), and
 * viticulture (viticulture.ts's vineyardAreaUsed, §5.3, Phase 4) haven't already claimed. No longer
 * forest-only (§4.2's `biomeBaseDensity(biome)` intent, restored 2026-08-07 — see
 * docs/plan/fauna-biome-realism.md §2.2/§3 Phase A); a habitability-0 biome (glacier/marine-like)
 * still yields 0.
 */
export function getWildCarryingCapacity(cellId: number): number {
  const world = getWorldContext();
  const cells = world.pack.cells;
  if ((cells.h[cellId] ?? 0) < 20) return 0;

  const biomeCode = cells.biomeCode[cellId] ?? 0;
  const habitability = Math.max(0, world.biomesData.habitability?.[biomeCode] ?? 0);
  if (habitability <= 0) return 0;

  const density = getWildGameDensityPerHectare(biomeCode, world.biomesData);

  const physicalArea = calculatePhysicalAreaHectares(world, cellId);
  const cultivated = world.pack.landUse?.cells[cellId]?.allocatedAreaHa ?? getCultivatedArea()[cellId] ?? 0;
  const burgArea = calculateBurgBuiltAreaHectares(world, cellId);
  const pastureAreaUsed = getPastureAreaUsedHectares(cellId);
  const vineyardAreaUsed = getVineyardAreaUsedHectares(cellId);
  const ancillaryArea =
    world.pack.landUse?.cells[cellId]?.patches
      .filter(p => p.kind === "hay_meadow" || p.kind === "agroforestry")
      .reduce((s, p) => s + p.areaHa * (1 - (p.canopyRetention ?? 0)), 0) ?? 0;
  const wildHabitatArea = Math.max(
    0,
    physicalArea - cultivated - burgArea - pastureAreaUsed - vineyardAreaUsed - ancillaryArea
  );
  return density * wildHabitatArea * getWildSaltShares(cellId).capacity;
}

/**
 * The cell's salt limit on its wild herds (docs/plan/livestock-salt-shortage.md §10.3 の1): `capacity` is the share of
 * the biome's density its salt keeps, the wild horses' part and the other grazers' part each times its salt factor;
 * `horses` is the wild horses' share of the Game the salt keeps. Inland, the grass gives a wild horse about 0.6 of its
 * salt and the ruminants nearly all of theirs; salt licks, dry land and the sea shore make up the rest.
 */
function getWildSaltShares(cellId: number): { capacity: number; horses: number } {
  const horseShare = getBiomeWildHorseShare(cellId);
  const salt = getWildSaltFactors(cellId);
  const horses = horseShare * salt.horses;
  const capacity = (1 - horseShare) * salt.others + horses;
  return { capacity, horses: capacity > 0 ? horses / capacity : 0 };
}

function getDemandHistoryKey(marketId: number, goodId: number): string {
  return `${marketId}:${goodId}`;
}

/**
 * Standing headcount in `stateId`'s "mounted" regiments — military-generator.ts's `buildRegiment()`
 * tags a regiment's `type` as `dominantUnitType(units)`, "mounted" when most of its strength rides.
 * `regiment.a` is that regiment's total headcount (`sumUnits(units)`). Real, already-simulated
 * demand for Horses/Camels (§4.5 extension, 2026-08-08): a standing cavalry force needs at least
 * this many live mounts, whether or not any of them are ever bought/sold through a market.
 */
function getStateMountedHeadcount(stateId: number): number {
  if (!stateId) return 0;
  const world = getWorldContext();
  const regiments = world.pack.states?.[stateId]?.military;
  if (!regiments?.length) return 0;
  const mountedUnitNames = new Set(
    (world.options.military ?? []).filter(unit => unit.type === "mounted").map(unit => unit.name)
  );
  let total = 0;
  for (const regiment of regiments) {
    for (const [unitName, amount] of Object.entries(regiment.u)) {
      if (mountedUnitNames.has(unitName)) total += Math.max(0, amount);
    }
  }
  return total;
}

/** True when `stateId`'s culture is Nomadic or Desert (same `CultureType` this file's
 * `getCellCultureType()` reads elsewhere; "Desert" split off of Nomadic 2026-08-23, docs/plan/
 * modern-urban-water-treatment-and-governance.md, but keeps the same camel-riding archetype). This
 * game has no separate camel-cavalry unit type, so a state's whole mounted headcount is attributed
 * to whichever species its culture would plausibly field: Nomadic/Desert states ride Camels,
 * everyone else rides Horses — mirrors husbandry.ts's own "nomadic" pasture-tag precedent for the
 * same distinction, and mountAvailability.ts's `isCamelState`. */
function isNomadicState(stateId: number): boolean {
  if (!stateId) return false;
  const cultureId = getWorldContext().pack.states?.[stateId]?.culture;
  const type = cultureId !== undefined ? getWorldContext().pack.cultures?.[cultureId]?.type : undefined;
  return type === "Nomadic" || type === "Desert";
}

/**
 * Horses in the convoys of the merchants of `cellId`'s market, as animals (tradeCargo.ts
 * `convoyDraftAnimals`; horses draw every convoy today). Real demand for Horses (§4.5 extension):
 * merchants use their own teams rather than selling them, so the market stock-flow signal never
 * sees this use. The caller partitions this market-wide count among its inhabited land cells.
 */
function getMerchantConvoyHorses(cellId: number): number {
  const marketId = getMarketCellColumn()[cellId];
  if (!marketId) return 0;
  const ledger = getMerchantTransportLedgers().find(item => item.marketId === marketId);
  let animals = 0;
  for (const asset of ledger?.landAssets ?? []) {
    const vehicles = asset.available + asset.reserved + asset.inTransit + asset.maintenance;
    animals += Math.max(0, vehicles) * (getLandTransportDefinition(asset.assetId)?.convoyDraftAnimals ?? 0);
  }
  return animals;
}

/** Real population at `cellId` (population points x `populationRate`) — mirrors husbandry.ts's
 * `calculateDesiredPastureAreaHectares()` conversion, reused here for the same "raw `cells.pop` is
 * a population POINT, not a headcount" reason documented on `HUSBANDRY_LAND_HECTARES_PER_PERSON`. */
function getRealPopulation(cellId: number): number {
  const world = getWorldContext();
  const populationPoints = Math.max(0, world.pack.cells.pop[cellId] ?? 0);
  return populationPoints * Math.max(1, world.populationRate || 1);
}

/**
 * Partition a shared demand once, using rural residents in compatible production biomes as a provisional weight.
 * This is an accounting allocation, not evidence of historical herd suitability. Land, feed and
 * labour limits still apply separately. Recompute from current columns so reassignment and
 * population changes cannot leave stale shares. An uninhabited region has no assigned demand.
 */
function getRegionalDemandShare(cellId: number, domain: "state" | "market", good: Good): number {
  const world = getWorldContext();
  const cells = world.pack.cells;
  const regions = domain === "state" ? cells.state : getMarketCellColumn();
  const regionId = regions?.[cellId];
  if (!regionId || cells.h[cellId] < 20) return 0;
  const weightCache = regionalWeightCache?.get(good.i);
  const cachedLocal = weightCache?.get(cellId);
  if (cachedLocal !== undefined && !(cachedLocal > 0)) return 0;
  const weight = (cell: number): number => {
    const population = cells.pop[cell] ?? 0;
    if (!(population > 0) || !Number.isFinite(population) || cells.h[cell] < 20) return 0;
    const rate = resolveBiomeOutputRate(
      cells.biomeCode[cell] ?? 0,
      good.biomeOutput,
      good.biomeOutputByTag,
      world.biomesData
    );
    return Number.isFinite(rate) && rate > 0 ? population : 0;
  };
  if (!regionalTotalCache) {
    const local = weight(cellId);
    if (!(local > 0)) return 0;
    let total = 0;
    for (const cell of cells.i) {
      if (regions?.[cell] === regionId) total += weight(cell);
    }
    return total > 0 ? local / total : 0;
  }
  let weights = weightCache;
  if (!weights) {
    weights = new Map();
    regionalWeightCache?.set(good.i, weights);
  }
  let local = weights.get(cellId);
  if (local === undefined) {
    local = weight(cellId);
    weights.set(cellId, local);
  }
  if (!(local > 0)) return 0;
  const totalsKey = `${domain}:${good.i}`;
  let totals = regionalTotalCache.get(totalsKey);
  if (!totals) {
    // One pass over the cells, summed in the same order as the uncached loop.
    totals = new Map();
    for (const cell of cells.i) {
      const region = regions?.[cell];
      if (!region) continue;
      totals.set(region, (totals.get(region) ?? 0) + weight(cell));
    }
    regionalTotalCache.set(totalsKey, totals);
  }
  const total = totals.get(regionId) ?? 0;
  return total > 0 ? local / total : 0;
}

let regionalTotalCache: Map<string, Map<number, number>> | null = null;
let regionalWeightCache: Map<number, Map<number, number>> | null = null;

/**
 * Holds getRegionalDemandShare()'s per-region totals for the duration of `fn`. The caller must not
 * change population, state or market columns inside `fn`.
 */
export function withRegionalDemandShareCache<T>(fn: () => T): T {
  if (regionalTotalCache) return fn();
  regionalTotalCache = new Map();
  regionalWeightCache = new Map();
  try {
    return fn();
  } finally {
    regionalTotalCache = null;
    regionalWeightCache = null;
  }
}

/**
 * Real (non-market-resale) demand for a non-food liveAnimal good — layered on top of the market
 * stock-flow signal below because some species are consumed through USE, not sale, which never
 * shows up as a market "sell" event (§4.5 extension, found 2026-08-08 via a real-map report of
 * Horses/Camels/Cats/Dogs collapsing to exactly 0 headcount within a year). Every term here reads
 * data this codebase already simulates — no new game systems invented:
 *   - Horses/Camels: standing military mounts (`getStateMountedHeadcount`) split by culture
 *     (`isNomadicState`), plus merchants' own draft teams for Horses (`getMerchantConvoyHorses`).
 *   - Cats/Dogs: nothing in the Goods catalog consumes either as a recipe ingredient or a military
 *     unit type, so their demand is entirely ambient (`getAmbientSettlementDemand` below).
 *   - Elephants and everyone else: no real-use signal exists in this codebase today (no war-
 *     elephant unit, no forestry-labour draw) — left at 0; `MIN_NON_FOOD_DEMAND_CAPACITY_FRACTION`
 *     is their only floor until such a use is actually modeled (AGENTS.md: build for what exists).
 */
export function getRealNonMarketDemand(cellId: number, good: Good): number {
  switch (good.name) {
    case "Horses":
    case "Camels": {
      const stateId = getWorldContext().pack.cells.state?.[cellId] ?? 0;
      const nomadic = isNomadicState(stateId);
      const wantsThisSpecies = good.name === "Camels" ? nomadic : !nomadic;
      const mountDemand = wantsThisSpecies
        ? getStateMountedHeadcount(stateId) * getRegionalDemandShare(cellId, "state", good)
        : 0;
      const convoyDemand =
        good.name === "Horses" ? getMerchantConvoyHorses(cellId) * getRegionalDemandShare(cellId, "market", good) : 0;
      // Farm draught and pastoral riding/pack animals are kept for use on the cell itself.
      const farmDemand = getLivestockHerdTargets(getWorldContext(), cellId)[good.name] ?? 0;
      return mountDemand + convoyDemand + farmDemand;
    }
    case "Cats":
      return getRealPopulation(cellId) * AMBIENT_CATS_DEMAND_PER_PERSON;
    case "Dogs":
      return getRealPopulation(cellId) * AMBIENT_DOGS_DEMAND_PER_PERSON;
    default:
      return 0;
  }
}

/**
 * 0..1+ ceiling on a non-food species' capacity, the greater of two independent demand signals
 * (§4.5): how much of it the local market has actually absorbed over the last few quarters, and
 * `getRealNonMarketDemand()`'s off-market real uses (military mounts, draft teams, ambient
 * settlement upkeep) the market stock-flow signal can't see. Shared regional counts are
 * partitioned among inhabited land cells rather than repeated at each supplier. Returns +Infinity
 * (uncapped) until at least one quarter of consumption history
 * exists, so a fresh market doesn't instantly starve a species nobody has had a chance to buy yet.
 */
export function getNonFoodDemandAbsorptionCapacity(cellId: number, good: Good): number {
  const realDemand = getRealNonMarketDemand(cellId, good) * NON_FOOD_DEMAND_BUFFER;
  const marketId = getMarketCellColumn()[cellId];
  if (!marketId) return Number.POSITIVE_INFINITY;
  const histories = getEconomySlice()?.nonFoodFaunaDemandHistory as Record<string, number[]> | undefined;
  const history = histories?.[getDemandHistoryKey(marketId, good.i)];
  if (!history?.length) return Number.POSITIVE_INFINITY;
  const average = history.reduce((sum, value) => sum + value, 0) / history.length;
  const marketDemand =
    average * animalsPerMarketHead(good.name) * NON_FOOD_DEMAND_BUFFER * getRegionalDemandShare(cellId, "market", good);
  return Math.max(realDemand, marketDemand);
}

/**
 * Domesticated carrying capacity (§4.2). Grazed species (Cattle/Sheep/Goats/Horses/Camels) size
 * from husbandry.ts's real pasture/labour figure (Phase 3); everyone else keeps the interim
 * flat-rate proxy (`flatRateAmount` is the caller's already-computed pre-Phase-2 flat monthly rate,
 * population × biomeOutput). Non-food species are capped further by market demand either way (§4.5).
 */
export function getDomesticatedCarryingCapacity(cellId: number, good: Good, flatRateAmount: number): number {
  // Grazed capacity is a share of one land budget, in real animals. This month's offtake
  // (`flatRateAmount`) must not become a standing-herd target or gate the same pasture twice.
  const rawCapacity = isGrazedLivestockGood(good.name)
    ? getGrazedCarryingCapacity(cellId, good)
    : good.name in YARD_HEADS_PER_RURAL_PERSON
      ? getYardHerdTarget(cellId, good)
      : Math.max(0, flatRateAmount) * animalsPerMarketHead(good.name) * DOMESTICATED_CAPACITY_MONTHS_PROXY;
  if (good.tags.includes("food")) return rawCapacity;

  const demandCapacity = getNonFoodDemandAbsorptionCapacity(cellId, good);
  const minFloor = rawCapacity * MIN_NON_FOOD_DEMAND_CAPACITY_FRACTION;
  return Math.min(rawCapacity, Math.max(demandCapacity, minFloor));
}

// ---- Age-selective culling (§4.4) ----

function getCellCultureType(cellId: number): string {
  const world = getWorldContext();
  const cells = world.pack.cells;
  const burgId = cells.burg?.[cellId];
  const cultureId = cells.culture?.[cellId];
  return (burgId ? world.pack.burgs?.[burgId]?.type : world.pack.cultures?.[cultureId]?.type) ?? DEFAULT_CULTURE_TYPE;
}

/** 0 (fully indiscriminate) .. 1 (fully old-first-selective) draw weighting for wild hunting. */
export function getWildCullSelectivity(cellId: number): number {
  const isHunting = getCellCultureType(cellId) === "Hunting";
  const base = isHunting ? HUNTING_CULTURE_SELECTIVITY_PEACETIME : GENERAL_CULTURE_SELECTIVITY_PEACETIME;
  return Math.max(MIN_SELECTIVITY, base);
}

/** Same idea for domesticated herds — routine husbandry defaults more selective than wild hunting. */
export function getDomesticatedCullSelectivity(cellId: number): number {
  void cellId;
  return Math.max(MIN_SELECTIVITY, DOMESTICATED_SELECTIVITY_PEACETIME);
}

/**
 * Draws `amount` out of `cohorts` in place, blending a fully-selective (old, then breeding, then
 * young) draw order with a fully-indiscriminate (proportional-to-share) draw by `selectivity`.
 * Returns the amount actually drawn (<= amount, bounded by the cohorts' total).
 */
function applyCull(cohorts: FaunaCohorts, amount: number, selectivity: number): number {
  const total = cohortTotal(cohorts);
  const draw = Math.min(Math.max(0, amount), total);
  if (draw <= 0) return 0;

  const proportional =
    total > 0
      ? {
          young: (draw * cohorts.young) / total,
          breeding: (draw * cohorts.breeding) / total,
          old: (draw * cohorts.old) / total
        }
      : { young: 0, breeding: 0, old: 0 };

  let remaining = draw;
  const takeOld = Math.min(remaining, cohorts.old);
  remaining -= takeOld;
  const takeBreeding = Math.min(remaining, cohorts.breeding);
  remaining -= takeBreeding;
  const takeYoung = Math.min(remaining, cohorts.young);
  const selective = { old: takeOld, breeding: takeBreeding, young: takeYoung };

  cohorts.old = Math.max(0, cohorts.old - (proportional.old * (1 - selectivity) + selective.old * selectivity));
  cohorts.breeding = Math.max(
    0,
    cohorts.breeding - (proportional.breeding * (1 - selectivity) + selective.breeding * selectivity)
  );
  cohorts.young = Math.max(0, cohorts.young - (proportional.young * (1 - selectivity) + selective.young * selectivity));
  return draw;
}

/** Young a keeper holds back per breeding animal for renewal; matches the winter-slaughter rule. */
export const HERD_SALE_YOUNG_RETAINED_PER_BREEDER = 0.5;

/**
 * A keeper's sale from a managed herd: old stock, then young beyond renewal needs, and breeding
 * animals only after those (E1-5, §7.71). Selling breeders first cut the next year's births.
 */
function applyHerdSale(cohorts: FaunaCohorts, amount: number): void {
  let remaining = Math.min(Math.max(0, amount), cohortTotal(cohorts));
  const take = (cohort: keyof FaunaCohorts, limit: number) => {
    const heads = Math.min(remaining, Math.max(0, limit));
    cohorts[cohort] -= heads;
    remaining -= heads;
  };
  take("old", cohorts.old);
  take("young", cohorts.young - cohorts.breeding * HERD_SALE_YOUNG_RETAINED_PER_BREEDER);
  take("breeding", cohorts.breeding);
  take("young", cohorts.young);
}

function ensureStock(
  table: Record<string, FaunaCohorts>,
  cellId: number,
  speciesKey: string,
  carryingCapacity: number
): FaunaCohorts {
  const key = getStockKey(cellId, speciesKey);
  const existing = table[key];
  if (existing) return existing;
  const seeded = carryingCapacity > 0 ? initializeStock(carryingCapacity) : { young: 0, breeding: 0, old: 0 };
  table[key] = seeded;
  return seeded;
}

/**
 * Caps a "desired" monthly offtake (already labour/rate-gated by the caller) by the actual
 * harvestable stock and draws it down cohort-by-cohort. Callers already checked
 * getRuralEcosystemDetail() before computing `capacity`, so this only handles the "no simulation
 * context" (minimal unit test) fallback — behave like Phase 1 there too.
 */
function drawOfftake(
  cellId: number,
  speciesKey: string,
  desiredAmount: number,
  selectivity: number,
  capacity: number
): number {
  if (desiredAmount <= 0) return 0;

  const table = getOrCreateFaunaStockTable();
  if (!table) return desiredAmount;

  const cohorts = ensureStock(table, cellId, speciesKey, capacity);
  const harvestable = cohortTotal(cohorts);
  const actual = Math.min(desiredAmount, harvestable);
  if (actual <= 0) return 0;

  applyCull(cohorts, actual, selectivity);
  table[getStockKey(cellId, speciesKey)] = cohorts;
  return actual;
}

/**
 * Game's monthly offtake, capped by the wild stock (§5.1). `desiredAmount` = hunters × yield. In
 * "simplified" mode this is a pass-through — the caller's desired amount comes back unchanged and
 * the stock table is never touched, matching §11.2's "no numbers move from flipping the toggle
 * mid-session" guarantee.
 */
export function drawWildFaunaOfftake(cellId: number, desiredAmount: number): number {
  if (getRuralEcosystemDetail() !== "detailed") return desiredAmount;
  return drawOfftake(
    cellId,
    WILD_SPECIES_KEY,
    desiredAmount,
    getWildCullSelectivity(cellId),
    getWildCarryingCapacity(cellId)
  );
}

/**
 * A liveAnimal good's monthly offtake, capped by its domesticated stock. `desiredAmount` = the
 * pre-Phase-2 flat rate (population × biomeOutput) in market heads — also used to size the interim
 * capacity proxy, so the non-food demand cap (§4.5) is the only way this can bind below Phase 1's
 * number. The herd counts animals, so the draw is `animalsPerMarketHead` animals to a head.
 * Same "simplified" pass-through guarantee as drawWildFaunaOfftake.
 */
export function drawDomesticatedFaunaOfftake(cellId: number, good: Good, desiredAmount: number): number {
  if (getRuralEcosystemDetail() !== "detailed") return desiredAmount;
  const capacity = getDomesticatedCarryingCapacity(cellId, good, desiredAmount);
  const scale = animalsPerMarketHead(good.name);
  return (
    drawOfftake(cellId, good.name, desiredAmount * scale, getDomesticatedCullSelectivity(cellId), capacity) / scale
  );
}

/**
 * Settle source-cell live dispatch before market aggregation. Whole animals are selected
 * from real stock; only fractional demand is carried, never unmet whole-head backlog.
 * Preview uses the same plan without initializing stock or writing a receipt.
 */
export function dispatchDomesticatedFauna(
  cellId: number,
  good: Good,
  desiredMarketUnits: number,
  preview = false
): number {
  if (!Number.isFinite(desiredMarketUnits) || desiredMarketUnits <= 0) return 0;
  const dispatches = preview ? getLivestockDispatchTable() : getOrCreateLivestockDispatchTable();
  const key = getStockKey(cellId, good.name);
  const prior = dispatches?.[key];
  const period = livestockDispatchPeriod();
  if (prior && prior.period >= period) return 0;
  const scale = animalsPerMarketHead(good.name);
  const demandHeads = Math.max(0, prior?.remainderHeads ?? 0) + desiredMarketUnits * scale;
  const requestedHeads = Math.floor(demandHeads);
  const stockTracked = getRuralEcosystemDetail() === "detailed" && getEconomySlice() !== null;
  const capacity = stockTracked ? getDomesticatedCarryingCapacity(cellId, good, desiredMarketUnits) : 0;
  const stock = stockTracked ? (preview ? getFaunaStockTable() : getOrCreateFaunaStockTable()) : null;
  const cohorts = stock ? stock[key] : undefined;
  const before = stockTracked ? (cohorts ? cohortTotal(cohorts) : cohortTotal(initializeStock(capacity))) : null;
  const heads = Math.min(requestedHeads, before === null ? requestedHeads : Math.floor(Math.max(0, before)));
  if (preview) return heads / scale;
  let cohortHeads: FaunaCohorts | null = null;
  if (stock) {
    const herd = ensureStock(stock, cellId, good.name, capacity);
    const opening = { ...herd };
    if (isManagedHerdGood(good.name)) applyHerdSale(herd, heads);
    else applyCull(herd, heads, getDomesticatedCullSelectivity(cellId));
    cohortHeads = {
      young: opening.young - herd.young,
      breeding: opening.breeding - herd.breeding,
      old: opening.old - herd.old
    };
  }
  if (dispatches) {
    const receipt = { period, remainderHeads: demandHeads - requestedHeads };
    Object.defineProperty(receipt, "observation", {
      enumerable: false,
      value: {
        heads,
        marketUnits: heads / scale,
        stockTracked,
        cohortHeads,
        herdBeforeHeads: before,
        herdAfterHeads: stock ? cohortTotal(stock[key]) : null
      }
    });
    dispatches[key] = receipt;
  }
  return heads / scale;
}

/**
 * What a stock currently holds, without seeding/writing it (mirrors `ensureStock`'s "not yet
 * tracked" seeding math so a preview and a real first draw agree, but never touches the table).
 */
function peekHarvestableStock(cellId: number, speciesKey: string, capacity: number): number {
  const existing = getOrCreateFaunaStockTable()?.[getStockKey(cellId, speciesKey)];
  if (existing) return cohortTotal(existing);
  return cohortTotal(initializeStock(capacity));
}

/**
 * Read-only counterpart to `drawWildFaunaOfftake` — reports what *would* be harvested without
 * culling the stock. `getRuralProductionContributions()`/`getCellProduction()` (production-utils.ts)
 * are called from non-production contexts too (map redraw, CellInfo/tooltip hover, the Goods
 * editor's cell preview), which must stay read-only per the Renderer-purity rule (AGENTS.md §1) —
 * routing those through the mutating draw functions was silently culling live animals on every
 * mouse-over/redraw (found 2026-08-07, via CellInfo's Phase 2 fauna headcount display).
 */
export function previewWildFaunaOfftake(cellId: number, desiredAmount: number): number {
  if (getRuralEcosystemDetail() !== "detailed") return desiredAmount;
  if (desiredAmount <= 0) return 0;
  return Math.min(desiredAmount, peekHarvestableStock(cellId, WILD_SPECIES_KEY, getWildCarryingCapacity(cellId)));
}

/** Read-only counterpart to `drawDomesticatedFaunaOfftake` — see `previewWildFaunaOfftake`. */
export function previewDomesticatedFaunaOfftake(cellId: number, good: Good, desiredAmount: number): number {
  if (getRuralEcosystemDetail() !== "detailed") return desiredAmount;
  if (desiredAmount <= 0) return 0;
  const capacity = getDomesticatedCarryingCapacity(cellId, good, desiredAmount);
  return Math.min(desiredAmount, peekHarvestableStock(cellId, good.name, capacity) / animalsPerMarketHead(good.name));
}

// ---- Annual cohort update (§4.3) ----

/**
 * Annual reduction of older grazed stock above the supported herd, after ordinary deaths and the
 * year's sales. 0.55 leaves under 10% of an initial excess after three autumns (E1-5, §7.41):
 * farmers sell or slaughter what cannot be wintered rather than keeping it for years.
 */
export const GRAZED_EXCESS_ANNUAL_ADJUSTMENT = 0.55;
/** A sub-animal remnant with no carrying capacity cannot maintain a herd. Real animals, not market lots. */
export const MIN_UNSUPPORTED_GRAZED_HERD_HEADS = 1;

function advanceCohortsOneYear(
  cohorts: FaunaCohorts,
  profile: FaunaSpeciesProfile,
  carryingCapacity: number,
  gradualGrazingAdjustment = false,
  birthFactor = 1
): FaunaCohorts {
  if (carryingCapacity <= 0 && !gradualGrazingAdjustment) return { young: 0, breeding: 0, old: 0 };

  const renewal = assessAnnualHerdRenewal(
    cohorts,
    carryingCapacity,
    profile.annualBreedingRate,
    profile.oldLifespanYears,
    null,
    gradualGrazingAdjustment
  );
  // Salt-starved herds bear fewer young (docs/plan/livestock-salt-shortage.md §5.4 の5).
  const born = cohorts.breeding >= MIN_BREEDING_HEADS ? renewal.birthsHeads * birthFactor : 0;

  const youngMaturing = cohorts.young / Math.max(0.1, profile.youngMaturityYears);
  const breedingAging = cohorts.breeding / Math.max(0.1, profile.breedingTenureYears);
  const oldDying = renewal.naturalDeathsHeads;

  let next: FaunaCohorts = {
    young: Math.max(0, cohorts.young - youngMaturing + born),
    breeding: Math.max(0, cohorts.breeding - breedingAging + youngMaturing),
    old: Math.max(0, cohorts.old - oldDying + breedingAging)
  };

  const nextTotal = cohortTotal(next);
  if (!gradualGrazingAdjustment && nextTotal > carryingCapacity) {
    // Habitat/demand ceiling shrank faster than natural attrition (e.g. cropland just expanded,
    // or a non-food species' demand cap just collapsed) — model the excess as die-off/emigration.
    const scale = Math.max(0, carryingCapacity) / nextTotal;
    next = { young: next.young * scale, breeding: next.breeding * scale, old: next.old * scale };
  }
  // A managed herd keeps this year's young for the coming sales; only the older stock above the
  // supported herd is reduced (sold off, slaughtered or lost to want of feed).
  const olderExcess = next.breeding + next.old - Math.max(0, carryingCapacity);
  if (gradualGrazingAdjustment && olderExcess > 0) {
    const scale = 1 - (olderExcess * GRAZED_EXCESS_ANNUAL_ADJUSTMENT) / (next.breeding + next.old);
    next = { young: next.young, breeding: next.breeding * scale, old: next.old * scale };
  }
  return next;
}

function advanceStockOneYear(
  table: Record<string, FaunaCohorts>,
  cellId: number,
  speciesKey: string,
  carryingCapacity: number
): void {
  const key = getStockKey(cellId, speciesKey);
  const existing = table[key];
  if (!existing) {
    // Seeded only at world birth; later an empty cell is filled from its neighbours.
    if (carryingCapacity > 0 && isWorldBirthPhase()) table[key] = initializeStock(carryingCapacity);
    return; // Freshly seeded — breeding/aging starts from here next year.
  }

  const next = advanceCohortsOneYear(
    existing,
    getSpeciesProfile(speciesKey),
    carryingCapacity,
    isManagedHerdGood(speciesKey),
    takeSaltBirthFactor(cellId, speciesKey)
  );
  const unsupportedRemnant =
    isManagedHerdGood(speciesKey) && carryingCapacity <= 0 && cohortTotal(next) < MIN_UNSUPPORTED_GRAZED_HERD_HEADS;
  if ((cohortTotal(next) <= 0 && carryingCapacity <= 0) || unsupportedRemnant)
    delete table[key]; // Habitat/demand gone — stop tracking.
  else table[key] = next;
}

/** Saved in the economy slice once the grazed herds of a world have been put on the E1 scale. */
const HERD_SCALE_BASELINE_KEY = "livestockHerdScaleBaseline";
// Version 2 adds yard animals (§7.43), whose former capacity used population points.
const HERD_SCALE_BASELINE_VERSION = 2;

/**
 * One-time correction of herds seeded under the former biome-weight capacity (E1-5, §7.41). Those
 * herds were a model artifact (e.g. 234 cattle for 450,000 people), not a historical state that
 * should take decades of breeding to leave. A herd below the ordinary first-seeding level is raised
 * to it, exactly as a newly discovered herd would be seeded; herds above it are left to the annual
 * adjustment. Runs once per world and never again after a save.
 */
export function rebaseGrazedHerdsToDemandScale(): boolean {
  const slice = getEconomySlice();
  if (!slice || slice[HERD_SCALE_BASELINE_KEY] === HERD_SCALE_BASELINE_VERSION) return false;
  const table = getOrCreateFaunaStockTable();
  const world = getWorldContext();
  const cells = world.pack.cells;
  if (!table || !cells?.i?.length) return false;
  const grazed = getGoods().filter(good => isManagedHerdGood(good.name) && isGoodEnabled(good));
  for (const cellId of cells.i) {
    if ((cells.h[cellId] ?? 0) < 20 || !(cells.pop[cellId] > 0)) continue;
    for (const good of grazed) {
      const key = getStockKey(cellId, good.name);
      const seeded = initializeStock(getDomesticatedCarryingCapacity(cellId, good, 0));
      const existing = table[key];
      if (!existing) continue; // Unseeded herds take the ordinary first-seeding path.
      if (cohortTotal(existing) < cohortTotal(seeded)) table[key] = seeded;
    }
  }
  slice[HERD_SCALE_BASELINE_KEY] = HERD_SCALE_BASELINE_VERSION;
  return true;
}

/**
 * Runs one year of breeding/aging for every tracked (cell, species) pair. Self-guards to once per
 * simulation year and no-ops entirely in "simplified" mode (§11.3) — faunaStock is left untouched
 * rather than cleared, so switching back to "detailed" later resumes from wherever it was.
 */
export function updateAnnualFaunaCohorts(): boolean {
  if (getRuralEcosystemDetail() !== "detailed") return false;
  rebaseGrazedHerdsToDemandScale();

  if (!settleAnnualOnce(ANNUAL_GATE.faunaPopulation)) return false;

  const world = getWorldContext();
  const cells = world.pack.cells;
  if (!cells?.i?.length) return false;

  const table = getOrCreateFaunaStockTable();
  if (!table) return false;
  recordPreRenewalHerds(table);

  const domesticatedGoods = getGoods().filter(
    good => good.tags.includes("liveAnimal") && (isGoodEnabled(good) || isManagedHerdGood(good.name))
  );

  const emptyCells: { cellId: number; speciesKey: string; capacity: number }[] = [];
  const advance = (cellId: number, speciesKey: string, capacity: number) => {
    advanceStockOneYear(table, cellId, speciesKey, capacity);
    const herd = table[getStockKey(cellId, speciesKey)];
    if (capacity > 0 && (!herd || cohortTotal(herd) < MIN_BREEDING_HEADS))
      emptyCells.push({ cellId, speciesKey, capacity });
  };
  for (const cellId of cells.i) {
    if ((cells.h[cellId] ?? 0) < 20) continue;

    advance(cellId, WILD_SPECIES_KEY, getWildCarryingCapacity(cellId));
    if (!domesticatedGoods.length) continue;

    const biomeCode = cells.biomeCode[cellId] ?? 0;
    for (const good of domesticatedGoods) {
      const rate = resolveBiomeOutputRate(biomeCode, good.biomeOutput, good.biomeOutputByTag, world.biomesData);
      // Existing grazed animals still age and adjust after habitat or technology eligibility is lost.
      // Grazed herds follow the mixed-farming targets, which do not require a biome output rate.
      const grazed = isManagedHerdGood(good.name);
      const existingGrazedHerd = grazed && table[getStockKey(cellId, good.name)];
      if ((!isGoodEnabled(good) || (rate <= 0 && !grazed)) && !existingGrazedHerd) continue;
      const flatRateAmount = Math.max(0, cells.pop[cellId] ?? 0) * rate;
      advance(cellId, good.name, getDomesticatedCarryingCapacity(cellId, good, flatRateAmount));
    }
  }
  if (!isWorldBirthPhase()) for (const empty of emptyCells) spreadFromNeighbours(table, empty);
  captureWildLivestock(table, domesticatedGoods);
  return true;
}

/**
 * An empty cell with room for a species takes young and breeding stock from neighbouring herds of
 * that species: wild animals wander in, keepers settle with a share of their family's herd. Heads
 * move one for one; a cell whose neighbours cannot spare a breeding pair stays empty.
 */
function spreadFromNeighbours(
  table: Record<string, FaunaCohorts>,
  { cellId, speciesKey, capacity }: { cellId: number; speciesKey: string; capacity: number }
): void {
  const key = getStockKey(cellId, speciesKey);
  const herd = table[key] ?? { young: 0, breeding: 0, old: 0 };
  const donors = (getWorldContext().pack.cells.c?.[cellId] ?? [])
    .map(n => table[getStockKey(n, speciesKey)])
    .filter((d): d is FaunaCohorts => !!d && cohortTotal(d) >= MIN_BREEDING_HEADS);
  const offered = donors.reduce((sum, d) => sum + (d.young + d.breeding) * NEIGHBOUR_SPREAD_SHARE, 0);
  const moved = Math.min(offered, capacity * NEIGHBOUR_SPREAD_CAPACITY_SHARE);
  if (!(offered > 0) || cohortTotal(herd) + moved < MIN_BREEDING_HEADS) return;
  const share = moved / offered;
  for (const donor of donors)
    for (const age of ["young", "breeding"] as const) {
      const heads = donor[age] * NEIGHBOUR_SPREAD_SHARE * share;
      donor[age] -= heads;
      herd[age] += heads;
    }
  table[key] = herd;
}

// ---- Wild capture (docs/plan/wild-animal-capture-domestication.md, C2) ----

/** Domesticated goods whose wild ancestor peasants catch and tame. Pigs are left out: their yard
 * herds refill by breeding every year (C0). Cattle, sheep and goats have no catchable ancestor. */
export const WILD_CAPTURE_GOODS: readonly string[] = ["Horses"];
/**
 * Share of a cell's Game stock that is wild or semi-wild horses, by biome tag (best tag wins).
 * Provisional: steppe and open grassland carry the tarpan herds, marsh and heath the semi-wild
 * herds rounded up by the community, forest only a few.
 */
export const WILD_HORSE_SHARE_OF_GAME_BY_TAG: Partial<Record<BiomeTag, number>> = {
  grassland: 0.1,
  scrub: 0.05,
  wetland: 0.05,
  forest: 0.02,
  cold: 0.02
};
/** Share of the herd's gap to its supported size caught in one year (the gap is not closed at once). */
export const CAPTURE_GAP_SHARE = 0.25;
/** Share of the wild horses caught in one year, kept small so hunting's draw on Game barely moves. */
export const CAPTURE_WILD_SHARE = 0.02;

export interface WildCaptureRecord {
  year: number;
  /** Real animals moved from Game to each good's herd. */
  headsByGood: Record<string, number>;
  cells: number;
  /** Cells short of their herd that the rights policy kept out. */
  deniedCells: number;
}

let lastWildCapture: WildCaptureRecord | null = null;

/** The latest annual capture, for observation only; not persisted. */
export function getLastWildCaptureRecord(): WildCaptureRecord | null {
  return lastWildCapture;
}

/** The biome's share of wild horses in its Game before the salt limit (best tag wins). */
function getBiomeWildHorseShare(cellId: number): number {
  const world = getWorldContext();
  const tags = world.biomesData.tags?.[world.pack.cells.biomeCode[cellId] ?? 0] ?? [];
  return tags.reduce((max, tag) => Math.max(max, WILD_HORSE_SHARE_OF_GAME_BY_TAG[tag] ?? 0), 0);
}

/** Share of a cell's Game that is wild horses, after the salt limit cut the horses more than the other grazers. */
export function getWildHorseShareOfGame(cellId: number): number {
  return getWildSaltShares(cellId).horses;
}

/**
 * After the renewal, herds that will not reach their supported size this year (heads + natural
 * increase <= target, so no sale) take wild animals of the same cell as young stock — last
 * autumn's round-up of foals and young horses, settled with the herd count. Heads move from Game
 * to the herd one for one; no market and no purse is involved. Spare hands are not a limit: C0
 * found them 100x the shortfall.
 */
export function captureWildLivestock(table: Record<string, FaunaCohorts>, goods: readonly Good[]): void {
  const record: WildCaptureRecord = { year: getSimulationYear(), headsByGood: {}, cells: 0, deniedCells: 0 };
  const cells = getWorldContext().pack.cells;
  for (const good of goods) {
    if (!WILD_CAPTURE_GOODS.includes(good.name) || !isGoodEnabled(good)) continue;
    for (const cellId of cells.i) {
      const herd = table[getStockKey(cellId, good.name)];
      const wild = table[getStockKey(cellId, WILD_SPECIES_KEY)];
      if (!herd || !wild) continue;
      const heads = cohortTotal(herd);
      // The herd is short only below both its pasture-and-labour target and the heads last year's salt kept: a herd
      // cut by the want of salt is not refilled from the wild (docs/plan/livestock-salt-shortage.md §10.3 の2).
      const target = Math.min(
        getDomesticatedCarryingCapacity(cellId, good, 0),
        getSaltSupportedHeads(cellId, good.name, heads)
      );
      if (!(target > heads) || heads + (getAnnualHerdRenewal(cellId, good)?.naturalNetHeads ?? 0) > target) continue;
      if (!isWildCaptureAllowed(getCellWildCaptureRight(cellId))) {
        record.deniedCells++;
        continue;
      }
      const catchable = cohortTotal(wild) * getWildHorseShareOfGame(cellId);
      const caught = Math.min(
        (target - heads) * CAPTURE_GAP_SHARE,
        catchable * CAPTURE_WILD_SHARE,
        wild.young + wild.breeding
      );
      if (!(caught > 0)) continue;
      const fromYoung = Math.min(wild.young, caught);
      wild.young -= fromYoung;
      wild.breeding -= caught - fromYoung;
      herd.young += caught;
      record.headsByGood[good.name] = (record.headsByGood[good.name] ?? 0) + caught;
      record.cells++;
    }
  }
  lastWildCapture = record;
}

// ---- Non-food demand-absorption history (§4.5) ----

/**
 * Snapshots each market's non-food liveAnimal goods' stock AND cumulative production once per
 * quarter, deriving that quarter's "consumed" sample as
 * `max(0, producedThisQuarter + previousStock - currentStock)` — the standard stock/flow
 * accounting identity (`consumed = produced + previousStock - currentStock`).
 *
 * Found 2026-08-08 (real-map report: Sheep collapsing to near-zero within a year despite selling
 * well): the earlier version dropped the `producedThisQuarter` term and used a bare
 * `previousStock - currentStock` delta. That's correct only when nothing was produced during the
 * interval; for a good whose supply chronically can't keep up with demand (Sheep, entirely bought
 * up as Wool's `recipes: [{ Sheep: 1 }]` ingredient the moment it lands — see goods-generator.ts's
 * Wool entry) stock sits near-zero at EVERY quarter boundary even while large volumes are actually
 * changing hands. The bare delta reads two already-near-zero snapshots as "no demand" and crashes
 * the capacity exactly as if it were an unsellable surplus nobody wants, wiping the species out
 * within a year via §4.3's `carryingCapacity <= 0` hard-zero rule — the opposite of what the real
 * situation (undersupply, not oversupply) called for. Re-adding the production term recovers true
 * throughput regardless of how little stock ever had a chance to visibly pile up.
 *
 * Call from the same quarterly cadence as FoodProduction.generateQuarterlyLedger().
 */
export function recordQuarterlyNonFoodDemand(): void {
  if (getRuralEcosystemDetail() !== "detailed") return;

  const historyTable = getOrCreateNonFoodFaunaDemandHistory();
  const snapshotTable = getOrCreateNonFoodFaunaDemandSnapshot();
  const productionTotals = getOrCreateMarketGoodProductionTotals();
  const productionSnapshotTable = getOrCreateNonFoodFaunaProductionSnapshot();
  if (!historyTable || !snapshotTable || !productionTotals || !productionSnapshotTable) return;

  const goods = getGoods().filter(
    good => good.tags.includes("liveAnimal") && !good.tags.includes("food") && isGoodEnabled(good)
  );
  if (!goods.length) return;

  for (const market of getMarkets()) {
    for (const good of goods) {
      const key = getDemandHistoryKey(market.i, good.i);

      const currentProduced = productionTotals[key] ?? 0;
      const previousProduced = productionSnapshotTable[key] ?? currentProduced;
      const producedThisQuarter = Math.max(0, currentProduced - previousProduced);
      productionSnapshotTable[key] = currentProduced;

      const currentStock = market.goods[good.i]?.stock ?? 0;
      const previousStock = snapshotTable[key] ?? currentStock;
      const consumed = Math.max(0, producedThisQuarter + previousStock - currentStock);
      snapshotTable[key] = currentStock;

      const history = historyTable[key] ?? [];
      history.push(consumed);
      if (history.length > NON_FOOD_DEMAND_QUARTERS_TRACKED) history.shift();
      historyTable[key] = history;
    }
  }
}

// ---- CellInfo summary (read-only) ----

/** One domesticated species' current total headcount (cohorts summed, no age-band breakdown). */
export interface FaunaHeadcountEntry {
  readonly name: string;
  readonly count: number;
}

/**
 * Per-cell wild vs. domesticated headcount summary for the CellInfo dialog — cohorts collapsed to
 * a single total per species since CellInfo has no use for the young/breeding/old split (§4.1's
 * internal bookkeeping). Zero-count domesticated species (not tracked at this cell, or a species
 * whose stock has been fully culled/starved out) are omitted rather than listed at 0. Reads
 * whatever is in the stock table regardless of `ruralEcosystemDetail` — "simplified" mode freezes
 * further updates (§11.2) but does not erase prior counts, so this still reports the last-settled
 * figures rather than always showing "no data".
 */
export function getCellFaunaHeadcounts(cellId: number): {
  wild: number;
  domesticated: FaunaHeadcountEntry[];
} {
  const table = getOrCreateFaunaStockTable();

  const wildCohorts = table?.[getStockKey(cellId, WILD_SPECIES_KEY)];
  const wild = wildCohorts ? cohortTotal(wildCohorts) : 0;

  const domesticated = getGoods()
    .filter(good => good.tags.includes("liveAnimal") && isGoodEnabled(good))
    .map(good => {
      const cohorts = table?.[getStockKey(cellId, good.name)];
      return { name: good.name, count: cohorts ? cohortTotal(cohorts) : 0 };
    })
    .filter(entry => entry.count > 0);

  return { wild, domesticated };
}

/** World-wide (all cells) headcount for the wild stock and every liveAnimal-tagged domesticated species. */
export interface FaunaWorldHeadcountSummary {
  readonly wildTotal: number;
  readonly domesticatedTotal: number;
  /** Per-species world total, keyed by species (`WILD_SPECIES_KEY` for wild, else a Good's name). */
  readonly bySpecies: Readonly<Record<string, number>>;
}

/**
 * World-wide counterpart to `getCellFaunaHeadcounts()` — sums every (cell, species) stock entry
 * into per-species totals in a single pass over the stock table, for balance-tuning tools (e.g.
 * the Balance History snapshot, `generators/balanceSnapshot.ts`) that need "how many of this
 * species exist on the whole map right now" rather than a per-cell breakdown. Read-only: reads
 * `getOrCreateFaunaStockTable()`'s existing entries without seeding any new cell/species pair, so
 * calling this never creates stock for a cell that hasn't been touched yet (mirrors
 * `getCellFaunaHeadcounts()`'s read-only contract).
 */
export function getWorldFaunaHeadcountSummary(): FaunaWorldHeadcountSummary {
  const table = getOrCreateFaunaStockTable();
  const bySpecies: Record<string, number> = {};

  if (table) {
    for (const [key, cohorts] of Object.entries(table)) {
      const separatorIndex = key.indexOf(":");
      if (separatorIndex < 0) continue;
      const speciesKey = key.slice(separatorIndex + 1);
      bySpecies[speciesKey] = (bySpecies[speciesKey] ?? 0) + cohortTotal(cohorts);
    }
  }

  // Only report species the current Goods catalog still recognizes as a liveAnimal (plus the wild
  // stock) — a stale key from a removed/renamed Good would otherwise show up as an unlabeled entry.
  const domesticatedNames = new Set(
    getGoods()
      .filter(good => good.tags.includes("liveAnimal") && isGoodEnabled(good))
      .map(good => good.name)
  );

  let wildTotal = 0;
  let domesticatedTotal = 0;
  const filteredBySpecies: Record<string, number> = {};
  for (const [speciesKey, total] of Object.entries(bySpecies)) {
    if (speciesKey === WILD_SPECIES_KEY) {
      wildTotal += total;
      filteredBySpecies[speciesKey] = total;
    } else if (domesticatedNames.has(speciesKey)) {
      domesticatedTotal += total;
      filteredBySpecies[speciesKey] = total;
    }
  }

  return { wildTotal, domesticatedTotal, bySpecies: filteredBySpecies };
}

/** Clears all fauna-model state — called by the economy extension's "clear"/cleanup paths. */
export function clearFaunaPopulation(): void {
  const table = getOrCreateFaunaStockTable();
  if (table) for (const key of Object.keys(table)) delete table[key];
  const history = getOrCreateNonFoodFaunaDemandHistory();
  if (history) for (const key of Object.keys(history)) delete history[key];
  const snapshot = getOrCreateNonFoodFaunaDemandSnapshot();
  if (snapshot) for (const key of Object.keys(snapshot)) delete snapshot[key];
  const productionSnapshot = getOrCreateNonFoodFaunaProductionSnapshot();
  if (productionSnapshot) for (const key of Object.keys(productionSnapshot)) delete productionSnapshot[key];
}
