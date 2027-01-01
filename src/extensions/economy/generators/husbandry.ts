import { getEconomyRegionProfile } from "@/simulation/economyRegion";
import { ECONOMY_REGION_DATA } from "@/simulation/economyRegionData";
import { getCropResidueWorkPlan } from "./cropResidueWorkPlan";
import {
  LACTATING_SHARE_OF_BREEDING_COHORT,
  LACTATION_MONTHS,
  MILKING_DAYS_PER_LACTATING_FEMALE
} from "./dairyProductionPolicy";
import { getHusbandryLaborBudget } from "./husbandryLabor";
import type { HusbandryDemand } from "./husbandryTypes";
/**
 * Open-pasture husbandry: one shared land budget for Cattle, Sheep, Goats, Horses and Camels.
 * Pig, Chicken, Cats and Dogs retain their separate yard/woodland models.
 *
 * Species divide pasture by relative habitat suitability: the biome rate divided by that
 * species' best biome rate. This dimensionless proxy is invariant to market-lot size and does
 * not compare raw monthly flows with standing animal stocks. These are model allocation weights,
 * not historical herd shares or extra fodder.
 * The partition does not read live herd counts, so lazy stock seeding and query order cannot
 * change another species' capacity. Existing animals still need herders even above their target.
 *
 * Legacy pasture is labor-gated. Resolved land ledgers already account for maintained pasture;
 * that footprint is used once, without applying worker coverage to the land a second time.
 * Output is gated by herder and recent feed coverage. The separate feed ledger accounts for
 * seasonal pasture, hay and paid Fodder; crop residues are not inferred from this partition.
 *
 * Working-dog multipliers retain the existing policy (Arnott et al. 2014 and the model baselines
 * in biome-goods-producer-ecosystem.md). The fauna stock lookup is local to avoid a cycle with
 * faunaPopulation.ts, which imports the pasture capacity functions.
 */

import { resolveBiomeOutputRate } from "@/data/biomeEconomy";
import type { MonthlyWeights } from "@/data/cropCalendars";
import {
  getCultivatedArea,
  getFloweringForageArea,
  getGoods,
  getHusbandryMonthlyWorkDays,
  getHusbandryRequiredWorkers,
  getHusbandryWorkers,
  getMarketCellColumn,
  getMilkingMonthlyWorkDays,
  getOrCreateFaunaStockTable,
  getSimulationContext,
  getWorldContext,
  isEconomyContextReady
} from "@/extensions/economy/economyContext";
import { getFourCourseRotationEffect, type WorldContext } from "@/extensions/hostCore";
import { getMarketSettings, type SheepTargetRangeMode } from "@/simulation/marketSettings";
import type { BiomeTag } from "@/types/biome";
import {
  CLOVER_LEY_DM_KG_PER_HA,
  FOUR_COURSE_ROOT_AREA_SHARE,
  TURNIP_WINTER_DM_KG_PER_HA
} from "@/utils/livestockHusbandryPolicy";
import {
  calculateBurgBuiltAreaHectares,
  calculateEffectiveSownShareFromFactors,
  calculatePhysicalAreaHectares,
  calculateTerrainWorkableShare,
  FOUR_COURSE_CLOVER_LEY_SHARE,
  getFieldSownShare,
  WORKABLE_DAYS_PER_ADULT
} from "./agriculturalLandUse";
import type { Good } from "./goods-generator";
import { isGoodEnabled } from "./goods-generator";
import { getLivestockPolicyVersion, getMarketNitrogenFertilizerStock } from "./livestockBodyPolicy";
import {
  calculateWinterFeedShare,
  getAnnualFeedDmKgPerHead,
  getBasePastureGrowth,
  getEffectiveHayWorkDaysPerTonneDm,
  getLivestockHayPlan,
  getPastureGrowth,
  PASTURE_ANNUAL_DM_KG_PER_HECTARE
} from "./livestockFeedPolicy";
import { getAnnualLivestockFeedFactor, getRecentlyFedHerdShare, livestockFeedMonth } from "./livestockFeedState";
import {
  CAMELS_PER_RURAL_PERSON,
  CATTLE_FOLLOWERS_PER_DRAUGHT_OX,
  CLEARED_PASTURE_PER_CULTIVATED_HA,
  DRAUGHT_HEADS_PER_CULTIVATED_HA,
  DRAUGHT_HEADS_PER_RURAL_PERSON_MAX,
  FALLOW_GRAZING_DM_KG_PER_HA,
  GOAT_SHARE_OF_SMALL_STOCK_IN_BROWSE,
  getHorseDraughtShare,
  getSheepPerRuralPerson,
  NON_WORKING_CATTLE_PER_RURAL_PERSON,
  PASTORAL_HEADS_PER_RURAL_PERSON,
  PASTURE_FEED_UTILIZATION
} from "./livestockHerdTargetPolicy";
import { WET_PASTORAL_DIET_SHARE_MAX } from "./ruralDiet";
import { readAgriculturalClimate } from "./seasonalCropClimate";
import { getHorseMillHorsesAtCell } from "./townMills";
import { getWinterSlaughterWorkPlan } from "./winterSlaughter";
import { EXPERIMENTAL_CARCASS_PROFILES } from "./winterSlaughterPolicy";
import { getWoolHerdFactorForMarketId } from "./woolHerdBalance";

// ---- Placeholder constants (calibration TBD, §9.3 policy; see module doc-comment for sourcing) ----

export type { HusbandryDemand } from "./husbandryTypes";

/** Pasture land-suitability ceiling by biome tag — mirrors agriculturalLandUse.ts's methodology. */
const PASTURE_BIOME_TAG_CEILING: Partial<Record<BiomeTag, number>> = {
  grassland: 0.85,
  nomadic: 0.75,
  scrub: 0.45,
  dry: 0.3,
  mountain: 0.25
};
/** Marginal grazing ceiling for land without a dedicated pasture-suitable tag. */
const PASTURE_DEFAULT_CEILING = 0.1;

/**
 * Heads sustainably supported per hectare of actively-used pasture (ecological ceiling,
 * independent of herder labour). Order-of-magnitude estimate from general historical/extensive-
 * grazing figures, not a single verified study — flagged for recalibration.
 */
