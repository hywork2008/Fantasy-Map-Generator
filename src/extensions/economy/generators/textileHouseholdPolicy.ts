/** Explicit household targets and handcraft labor assumptions; see the wool-products plan. */

import { NEEDS_HOUSEHOLD_PEOPLE, PER_PERSON_NEEDS } from "@/data/perPersonNeeds";
import type { WorldContext } from "@/extensions/hostCore";
import { getMarketSettings } from "@/simulation/marketSettings";
import { GOOD_MEASURES } from "./goodMeasureCatalog";
import type { Good } from "./goodsGeneratorTypes";
import { getRuralTextileChains } from "./ruralTextileChains";
import { HOUSEHOLD_GARMENT_NAMES } from "./textileRecipeContracts";

export const PEOPLE_PER_TEXTILE_MARKET_LOT = 1_000;
export const BEDDING_HOUSEHOLD_SIZE = NEEDS_HOUSEHOLD_PEOPLE;
export const BLANKETS_PER_LOT = 100;
export const BLANKET_REPLACEMENT_YEARS = PER_PERSON_NEEDS.blankets.lifetimeYears;
export const MONTHLY_HOUSEHOLD_TEXTILE_CASH_SHARE = 0.05;

export function getClothingClimateMultiplier(temperatureC: number): number {
  if (temperatureC < 0) return 1.4;
  if (temperatureC < 5) return 1.2;
  if (temperatureC >= 15) return 0.9;
  return 1;
}

const DEFAULT_WOOL_WARDROBE_KG = 4;
const DEFAULT_LINEN_WARDROBE_KG = 2.16;

function wardrobeKg(name: string, fallback: number): number {
  const kg = GOOD_MEASURES[name]?.kg;
  return kg && kg > 0 ? kg / PEOPLE_PER_TEXTILE_MARKET_LOT : fallback;
}

/**
 * Wardrobes a person wears out in a year, before the climate: the wool part counted in wool wardrobes
 * and the linen part in the lighter linen ones (docs/plan/wardrobe-fibre-mix.md §3.2).
 */
export function getWardrobesPerPersonYear(): { wool: number; linen: number; total: number } {
  const { clothingWoolKgPerPersonYear: woolKg, clothingLinenKgPerPersonYear: linenKg } = getMarketSettings();
  const wool = Math.max(0, woolKg) / wardrobeKg("Wool Garments", DEFAULT_WOOL_WARDROBE_KG);
  const linen = Math.max(0, linenKg) / wardrobeKg("Linen Garments", DEFAULT_LINEN_WARDROBE_KG);
  return { wool, linen, total: wool + linen };
}

/** The share of the wardrobes that is linen; garden and market linen first meet only this part. */
export function getLinenWardrobeShare(): number {
  const { linen, total } = getWardrobesPerPersonYear();
  return total > 0 ? linen / total : 0;
}

/**
 * The part of the wool wardrobes the poorer households wear undyed (docs/plan/dyes-lead-pewter-1300.md §2.3).
 * Undyed garments first meet only this part, dyed ones only the rest; each then stands in for the other.
 */
export function getUndyedWoolWardrobeShare(): number {
  return Math.max(0, Math.min(1, getMarketSettings().undyedWoolWardrobeShare ?? 0));
}

export function getBlanketsPerHousehold(temperatureC: number): number {
  return PER_PERSON_NEEDS.blankets.amount + (temperatureC < 5 ? 1 : 0) + (temperatureC < 0 ? 1 : 0);
}

/** Labour per wardrobe and per blanket lot by the home routes the goods allow; the same for every cell. */
export type RuralTextileLaborRates = { readonly garmentLabor: number; readonly blanketLabor: number };

export function getRuralTextileLaborRates(goods: readonly Good[]): RuralTextileLaborRates {
  const chains = getRuralTextileChains(goods);
  const garments = chains.filter(chain => HOUSEHOLD_GARMENT_NAMES.has(chain.product.name));
  const linenLabor = Math.max(
    0,
    ...garments.filter(chain => chain.product.name === "Linen Garments").map(chain => chain.laborPerProduct)
  );
  const woolLabor = Math.max(
    0,
    ...garments.filter(chain => chain.product.name !== "Linen Garments").map(chain => chain.laborPerProduct)
  );
  // Each part of the wardrobe takes its own fibre's work; with one fibre missing, the other makes it all.
  const linenShare = getLinenWardrobeShare();
  const garmentLabor =
    woolLabor > 0 && linenLabor > 0
      ? woolLabor * (1 - linenShare) + linenLabor * linenShare
      : Math.max(woolLabor, linenLabor);
  const blanketLabor = Math.max(
    0,
    ...chains.filter(chain => chain.product.name === "Wool Blankets").map(chain => chain.laborPerProduct)
  );
  return { garmentLabor, blanketLabor };
}

/**
 * Real full-time adult equivalents to meet a cell's own steady replacement targets. A pass over many cells
 * passes `rates` from getRuralTextileLaborRates once, since the routes do not depend on the cell.
 */
export function getRuralTextileRequiredWorkers(
  world: Readonly<WorldContext>,
  cellId: number,
  goods: readonly Good[],
  { garmentLabor, blanketLabor }: RuralTextileLaborRates = getRuralTextileLaborRates(goods)
): number {
  const cells = world.pack.cells;
  const people = Math.max(0, cells.pop[cellId] ?? 0) * Math.max(1, world.populationRate || 1);
  const temperature = world.grid?.cells?.temp?.[cells.g?.[cellId]] ?? 10;
  const wardrobes =
    garmentLabor > 0
      ? (((people / PEOPLE_PER_TEXTILE_MARKET_LOT) * getWardrobesPerPersonYear().total) / 12) *
        getClothingClimateMultiplier(temperature)
      : 0;
  const blankets =
    blanketLabor > 0
      ? ((people / BEDDING_HOUSEHOLD_SIZE) * getBlanketsPerHousehold(temperature)) /
        BLANKET_REPLACEMENT_YEARS /
        12 /
        BLANKETS_PER_LOT
      : 0;
  return wardrobes * garmentLabor + blankets * blanketLabor;
}

/** Bedding receives savings only after paying for home wardrobes and reserving their remaining need. */
export function getBeddingCashBudget(
  budget: number,
  wardrobeNeed: number,
  wardrobePrice: number,
  homeGarments = 0,
  homeGarmentSpending = 0
): number {
  const remaining = Math.max(0, budget - homeGarmentSpending);
  const reserve = Number.isFinite(wardrobePrice) ? Math.max(0, wardrobeNeed - homeGarments) * wardrobePrice : 0;
  return Math.max(0, remaining - reserve);
}
