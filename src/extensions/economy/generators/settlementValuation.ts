import { getConstructionOperations, getGoods, getWorldContext } from "@/extensions/economy/economyContext";
import { rn } from "@/extensions/hostUtils";
import { getHousingRecipeForBurg, normalizeConstructionOperation } from "./constructionEmployment";
import { evaluateFort } from "./fortValuation";
import type { HousingRecipe } from "./housingRecipes";

/**
 * Burg / state settlement valuation from housing stock (docs/plan/urban-housing-system.md PR-V / K9), and of forts
 * from the materials and labour of their walls (docs/plan/castle-valuation-from-materials.md §7.2, stage V3).
 * Pure read of economy slice + pack; no war AI.
 */

/** Material units per dwelling at recipe weight 1.0 (valuation calibration only). */
export const WOOD_PER_DWELLING = 2.0;
/**
 * Stone (t) and Brick (465 kg wains) a dwelling's value counts. Raised from 1.6 each when Stone (1 → 0.08) and Brick
 * (2 → 0.07) went to their c.1300 prices, so a dwelling keeps its value until stage V3 counts its walls
 * (docs/plan/bulk-building-materials-1300.md §4.6, Decision 6A).
 */
export const STONE_PER_DWELLING = 20;
export const BRICK_PER_DWELLING = 46;

const WALLS_PREMIUM = 0.15;
const CITADEL_PREMIUM = 0.25;

export interface BurgSettlementValue {
  burgId: number;
  /** Replacement cost of built dwellings at current culture recipe. */
  housingValue: number;
  /** A fort's replacement cost, materials and labour; 0 for a town, whose walls are the premium (Decision 4A). */
  infrastructureValue: number;
  /** housingValue × (1 + fortificationPremium) + infrastructureValue. */
  total: number;
  /** walls 0.15 + citadel 0.25 applied to housingValue. */
  fortificationPremium: number;
  unitCost: number;
  dwellingStock: number;
}

function goodValueByName(name: string): number {
  const good = getGoods().find(entry => entry.name.toLowerCase() === name.toLowerCase());
  return good?.value ?? 0;
}

/**
 * Replacement cost of one dwelling at the given material mix (current recipe, not historical).
 * Expected order-of-magnitude ~5–20 for Generic with default good values.
 */
export function unitCost(recipe: HousingRecipe): number {
  const wood = goodValueByName("Wood") * recipe.wood * WOOD_PER_DWELLING;
  const stone = goodValueByName("Stone") * recipe.stone * STONE_PER_DWELLING;
  const brick = goodValueByName("Brick") * recipe.brick * BRICK_PER_DWELLING;
  return wood + stone + brick;
}

const DEFAULT_FORTIFICATION_QUALITY = 50;

function qualityFactor(burg: { fortificationQuality?: number }): number {
  const quality = burg.fortificationQuality;
  const resolved =
    typeof quality === "number" && Number.isFinite(quality)
      ? Math.max(0, Math.min(100, quality))
      : DEFAULT_FORTIFICATION_QUALITY;
  // Quality 50 keeps the historical 0.15/0.25 premiums; 0 → half, 100 → 1.5×.
  return 0.5 + resolved / 100;
}

export function fortificationPremium(burg: {
  walls?: number | boolean;
  citadel?: number | boolean;
  fortificationQuality?: number;
}): number {
  return ((burg.walls ? WALLS_PREMIUM : 0) + (burg.citadel ? CITADEL_PREMIUM : 0)) * qualityFactor(burg);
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
      fortificationPremium: 0,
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
  const premium = fortificationPremium(burg);
  const total = housingValue * (1 + premium);

  return {
    burgId,
    housingValue: rn(housingValue, 2),
    infrastructureValue: 0,
    total: rn(total, 2),
    fortificationPremium: premium,
    unitCost: rn(cost, 4),
    dwellingStock: rn(normalized.dwellingStock, 4)
  };
}

/**
 * Sum of `getBurgSettlementValue(...).total` for all burgs owned by the state.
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