export const STOCKING_DENSITY_PER_HECTARE: Readonly<Record<string, number>> = {
  Cattle: 0.5,
  Horses: 0.4,
  Sheep: 3,
  Goats: 2.5,
  Camels: 0.15
};

export function getGrazedStockingDensity(goodName: string): number {
  return STOCKING_DENSITY_PER_HECTARE[goodName] ?? 0;
}

export interface HusbandrySpeciesProfile {
  /** Heads one herder can watch, every day of the year, without dogs (§10.3; rural-slack-20270101.md §10). */
  readonly baselineHeadsPerHerder: number;
  /** Multiplier at full working-dog coverage (Arnott et al. 2014's reported ceiling where available). */
  readonly dogMultiplier: number;
  /** Routine care is year-round; annual special tasks create the seasonal peak. */
  readonly routineCareMonthlyWeights: readonly [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number
  ];
  readonly seasonalEventMonths: readonly number[];
  /** Share of annual herding work reserved for shearing, calving, movement, and winter-feed events. */
  readonly seasonalEventLaborShare: number;
}

const ROUTINE_CARE_MONTHLY_WEIGHTS = [
  1 / 12,
  1 / 12,
  1 / 12,
  1 / 12,
  1 / 12,
  1 / 12,
  1 / 12,
  1 / 12,
  1 / 12,
  1 / 12,
  1 / 12,
  1 / 12
] as const;

/** Days a year a herd is watched: every day, Sundays and feasts too (docs/plan/rural-work-year.md §2). */
export const HERDER_DAYS_PER_YEAR = 365;

/** Milking falls evenly on the months in milk. */
const MILKING_MONTHLY_WEIGHTS = Array.from({ length: 12 }, (_, month) => {
  const { first, last } = LACTATION_MONTHS;
  return month + 1 >= first && month + 1 <= last ? 1 / (last - first + 1) : 0;
});

const HUSBANDRY_SPECIES_PROFILES: Record<string, HusbandrySpeciesProfile> = {
  Sheep: {
    baselineHeadsPerHerder: 300,
    dogMultiplier: 20 / 3,
    routineCareMonthlyWeights: ROUTINE_CARE_MONTHLY_WEIGHTS,
    seasonalEventMonths: [5, 9],
    seasonalEventLaborShare: 0.2
  }, // 300 ewes to a shepherd (Seneschaucy, c.1270); 300 * 20/3 = 2,000, matches Arnott's sheep ceiling
  Goats: {
    baselineHeadsPerHerder: 180,
    dogMultiplier: 10,
    routineCareMonthlyWeights: ROUTINE_CARE_MONTHLY_WEIGHTS,
    seasonalEventMonths: [5, 9],
    seasonalEventLaborShare: 0.2
  }, // flocking browser, same multiplier class as Sheep
  Cattle: {
    baselineHeadsPerHerder: 40,
    dogMultiplier: 12,
    routineCareMonthlyWeights: ROUTINE_CARE_MONTHLY_WEIGHTS,
    seasonalEventMonths: [4, 10],
    seasonalEventLaborShare: 0.2
  }, // 29-47 head to a vaccary keeper (Pendle, 1323-27); 40 * 12 = 480, ~matches Arnott's 500-head cattle ceiling
  Horses: {
    baselineHeadsPerHerder: 40,
    dogMultiplier: 8,
    routineCareMonthlyWeights: ROUTINE_CARE_MONTHLY_WEIGHTS,
    seasonalEventMonths: [4, 10],
    seasonalEventLaborShare: 0.2
  }, // needs more individual attention than cattle
  Camels: {
    baselineHeadsPerHerder: 50,
    dogMultiplier: 8,
    routineCareMonthlyWeights: ROUTINE_CARE_MONTHLY_WEIGHTS,
    seasonalEventMonths: [3, 9],
    seasonalEventLaborShare: 0.2
  }
};

export function getHusbandrySpeciesProfile(goodName: string): HusbandrySpeciesProfile | undefined {
  return HUSBANDRY_SPECIES_PROFILES[goodName];
}

/** Working dogs needed per herder for "full" dog-team coverage — a secondary sizing knob (typical
 * sheepdog operations run 2-4 dogs per musterer), not the headline capacity number from §10.3. */
const DOGS_PER_HERDER_FOR_FULL_COVERAGE = 3;

const DOGS_GOOD_NAME = "Dogs";
const GRAZED_LIVESTOCK_GOOD_NAMES = new Set(Object.keys(HUSBANDRY_SPECIES_PROFILES));

/** True for open-pasture species husbandry.ts gates by land+labour (see module doc-comment scope). */
export function isGrazedLivestockGood(goodName: string): boolean {
  return GRAZED_LIVESTOCK_GOOD_NAMES.has(goodName);
}

/**
 * `cellId:speciesKey`-keyed lookup duplicated from faunaPopulation.ts's stock table format
 * (see module doc-comment for why this isn't an import).
 */
function getDogsHeadcount(cellId: number): number {
  const table = getOrCreateFaunaStockTable();
  if (!table) return 0;
  const cohorts = table[`${cellId}:${DOGS_GOOD_NAME}`];
  if (!cohorts) return 0;
  return cohorts.young + cohorts.breeding + cohorts.old;
}

export function calculatePastureCeilingAreaHectares(world: Readonly<WorldContext>, cellId: number): number {
  const cells = world.pack.cells;
  const physicalHectares = calculatePhysicalAreaHectares(world, cellId);
  if (physicalHectares <= 0) return 0;

  const biomeCode = cells.biomeCode[cellId] ?? 0;
  const habitability = Math.max(0, world.biomesData.habitability[biomeCode] ?? 0);
  if (habitability <= 0) return 0;

  const cultivated = world.pack.landUse?.cells[cellId]?.allocatedAreaHa ?? getCultivatedArea()[cellId] ?? 0;
  const burgArea = calculateBurgBuiltAreaHectares(world, cellId);
  const unclaimedArea = Math.max(0, physicalHectares - cultivated - burgArea);
  if (unclaimedArea <= 0) return 0;

  const tags = world.biomesData.tags?.[biomeCode] ?? [];
  const ceiling = tags.reduce(
    (max, tag) => Math.max(max, PASTURE_BIOME_TAG_CEILING[tag] ?? 0),
    PASTURE_DEFAULT_CEILING
  );
  const terrainShare = calculateTerrainWorkableShare(cells.h[cellId] ?? 0);
  const workableArea = unclaimedArea * terrainShare;
  // Clearance for fields also opened grazing, and herding peoples cleared woodland for their herds
  // (docs/plan/wet-region-pastoral-economy.md §3.3); the natural biome cover no longer sets the limit.
  // Terrain caps the workable land left, not the herd's target need (docs/plan/sheep-target-setting.md §14.5 C, §18).
  const cleared = Math.min(
    workableArea,
    Math.max(cultivated * CLEARED_PASTURE_PER_CULTIVATED_HA, getHerdTargetPastureNeedHectares(world, cellId))
  );
  return Math.max(workableArea * ceiling, cleared);
}

