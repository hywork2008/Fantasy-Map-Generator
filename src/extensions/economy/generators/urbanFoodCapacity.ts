import {
  getCropLaborCoverage,
  getCultivableArea,
  getCultivatedArea,
  getMarketCellColumn,
  getMarkets,
  getRuralFoodCapacity,
  getWorldContext
} from "@/extensions/economy/economyContext";
import type { Burg } from "@/extensions/hostTypes";
import { minmax, rn } from "@/extensions/hostUtils";
import { getGrainRation, getTownRationRatio } from "@/generators/grainRation";
import { getRuralGrainDietShare } from "./ruralDiet";

/**
 * Live `capacity` may shrink to this share of generation-time `seedCapacity` in a
 * food-poor hinterland, so one drought year cannot erase a city's site advantage.
 */
export const URBAN_CAPACITY_MIN_SEED_SHARE = 0.5;
/** Live `capacity` may grow to this multiple of `seedCapacity` when hinterland + imports allow. */
export const URBAN_CAPACITY_MAX_GROWTH_MULTIPLIER = 3;
const LAND_HEIGHT = 20;

/**
 * Rural-equivalent food surplus of one market's hinterland, converted to urban population
 * points. `ruralFoodCapacity` is already in rural points (country eaters at a grain diet share
 * of 1); urban points are smaller by `urbanization` because one burg point represents more
 * people, and a town person takes `townRationRatio` of a country person's grain.
 */
export function hinterlandSurplusUrbanPoints(
  marketId: number,
  cells: {
    readonly i: ArrayLike<number>;
    readonly h?: ArrayLike<number>;
    readonly pop?: ArrayLike<number>;
    readonly subsistenceNonAgriculturalCapacity?: ArrayLike<number>;
  },
  marketCellColumn: ArrayLike<number>,
  ruralFoodCapacity: ArrayLike<number>,
  urbanization: number,
  dietFieldCapacity: ArrayLike<number> = ruralFoodCapacity,
  townRationRatio = 1
): number {
  let foodPoints = 0;
  let ruralPop = 0;
  const cellCount = cells.i.length;
  for (let index = 0; index < cellCount; index++) {
    const cellId = cells.i[index] as number;
    if (marketCellColumn[cellId] !== marketId) continue;
    if ((cells.h?.[cellId] ?? 0) < LAND_HEIGHT) continue;
    foodPoints += Math.max(0, ruralFoodCapacity[cellId] ?? 0);
    // Fishing and herding households eat only part of their food as grain
    // (docs/plan/rural-food-labor-audit.md, problem A).
    ruralPop += Math.max(0, cells.pop?.[cellId] ?? 0) * getRuralGrainDietShare(cells, cellId, dietFieldCapacity);
  }
  const surplusRuralPoints = Math.max(0, foodPoints - ruralPop);
  return surplusRuralPoints / Math.max(1e-6, urbanization) / Math.max(1e-6, townRationRatio);
}

/**
 * Food the hinterland actually grows, in rural points: the land's capacity on the fields kept under
 * the plough and worked by its people (cropLaborCoverage), not every cultivable hectare
 * (docs/plan/farm-labour-calibration.md §9). Columns missing on older saves read as fully used.
 */
function getWorkedFoodCapacity(ruralFoodCapacity: ArrayLike<number>): ArrayLike<number> {
  const cultivable = getCultivableArea();
  const cultivated = getCultivatedArea();
  const coverage = getCropLaborCoverage();
  const count = ruralFoodCapacity.length;
  const hasLand = cultivable.length === count && cultivated.length === count;
  const hasCoverage = coverage.length === count;
  if (!hasLand && !hasCoverage) return ruralFoodCapacity;
  const worked = new Float32Array(count);
  for (let cellId = 0; cellId < count; cellId++) {
    const land = hasLand && cultivable[cellId] > 0 ? minmax(cultivated[cellId] / cultivable[cellId], 0, 1) : 1;
    worked[cellId] =
      Math.max(0, ruralFoodCapacity[cellId] ?? 0) * land * (hasCoverage ? minmax(coverage[cellId], 0, 1) : 1);
  }
  return worked;
}

/**
 * Annual urban carrying-capacity reconcile. Rural subsistenceCapacity is already
 * rewritten from the same `ruralFoodCapacity` column; this is the missing urban
 * counterpart (docs/plan/economy-coupling-audit.md L4).
 *
 * Food term is hinterland surplus plus last quarter's `importCapacityBonus` so a
 * grain-importing megacity does not collapse to `seedCapacity * MIN_SHARE` just
 * because its hinterland has no leftover. `applyImportCapacity` still adds this
 * quarter's bonus on top of `capacity`; the housing band [0.5, 1.3] clips that
 * overlay so stable imports cannot run away.
 *
 * Old saves with no `seedCapacity` record the current `capacity` as the seed and
 * skip the rewrite for this year, so load-day behaviour matches the pre-L4 map.
 *
 * @returns true when any burg's `capacity` changed.
 */
export function reconcileUrbanCapacityFromFood(): boolean {
  const world = getWorldContext();
  const { pack } = world;
  const cells = pack?.cells;
  const burgs = pack?.burgs;
  if (!cells?.i || !burgs) return false;

  const ruralFoodCapacity = getRuralFoodCapacity();
  if (ruralFoodCapacity.length !== cells.i.length) return false;

  const marketCellColumn = getMarketCellColumn();
  const urbanization = Math.max(1e-6, world.urbanization ?? 1);
  const workedFoodCapacity = getWorkedFoodCapacity(ruralFoodCapacity);
  const townRationRatio = getTownRationRatio(getGrainRation());
  let changed = false;

  for (const market of getMarkets()) {
    const marketBurgs = burgs.filter(burg => burg.i && !burg.removed && burg.market === market.i && burg.demographics);
    if (!marketBurgs.length) continue;

    const ready: Burg[] = [];
    for (const burg of marketBurgs) {
      const demographics = burg.demographics;
      if (!demographics) continue;
      if (typeof demographics.seedCapacity !== "number" || !(demographics.seedCapacity > 0)) {
        demographics.seedCapacity = demographics.capacity;
        continue;
      }
      ready.push(burg);
    }
    if (!ready.length) continue;

    const hinterland = hinterlandSurplusUrbanPoints(
      market.i,
      cells,
      marketCellColumn,
      workedFoodCapacity,
      urbanization,
      ruralFoodCapacity,
      townRationRatio
    );
    const importPoints = Math.max(0, market.foodLedger?.importCapacityBonus ?? 0);
    const foodPoints = hinterland + importPoints;
    const totalSeed = ready.reduce((sum, burg) => sum + (burg.demographics?.seedCapacity ?? 0), 0);
    if (totalSeed <= 0) continue;

    for (const burg of ready) {
      const demographics = burg.demographics;
      if (!demographics) continue;
      const seed = demographics.seedCapacity ?? demographics.capacity;
      const target = foodPoints * (seed / totalSeed);
      const next = rn(
        minmax(target, seed * URBAN_CAPACITY_MIN_SEED_SHARE, seed * URBAN_CAPACITY_MAX_GROWTH_MULTIPLIER),
        3
      );
      if (next !== demographics.capacity) {
        demographics.capacity = next;
        changed = true;
      }
    }
  }

  return changed;
}
