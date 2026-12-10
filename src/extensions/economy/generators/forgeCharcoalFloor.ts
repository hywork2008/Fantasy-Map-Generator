/**
 * The calibrated goods whose typical recipe burns Charcoal, read from the goods' recipes, for the towns' Charcoal
 * floor (craftDemandCalibration.ts, docs/plan/arms-stockpile.md §9.5 option S2). The floor was Tools' sets a person
 * plus a fixed share, about eight times what the smiths burned, and blind to the horseshoes, nails and cauldrons.
 * Registered into craftDemandCalibration.ts, which the goods' modules read and so cannot read them.
 */
import { getGoods } from "@/extensions/economy/economyContext";
import {
  type ForgeCharcoalUse,
  getGoodDemandCalibration,
  recipesForIndustrialDemand,
  setForgeCharcoalProvider
} from "./craftDemandCalibration";
import type { Good } from "./goods-generator";
import { isGoodEnabled } from "./goods-generator";

let cache: { goods: readonly Good[]; uses: ForgeCharcoalUse[] } | null = null;

/** Each enabled calibrated good with Charcoal in its typical recipe, and the sacks a lot of it takes. */
export function getForgeCharcoalUses(): readonly ForgeCharcoalUse[] {
  const goods = getGoods();
  if (cache?.goods === goods) return cache.uses;
  const charcoal = goods.find(good => good.name === "Charcoal");
  const uses: ForgeCharcoalUse[] = [];
  if (charcoal) {
    const goodsById = new Map(goods.map(good => [good.i, good]));
    const recipeCost = (recipe: Record<number, number>): number =>
      Object.entries(recipe).reduce((sum, [id, amount]) => sum + amount * (goodsById.get(+id)?.value ?? 0), 0);
    for (const good of goods) {
      if (good.i === charcoal.i || !getGoodDemandCalibration(good.name) || !isGoodEnabled(good)) continue;
      const [recipe] = recipesForIndustrialDemand(good, true, recipeCost);
      const sacksPerLot = recipe?.[charcoal.i] ?? 0;
      if (sacksPerLot > 0) uses.push({ goodName: good.name, sacksPerLot });
    }
  }
  cache = { goods, uses };
  return uses;
}

setForgeCharcoalProvider(getForgeCharcoalUses);