/** Pasture the demand-based herd target needs after the grazed fallow, in ha. */
function getHerdTargetPastureNeedHectares(world: Readonly<WorldContext>, cellId: number): number {
  const grossHa = Object.entries(getLivestockHerdTargets(world, cellId)).reduce(
    (sum, [name, heads]) => sum + heads * getPastureHectaresPerHead(world, cellId, name),
    0
  );
  return Math.max(0, grossHa - getGrazedFallowPastureEquivalentHectares(world, cellId));
}

function getCellCultivatedHectares(world: Readonly<WorldContext>, cellId: number): number {
  return Math.max(0, world.pack.landUse?.cells[cellId]?.allocatedAreaHa ?? getCultivatedArea()[cellId] ?? 0);
}

function biomeSuits(
  world: Readonly<WorldContext>,
  cellId: number,
  good: Pick<Good, "biomeOutput" | "biomeOutputByTag">
) {
  const rate = resolveBiomeOutputRate(
    world.pack.cells.biomeCode[cellId] ?? 0,
    good.biomeOutput,
    good.biomeOutputByTag,
    world.biomesData
  );
  return Number.isFinite(rate) && rate > 0;
}

/**
 * The working horses of a cell's horse target (docs/plan/arms-stockpile.md §9.10, decision H1): the farms' share of
 * the ploughing and carting teams, which follow the ploughed land, and the town's horse mills' teams, with the whole
 * horse target they are part of. The working horses are shod and harnessed; the rest of the target is the pastoral herd.
 */
export function getWorkingHorseTargetsAtCell(
  world: Readonly<WorldContext>,
  cellId: number
): { farm: number; mill: number; total: number } {
  const total = getLocalHerdTargets(world, cellId)?.targets.Horses ?? 0;
  if (!(total > 0)) return { farm: 0, mill: 0, total: 0 };
  const cells = world.pack.cells;
  const people = Math.max(0, cells.pop[cellId] ?? 0) * Math.max(1, world.populationRate || 1);
  const draught = Math.min(
    getCellCultivatedHectares(world, cellId) * DRAUGHT_HEADS_PER_CULTIVATED_HA,
    people * DRAUGHT_HEADS_PER_RURAL_PERSON_MAX
  );
  return {
    farm: draught * getHorseDraughtShare(world.options?.historicalPeriod),
    mill: getHorseMillHorsesAtCell(cellId),
    total
  };
}

interface LocalHerdTargets {
  /** Every non-sheep grazed target kept in the cell (cattle, horses, goats, camels). */
  readonly targets: Record<string, number>;
  /** All sheep targeted from the cell's own people: farm sheep (goats taken out) plus pastoral sheep. */
  readonly sheep: number;
}

/** The cell's own targets, before sheep are shared over the range. */
function getLocalHerdTargets(world: Readonly<WorldContext>, cellId: number): LocalHerdTargets | null {
  const cells = world.pack.cells;
  if ((cells.h[cellId] ?? 0) < 20) return null;
  const people = Math.max(0, cells.pop[cellId] ?? 0) * Math.max(1, world.populationRate || 1);
  if (!(people > 0)) return null;
  const cultivated = getCellCultivatedHectares(world, cellId);
  const goods = new Map(
    getGoods()
      .filter(good => isGrazedLivestockGood(good.name) && isGoodEnabled(good))
      .map(good => [good.name, good])
  );
  const tags = world.biomesData.tags?.[cells.biomeCode[cellId] ?? 0] ?? [];
  const pastoral = tags.includes("grassland") || tags.includes("nomadic");
  // Every farming household keeps some cattle, sheep or horses; only goats and camels need their biome.
  const kept = (name: string) => goods.has(name);
  const suited = (name: string) => {
    const good = goods.get(name);
    return Boolean(good && biomeSuits(world, cellId, good));
  };
  // Wet lands too rainy for grain live on milk and meat (ruralDiet.ts): the pastoral herd scales
  // with that diet share and is kept wherever the farm animals are, not only on open grassland.
  const wetPastoral = Math.min(1, Math.max(0, cells.wetPastoralDietShare?.[cellId] ?? 0) / WET_PASTORAL_DIET_SHARE_MAX);
  const pastoralHeads = (name: string) =>
    people *
    (PASTORAL_HEADS_PER_RURAL_PERSON[name] ?? 0) *
    Math.max(pastoral && suited(name) ? 1 : 0, kept(name) ? wetPastoral : 0);
  const draught = Math.min(cultivated * DRAUGHT_HEADS_PER_CULTIVATED_HA, people * DRAUGHT_HEADS_PER_RURAL_PERSON_MAX);
  const horseShare = kept("Horses") ? getHorseDraughtShare(world.options?.historicalPeriod) : 0;
  const herds = ECONOMY_REGION_DATA[getEconomyRegionProfile()].herds;
  const goatShare = suited("Goats") ? GOAT_SHARE_OF_SMALL_STOCK_IN_BROWSE : 0;
  const targets: Record<string, number> = {};
  if (kept("Cattle")) {
    const oxen = draught * (1 - horseShare);
    const followersAndPastoral =
      oxen * (herds?.cattleFollowersPerDraughtOx ?? CATTLE_FOLLOWERS_PER_DRAUGHT_OX) +
      (herds?.pastoralCattle === false ? 0 : pastoralHeads("Cattle"));
    // Every farming household's, so none without fields. A region with herds of its own keeps no cattle beyond them;
    // the desert keeps goats and camels instead.
    const leastNonWorking =
      herds || tags.includes("desert") || !(cultivated > 0) ? 0 : people * NON_WORKING_CATTLE_PER_RURAL_PERSON;
    targets.Cattle = oxen + Math.max(followersAndPastoral, leastNonWorking);
  }
  // The town's horse mills keep their own teams (grain-milling-methods.md §10.2, decision 6).
  if (kept("Horses"))
    targets.Horses = draught * horseShare + pastoralHeads("Horses") + getHorseMillHorsesAtCell(cellId);
  const smallStock = people * getSheepPerRuralPerson();
  // The market's flocks follow its wool price (woolHerdBalance.ts); the goats are kept for milk and meat.
  const woolHerd = getWoolHerdFactorForMarketId(isEconomyContextReady() ? getMarketCellColumn()[cellId] : undefined);
  const sheep = kept("Sheep") ? (smallStock * (1 - goatShare) + pastoralHeads("Sheep")) * woolHerd : 0;
  if (goatShare > 0) targets.Goats = smallStock * goatShare;
  const gridCellId = cells.g?.[cellId] ?? cellId;
  const cellTemp = world.grid?.cells?.temp?.[gridCellId];
  const cultureType = world.pack.cultures?.[cells.culture?.[cellId] ?? 0]?.type;
  // Allow desert biome, Nomadic/Desert cultures (preserving steppe Bactrian camels), or warm dry cells.
  const suitedForCamels =
    tags.includes("desert") ||
    cultureType === "Nomadic" ||
    cultureType === "Desert" ||
    cellTemp === undefined ||
    cellTemp >= 14;
  if (suited("Camels") && suitedForCamels) targets.Camels = people * CAMELS_PER_RURAL_PERSON;
  return { targets, sheep };
}

