/**
 * Technology gates on Goods, shared by production (isGoodManufacturableInState) and the technology
 * tree's unlock list (docs/plan/technology-tree-and-erroneous-knowledge.md §4).
 */

import type { TechnologyStage } from "../../../generators/technologyTypes";
import type { TechnologyGate, TechnologyUnlock } from "../../../generators/technologyUnlocks";
import type { Good } from "./goodsGeneratorTypes";

/**
 * Stage a State needs in a Good's requiredTechnology to manufacture it. (The Good first enters the
 * world catalogue when any State reaches "demonstrated" — isGoodEnabled in goods-generator.ts.)
 */
export const GOOD_MANUFACTURE_TECHNOLOGY_MINIMUM: TechnologyStage = "adopted";

/** State-scoped gates for Goods that carry no requiredTechnology of their own. */
export const STATE_TECHNOLOGY_GATED_GOODS: Readonly<Record<string, TechnologyGate>> = {
  Liquor: { id: "distillation", minimum: "known" }
};

/** One unlock row per technology-gated Good, at the stage a State can make it. */
export function listGoodTechnologyUnlocks(
  goods: readonly Pick<Good, "name" | "requiredTechnology">[]
): TechnologyUnlock[] {
  const unlocks: TechnologyUnlock[] = [];
  for (const good of goods) {
    const gates: TechnologyGate[] = [];
    if (good.requiredTechnology) {
      gates.push({ id: good.requiredTechnology, minimum: GOOD_MANUFACTURE_TECHNOLOGY_MINIMUM });
    }
    const stateGate = STATE_TECHNOLOGY_GATED_GOODS[good.name];
    if (stateGate) gates.push(stateGate);
    for (const gate of gates) {
      // Good icons are sprite ids (e.g. "good-clay"), not text, so the list shows names only.
      unlocks.push({ technologyId: gate.id, minimum: gate.minimum, kind: "good", label: good.name });
    }
  }
  return unlocks;
}
