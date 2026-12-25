import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import type { BuildOrder } from "./buildOrder";
import { buildOrder } from "./buildOrder";
import { recordFabric } from "./fabricRecord";
import type { HouseBuilder } from "./houseBuilder";
import { createHouseBuilder } from "./houseBuilder";
import type { HouseRules } from "./houseRules";
import { townCells } from "./houseRules";
import type { VectorPerimeterPlan } from "./types";

/** A region whose rows left its budget unspent builds the rows its plan left open, nearest the town first: the land
 * beyond the wall was laid out for its whole budget (docs/analytics/ce-meshless-fmg-20261205.md, L). It comes right
 * after the budget's own lots, before the town's; the lots it leaves wait for the second pass in their order. */
function spendBudget({ held, adopt }: HouseBuilder, growth: HouseRules["growth"]): void {
  if (!growth || !Object.values(growth.budget).some(n => n > 0)) return;
  const waiting = held.splice(0),
    index = new Map(waiting.map((h, i) => [h, i]));
  for (const { house } of waiting
    .map(house => ({ house, reach: growth.reach(house.polygon) }))
    .sort((a, b) => a.reach - b.reach))
    adopt(house, 0, true);
  held.sort((a, b) => index.get(a)! - index.get(b)!);
}

/** Adopts houses in the build order until the dwellings are met. */
function buildHouses(
  plan: VectorPerimeterPlan,
  { rank, lots, beyond, budgeted }: BuildOrder,
  builder: HouseBuilder,
  { required, keepDraw = -Infinity, alwaysBuilt, growth }: HouseRules
): void {
  const { built, held, adopt, raise } = builder,
    shanty = plan.houses.some(h => alwaysBuilt(h.cellId));
  for (let pass = 0; pass < 2; pass++) {
    // A town that cannot house its people raises its houses before it builds beyond itself (P9e-3).
    if (pass && built.dwellings < required) raise(required - built.dwellings);
    if (pass && built.dwellings >= required) break;
    let spent = !!pass;
    for (const house of pass ? held.splice(0) : lots) {
      if (!spent && beyond(house) >= 0) {
        spent = true;
        spendBudget(builder, growth);
      }
      if (
        built.dwellings >= required &&
        rank.get(house)! > keepDraw &&
        !alwaysBuilt(house.cellId) &&
        !(budgeted(house) && !pass)
      ) {
        if (!shanty) break;
        continue;
      }
      adopt(house, pass);
    }
    if (!spent) spendBudget(builder, growth);
  }
  while (built.dwellings < required && raise(required - built.dwellings) > 0);
  for (const house of plan.houses)
    if (house.outbuilding && house.farmstead && builder.hasFarmhouse(house.farmstead)) adopt(house, 1);
}

/** Adopt houses in CE occupancy-draw order until the dwellings are met, and save every planned district and
 * street block as fabric records. Houses are site, footprint and reservation at once. */
export function placeVectorPerimeterHouses(
  doc: VectorCityDocument,
  plan: VectorPerimeterPlan,
  rules: HouseRules
): { dwellings: number; houses: number } {
  const cells = townCells(plan, rules.inside),
    order = buildOrder(doc, plan, cells, rules),
    builder = createHouseBuilder(doc, plan, cells, order, rules);
  buildHouses(plan, order, builder, rules);
  recordFabric(doc, plan, cells, builder.adopted, rules);
  return { ...builder.built };
}