/**
 * Sheep a cell's spare grazing could carry for a year: the workable land the fields and towns leave,
 * plus the grazed fallow, less what the cell's other herds need, at the cell's grass. Reads no pasture plan or herd,
 * so the shared target cannot feed back into itself.
 */
function getSpareGrazingSheepHeads(world: Readonly<WorldContext>, cellId: number, local: LocalHerdTargets): number {
  const haPerSheep = getPastureHectaresPerHead(world, cellId, "Sheep");
  if (!(haPerSheep > 0)) return 0;
  const left = Math.max(
    0,
    calculatePhysicalAreaHectares(world, cellId) -
      getCellCultivatedHectares(world, cellId) -
      calculateBurgBuiltAreaHectares(world, cellId)
  );
  const workable = left * calculateTerrainWorkableShare(world.pack.cells.h[cellId] ?? 0);
  const otherNeed = Object.entries(local.targets).reduce(
    (sum, [name, heads]) => sum + heads * getPastureHectaresPerHead(world, cellId, name),
    0
  );
  // Sheep folded on the fallow use what the other herds leave of it, as on the pasture.
  const spare = workable + getGrazedFallowPastureEquivalentHectares(world, cellId) - otherNeed;
  return Math.max(0, spare) / haPerSheep;
}

interface SharedSheepTargets {
  readonly key: string;
  readonly pop: unknown;
  readonly cultivated: unknown;
  readonly wetPastoral: unknown;
  readonly sheep: Float64Array;
}
const sharedSheepTargets = new WeakMap<object, SharedSheepTargets>();

function sheepRangeKey(world: Readonly<WorldContext>, cellId: number, range: SheepTargetRangeMode): string {
  const state = world.pack.cells.state?.[cellId] ?? 0;
  // Neutral land (state 0) has no common lord or market to share a target over.
  if (range === "cell" || !(state > 0)) return `c${cellId}`;
  return range === "state" ? `s${state}` : `p${state}:${world.pack.cells.province?.[cellId] ?? 0}`;
}

/**
 * The sheep of every cell when the target is counted over a range (docs/plan/sheep-target-setting.md §15, §18):
 * the range's sheep (farm and pastoral flocks) shared over its peopled cells in proportion to the sheep their
 * spare grazing could carry. A range with no spare grazing keeps each cell's own target. Rebuilt when the land
 * plan, the month, the population or wet-pastoral column or the settings change.
 */
function getSharedSheep(world: Readonly<WorldContext>, range: SheepTargetRangeMode): Float64Array {
  const cells = world.pack.cells;
  const key = [
    range,
    world.pack.landUse?.revision ?? -1,
    getSimulationContext()?.tickCount ?? 0,
    getSheepPerRuralPerson(),
    getLivestockPolicyVersion(),
    world.populationRate
  ].join(":");
  const cultivated = world.pack.landUse ?? getCultivatedArea();
  const wetPastoral = cells.wetPastoralDietShare;
  const cached = sharedSheepTargets.get(world);
  if (
    cached &&
    cached.key === key &&
    cached.pop === cells.pop &&
    cached.cultivated === cultivated &&
    cached.wetPastoral === wetPastoral
  )
    return cached.sheep;
  const count = cells.i.length;
  const own = new Float64Array(count);
  const spare = new Float64Array(count);
  const rangeOf: string[] = new Array(count);
  const pool = new Map<string, { sheep: number; spare: number }>();
  for (const cellId of cells.i) {
    const local = getLocalHerdTargets(world, cellId);
    if (!local || !(local.sheep > 0)) continue;
    own[cellId] = local.sheep;
    spare[cellId] = getSpareGrazingSheepHeads(world, cellId, local);
    const rangeKey = sheepRangeKey(world, cellId, range);
    rangeOf[cellId] = rangeKey;
    const total = pool.get(rangeKey) ?? { sheep: 0, spare: 0 };
    total.sheep += own[cellId];
    total.spare += spare[cellId];
    pool.set(rangeKey, total);
  }
  const sheep = new Float64Array(count);
  for (const cellId of cells.i) {
    if (!(own[cellId] > 0)) continue;
    const total = pool.get(rangeOf[cellId])!;
    sheep[cellId] = total.spare > 0 ? (total.sheep * spare[cellId]) / total.spare : own[cellId];
  }
  sharedSheepTargets.set(world, { key, pop: cells.pop, cultivated, wetPastoral, sheep });
  return sheep;
}

