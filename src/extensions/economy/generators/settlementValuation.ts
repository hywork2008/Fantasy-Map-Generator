import { estimateTownHousePhysicalBill } from "@/buildings/materials/houseEstimate";
import {
  estimateCitadelPhysicalBill,
  estimateTownWallPhysicalBill,
  townWallMaterial
} from "@/buildings/materials/townWallEstimate";
import { evaluatePhysicalBill } from "@/buildings/materials/valuation";
import { getConstructionOperations, getWorldContext } from "@/extensions/economy/economyContext";
import type { Burg } from "@/extensions/hostTypes";
import { rn } from "@/extensions/hostUtils";
import { burgRoadCityRadiusMeters } from "@/services/burgRoadProjection";
import { getHousingRecipeForBurg, normalizeConstructionOperation } from "./constructionEmployment";
import { evaluateFort, getBuildingGoodPrices, getBurgPeople, getSiteValuationOptions } from "./fortValuation";
import type { HousingRecipe } from "./housingRecipes";

/**
 * Burg / state settlement valuation from housing stock (docs/plan/urban-housing-system.md PR-V / K9), each dwelling
 * at the materials and labour of a standard house (docs/plan/town-house-valuation-1300.md); of a town's walls and
 * citadel (docs/plan/town-wall-valuation-1300.md) and of forts (docs/plan/castle-valuation-from-materials.md §7.2,
 * stage V3) from those of their walls. Farmhouses are not counted.
 * Pure read of economy slice + pack; no war AI.
 */

export interface BurgSettlementValue {
  burgId: number;
  /** Replacement cost of built dwellings at current culture recipe, materials and labour. */
  housingValue: number;
  /** Replacement cost of a fort, or of a town's walls and citadel, materials and labour. */
  infrastructureValue: number;
  /** housingValue + infrastructureValue. */
  total: number;
  unitCost: number;
  dwellingStock: number;
}

/**
 * Cost of building one dwelling again, materials and labour, at the given mix of walls (current recipe, not
 * historical): the standard town house at the goods' base values.
 */
export function unitCost(recipe: HousingRecipe): number {
  return evaluatePhysicalBill(estimateTownHousePhysicalBill(recipe), {
    profile: "urban-market",
    prices: getBuildingGoodPrices()
  }).totalValueSp;
}

/**
 * Replacement cost of a town's walls and citadel. The wall runs round the town at the radius City Editor is handed, so
 * it follows today's people (Decision 1A). `fortificationQuality` does not count (Decision 6A), nor is a waterfront
 * left out (Decision 7A).
 */
function townFortificationValue(burg: Burg): number {
  if (!burg.walls && !burg.citadel) return 0;
  const site = getSiteValuationOptions(burg);
  if (!site) return 0;
  const { pack, options } = getWorldContext();
  const period = options?.historicalPeriod;
  const people = getBurgPeople(burg);
  const radius = burgRoadCityRadiusMeters(pack, burg, people, period);
  let value = 0;
  if (burg.walls)
    value += evaluatePhysicalBill(
      estimateTownWallPhysicalBill(2 * Math.PI * radius, townWallMaterial(people)),
      site
    ).totalValueSp;
  if (burg.citadel) value += evaluatePhysicalBill(estimateCitadelPhysicalBill(radius, period), site).totalValueSp;
  return value;
}

/**
 * Settlement value for one burg.
 * A fort has no dwellings and needs no ConstructionOperation: its walls are valued. For any other burg, `null` when
 * the economy has no active one (no market, disabled, missing).
 */
export function getBurgSettlementValue(burgId: number): BurgSettlementValue | null {
  if (!burgId) return null;
  const { pack } = getWorldContext();
  const burg = pack.burgs?.[burgId];
  if (!burg?.i || burg.removed) return null;
  if (burg.group === "fort") {
    const fort = evaluateFort(burg);
    if (!fort) return null;
    const value = rn(fort.totalValueSp, 2);
    return {
      burgId,
      housingValue: 0,
      infrastructureValue: value,
      total: value,
      unitCost: 0,
      dwellingStock: 0
    };
  }

  const operation = getConstructionOperations().find(op => op.active && op.burgId === burgId);
  if (!operation) return null;

  const populationRate = Math.max(0, getWorldContext().populationRate ?? 0) || 1;
  const normalized = normalizeConstructionOperation(operation, burg, populationRate);
  const recipe = getHousingRecipeForBurg(burg, normalized.hasQuarryAccess);
  const cost = unitCost(recipe);
  const housingValue = Math.max(0, normalized.dwellingStock) * cost;
  const infrastructureValue = townFortificationValue(burg);

  return {
    burgId,
    housingValue: rn(housingValue, 2),
    infrastructureValue: rn(infrastructureValue, 2),
    total: rn(housingValue + infrastructureValue, 2),
    unitCost: rn(cost, 4),
    dwellingStock: rn(normalized.dwellingStock, 4)
  };
}

/**
 * Sum of `getBurgSettlementValue(...).total` for all burgs owned by the state: its towns and forts, not its farmhouses.
 * Returns 0 when none (including economy disabled).
 */
export function getStateSettlementValue(stateId: number): number {
  if (!stateId) return 0;
  const burgs = getWorldContext().pack.burgs ?? [];
  let sum = 0;
  for (const burg of burgs) {
    if (!burg?.i || burg.removed || burg.state !== stateId) continue;
    const value = getBurgSettlementValue(burg.i);
    if (value) sum += value.total;
  }
  return rn(sum, 2);
}
