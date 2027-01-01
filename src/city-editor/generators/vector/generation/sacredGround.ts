import { nearestOnPolyline } from "@/city-editor/generators/geom";
import { japaneseFacilityKind, japanesePagoda } from "@/city-editor/generators/japaneseFacilities";
import { vectorWaterSurfaces } from "@/city-editor/generators/vector/geometry/water";
import { vectorTerrainNow } from "@/city-editor/generators/vector/terrain";
import type { Point } from "@/city-editor/types/primitives";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";
import { growthRandom } from "@/utils/urbanMorphology";
import { isNaturalRiverPath } from "./townMoat";

/** Ground that rises less than this across the town is level. */
const LEAST_RISE_METERS = 4;
/** A hill rising this much, this near, makes the ground below it its foot. */
const FOOT = { rise: 5, reach: 45 };
const WATERSIDE_METERS = 70;
/** Shares of the towns on level ground whose shrine or pagoda stands among the houses, and how far out each stands. */
const STANDS = {
  shrine: { inTown: 0.4, among: 0.35, edge: 0.9 },
  pagoda: { inTown: 0.5, among: 0.35, edge: 0.7 },
  temple: { inTown: 0.25, among: 0.3, edge: 0.88 }
};
/** A pagoda keeps this far from the guardian shrine, and from another pagoda, where it can; so does one temple from the next. */
const APART_METERS = 130;
/**
 * A pagoda stands by the hills too, as at Kyoto's eastern foot, Yamaguchi and Onomichi, or in the streets, as at Nara;
 * the water does not draw it.
 */
const WEIGHTS = {
  shrine: { height: 1, foot: 0.6, water: 0.7, place: 0.6, draw: 0.3, apart: 0.8 },
  pagoda: { height: 0.6, foot: 0.6, water: 0, place: 1.5, draw: 0.3, apart: 1.5 },
  temple: { height: 0.2, foot: 0.6, water: 0, place: 1, draw: 0.5, apart: 1.5 }
};

/**
 * How well a plot suits a town's guardian shrine, or a temple with a pagoda, the least first
 * (docs/plan/ce-meshless-japanese-shrines.md §3, docs/plan/ce-meshless-japanese-pagodas.md §3). Of the
 * shrines of Edo founded before its castle town, most stood on the brow of the upland or by the water; the weights are
 * hypotheses. On level ground away from water it stands among the houses, or at the town's edge.
 */
export function sacredGround(
  doc: VectorCityDocument,
  plots: readonly { centroid: Point; draw: number }[],
  use: "shrine" | "pagoda" | "temple"
): (plot: { centroid: Point; draw: number }) => number {
  const center = doc.site!.center,
    out = ([x, y]: Point) => Math.hypot(x - center[0], y - center[1]),
    reach = plots.reduce((far, p) => Math.max(far, out(p.centroid)), 1),
    terrain = vectorTerrainNow(doc),
    heights = terrain.hasRelief ? plots.map(p => terrain.heightAt(p.centroid)) : [],
    low = heights.reduce((a, b) => Math.min(a, b), Infinity),
    rise = heights.reduce((a, b) => Math.max(a, b), -Infinity) - low,
    // A moat the town dug draws no shrine.
    shores = [...vectorWaterSurfaces(doc)].flatMap(([id, w]) =>
      doc.paths[id] && !isNaturalRiverPath(doc.paths[id]) ? [] : [w.outer, ...w.holes].map(ring => [...ring, ring[0]])
    ),
    weights = WEIGHTS[use],
    others = Object.values(doc.placements).filter(({ modelId }) => {
      const kind = japaneseFacilityKind(modelId);
      // Two temples alike would face one another across a street.
      return (
        kind === "main-shrine" ||
        kind === "town-shrine" ||
        japanesePagoda(kind) ||
        (use === "temple" && kind?.endsWith("temple"))
      );
    }),
    { inTown, among, edge } = STANDS[use],
    place =
      growthRandom(`${doc.recipe.seed}:${use === "shrine" ? "guardian-shrine" : `pagoda:${others.length}`}`) < inTown
        ? among
        : edge;
  return ({ centroid, draw }) => {
    let good = 0;
    if (rise >= LEAST_RISE_METERS) {
      const height = terrain.heightAt(centroid),
        around = Array.from({ length: 8 }, (_, i) => {
          const a = (i * Math.PI) / 4;
          return terrain.heightAt([centroid[0] + Math.cos(a) * FOOT.reach, centroid[1] + Math.sin(a) * FOOT.reach]);
        });
      good += (weights.height * (height - low)) / rise;
      if (Math.max(...around) - height >= FOOT.rise) good += weights.foot;
    }
    const other = others.reduce(
      (near, { position: [x, y] }) => Math.min(near, Math.hypot(x - centroid[0], y - centroid[1])),
      Infinity
    );
    good -= weights.apart * Math.max(0, 1 - other / APART_METERS);
    const shore = shores.reduce((near, line) => Math.min(near, nearestOnPolyline(centroid, line).dist), Infinity);
    good += weights.water * Math.max(0, 1 - shore / WATERSIDE_METERS);
    return weights.place * Math.abs(out(centroid) / reach - place) + weights.draw * draw - good;
  };
}