/**
 * Mixed-farming herd targets in real animals (livestockHerdTargetPolicy.ts). Draught follows the
 * ploughed land, the rest of the herd follows the rural people it feeds and clothes. Cattle, Sheep
 * and Horses are kept wherever people live; Goats, Camels and pastoral herds only where the biome suits.
 * Sheep targets are counted over the range of `sheepTargetRange` and placed where its grazing is
 * spare (getSharedSheep). Land, feed and herders limit these separately; this is the demand side only.
 */
export function getLivestockHerdTargets(world: Readonly<WorldContext>, cellId: number): Record<string, number> {
  const local = getLocalHerdTargets(world, cellId);
  if (!local) return {};
  const targets = { ...local.targets };
  if (local.sheep > 0) {
    const range = getMarketSettings().sheepTargetRange;
    targets.Sheep = range === "cell" ? local.sheep : (getSharedSheep(world, range)[cellId] ?? 0);
  }
  for (const [name, heads] of Object.entries(targets)) if (!(heads > 0)) delete targets[name];
  return targets;
}

/** Pasture hectares that feed one animal for a year at local growth, after utilization losses. */
export function getPastureHectaresPerHead(world: Readonly<WorldContext>, cellId: number, goodName: string): number {
  const stateId = world.pack.cells.state?.[cellId] ?? 0;
  const marketId = getMarketCellColumn()[cellId];
  const need = getAnnualFeedDmKgPerHead(stateId, marketId)[goodName] ?? 0;
  const growth = getPastureGrowth(world, cellId).annualKgPerHa * PASTURE_FEED_UTILIZATION;
  if (need > 0 && growth > 0) return need / growth;
  const density = getGrazedStockingDensity(goodName);
  return density > 0 ? 1 / density : 0;
}

/**
 * Partitions the non-sown portion of cultivated land (`1 - effectiveSownShare`) across clover ley,
 * winter root course, and bare fallow without double-counting cropland already allocated to staple
 * crops in agriculturalLandUse.ts (docs/plan/economy/livestock-era-and-tech-hybrid.md §6.2).
 */
export function getArableForageAreas(
  world: Readonly<WorldContext>,
  cellId: number
): { bareFallowHa: number; leyHa: number; rootHa: number } {
  const cultivatedHa = getCellCultivatedHectares(world, cellId);
  if (!(cultivatedHa > 0)) return { bareFallowHa: 0, leyHa: 0, rootHa: 0 };
  const stateId = world.pack.cells.state?.[cellId] ?? 0;
  const marketId = isEconomyContextReady() ? getMarketCellColumn()[cellId] : undefined;
  const fourCourse = stateId > 0 ? getFourCourseRotationEffect(stateId) : 0;
  const nitrogen = getMarketNitrogenFertilizerStock(marketId);
  // Fields under a second crop leave no fallow, so nothing is left to graze.
  const fieldSownShare = getFieldSownShare(world, cellId, isEconomyContextReady() ? getGoods() : []);
  const effectiveSownShare = fieldSownShare ?? calculateEffectiveSownShareFromFactors(fourCourse, nitrogen);
  const nonSownHa = Math.max(0, cultivatedHa * (1 - effectiveSownShare));
  if (getMarketSettings().livestockEraScaling === "fixed") {
    return { bareFallowHa: nonSownHa, leyHa: 0, rootHa: 0 };
  }
  const rawLeyHa = Math.min(cultivatedHa, Math.max(0, getFloweringForageArea()[cellId] ?? 0));
  const rawRootHa = rawLeyHa * (FOUR_COURSE_ROOT_AREA_SHARE / FOUR_COURSE_CLOVER_LEY_SHARE);
  const requestedFodderHa = rawLeyHa + rawRootHa;
  const scale = requestedFodderHa > nonSownHa && requestedFodderHa > 0 ? nonSownHa / requestedFodderHa : 1;
  const leyHa = rawLeyHa * scale;
  const rootHa = rawRootHa * scale;
  const bareFallowHa = Math.max(0, nonSownHa - leyHa - rootHa);
  return { bareFallowHa, leyHa, rootHa };
}

/**
 * Arable winter root fodder (turnips) produced by the separate root course of four-course rotation
 * (docs/plan/economy/livestock-era-and-tech-hybrid.md §6.2). Bounded together with the clover ley by
 * the non-sown cropland share so staple crops, ley, roots and bare fallow never exceed 100%.
 */
export function getArableWinterFodderKg(world: Readonly<WorldContext>, cellId: number): number {
  const { rootHa } = getArableForageAreas(world, cellId);
  if (!(rootHa > 0)) return 0;
  const climateFactor = getBasePastureGrowth(world, cellId).annualKgPerHa / PASTURE_ANNUAL_DM_KG_PER_HECTARE;
  return rootHa * TURNIP_WINTER_DM_KG_PER_HA * climateFactor;
}

/**
 * Grazed bare fallow plus four-course summer clover ley inside the cropland, expressed as
 * pasture-equivalent hectares of forage. Bare fallow stays capped at local pasture growth;
 * cultivated clover leys are not capped by extensive rough-pasture yield (§6.2).
 */
export function getGrazedFallowPastureEquivalentHectares(world: Readonly<WorldContext>, cellId: number): number {
  const pastureKgPerHa = getPastureGrowth(world, cellId).annualKgPerHa;
  if (!(pastureKgPerHa > 0)) return 0;
  const { bareFallowHa, leyHa } = getArableForageAreas(world, cellId);
  const bareFallowDmKg = bareFallowHa * Math.min(FALLOW_GRAZING_DM_KG_PER_HA, pastureKgPerHa);
  if (!(leyHa > 0)) return bareFallowDmKg / pastureKgPerHa;
  const climateFactor = getBasePastureGrowth(world, cellId).annualKgPerHa / PASTURE_ANNUAL_DM_KG_PER_HECTARE;
  const cloverDmKg = leyHa * CLOVER_LEY_DM_KG_PER_HA * climateFactor;
  return (bareFallowDmKg + cloverDmKg) / pastureKgPerHa;
}

/**
 * Planning sizes pasture for the demand-based herd target, after the grazed fallow. Ordinary capacity
 * queries use the committed land contract and never read or seed a herd. The plan is bounded by
 * the ecological ceiling here and by herders/annual adjustment in DevelopmentPotential.
 */
