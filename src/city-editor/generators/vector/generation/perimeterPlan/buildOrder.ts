import { polygonCentroid } from "@/city-editor/generators/geom";
import { vectorTownExtent } from "@/city-editor/generators/vector/generation/townExtent";
import { samplePath } from "@/city-editor/generators/vector/geometry/sampling";
import { townWallPaths } from "@/city-editor/generators/vector/townWalls";
import type { VectorCityDocument, VectorPath } from "@/city-editor/types/vector/document";
import type { HouseRules, PlannedHouse, TownCells } from "./houseRules";
import type { VectorPerimeterPlan } from "./types";

/** Share of a lot's place in the build order given by its distance from the town centre rather than its draw. */
export const CENTRE_WEIGHT = 0.6;

/** The order a town's lots are built in. */
export interface BuildOrder {
  /** Each lot's place in the order, which is its recorded draw. */
  rank: ReadonlyMap<PlannedHouse, number>;
  /** Every lot but the outbuildings', first to last. */
  lots: PlannedHouse[];
  /** Below 0 for a lot of the outside budget, above 0 for one built only once the town is full. */
  beyond: (h: PlannedHouse) => number;
  /** A lot of the outside budget of a town that grows by its growth plan. */
  budgeted: (h: PlannedHouse) => boolean;
}

/**
 * CE occupancy draws spread vacant lots through every district, but a medieval town is densest at its centre:
 * the order blends the draw with the distance from the centre, so the vacancy gathers towards the wall as
 * gardens and yards rather than holes in the market quarter. Lots beyond the town come last.
 * The blended value is the lot's recorded draw: an edit compares and keeps draws, so it must not depend on which
 * lots the plan holds, only on the lot and the town's centre and size.
 */
function lotRanks(
  doc: VectorCityDocument,
  plan: VectorPerimeterPlan,
  cells: TownCells,
  wall: VectorPath | undefined,
  outskirts: HouseRules["outskirts"]
): Map<PlannedHouse, number> {
  const centre = doc.site?.center ?? [0, 0],
    reach = Math.max(
      1,
      ...(wall
        ? samplePath(wall).map(s => Math.hypot(s.point[0] - centre[0], s.point[1] - centre[1]))
        : [vectorTownExtent(doc) / 2])
    ),
    // Beyond a wall every lot lies farther out than its reach: measured from the centre the roadside would be drawn
    // in random order, its houses scattered along the whole ribbon. It is measured outward from the wall instead, so
    // a suburb fills from its gate along the road, as it grew (docs/analytics/ce-meshless-fmg-20261205.md).
    outward = Math.max(1, vectorTownExtent(doc) / 2);
  return new Map(
    plan.houses.map(h => {
      const cell = cells.get(h.cellId);
      if (outskirts && cell) return [h, outskirts.rank(h.districtId, h.polygon, cell.inside, h.draw)] as const;
      const c = polygonCentroid(h.polygon),
        d = Math.hypot(c[0] - centre[0], c[1] - centre[1]),
        spread = wall && cell && !cell.inside ? Math.min(1, Math.max(0, d - reach) / outward) : Math.min(1, d / reach);
      return [h, (1 - CENTRE_WEIGHT) * h.draw + CENTRE_WEIGHT * spread] as const;
    })
  );
}

export function buildOrder(
  doc: VectorCityDocument,
  plan: VectorPerimeterPlan,
  cells: TownCells,
  { growth, outskirts, alwaysBuilt }: HouseRules
): BuildOrder {
  const wall = townWallPaths(doc).find(p => !p.id.includes("inner")),
    // An open town with roadside strips beyond it is bounded by its own land (P9e).
    bounded = !!wall || !!doc.site?.edge,
    rank = lotRanks(doc, plan, cells, wall, outskirts),
    outside = (h: PlannedHouse) => cells.get(h.cellId)?.inside === false,
    budgeted = (h: PlannedHouse) => !!growth && !h.outbuilding && !alwaysBuilt(h.cellId) && outside(h),
    // Lots beyond the wall come after every lot inside it, so no lot inside stays empty while people live outside
    // (pre-acceptance U3).
    // A town that grows by its growth plan builds its outside budget first (P9e-2).
    beyond = (h: PlannedHouse) => (bounded && outside(h) ? (budgeted(h) ? -1 : outskirts ? 0 : 1) : 0),
    // A burgage rear house (B5) comes after every front house on its side of the wall: the yards fill up only once
    // the fronts are built (the burgage cycle). Compact lots have none, so their order is as it was.
    // The blocks an unwalled town surrounds fill their yards before it builds farther out from its streets.
    rear = (h: PlannedHouse) =>
      h.rear && (!outskirts || outskirts.depth(h.districtId, h.polygon) !== undefined) ? 1 : 0;
  return {
    rank,
    lots: plan.houses
      .filter(h => !h.outbuilding)
      .sort((a, b) => beyond(a) - beyond(b) || rear(a) - rear(b) || rank.get(a)! - rank.get(b)! || a.draw - b.draw),
    beyond,
    budgeted
  };
}
