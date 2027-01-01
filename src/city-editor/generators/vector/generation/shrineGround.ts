import { nearestOnPolyline } from "@/city-editor/generators/geom";
import { allVectorWater } from "@/city-editor/generators/vector/geometry/water";
import { vectorTerrainNow } from "@/city-editor/generators/vector/terrain";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { growthRandom } from "@/utils/urbanMorphology";

/** Ground that rises less than this across the town is level. */
const LEAST_RISE_METERS = 4;
/** A hill rising this much, this near, makes the ground below it its foot. */
const FOOT = { rise: 5, reach: 45 };
const WATERSIDE_METERS = 70;
/** Shares of the towns on level ground whose shrine stands among the houses, and how far out each stands. */
const IN_TOWN = { share: 0.4, at: 0.35 };
const AT_EDGE = 0.9;
const WEIGHTS = { height: 1, foot: 0.6, water: 0.7, place: 0.6, draw: 0.3 };

/**
 * How well a plot suits a town's guardian shrine, the least first (docs/plan/ce-meshless-japanese-shrines.md §3). Of the
 * shrines of Edo founded before its castle town, most stood on the brow of the upland or by the water; the weights are
 * hypotheses. On level ground away from water it stands among the houses, or at the town's edge.
 */
export function shrineGround(
  doc: VectorCityDocument,
  plots: readonly { centroid: Point; draw: number }[]
): (plot: { centroid: Point; draw: number }) => number {
  const center = doc.site!.center,
    out = ([x, y]: Point) => Math.hypot(x - center[0], y - center[1]),
    reach = plots.reduce((far, p) => Math.max(far, out(p.centroid)), 1),
    terrain = vectorTerrainNow(doc),
    heights = terrain.hasRelief ? plots.map(p => terrain.heightAt(p.centroid)) : [],
    low = heights.reduce((a, b) => Math.min(a, b), Infinity),
    rise = heights.reduce((a, b) => Math.max(a, b), -Infinity) - low,
    shores = allVectorWater(doc).flatMap(w => [w.outer, ...w.holes].map(ring => [...ring, ring[0]])),
    place = growthRandom(`${doc.recipe.seed}:guardian-shrine`) < IN_TOWN.share ? IN_TOWN.at : AT_EDGE;
  return ({ centroid, draw }) => {
    let good = 0;
    if (rise >= LEAST_RISE_METERS) {
      const height = terrain.heightAt(centroid),
        around = Array.from({ length: 8 }, (_, i) => {
          const a = (i * Math.PI) / 4;
          return terrain.heightAt([centroid[0] + Math.cos(a) * FOOT.reach, centroid[1] + Math.sin(a) * FOOT.reach]);
        });
      good += (WEIGHTS.height * (height - low)) / rise;
      if (Math.max(...around) - height >= FOOT.rise) good += WEIGHTS.foot;
    }
    const shore = shores.reduce((near, line) => Math.min(near, nearestOnPolyline(centroid, line).dist), Infinity);
    good += WEIGHTS.water * Math.max(0, 1 - shore / WATERSIDE_METERS);
    return WEIGHTS.place * Math.abs(out(centroid) / reach - place) + WEIGHTS.draw * draw - good;
  };
}