export function calculateDesiredPastureAreaHectares(
  world: Readonly<WorldContext>,
  cellId: number,
  planning = false,
  bootstrapLaborDays?: number
): number {
  const reserved = world.pack.landUse?.cells[cellId]?.patches
    .filter(p => p.kind === "pasture" || p.kind === "wood_pasture")
    .reduce((s, p) => s + p.areaHa, 0);
  // New ledgers contain an explicit husbandry contract, including an intentional zero.
  if (!planning && world.pack.landUse?.cells[cellId]?.diagnostics.includes("resolved-livestock-land"))
    return reserved ?? 0;
  const ceiling = calculatePastureCeilingAreaHectares(world, cellId);
  if (ceiling <= 0) return 0;
  if (!planning && reserved !== undefined && reserved > 0) return Math.min(ceiling, reserved);
  const targets = Object.entries(getLivestockHerdTargets(world, cellId));
  if (!targets.length) return 0;
  const grossHa = targets.reduce(
    (sum, [name, heads]) => sum + heads * getPastureHectaresPerHead(world, cellId, name),
    0
  );
  const needHa = Math.max(0, grossHa - getGrazedFallowPastureEquivalentHectares(world, cellId));
  if (bootstrapLaborDays === undefined || (reserved !== undefined && reserved > 0)) return Math.min(ceiling, needHa);
  // A first plan without established pasture cannot claim more land than the residual labor can herd.
  const daysPerHa = targets.reduce(
    (sum, [name, heads]) =>
      sum + (heads / grossHa / HUSBANDRY_SPECIES_PROFILES[name].baselineHeadsPerHerder) * HERDER_DAYS_PER_YEAR,
    0
  );
  return Math.min(ceiling, needHa, daysPerHa > 0 ? Math.max(0, bootstrapLaborDays) / daysPerHa : needHa);
}

export interface GrazingLandAllocation {
  readonly goodName: string;
  readonly density: number;
  readonly areaHa: number;
  readonly capacityHeads: number;
}

/**
 * Splits one grazing budget (pasture plus grazed fallow) by each species' feed need at its target.
 * Capacity never exceeds the target: spare grass is not a reason to keep more animals.
 */
// Each cell's allocation while the scope is open (withGrazingAllocationCache). It reads the cell's people, fields,
// feed and pasture, not its herds, and the month's rural collection, lords' purchases and hay harvest asked for
// the same cells many times over (advance-time-speed-20261212.md §10).
let allocationScopeDepth = 0;
let scopedAllocations: Map<string, GrazingLandAllocation[]> | null = null;

/** Runs `fn` with each cell's grazing allocation reckoned once; no cell's people, fields or feed may change inside. */
export function withGrazingAllocationCache<T>(fn: () => T): T {
  if (allocationScopeDepth++ === 0) scopedAllocations = new Map();
  try {
    return fn();
  } finally {
    if (--allocationScopeDepth === 0) scopedAllocations = null;
  }
}

/** The returned rows are shared inside a cache scope: callers must not change them. */
export function calculateGrazingLandAllocation(
  world: Readonly<WorldContext>,
  cellId: number,
  areaHa = calculateDesiredPastureAreaHectares(world, cellId) + getGrazedFallowPastureEquivalentHectares(world, cellId)
): GrazingLandAllocation[] {
  if (!(areaHa > 0) || !Number.isFinite(areaHa)) return [];
  if (!scopedAllocations) return allocateGrazingLand(world, cellId, areaHa);
  const key = `${cellId}:${areaHa}`;
  let rows = scopedAllocations.get(key);
  if (!rows) {
    rows = allocateGrazingLand(world, cellId, areaHa);
    scopedAllocations.set(key, rows);
  }
  return rows;
}

function allocateGrazingLand(world: Readonly<WorldContext>, cellId: number, areaHa: number): GrazingLandAllocation[] {
  const candidates = Object.entries(getLivestockHerdTargets(world, cellId)).flatMap(([name, heads]) => {
    const haPerHead = getPastureHectaresPerHead(world, cellId, name);
    return haPerHead > 0 ? [{ name, heads, haPerHead, needHa: heads * haPerHead }] : [];
  });
  const totalNeed = candidates.reduce((sum, row) => sum + row.needHa, 0);
  if (!(totalNeed > 0)) return [];
  const share = Math.min(1, areaHa / totalNeed);
  return candidates.map(row => ({
    goodName: row.name,
    density: 1 / row.haPerHead,
    areaHa: row.needHa * share,
    capacityHeads: row.heads * share
  }));
}

