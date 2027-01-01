import { polygonCentroid } from "@/city-editor/generators/geom";
import { regionArea } from "@/city-editor/generators/vector/geometry/regions";
import { TOWN_TREE_PATTERNS, type TownTreeSettings } from "@/city-editor/types/contracts/landCover";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";

/** How many trees the town's own ground has against the usual (docs/plan/ce-meshless-woods-and-fields.md §4.3). */
export interface TownTreeShares {
  garden(point: Point): number;
  vacant(point: Point): number;
  /** Share of the trees of a thicket that stand between the thickets. */
  stray: number;
  /** How deep in a thicket (0..1) the trees of a vacant block close up. */
  overgrown: number;
}

const PATTERNS = {
  natural: { garden: 1, vacant: 1, stray: 0.42, overgrown: 0.35 },
  gardens: { garden: 1.8, vacant: 0.4, stray: 0.42, overgrown: 0.6 },
  thickets: { garden: 0.45, vacant: 1.2, stray: 0.05, overgrown: 0.12 },
  // Single trees everywhere, none close together.
  sparse: { garden: 0.55, vacant: 0.4, stray: 1, overgrown: 2 }
} as const satisfies Record<(typeof TOWN_TREE_PATTERNS)[number], object>;
/** The trees in the middle of the town against those at its edge, and how far out the middle reaches. */
const CENTRES = { same: 1, fewer: 0.25, more: 2 } as const;
const CENTRE_REACH = 0.6;
const MOST_PERCENT = 200;

export function townTreeShares(doc: VectorCityDocument): TownTreeShares {
  const chosen: TownTreeSettings = doc.context.requestedSettings?.townTrees ?? {},
    amount = Number.isFinite(chosen.amount) ? Math.max(0, Math.min(MOST_PERCENT, chosen.amount!)) / 100 : 1,
    pattern = PATTERNS[TOWN_TREE_PATTERNS.find(p => p === chosen.pattern) ?? "natural"],
    middle = CENTRES[chosen.centre ?? "same"] ?? 1,
    land = doc.urban?.domain ?? [],
    widest = land.length ? land.reduce((a, b) => (regionArea(b) > regionArea(a) ? b : a)) : undefined,
    [cx, cy] = widest ? polygonCentroid(widest.outer) : [0, 0],
    reach = widest ? Math.sqrt(regionArea(widest) / Math.PI) * CENTRE_REACH : 1,
    near = ([x, y]: Point) =>
      middle === 1 ? 1 : 1 + (middle - 1) * Math.max(0, Math.min(1, 1.5 - (1.5 * Math.hypot(x - cx, y - cy)) / reach));
  return {
    garden: point => amount * pattern.garden * near(point),
    vacant: point => amount * pattern.vacant * near(point),
    stray: pattern.stray,
    overgrown: pattern.overgrown
  };
}