/** Existing herds use one herder/dog budget; land targets are only a pre-seeding fallback. */
export function calculateHusbandryDemand(world: Readonly<WorldContext>, cellId: number): HusbandryDemand {
  const cells = world.pack.cells;
  const population = Math.max(0, cells.pop[cellId] ?? 0);
  const plannedHeads = new Map(
    (population > 0 ? calculateGrazingLandAllocation(world, cellId) : []).map(row => [row.goodName, row.capacityHeads])
  );
  const goodsByName = new Map(getGoods().map(good => [good.name, good]));
  const stock = getOrCreateFaunaStockTable();
  const perGoodDemand: { careHeads: number; profile: HusbandrySpeciesProfile }[] = [];
  let totalCareHeads = 0;
  let workersNoDogs = 0;
  let weightedValue = 0;
  let milkingDays = 0;
  let annualFeedNeedKg = 0;
  // Hay is cut for the herd that winters, as the cut target is (docs/plan/hay-plan-herd.md).
  const winteredHay = getMarketSettings().hayPlanHerd !== "current";
  let hayFeedNeedKg = 0;

  const stateId = world.pack.cells.state?.[cellId] ?? 0;
  const marketId = getMarketCellColumn()[cellId];
  const feedBySpecies = getAnnualFeedDmKgPerHead(stateId, marketId);
  // The loop reads the herds but changes nothing, so the cell's capacities are reckoned once, when first needed.
  let grazedCapacity: ReturnType<typeof getGrazedCarryingCapacityReader> | undefined;
  const grazedCapacityOf = (good: Good) => {
    grazedCapacity ??= getGrazedCarryingCapacityReader(cellId);
    return grazedCapacity(good);
  };

  // Habitat and land constrain new targets, not the care owed to animals already present.
  for (const [name, profile] of Object.entries(HUSBANDRY_SPECIES_PROFILES)) {
    const herd = stock?.[`${cellId}:${name}`];
    const existingHeads = herd ? Math.max(0, herd.young) + Math.max(0, herd.breeding) + Math.max(0, herd.old) : 0;
    // An observed herd (including an empty cohort) needs care for its actual animals.
    // Ecological capacity is not a second herd or a standing job vacancy. Until the first
    // stock is seeded, retain the land plan so initial occupation allocation can run.
    const careHeads = herd ? existingHeads : (plannedHeads.get(name) ?? 0);
    if (!(careHeads > 0)) continue;
    totalCareHeads += careHeads;
    annualFeedNeedKg += careHeads * (feedBySpecies[name] ?? 0);
    const good = goodsByName.get(name);
    const winteredHeads =
      winteredHay && herd && good && isGoodEnabled(good) ? Math.max(careHeads, grazedCapacityOf(good)) : careHeads;
    hayFeedNeedKg += winteredHeads * (feedBySpecies[name] ?? 0);
    workersNoDogs += careHeads / profile.baselineHeadsPerHerder;
    milkingDays += getAnnualMilkingDays(name, herd?.breeding ?? 0);
    weightedValue += careHeads * (goodsByName.get(name)?.value ?? 0);
    perGoodDemand.push({ careHeads, profile });
  }

  if (!perGoodDemand.length) return { requiredWorkers: 0, value: 0 };

  const dogsNeededForFullCoverage = workersNoDogs * DOGS_PER_HERDER_FOR_FULL_COVERAGE;
  const dogCoverageFraction =
    dogsNeededForFullCoverage > 0 ? Math.min(1, getDogsHeadcount(cellId) / dogsNeededForFullCoverage) : 0;

  let requiredWorkers = 0;
  const weightedMonthlyLabor = Array.from({ length: 12 }, () => 0);
  for (const { careHeads, profile } of perGoodDemand) {
    const effectiveHeadsPerHerder =
      profile.baselineHeadsPerHerder * (1 + (profile.dogMultiplier - 1) * dogCoverageFraction);
    const speciesWorkers = (careHeads / effectiveHeadsPerHerder) * (HERDER_DAYS_PER_YEAR / WORKABLE_DAYS_PER_ADULT);
    requiredWorkers += speciesWorkers;
    const weights = getHusbandryMonthlyLaborWeights(profile);
    for (let month = 0; month < 12; month++) weightedMonthlyLabor[month] += speciesWorkers * weights[month];
  }

  const arableWinterFodderKg = getArableWinterFodderKg(world, cellId);
  const hayPlan = getLivestockHayPlan(
    world,
    cellId,
    hayFeedNeedKg,
    calculateDesiredPastureAreaHectares(world, cellId) + getGrazedFallowPastureEquivalentHectares(world, cellId),
    arableWinterFodderKg
  );
  const hayWorkers =
    ((hayPlan.rawHarvestKg / 1000) * getEffectiveHayWorkDaysPerTonneDm(stateId, marketId)) / WORKABLE_DAYS_PER_ADULT;
  for (let month = 0; month < 12; month++) weightedMonthlyLabor[month] += hayWorkers * hayPlan.harvestWeights[month];
  const careWorkers = requiredWorkers;
  requiredWorkers += hayWorkers;
  const milkingWorkers = milkingDays / WORKABLE_DAYS_PER_ADULT;
  requiredWorkers += milkingWorkers;
  for (let month = 0; month < 12; month++)
    weightedMonthlyLabor[month] += milkingWorkers * MILKING_MONTHLY_WEIGHTS[month];
  const slaughterPlan =
    world.options.winterLivestockSlaughter === "experimental-temperate" &&
    world.options.ruralEcosystemDetail !== "simplified"
      ? getWinterSlaughterWorkPlan(
          Object.fromEntries(
            Object.keys(EXPERIMENTAL_CARCASS_PROFILES).flatMap(species => {
              const herd = stock?.[`${cellId}:${species}`];
              return herd ? [[species, herd]] : [];
            })
          ),
          Array.from(readAgriculturalClimate(world, cellId).monthlyMeanTemperatureC),
          population * (world.populationRate ?? 1000),
          stateId,
          marketId
        )
      : { annualDays: 0, monthlyWeights: Array(12).fill(0) };
  const slaughterWorkers = slaughterPlan.annualDays / WORKABLE_DAYS_PER_ADULT;
  requiredWorkers += slaughterWorkers;
  for (let month = 0; month < 12; month++)
    weightedMonthlyLabor[month] += slaughterWorkers * slaughterPlan.monthlyWeights[month];
  const residuePlan = getCropResidueWorkPlan(world, cellId, annualFeedNeedKg);
  const residueWorkers = residuePlan.annualDays / WORKABLE_DAYS_PER_ADULT;
  requiredWorkers += residueWorkers;
  for (let month = 0; month < 12; month++)
    weightedMonthlyLabor[month] += residueWorkers * residuePlan.monthlyWeights[month];
  return {
    residueWorkers,
    residueMonthlyLaborWeights: residuePlan.monthlyWeights,
    requiredWorkers,
    slaughterWorkers,
    slaughterMonthlyLaborWeights: slaughterPlan.monthlyWeights,
    hayWorkers,
    hayMonthlyLaborWeights: hayPlan.harvestWeights,
    careWorkers,
    milkingWorkers,
    milkingMonthlyLaborWeights: MILKING_MONTHLY_WEIGHTS,
    value: weightedValue / totalCareHeads,
    monthlyLaborWeights: normalizeMonthlyWeights(weightedMonthlyLabor)
  };
}

function getHusbandryMonthlyLaborWeights(profile: HusbandrySpeciesProfile): MonthlyWeights {
  const weights = Array.from({ length: 12 }, (_, month) => {
    return profile.routineCareMonthlyWeights[month] * (1 - profile.seasonalEventLaborShare);
  });
  const eventShare = profile.seasonalEventMonths.length
    ? profile.seasonalEventLaborShare / profile.seasonalEventMonths.length
    : 0;
  for (const month of profile.seasonalEventMonths) weights[month % 12] += eventShare;
  return normalizeMonthlyWeights(weights);
}

function normalizeMonthlyWeights(weights: readonly number[]): MonthlyWeights {
  const total = weights.reduce((sum, value) => sum + value, 0);
  if (!(total > 0)) return ROUTINE_CARE_MONTHLY_WEIGHTS;
  return weights.map(value => value / total) as unknown as MonthlyWeights;
}

/** Annual-equivalent labor coverage for land/stock planning; production reads current care instead. */
export function getHusbandryWorkerFactor(cellId: number): number {
  const required = getHusbandryRequiredWorkers()[cellId] ?? 0;
  if (required <= 0) return 0;
  const assigned = getHusbandryWorkers()[cellId] ?? 0;
  return Math.min(1, assigned / required);
}

/** Actual care coverage this period; seasonal processing workers do not license unfunded care. */
export function getHusbandryCareFactor(cellId: number): number {
  const world = getWorldContext();
  const calendar = getHusbandryMonthlyWorkDays();
  if (!calendar.length || calendar.length !== world.pack.cells.i.length * 12) return getHusbandryWorkerFactor(cellId);
  const labor = getHusbandryLaborBudget(cellId, livestockFeedMonth() - 1, calculateHusbandryDemand(world, cellId));
  return labor.careRequiredDays > 0 ? Math.min(1, labor.careDays / labor.careRequiredDays) : 0;
}

/**
 * Share of the herd's milking that was done this period. Milking takes the hands the herding and the hay leave
 * (docs/analytics/rural-slack-20270101.md §13), so a month short of hands loses milk, not the winter's feed.
 */
export function getMilkingFactor(cellId: number): number {
  const calendar = getMilkingMonthlyWorkDays();
  const month = livestockFeedMonth() - 1;
  // Without the column (a world saved before it was kept) the milking counts as done.
  if (!calendar.length || calendar.length !== getHusbandryMonthlyWorkDays().length) return 1;
  const stock = getOrCreateFaunaStockTable();
  const annualDays = Object.keys(MILKING_DAYS_PER_LACTATING_FEMALE).reduce(
    (sum, name) => sum + getAnnualMilkingDays(name, stock?.[`${cellId}:${name}`]?.breeding ?? 0),
    0
  );
  const requiredDays = annualDays * MILKING_MONTHLY_WEIGHTS[month];
  return requiredDays > 0 ? Math.min(1, calendar[cellId * 12 + month] / requiredDays) : 1;
}

function getAnnualMilkingDays(name: string, breeding: number): number {
  return Math.max(0, breeding) * LACTATING_SHARE_OF_BREEDING_COHORT * (MILKING_DAYS_PER_LACTATING_FEMALE[name] ?? 0);
}

/**
 * One grazing footprint for the whole cell, also subtracted once from wild habitat.
 * Resolved ledgers supply their maintained pasture; legacy suitability is labor-gated here.
 */
export function getPastureAreaUsedHectares(cellId: number): number {
  const world = getWorldContext();
  const desiredArea = calculateDesiredPastureAreaHectares(world, cellId);
  if (desiredArea <= 0) return 0;
  if (world.pack.landUse?.cells[cellId]?.diagnostics.includes("resolved-livestock-land")) return desiredArea;
  return desiredArea * getHusbandryWorkerFactor(cellId);
}

/** Forage area for feed: maintained pasture plus grazed fallow, which is not extra physical land. */
export function getForageAreaHectares(cellId: number): number {
  return getPastureAreaUsedHectares(cellId) + getGrazedFallowPastureEquivalentHectares(getWorldContext(), cellId);
}

/** Per-species share of the one grazing budget, capped at the herd target, in real animals. */
export function getGrazedCarryingCapacity(
  cellId: number,
  good: Pick<Good, "name" | "biomeOutput" | "biomeOutputByTag">
): number {
  return getGrazedCarryingCapacityReader(cellId)(good);
}

/**
 * getGrazedCarryingCapacity for every species of one cell: the land, winter and fed shares are the cell's, so a
 * loop over species reckons them once. The reader is only good while the cell's herds, land and feed are unchanged.
 */
export function getGrazedCarryingCapacityReader(
  cellId: number
): (good: Pick<Good, "name" | "biomeOutput" | "biomeOutputByTag">) => number {
  const world = getWorldContext();
  const area = getForageAreaHectares(cellId);
  const targets = calculateGrazingLandAllocation(world, cellId, area);
  const headsOf = (good: Pick<Good, "name">) => targets.find(row => row.goodName === good.name)?.capacityHeads ?? 0;
  const stateId = world.pack.cells.state?.[cellId] ?? 0;
  const marketId = getMarketCellColumn()[cellId];
  const feedBySpecies = getAnnualFeedDmKgPerHead(stateId, marketId);
  const annualNeedKg = targets.reduce((sum, row) => sum + row.capacityHeads * (feedBySpecies[row.goodName] ?? 0), 0);
  const growth = getPastureGrowth(world, cellId);
  const arableWinterFodderKg = getArableWinterFodderKg(world, cellId);
  // Winter, not the annual total, limits the herd a cell can keep (E1 §7.45).
  const winterShare = calculateWinterFeedShare(
    annualNeedKg,
    area * growth.annualKgPerHa,
    growth.weights,
    arableWinterFodderKg
  );
  const landShare = Math.min(getAnnualLivestockFeedFactor(cellId, area, targets, arableWinterFodderKg), winterShare);
  // Where last year's herd went hungry, keepers winter as many as they actually fed, or the land's
  // share scaled by the fed share if larger: a small shortfall must not drop a growing herd's
  // capacity to its current size (E1 §7.61).
  const fedShare = getRecentlyFedHerdShare(cellId);
  if (fedShare === null) return good => headsOf(good) * landShare;
  const stock = getOrCreateFaunaStockTable();
  const herdHeads = targets.reduce((sum, row) => {
    const herd = stock?.[`${cellId}:${row.goodName}`];
    return sum + (herd ? Math.max(0, herd.young) + Math.max(0, herd.breeding) + Math.max(0, herd.old) : 0);
  }, 0);
  const plannedHeads = targets.reduce((sum, row) => sum + row.capacityHeads * landShare, 0);
  const fedLimit = plannedHeads > 0 ? Math.max(fedShare, Math.min(1, (herdHeads * fedShare) / plannedHeads)) : 1;
  return good => headsOf(good) * landShare * fedLimit;
}
